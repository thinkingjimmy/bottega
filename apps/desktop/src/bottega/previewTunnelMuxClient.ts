/**
 * [INPUT]: Ticketed `/api/preview/tunnel` URLs per environment and multiplexed stream requests from LoopbackTunnel.
 * [OUTPUT]: Single persistent multiplexed WebSocket client (`/api/preview/tunnel/mux`) per environment with raw-deflate compression/decompression, bidirectional per-stream flow control, keepalive pings, verified Open Artifact port tracking, and legacy fallback classification.
 * [POS]: Eliminates per-TCP-socket Cloudflare/TLS/WebSocket handshakes and Cloudflare permessage-deflate stripping on Desktop.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- Manages raw WebSocket/zlib framing and wall-clock keepalives inside Electron main.
import * as NodeWS from "@effect/platform-node/NodeWS";
import * as NodeZlib from "node:zlib";

export const MUX_FRAME_OPEN = 0x01;
export const MUX_FRAME_OPEN_OK = 0x02;
export const MUX_FRAME_OPEN_ERR = 0x03;
export const MUX_FRAME_DATA = 0x04;
export const MUX_FRAME_EOF = 0x05;
export const MUX_FRAME_RESET = 0x06;
export const MUX_FRAME_WINDOW = 0x07;
export const MUX_FRAME_PING = 0x08;
export const MUX_FRAME_PONG = 0x09;
export const MUX_FRAME_DATA_DEFLATED = 0x0a;

export const MUX_OPEN_FLAG_ARTIFACT_SERVICE = 0x01;

export const MUX_ERR_PORT_REFUSED = 1;
const MUX_ERR_DISABLED = 2;

const MUX_INITIAL_WINDOW = 512 * 1024;
const MUX_MAX_WINDOW_BYTES = 16 * 1024 * 1024;
const MUX_WINDOW_REFILL_THRESHOLD = 128 * 1024;
const MUX_MAX_RAW_CHUNK_BYTES = 32 * 1024;
const MUX_MAX_DEFLATE_RAW_BYTES = 128 * 1024;
const MUX_COMPRESS_MIN_BYTES = 1024;

const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const DEFAULT_OPEN_TIMEOUT_MS = 12_000;
const DEFAULT_PING_INTERVAL_MS = 30_000;
const DEFAULT_PING_TIMEOUT_MS = 4_000;
const DEFAULT_VERIFIED_PORT_TTL_MS = 30_000;

export type DesktopMuxOpenFailure =
  | "unsupported"
  | "unauthorized"
  | "disabled"
  | "portRefused"
  | "staleConnection"
  | "environment";

export interface DesktopMuxStreamCallbacks {
  readonly onOpen: (handle: DesktopMuxStreamHandle, isArtifactService: boolean) => void;
  readonly onData: (chunk: Buffer) => void;
  readonly onEof: () => void;
  readonly onReset: () => void;
  readonly onOpenError: (failure: DesktopMuxOpenFailure) => void;
}

export interface DesktopMuxClientOptions {
  readonly connectTimeoutMs?: number;
  readonly openTimeoutMs?: number;
  readonly pingIntervalMs?: number;
  readonly pingTimeoutMs?: number;
  readonly verifiedPortTtlMs?: number;
  readonly now?: () => number;
}

export function encodeDesktopMuxFrame(
  type: number,
  streamId: number,
  payload?: Uint8Array,
): Buffer {
  const payloadLength = payload?.byteLength ?? 0;
  const frame = Buffer.allocUnsafe(5 + payloadLength);
  frame[0] = type;
  frame.writeUInt32BE(streamId >>> 0, 1);
  if (payload && payloadLength > 0) {
    frame.set(payload, 5);
  }
  return frame;
}

function encodeMuxDataFrame(streamId: number, raw: Uint8Array): Buffer {
  if (raw.byteLength >= MUX_COMPRESS_MIN_BYTES && raw.byteLength <= MUX_MAX_DEFLATE_RAW_BYTES) {
    try {
      const compressed = NodeZlib.deflateRawSync(raw, { level: 3 });
      if (compressed.byteLength + 4 < raw.byteLength * 0.9) {
        const frame = Buffer.allocUnsafe(9 + compressed.byteLength);
        frame[0] = MUX_FRAME_DATA_DEFLATED;
        frame.writeUInt32BE(streamId >>> 0, 1);
        frame.writeUInt32BE(raw.byteLength >>> 0, 5);
        frame.set(compressed, 9);
        return frame;
      }
    } catch {
      // Fall back to uncompressed DATA frame.
    }
  }
  return encodeDesktopMuxFrame(MUX_FRAME_DATA, streamId, raw);
}

function inflateMuxPayload(compressed: Uint8Array, expectedLength: number): Buffer | null {
  try {
    const inflated = NodeZlib.inflateRawSync(compressed, {
      maxOutputLength: MUX_MAX_DEFLATE_RAW_BYTES,
    });
    return inflated.byteLength === expectedLength ? inflated : null;
  } catch {
    return null;
  }
}

function muxEndpointUrl(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl);
    if (url.pathname.endsWith("/api/preview/tunnel")) {
      url.pathname = `${url.pathname}/mux`;
      url.searchParams.delete("port");
      return url.toString();
    }
    if (url.pathname.endsWith("/api/preview/tunnel/mux")) {
      url.searchParams.delete("port");
      return url.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function baseOriginKey(baseUrl: string): string {
  try {
    const url = new URL(baseUrl);
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return baseUrl;
  }
}

export class DesktopMuxStreamHandle {
  readonly streamId: number;
  readonly port: number;
  private readonly mux: DesktopMuxClient;
  private deliveredSinceRefill = 0;
  private closed = false;

  constructor(streamId: number, port: number, mux: DesktopMuxClient) {
    this.streamId = streamId;
    this.port = port;
    this.mux = mux;
  }

  send(data: Uint8Array): Promise<void> {
    if (this.closed) return Promise.reject(new Error("Stream closed"));
    if (data.byteLength === 0) return Promise.resolve();
    return this.mux.sendData(this.streamId, data);
  }

  sendEof(): void {
    if (this.closed) return;
    this.mux.sendStreamEof(this.streamId);
  }

  acknowledgeDelivered(byteCount: number): void {
    if (this.closed || byteCount <= 0) return;
    this.deliveredSinceRefill += byteCount;
    if (this.deliveredSinceRefill >= MUX_WINDOW_REFILL_THRESHOLD) {
      const delta = this.deliveredSinceRefill;
      this.deliveredSinceRefill = 0;
      this.mux.sendWindow(this.streamId, delta);
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.mux.closeStream(this.streamId, true);
  }
}

interface PendingOpen {
  readonly port: number;
  readonly callbacks: DesktopMuxStreamCallbacks;
  cancelled: boolean;
  streamId: number | null;
}

interface PendingSend {
  readonly data: Buffer;
  offset: number;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

interface ActiveStream {
  readonly port: number;
  readonly onReusedConnection: boolean;
  readonly handle: DesktopMuxStreamHandle;
  readonly callbacks: DesktopMuxStreamCallbacks;
  opened: boolean;
  sendWindow: number;
  pendingSends: Array<PendingSend>;
  sendInFlight: boolean;
  pendingEof: boolean;
  openTimeout: ReturnType<typeof setTimeout> | null;
}

export class DesktopMuxClient {
  private readonly connectTimeoutMs: number;
  private readonly openTimeoutMs: number;
  private readonly pingIntervalMs: number;
  private readonly pingTimeoutMs: number;
  private readonly verifiedPortTtlMs: number;
  private readonly now: () => number;

  private ws: NodeWS.WebSocket | null = null;
  private stopped = false;
  private connectionGeneration = 0;
  private connecting = false;
  private connected = false;
  private activeBaseKey: string | null = null;
  private unsupportedBaseKey: string | null = null;
  private lastReceivedAt = 0;
  private connectTimeout: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimeout: ReturnType<typeof setTimeout> | null = null;
  private nextStreamId = 1;
  private pendingOpens: Array<PendingOpen> = [];
  private pendingWarms: Array<(failure: DesktopMuxOpenFailure | null) => void> = [];
  private readonly streams = new Map<number, ActiveStream>();
  private readonly verifiedArtifactPorts = new Map<number, number>();

  constructor(options?: DesktopMuxClientOptions) {
    this.connectTimeoutMs = options?.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    this.openTimeoutMs = options?.openTimeoutMs ?? DEFAULT_OPEN_TIMEOUT_MS;
    this.pingIntervalMs = options?.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    this.pingTimeoutMs = options?.pingTimeoutMs ?? DEFAULT_PING_TIMEOUT_MS;
    this.verifiedPortTtlMs = options?.verifiedPortTtlMs ?? DEFAULT_VERIFIED_PORT_TTL_MS;
    this.now = options?.now ?? (() => Date.now());
  }

  /**
   * True when `port` was recently verified by the live mux server (`MUX_OPEN_FLAG_ARTIFACT_SERVICE`)
   * on the currently connected mux socket and the same base origin.
   */
  isRecentlyVerifiedArtifactPort(port: number, baseUrl: string): boolean {
    if (!this.connected || this.ws === null) return false;
    if (this.activeBaseKey !== baseOriginKey(baseUrl)) return false;
    const expiresAt = this.verifiedArtifactPorts.get(port);
    if (expiresAt === undefined) return false;
    if (this.now() >= expiresAt) {
      this.verifiedArtifactPorts.delete(port);
      return false;
    }
    return true;
  }

  evictVerifiedArtifactPort(port: number): void {
    this.verifiedArtifactPorts.delete(port);
  }

  isStopped(): boolean {
    return this.stopped;
  }

  warm(baseUrl: string): Promise<DesktopMuxOpenFailure | null> {
    if (this.stopped) {
      return Promise.resolve("environment");
    }
    const key = baseOriginKey(baseUrl);
    if (this.unsupportedBaseKey === key) {
      return Promise.resolve("unsupported");
    }
    if (this.activeBaseKey !== null && this.activeBaseKey !== key) {
      this.teardownConnection("environment");
    }
    if (this.connected && this.ws !== null) {
      return Promise.resolve(null);
    }
    return new Promise<DesktopMuxOpenFailure | null>((resolve) => {
      this.pendingWarms.push(resolve);
      if (!this.connecting) {
        this.connectMux(baseUrl, key);
      }
    });
  }

  openStream(port: number, baseUrl: string, callbacks: DesktopMuxStreamCallbacks): () => void {
    if (this.stopped) {
      callbacks.onOpenError("environment");
      return () => undefined;
    }
    const key = baseOriginKey(baseUrl);
    if (this.unsupportedBaseKey === key) {
      callbacks.onOpenError("unsupported");
      return () => undefined;
    }
    if (this.activeBaseKey !== null && this.activeBaseKey !== key) {
      this.teardownConnection("environment");
    }
    if (this.connected && this.ws !== null) {
      const streamId = this.sendOpen(port, callbacks, true);
      return () => {
        if (streamId !== null) {
          this.closeStream(streamId, true);
        }
      };
    }
    const item: PendingOpen = { port, callbacks, cancelled: false, streamId: null };
    this.pendingOpens.push(item);
    if (!this.connecting) {
      this.connectMux(baseUrl, key);
    }
    return () => {
      item.cancelled = true;
      const idx = this.pendingOpens.indexOf(item);
      if (idx !== -1) {
        this.pendingOpens.splice(idx, 1);
      }
      if (item.streamId !== null) {
        this.closeStream(item.streamId, true);
      }
    };
  }

  stop(): void {
    this.stopped = true;
    this.teardownConnection("environment");
  }

  sendData(streamId: number, data: Uint8Array): Promise<void> {
    const stream = this.streams.get(streamId);
    if (!this.connected || this.ws === null || !stream) {
      return Promise.reject(new Error("Mux stream is not connected"));
    }
    const copy = Buffer.isBuffer(data)
      ? data
      : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    return new Promise<void>((resolve, reject) => {
      stream.pendingSends.push({ data: copy, offset: 0, resolve, reject });
      this.flushPendingSends(streamId, stream);
    });
  }

  sendStreamEof(streamId: number): void {
    const stream = this.streams.get(streamId);
    if (!this.connected || this.ws === null || !stream) return;
    if (stream.pendingSends.length > 0 || stream.sendInFlight) {
      stream.pendingEof = true;
      return;
    }
    this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_EOF, streamId), () => undefined);
  }

  sendWindow(streamId: number, delta: number): void {
    if (!this.connected || this.ws === null || delta <= 0) return;
    const payload = Buffer.allocUnsafe(4);
    payload.writeUInt32BE(delta >>> 0, 0);
    this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_WINDOW, streamId, payload), () => undefined);
  }

  closeStream(streamId: number, sendReset: boolean): void {
    const stream = this.streams.get(streamId);
    if (!stream) return;
    this.streams.delete(streamId);
    if (stream.openTimeout !== null) {
      clearTimeout(stream.openTimeout);
      stream.openTimeout = null;
    }
    this.failPendingSends(stream, new Error("Mux stream closed"));
    if (sendReset && this.connected && this.ws !== null) {
      this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_RESET, streamId), () => undefined);
    }
  }

  private failPendingSends(stream: ActiveStream, error: Error): void {
    if (stream.pendingSends.length === 0) return;
    const queued = stream.pendingSends;
    stream.pendingSends = [];
    for (const item of queued) {
      item.reject(error);
    }
  }

  private flushPendingSends(streamId: number, stream: ActiveStream): void {
    if (!this.connected || this.ws === null || this.streams.get(streamId) !== stream) return;
    if (stream.sendInFlight) return;

    const current = stream.pendingSends[0];
    if (!current) {
      if (stream.pendingEof) {
        stream.pendingEof = false;
        this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_EOF, streamId), () => undefined);
      }
      return;
    }
    if (stream.sendWindow <= 0) return;

    const remaining = current.data.byteLength - current.offset;
    const sliceLen = Math.min(remaining, stream.sendWindow, MUX_MAX_RAW_CHUNK_BYTES);
    const slice = current.data.subarray(current.offset, current.offset + sliceLen);
    stream.sendWindow -= sliceLen;
    current.offset += sliceLen;

    const finishedCurrent = current.offset >= current.data.byteLength;
    if (finishedCurrent) {
      stream.pendingSends.shift();
    }
    stream.sendInFlight = true;

    const generation = this.connectionGeneration;
    const frame = encodeMuxDataFrame(streamId, slice);
    this.ws.send(frame, (error) => {
      stream.sendInFlight = false;
      if (error) {
        if (finishedCurrent) current.reject(error);
        this.failPendingSends(stream, error);
        if (this.connectionGeneration === generation) {
          this.teardownConnection("environment");
        }
        return;
      }
      if (finishedCurrent) current.resolve();
      if (this.connectionGeneration === generation && this.streams.get(streamId) === stream) {
        this.flushPendingSends(streamId, stream);
      }
    });
  }

  private connectMux(baseUrl: string, baseKey: string): void {
    if (this.stopped) {
      this.failPending("environment");
      return;
    }
    const endpoint = muxEndpointUrl(baseUrl);
    if (endpoint === null) {
      this.failPending("unsupported");
      return;
    }

    this.clearTimers();
    if (this.ws !== null) {
      try {
        this.ws.terminate();
      } catch {
        // Ignore termination failures on stale sockets.
      }
      this.ws = null;
    }

    this.connectionGeneration += 1;
    const generation = this.connectionGeneration;
    this.connecting = true;
    this.connected = false;
    this.activeBaseKey = baseKey;
    this.verifiedArtifactPorts.clear();

    if (this.connectTimeoutMs > 0) {
      this.connectTimeout = setTimeout(() => {
        if (this.connectionGeneration !== generation || !this.connecting) return;
        this.teardownConnection("environment");
      }, this.connectTimeoutMs);
    }

    let failureOverride: DesktopMuxOpenFailure | null = null;
    const ws = new NodeWS.WebSocket(endpoint, { perMessageDeflate: false });
    this.ws = ws;

    ws.on("unexpected-response", (_request, response) => {
      if (this.connectionGeneration !== generation || this.ws !== ws) return;
      const status = response.statusCode ?? 0;
      const isDisabled = response.headers["x-t3-tunnel-disabled"] !== undefined;
      if (status === 401) {
        failureOverride = "unauthorized";
      } else if (isDisabled) {
        failureOverride = "disabled";
      } else if ((status >= 200 && status < 300) || status === 404) {
        this.unsupportedBaseKey = baseKey;
        failureOverride = "unsupported";
      } else {
        failureOverride = "environment";
      }
      ws.terminate();
      this.teardownConnection(failureOverride);
    });

    ws.on("open", () => {
      if (this.connectionGeneration !== generation || this.ws !== ws) {
        ws.terminate();
        return;
      }
      if (this.connectTimeout !== null) {
        clearTimeout(this.connectTimeout);
        this.connectTimeout = null;
      }
      this.connecting = false;
      this.connected = true;
      this.lastReceivedAt = this.now();
      this.scheduleKeepalive(generation, this.pingIntervalMs);
      const queued = this.pendingOpens;
      this.pendingOpens = [];
      const warms = this.pendingWarms;
      this.pendingWarms = [];
      for (const resolve of warms) {
        resolve(null);
      }
      for (const item of queued) {
        if (item.cancelled) continue;
        item.streamId = this.sendOpen(item.port, item.callbacks, false);
      }
    });

    ws.on("message", (raw: NodeWS.RawData) => {
      if (this.connectionGeneration !== generation || this.ws !== ws) return;
      const buffer = rawDataToBuffer(raw);
      if (buffer.byteLength > 0) {
        this.handleIncomingFrame(buffer);
      }
    });

    ws.on("error", () => {
      if (this.connectionGeneration !== generation || this.ws !== ws) return;
      this.teardownConnection(failureOverride ?? "environment");
    });

    ws.on("close", () => {
      if (this.connectionGeneration !== generation || this.ws !== ws) return;
      this.teardownConnection(failureOverride ?? "environment");
    });
  }

  private scheduleKeepalive(generation: number, delayMs: number): void {
    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.pingIntervalMs <= 0) return;
    this.pingTimer = setTimeout(
      () => {
        if (this.connectionGeneration !== generation || !this.connected) return;
        const elapsed = this.now() - this.lastReceivedAt;
        if (elapsed + 50 >= this.pingIntervalMs) {
          this.sendLivenessPing(generation);
          this.scheduleKeepalive(generation, this.pingIntervalMs);
        } else {
          this.scheduleKeepalive(generation, Math.max(50, this.pingIntervalMs - elapsed));
        }
      },
      Math.max(50, delayMs),
    );
  }

  private sendLivenessPing(generation: number): void {
    if (!this.connected || this.ws === null || this.connectionGeneration !== generation) return;
    if (this.pingTimeout !== null) return;
    if (this.pingTimeoutMs > 0) {
      this.pingTimeout = setTimeout(() => {
        if (this.connectionGeneration !== generation || !this.connected) return;
        this.teardownConnection("environment");
      }, this.pingTimeoutMs);
    }
    this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_PING, 0), (error) => {
      if (error && this.connectionGeneration === generation) {
        this.teardownConnection("environment");
      }
    });
  }

  private sendOpen(
    port: number,
    callbacks: DesktopMuxStreamCallbacks,
    onReusedConnection: boolean,
  ): number | null {
    if (this.ws === null) {
      callbacks.onOpenError("environment");
      return null;
    }
    const generation = this.connectionGeneration;
    while (this.nextStreamId === 0 || this.streams.has(this.nextStreamId)) {
      this.nextStreamId = this.nextStreamId >= 0xffffffff ? 1 : this.nextStreamId + 1;
    }
    const streamId = this.nextStreamId;
    this.nextStreamId = this.nextStreamId >= 0xffffffff ? 1 : this.nextStreamId + 1;

    const handle = new DesktopMuxStreamHandle(streamId, port, this);
    const entry: ActiveStream = {
      port,
      onReusedConnection,
      handle,
      callbacks,
      opened: false,
      sendWindow: MUX_INITIAL_WINDOW,
      pendingSends: [],
      sendInFlight: false,
      pendingEof: false,
      openTimeout: null,
    };
    if (this.openTimeoutMs > 0) {
      entry.openTimeout = setTimeout(() => {
        if (
          this.connectionGeneration !== generation ||
          this.streams.get(streamId) !== entry ||
          entry.opened
        ) {
          return;
        }
        // Reset only the timed-out stream so sibling streams stay alive; probe connection liveness.
        this.closeStream(streamId, true);
        this.verifiedArtifactPorts.delete(port);
        this.sendLivenessPing(generation);
        entry.callbacks.onOpenError("portRefused");
      }, this.openTimeoutMs);
    }
    this.streams.set(streamId, entry);

    const payload = Buffer.allocUnsafe(2);
    payload.writeUInt16BE(port & 0xffff, 0);
    this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_OPEN, streamId, payload), (error) => {
      if (error && this.connectionGeneration === generation) {
        this.teardownConnection("environment");
      }
    });
    return streamId;
  }

  private handleIncomingFrame(frame: Buffer): void {
    if (frame.byteLength < 5) return;
    this.lastReceivedAt = this.now();
    if (this.pingTimeout !== null) {
      clearTimeout(this.pingTimeout);
      this.pingTimeout = null;
    }

    const type = frame[0]!;
    const streamId = frame.readUInt32BE(1);
    const payload = frame.subarray(5);

    switch (type) {
      case MUX_FRAME_OPEN_OK: {
        const stream = this.streams.get(streamId);
        if (!stream || stream.opened) return;
        if (stream.openTimeout !== null) {
          clearTimeout(stream.openTimeout);
          stream.openTimeout = null;
        }
        stream.opened = true;
        const flags = payload.byteLength > 0 ? payload[0]! : 0;
        const isArtifactService = (flags & MUX_OPEN_FLAG_ARTIFACT_SERVICE) !== 0;
        if (isArtifactService) {
          this.verifiedArtifactPorts.set(stream.port, this.now() + this.verifiedPortTtlMs);
        } else {
          this.verifiedArtifactPorts.delete(stream.port);
        }
        stream.callbacks.onOpen(stream.handle, isArtifactService);
        return;
      }
      case MUX_FRAME_OPEN_ERR: {
        const stream = this.streams.get(streamId);
        if (!stream) return;
        this.streams.delete(streamId);
        if (stream.openTimeout !== null) {
          clearTimeout(stream.openTimeout);
          stream.openTimeout = null;
        }
        this.verifiedArtifactPorts.delete(stream.port);
        this.failPendingSends(stream, new Error("Mux open failed"));
        const code = payload.byteLength > 0 ? payload[0]! : 0;
        if (code === MUX_ERR_PORT_REFUSED) {
          stream.callbacks.onOpenError("portRefused");
        } else if (code === MUX_ERR_DISABLED) {
          stream.callbacks.onOpenError("disabled");
        } else {
          stream.callbacks.onOpenError("environment");
        }
        return;
      }
      case MUX_FRAME_DATA: {
        const stream = this.streams.get(streamId);
        if (!stream || payload.byteLength === 0) return;
        stream.callbacks.onData(Buffer.from(payload));
        return;
      }
      case MUX_FRAME_DATA_DEFLATED: {
        const stream = this.streams.get(streamId);
        if (!stream || payload.byteLength < 4) return;
        const expectedLength = payload.readUInt32BE(0);
        if (expectedLength === 0 || expectedLength > MUX_MAX_DEFLATE_RAW_BYTES) {
          this.resetCorruptStream(streamId, stream);
          return;
        }
        const inflated = inflateMuxPayload(payload.subarray(4), expectedLength);
        if (inflated === null) {
          this.resetCorruptStream(streamId, stream);
          return;
        }
        stream.callbacks.onData(inflated);
        return;
      }
      case MUX_FRAME_WINDOW: {
        const stream = this.streams.get(streamId);
        if (!stream || payload.byteLength < 4) return;
        const delta = payload.readUInt32BE(0);
        if (delta > 0) {
          stream.sendWindow = Math.min(stream.sendWindow + delta, MUX_MAX_WINDOW_BYTES);
          this.flushPendingSends(streamId, stream);
        }
        return;
      }
      case MUX_FRAME_EOF: {
        const stream = this.streams.get(streamId);
        if (!stream) return;
        stream.callbacks.onEof();
        return;
      }
      case MUX_FRAME_RESET: {
        const stream = this.streams.get(streamId);
        if (!stream) return;
        this.streams.delete(streamId);
        if (stream.openTimeout !== null) {
          clearTimeout(stream.openTimeout);
          stream.openTimeout = null;
        }
        this.failPendingSends(stream, new Error("Mux stream reset"));
        if (stream.opened) {
          stream.callbacks.onReset();
        } else {
          stream.callbacks.onOpenError("environment");
        }
        return;
      }
      case MUX_FRAME_PING: {
        if (this.connected && this.ws !== null) {
          this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_PONG, 0, payload), () => undefined);
        }
        return;
      }
      case MUX_FRAME_PONG:
        return;
      default:
        return;
    }
  }

  private resetCorruptStream(streamId: number, stream: ActiveStream): void {
    this.streams.delete(streamId);
    if (stream.openTimeout !== null) {
      clearTimeout(stream.openTimeout);
      stream.openTimeout = null;
    }
    this.failPendingSends(stream, new Error("Corrupt deflated mux payload"));
    if (this.connected && this.ws !== null) {
      this.ws.send(encodeDesktopMuxFrame(MUX_FRAME_RESET, streamId), () => undefined);
    }
    stream.callbacks.onReset();
  }

  private clearTimers(): void {
    if (this.connectTimeout !== null) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.pingTimeout !== null) {
      clearTimeout(this.pingTimeout);
      this.pingTimeout = null;
    }
  }

  private teardownConnection(failure: DesktopMuxOpenFailure): void {
    this.connectionGeneration += 1;
    this.clearTimers();
    this.verifiedArtifactPorts.clear();
    const oldWs = this.ws;
    this.ws = null;
    if (oldWs !== null) {
      try {
        oldWs.terminate();
      } catch {
        // Ignore teardown errors.
      }
    }
    this.connecting = false;
    this.connected = false;
    this.activeBaseKey = null;
    this.failPending(failure);

    const active = [...this.streams.values()];
    this.streams.clear();
    for (const stream of active) {
      if (stream.openTimeout !== null) {
        clearTimeout(stream.openTimeout);
        stream.openTimeout = null;
      }
      this.failPendingSends(stream, new Error("Mux connection lost"));
      if (stream.opened) {
        stream.callbacks.onReset();
      } else if (failure === "environment" && stream.onReusedConnection) {
        stream.callbacks.onOpenError("staleConnection");
      } else {
        stream.callbacks.onOpenError(failure);
      }
    }
  }

  private failPending(failure: DesktopMuxOpenFailure): void {
    const warms = this.pendingWarms;
    this.pendingWarms = [];
    for (const resolve of warms) {
      resolve(failure);
    }
    if (this.pendingOpens.length === 0) return;
    const queued = this.pendingOpens;
    this.pendingOpens = [];
    for (const item of queued) {
      if (item.cancelled) continue;
      item.callbacks.onOpenError(failure);
    }
  }
}

export class DesktopMuxPool {
  private readonly clients = new Map<string, DesktopMuxClient>();
  private readonly options: DesktopMuxClientOptions | undefined;
  private stoppedAll = false;

  constructor(options?: DesktopMuxClientOptions) {
    this.options = options;
  }

  isStopped(): boolean {
    return this.stoppedAll;
  }

  get(environmentId: string): DesktopMuxClient {
    if (this.stoppedAll) {
      const terminal = new DesktopMuxClient(this.options);
      terminal.stop();
      return terminal;
    }
    let client = this.clients.get(environmentId);
    if (!client) {
      client = new DesktopMuxClient(this.options);
      this.clients.set(environmentId, client);
    }
    return client;
  }

  stop(environmentId: string): void {
    const client = this.clients.get(environmentId);
    if (!client) return;
    this.clients.delete(environmentId);
    client.stop();
  }

  stopAll(): void {
    this.stoppedAll = true;
    for (const client of this.clients.values()) {
      client.stop();
    }
    this.clients.clear();
  }
}

function rawDataToBuffer(raw: NodeWS.RawData): Buffer {
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof ArrayBuffer) return Buffer.from(raw);
  if (Array.isArray(raw)) return Buffer.concat(raw);
  return Buffer.from(raw);
}

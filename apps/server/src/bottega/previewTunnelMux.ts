/**
 * [INPUT]: Authenticated WebSocket upgrades on `/api/preview/tunnel/mux`, PreviewTunnel loopback dialer, Open Artifact live port verification, and SessionStore invalidation.
 * [OUTPUT]: Multiplexed binary WebSocket tunnel carrying multiple loopback TCP streams over one persistent connection with bidirectional per-stream flow control, live-verified Open Artifact service flags, and raw-deflate payload compression.
 * [POS]: Eliminates per-socket TLS/WebSocket handshake waterfalls and Cloudflare permessage-deflate stripping for mobile and remote on-device previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import type * as NodeNet from "node:net";
import * as NodeZlib from "node:zlib";
import {
  AuthOrchestrationOperateScope,
  AuthPreviewOperateScope,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { authenticateMediaRequest } from "../auth/http.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import { OpenArtifact } from "../openArtifact/Adapter.ts";
import * as PreviewTunnel from "../preview/PreviewTunnel.ts";

export const PREVIEW_TUNNEL_MUX_ROUTE = "/api/preview/tunnel/mux";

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
const MUX_ERR_LIMIT = 3;

export const MUX_MAX_STREAMS = 128;
export const MUX_INITIAL_WINDOW = 512 * 1024;
const MUX_MAX_WINDOW_BYTES = 16 * 1024 * 1024;
const MUX_WINDOW_REFILL_THRESHOLD = 128 * 1024;
const MUX_MAX_RAW_CHUNK_BYTES = 32 * 1024;
const MUX_MAX_DEFLATE_RAW_BYTES = 128 * 1024;
const MUX_COMPRESS_MIN_BYTES = 1024;
const SEND_HIGH_WATER_BYTES = 1024 * 1024;

const DISABLED_HEADERS = { [PreviewTunnel.PREVIEW_TUNNEL_DISABLED_HEADER]: "1" };

export function encodeMuxFrame(type: number, streamId: number, payload?: Uint8Array): Uint8Array {
  const payloadLength = payload?.byteLength ?? 0;
  const frame = Buffer.allocUnsafe(5 + payloadLength);
  frame[0] = type;
  frame.writeUInt32BE(streamId >>> 0, 1);
  if (payload && payloadLength > 0) {
    frame.set(payload, 5);
  }
  return frame;
}

function encodeMuxWindowFrame(streamId: number, delta: number): Uint8Array {
  const payload = Buffer.allocUnsafe(4);
  payload.writeUInt32BE(delta >>> 0, 0);
  return encodeMuxFrame(MUX_FRAME_WINDOW, streamId, payload);
}

function encodeMuxDataFrame(streamId: number, raw: Uint8Array): Uint8Array {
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
      // Fall back to raw DATA frame if compression fails.
    }
  }
  return encodeMuxFrame(MUX_FRAME_DATA, streamId, raw);
}

function inflateMuxPayload(compressed: Uint8Array, expectedLen: number): Uint8Array | null {
  try {
    const inflated = NodeZlib.inflateRawSync(compressed, {
      maxOutputLength: MUX_MAX_DEFLATE_RAW_BYTES,
    });
    return inflated.byteLength === expectedLen ? inflated : null;
  } catch {
    return null;
  }
}

const drained = (connection: NodeNet.Socket) =>
  Effect.callback<void>((resume) => {
    if (connection.writableLength <= SEND_HIGH_WATER_BYTES || connection.destroyed) {
      return resume(Effect.void);
    }
    const stopWaiting = () => connection.off("drain", done).off("close", done);
    const done = () => {
      stopWaiting();
      resume(Effect.void);
    };
    connection.on("drain", done).on("close", done);
    return Effect.sync(stopWaiting);
  });

type StreamWriteItem =
  | { readonly kind: "data"; readonly bytes: Uint8Array }
  | { readonly kind: "eof" };

interface ActiveMuxStream {
  readonly enqueueData: (bytes: Uint8Array) => boolean;
  readonly enqueueEof: () => boolean;
  readonly addCredit: (delta: number) => void;
  readonly abort: () => Effect.Effect<void>;
}

const handler = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  if (request.headers.upgrade?.toLowerCase() !== "websocket") {
    return HttpServerResponse.text("Bad Request", { status: 400 });
  }
  const session = yield* authenticateMediaRequest(AuthTerminalOperateScope);
  const sessions = yield* SessionStore.SessionStore;
  const tunnel = yield* PreviewTunnel.PreviewTunnel;
  const openArtifact = Option.getOrUndefined(yield* Effect.serviceOption(OpenArtifact));
  const connection = NodeHttpServerRequest.toIncomingMessage(request).socket;
  const servedPort = connection.localPort;
  const canSendArtifactFeedback =
    session.scopes.includes(AuthPreviewOperateScope) &&
    session.scopes.includes(AuthOrchestrationOperateScope);

  return yield* Effect.gen(function* () {
    const muxScope = yield* Effect.scope;
    const turnedOff = yield* tunnel.watchTurnedOff;
    if (!(yield* tunnel.isEnabled)) {
      return HttpServerResponse.text("The preview tunnel is turned off on this Bottega server.", {
        status: 403,
        headers: DISABLED_HEADERS,
      });
    }

    // bottega: Guard both directions after a Connect host wakes.
    const client = yield* Effect.map(request.upgrade, sessions.guardSocket(session));
    const clientReader = yield* client.reader;
    const clientWriter = yield* client.writer;
    const writeGate = yield* Semaphore.make(1);
    const streams = new Map<number, ActiveMuxStream>();

    const sendFrame = (frame: Uint8Array) =>
      writeGate.withPermits(1)(
        Effect.gen(function* () {
          yield* clientWriter.write(frame);
          yield* drained(connection);
        }),
      );

    // Hot path: invoked on every mux OPEN frame within the already-traced upgrade request.
    const openStream = Effect.fnUntraced(function* (streamId: number, port: number) {
      if (
        streamId === 0 ||
        streams.has(streamId) ||
        streams.size >= MUX_MAX_STREAMS ||
        port < 1 ||
        port > 65_535
      ) {
        yield* sendFrame(
          encodeMuxFrame(MUX_FRAME_OPEN_ERR, streamId, Uint8Array.of(MUX_ERR_LIMIT)),
        ).pipe(Effect.ignore);
        return;
      }

      // `streamScope` owns only the loopback TCP socket; `ownerFiber` lives in `muxScope` so
      // `abort()` can interrupt `ownerFiber` without deadlocking on `streamScope` closure.
      const streamScope = yield* Scope.fork(muxScope);
      const writeItems: StreamWriteItem[] = [];
      const state = {
        sendWindow: MUX_INITIAL_WINDOW,
        recvWindow: MUX_INITIAL_WINDOW,
        recvDeliveredSinceRefill: 0,
        windowWaiter: null as Deferred.Deferred<void> | null,
        writeWaiter: null as Deferred.Deferred<void> | null,
        clientEofReceived: false,
        closed: false,
        ownerFiber: null as Fiber.Fiber<void, never> | null,
      };

      const wakeWindow = () => {
        const waiter = state.windowWaiter;
        if (waiter !== null) {
          state.windowWaiter = null;
          Deferred.doneUnsafe(waiter, Exit.void);
        }
      };

      const wakeWriter = () => {
        const waiter = state.writeWaiter;
        if (waiter !== null) {
          state.writeWaiter = null;
          Deferred.doneUnsafe(waiter, Exit.void);
        }
      };

      const cleanupStream = Effect.suspend(() => {
        if (state.closed) return Effect.void;
        state.closed = true;
        streams.delete(streamId);
        writeItems.length = 0;
        wakeWindow();
        wakeWriter();
        return Scope.close(streamScope, Exit.void).pipe(Effect.ignore);
      });

      const entry: ActiveMuxStream = {
        enqueueData: (bytes) => {
          if (state.closed) return true;
          if (state.clientEofReceived || bytes.byteLength > state.recvWindow) return false;
          state.recvWindow -= bytes.byteLength;
          writeItems.push({ kind: "data", bytes });
          wakeWriter();
          return true;
        },
        enqueueEof: () => {
          if (state.closed) return true;
          if (state.clientEofReceived) return false;
          state.clientEofReceived = true;
          writeItems.push({ kind: "eof" });
          wakeWriter();
          return true;
        },
        addCredit: (delta) => {
          if (state.closed || delta <= 0) return;
          state.sendWindow = Math.min(state.sendWindow + delta, MUX_MAX_WINDOW_BYTES);
          if (state.sendWindow > 0) wakeWindow();
        },
        abort: () =>
          cleanupStream.pipe(
            Effect.andThen(
              Effect.suspend(() =>
                state.ownerFiber !== null
                  ? Fiber.interrupt(state.ownerFiber).pipe(Effect.forkIn(muxScope), Effect.asVoid)
                  : Effect.void,
              ),
            ),
          ),
      };
      streams.set(streamId, entry);

      state.ownerFiber = yield* Effect.gen(function* () {
        const upstreamResult = yield* tunnel
          .connect({
            port,
            servedPort,
            canSendArtifactFeedback,
          })
          .pipe(Scope.provide(streamScope), Effect.result);

        if (upstreamResult._tag === "Failure") {
          const error = upstreamResult.failure;
          const code =
            error._tag === "PreviewTunnelDisabledError" ? MUX_ERR_DISABLED : MUX_ERR_PORT_REFUSED;
          yield* sendFrame(encodeMuxFrame(MUX_FRAME_OPEN_ERR, streamId, Uint8Array.of(code))).pipe(
            Effect.ignore,
          );
          return;
        }

        if (state.closed) return;

        const isArtifactService = openArtifact
          ? yield* openArtifact.isLiveServicePort(port).pipe(Effect.orElseSucceed(() => false))
          : false;

        if (state.closed) return;

        const upstream = upstreamResult.success;
        yield* sendFrame(
          encodeMuxFrame(
            MUX_FRAME_OPEN_OK,
            streamId,
            isArtifactService ? Uint8Array.of(MUX_OPEN_FLAG_ARTIFACT_SERVICE) : undefined,
          ),
        );

        const waitForWindow = Effect.suspend(() => {
          if (state.closed || state.sendWindow > 0) return Effect.void;
          if (state.windowWaiter === null) {
            state.windowWaiter = Deferred.makeUnsafe<void>();
          }
          return Deferred.await(state.windowWaiter);
        });

        const waitForWriteItem = Effect.suspend(() => {
          if (state.closed || writeItems.length > 0) return Effect.void;
          if (state.writeWaiter === null) {
            state.writeWaiter = Deferred.makeUnsafe<void>();
          }
          return Deferred.await(state.writeWaiter);
        });

        // Pump upstream loopback TCP -> multiplexed WebSocket frames capped strictly to sendWindow.
        const downstreamPump = Effect.gen(function* () {
          while (!state.closed) {
            const batch = yield* upstream.reader.pull;
            for (const chunk of batch) {
              const raw = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
              let offset = 0;
              while (offset < raw.byteLength) {
                while (!state.closed && state.sendWindow <= 0) {
                  yield* waitForWindow;
                }
                if (state.closed) return;
                const allowed = Math.min(
                  MUX_MAX_RAW_CHUNK_BYTES,
                  state.sendWindow,
                  raw.byteLength - offset,
                );
                const slice = raw.subarray(offset, offset + allowed);
                offset += allowed;
                state.sendWindow -= slice.byteLength;
                yield* sendFrame(encodeMuxDataFrame(streamId, slice));
              }
            }
          }
        }).pipe(
          Effect.matchCauseEffect({
            onFailure: () =>
              state.closed
                ? Effect.void
                : sendFrame(encodeMuxFrame(MUX_FRAME_EOF, streamId)).pipe(Effect.ignore),
            onSuccess: () => Effect.void,
          }),
        );

        // Pump client DATA/EOF frames -> upstream loopback TCP, refilling client WINDOW credits.
        const upstreamPump = Effect.gen(function* () {
          while (!state.closed) {
            if (writeItems.length === 0) {
              yield* waitForWriteItem;
              continue;
            }
            const item = writeItems.shift()!;
            if (item.kind === "eof") {
              yield* upstream.endWrite;
              return;
            }
            yield* upstream.writer.write(item.bytes);
            state.recvWindow = Math.min(
              state.recvWindow + item.bytes.byteLength,
              MUX_MAX_WINDOW_BYTES,
            );
            state.recvDeliveredSinceRefill += item.bytes.byteLength;
            if (state.recvDeliveredSinceRefill >= MUX_WINDOW_REFILL_THRESHOLD && !state.closed) {
              const delta = state.recvDeliveredSinceRefill;
              state.recvDeliveredSinceRefill = 0;
              yield* sendFrame(encodeMuxWindowFrame(streamId, delta)).pipe(Effect.ignore);
            }
          }
        }).pipe(
          Effect.tapError(() =>
            state.closed
              ? Effect.void
              : sendFrame(encodeMuxFrame(MUX_FRAME_RESET, streamId)).pipe(Effect.ignore),
          ),
        );

        yield* Effect.all([downstreamPump, upstreamPump], { concurrency: "unbounded" });
      }).pipe(Effect.ensuring(cleanupStream), Effect.ignoreCause, Effect.forkIn(muxScope));
    });

    // Hot path: invoked for every incoming binary frame on the multiplexed WebSocket. Never blocks on a single stream.
    const handleFrame = Effect.fnUntraced(function* (raw: Uint8Array) {
      if (raw.byteLength < 5) return;
      const view = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
      const type = view[0]!;
      const streamId = view.readUInt32BE(1);
      const payload = view.subarray(5);

      switch (type) {
        case MUX_FRAME_OPEN: {
          if (payload.byteLength < 2) return;
          const port = payload.readUInt16BE(0);
          yield* openStream(streamId, port);
          return;
        }
        case MUX_FRAME_DATA: {
          const stream = streams.get(streamId);
          if (!stream || payload.byteLength === 0) return;
          if (!stream.enqueueData(payload)) {
            yield* sendFrame(encodeMuxFrame(MUX_FRAME_RESET, streamId)).pipe(Effect.ignore);
            yield* stream.abort();
          }
          return;
        }
        case MUX_FRAME_DATA_DEFLATED: {
          const stream = streams.get(streamId);
          if (!stream || payload.byteLength < 4) return;
          const expectedLen = payload.readUInt32BE(0);
          if (expectedLen === 0 || expectedLen > MUX_MAX_DEFLATE_RAW_BYTES) {
            yield* sendFrame(encodeMuxFrame(MUX_FRAME_RESET, streamId)).pipe(Effect.ignore);
            yield* stream.abort();
            return;
          }
          const inflated = inflateMuxPayload(payload.subarray(4), expectedLen);
          if (inflated === null || !stream.enqueueData(inflated)) {
            yield* sendFrame(encodeMuxFrame(MUX_FRAME_RESET, streamId)).pipe(Effect.ignore);
            yield* stream.abort();
          }
          return;
        }
        case MUX_FRAME_EOF: {
          const stream = streams.get(streamId);
          if (!stream) return;
          if (!stream.enqueueEof()) {
            yield* sendFrame(encodeMuxFrame(MUX_FRAME_RESET, streamId)).pipe(Effect.ignore);
            yield* stream.abort();
          }
          return;
        }
        case MUX_FRAME_RESET: {
          const stream = streams.get(streamId);
          if (!stream) return;
          yield* stream.abort();
          return;
        }
        case MUX_FRAME_WINDOW: {
          if (payload.byteLength < 4) return;
          const delta = payload.readUInt32BE(0);
          streams.get(streamId)?.addCredit(delta);
          return;
        }
        case MUX_FRAME_PING: {
          yield* sendFrame(encodeMuxFrame(MUX_FRAME_PONG, 0, payload)).pipe(Effect.ignore);
          return;
        }
        default:
          return;
      }
    });

    const readLoop = Effect.gen(function* () {
      while (true) {
        const frames = yield* clientReader.pull;
        for (const frame of frames) {
          const bytes = typeof frame === "string" ? Buffer.from(frame, "utf8") : frame;
          yield* handleFrame(bytes);
        }
      }
    });

    yield* Effect.raceFirst(
      readLoop,
      Effect.raceFirst(
        sessions.awaitInvalidation(session.sessionId, session.proofKeyThumbprint),
        turnedOff,
      ),
    ).pipe(Effect.ignoreCause);

    return HttpServerResponse.empty();
  }).pipe(Effect.scoped);
});

export const routeLayer = HttpRouter.add("GET", PREVIEW_TUNNEL_MUX_ROUTE, handler);

/**
 * [INPUT]: Local HTTP/TCP fixtures, OpenArtifact live-port service, SessionStore, ServerSettingsService, and PreviewTunnelMux routeLayer.
 * [OUTPUT]: Integration tests covering live-verified Open Artifact service flags, raw-deflate framing, bidirectional flow control with stalled-stream isolation & blocked-writer interruption on RESET, EOF/DATA protocol enforcement, server-first EOF slot release, and auth/revocation.
 * [POS]: Verifies `/api/preview/tunnel/mux` correctness, security, and backpressure safety in-process.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeWS from "@effect/platform-node/NodeWS";
import * as NodeNet from "node:net";
import * as NodeZlib from "node:zlib";
import { expect, it } from "@effect/vitest";
import { AuthOrchestrationReadScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import { OpenArtifact } from "../openArtifact/Adapter.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import * as PreviewTunnel from "../preview/PreviewTunnel.ts";
import {
  encodeMuxFrame,
  MUX_ERR_PORT_REFUSED,
  MUX_FRAME_DATA,
  MUX_FRAME_DATA_DEFLATED,
  MUX_FRAME_EOF,
  MUX_FRAME_OPEN,
  MUX_FRAME_OPEN_ERR,
  MUX_FRAME_OPEN_OK,
  MUX_FRAME_PING,
  MUX_FRAME_PONG,
  MUX_FRAME_RESET,
  MUX_FRAME_WINDOW,
  MUX_INITIAL_WINDOW,
  MUX_MAX_STREAMS,
  MUX_OPEN_FLAG_ARTIFACT_SERVICE,
  PREVIEW_TUNNEL_MUX_ROUTE,
  routeLayer as muxRouteLayer,
} from "./previewTunnelMux.ts";

function decodeFrame(raw: Buffer) {
  return {
    type: raw[0]!,
    streamId: raw.readUInt32BE(1),
    payload: raw.subarray(5),
  };
}

function listenTcp(onConnection: (socket: NodeNet.Socket) => void) {
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{
          readonly server: NodeNet.Server;
          readonly port: number;
          readonly sockets: Set<NodeNet.Socket>;
        }>((resolve, reject) => {
          const sockets = new Set<NodeNet.Socket>();
          const server = NodeNet.createServer((socket) => {
            sockets.add(socket);
            onConnection(socket);
          });
          server.once("error", reject);
          server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            if (addr && typeof addr !== "string") resolve({ server, port: addr.port, sockets });
            else reject(new Error("TCP server missing port"));
          });
        }),
    ),
    ({ server, sockets }) =>
      Effect.promise(
        () =>
          new Promise<void>((resolve) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => resolve());
          }),
      ),
  );
}

function listenMockHttp(
  respond: (requestHead: string) => {
    readonly status: number;
    readonly contentType: string;
    readonly body: Buffer;
  },
) {
  return listenTcp((socket) => {
    let buffered = "";
    socket.on("data", (chunk) => {
      buffered += chunk.toString("utf8");
      const end = buffered.indexOf("\r\n\r\n");
      if (end < 0) return;
      const head = buffered.slice(0, end);
      const reply = respond(head);
      const statusText = reply.status === 200 ? "OK" : "Unauthorized";
      socket.end(
        Buffer.concat([
          Buffer.from(
            `HTTP/1.1 ${reply.status} ${statusText}\r\nContent-Type: ${reply.contentType}\r\nContent-Length: ${reply.body.byteLength}\r\nConnection: close\r\n\r\n`,
          ),
          reply.body,
        ]),
      );
    });
  });
}

const makeSettings = Effect.fn(function* (enablePreviewTunnel = true) {
  const current = yield* Ref.make<ServerSettings>({
    ...DEFAULT_SERVER_SETTINGS,
    enablePreviewTunnel,
  });
  const changes = yield* PubSub.unbounded<ServerSettings>();
  return Layer.mock(ServerSettingsService, {
    managedPolicy: undefined,
    getSettings: Ref.get(current),
    streamChanges: Stream.fromPubSub(changes),
    subscribeChanges: PubSub.subscribe(changes).pipe(Effect.map(Stream.fromSubscription)),
  });
});

function serveMux(options?: {
  readonly enablePreviewTunnel?: boolean;
  readonly isLiveOpenArtifactPort?: (port: number) => Effect.Effect<boolean>;
  readonly sessionInvalidated?: Effect.Effect<void>;
  readonly stalledPort?: number;
  readonly onStalledWriterInterrupted?: () => void;
}) {
  return Effect.gen(function* () {
    const settingsLayer = yield* makeSettings(options?.enablePreviewTunnel ?? true);
    const openArtifactLayer = options?.isLiveOpenArtifactPort
      ? Layer.mock(OpenArtifact)({ isLiveServicePort: options.isLiveOpenArtifactPort })
      : Layer.empty;
    const baseLayer = Layer.mergeAll(settingsLayer, openArtifactLayer);
    const realTunnelLayer = PreviewTunnel.layer.pipe(Layer.provide(baseLayer));
    const tunnelLayer =
      options?.stalledPort === undefined
        ? realTunnelLayer
        : Layer.effect(
            PreviewTunnel.PreviewTunnel,
            Effect.gen(function* () {
              const real = yield* PreviewTunnel.PreviewTunnel;
              return PreviewTunnel.PreviewTunnel.of({
                ...real,
                connect: (input) => {
                  if (input.port !== options.stalledPort) return real.connect(input);
                  const blockedWrite = Effect.never.pipe(
                    Effect.onInterrupt(() =>
                      Effect.sync(() => options.onStalledWriterInterrupted?.()),
                    ),
                  );
                  return Effect.succeed({
                    reader: { pull: Effect.never } as never,
                    writer: { write: () => blockedWrite, writeAll: () => blockedWrite } as never,
                    endWrite: Effect.void,
                  });
                },
              });
            }),
          ).pipe(Layer.provide(realTunnelLayer));
    const services = yield* Layer.build(
      HttpRouter.serve(muxRouteLayer, { disableListenLog: true }).pipe(
        Layer.provideMerge(NodeHttpServer.layerTest),
        Layer.provide(tunnelLayer),
        Layer.provide(baseLayer),
        Layer.provide(
          Layer.mock(SessionStore.SessionStore, {
            guardSocket: () => (socket) => socket,
            cookieName: "t3_session",
            legacyCookieName: undefined,
            awaitInvalidation: () => options?.sessionInvalidated ?? Effect.never,
          }),
        ),
        Layer.provide(
          Layer.mock(EnvironmentAuth.EnvironmentAuth, {
            authenticateWebSocketUpgrade: (request) =>
              Effect.succeed({
                sessionId: AuthSessionId.make("mux-test"),
                subject: "mux-test",
                method: "bearer-access-token",
                scopes: request.url.includes("wsTicket=reader")
                  ? [AuthOrchestrationReadScope]
                  : [AuthOrchestrationReadScope, AuthTerminalOperateScope],
              }),
          }),
        ),
      ),
    );
    const origin = new URL(
      HttpServer.formatAddress(Context.get(services, HttpServer.HttpServer).address),
    );
    return { origin: `ws://${origin.host}`, port: Number(origin.port) };
  });
}

function openWs(url: string) {
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<NodeWS.WebSocket>((resolve, reject) => {
          const ws = new NodeWS.WebSocket(url);
          ws.once("open", () => resolve(ws));
          ws.once("error", reject);
        }),
    ),
    (ws) => Effect.sync(() => ws.terminate()),
  );
}

function refusalStatus(url: string) {
  return Effect.promise(
    () =>
      new Promise<number>((resolve, reject) => {
        const ws = new NodeWS.WebSocket(url);
        ws.once("unexpected-response", (_req, res) => {
          ws.terminate();
          resolve(res.statusCode ?? 0);
        });
        ws.once("error", () => undefined);
        ws.once("open", () => {
          ws.terminate();
          reject(new Error("Expected upgrade refusal"));
        });
      }),
  );
}

function makeFrameReader(ws: NodeWS.WebSocket) {
  const queue: Buffer[] = [];
  const waiters: Array<(buf: Buffer) => void> = [];
  ws.on("message", (data: Buffer) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
    const waiter = waiters.shift();
    if (waiter) waiter(buf);
    else queue.push(buf);
  });
  return () =>
    new Promise<ReturnType<typeof decodeFrame>>((resolve) => {
      const next = queue.shift();
      if (next) return resolve(decodeFrame(next));
      waiters.push((buf) => resolve(decodeFrame(buf)));
    });
}

function openPayload(port: number): Buffer {
  const buf = Buffer.alloc(2);
  buf.writeUInt16BE(port, 0);
  return buf;
}

it.effect(
  "multiplexes ports, emits Open Artifact flag only for live-verified ports, deflates data, and answers PING",
  () =>
    Effect.gen(function* () {
      const repeatPayload = Buffer.from("const a = 'localhost';\n".repeat(500));

      const artifactServer = yield* listenMockHttp(() => ({
        status: 200,
        contentType: "text/javascript",
        body: repeatPayload,
      }));
      const unrelatedServer = yield* listenMockHttp(() => ({
        status: 200,
        contentType: "text/plain",
        body: Buffer.from("unrelated"),
      }));

      const { origin } = yield* serveMux({
        enablePreviewTunnel: true,
        isLiveOpenArtifactPort: (port) => Effect.succeed(port === artifactServer.port),
      });

      const ws = yield* openWs(`${origin}${PREVIEW_TUNNEL_MUX_ROUTE}`);
      const nextFrame = makeFrameReader(ws);

      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, 1, openPayload(artifactServer.port)));
      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, 2, openPayload(unrelatedServer.port)));

      const ok1 = yield* Effect.promise(nextFrame);
      const ok2 = yield* Effect.promise(nextFrame);
      expect(ok1.type).toBe(MUX_FRAME_OPEN_OK);
      expect(ok2.type).toBe(MUX_FRAME_OPEN_OK);
      const flagsByStream = new Map([
        [ok1.streamId, ok1.payload[0] ?? 0],
        [ok2.streamId, ok2.payload[0] ?? 0],
      ]);
      expect(flagsByStream.get(1)).toBe(MUX_OPEN_FLAG_ARTIFACT_SERVICE);
      expect(flagsByStream.get(2)).toBe(0);

      ws.send(
        encodeMuxFrame(
          MUX_FRAME_DATA,
          1,
          Buffer.from("GET /bundle.js HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"),
        ),
      );
      ws.send(
        encodeMuxFrame(
          MUX_FRAME_DATA,
          2,
          Buffer.from("GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"),
        ),
      );
      ws.send(encodeMuxFrame(MUX_FRAME_PING, 0, Buffer.from("hb")));

      const stream1Chunks: Buffer[] = [];
      const stream2Chunks: Buffer[] = [];
      let sawDeflated = false;
      let sawPong = false;
      let eof1 = false;
      let eof2 = false;

      while (!eof1 || !eof2 || !sawPong) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_PONG) {
          expect(frame.payload.toString("utf8")).toBe("hb");
          sawPong = true;
        } else if (frame.type === MUX_FRAME_DATA_DEFLATED && frame.streamId === 1) {
          sawDeflated = true;
          const expectedLen = frame.payload.readUInt32BE(0);
          const inflated = NodeZlib.inflateRawSync(frame.payload.subarray(4));
          expect(inflated.byteLength).toBe(expectedLen);
          stream1Chunks.push(inflated);
        } else if (frame.type === MUX_FRAME_DATA) {
          if (frame.streamId === 1) stream1Chunks.push(Buffer.from(frame.payload));
          if (frame.streamId === 2) stream2Chunks.push(Buffer.from(frame.payload));
        } else if (frame.type === MUX_FRAME_EOF) {
          if (frame.streamId === 1) eof1 = true;
          if (frame.streamId === 2) eof2 = true;
        }
      }

      expect(sawDeflated).toBe(true);
      expect(Buffer.concat(stream1Chunks).toString("utf8")).toContain(
        repeatPayload.toString("utf8"),
      );
      expect(Buffer.concat(stream2Chunks).toString("utf8")).toContain("unrelated");
    }).pipe(Effect.scoped),
);

it.effect(
  "enforces exact downstream window, isolates a stalled stream, rejects DATA/EOF after EOF, and interrupts blocked writers on RESET",
  () =>
    Effect.gen(function* () {
      const stalledPort = 54321;
      const stalledWriterInterrupted = yield* Deferred.make<void>();
      const { origin } = yield* serveMux({
        stalledPort,
        onStalledWriterInterrupted: () => {
          Deferred.doneUnsafe(stalledWriterInterrupted, Exit.void);
        },
      });
      const totalBytes = MUX_INITIAL_WINDOW + 200 * 1024;
      const bigBody = Buffer.alloc(totalBytes, 0x41);
      const bigServer = yield* listenTcp((socket) => {
        socket.once("data", () => {
          socket.end(bigBody);
        });
      });

      const fastDrainServer = yield* listenTcp((socket) => {
        socket.on("data", () => {});
        socket.on("end", () => socket.end(Buffer.from("drained")));
      });

      const ws = yield* openWs(`${origin}${PREVIEW_TUNNEL_MUX_ROUTE}`);
      const nextFrame = makeFrameReader(ws);

      // 1. Downstream strict window cap: receive up to MUX_INITIAL_WINDOW without exceeding it.
      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, 1, openPayload(bigServer.port)));
      expect((yield* Effect.promise(nextFrame)).type).toBe(MUX_FRAME_OPEN_OK);
      ws.send(encodeMuxFrame(MUX_FRAME_DATA, 1, Buffer.from("start")));

      let receivedFirstWindow = 0;
      while (receivedFirstWindow < MUX_INITIAL_WINDOW) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_DATA_DEFLATED) {
          receivedFirstWindow += NodeZlib.inflateRawSync(frame.payload.subarray(4)).byteLength;
        } else if (frame.type === MUX_FRAME_DATA) {
          receivedFirstWindow += frame.payload.byteLength;
        }
        expect(receivedFirstWindow).toBeLessThanOrEqual(MUX_INITIAL_WINDOW);
      }
      expect(receivedFirstWindow).toBe(MUX_INITIAL_WINDOW);

      // 2. Stalled stream 2 queues 100 frames (400 KiB <= 512 KiB) while its writer stays blocked.
      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, 2, openPayload(stalledPort)));
      expect((yield* Effect.promise(nextFrame)).type).toBe(MUX_FRAME_OPEN_OK);
      const chunk4k = Buffer.alloc(4 * 1024, 0x42);
      for (let i = 0; i < 100; i++) {
        ws.send(encodeMuxFrame(MUX_FRAME_DATA, 2, chunk4k));
      }

      // Stream 3 stays completely unblocked and receives server -> client WINDOW refills.
      const chunk64k = Buffer.alloc(64 * 1024, 0x43);
      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, 3, openPayload(fastDrainServer.port)));
      while (true) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_OPEN_OK && frame.streamId === 3) break;
      }
      ws.send(encodeMuxFrame(MUX_FRAME_DATA, 3, chunk64k));
      ws.send(encodeMuxFrame(MUX_FRAME_DATA, 3, chunk64k));
      ws.send(encodeMuxFrame(MUX_FRAME_EOF, 3));

      let sawClientWindowRefill = false;
      let stream3Reply = "";
      let eof3 = false;
      while (!eof3) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_WINDOW && frame.streamId === 3) {
          expect(frame.payload.readUInt32BE(0)).toBeGreaterThanOrEqual(128 * 1024);
          sawClientWindowRefill = true;
        } else if (frame.type === MUX_FRAME_DATA && frame.streamId === 3) {
          stream3Reply += frame.payload.toString("utf8");
        } else if (frame.type === MUX_FRAME_EOF && frame.streamId === 3) {
          eof3 = true;
        }
      }
      expect(sawClientWindowRefill).toBe(true);
      expect(stream3Reply).toBe("drained");

      // 3. Sending DATA after EOF (or duplicate EOF) resets only that stream AND interrupts its blocked writer!
      ws.send(encodeMuxFrame(MUX_FRAME_EOF, 2));
      ws.send(encodeMuxFrame(MUX_FRAME_DATA, 2, Buffer.from("after-eof")));
      while (true) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_RESET && frame.streamId === 2) break;
      }
      // Prove the blocked writer fiber was actually interrupted on RESET/abort!
      yield* Deferred.await(stalledWriterInterrupted);

      // 4. Duplicate EOF on a fresh stalled stream also resets it cleanly.
      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, 4, openPayload(stalledPort)));
      while (true) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_OPEN_OK && frame.streamId === 4) break;
      }
      ws.send(encodeMuxFrame(MUX_FRAME_EOF, 4));
      ws.send(encodeMuxFrame(MUX_FRAME_EOF, 4));
      while (true) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_RESET && frame.streamId === 4) break;
      }

      // 5. Refill stream 1's downstream window and verify exact completion.
      const winPayload = Buffer.alloc(4);
      winPayload.writeUInt32BE(256 * 1024, 0);
      ws.send(encodeMuxFrame(MUX_FRAME_WINDOW, 1, winPayload));

      let receivedTotal = receivedFirstWindow;
      while (true) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_DATA_DEFLATED && frame.streamId === 1) {
          receivedTotal += NodeZlib.inflateRawSync(frame.payload.subarray(4)).byteLength;
        } else if (frame.type === MUX_FRAME_DATA && frame.streamId === 1) {
          receivedTotal += frame.payload.byteLength;
        } else if (frame.type === MUX_FRAME_EOF && frame.streamId === 1) {
          break;
        }
      }
      expect(receivedTotal).toBe(totalBytes);
    }).pipe(Effect.scoped),
);

it.effect(
  "releases stream slots on server-first EOF + client RESET and cleans up on upstream write failure without deadlocking",
  () =>
    Effect.gen(function* () {
      const { origin } = yield* serveMux();
      const shortServer = yield* listenTcp((socket) => {
        socket.once("data", () => {
          socket.end(Buffer.from("ok"));
        });
      });
      const abortServer = yield* listenTcp((socket) => {
        socket.on("error", () => undefined);
        socket.resetAndDestroy();
      });

      const ws = yield* openWs(`${origin}${PREVIEW_TUNNEL_MUX_ROUTE}`);
      const nextFrame = makeFrameReader(ws);

      for (let streamId = 1; streamId <= MUX_MAX_STREAMS + 8; streamId++) {
        ws.send(encodeMuxFrame(MUX_FRAME_OPEN, streamId, openPayload(shortServer.port)));
        const ok = yield* Effect.promise(nextFrame);
        expect(ok.type).toBe(MUX_FRAME_OPEN_OK);
        ws.send(encodeMuxFrame(MUX_FRAME_DATA, streamId, Buffer.from("GET / HTTP/1.1\r\n\r\n")));
        while (true) {
          const frame = yield* Effect.promise(nextFrame);
          if (frame.type === MUX_FRAME_EOF && frame.streamId === streamId) break;
        }
        ws.send(encodeMuxFrame(MUX_FRAME_RESET, streamId));
      }

      const errStreamId = MUX_MAX_STREAMS + 100;
      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, errStreamId, openPayload(abortServer.port)));
      const first = yield* Effect.promise(nextFrame);
      if (first.type === MUX_FRAME_OPEN_OK) {
        ws.send(encodeMuxFrame(MUX_FRAME_DATA, errStreamId, Buffer.alloc(4096, 0x58)));
        const term = yield* Effect.promise(nextFrame);
        expect([MUX_FRAME_EOF, MUX_FRAME_RESET]).toContain(term.type);
        ws.send(encodeMuxFrame(MUX_FRAME_RESET, errStreamId));
      }

      ws.send(encodeMuxFrame(MUX_FRAME_PING, 0, Buffer.from("alive")));
      while (true) {
        const frame = yield* Effect.promise(nextFrame);
        if (frame.type === MUX_FRAME_PONG) {
          expect(frame.payload.toString("utf8")).toBe("alive");
          break;
        }
      }
    }).pipe(Effect.scoped),
);

it.effect(
  "enforces disabled setting, viewer scope, self-port refusal, and session revocation",
  () =>
    Effect.gen(function* () {
      const disabled = yield* serveMux({ enablePreviewTunnel: false });
      expect(yield* refusalStatus(`${disabled.origin}${PREVIEW_TUNNEL_MUX_ROUTE}`)).toBe(403);

      const revoked = yield* Deferred.make<void>();
      const enabled = yield* serveMux({
        enablePreviewTunnel: true,
        sessionInvalidated: Deferred.await(revoked),
      });
      expect(
        yield* refusalStatus(`${enabled.origin}${PREVIEW_TUNNEL_MUX_ROUTE}?wsTicket=reader`),
      ).toBe(403);

      const ws = yield* openWs(`${enabled.origin}${PREVIEW_TUNNEL_MUX_ROUTE}`);
      const nextFrame = makeFrameReader(ws);
      ws.send(encodeMuxFrame(MUX_FRAME_OPEN, 7, openPayload(enabled.port)));
      const err = yield* Effect.promise(nextFrame);
      expect(err.type).toBe(MUX_FRAME_OPEN_ERR);
      expect(err.streamId).toBe(7);
      expect(err.payload[0]).toBe(MUX_ERR_PORT_REFUSED);

      const closed = new Promise<void>((resolve) => ws.once("close", () => resolve()));
      yield* Deferred.succeed(revoked, undefined);
      yield* Effect.promise(() => closed);
    }).pipe(Effect.scoped),
);

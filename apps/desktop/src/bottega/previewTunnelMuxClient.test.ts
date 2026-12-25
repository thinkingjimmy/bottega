/**
 * [INPUT]: DesktopMuxClient and real loopback WebSocket mux test servers.
 * [OUTPUT]: Event-driven tests verifying single-socket multiplexing, bidirectional raw-deflate compression, flow control window refills, artifact-service port tracking, and error classification.
 * [POS]: Verifies Desktop's `/api/preview/tunnel/mux` wire compatibility with apps/server/src/bottega/previewTunnelMux.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeWS from "@effect/platform-node/NodeWS";
import * as NodeZlib from "node:zlib";
import type * as NodeNet from "node:net";
import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { vi } from "vite-plus/test";

import {
  DesktopMuxClient,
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
  MUX_OPEN_FLAG_ARTIFACT_SERVICE,
  encodeDesktopMuxFrame,
  type DesktopMuxOpenFailure,
  type DesktopMuxStreamHandle,
} from "./previewTunnelMuxClient.ts";

const closeWsServer = (server: NodeWS.WebSocketServer) =>
  Effect.promise(
    () =>
      new Promise<void>((resolve) => {
        for (const client of server.clients) client.terminate();
        server.close(() => resolve());
      }),
  );

const wsPort = (server: NodeWS.WebSocketServer) => (server.address() as NodeNet.AddressInfo).port;

it.live(
  "multiplexes concurrent streams on one socket, inflates/deflates payloads, refills flow windows, and tracks artifact ports",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        let connections = 0;
        let sawClientDeflated = false;
        let windowRefills = 0;
        const server = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  { port: 0, host: "127.0.0.1" },
                  () => resolve(wss),
                );
                wss.on("connection", (ws: NodeWS.WebSocket) => {
                  connections += 1;
                  ws.on("message", (raw: Buffer) => {
                    const type = raw[0]!;
                    const streamId = raw.readUInt32BE(1);
                    const payload = raw.subarray(5);
                    if (type === MUX_FRAME_OPEN) {
                      const port = payload.readUInt16BE(0);
                      if (port === 4040) {
                        ws.send(
                          encodeDesktopMuxFrame(
                            MUX_FRAME_OPEN_ERR,
                            streamId,
                            Uint8Array.of(MUX_ERR_PORT_REFUSED),
                          ),
                        );
                        return;
                      }
                      const flags =
                        port === 4100 ? Uint8Array.of(MUX_OPEN_FLAG_ARTIFACT_SERVICE) : undefined;
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_OPEN_OK, streamId, flags));
                      return;
                    }
                    if (type === MUX_FRAME_WINDOW) {
                      windowRefills += 1;
                      return;
                    }
                    if (type === MUX_FRAME_EOF) {
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_EOF, streamId));
                      return;
                    }
                    if (type === MUX_FRAME_DATA || type === MUX_FRAME_DATA_DEFLATED) {
                      let body: Buffer;
                      if (type === MUX_FRAME_DATA_DEFLATED) {
                        sawClientDeflated = true;
                        const expectedLen = payload.readUInt32BE(0);
                        body = NodeZlib.inflateRawSync(payload.subarray(4));
                        expect(body.byteLength).toBe(expectedLen);
                      } else {
                        body = Buffer.from(payload);
                      }
                      // Echo back using deflated framing when compressible.
                      const compressed = NodeZlib.deflateRawSync(body, { level: 3 });
                      const outPayload = Buffer.allocUnsafe(4 + compressed.byteLength);
                      outPayload.writeUInt32BE(body.byteLength >>> 0, 0);
                      compressed.copy(outPayload, 4);
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_DATA_DEFLATED, streamId, outPayload));
                    }
                  });
                });
              }),
          ),
          closeWsServer,
        );

        const client = new DesktopMuxClient({ pingIntervalMs: 0 });
        yield* Effect.addFinalizer(() => Effect.sync(() => client.stop()));
        const baseUrl = `ws://127.0.0.1:${wsPort(server)}/api/preview/tunnel?wsTicket=ok`;

        const runEcho = Effect.fn("test.runEcho")(function* (port: number, message: Buffer) {
          const done = yield* Deferred.make<
            | { readonly ok: true; readonly data: Buffer; readonly isArtifactService: boolean }
            | { readonly ok: false; readonly reason: string }
          >();
          const received: Array<Buffer> = [];
          let artifactFlag = false;
          client.openStream(port, baseUrl, {
            onOpen: (handle: DesktopMuxStreamHandle, isArtifactService: boolean) => {
              artifactFlag = isArtifactService;
              void handle.send(message).then(() => handle.sendEof());
            },
            onData: (chunk) => {
              received.push(chunk);
            },
            onEof: () => {
              Deferred.doneUnsafe(
                done,
                Exit.succeed({
                  ok: true,
                  data: Buffer.concat(received),
                  isArtifactService: artifactFlag,
                }),
              );
            },
            onReset: () => {
              Deferred.doneUnsafe(done, Exit.succeed({ ok: false, reason: "unexpected reset" }));
            },
            onOpenError: (failure) => {
              Deferred.doneUnsafe(
                done,
                Exit.succeed({ ok: false, reason: `open failed: ${failure}` }),
              );
            },
          });
          return yield* Deferred.await(done);
        });

        // Two concurrent streams share a single persistent WebSocket.
        const largeCompressible = Buffer.from("bottega-docs-chunk-".repeat(12_000)); // ~228 KB (> 128KB refill threshold)
        const [res1, res2] = yield* Effect.all(
          [runEcho(4100, largeCompressible), runEcho(4200, Buffer.from("plain-payload"))],
          { concurrency: "unbounded" },
        );

        expect(connections).toBe(1);
        expect(sawClientDeflated).toBe(true);
        expect(res1.ok).toBe(true);
        if (res1.ok) {
          expect(res1.isArtifactService).toBe(true);
          expect(res1.data.equals(largeCompressible)).toBe(true);
        }
        expect(res2.ok).toBe(true);
        if (res2.ok) {
          expect(res2.isArtifactService).toBe(false);
          expect(res2.data.toString("utf8")).toBe("plain-payload");
        }
        expect(client.isRecentlyVerifiedArtifactPort(4100, baseUrl)).toBe(true);
        expect(client.isRecentlyVerifiedArtifactPort(4200, baseUrl)).toBe(false);

        // Verify portRefused classification on the same mux connection.
        const refusedDeferred = yield* Deferred.make<DesktopMuxOpenFailure | "opened">();
        client.openStream(4040, baseUrl, {
          onOpen: () => Deferred.doneUnsafe(refusedDeferred, Exit.succeed("opened")),
          onData: () => undefined,
          onEof: () => undefined,
          onReset: () => undefined,
          onOpenError: (failure) => Deferred.doneUnsafe(refusedDeferred, Exit.succeed(failure)),
        });
        expect(yield* Deferred.await(refusedDeferred)).toBe("portRefused");
        expect(connections).toBe(1);

        // Verify window refill frame is emitted once >128KB is acknowledged.
        const refillDeferred = yield* Deferred.make<number>();
        let streamHandle: DesktopMuxStreamHandle | null = null;
        let bytes = 0;
        client.openStream(4100, baseUrl, {
          onOpen: (handle) => {
            streamHandle = handle;
            void handle.send(largeCompressible).then(() => handle.sendEof());
          },
          onData: (chunk) => {
            bytes += chunk.byteLength;
            streamHandle?.acknowledgeDelivered(chunk.byteLength);
          },
          onEof: () => {
            Deferred.doneUnsafe(refillDeferred, Exit.succeed(bytes));
          },
          onReset: () => Deferred.doneUnsafe(refillDeferred, Exit.succeed(-1)),
          onOpenError: () => Deferred.doneUnsafe(refillDeferred, Exit.succeed(-2)),
        });
        expect(yield* Deferred.await(refillDeferred)).toBe(largeCompressible.byteLength);
        // Send one quick stream so the server processes the WINDOW frame before asserting.
        yield* runEcho(4200, Buffer.from("sync"));
        expect(windowRefills).toBeGreaterThanOrEqual(1);
      }),
    ),
);

it.live.each([
  { status: 401, expected: "unauthorized" },
  { status: 404, expected: "unsupported" },
  { status: 403, headers: { "x-t3-tunnel-disabled": "1" }, expected: "disabled" },
] as const)(
  "classifies HTTP $status upgrade rejection as $expected",
  ({ status, headers, expected }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const server = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  {
                    port: 0,
                    host: "127.0.0.1",
                    verifyClient: (_info, done) => done(false, status, "Rejected", headers),
                  },
                  () => resolve(wss),
                );
              }),
          ),
          closeWsServer,
        );
        const client = new DesktopMuxClient({ pingIntervalMs: 0 });
        yield* Effect.addFinalizer(() => Effect.sync(() => client.stop()));
        const d = yield* Deferred.make<DesktopMuxOpenFailure | "opened">();
        client.openStream(5000, `ws://127.0.0.1:${wsPort(server)}/api/preview/tunnel?wsTicket=x`, {
          onOpen: () => Deferred.doneUnsafe(d, Exit.succeed("opened")),
          onData: () => undefined,
          onEof: () => undefined,
          onReset: () => undefined,
          onOpenError: (f) => Deferred.doneUnsafe(d, Exit.succeed(f)),
        });
        expect(yield* Deferred.await(d)).toBe(expected);
      }),
    ),
);

it.live(
  "resets only a timed-out port open individually while keeping sibling streams on the same mux socket alive",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        let connections = 0;
        let sawPing = false;
        const resetStreams: Array<number> = [];
        const hangingOpenSeen = yield* Deferred.make<number>();
        const resetSeen = yield* Deferred.make<number>();
        const server = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  { port: 0, host: "127.0.0.1" },
                  () => resolve(wss),
                );
                wss.on("connection", (ws: NodeWS.WebSocket) => {
                  connections += 1;
                  ws.on("message", (raw: Buffer) => {
                    const type = raw[0]!;
                    const streamId = raw.readUInt32BE(1);
                    const payload = raw.subarray(5);
                    if (type === MUX_FRAME_OPEN) {
                      const port = payload.readUInt16BE(0);
                      if (port === 4999) {
                        // Deliberately never answer OPEN for port 4999 to trigger openTimeout.
                        Deferred.doneUnsafe(hangingOpenSeen, Exit.succeed(streamId));
                        return;
                      }
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_OPEN_OK, streamId));
                      return;
                    }
                    if (type === MUX_FRAME_PING) {
                      sawPing = true;
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_PONG, 0, payload));
                      return;
                    }
                    if (type === MUX_FRAME_RESET) {
                      resetStreams.push(streamId);
                      Deferred.doneUnsafe(resetSeen, Exit.succeed(streamId));
                      return;
                    }
                    if (type === MUX_FRAME_DATA) {
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_DATA, streamId, payload));
                    }
                  });
                });
              }),
          ),
          closeWsServer,
        );

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        yield* Effect.addFinalizer(() => Effect.sync(() => vi.useRealTimers()));

        const client = new DesktopMuxClient({
          openTimeoutMs: 12_000,
          pingIntervalMs: 0,
          pingTimeoutMs: 4_000,
        });
        yield* Effect.addFinalizer(() => Effect.sync(() => client.stop()));
        const baseUrl = `ws://127.0.0.1:${wsPort(server)}/api/preview/tunnel?wsTicket=ok`;

        // 1. Open healthy sibling stream A and keep it open.
        const healthyOpened = yield* Deferred.make<DesktopMuxStreamHandle>();
        const healthyReply = yield* Deferred.make<string>();
        let healthyReset = false;
        client.openStream(4200, baseUrl, {
          onOpen: (handle) => Deferred.doneUnsafe(healthyOpened, Exit.succeed(handle)),
          onData: (chunk) =>
            Deferred.doneUnsafe(healthyReply, Exit.succeed(chunk.toString("utf8"))),
          onEof: () => undefined,
          onReset: () => {
            healthyReset = true;
          },
          onOpenError: () => undefined,
        });
        const healthyHandle = yield* Deferred.await(healthyOpened);

        // 2. Open hanging stream B on port 4999 and advance the fake timer past openTimeoutMs.
        const timedOutResult = yield* Deferred.make<DesktopMuxOpenFailure | "opened">();
        client.openStream(4999, baseUrl, {
          onOpen: () => Deferred.doneUnsafe(timedOutResult, Exit.succeed("opened")),
          onData: () => undefined,
          onEof: () => undefined,
          onReset: () => undefined,
          onOpenError: (failure) => Deferred.doneUnsafe(timedOutResult, Exit.succeed(failure)),
        });
        const hangingStreamId = yield* Deferred.await(hangingOpenSeen);
        vi.advanceTimersByTime(12_000);

        expect(yield* Deferred.await(timedOutResult)).toBe("portRefused");
        expect(yield* Deferred.await(resetSeen)).toBe(hangingStreamId);
        expect(resetStreams).toEqual([hangingStreamId]);

        // 3. Healthy sibling stream A must still exchange data on the same WebSocket connection.
        yield* Effect.promise(() => healthyHandle.send(Buffer.from("still-alive")));
        expect(yield* Deferred.await(healthyReply)).toBe("still-alive");
        expect(healthyReset).toBe(false);
        expect(sawPing).toBe(true);
        expect(connections).toBe(1);
      }),
    ),
);

it.live(
  "keeps a stopped DesktopMuxClient terminal so it never reconnects on subsequent calls",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        let connections = 0;
        const server = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  { port: 0, host: "127.0.0.1" },
                  () => resolve(wss),
                );
                wss.on("connection", () => {
                  connections += 1;
                });
              }),
          ),
          closeWsServer,
        );
        const client = new DesktopMuxClient({ pingIntervalMs: 0 });
        client.stop();
        expect(client.isStopped()).toBe(true);

        const baseUrl = `ws://127.0.0.1:${wsPort(server)}/api/preview/tunnel?wsTicket=ok`;
        expect(yield* Effect.promise(() => client.warm(baseUrl))).toBe("environment");

        const openErr = yield* Deferred.make<DesktopMuxOpenFailure | "opened">();
        client.openStream(4200, baseUrl, {
          onOpen: () => Deferred.doneUnsafe(openErr, Exit.succeed("opened")),
          onData: () => undefined,
          onEof: () => undefined,
          onReset: () => undefined,
          onOpenError: (failure) => Deferred.doneUnsafe(openErr, Exit.succeed(failure)),
        });
        expect(yield* Deferred.await(openErr)).toBe("environment");
        expect(connections).toBe(0);
      }),
    ),
);

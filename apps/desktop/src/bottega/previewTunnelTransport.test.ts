/**
 * [INPUT]: LoopbackTunnel, real mux + legacy WebSocket servers, DesktopEnvironment, and MacLoopbackSocketOwner.
 * [OUTPUT]: End-to-end integration tests for multiplexed transport, zero-RTT bundled/disk Open Artifact asset hits, ticket caching, lsof bypass, and legacy fallback.
 * [POS]: Verifies the full Desktop Step 1 Bottega Connect preview tunnel pipeline through LoopbackTunnel's SOCKS5 listener.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Exercises real loopback SOCKS5 sockets, temp cache dirs, and WebSocket mux endpoints.
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeWS from "@effect/platform-node/NodeWS";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeZlib from "node:zlib";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import { expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Socket from "effect/socket/Socket";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as LoopbackTunnel from "../preview/LoopbackTunnel.ts";
import * as MacLoopbackSocketOwner from "./macSocketOwner.ts";
import { createPreviewTunnelAccessCache } from "./previewTunnelAccessCache.ts";
import {
  DesktopPreviewAssetCache,
  resolveBundledOpenArtifactVendorDir,
  sha256Hex,
} from "./previewTunnelAssetCache.ts";
import {
  DesktopMuxPool,
  MUX_FRAME_DATA,
  MUX_FRAME_DATA_DEFLATED,
  MUX_FRAME_EOF,
  MUX_FRAME_OPEN,
  MUX_FRAME_OPEN_OK,
  MUX_FRAME_RESET,
  MUX_OPEN_FLAG_ARTIFACT_SERVICE,
  encodeDesktopMuxFrame,
  type DesktopMuxClient,
  type DesktopMuxStreamCallbacks,
  type DesktopMuxStreamHandle,
} from "./previewTunnelMuxClient.ts";
import { serveBottegaSocksMux } from "./previewTunnelTransport.ts";

const repoRoot = NodePath.resolve(import.meta.dirname, "../../../..");

const closeServer = (server: NodeNet.Server | NodeWS.WebSocketServer) =>
  Effect.promise(
    () =>
      new Promise<void>((resolve) => {
        if (server instanceof NodeWS.WebSocketServer) {
          for (const client of server.clients) client.terminate();
        }
        server.close(() => resolve());
      }),
  );

const serverPort = (server: NodeNet.Server | NodeWS.WebSocketServer) =>
  (server.address() as NodeNet.AddressInfo).port;

const socksHttpGet = (proxyPort: number, targetPort: number, path: string) =>
  Effect.promise(
    () =>
      new Promise<string>((resolve, reject) => {
        const socket = NodeNet.connect(proxyPort, "127.0.0.1", () => {
          socket.write(Uint8Array.of(5, 1, 0));
        });
        let phase: "greet" | "connect" | "http" = "greet";
        let buf = Buffer.alloc(0);
        const httpChunks: Array<Buffer> = [];
        socket.on("data", (chunk) => {
          if (phase === "http") {
            httpChunks.push(chunk);
            return;
          }
          buf = Buffer.concat([buf, chunk]);
          if (phase === "greet" && buf.byteLength >= 2) {
            if (buf[1] !== 0) return reject(new Error(`SOCKS greeting refused: ${buf[1]}`));
            buf = buf.subarray(2);
            phase = "connect";
            const dest = Buffer.alloc(10);
            dest.set([5, 1, 0, 1, 127, 0, 0, 1], 0);
            dest.writeUInt16BE(targetPort, 8);
            socket.write(dest);
          }
          if (phase === "connect" && buf.byteLength >= 10) {
            if (buf[1] !== 0) return reject(new Error(`SOCKS CONNECT failed: ${buf[1]}`));
            const leftover = buf.subarray(10);
            phase = "http";
            if (leftover.byteLength > 0) httpChunks.push(leftover);
            socket.write(
              `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\nConnection: keep-alive\r\n\r\n`,
            );
          }
        });
        socket.on("end", () => {
          resolve(Buffer.concat(httpChunks).toString("utf8"));
          socket.destroy();
        });
        socket.on("error", reject);
      }),
  );

it.live(
  "multiplexes over one socket, serves bundled & disk-cached Open Artifact assets with zero remote round-trips, caches tickets, and skips lsof",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateDir = yield* Effect.acquireRelease(
          Effect.promise(() =>
            NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-tunnel-e2e-")),
          ),
          (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
        );

        const vendorDir = resolveBundledOpenArtifactVendorDir(repoRoot);
        expect(vendorDir).not.toBeNull();
        const docsCss = NodeFS.readdirSync(
          NodePath.join(vendorDir!, "type-server", "editors", "docs", "assets"),
        ).find((name) => /^index-[A-Za-z0-9_-]{8}\.css$/.test(name))!;
        const bundledCssPath = `/_open-artifacts/editors/docs/assets/${docsCss}`;

        const remoteOnlyBody = Buffer.from("console.log('remote-only-newer-version');".repeat(80));
        const remoteOnlyDigest = sha256Hex(remoteOnlyBody);
        const remoteOnlyPath = `/_open-artifacts/editors/docs/assets/bottega-docs-${remoteOnlyDigest}.js`;

        let muxConnections = 0;
        const openedPorts: Array<number> = [];
        const seenHttpRequests: Array<{ readonly port: number; readonly request: string }> = [];

        const muxConnected = yield* Deferred.make<void>();
        const muxServer = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  { port: 0, host: "127.0.0.1" },
                  () => resolve(wss),
                );
                wss.on("connection", (ws: NodeWS.WebSocket, req: { url?: string }) => {
                  expect(req.url).toMatch(/^\/api\/preview\/tunnel\/mux\?wsTicket=ticket-1$/);
                  muxConnections += 1;
                  Deferred.doneUnsafe(muxConnected, Exit.void);
                  const streamPort = new Map<number, number>();
                  ws.on("message", (raw: Buffer) => {
                    const type = raw[0]!;
                    const streamId = raw.readUInt32BE(1);
                    const payload = raw.subarray(5);
                    if (type === MUX_FRAME_OPEN) {
                      const port = payload.readUInt16BE(0);
                      openedPorts.push(port);
                      streamPort.set(streamId, port);
                      ws.send(
                        encodeDesktopMuxFrame(
                          MUX_FRAME_OPEN_OK,
                          streamId,
                          Uint8Array.of(MUX_OPEN_FLAG_ARTIFACT_SERVICE),
                        ),
                      );
                      return;
                    }
                    if (type === MUX_FRAME_DATA || type === MUX_FRAME_DATA_DEFLATED) {
                      const reqBytes =
                        type === MUX_FRAME_DATA_DEFLATED
                          ? NodeZlib.inflateRawSync(payload.subarray(4))
                          : Buffer.from(payload);
                      const text = reqBytes.toString("utf8");
                      const port = streamPort.get(streamId) ?? 0;
                      seenHttpRequests.push({ port, request: text });
                      let response: Buffer;
                      if (text.startsWith("GET /a/art_docs1 ")) {
                        const body = Buffer.from("<html>shell</html>");
                        response = Buffer.concat([
                          Buffer.from(
                            `HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ${body.byteLength}\r\nConnection: close\r\n\r\n`,
                          ),
                          body,
                        ]);
                      } else if (text.startsWith(`GET ${remoteOnlyPath} `)) {
                        response = Buffer.concat([
                          Buffer.from(
                            `HTTP/1.1 200 OK\r\nContent-Type: text/javascript; charset=utf-8\r\nCache-Control: public, max-age=31536000, immutable\r\nContent-Length: ${remoteOnlyBody.byteLength}\r\nConnection: close\r\n\r\n`,
                          ),
                          remoteOnlyBody,
                        ]);
                      } else {
                        response = Buffer.from(
                          "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                      }
                      const compressed = NodeZlib.deflateRawSync(response, { level: 3 });
                      const out = Buffer.allocUnsafe(4 + compressed.byteLength);
                      out.writeUInt32BE(response.byteLength >>> 0, 0);
                      compressed.copy(out, 4);
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_DATA_DEFLATED, streamId, out));
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_EOF, streamId));
                    }
                  });
                });
              }),
          ),
          closeServer,
        );

        let accessIpcCount = 0;
        let lsofSpawnCount = 0;
        const accessQueue = yield* Queue.unbounded<{
          readonly requestId: string;
          readonly rejectedUrl?: string;
        }>();
        const fakeWindow = {
          isDestroyed: () => false,
          webContents: {
            send: (
              _channel: string,
              req: { readonly requestId: string; readonly rejectedUrl?: string },
            ) => {
              accessIpcCount += 1;
              Queue.offerUnsafe(accessQueue, req);
            },
          },
        };

        const services = yield* Layer.build(
          LoopbackTunnel.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(
                  ElectronWindow.ElectronWindow,
                  ElectronWindow.ElectronWindow.of({
                    currentMainOrFirst: Effect.succeedSome(
                      fakeWindow as unknown as Electron.BrowserWindow,
                    ),
                  } as ElectronWindow.ElectronWindow["Service"]),
                ),
                Layer.succeed(HostProcess.Platform, "darwin"),
                Layer.succeed(HostProcess.UserId, 501),
                Layer.succeed(
                  MacLoopbackSocketOwner.MacLoopbackSocketOwner,
                  MacLoopbackSocketOwner.MacLoopbackSocketOwner.of({
                    isOwnAppSocket: () => Effect.succeed(true),
                  }),
                ),
                Layer.succeed(
                  ChildProcessSpawner.ChildProcessSpawner,
                  ChildProcessSpawner.make(() => {
                    lsofSpawnCount += 1;
                    return Effect.die(
                      "lsof must not be spawned when MacLoopbackSocketOwner succeeds",
                    );
                  }),
                ),
                Layer.effect(
                  DesktopEnvironment.DesktopEnvironment,
                  Effect.map(Path.Path, (path) =>
                    DesktopEnvironment.DesktopEnvironment.of({
                      path,
                      stateDir,
                      serverRoot: repoRoot,
                    } as DesktopEnvironment.DesktopEnvironment["Service"]),
                  ),
                ),
                NodeCrypto.layerSecureRandom,
                NetService.layer,
              ),
            ),
            Layer.provide(NodeServices.layer),
          ),
        );

        const tunnel = Context.get(services, LoopbackTunnel.LoopbackTunnel);
        const baseTunnelUrl = `ws://127.0.0.1:${serverPort(muxServer)}/api/preview/tunnel?wsTicket=ticket-1`;
        const nowMs = yield* Clock.currentTimeMillis;
        yield* Queue.take(accessQueue).pipe(
          Effect.flatMap((req) =>
            tunnel.resolveAccess({
              requestId: req.requestId,
              url: baseTunnelUrl,
              expiresAtMillis: nowMs + 10 * 60_000,
              muxSupported: true,
            }),
          ),
          Effect.forever,
          Effect.forkScoped,
        );

        // 0. Proactive warm() fetches ticket and opens the persistent mux socket before any SOCKS5 request.
        yield* tunnel.warm("mini");
        yield* Deferred.await(muxConnected);
        expect(muxConnections).toBe(1);
        expect(accessIpcCount).toBe(1);

        let proxyRules = "";
        yield* tunnel.route({
          environmentId: "mini",
          session: {
            setProxy: async (config: Electron.ProxyConfig) => {
              proxyRules = config.proxyRules ?? "";
            },
            closeAllConnections: async () => undefined,
            webRequest: { onBeforeRequest: () => undefined },
          } as unknown as Electron.Session,
          tunnelled: true,
        });
        const proxyPort = Number(/socks5:\/\/127\.0\.0\.1:(\d+)/.exec(proxyRules)![1]);

        // 1. HTML entry page opens mux stream, verifies port 45100, and rewrites Connection: close.
        const htmlResp = yield* socksHttpGet(proxyPort, 45100, "/a/art_docs1");
        expect(htmlResp).toContain("<html>shell</html>");
        expect(seenHttpRequests).toHaveLength(1);
        expect(seenHttpRequests[0]!.request).toContain("Connection: close");
        expect(openedPorts).toEqual([45100]);

        // 2. Bundled docs CSS hits Tier 1 local bundle with ZERO mux OPEN frames and ZERO network bytes.
        const cssResp = yield* socksHttpGet(proxyPort, 45100, bundledCssPath);
        expect(cssResp).toContain("HTTP/1.1 200 OK");
        expect(cssResp).toContain("Cache-Control: public, max-age=31536000, immutable");
        expect(openedPorts).toEqual([45100]);
        expect(seenHttpRequests).toHaveLength(1);

        // 3. Unknown newer asset misses Tier 1, downloads compressed over the SAME mux socket, and populates Tier 2 disk cache.
        const remoteResp1 = yield* socksHttpGet(proxyPort, 45100, remoteOnlyPath);
        expect(remoteResp1).toContain(remoteOnlyBody.toString("utf8"));
        expect(openedPorts).toEqual([45100, 45100]);
        expect(seenHttpRequests).toHaveLength(2);

        // 4. Remote restarts on a brand-new port (45200): HTML verifies port 45200, then the newer asset hits port-agnostic cache with ZERO extra mux OPEN.
        const htmlResp2 = yield* socksHttpGet(proxyPort, 45200, "/a/art_docs1");
        expect(htmlResp2).toContain("<html>shell</html>");
        expect(openedPorts).toEqual([45100, 45100, 45200]);

        const remoteResp2 = yield* socksHttpGet(proxyPort, 45200, remoteOnlyPath);
        expect(remoteResp2).toContain(remoteOnlyBody.toString("utf8"));
        expect(openedPorts).toEqual([45100, 45100, 45200]);
        expect(seenHttpRequests).toHaveLength(3);

        // Exactly 1 persistent WebSocket, 1 renderer IPC round-trip, and 0 lsof spawns across all 5 requests.
        expect(muxConnections).toBe(1);
        expect(accessIpcCount).toBe(1);
        expect(lsofSpawnCount).toBe(0);
      }),
    ),
);

it.live("falls back seamlessly to legacy /api/preview/tunnel when /mux returns HTTP 404", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const legacyRequests: Array<string> = [];
      const legacyServer = yield* Effect.acquireRelease(
        Effect.promise(
          () =>
            new Promise<NodeWS.WebSocketServer>((resolve) => {
              const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                {
                  port: 0,
                  host: "127.0.0.1",
                  verifyClient: (info, done) => {
                    if ((info.req.url ?? "").startsWith("/api/preview/tunnel/mux")) {
                      done(false, 404, "Not Found");
                    } else {
                      done(true);
                    }
                  },
                },
                () => resolve(wss),
              );
              wss.on("connection", (ws: NodeWS.WebSocket, req: { url?: string }) => {
                legacyRequests.push(req.url ?? "");
                ws.on("message", () => {
                  ws.send(
                    Buffer.from(
                      "HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nlegacy",
                    ),
                  );
                  ws.close();
                });
              });
            }),
        ),
        closeServer,
      );

      const accessQueue = yield* Queue.unbounded<{ readonly requestId: string }>();
      const fakeWindow = {
        isDestroyed: () => false,
        webContents: {
          send: (_channel: string, req: { readonly requestId: string }) => {
            Queue.offerUnsafe(accessQueue, req);
          },
        },
      };

      const services = yield* Layer.build(
        LoopbackTunnel.layer.pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(
                ElectronWindow.ElectronWindow,
                ElectronWindow.ElectronWindow.of({
                  currentMainOrFirst: Effect.succeedSome(
                    fakeWindow as unknown as Electron.BrowserWindow,
                  ),
                } as ElectronWindow.ElectronWindow["Service"]),
              ),
              Layer.succeed(HostProcess.Platform, "win32"),
              Layer.succeed(HostProcess.UserId, undefined),
              NodeCrypto.layerSecureRandom,
              NetService.layer,
            ),
          ),
          Layer.provide(NodeServices.layer),
        ),
      );
      const tunnel = Context.get(services, LoopbackTunnel.LoopbackTunnel);
      const baseUrl = `ws://127.0.0.1:${serverPort(legacyServer)}/api/preview/tunnel?wsTicket=old`;
      const nowMs = yield* Clock.currentTimeMillis;
      yield* Queue.take(accessQueue).pipe(
        Effect.flatMap((req) =>
          tunnel.resolveAccess({
            requestId: req.requestId,
            url: baseUrl,
            expiresAtMillis: nowMs + 600_000,
            muxSupported: true,
          }),
        ),
        Effect.forever,
        Effect.forkScoped,
      );

      let proxyRules = "";
      yield* tunnel.route({
        environmentId: "old-mini",
        session: {
          setProxy: async (config: Electron.ProxyConfig) => {
            proxyRules = config.proxyRules ?? "";
          },
          closeAllConnections: async () => undefined,
          webRequest: { onBeforeRequest: () => undefined },
        } as unknown as Electron.Session,
        tunnelled: true,
      });
      const proxyPort = Number(/socks5:\/\/127\.0\.0\.1:(\d+)/.exec(proxyRules)![1]);

      const resp = yield* socksHttpGet(proxyPort, 43000, "/hello");
      expect(resp).toContain("legacy");
      expect(legacyRequests).toEqual(["/api/preview/tunnel?wsTicket=old&port=43000"]);
    }),
  ),
);

it.live(
  "invalidates cached tickets and persistent mux sockets immediately on route switch while the old ticket is still valid",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const makeMuxRoute = (tag: string) =>
          Effect.acquireRelease(
            Effect.promise(
              () =>
                new Promise<{ readonly server: NodeWS.WebSocketServer; readonly hits: number[] }>(
                  (resolve) => {
                    const hits: number[] = [];
                    const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                      { port: 0, host: "127.0.0.1" },
                      () => resolve({ server: wss, hits }),
                    );
                    wss.on("connection", (ws: NodeWS.WebSocket) => {
                      ws.on("message", (raw: Buffer) => {
                        const type = raw[0]!;
                        const streamId = raw.readUInt32BE(1);
                        const payload = raw.subarray(5);
                        if (type === MUX_FRAME_OPEN) {
                          hits.push(payload.readUInt16BE(0));
                          ws.send(encodeDesktopMuxFrame(MUX_FRAME_OPEN_OK, streamId));
                          return;
                        }
                        if (type === MUX_FRAME_DATA || type === MUX_FRAME_DATA_DEFLATED) {
                          const body = Buffer.from(tag);
                          const resp = Buffer.concat([
                            Buffer.from(
                              `HTTP/1.1 200 OK\r\nContent-Length: ${body.byteLength}\r\nConnection: close\r\n\r\n`,
                            ),
                            body,
                          ]);
                          ws.send(encodeDesktopMuxFrame(MUX_FRAME_DATA, streamId, resp));
                          ws.send(encodeDesktopMuxFrame(MUX_FRAME_EOF, streamId));
                        }
                      });
                    });
                  },
                ),
            ),
            ({ server }) => closeServer(server),
          );

        const routeA = yield* makeMuxRoute("route-a");
        const routeB = yield* makeMuxRoute("route-b");
        let activeUrl = `ws://127.0.0.1:${serverPort(routeA.server)}/api/preview/tunnel?wsTicket=t-a`;
        const accessQueue = yield* Queue.unbounded<{ readonly requestId: string }>();
        const fakeWindow = {
          isDestroyed: () => false,
          webContents: {
            send: (_channel: string, req: { readonly requestId: string }) => {
              Queue.offerUnsafe(accessQueue, req);
            },
          },
        };
        const services = yield* Layer.build(
          LoopbackTunnel.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(
                  ElectronWindow.ElectronWindow,
                  ElectronWindow.ElectronWindow.of({
                    currentMainOrFirst: Effect.succeedSome(
                      fakeWindow as unknown as Electron.BrowserWindow,
                    ),
                  } as ElectronWindow.ElectronWindow["Service"]),
                ),
                Layer.succeed(HostProcess.Platform, "win32"),
                Layer.succeed(HostProcess.UserId, undefined),
                NodeCrypto.layerSecureRandom,
                NetService.layer,
              ),
            ),
            Layer.provide(NodeServices.layer),
          ),
        );
        const tunnel = Context.get(services, LoopbackTunnel.LoopbackTunnel);
        const nowMs = yield* Clock.currentTimeMillis;
        yield* Queue.take(accessQueue).pipe(
          Effect.flatMap((req) =>
            tunnel.resolveAccess({
              requestId: req.requestId,
              url: activeUrl,
              expiresAtMillis: nowMs + 10 * 60_000,
              muxSupported: true,
            }),
          ),
          Effect.forever,
          Effect.forkScoped,
        );

        let proxyRules = "";
        yield* tunnel.route({
          environmentId: "mini",
          session: {
            setProxy: async (config: Electron.ProxyConfig) => {
              proxyRules = config.proxyRules ?? "";
            },
            closeAllConnections: async () => undefined,
            webRequest: { onBeforeRequest: () => undefined },
          } as unknown as Electron.Session,
          tunnelled: true,
        });
        const proxyPort = Number(/socks5:\/\/127\.0\.0\.1:(\d+)/.exec(proxyRules)![1]);

        expect(yield* socksHttpGet(proxyPort, 43100, "/first")).toContain("route-a");
        expect(routeA.hits).toEqual([43100]);

        // Switch routes while routeA's ticket still has ~10 minutes left and routeA is still reachable.
        activeUrl = `ws://127.0.0.1:${serverPort(routeB.server)}/api/preview/tunnel?wsTicket=t-b`;
        yield* tunnel.invalidate("mini");

        expect(yield* socksHttpGet(proxyPort, 43100, "/second")).toContain("route-b");
        expect(routeA.hits).toEqual([43100]);
        expect(routeB.hits).toEqual([43100]);
      }),
    ),
);

it.live(
  "recovers a cached legacy endpoint when the old route stops responding even without an HTTP 401",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const makeLegacy = (body: string) =>
          Effect.acquireRelease(
            Effect.promise(
              () =>
                new Promise<NodeWS.WebSocketServer>((resolve) => {
                  const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                    { port: 0, host: "127.0.0.1" },
                    () => resolve(wss),
                  );
                  wss.on("connection", (ws: NodeWS.WebSocket) => {
                    ws.on("message", () => {
                      ws.send(
                        Buffer.from(
                          `HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`,
                        ),
                      );
                      ws.close();
                    });
                  });
                }),
            ),
            closeServer,
          );

        const oldLegacy = yield* makeLegacy("old-legacy");
        const newLegacy = yield* makeLegacy("new-legacy");
        let activeUrl = `ws://127.0.0.1:${serverPort(oldLegacy)}/api/preview/tunnel?wsTicket=leg-1`;
        const accessQueue = yield* Queue.unbounded<{ readonly requestId: string }>();
        const fakeWindow = {
          isDestroyed: () => false,
          webContents: {
            send: (_channel: string, req: { readonly requestId: string }) => {
              Queue.offerUnsafe(accessQueue, req);
            },
          },
        };
        const services = yield* Layer.build(
          LoopbackTunnel.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(
                  ElectronWindow.ElectronWindow,
                  ElectronWindow.ElectronWindow.of({
                    currentMainOrFirst: Effect.succeedSome(
                      fakeWindow as unknown as Electron.BrowserWindow,
                    ),
                  } as ElectronWindow.ElectronWindow["Service"]),
                ),
                Layer.succeed(HostProcess.Platform, "win32"),
                Layer.succeed(HostProcess.UserId, undefined),
                NodeCrypto.layerSecureRandom,
                NetService.layer,
              ),
            ),
            Layer.provide(NodeServices.layer),
          ),
        );
        const tunnel = Context.get(services, LoopbackTunnel.LoopbackTunnel);
        const nowMs = yield* Clock.currentTimeMillis;
        yield* Queue.take(accessQueue).pipe(
          Effect.flatMap((req) =>
            tunnel.resolveAccess({
              requestId: req.requestId,
              url: activeUrl,
              expiresAtMillis: nowMs + 10 * 60_000,
              muxSupported: false,
            }),
          ),
          Effect.forever,
          Effect.forkScoped,
        );

        let proxyRules = "";
        yield* tunnel.route({
          environmentId: "legacy-mini",
          session: {
            setProxy: async (config: Electron.ProxyConfig) => {
              proxyRules = config.proxyRules ?? "";
            },
            closeAllConnections: async () => undefined,
            webRequest: { onBeforeRequest: () => undefined },
          } as unknown as Electron.Session,
          tunnelled: true,
        });
        const proxyPort = Number(/socks5:\/\/127\.0\.0\.1:(\d+)/.exec(proxyRules)![1]);

        expect(yield* socksHttpGet(proxyPort, 43200, "/a")).toContain("old-legacy");

        // Close oldLegacy without invalidating first to simulate a race before route-change IPC arrives.
        yield* closeServer(oldLegacy);
        activeUrl = `ws://127.0.0.1:${serverPort(newLegacy)}/api/preview/tunnel?wsTicket=leg-2`;

        expect(yield* socksHttpGet(proxyPort, 43200, "/b")).toContain("new-legacy");
      }),
    ),
);

it.effect(
  "closes or cancels mux streams on interruption before OPEN_OK, late onOpen arrival, and failed SOCKS reply",
  () =>
    Effect.gen(function* () {
      const accessCache = createPreviewTunnelAccessCache({
        fetch: () => Effect.succeed(null),
      });
      const assetCache = new DesktopPreviewAssetCache();
      const access = {
        url: "ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=t",
        expiresAtMillis: 600_000,
        muxSupported: true,
        fromCache: false,
      } as const;
      const idlePull = Effect.never as Effect.Effect<
        [Uint8Array, ...Uint8Array[]],
        Socket.SocketError
      >;
      const okWriter: Socket.Writer = {
        write: () => Effect.void,
        writeAll: () => Effect.void,
      } as unknown as Socket.Writer;

      // Case 1: Interrupted before OPEN_OK -> cancel callback runs AND a late onOpen still closes handle.
      let cancelCalls = 0;
      let lateCloseCalls = 0;
      let capturedCallbacks: DesktopMuxStreamCallbacks | null = null;
      const openEntered = yield* Deferred.make<void>();
      const fakePool1 = {
        isStopped: () => false,
        get: () =>
          ({
            isStopped: () => false,
            isRecentlyVerifiedArtifactPort: () => false,
            evictVerifiedArtifactPort: () => undefined,
            openStream: (_port: number, _baseUrl: string, callbacks: DesktopMuxStreamCallbacks) => {
              capturedCallbacks = callbacks;
              Deferred.doneUnsafe(openEntered, Exit.void);
              return () => {
                cancelCalls += 1;
              };
            },
          }) as unknown as DesktopMuxClient,
      } as unknown as DesktopMuxPool;

      const fiber = yield* Effect.scoped(
        serveBottegaSocksMux({
          environmentId: "mini",
          port: 44000,
          access,
          accessCache,
          muxPool: fakePool1,
          assetCache,
          pull: idlePull,
          writer: okWriter,
        }),
      ).pipe(Effect.forkChild);
      yield* Deferred.await(openEntered);
      yield* Fiber.interrupt(fiber);
      expect(cancelCalls).toBe(1);

      // Even if a late OPEN_OK fires after cancellation, the handle must be closed immediately.
      capturedCallbacks!.onOpen(
        {
          close: () => {
            lateCloseCalls += 1;
          },
        } as unknown as DesktopMuxStreamHandle,
        false,
      );
      expect(lateCloseCalls).toBe(1);

      // Case 2: OPEN_OK succeeds, then writing SOCKS REPLY_SUCCEEDED fails -> handle.close() must run.
      let replyFailCloseCalls = 0;
      const fakePool2 = {
        isStopped: () => false,
        get: () =>
          ({
            isStopped: () => false,
            isRecentlyVerifiedArtifactPort: () => false,
            evictVerifiedArtifactPort: () => undefined,
            openStream: (_port: number, _baseUrl: string, callbacks: DesktopMuxStreamCallbacks) => {
              callbacks.onOpen(
                {
                  close: () => {
                    replyFailCloseCalls += 1;
                  },
                } as unknown as DesktopMuxStreamHandle,
                false,
              );
              return () => undefined;
            },
          }) as unknown as DesktopMuxClient,
      } as unknown as DesktopMuxPool;

      const failingWriter: Socket.Writer = {
        write: () =>
          Effect.fail(
            new Socket.SocketError({
              reason: new Socket.SocketWriteError({ cause: new Error("EPIPE") }),
            }),
          ),
        writeAll: () => Effect.void,
      } as unknown as Socket.Writer;

      const failedExit = yield* Effect.scoped(
        serveBottegaSocksMux({
          environmentId: "mini",
          port: 44001,
          access,
          accessCache,
          muxPool: fakePool2,
          assetCache,
          pull: idlePull,
          writer: failingWriter,
        }),
      ).pipe(Effect.exit);
      expect(Exit.isFailure(failedExit)).toBe(true);
      expect(replyFailCloseCalls).toBe(1);
    }),
);

it.live("sends MUX_FRAME_RESET when a live mux open is cancelled before OPEN_OK arrives", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const openReceived = yield* Deferred.make<number>();
      const resetReceived = yield* Deferred.make<number>();
      const server = yield* Effect.acquireRelease(
        Effect.promise(
          () =>
            new Promise<NodeWS.WebSocketServer>((resolve) => {
              const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                { port: 0, host: "127.0.0.1" },
                () => resolve(wss),
              );
              wss.on("connection", (ws: NodeWS.WebSocket) => {
                ws.on("message", (raw: Buffer) => {
                  const type = raw[0]!;
                  const streamId = raw.readUInt32BE(1);
                  if (type === MUX_FRAME_OPEN) {
                    Deferred.doneUnsafe(openReceived, Exit.succeed(streamId));
                  } else if (type === MUX_FRAME_RESET) {
                    Deferred.doneUnsafe(resetReceived, Exit.succeed(streamId));
                  }
                });
              });
            }),
        ),
        closeServer,
      );
      const muxPool = new DesktopMuxPool({ pingIntervalMs: 0 });
      yield* Effect.addFinalizer(() => Effect.sync(() => muxPool.stopAll()));
      const accessCache = createPreviewTunnelAccessCache({ fetch: () => Effect.succeed(null) });
      const assetCache = new DesktopPreviewAssetCache();
      const fiber = yield* Effect.scoped(
        serveBottegaSocksMux({
          environmentId: "mini",
          port: 44002,
          access: {
            url: `ws://127.0.0.1:${serverPort(server)}/api/preview/tunnel?wsTicket=ok`,
            expiresAtMillis: 600_000,
            muxSupported: true,
            fromCache: false,
          },
          accessCache,
          muxPool,
          assetCache,
          pull: Effect.never as Effect.Effect<[Uint8Array, ...Uint8Array[]], Socket.SocketError>,
          writer: {
            write: () => Effect.void,
            writeAll: () => Effect.void,
          } as unknown as Socket.Writer,
        }),
      ).pipe(Effect.forkChild);

      const streamId = yield* Deferred.await(openReceived);
      yield* Fiber.interrupt(fiber);
      expect(yield* Deferred.await(resetReceived)).toBe(streamId);
    }),
  ),
);

it.live(
  "retries on the replacement pooled mux client after route invalidation mid-open and leaves zero live sockets after stopAll()",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const routeAOpenSeen = yield* Deferred.make<void>();
        const routeBClosed = yield* Deferred.make<void>();
        let routeAConnections = 0;
        let routeBConnections = 0;

        const routeAServer = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  { port: 0, host: "127.0.0.1" },
                  () => resolve(wss),
                );
                wss.on("connection", (ws: NodeWS.WebSocket) => {
                  routeAConnections += 1;
                  ws.on("message", (raw: Buffer) => {
                    if (raw[0] === MUX_FRAME_OPEN) {
                      // Hold OPEN until invalidation tears down route A mid-open.
                      Deferred.doneUnsafe(routeAOpenSeen, Exit.void);
                    }
                  });
                });
              }),
          ),
          closeServer,
        );

        const routeBServer = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  { port: 0, host: "127.0.0.1" },
                  () => resolve(wss),
                );
                wss.on("connection", (ws: NodeWS.WebSocket) => {
                  routeBConnections += 1;
                  ws.on("close", () => Deferred.doneUnsafe(routeBClosed, Exit.void));
                  ws.on("message", (raw: Buffer) => {
                    const type = raw[0]!;
                    const streamId = raw.readUInt32BE(1);
                    if (type === MUX_FRAME_OPEN) {
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_OPEN_OK, streamId));
                      ws.send(encodeDesktopMuxFrame(MUX_FRAME_EOF, streamId));
                    }
                  });
                });
              }),
          ),
          closeServer,
        );

        const routeAUrl = `ws://127.0.0.1:${serverPort(routeAServer)}/api/preview/tunnel?wsTicket=a`;
        const routeBUrl = `ws://127.0.0.1:${serverPort(routeBServer)}/api/preview/tunnel?wsTicket=b`;
        let currentUrl = routeAUrl;
        const accessCache = createPreviewTunnelAccessCache({
          fetch: () =>
            Effect.succeed({
              url: currentUrl,
              expiresAtMillis: 600_000,
              muxSupported: true,
            }),
        });
        const muxPool = new DesktopMuxPool({ pingIntervalMs: 0 });
        const assetCache = new DesktopPreviewAssetCache();

        const initialAccess = (yield* accessCache.get("mini"))!;
        const fiber = yield* Effect.scoped(
          serveBottegaSocksMux({
            environmentId: "mini",
            port: 44010,
            access: initialAccess,
            accessCache,
            muxPool,
            assetCache,
            pull: Effect.never as Effect.Effect<[Uint8Array, ...Uint8Array[]], Socket.SocketError>,
            writer: {
              write: () => Effect.void,
              writeAll: () => Effect.void,
            } as unknown as Socket.Writer,
          }),
        ).pipe(Effect.forkChild);

        // Wait until route A's OPEN is in flight, then switch routes and stop the old client.
        yield* Deferred.await(routeAOpenSeen);
        currentUrl = routeBUrl;
        accessCache.clear("mini");
        muxPool.stop("mini");

        const result = yield* Fiber.join(fiber);
        expect(result).toEqual({ handled: true });
        expect(routeAConnections).toBe(1);
        expect(routeBConnections).toBe(1);

        // stopAll() must close the replacement route B client too (no orphaned client surviving).
        muxPool.stopAll();
        yield* Deferred.await(routeBClosed);
        expect(routeBServer.clients.size).toBe(0);
      }),
    ),
);

it.live(
  "does not run stale-endpoint legacy recovery after HTTP 401 retry is already exhausted",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const seenRequests: Array<string> = [];
        let rejectAll = false;
        const legacyServer = yield* Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<NodeWS.WebSocketServer>((resolve) => {
                const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                  {
                    port: 0,
                    host: "127.0.0.1",
                    verifyClient: (info, done) => {
                      const url = info.req.url ?? "";
                      seenRequests.push(url);
                      if (rejectAll) done(false, 401, "Unauthorized");
                      else done(true);
                    },
                  },
                  () => resolve(wss),
                );
                wss.on("connection", (ws: NodeWS.WebSocket) => {
                  ws.on("message", () => {
                    ws.send(
                      Buffer.from(
                        "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
                      ),
                    );
                    ws.close();
                  });
                });
              }),
          ),
          closeServer,
        );

        let ticketSeq = 0;
        const accessQueue = yield* Queue.unbounded<{ readonly requestId: string }>();
        const fakeWindow = {
          isDestroyed: () => false,
          webContents: {
            send: (_channel: string, req: { readonly requestId: string }) => {
              Queue.offerUnsafe(accessQueue, req);
            },
          },
        };
        const services = yield* Layer.build(
          LoopbackTunnel.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(
                  ElectronWindow.ElectronWindow,
                  ElectronWindow.ElectronWindow.of({
                    currentMainOrFirst: Effect.succeedSome(
                      fakeWindow as unknown as Electron.BrowserWindow,
                    ),
                  } as ElectronWindow.ElectronWindow["Service"]),
                ),
                Layer.succeed(HostProcess.Platform, "win32"),
                Layer.succeed(HostProcess.UserId, undefined),
                NodeCrypto.layerSecureRandom,
                NetService.layer,
              ),
            ),
            Layer.provide(NodeServices.layer),
          ),
        );
        const tunnel = Context.get(services, LoopbackTunnel.LoopbackTunnel);
        const nowMs = yield* Clock.currentTimeMillis;
        yield* Queue.take(accessQueue).pipe(
          Effect.flatMap((req) => {
            ticketSeq += 1;
            return tunnel.resolveAccess({
              requestId: req.requestId,
              url: `ws://127.0.0.1:${serverPort(legacyServer)}/api/preview/tunnel?wsTicket=t${ticketSeq}`,
              expiresAtMillis: nowMs + 10 * 60_000,
              muxSupported: false,
            });
          }),
          Effect.forever,
          Effect.forkScoped,
        );

        let proxyRules = "";
        yield* tunnel.route({
          environmentId: "legacy-401",
          session: {
            setProxy: async (config: Electron.ProxyConfig) => {
              proxyRules = config.proxyRules ?? "";
            },
            closeAllConnections: async () => undefined,
            webRequest: { onBeforeRequest: () => undefined },
          } as unknown as Electron.Session,
          tunnelled: true,
        });
        const proxyPort = Number(/socks5:\/\/127\.0\.0\.1:(\d+)/.exec(proxyRules)![1]);

        // 1. Prime cache with ticket t1 so the next request has fromCache: true.
        expect(yield* socksHttpGet(proxyPort, 43300, "/ok")).toContain("ok");
        expect(seenRequests).toEqual(["/api/preview/tunnel?wsTicket=t1&port=43300"]);

        // 2. Reject every ticket with HTTP 401 -> must try t1 (cached) and t2 (1 refresh) only, never 4 dials.
        seenRequests.length = 0;
        rejectAll = true;
        const failed = yield* socksHttpGet(proxyPort, 43300, "/fail").pipe(Effect.exit);
        expect(Exit.isFailure(failed)).toBe(true);
        expect(seenRequests).toEqual([
          "/api/preview/tunnel?wsTicket=t1&port=43300",
          "/api/preview/tunnel?wsTicket=t2&port=43300",
        ]);
      }),
    ),
);

it.live(
  "aborts a verified-port fast-path request when the route switches between SOCKS success and HTTP GET without disrupting route B",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        let routeAConnections = 0;
        let routeBConnections = 0;
        let routeBResets = 0;
        const routeBStreamReady = yield* Deferred.make<void>();

        const makeArtifactMux = (onConnect: () => void, isRouteB = false) =>
          Effect.acquireRelease(
            Effect.promise(
              () =>
                new Promise<NodeWS.WebSocketServer>((resolve) => {
                  const wss: NodeWS.WebSocketServer = new NodeWS.WebSocketServer(
                    { port: 0, host: "127.0.0.1" },
                    () => resolve(wss),
                  );
                  wss.on("connection", (ws: NodeWS.WebSocket) => {
                    onConnect();
                    ws.on("message", (raw: Buffer) => {
                      const type = raw[0]!;
                      const streamId = raw.readUInt32BE(1);
                      if (type === MUX_FRAME_OPEN) {
                        ws.send(
                          encodeDesktopMuxFrame(
                            MUX_FRAME_OPEN_OK,
                            streamId,
                            Uint8Array.of(MUX_OPEN_FLAG_ARTIFACT_SERVICE),
                          ),
                        );
                        if (isRouteB) {
                          Deferred.doneUnsafe(routeBStreamReady, Exit.void);
                        }
                        return;
                      }
                      if (type === MUX_FRAME_DATA || type === MUX_FRAME_DATA_DEFLATED) {
                        const body = Buffer.from(isRouteB ? "route-b-ok" : "route-a-ok");
                        const resp = Buffer.concat([
                          Buffer.from(
                            `HTTP/1.1 200 OK\r\nContent-Length: ${body.byteLength}\r\nConnection: close\r\n\r\n`,
                          ),
                          body,
                        ]);
                        ws.send(encodeDesktopMuxFrame(MUX_FRAME_DATA, streamId, resp));
                        ws.send(encodeDesktopMuxFrame(MUX_FRAME_EOF, streamId));
                      }
                    });
                  });
                }),
            ),
            closeServer,
          );

        const routeA = yield* makeArtifactMux(() => {
          routeAConnections += 1;
        });
        const routeB = yield* makeArtifactMux(() => {
          routeBConnections += 1;
        }, true);

        const routeAUrl = `ws://127.0.0.1:${serverPort(routeA)}/api/preview/tunnel?wsTicket=a`;
        const routeBUrl = `ws://127.0.0.1:${serverPort(routeB)}/api/preview/tunnel?wsTicket=b`;
        let currentUrl = routeAUrl;
        const accessCache = createPreviewTunnelAccessCache({
          fetch: () =>
            Effect.succeed({
              url: currentUrl,
              expiresAtMillis: 600_000,
              muxSupported: true,
            }),
        });
        const muxPool = new DesktopMuxPool({ pingIntervalMs: 0 });
        yield* Effect.addFinalizer(() => Effect.sync(() => muxPool.stopAll()));
        const assetCache = new DesktopPreviewAssetCache();

        // 1. Prime route A so port 45100 is marked as a recently verified Open Artifact port.
        const accessA = (yield* accessCache.get("mini"))!;
        const primeGate = yield* Queue.unbounded<Uint8Array>();
        yield* Queue.offer(
          primeGate,
          Buffer.from("GET /a/art_prime HTTP/1.1\r\nHost: 127.0.0.1:45100\r\n\r\n"),
        );
        yield* Effect.scoped(
          serveBottegaSocksMux({
            environmentId: "mini",
            port: 45100,
            access: accessA,
            accessCache,
            muxPool,
            assetCache,
            pull: Queue.take(primeGate).pipe(Effect.map((b) => [b] as [Uint8Array])),
            writer: {
              write: () => Effect.void,
              writeAll: () => Effect.void,
            } as unknown as Socket.Writer,
          }),
        );
        expect(routeAConnections).toBe(1);
        expect(muxPool.get("mini").isRecentlyVerifiedArtifactPort(45100, routeAUrl)).toBe(true);

        // 2. Start a second request that enters the verified-port fast path and sends SOCKS success,
        //    then blocks waiting for HTTP GET bytes.
        const socksReplied = yield* Deferred.make<void>();
        const delayedGet = yield* Deferred.make<Uint8Array>();
        const fastPathFiber = yield* Effect.scoped(
          serveBottegaSocksMux({
            environmentId: "mini",
            port: 45100,
            access: accessA,
            accessCache,
            muxPool,
            assetCache,
            pull: Deferred.await(delayedGet).pipe(Effect.map((b) => [b] as [Uint8Array])),
            writer: {
              write: () => Deferred.succeed(socksReplied, undefined).pipe(Effect.asVoid),
              writeAll: () => Effect.void,
            } as unknown as Socket.Writer,
          }),
        ).pipe(Effect.forkChild);
        yield* Deferred.await(socksReplied);

        // 3. Switch to route B and open an active stream on route B's replacement client.
        currentUrl = routeBUrl;
        accessCache.clear("mini");
        muxPool.stop("mini");
        const accessB = (yield* accessCache.get("mini"))!;
        const activeRouteBStream = yield* Deferred.make<DesktopMuxStreamHandle>();
        const activeRouteBData = yield* Deferred.make<string>();
        muxPool.get("mini").openStream(45100, accessB.url, {
          onOpen: (handle) => Deferred.doneUnsafe(activeRouteBStream, Exit.succeed(handle)),
          onData: (chunk) =>
            Deferred.doneUnsafe(activeRouteBData, Exit.succeed(chunk.toString("utf8"))),
          onEof: () => undefined,
          onReset: () => {
            routeBResets += 1;
          },
          onOpenError: () => undefined,
        });
        const routeBHandle = yield* Deferred.await(activeRouteBStream);
        yield* Deferred.await(routeBStreamReady);
        expect(routeBConnections).toBe(1);

        // 4. Deliver the delayed HTTP GET on the stale fast-path socket: it must abort cleanly
        //    without reconnecting route A or tearing down route B's active stream.
        yield* Deferred.succeed(
          delayedGet,
          Buffer.from("GET /_api/session HTTP/1.1\r\nHost: 127.0.0.1:45100\r\n\r\n"),
        );
        expect(yield* Fiber.join(fastPathFiber)).toEqual({ handled: true });

        // 5. Route B's active stream must remain intact on the same connection; route A must not reconnect.
        yield* Effect.promise(() =>
          routeBHandle.send(Buffer.from("GET /alive HTTP/1.1\r\nHost: 127.0.0.1:45100\r\n\r\n")),
        );
        expect(yield* Deferred.await(activeRouteBData)).toContain("route-b-ok");
        expect(routeBResets).toBe(0);
        expect(routeAConnections).toBe(1);
        expect(routeBConnections).toBe(1);
      }),
    ),
);

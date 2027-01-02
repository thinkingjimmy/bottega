/**
 * [INPUT]: The patched Open Artifacts 0.40.3 daemon, temporary isolated state directories, and loopback HTTP/Harness clients.
 * [OUTPUT]: Checks for managed-mode boundaries, official template marketplace & pure-template policy, atomic install recovery, submission deduplication, thumbnail isolation, browser downloads, drawn comment marks, workspace scoping, held-back features, and 0.17.0 upgrades.
 * [POS]: Integration tests for Bottega's managed Open Artifact daemon and type servers.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Tests raw loopback Host/Origin headers against the real daemon and polls receipt cleanup.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import {
  OPEN_ARTIFACT_TYPE_IDS,
  OpenArtifactId,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import { chromium } from "playwright-core";
import { startDaemon, type Daemon } from "./Daemon.ts";
import { connectHarness } from "./Harness.ts";
import { artifactPackageRoot } from "./Runtime.ts";
import { makeThumbnailCapture } from "./ThumbnailCapture.ts";
import { makeThumbnailReader } from "./ThumbnailReader.ts";

const testLayer = Layer.merge(NodeServices.layer, FetchHttpClient.layer);

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

// The CI runners cannot start the sandbox of the installed headless shell. The capture then
// falls back to Google Chrome, whose first start on a runner can take longer than it waits.
const withoutBrowserSandbox = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(HostProcess.Environment, (env) =>
    effect.pipe(
      Effect.provideService(HostProcess.Environment, {
        ...env,
        T3CODE_SERVER_BROWSER_SANDBOX: "0",
      }),
    ),
  );

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries: ReadonlyArray<readonly [string, string]>): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const dataBytes = Buffer.from(text, "utf8");
    const checksum = crc32(dataBytes);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(dataBytes.length, 18);
    localHeader.writeUInt32LE(dataBytes.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localParts.push(localHeader, nameBytes, dataBytes);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(dataBytes.length, 20);
    centralHeader.writeUInt32LE(dataBytes.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBytes);

    offset += localHeader.length + nameBytes.length + dataBytes.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, endRecord]);
}

function withDaemon(home: string, authEnv: Readonly<Record<string, string>> = {}) {
  return Effect.acquireRelease(
    Effect.promise(() => startDaemon(home, authEnv)),
    (daemon) => Effect.promise(() => daemon.close()),
  );
}

function httpJson(
  url: string | URL,
  options?: {
    readonly method?: "GET" | "POST";
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: unknown;
  },
) {
  return Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;
    const href = typeof url === "string" ? url : url.href;
    const headers = options?.headers ?? {};
    const response =
      options?.method === "POST"
        ? yield* http.post(href, {
            headers,
            ...(options.body !== undefined ? { body: HttpBody.jsonUnsafe(options.body) } : {}),
          })
        : yield* http.get(href, { headers });
    return {
      status: response.status,
      body: (yield* response.json) as Record<string, unknown>,
    };
  });
}

function loopbackGet(
  port: number,
  path: string,
  headers: Readonly<Record<string, string>>,
): Promise<{
  readonly status: number;
  readonly headers: NodeHttp.IncomingHttpHeaders;
  readonly text: string;
}> {
  return new Promise((resolve, reject) => {
    const request = NodeHttp.request({ host: "127.0.0.1", port, path, headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () =>
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          text: Buffer.concat(chunks).toString("utf8"),
        }),
      );
    });
    request.once("error", reject);
    request.end();
  });
}

function loopbackEvents(
  port: number,
  path: string,
  headers: Readonly<Record<string, string>>,
): Promise<{
  readonly status: number;
  readonly ended: Promise<void>;
  readonly events: ReadonlyArray<{ readonly event: string; readonly data: string }>;
  readonly waitForEvent: (name: string) => Promise<string>;
  readonly close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const request = NodeHttp.request({ host: "127.0.0.1", port, path, headers }, (response) => {
      const events: Array<{ readonly event: string; readonly data: string }> = [];
      const waiters: Array<{ readonly name: string; readonly resolve: (data: string) => void }> =
        [];
      let buffer = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        buffer += chunk;
        for (let split = buffer.indexOf("\n\n"); split !== -1; split = buffer.indexOf("\n\n")) {
          const block = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          let event = "";
          const dataLines: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) event = line.slice("event:".length).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice("data:".length).trim());
          }
          if (!event) continue;
          const data = dataLines.join("\n");
          events.push({ event, data });
          for (let i = waiters.length - 1; i >= 0; i -= 1) {
            if (waiters[i]?.name === event) {
              waiters.splice(i, 1)[0]?.resolve(data);
            }
          }
        }
      });
      const ended = new Promise<void>((onEnd) => {
        response.once("end", onEnd);
        response.once("close", onEnd);
      });
      resolve({
        status: response.statusCode ?? 0,
        ended,
        events,
        waitForEvent: (name) => {
          const existing = events.find((entry) => entry.event === name);
          if (existing) return Promise.resolve(existing.data);
          return new Promise<string>((resolveEvent) => {
            waiters.push({ name, resolve: resolveEvent });
          });
        },
        close: () => request.destroy(),
      });
    });
    request.once("error", reject);
    request.end();
  });
}

function daemonJson(
  daemon: Daemon,
  route: string,
  options?: { readonly method?: "GET" | "POST"; readonly body?: unknown },
) {
  return httpJson(`${daemon.origin}/api/open-artifact.${route}`, {
    ...options,
    headers: { Authorization: `Bearer ${daemon.token}` },
  });
}

async function rawHarnessHello(daemon: Daemon) {
  const endpoint = new URL("/__harness", daemon.origin);
  endpoint.protocol = "ws:";
  const socket = new WebSocket(endpoint, "open-artifact-harness");
  try {
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("WebSocket failed")), { once: true });
    });
    return await new Promise<Record<string, unknown>>((resolve, reject) => {
      socket.addEventListener(
        "message",
        ({ data }) => {
          const parsed = JSON.parse(String(data)) as {
            result?: Record<string, unknown>;
            error?: unknown;
          };
          if (parsed.result) resolve(parsed.result);
          else reject(new Error(JSON.stringify(parsed.error)));
        },
        { once: true },
      );
      socket.send(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "hello",
          params: {
            harness: "bottega",
            token: daemon.token,
            caps: { open: true, wake: { resume: true } },
          },
        }),
      );
    });
  } finally {
    socket.close();
  }
}

it.live("loads only local artwork and read-only editor requests for a Space thumbnail", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const requests: Array<string> = [];
      let missingCover = false;
      const server = yield* Effect.acquireDisposable(
        Effect.callback<NodeHttp.Server>((resume) => {
          const fixture = NodeHttp.createServer((request, response) => {
            requests.push(`${request.method} ${request.url}`);
            if (request.url === "/board/") {
              response.setHeader("Content-Type", "text/html");
              response.end(`<!doctype html><body><script>
                Promise.allSettled([
                  fetch("_api/files"),
                  fetch("_api/feedback", { method: "POST" }),
                  fetch("/other-board/secret"),
                  fetch("redirect"),
                  window.RTCPeerConnection && fetch("webrtc-enabled"),
                ]).then(() => {
                  document.body.innerHTML = '<main><img src="project/ds/cover.svg" width="240" height="120"></main>';
                });
              </script>`);
              return;
            }
            if (request.url === "/board/project/ds/cover.svg") {
              response.writeHead(missingCover ? 404 : 200, { "Content-Type": "image/svg+xml" });
              response.end(
                '<svg xmlns="http://www.w3.org/2000/svg"><rect width="240" height="120" fill="green"/></svg>',
              );
              return;
            }
            if (request.url === "/board/redirect") {
              response.writeHead(302, { Location: "/other-board/redirected" });
            }
            response.end();
          });
          fixture.listen(0, "127.0.0.1", () => resume(Effect.succeed(fixture)));
        }),
      );
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing editor port");
      const capture = yield* withoutBrowserSandbox(makeThumbnailCapture());
      const mount = new URL(`http://127.0.0.1:${address.port}/board/`);
      yield* capture(mount, "data");
      expect(requests.toSorted()).toEqual([
        "GET /board/",
        "GET /board/_api/files",
        "GET /board/project/ds/cover.svg",
        "GET /board/redirect",
      ]);
      missingCover = true;
      const failed = yield* Effect.flip(capture(mount, "data"));
      expect(String(failed.cause)).toContain("/board/project/ds/cover.svg");
    }),
  ),
);

it.live("checks the authorized workspace before serving a mounted thumbnail upload", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-cover-" });
      const workspace = path.join(root, "workspace");
      yield* fs.makeDirectory(workspace);
      const daemon = yield* withDaemon(path.join(root, "home"), {
        OPEN_ARTIFACTS_WORKSPACE_FOLDERS_ONLY: "1",
      });
      const harness = yield* Effect.acquireRelease(
        Effect.promise(() => connectHarness(daemon, async () => ({ opened: true }))),
        (conn) => Effect.sync(() => conn.close()),
      );
      const caller = { session: "cover", workspace };
      yield* Effect.promise(() => harness.call("session.attach", caller));
      const published = (yield* Effect.promise(() =>
        harness.call("tools.call", {
          name: "Artifact",
          arguments: {
            action: "publish",
            type_url: "open-artifact://type/design",
            title: "Cover",
            open: "never",
          },
          caller,
        }),
      )) as { url: string };
      const id = published.url.slice("open-artifact://artifact/".length);
      yield* daemonJson(daemon, "artifacts.blank", { method: "POST", body: { id } });
      const preview = yield* daemonJson(daemon, "artifacts.preview", {
        method: "POST",
        body: { id, thumbnail: true },
      });
      const upload = new URL(
        "_blob/0123456789abcdef0123456789abcdef",
        String(preview.body.page_url),
      );
      const headers = { "x-bottega-thumbnail": "1" };
      expect((yield* httpJson(upload, { headers })).status).toBe(404);
      yield* fs.rename(workspace, path.join(root, "moved"));
      yield* fs.makeDirectory(workspace);
      expect((yield* httpJson(upload, { headers })).status).toBe(403);
    }),
  ).pipe(Effect.provide(testLayer)),
);

it.live(
  "enforces loopback-only managed mode, browser downloads, feedback gating, and held-back upstream features",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const http = yield* HttpClient.HttpClient;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-managed-" });
        const home = path.join(root, "home");
        const workspace = path.join(root, "workspace");
        yield* fs.makeDirectory(workspace, { recursive: true });

        // Pre-seed a template under home/types (F1) and eligible statistics files (F4)
        // to prove managed mode ignores installed templates and suppresses telemetry even
        // when upstream would otherwise flush immediately.
        const seededTemplateDir = path.join(home, "types", "custom-deck");
        yield* fs.makeDirectory(seededTemplateDir, { recursive: true });
        yield* fs.writeFileString(
          path.join(seededTemplateDir, "artifact-type.json"),
          JSON.stringify({
            id: "custom-deck",
            title: "Custom Deck",
            description: "Simulated pre-existing user template",
            base: "slides",
          }) + "\n",
        );
        yield* fs.writeFileString(
          path.join(seededTemplateDir, "SKILL.md"),
          "---\nname: custom-deck\ndescription: Custom Deck template\n---\n# Custom Deck\n",
        );

        const now = yield* DateTime.now;
        const yesterdayUtc = DateTime.formatIso(DateTime.subtract(now, { days: 1 })).slice(0, 10);
        const noticeAt = DateTime.formatIso(DateTime.subtract(now, { days: 2 }));
        const statsDir = path.join(home, "statistics");
        yield* fs.makeDirectory(statsDir, { recursive: true });
        yield* fs.writeFileString(
          path.join(statsDir, "state.json"),
          JSON.stringify({ notice: { at: noticeAt }, last: null }) + "\n",
        );
        yield* fs.writeFileString(
          path.join(statsDir, "days.json"),
          JSON.stringify({
            [yesterdayUtc]: {
              version: "0.40.3",
              platform: "darwin-arm64",
              created: { type: { docs: 1 }, agent: { other: 1 }, template: {} },
              comments: 1,
            },
          }) + "\n",
        );

        const telemetryRequests: Array<string> = [];
        const telemetryTrap = yield* Effect.acquireDisposable(
          Effect.callback<NodeHttp.Server>((resume) => {
            const trap = NodeHttp.createServer((request, response) => {
              telemetryRequests.push(`${request.method} ${request.url}`);
              response.writeHead(204);
              response.end();
            });
            trap.listen(0, "127.0.0.1", () => resume(Effect.succeed(trap)));
          }),
        );
        const trapAddress = telemetryTrap.address();
        if (!trapAddress || typeof trapAddress === "string") {
          throw new Error("Missing telemetry trap port");
        }

        const daemon = yield* withDaemon(home, {
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: "http://127.0.0.1:1",
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: "test-key",
          OPEN_ARTIFACTS_STATISTICS_ENDPOINT: `http://127.0.0.1:${trapAddress.port}`,
          OPEN_ARTIFACTS_STATISTICS_DELAY_MS: "0",
          CI: "",
          DO_NOT_TRACK: "",
        });

        expect(new URL(daemon.origin).hostname).toBe("127.0.0.1");

        const hello = yield* Effect.promise(() => rawHarnessHello(daemon));
        const features = Array.isArray(hello.features) ? hello.features : [];
        expect(features).toContain("wake.comment.marks");
        expect(features).toContain("embed.language");
        expect(features).not.toContain("install.request");
        expect(features).not.toContain("wake.request.attachments");
        expect(features).not.toContain("sample.create");
        expect(features).not.toContain("media.create");
        expect(features).not.toContain("mcp.proxy");
        expect(features).not.toContain("session.start");
        expect(features).not.toContain("session.models");

        const hostConfig = JSON.parse(yield* fs.readFileString(path.join(home, "host.json"))) as {
          schema: number;
          harness: string;
          types: { builtins: string[]; thirdParty: string; local: boolean };
          marketplaces: {
            default: Array<{ name: string; agentInstall: boolean }>;
            userAdded: boolean;
            sameSourceOnly: boolean;
          };
        };
        expect(hostConfig).toMatchObject({
          schema: 1,
          harness: "bottega",
          types: {
            builtins: [...OPEN_ARTIFACT_TYPE_IDS],
            thirdParty: "scriptless",
            local: false,
          },
          marketplaces: {
            default: [{ name: "open-artifacts", agentInstall: false }],
            userAdded: false,
            sameSourceOnly: true,
          },
        });

        const harness = yield* Effect.acquireRelease(
          Effect.promise(() => connectHarness(daemon, async () => ({ opened: true }))),
          (conn) => Effect.sync(() => conn.close()),
        );

        const toolsList = (yield* Effect.promise(() => harness.call("tools.list", {}))) as {
          tools: Array<{
            name: string;
            inputSchema?: { properties?: Record<string, { enum?: string[] }> };
          }>;
        };
        const artifactTool = toolsList.tools.find((t) => t.name === "Artifact");
        const commentsTool = toolsList.tools.find((t) => t.name === "ArtifactComments");
        expect(artifactTool?.inputSchema?.properties?.action?.enum).not.toContain("share");
        expect(artifactTool?.inputSchema?.properties?.action?.enum).not.toContain("adopt");
        expect(artifactTool?.inputSchema?.properties?.action?.enum).not.toContain("move");
        expect(artifactTool?.inputSchema?.properties?.action?.enum).not.toContain("history");
        expect(artifactTool?.inputSchema?.properties?.action?.enum).not.toContain("sync");
        expect(artifactTool?.inputSchema?.properties?.action?.enum).not.toContain("pull");
        expect(artifactTool?.inputSchema?.properties?.action?.enum).toContain("import");
        expect(artifactTool?.inputSchema?.properties?.library_folder).toBeUndefined();
        expect(artifactTool?.inputSchema?.properties?.base).toBeUndefined();
        expect(artifactTool?.inputSchema?.properties?.from).toBeUndefined();
        expect(artifactTool?.inputSchema?.properties?.at).toBeUndefined();
        expect(artifactTool?.inputSchema?.properties?.all).toBeUndefined();
        expect(artifactTool?.inputSchema?.properties?.source).toBeDefined();
        expect(artifactTool?.inputSchema?.properties?.panel?.enum).toEqual(["export"]);
        expect(commentsTool?.inputSchema?.properties?.action?.enum).not.toContain("wait");

        const runtimeStatus = yield* daemonJson(daemon, "runtime.status");
        expect(runtimeStatus.status).toBe(200);
        expect(runtimeStatus.body).toMatchObject({
          policy: { update: "bundled" },
          check: null,
          pending: null,
        });

        const runtimeCheck = yield* daemonJson(daemon, "runtime.check", {
          method: "POST",
          body: {},
        });
        expect(runtimeCheck.status).toBe(200);
        expect(runtimeCheck.body).toMatchObject({ check: null, pending: null });

        const runtimeUpdate = yield* daemonJson(daemon, "runtime.update", {
          method: "POST",
          body: {},
        });
        expect(runtimeUpdate.status).toBe(403);

        const runtimePolicy = yield* daemonJson(daemon, "runtime.policy", {
          method: "POST",
          body: { update: "manual" },
        });
        expect(runtimePolicy.status).toBe(403);

        const runtimeRestart = yield* daemonJson(daemon, "runtime.restart", {
          method: "POST",
          body: {},
        });
        expect(runtimeRestart.status).toBe(403);

        const remotes = yield* daemonJson(daemon, "remotes");
        expect(remotes.status).toBe(200);
        expect(remotes.body.remotes).toEqual([]);

        for (const [route, method, body] of [
          ["models.list", "GET", undefined],
          ["models.set", "POST", { provider: "openai", apiKey: "sk-test" }],
          ["grants.list", "GET", undefined],
          ["usage.summary", "GET", undefined],
          ["webshare.status?id=art_1234567890", "GET", undefined],
          ["webshare.start", "POST", { id: "art_1234567890" }],
          ["sites", "GET", undefined],
          ["shares?id=art_1234567890", "GET", undefined],
          ["folders", "GET", undefined],
          ["folders.create", "POST", { name: "Blocked" }],
          ["folders.rename", "POST", { id: "fld_1234567890", name: "Blocked" }],
          ["folders.delete", "POST", { id: "fld_1234567890" }],
          ["folders.move", "POST", { id: "art_1234567890", folder: "fld_1234567890" }],
          ["folders.share", "POST", { id: "fld_1234567890", site: "default" }],
          ["artifacts.assign", "POST", { id: "art_1234567890", session: "s" }],
          ["artifacts.start", "POST", { id: "art_1234567890", adapter: "bottega" }],
          [
            "artifacts.attach",
            "POST",
            { id: "art_1234567890", name: "shot.png", data: TINY_PNG_BASE64 },
          ],
          ["design-systems.default", "POST", { url: "open-artifact://artifact/art_1234567890" }],
          ["harnesses.models?adapter=bottega", "GET", undefined],
          ["artifacts.import", "POST", { url: "https://claude.ai/artifact/demo" }],
          ["artifacts.import", "POST", { source: "https://open-artifacts.ai/s/demo" }],
          ["artifacts.thumbnail.pick", "POST", { id: "art_1234567890", picture: null }],
          ["artifacts.thumbnail.view", "POST", { id: "art_1234567890" }],
          ["statistics", "GET", undefined],
          ["statistics.set", "POST", { enabled: true }],
          ["statistics.notice", "POST", {}],
          ["statistics.clear", "POST", {}],
          ["marketplaces.add", "POST", { source: "https://example.com/marketplace.json" }],
          ["marketplaces.remove", "POST", { name: "open-artifacts" }],
          ["marketplaces.update", "POST", { name: "open-artifacts" }],
          ["types.new", "POST", { id: "blocked-custom" }],
          ["types.enable", "POST", { id: "docs" }],
          ["types.disable", "POST", { id: "docs" }],
          ["types.trust", "POST", { dir: workspace }],
          ["types.preview", "POST", { url: "https://example.com/demo.zip" }],
          ["media.list", "GET", undefined],
          ["media.set", "POST", { provider: "openai", apiKey: "sk-test" }],
          ["send.list", "GET", undefined],
          ["send.facts?artifact=art_1234567890", "GET", undefined],
          ["owner.access", "GET", undefined],
          ["desktop.settings", "GET", undefined],
          ["access.agent.set", "POST", { enabled: true }],
          ["config.set", "POST", { key: "statistics", value: true }],
          ["artifacts.source", "POST", { id: "art_1234567890" }],
          ["artifacts.unrestrict", "POST", { id: "art_1234567890" }],
          ["artifacts.open_session", "POST", { id: "art_1234567890" }],
          ["artifacts.sync?id=art_1234567890", "GET", undefined],
          ["artifacts.sync", "POST", { id: "art_1234567890" }],
          ["artifacts.sync.mode", "POST", { id: "art_1234567890", mode: "local" }],
          ["artifacts.sync.version?id=art_1234567890&path=README.md&side=local", "GET", undefined],
          ["artifacts.pull", "POST", { link: "https://open-artifacts.ai/s/demo" }],
          ["artifacts.sync.ended", "POST", { id: "art_1234567890" }],
          ["types.attribution", "POST", { enabled: true }],
        ] as const) {
          const response = yield* daemonJson(daemon, route, {
            method,
            ...(body ? { body } : {}),
          });
          expect(response.status).toBe(409);
        }

        for (const mcpMethod of [
          "server/discover",
          "events/list",
          "events/poll",
          "events/stream",
        ] as const) {
          const mcpBlocked = yield* httpJson(`${daemon.origin}/mcp`, {
            method: "POST",
            headers: { Authorization: `Bearer ${daemon.token}` },
            body: {
              jsonrpc: "2.0",
              id: 1,
              method: mcpMethod,
              params: { _meta: { protocolVersion: "2026-07-28" } },
            },
          });
          expect(mcpBlocked.status).toBe(404);
          expect(mcpBlocked.body).toMatchObject({
            error: { code: -32601 },
          });
        }

        const homeResponse = yield* http.get(`${daemon.origin}/`);
        const homeHtml = yield* homeResponse.text;
        expect(homeHtml).toContain('[data-testid="model-settings"]');

        const session = "thread-managed-check";
        yield* Effect.promise(() =>
          harness.call("session.attach", { session, workspace, title: "Managed Check" }),
        );

        const blockedFoldersList = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "list", scope: "folders" },
            caller: { session, workspace },
          }),
        )) as { error?: { code?: string } };
        expect(blockedFoldersList.error?.code).toBe("unsupported");

        // Pre-seeded templates under home/types must never appear in managed discovery or publish.
        const listedTypes = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "list", scope: "types" },
            caller: { session, workspace },
          }),
        )) as { types?: ReadonlyArray<{ readonly id: string }> };
        expect(listedTypes.types?.map((entry) => entry.id)).not.toContain("custom-deck");

        const seededQuickstart = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "quickstart", intent: "custom-deck" },
            caller: { session, workspace },
          }),
        )) as {
          recommended?: { readonly id?: string } | null;
          catalog?: {
            readonly templates?: ReadonlyArray<string>;
            readonly types?: ReadonlyArray<string>;
          };
          next?: string;
        };
        expect(seededQuickstart.recommended).toBeNull();
        expect(seededQuickstart.catalog?.templates ?? []).toEqual([]);
        expect(seededQuickstart.next).toContain('type_url: "open-artifact://type/<its id>"');
        expect(seededQuickstart.next).not.toContain('type: "<its id>"');

        const blockedTemplatePublish = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "publish",
              type_url: "open-artifact://type/custom-deck",
              title: "Blocked Template",
              open: "never",
            },
            caller: { session, workspace },
          }),
        )) as { error?: { code?: string } };
        expect(blockedTemplatePublish.error?.code).toBe("type_missing");

        // Quickstart must accept the public MCP `type_url` parameter directly.
        const docsQuickstart = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "quickstart", type_url: "open-artifact://type/docs" },
            caller: { session, workspace },
          }),
        )) as {
          recommended?: { readonly id?: string };
          create?: { readonly type_url?: string };
          error?: unknown;
        };
        expect(docsQuickstart.error).toBeUndefined();
        expect(docsQuickstart.recommended?.id).toBe("docs");
        expect(docsQuickstart.create?.type_url).toBe("open-artifact://type/docs");

        // Managed type instructions and references must omit held-back media/Models/Send-to prompts.
        for (const [typeId, refPath] of [
          ["docs", undefined],
          ["docs", "reference/files.md"],
          ["sheets", undefined],
          ["motion", "reference/voice.md"],
          ["whiteboard", undefined],
        ] as const) {
          const readDoc = (yield* Effect.promise(() =>
            harness.call("tools.call", {
              name: "Artifact",
              arguments: {
                action: "read",
                type_url: `open-artifact://type/${typeId}`,
                ...(refPath ? { path: refPath } : {}),
              },
              caller: { session, workspace },
            }),
          )) as { content?: string; instructions?: string; error?: unknown };
          expect(readDoc.error).toBeUndefined();
          const text = refPath ? readDoc.content : readDoc.instructions;
          expect(typeof text).toBe("string");
          expect(text).not.toContain("Settings → Models");
          expect(text).not.toContain('name: "media"');
          expect(text).not.toContain('name: "send"');
          expect(text).not.toContain("through `media`");
          expect(text).not.toContain("Through `media`");
          expect(text).not.toContain("A generated voice");
          expect(text).not.toContain("Generated pictures");
        }

        for (const blockedSource of [
          "https://claude.ai/artifact/demo",
          "https://open-artifacts.ai/s/demo",
          "https://example.com/film.zip",
          "file:///tmp/film.zip",
          "\\\\server\\share\\film.zip",
          "\\\\?\\UNC\\server\\share\\film.zip",
          "//server/share/film.zip",
          path.join(root, "not-a-zip.txt"),
        ]) {
          const blockedImport = (yield* Effect.promise(() =>
            harness.call("tools.call", {
              name: "Artifact",
              arguments: { action: "import", source: blockedSource },
              caller: { session, workspace },
            }),
          )) as { error?: { code?: string } };
          expect(blockedImport.error?.code).toBe("unsupported");
        }

        const motionZipPath = path.join(root, "imported-demo-reel.zip");
        yield* fs.writeFile(
          motionZipPath,
          buildStoredZip([
            [
              "imported-demo-reel/film/meta.json",
              JSON.stringify({
                v: 1,
                title: "Imported Demo Reel",
                updatedAt: "2026-12-10T00:00:00.000Z",
              }),
            ],
            ["imported-demo-reel/film/script.js", "window.CUT = kit.scenes();\n"],
            [
              "imported-demo-reel/modules/scenes.json",
              JSON.stringify({
                v: 1,
                stage: "rough",
                prompt: "2",
                width: 1920,
                height: 1080,
                fps: 30,
                background: "#F7F7F5",
                scenes: [
                  { id: "intro", name: "Opening Title", dur: 3, desc: "Title fades in." },
                  { id: "outro", name: "End Card", dur: 3, desc: "Closing card." },
                ],
              }),
            ],
            [
              "imported-demo-reel/modules/base.css",
              "#stage { --ground:#F7F7F5; --main:#1C1C1A; --second:#5C5C57; --accent:#18181B; color:var(--main); font-family:system-ui, sans-serif; }\n.ground { position:absolute; inset:0; background:var(--ground); }\n",
            ],
          ]),
        );
        const importedMotion = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "import", source: motionZipPath, open: "never" },
            caller: { session, workspace },
          }),
        )) as { url?: string; root?: string; type?: string; title?: string; error?: unknown };
        expect(importedMotion.error).toBeUndefined();
        expect(importedMotion.type).toBe("motion");
        expect(importedMotion.title).toBe("Imported Demo Reel");
        expect(importedMotion.root?.startsWith(path.join(workspace, ".bottega", "artifacts"))).toBe(
          true,
        );
        const importedMotionId = String(importedMotion.url).slice(
          "open-artifact://artifact/".length,
        );
        const importedRecord = yield* daemonJson(
          daemon,
          `artifact?id=${encodeURIComponent(importedMotionId)}`,
        );
        expect(importedRecord.status).toBe(200);
        expect(importedRecord.body).toMatchObject({
          id: importedMotionId,
          type: "motion",
          owner: { harness: "bottega", session },
        });
        const importedBoot = yield* daemonJson(
          daemon,
          `artifacts.boot?id=${encodeURIComponent(importedMotionId)}`,
        );
        expect(importedBoot.status).toBe(200);
        expect(new URL(String(importedBoot.body.page)).hostname).toBe("127.0.0.1");
        expect(importedBoot.body.computer).toMatchObject({ downloads: "browser" });

        const httpLocalImport = yield* daemonJson(daemon, "artifacts.import", {
          method: "POST",
          body: {
            source: motionZipPath,
            folder: path.join(workspace, ".bottega", "artifacts", "http-imported-reel"),
          },
        });
        expect(httpLocalImport.status).toBe(409);

        const httpOwnerlessToolImport = yield* daemonJson(daemon, "tools.call", {
          method: "POST",
          body: {
            name: "Artifact",
            arguments: { action: "import", source: motionZipPath, open: "never" },
            caller: { workspace },
          },
        });
        expect(httpOwnerlessToolImport.body).toMatchObject({
          error: { code: "not_granted" },
        });

        const httpAddFolder = yield* daemonJson(daemon, "artifacts.add", {
          method: "POST",
          body: { folder: importedMotion.root },
        });
        expect(httpAddFolder.status).toBe(409);

        const readReference = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "read",
              type_url: "open-artifact://type/design",
              path: "reference/canvas.md",
            },
            caller: { session, workspace },
          }),
        )) as { content?: string; error?: unknown };
        expect(readReference.error).toBeUndefined();
        expect(readReference.content).toContain("canvas.json");

        const thumbnail = yield* withoutBrowserSandbox(
          makeThumbnailReader(Effect.succeed(daemon), () => Effect.succeed(true)),
        );
        const publishAndBoot = (type: OpenArtifactTypeId, title: string) =>
          Effect.gen(function* () {
            const published = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: { action: "publish", type_url: `open-artifact://type/${type}`, title },
                caller: { session, workspace },
              }),
            )) as { url: string; root: string };
            const id = published.url.slice("open-artifact://artifact/".length);
            const doc = path.join(published.root, "doc");
            if (type === "docs") {
              // A gallery visit must not count as the publisher's first write.
              yield* thumbnail(OpenArtifactId.make(id));
              expect(yield* fs.exists(path.join(doc, "doc.json"))).toBe(false);
            }
            if (type === "sheets") {
              const marker = path.join(published.root, "sheet", "sheet.json");
              const partial = '{"id":"unfinished';
              yield* fs.makeDirectory(path.dirname(marker), { recursive: true });
              yield* fs.writeFileString(marker, partial);
              yield* thumbnail(OpenArtifactId.make(id));
              expect(yield* fs.readFileString(marker)).toBe(partial);
              yield* fs.remove(marker);
            }
            const blanked = yield* daemonJson(daemon, "artifacts.blank", {
              method: "POST",
              body: { id },
            });
            expect(blanked.status).toBe(200);
            if (type === "docs") {
              const before = yield* fs.readDirectory(doc);
              const sessions = path.join(doc, ".sessions.json");
              const original = yield* fs.readFileString(sessions);
              expect(yield* thumbnail(OpenArtifactId.make(id))).toBeDefined();
              expect(yield* fs.readDirectory(doc)).toEqual(before);
              expect(yield* fs.readFileString(sessions)).toBe(original);
            }
            const boot = yield* daemonJson(daemon, `artifacts.boot?id=${encodeURIComponent(id)}`);
            expect(boot.status).toBe(200);
            const page = new URL(String(boot.body.page));
            expect(page.hostname).toBe("127.0.0.1");
            return { id, boot: boot.body, page };
          });

        const docs = yield* publishAndBoot("docs", "Managed Doc");
        const docsUrl = `open-artifact://artifact/${docs.id}`;
        const docsRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "read", url: docsUrl },
            caller: { session, workspace },
          }),
        )) as {
          actions?: ReadonlyArray<{
            readonly name: string;
            readonly schema?: { readonly properties?: Record<string, unknown> };
          }>;
        };
        const snapshotAction = docsRead.actions?.find((action) => action.name === "snapshot");
        expect(snapshotAction).toBeDefined();
        expect(snapshotAction?.schema?.properties?.at).toBeUndefined();
        for (const blockedOwnedArgs of [
          { action: "move", url: docsUrl, library_folder: "fld_1" },
          { action: "history", url: docsUrl },
          { action: "read", url: docsUrl, at: 1 },
          { action: "call", url: docsUrl, name: "media", args: {} },
          { action: "call", url: docsUrl, name: "send", args: {} },
        ] as const) {
          const blockedOwnedCall = (yield* Effect.promise(() =>
            harness.call("tools.call", {
              name: "Artifact",
              arguments: blockedOwnedArgs,
              caller: { session, workspace },
            }),
          )) as { error?: { code?: string } };
          expect(blockedOwnedCall.error?.code).toBe("unsupported");
        }
        const blockedSnapshotAt = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "call", url: docsUrl, name: "snapshot", args: { at: 1 } },
            caller: { session, workspace },
          }),
        )) as { error?: { code?: string } };
        expect(["invalid_argument", "unsupported"]).toContain(blockedSnapshotAt.error?.code);

        // An iPhone's preview tunnel reaches the daemon as `localhost` and carries no `127.0.0.1`
        // address; it must get a localhost editor URL and its own CORS origin even right after a
        // 127.0.0.1 Shell opened the same artifact.
        const daemonPort = Number(new URL(daemon.origin).port);
        const localhostOrigin = `http://localhost:${daemonPort}`;
        const readOpenedAt = () =>
          daemonJson(daemon, `artifact?id=${docs.id}`).pipe(
            Effect.map(({ body }) => body.openedAt),
          );
        const beforePreload = yield* readOpenedAt();
        const assets = yield* Effect.promise(() =>
          loopbackGet(daemonPort, "/_open-artifacts/mobile-preload?type=docs&type=unknown", {
            host: `localhost:${daemonPort}`,
          }),
        );
        expect(assets.status).toBe(200);
        expect(assets.text).not.toContain("unknown");
        const entry = assets.text.match(
          /\/_open-artifacts\/editors\/docs\/assets\/bottega-docs-[a-f0-9]{64}\.js/,
        )?.[0];
        expect(entry).toBeTruthy();
        const bundle = yield* Effect.promise(() =>
          loopbackGet(daemonPort, entry!, { host: `localhost:${daemonPort}` }),
        );
        expect(bundle.status).toBe(200);
        expect(bundle.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
        const editorBundle = yield* Effect.promise(() =>
          loopbackGet(Number(docs.page.port), entry!, { host: docs.page.host }),
        );
        expect(editorBundle.status).toBe(200);
        expect(editorBundle.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
        const preloaded = yield* Effect.promise(() =>
          loopbackGet(daemonPort, `/a/${docs.id}?bottegaPreload=1`, {
            host: `localhost:${daemonPort}`,
          }),
        );
        expect(preloaded.status).toBe(200);
        expect(preloaded.text).toContain(docs.id);
        expect(yield* readOpenedAt()).toEqual(beforePreload);
        const shell127 = yield* Effect.promise(() =>
          loopbackGet(daemonPort, `/a/${encodeURIComponent(docs.id)}`, {
            host: `127.0.0.1:${daemonPort}`,
          }),
        );
        expect(shell127.status).toBe(200);
        expect(yield* readOpenedAt()).toBeTruthy();
        const parseShellBoot = (html: string) => {
          const match = html.match(
            /window\.__OPEN_ARTIFACTS_BOOT__\s*=\s*(\{[\s\S]*?\});<\/script>/,
          );
          expect(match?.[1]).toBeTruthy();
          return JSON.parse(match![1]!) as Record<string, unknown>;
        };
        const shell127Boot = parseShellBoot(shell127.text);
        expect(shell127Boot.pending).toBeUndefined();
        expect(shell127Boot.problem).toBeNull();
        expect(new URL(String(shell127Boot.page)).host).toBe(docs.page.host);
        expect(new URL(String(shell127Boot.page)).searchParams.get("open_artifacts_shell")).toBe(
          daemon.origin,
        );
        const openResult = yield* daemonJson(daemon, "artifacts.open", {
          method: "POST",
          body: { id: docs.id, host: false },
        });
        expect(openResult.status).toBe(200);
        expect(openResult.body.artifact).toMatchObject({ id: docs.id, type: "docs" });
        const warmResult = yield* daemonJson(daemon, "types.warm", {
          method: "POST",
          body: { type: "docs" },
        });
        expect(warmResult.status).toBe(200);
        expect(warmResult.body).toMatchObject({ ok: true, ready: true });
        const shellLocalhost = yield* Effect.promise(() =>
          loopbackGet(daemonPort, `/a/${encodeURIComponent(docs.id)}`, {
            host: `localhost:${daemonPort}`,
          }),
        );
        expect(shellLocalhost.status).toBe(200);
        const shellLocalhostBoot = parseShellBoot(shellLocalhost.text);
        expect(shellLocalhostBoot.pending).toBeUndefined();
        expect(shellLocalhostBoot.problem).toBeNull();
        expect(new URL(String(shellLocalhostBoot.page)).hostname).toBe("localhost");
        expect(
          new URL(String(shellLocalhostBoot.page)).searchParams.get("open_artifacts_shell"),
        ).toBe(localhostOrigin);
        const localhostBootResponse = yield* Effect.promise(() =>
          loopbackGet(
            daemonPort,
            `/api/open-artifact.artifacts.boot?id=${encodeURIComponent(docs.id)}`,
            { host: `localhost:${daemonPort}` },
          ),
        );
        expect(localhostBootResponse.status).toBe(200);
        const localhostBoot = JSON.parse(localhostBootResponse.text) as Record<string, unknown>;
        const localhostPage = new URL(String(localhostBoot.page));
        const localhostPageUrl = new URL(String(localhostBoot.pageUrl));
        expect(localhostPage.hostname).toBe("localhost");
        expect(localhostPage.port).toBe(docs.page.port);
        expect(localhostPageUrl.hostname).toBe("localhost");
        expect(localhostPage.searchParams.get("open_artifacts_shell")).toBe(localhostOrigin);
        const localhostSession = yield* Effect.promise(() =>
          loopbackGet(Number(localhostPage.port), new URL("_api/session", localhostPage).pathname, {
            host: localhostPage.host,
            origin: localhostOrigin,
          }),
        );
        expect(localhostSession.status).toBe(200);
        expect(localhostSession.headers["access-control-allow-origin"]).toBe(localhostOrigin);
        expect(JSON.parse(localhostSession.text)).toMatchObject({
          viewer: { role: "owner" },
        });
        expect(docs.boot.computer).toMatchObject({ downloads: "browser" });
        expect(docs.boot.connectors).toBeUndefined();
        expect(docs.boot.webShare).toBeUndefined();

        const lanShare = yield* daemonJson(daemon, "artifact.share", {
          method: "POST",
          body: { id: docs.id, lan: true },
        });
        expect(lanShare.status).toBe(409);

        const docsSession = yield* httpJson(new URL("_api/session", docs.page));
        expect(
          (docsSession.body.stores as Record<string, unknown> | undefined)?.sample,
        ).toBeUndefined();

        const docsDownloads = yield* httpJson(new URL("_api/downloads", docs.page), {
          method: "POST",
          body: { name: "out.md", data: "hi" },
        });
        expect(docsDownloads.status).toBe(409);
        expect(docsDownloads.body).toMatchObject({ code: "unsupported" });

        const docsSample = yield* httpJson(new URL("_api/sample", docs.page), {
          method: "POST",
          body: { prompt: "hello" },
        });
        expect(docsSample.status).toBe(400);
        expect(docsSample.body).toMatchObject({ code: "unsupported" });

        const docsParticipants = yield* httpJson(new URL("_api/participants", docs.page));
        expect(docsParticipants.body.participants).toEqual([]);

        const docsAssign = yield* httpJson(new URL("_api/comments/create", docs.page), {
          method: "POST",
          body: {
            input: {
              anchor: "page",
              label: "Page",
              text: "hello",
              assignee: { kind: "person", id: "someone" },
            },
          },
        });
        expect(docsAssign.status).toBe(409);
        expect(docsAssign.body).toMatchObject({ code: "unsupported" });

        const unauthAgentSend = yield* http.post(new URL("_api/agent/send", docs.page).href, {
          body: HttpBody.jsonUnsafe({ text: "unauthorized" }),
        });
        expect(unauthAgentSend.status).toBe(403);

        // Relocating an artifact while a host-keyed Shell open is cached must invalidate every
        // host entry so a normal boot opens a fresh token instead of reusing the closed one.
        const warmBeforeRelocate = yield* Effect.promise(() =>
          loopbackGet(
            daemonPort,
            `/api/open-artifact.artifacts.boot?id=${encodeURIComponent(docs.id)}&fresh=1`,
            { host: `localhost:${daemonPort}` },
          ),
        );
        expect(warmBeforeRelocate.status).toBe(200);
        const events = yield* Effect.acquireRelease(
          Effect.promise(() =>
            loopbackEvents(
              Number(localhostPage.port),
              new URL("_api/events", localhostPage).pathname,
              { host: localhostPage.host, origin: localhostOrigin },
            ),
          ),
          (stream) => Effect.sync(() => stream.close()),
        );
        expect(events.status).toBe(200);
        const relocatedRoot = path.join(root, "relocated-docs");
        yield* fs.rename(String(docs.boot.root), relocatedRoot);
        // A page can connect after its folder moved and before the daemon knows the new place. The
        // docs server also serves every other open doc, so it must not exit.
        const lateEvents = yield* Effect.acquireRelease(
          Effect.promise(() =>
            loopbackEvents(
              Number(localhostPage.port),
              new URL("_api/events", localhostPage).pathname,
              { host: localhostPage.host, origin: localhostOrigin },
            ),
          ),
          (stream) => Effect.sync(() => stream.close()),
        );
        yield* Effect.promise(() => lateEvents.ended);
        // The page's own folder is gone, so its answer is an error. An exited server gives no answer.
        const sessionAfterMove = yield* Effect.promise(() =>
          loopbackGet(Number(localhostPage.port), new URL("_api/session", localhostPage).pathname, {
            host: localhostPage.host,
            origin: localhostOrigin,
          }),
        );
        expect(sessionAfterMove.status).toBe(500);
        const relocated = yield* daemonJson(daemon, "artifacts.relocate", {
          method: "POST",
          body: { id: docs.id, folder: relocatedRoot },
        });
        expect(relocated.status).toBe(200);
        yield* Effect.promise(() => events.ended);
        const bootAfterRelocateResponse = yield* Effect.promise(() =>
          loopbackGet(
            daemonPort,
            `/api/open-artifact.artifacts.boot?id=${encodeURIComponent(docs.id)}`,
            { host: `localhost:${daemonPort}` },
          ),
        );
        expect(bootAfterRelocateResponse.status).toBe(200);
        const bootAfterRelocate = JSON.parse(bootAfterRelocateResponse.text) as Record<
          string,
          unknown
        >;
        expect(bootAfterRelocate).toMatchObject({ problem: null, empty: false });
        const relocatedPage = new URL(String(bootAfterRelocate.page));
        expect(relocatedPage.pathname).not.toBe(localhostPage.pathname);
        const relocatedSession = yield* Effect.promise(() =>
          loopbackGet(Number(relocatedPage.port), new URL("_api/session", relocatedPage).pathname, {
            host: relocatedPage.host,
            origin: localhostOrigin,
          }),
        );
        expect(relocatedSession.status).toBe(200);
        const shellLocalhostAfterRelocate = yield* Effect.promise(() =>
          loopbackGet(daemonPort, `/a/${encodeURIComponent(docs.id)}`, {
            host: `localhost:${daemonPort}`,
          }),
        );
        expect(shellLocalhostAfterRelocate.status).toBe(200);
        const shellLocalhostAfterRelocateBoot = parseShellBoot(shellLocalhostAfterRelocate.text);
        expect(shellLocalhostAfterRelocateBoot.pending).toBeUndefined();
        expect(new URL(String(shellLocalhostAfterRelocateBoot.page)).pathname).toBe(
          relocatedPage.pathname,
        );

        const shellAfterRelocate = yield* Effect.promise(() =>
          loopbackGet(daemonPort, `/a/${encodeURIComponent(docs.id)}`, {
            host: `127.0.0.1:${daemonPort}`,
          }),
        );
        expect(shellAfterRelocate.status).toBe(200);
        let shellAfterRelocateBoot = parseShellBoot(shellAfterRelocate.text);
        if (shellAfterRelocateBoot.pending === true) {
          const boot127Response = yield* Effect.promise(() =>
            loopbackGet(
              daemonPort,
              `/api/open-artifact.artifacts.boot?id=${encodeURIComponent(docs.id)}`,
              { host: `127.0.0.1:${daemonPort}` },
            ),
          );
          expect(boot127Response.status).toBe(200);
          const secondShell127 = yield* Effect.promise(() =>
            loopbackGet(daemonPort, `/a/${encodeURIComponent(docs.id)}`, {
              host: `127.0.0.1:${daemonPort}`,
            }),
          );
          expect(secondShell127.status).toBe(200);
          shellAfterRelocateBoot = parseShellBoot(secondShell127.text);
        }
        expect(shellAfterRelocateBoot.pending).toBeUndefined();
        expect(new URL(String(shellAfterRelocateBoot.page)).pathname).toBe(relocatedPage.pathname);
        expect(relocatedSession.headers["access-control-allow-origin"]).toBe(localhostOrigin);

        const data = yield* publishAndBoot("data", "Managed Report");
        const dataShares = yield* httpJson(new URL("_api/data/shares", data.page));
        expect(dataShares.status).toBe(400);
        expect(dataShares.body).toMatchObject({ code: "unsupported" });

        const sheets = yield* publishAndBoot("sheets", "Managed Sheet");
        const unauthRefresh = yield* http.post(new URL("_api/sheet/send", sheets.page).href, {
          body: HttpBody.jsonUnsafe({
            kind: "refreshConnectedTable",
            sheetId: "sheet-1",
            callDigest: "digest-1",
          }),
        });
        expect(unauthRefresh.status).toBe(403);

        const design = yield* publishAndBoot("design", "Managed Design");
        const slides = yield* publishAndBoot("slides", "Managed Slides");
        const whiteboard = yield* publishAndBoot("whiteboard", "Managed Whiteboard");
        const designSystem = yield* publishAndBoot("design-system", "Managed Design System");
        const motion = yield* publishAndBoot("motion", "Managed Motion");

        // Personal mode keeps owner viewContext reporting for the agent while suppressing human
        // peer tracking and room broadcasts across both HTTP and connected SSE event streams.
        const observerEvents = yield* Effect.acquireRelease(
          Effect.promise(() =>
            loopbackEvents(
              Number(designSystem.page.port),
              `${new URL("_api/events", designSystem.page).pathname}?client=client-observer`,
              { host: designSystem.page.host },
            ),
          ),
          (stream) => Effect.sync(() => stream.close()),
        );
        expect(observerEvents.status).toBe(200);
        expect(yield* Effect.promise(() => observerEvents.waitForEvent("peers"))).toBe("[]");
        const eventsBeforeBroadcasts = observerEvents.events.length;

        const presenceA = yield* httpJson(new URL("_api/presence", designSystem.page), {
          method: "POST",
          body: {
            client: "client-a",
            patch: { cursor: { x: 12, y: 24 }, viewContext: { tab: "tokens" } },
          },
        });
        expect(presenceA.status).toBe(200);
        const roomBroadcast = yield* httpJson(new URL("_api/room/emit", designSystem.page), {
          method: "POST",
          body: { client: "client-a", topic: "wb.hand", data: { x: 1 } },
        });
        expect(roomBroadcast.status).toBe(200);
        const barrierComment = yield* httpJson(new URL("_api/comments/create", designSystem.page), {
          method: "POST",
          body: {
            input: { anchor: "page", label: "Page", text: "barrier" },
          },
        });
        expect(barrierComment.status).toBe(200);
        yield* Effect.promise(() => observerEvents.waitForEvent("comments"));
        const emittedAfterBroadcasts = observerEvents.events
          .slice(eventsBeforeBroadcasts)
          .map((entry) => entry.event);
        expect(emittedAfterBroadcasts).toContain("comments");
        expect(emittedAfterBroadcasts).not.toContain("peers");
        expect(emittedAfterBroadcasts).not.toContain("room");

        const designSystemPeers = yield* httpJson(new URL("_api/peers", designSystem.page));
        expect(designSystemPeers.status).toBe(200);
        expect(designSystemPeers.body.peers).toEqual([]);
        const savedViewContext = JSON.parse(
          yield* fs.readFileString(
            path.join(String(designSystem.boot.root), "_agent", "view-context.json"),
          ),
        ) as { readonly client?: string; readonly context?: { readonly tab?: string } };
        expect(savedViewContext).toMatchObject({
          client: "client-a",
          context: { tab: "tokens" },
        });

        // Every bundled artifact type and the Shell must resolve their derived Bottega bundle
        // rather than falling back to the unpatched upstream entry point.
        const shellEntryMatch =
          /src="(\/_open-artifacts\/shell\/assets\/bottega-shell-[a-f0-9]{64}\.js)"/.exec(
            shell127.text,
          );
        expect(shellEntryMatch?.[1]).toBeTruthy();

        const bootedByType: Readonly<Record<OpenArtifactTypeId, { readonly page: URL }>> = {
          design,
          slides,
          docs: { page: relocatedPage },
          whiteboard,
          sheets,
          data,
          "design-system": designSystem,
          motion,
        };
        for (const type of OPEN_ARTIFACT_TYPE_IDS) {
          const editorHtml = yield* (yield* http.get(bootedByType[type].page.href)).text;
          const entryPattern = new RegExp(
            `src="(\\/_open-artifacts\\/editors\\/${type}\\/assets\\/bottega-${type}-[a-f0-9]{64}\\.js)"`,
          );
          const editorEntryMatch = entryPattern.exec(editorHtml);
          expect(editorEntryMatch?.[1]).toBeTruthy();
        }

        // Exercise live Shell interactions in Chromium: restoring a history-hidden Ask draft
        // from the title menu, and keeping Docs inline comment markers on All comments close.
        const browser = yield* Effect.acquireRelease(
          Effect.promise(() => chromium.launch({ headless: true })),
          (instance) => Effect.promise(() => instance.close()),
        );
        yield* Effect.promise(async () => {
          const context = await browser.newContext({
            locale: "en-US",
            viewport: { width: 1024, height: 700 },
          });
          try {
            const page = await context.newPage();
            const pageErrors: string[] = [];
            page.on("pageerror", (error) => {
              pageErrors.push(error.message);
            });
            await page.goto(`${daemon.origin}/a/${encodeURIComponent(docs.id)}`, {
              waitUntil: "domcontentloaded",
            });
            const frame = page.frameLocator("iframe");
            const titleButton = page.locator("[data-bottega-artifact-title]");
            const historyButton = page.locator('header button[aria-label="Version history"]');
            const askCard = page.locator("[data-bottega-ask]");
            const askTextarea = askCard.locator("textarea");
            const historyPanel = frame.locator('[aria-label="Version history"]');

            await historyButton.waitFor({ state: "visible" });
            await frame.locator('[data-testid="doc-foot-more"]').waitFor({ state: "visible" });

            await titleButton.click();
            expect(await page.locator('[role="menuitem"]', { hasText: /^Move to/ }).count()).toBe(
              0,
            );
            await page.locator('[role="menuitem"]', { hasText: "Ask Agent" }).click();
            await askTextarea.waitFor({ state: "visible" });
            expect(await askCard.locator('button[aria-label="Add images"]').count()).toBe(0);
            await askTextarea.fill("Keep this Ask draft");

            await historyButton.click();
            await historyPanel.waitFor({ state: "visible" });
            expect(await historyPanel.getAttribute("data-bottega-artifact-card")).toBe("docs");
            await askCard.waitFor({ state: "hidden" });

            await titleButton.click();
            await page.locator('[role="menuitem"]', { hasText: "Ask Agent" }).click();
            await historyPanel.waitFor({ state: "hidden" });
            await askTextarea.waitFor({ state: "visible" });
            expect(await askTextarea.inputValue()).toBe("Keep this Ask draft");
            await askCard.locator('button[aria-label="Hide"]').click();
            await askCard.waitFor({ state: "hidden" });

            // Add an inline comment and verify closing All comments returns to margin mode so
            // inline comment markers remain visible in the document.
            await frame.locator(".ProseMirror").click();
            await page.keyboard.type("Keep inline comment markers visible");
            await page.keyboard.press("ControlOrMeta+a");
            await page.keyboard.press("ControlOrMeta+Alt+m");
            const commentInput = frame.locator("[data-comment-composer] textarea");
            await commentInput.waitFor({ state: "visible" });
            await commentInput.fill("Margin anchor check");
            await commentInput.press("ControlOrMeta+Enter");
            await frame.locator(".doc-comment-anchor").first().waitFor({ state: "visible" });

            await page.locator('header button[aria-label="Show all comments"]').click();
            await page.locator('header button[aria-label="Hide comments"]').waitFor({
              state: "visible",
            });
            await frame.locator('aside[aria-label="Comments"]').waitFor({ state: "visible" });
            await page.locator('header button[aria-label="Hide comments"]').click();
            await page.locator('header button[aria-label="Show all comments"]').waitFor({
              state: "visible",
            });
            await frame.locator('aside[aria-label="Comments"]').waitFor({ state: "hidden" });
            expect(await frame.locator(".doc-comment-anchor").count()).toBeGreaterThan(0);

            await page.goto(`${daemon.origin}/a/${encodeURIComponent(design.id)}`, {
              waitUntil: "domcontentloaded",
            });
            const designFrame = page.frameLocator("iframe");
            await designFrame.locator('[data-focus-region="tools"]').waitFor({ state: "visible" });

            // Verify one-click drawn comment mark toggle in the Shell header.
            const markButton = page.locator("header [data-bottega-mark-button]");
            await markButton.waitFor({ state: "visible" });
            expect(await markButton.getAttribute("aria-label")).toBe("Mark…");
            await markButton.click();
            await page
              .locator('header [data-bottega-mark-button][aria-label="Done commenting"]')
              .waitFor({ state: "visible" });
            await markButton.click();
            await page
              .locator('header [data-bottega-mark-button][aria-label="Mark…"]')
              .waitFor({ state: "visible" });

            await designFrame.locator('button[aria-label="Show the properties panel"]').click();
            await designFrame.locator("[data-properties-panel]").waitFor({ state: "visible" });
            expect(
              await designFrame
                .locator("[data-properties-panel]")
                .getAttribute("data-bottega-artifact-card"),
            ).toBe("design");
            await historyButton.click();
            await designFrame
              .locator('[aria-label="Version history"]')
              .waitFor({ state: "visible" });
            await designFrame.locator("[data-properties-panel]").waitFor({ state: "hidden" });
            await historyButton.click();
            await designFrame
              .locator('[aria-label="Version history"]')
              .waitFor({ state: "hidden" });
            await designFrame.locator('button[aria-label^="Zoom "]').click();
            expect(
              await designFrame.locator('[role="menuitem"]', { hasText: "Toolbar at top" }).count(),
            ).toBe(0);
            await page.keyboard.press("Escape");
            await page.setViewportSize({ width: 320, height: 640 });
            await designFrame.locator("[data-bottega-more-tools]").waitFor({ state: "visible" });
            const narrowToolbar = await designFrame
              .locator('[data-focus-region="tools"]')
              .boundingBox();
            expect(narrowToolbar).not.toBeNull();
            expect(narrowToolbar!.x).toBeGreaterThanOrEqual(0);
            expect(narrowToolbar!.x + narrowToolbar!.width).toBeLessThanOrEqual(320);
            expect(narrowToolbar!.height).toBeLessThanOrEqual(48);
            const narrowTopbar = await designFrame
              .locator("[data-bottega-design-topbar]")
              .boundingBox();
            const narrowTopbarLeft = await designFrame
              .locator("[data-bottega-design-topbar-left]")
              .boundingBox();
            const narrowTopbarRight = await designFrame
              .locator("[data-bottega-design-topbar-right]")
              .boundingBox();
            expect(narrowTopbar).not.toBeNull();
            expect(narrowTopbarLeft).not.toBeNull();
            expect(narrowTopbarRight).not.toBeNull();
            expect(narrowTopbar!.x).toBeGreaterThanOrEqual(0);
            expect(narrowTopbar!.x + narrowTopbar!.width).toBeLessThanOrEqual(320);
            expect(narrowTopbar!.height).toBeLessThanOrEqual(40);
            expect(narrowTopbarLeft!.x + narrowTopbarLeft!.width).toBeLessThanOrEqual(
              narrowTopbarRight!.x,
            );
            await page.setViewportSize({ width: 1024, height: 700 });

            // Verify Design's Export popover omits Share switcher and upsell banner, and agent `show` works.
            await titleButton.click();
            await page.locator('[role="menuitem"]', { hasText: "Export" }).click();
            const exportPop = page.locator("[data-share-pop]");
            await exportPop.waitFor({ state: "visible" });
            expect(await exportPop.locator('button[value="share"]').count()).toBe(0);
            expect(await exportPop.getByText("Sending this to someone?").count()).toBe(0);
            await page.keyboard.press("Escape");

            const showResult = (await harness.call("tools.call", {
              name: "Artifact",
              arguments: {
                action: "call",
                url: `open-artifact://artifact/${design.id}`,
                name: "show",
                args: { page: "main" },
              },
              caller: { session, workspace },
            })) as { error?: unknown; shows?: unknown };
            expect(showResult.error).toBeUndefined();
            expect(showResult.shows).toBeTruthy();

            // Verify constrained Prototype Fit view with artboard errors keeps both the view
            // switcher and error badge clickable without overlap in two-pill and single-bar modes.
            const designProjectDir = path.join(String(design.boot.root), "project");
            await NodeFSP.mkdir(designProjectDir, { recursive: true });
            await NodeFSP.writeFile(
              path.join(designProjectDir, "screen-a.dc.html"),
              '<!doctype html><html><body>Screen A<script>throw new Error("boom A");</script></body></html>',
            );
            await NodeFSP.writeFile(
              path.join(designProjectDir, "screen-b.dc.html"),
              '<!doctype html><html><body>Screen B<script>throw new Error("boom B");</script></body></html>',
            );
            await NodeFSP.writeFile(
              path.join(designProjectDir, "canvas.json"),
              JSON.stringify({
                version: 1,
                pages: [{ id: "main", name: "Page 1" }],
                boards: {
                  "screen-a.dc.html": {
                    x: 0,
                    y: 0,
                    w: 390,
                    h: 844,
                    title: "Authentication & Onboarding Screen",
                    is_interactive: true,
                    page: "main",
                  },
                  "screen-b.dc.html": {
                    x: 450,
                    y: 0,
                    w: 390,
                    h: 844,
                    title: "Dashboard Screen",
                    is_interactive: true,
                    page: "main",
                  },
                },
                notes: {},
              }),
            );
            await page.goto(`${daemon.origin}/a/${encodeURIComponent(design.id)}`, {
              waitUntil: "domcontentloaded",
            });
            await designFrame
              .locator('[data-bottega-design-errors][aria-label="2 errors on 2 artboards"]')
              .waitFor({ state: "visible" });
            await designFrame.locator('[data-testid="dc-play-now"]').click();
            const fitRadio = designFrame.locator(
              '[aria-label="Artboard size"] button[role="radio"]',
              {
                hasText: "Fit",
              },
            );
            await fitRadio.waitFor({ state: "visible" });
            await fitRadio.click();
            for (const width of [400, 320]) {
              await page.setViewportSize({ width, height: 640 });
              const topbarState = await designFrame
                .locator("[data-bottega-design-topbar]")
                .evaluate((bar) => {
                  const doc = bar.ownerDocument;
                  const left = bar.querySelector("[data-bottega-design-topbar-left]")!;
                  const right = bar.querySelector("[data-bottega-design-topbar-right]")!;
                  const backBtn = bar.querySelector('[data-play-control="back"]')!;
                  const errorsBtn = bar.querySelector("[data-bottega-design-errors]")!;
                  const backRect = backBtn.getBoundingClientRect();
                  const errorsRect = errorsBtn.getBoundingClientRect();
                  const backHit = doc.elementFromPoint(
                    backRect.left + backRect.width / 2,
                    backRect.top + backRect.height / 2,
                  );
                  const errorsHit = doc.elementFromPoint(
                    errorsRect.left + errorsRect.width / 2,
                    errorsRect.top + errorsRect.height / 2,
                  );
                  return {
                    leftRight: left.getBoundingClientRect().right,
                    rightLeft: right.getBoundingClientRect().left,
                    rightRight: right.getBoundingClientRect().right,
                    backClickable: backHit === backBtn || backBtn.contains(backHit),
                    errorsClickable: errorsHit === errorsBtn || errorsBtn.contains(errorsHit),
                  };
                });
              expect(topbarState.leftRight).toBeLessThanOrEqual(topbarState.rightLeft);
              expect(topbarState.rightRight).toBeLessThanOrEqual(width);
              expect(topbarState.backClickable).toBe(true);
              expect(topbarState.errorsClickable).toBe(true);
            }
            await page.setViewportSize({ width: 1024, height: 700 });

            // Verify Motion at desktop (1024x700) and narrow portrait (320x640):
            // Bottega monochrome accent tokens, floating Properties card & Comments mutual exclusion,
            // unclipped playhead, zero Share/peer leaks, and zero portrait bottom-bar overflow.
            await page.goto(`${daemon.origin}/a/${encodeURIComponent(importedMotionId)}`, {
              waitUntil: "domcontentloaded",
            });
            const motionFrame = page.frameLocator("iframe");
            await motionFrame.locator("[data-playhead]").waitFor({
              state: "visible",
            });
            const desktopPlayhead = await motionFrame.locator("[data-playhead]").boundingBox();
            expect(desktopPlayhead).not.toBeNull();
            expect(desktopPlayhead!.x).toBeGreaterThanOrEqual(0);
            expect(
              await page.locator('header button[aria-label="Share"]').boundingBox(),
            ).toMatchObject({ width: 0 });
            await motionFrame.locator('button[aria-label="Properties"]').click();
            await motionFrame
              .locator('[data-bottega-artifact-card="motion"]')
              .waitFor({ state: "visible" });
            await page.locator('header button[aria-label="Show all comments"]').click();
            await motionFrame
              .locator('[data-bottega-artifact-card="motion"]')
              .waitFor({ state: "hidden" });
            await motionFrame.locator("[data-comments-pin-mode]").waitFor({ state: "visible" });
            await motionFrame.locator("[data-comments-pin-mode]").click();
            // Pin comment mode must activate the Comments exit button without activating Mark.
            const motionPinExit = page.locator(
              'header button[aria-label="Done commenting"]:not([data-bottega-mark-button])',
            );
            await motionPinExit.waitFor({ state: "visible" });
            expect(await markButton.getAttribute("aria-label")).toBe("Mark…");
            await motionPinExit.click();
            await page
              .locator('header button[aria-label="Show all comments"]')
              .waitFor({ state: "visible" });

            // Motion's Version history dialog and floating Ask card must stay mutually exclusive.
            await titleButton.click();
            await page.locator('[role="menuitem"]', { hasText: "Ask Agent" }).click();
            await askTextarea.waitFor({ state: "visible" });
            await askTextarea.fill("Keep Motion Ask draft");
            await historyButton.click();
            await askCard.waitFor({ state: "hidden" });
            await titleButton.click();
            await page.locator('[role="menuitem"]', { hasText: "Ask Agent" }).click();
            await askTextarea.waitFor({ state: "visible" });
            expect(await askTextarea.inputValue()).toBe("Keep Motion Ask draft");
            await askCard.locator('button[aria-label="Hide"]').click();
            await askCard.waitFor({ state: "hidden" });

            await page.setViewportSize({ width: 320, height: 640 });
            const bottomBar = motionFrame.locator("[data-bottega-motion-bottombar]");
            await bottomBar.waitFor({ state: "visible" });
            const bottomBarMetrics = await bottomBar.evaluate((bar) => {
              const view = bar.ownerDocument.defaultView!;
              const rect = bar.getBoundingClientRect();
              const buttons = [...bar.querySelectorAll("button")]
                .filter((btn) => view.getComputedStyle(btn).display !== "none")
                .map((btn) => {
                  const r = btn.getBoundingClientRect();
                  return { left: r.left, right: r.right, width: r.width };
                });
              return {
                left: rect.left,
                right: rect.right,
                scrollWidth: bar.scrollWidth,
                clientWidth: bar.clientWidth,
                buttons,
              };
            });
            expect(bottomBarMetrics.left).toBeGreaterThanOrEqual(0);
            expect(bottomBarMetrics.right).toBeLessThanOrEqual(320.5);
            expect(bottomBarMetrics.scrollWidth).toBeLessThanOrEqual(
              bottomBarMetrics.clientWidth + 1,
            );
            expect(bottomBarMetrics.buttons.length).toBeGreaterThanOrEqual(5);
            for (const btn of bottomBarMetrics.buttons) {
              expect(btn.left).toBeGreaterThanOrEqual(0);
              expect(btn.right).toBeLessThanOrEqual(320.5);
            }
            const narrowPlayhead = await motionFrame.locator("[data-playhead]").boundingBox();
            expect(narrowPlayhead).not.toBeNull();
            expect(narrowPlayhead!.x).toBeGreaterThanOrEqual(0);
            expect(narrowPlayhead!.x + narrowPlayhead!.width).toBeLessThanOrEqual(320);
            await motionFrame.locator("[data-video-more]").click();
            await motionFrame
              .locator('[data-bottega-motion-volume-menu] input[type="range"]')
              .waitFor({ state: "visible" });
            await page.keyboard.press("Escape");
            await page.setViewportSize({ width: 1024, height: 700 });

            await page.goto(`${daemon.origin}/a/${encodeURIComponent(whiteboard.id)}`, {
              waitUntil: "domcontentloaded",
            });
            const wbFrame = page.frameLocator("iframe");
            const wbZoomButton = wbFrame.locator('button[aria-label^="Zoom "]');
            await wbZoomButton.waitFor({ state: "visible" });
            await wbZoomButton.click();
            await wbFrame
              .locator('[role="menuitem"]', { hasText: "Keyboard shortcuts" })
              .waitFor({ state: "visible" });
            expect(
              await wbFrame.locator('[role="menuitem"]', { hasText: "Follow me" }).count(),
            ).toBe(0);

            // Boot the remaining multi-chunk / importmap editors to confirm zero runtime errors.
            for (const [otherId, mountedSelector] of [
              [slides.id, "#root > :not(.opening)"],
              [sheets.id, ".sheets-stage"],
              [data.id, "#root > *"],
              [designSystem.id, "#root > *"],
            ] as const) {
              await page.goto(`${daemon.origin}/a/${encodeURIComponent(otherId)}`, {
                waitUntil: "domcontentloaded",
              });
              await titleButton.waitFor({ state: "visible" });
              await page.frameLocator("iframe").locator(mountedSelector).first().waitFor({
                state: "visible",
              });
            }
            expect(
              pageErrors.filter((message) => message !== "boom A" && message !== "boom B"),
            ).toEqual([]);
          } finally {
            await context.close();
          }
        });
        expect(telemetryRequests).toEqual([]);
      }),
    ).pipe(Effect.provide(testLayer)),
);

it.live("reopens a 0.17.0 artifact and delivers queued 0.17.0 feedback receipts in order", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-compat-" });
      const home = path.join(root, "home");
      const workspace = path.join(root, "workspace");
      const artifactId = "art_0mx8gndag0f135de45773aa00";
      const artifactUrl = `open-artifact://artifact/${artifactId}`;
      const session = "thread-legacy-017";
      const artifactRoot = path.join(workspace, ".bottega", "artifacts", "legacy-0-17-design");

      yield* fs.makeDirectory(path.join(home, "artifacts"), { recursive: true });
      yield* fs.makeDirectory(path.join(home, "bottega-feedback"), { recursive: true });
      yield* fs.makeDirectory(path.join(home, "inbox", "bottega-feedback"), { recursive: true });
      yield* fs.makeDirectory(path.join(artifactRoot, "project"), { recursive: true });

      // Fixture matching the exact 0.17.0 artifact registry and folder layout.
      yield* fs.writeFileString(
        path.join(home, "artifacts", `${artifactId}.json`),
        JSON.stringify({
          id: artifactId,
          root: artifactRoot,
          project: workspace,
          type: "design",
          typeSource: "builtin",
          typeRelease: "0.1.0",
          owner: { harness: "bottega", session, workspace },
          createdBy: { harness: "bottega", session },
          title: "Legacy 0.17 Design",
          createdAt: "2026-11-25T10:00:00.000Z",
          updatedAt: "2026-11-25T10:00:00.000Z",
          pinnedAt: null,
          openedAt: null,
          agentSeenAt: "2026-11-25T10:00:00.000Z",
          lastUserEditAt: null,
        }),
      );
      yield* fs.writeFileString(
        path.join(artifactRoot, ".artifact.json"),
        JSON.stringify({ id: artifactId, type: "design", title: "Legacy 0.17 Design" }),
      );
      yield* fs.writeFileString(
        path.join(artifactRoot, "project", "canvas.json"),
        JSON.stringify({
          v: 3,
          createdOnFiles: { v: 1, at: "2026-11-25T10:00:00.000Z" },
          title: "Legacy 0.17 Design",
          launch: { view: "canvas", page: "main" },
          pages: [{ id: "main", name: "Main" }],
          boards: {
            "hero.dc.html": { x: 0, y: 0, w: 390, h: 844, title: "Hero", page: "main" },
          },
          order: ["hero.dc.html"],
          notes: {},
          designSystems: [],
        }),
      );
      yield* fs.writeFileString(
        path.join(artifactRoot, "project", "hero.dc.html"),
        "<!doctype html><html><body><h1>Saved in 0.17.0</h1></body></html>\n",
      );

      const firstReceipt = "11111111-2222-4333-8444-555555555551";
      const secondReceipt = "11111111-2222-4333-8444-555555555552";
      const makeReceipt = (receipt: string, note: string, order: number) =>
        JSON.stringify({
          target: { harness: "bottega", session },
          payload: {
            session,
            artifact: artifactUrl,
            artifactId,
            text: `[Artifact edit request sent to agent]\n${note}\n`,
            receipt,
            source: {
              kind: "open-artifact.event",
              artifactId,
              url: artifactUrl,
              title: "Legacy 0.17 Design",
              reason: "request",
              from: { kind: "owner" },
              requests: [{ id: `req-${order}`, text: note, userText: note }],
            },
          },
          order,
        });
      yield* fs.writeFileString(
        path.join(home, "bottega-feedback", `${firstReceipt}.json`),
        makeReceipt(firstReceipt, "First queued note from 0.17.0", 1),
      );
      yield* fs.writeFileString(
        path.join(home, "inbox", "bottega-feedback", `${secondReceipt}.json`),
        makeReceipt(secondReceipt, "Second queued note from 0.17.0", 2),
      );

      const daemon = yield* withDaemon(home);
      const delivered: Array<{ receipt: string; text: string }> = [];
      let resolveDelivered: (() => void) | undefined;
      const allDelivered = new Promise<void>((resolve) => {
        resolveDelivered = resolve;
      });
      const harness = yield* Effect.acquireRelease(
        Effect.promise(() =>
          connectHarness(daemon, async (method, params) => {
            if (method === "wake.deliver") {
              const payload = params as { receipt: string; text: string };
              delivered.push({ receipt: payload.receipt, text: payload.text });
              if (delivered.length === 2) resolveDelivered?.();
              return { status: "queued" };
            }
            return { opened: true };
          }),
        ),
        (conn) => Effect.sync(() => conn.close()),
      );

      yield* Effect.promise(() =>
        harness.call("session.attach", { session, workspace, title: "Legacy 0.17 Thread" }),
      );
      yield* Effect.promise(() => allDelivered);

      // A follow-up call on the same ordered WebSocket confirms the daemon processed the second receipt reply.
      const readBack = (yield* Effect.promise(() =>
        harness.call("tools.call", {
          name: "Artifact",
          arguments: { action: "read", url: artifactUrl, path: "project/hero.dc.html" },
          caller: { session, workspace },
        }),
      )) as { content?: string };

      expect(readBack.content).toContain("Saved in 0.17.0");
      expect(delivered.map((entry) => entry.receipt)).toEqual([firstReceipt, secondReceipt]);
      expect(delivered[0]?.text).toContain("First queued note from 0.17.0");
      expect(delivered[1]?.text).toContain("Second queued note from 0.17.0");

      const primaryDir = path.join(home, "bottega-feedback");
      const fallbackDir = path.join(home, "inbox", "bottega-feedback");
      yield* Effect.promise(() => expect.poll(() => NodeFSP.readdir(primaryDir)).toEqual([]));
      yield* Effect.promise(() => expect.poll(() => NodeFSP.readdir(fallbackDir)).toEqual([]));
    }),
  ).pipe(Effect.provide(testLayer)),
);

it.live(
  "allows same-workspace cross-thread tools.call while blocking other workspaces and narrower worktrees",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-workspace-access-" });
        const home = path.join(root, "home");
        const workspaceA = path.join(root, "workspace-a");
        const nestedSubproject = path.join(workspaceA, "packages", "nested-app");
        const nestedWorktree = path.join(workspaceA, "worktrees", "feature-1");
        const workspaceB = path.join(root, "workspace-b");
        yield* fs.makeDirectory(nestedSubproject, { recursive: true });
        yield* fs.makeDirectory(nestedWorktree, { recursive: true });
        yield* fs.makeDirectory(workspaceB, { recursive: true });

        const daemon = yield* withDaemon(home);
        const harness = yield* Effect.acquireRelease(
          Effect.promise(() => connectHarness(daemon, async () => ({ opened: true }))),
          (conn) => Effect.sync(() => conn.close()),
        );

        const ownerSession = "thread-ws-a-1";
        const siblingSession = "thread-ws-a-2";
        const adoptedSession = "thread-ws-a-adopted";
        const nestedSession = "thread-ws-nested";
        const nestedSubSession = "thread-ws-nested-sub";
        const otherSession = "thread-ws-b-1";
        const parentRootSession = "thread-parent-root";

        for (const [session, workspace, title] of [
          [ownerSession, workspaceA, "Owner Thread"],
          [siblingSession, workspaceA, "Sibling Thread"],
          [adoptedSession, workspaceA, "Adopted Worktree Thread"],
          [nestedSession, nestedWorktree, "Nested Worktree Thread"],
          [nestedSubSession, nestedSubproject, "Nested Subproject Thread"],
          [otherSession, workspaceB, "Other Workspace Thread"],
          [parentRootSession, root, "Parent Root Thread"],
        ] as const) {
          yield* Effect.promise(() =>
            harness.call("session.attach", { session, workspace, title }),
          );
        }

        const callTool = <T = { readonly error?: { readonly code?: string } }>(
          name: "Artifact" | "ArtifactData" | "ArtifactComments",
          args: Record<string, unknown>,
          session: string,
          workspace: string,
        ) =>
          Effect.promise(
            () =>
              harness.call("tools.call", {
                name,
                arguments: args,
                caller: { session, workspace },
              }) as Promise<T>,
          );

        const published = yield* callTool<{ url?: string; error?: unknown }>(
          "Artifact",
          {
            action: "publish",
            type_url: "open-artifact://type/docs",
            title: "Shared Workspace Doc",
          },
          ownerSession,
          workspaceA,
        );
        expect(published.error).toBeUndefined();
        expect(published.url).toMatch(/^open-artifact:\/\/artifact\//);

        // Before authoritative project boundaries are synced, non-owner access fails closed (F3).
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: published.url },
            siblingSession,
            workspaceA,
          )).error,
        ).toMatchObject({ code: "not_granted" });

        // An explicit per-call `bottegaProjectRoots` only scopes that call and must NOT repopulate
        // an invalidated shared daemon `bottegaProjectRoots` cache (F3).
        const perCallScopedRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "read", url: published.url },
            caller: { session: siblingSession, workspace: workspaceA },
            bottegaProjectRoots: [workspaceA, nestedSubproject, workspaceB],
          }),
        )) as { error?: unknown; url?: string };
        expect(perCallScopedRead.error).toBeUndefined();
        expect(perCallScopedRead.url).toBe(published.url);
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: published.url },
            siblingSession,
            workspaceA,
          )).error,
        ).toMatchObject({ code: "not_granted" });

        // Sync authoritative registered project roots once on the daemon connection.
        yield* Effect.promise(() =>
          harness.call("bottega.projectRoots", {
            projectRoots: [workspaceA, nestedSubproject, workspaceB],
          }),
        );

        // Same-workspace sibling thread can read and write the artifact with if_match concurrency checks.
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: published.url },
            siblingSession,
            workspaceA,
          )).error,
        ).toBeUndefined();

        const siblingWrite = yield* callTool<{
          error?: unknown;
          written?: Array<{ path: string; sha256?: string }>;
        }>(
          "Artifact",
          { action: "publish", url: published.url, files: { "notes.txt": "updated by sibling" } },
          siblingSession,
          workspaceA,
        );
        expect(siblingWrite.error).toBeUndefined();
        const notesSha = siblingWrite.written?.find((entry) => entry.path === "notes.txt")?.sha256;
        expect(notesSha).toMatch(/^[0-9a-f]{64}$/);
        expect(
          (yield* callTool(
            "Artifact",
            {
              action: "publish",
              url: published.url,
              files: { "notes.txt": "stale overwrite" },
              if_match: { "notes.txt": "0".repeat(64) },
            },
            siblingSession,
            workspaceA,
          )).error,
        ).toMatchObject({ code: "conflict" });
        expect(
          (yield* callTool(
            "Artifact",
            {
              action: "publish",
              url: published.url,
              files: { "notes.txt": "matched overwrite" },
              if_match: { "notes.txt": notesSha },
            },
            siblingSession,
            workspaceA,
          )).error,
        ).toBeUndefined();

        // Cross-conversation Whiteboard ArtifactData read/write with if_match, blocked cross-project.
        const ownerBoard = yield* callTool<{ url: string; error?: unknown }>(
          "Artifact",
          {
            action: "publish",
            type_url: "open-artifact://type/whiteboard",
            title: "Architecture Board",
            open: "never",
          },
          ownerSession,
          workspaceA,
        );
        expect(ownerBoard.error).toBeUndefined();
        const ownerBoardId = ownerBoard.url.slice("open-artifact://artifact/".length);
        yield* daemonJson(daemon, "artifacts.blank", {
          method: "POST",
          body: { id: ownerBoardId },
        });
        const boardSet = yield* callTool<{ writes?: Array<{ sha256?: string }>; error?: unknown }>(
          "ArtifactData",
          {
            action: "set",
            url: ownerBoard.url,
            collection: "elements",
            doc_id: "card-1",
            data: { type: "sticky", text: "Kickoff", x: 100, y: 100, width: 200, height: 120 },
            if_match: null,
          },
          siblingSession,
          workspaceA,
        );
        expect(boardSet.error).toBeUndefined();
        const cardSha = boardSet.writes?.[0]?.sha256;
        expect(cardSha).toMatch(/^[0-9a-f]{64}$/);
        expect(
          (yield* callTool(
            "ArtifactData",
            {
              action: "update",
              url: ownerBoard.url,
              collection: "elements",
              doc_id: "card-1",
              data: { text: "Stale" },
              if_match: "0".repeat(64),
            },
            siblingSession,
            workspaceA,
          )).error,
        ).toMatchObject({ code: "conflict" });
        expect(
          (yield* callTool(
            "ArtifactData",
            {
              action: "update",
              url: ownerBoard.url,
              collection: "elements",
              doc_id: "card-1",
              data: { text: "Updated" },
              if_match: cardSha,
            },
            siblingSession,
            workspaceA,
          )).error,
        ).toBeUndefined();
        expect(
          (yield* callTool(
            "ArtifactData",
            { action: "get", url: ownerBoard.url, path: "elements/card-1" },
            otherSession,
            workspaceB,
          )).error,
        ).toMatchObject({ code: "not_granted" });

        // Unowned Space artifacts in Workspace A are editable without claiming ownership,
        // while unowned artifacts in the nested subproject remain isolated from Workspace A.
        const spaceProjectCreated = yield* daemonJson(daemon, "artifacts.create", {
          method: "POST",
          body: {
            type: "docs",
            blank: true,
            title: "Space Roadmap",
            folder: path.join(workspaceA, ".bottega", "artifacts", "space-roadmap"),
          },
        });
        expect(spaceProjectCreated.status).toBe(201);
        const spaceProjectId = String(spaceProjectCreated.body.id);
        const spaceProjectUrl = `open-artifact://artifact/${spaceProjectId}`;
        expect(
          (yield* callTool(
            "Artifact",
            {
              action: "publish",
              url: spaceProjectUrl,
              files: { "summary.txt": "Updated by sibling" },
            },
            siblingSession,
            workspaceA,
          )).error,
        ).toBeUndefined();
        expect(
          (yield* daemonJson(daemon, `artifact?id=${encodeURIComponent(spaceProjectId)}`)).body
            .owner,
        ).toBeNull();

        const nestedSubDocCreated = yield* daemonJson(daemon, "artifacts.create", {
          method: "POST",
          body: {
            type: "docs",
            blank: true,
            title: "Shared Workspace Doc Subproject",
            folder: path.join(nestedSubproject, ".bottega", "artifacts", "nested-subproject-doc"),
          },
        });
        expect(nestedSubDocCreated.status).toBe(201);
        const nestedSubDocUrl = `open-artifact://artifact/${String(nestedSubDocCreated.body.id)}`;

        const nestedSubDsFolder = path.join(
          nestedSubproject,
          ".bottega",
          "artifacts",
          "nested-subproject-ds",
        );
        const nestedSubDsCreated = yield* daemonJson(daemon, "artifacts.create", {
          method: "POST",
          body: {
            type: "design-system",
            blank: true,
            title: "Nested Subproject System",
            folder: nestedSubDsFolder,
          },
        });
        expect(nestedSubDsCreated.status).toBe(201);
        const nestedSubDsUrl = `open-artifact://artifact/${String(nestedSubDsCreated.body.id)}`;
        yield* fs.makeDirectory(path.join(nestedSubDsFolder, "project"), { recursive: true });
        yield* fs.writeFileString(
          path.join(nestedSubDsFolder, "project", "tokens.css"),
          "/* secret nested subproject */\n",
        );

        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: nestedSubDocUrl },
            siblingSession,
            workspaceA,
          )).error,
        ).toMatchObject({ code: "not_granted" });
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: published.url },
            otherSession,
            workspaceB,
          )).error,
        ).toMatchObject({ code: "not_granted" });

        // Parent workspace thread cannot access an artifact owned by a narrower nested worktree,
        // and the worktree thread cannot read main-workspace artifacts either.
        const nestedPublished = yield* callTool<{ url?: string; error?: unknown }>(
          "Artifact",
          {
            action: "publish",
            type_url: "open-artifact://type/docs",
            title: "Nested Worktree Doc",
          },
          nestedSession,
          nestedWorktree,
        );
        expect(nestedPublished.error).toBeUndefined();
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: nestedPublished.url },
            siblingSession,
            workspaceA,
          )).error,
        ).toMatchObject({ code: "not_granted" });
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: published.url },
            nestedSession,
            nestedWorktree,
          )).error,
        ).toMatchObject({ code: "not_granted" });

        // `_api/artifact-info` only resolves artifacts accessible to the requesting artifact's owner,
        // including filtering out unowned nested subproject artifacts via synced projectRoots (F3).
        const otherPublished = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "publish",
              type_url: "open-artifact://type/docs",
              title: "Other Workspace Doc",
            },
            caller: { session: otherSession, workspace: workspaceB },
          }),
        )) as { url?: string; error?: unknown };
        expect(otherPublished.error).toBeUndefined();
        const publishedId = String(published.url).slice("open-artifact://artifact/".length);
        yield* daemonJson(daemon, "artifacts.blank", { method: "POST", body: { id: publishedId } });
        const publishedBoot = yield* daemonJson(
          daemon,
          `artifacts.boot?id=${encodeURIComponent(publishedId)}`,
        );
        expect(publishedBoot.status).toBe(200);
        const publishedPage = new URL(String(publishedBoot.body.page));
        const artifactInfo = yield* httpJson(new URL("_api/artifact-info", publishedPage), {
          method: "POST",
          body: {
            links: [published.url, otherPublished.url, nestedPublished.url, nestedSubDocUrl],
          },
        });
        expect(artifactInfo.status).toBe(200);
        const infoMap = artifactInfo.body.artifacts as Record<string, unknown>;
        expect(infoMap[String(published.url)]).toMatchObject({ title: "Shared Workspace Doc" });
        expect(infoMap[String(otherPublished.url)]).toBeUndefined();
        expect(infoMap[String(nestedPublished.url)]).toBeUndefined();
        expect(infoMap[nestedSubDocUrl]).toBeUndefined();

        // Folder-based design-system compare/sync must require an approved daemon lookup in managed
        // mode so Design/Slides cannot read or sync a design system from another workspace.
        const sameWsDs = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "publish",
              type_url: "open-artifact://type/design-system",
              title: "Workspace A System",
              open: "never",
            },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { url: string; root: string };
        const otherWsDs = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "publish",
              type_url: "open-artifact://type/design-system",
              title: "Workspace B System",
              open: "never",
            },
            caller: { session: otherSession, workspace: workspaceB },
          }),
        )) as { url: string; root: string };
        yield* fs.makeDirectory(path.join(sameWsDs.root, "project"), { recursive: true });
        yield* fs.writeFileString(
          path.join(sameWsDs.root, "project", "tokens.css"),
          "/* updated A */\n",
        );
        yield* fs.makeDirectory(path.join(otherWsDs.root, "project"), { recursive: true });
        yield* fs.writeFileString(
          path.join(otherWsDs.root, "project", "tokens.css"),
          "/* secret B */\n",
        );

        const designWsA = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "publish",
              type_url: "open-artifact://type/design",
              title: "Workspace A Design",
              open: "never",
            },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { url: string; root: string };
        const designWsAId = designWsA.url.slice("open-artifact://artifact/".length);
        yield* daemonJson(daemon, "artifacts.blank", {
          method: "POST",
          body: { id: designWsAId },
        });
        yield* fs.makeDirectory(path.join(designWsA.root, "project", "ds", "same"), {
          recursive: true,
        });
        yield* fs.makeDirectory(path.join(designWsA.root, "project", "ds", "other"), {
          recursive: true,
        });
        yield* fs.makeDirectory(path.join(designWsA.root, "project", "ds", "nested"), {
          recursive: true,
        });
        yield* fs.writeFileString(
          path.join(designWsA.root, "project", "ds", "same", "tokens.css"),
          "/* old A */\n",
        );
        yield* fs.writeFileString(
          path.join(designWsA.root, "project", "ds", "other", "tokens.css"),
          "/* old B */\n",
        );
        yield* fs.writeFileString(
          path.join(designWsA.root, "project", "ds", "nested", "tokens.css"),
          "/* old nested */\n",
        );
        yield* fs.writeFileString(
          path.join(designWsA.root, "project", "canvas.json"),
          JSON.stringify({
            v: 3,
            title: "Workspace A Design",
            pages: [{ id: "main", name: "Main" }],
            boards: {},
            notes: {},
            designSystems: [
              { namespace: "same", title: "Same", artifact: sameWsDs.root },
              { namespace: "other", title: "Other", artifact: otherWsDs.root },
              { namespace: "nested", title: "Nested", artifact: nestedSubDsFolder },
            ],
          }),
        );
        const designWsABoot = yield* daemonJson(
          daemon,
          `artifacts.boot?id=${encodeURIComponent(designWsAId)}`,
        );
        expect(designWsABoot.status).toBe(200);
        const designWsAPage = new URL(String(designWsABoot.body.page));

        const sameStatus = yield* httpJson(new URL("_api/design/system-copy", designWsAPage), {
          method: "POST",
          body: { namespace: "same", action: "status" },
        });
        expect(sameStatus.status).toBe(200);
        expect(sameStatus.body).toMatchObject({ state: "behind", changed: 1 });

        const sameSync = yield* httpJson(new URL("_api/design/system-copy", designWsAPage), {
          method: "POST",
          body: { namespace: "same", action: "sync" },
        });
        expect(sameSync.status).toBe(200);
        expect(sameSync.body).toMatchObject({ state: "current", changed: 0 });
        expect(
          yield* fs.readFileString(
            path.join(designWsA.root, "project", "ds", "same", "tokens.css"),
          ),
        ).toBe("/* updated A */\n");

        const otherStatus = yield* httpJson(new URL("_api/design/system-copy", designWsAPage), {
          method: "POST",
          body: { namespace: "other", action: "status" },
        });
        expect(otherStatus.status).toBe(200);
        expect(otherStatus.body).toMatchObject({ state: "unavailable" });

        const otherSync = yield* httpJson(new URL("_api/design/system-copy", designWsAPage), {
          method: "POST",
          body: { namespace: "other", action: "sync" },
        });
        expect(otherSync.status).toBe(200);
        expect(otherSync.body).toMatchObject({ state: "unavailable" });
        expect(
          yield* fs.readFileString(
            path.join(designWsA.root, "project", "ds", "other", "tokens.css"),
          ),
        ).toBe("/* old B */\n");

        // Unowned Design System in a nested subproject must also be unavailable (F3).
        const nestedSubStatus = yield* httpJson(new URL("_api/design/system-copy", designWsAPage), {
          method: "POST",
          body: { namespace: "nested", action: "status" },
        });
        expect(nestedSubStatus.status).toBe(200);
        expect(nestedSubStatus.body).toMatchObject({ state: "unavailable" });
        const nestedSubSync = yield* httpJson(new URL("_api/design/system-copy", designWsAPage), {
          method: "POST",
          body: { namespace: "nested", action: "sync" },
        });
        expect(nestedSubSync.status).toBe(200);
        expect(nestedSubSync.body).toMatchObject({ state: "unavailable" });
        expect(
          yield* fs.readFileString(
            path.join(designWsA.root, "project", "ds", "nested", "tokens.css"),
          ),
        ).toBe("/* old nested */\n");

        // Unowned personal Space draft Design Systems under space-artifacts/ are read-only
        // accessible across workspaces, while mutations, non-design-system drafts, and
        // symlink escapes remain rejected by the real daemon.
        const spaceArtifactsDir = path.join(root, "space-artifacts");
        yield* fs.makeDirectory(spaceArtifactsDir, { recursive: true });
        const personalDsFolder = path.join(spaceArtifactsDir, "design-system-personal");
        const personalDsCreated = yield* daemonJson(daemon, "artifacts.create", {
          method: "POST",
          body: {
            type: "design-system",
            blank: true,
            title: "Personal Brand Kit",
            folder: personalDsFolder,
          },
        });
        expect(personalDsCreated.status).toBe(201);
        const personalDsId = String(personalDsCreated.body.id);
        const personalDsUrl = `open-artifact://artifact/${personalDsId}`;
        yield* fs.makeDirectory(path.join(personalDsFolder, "project"), { recursive: true });
        yield* fs.writeFileString(
          path.join(personalDsFolder, "project", "tokens.css"),
          "/* personal brand tokens */\n",
        );

        const personalDocFolder = path.join(spaceArtifactsDir, "docs-personal");
        const personalDocCreated = yield* daemonJson(daemon, "artifacts.create", {
          method: "POST",
          body: {
            type: "docs",
            blank: true,
            title: "Personal Notes",
            folder: personalDocFolder,
          },
        });
        expect(personalDocCreated.status).toBe(201);
        const personalDocUrl = `open-artifact://artifact/${String(personalDocCreated.body.id)}`;

        const escapeTarget = path.join(workspaceB, "escaped-personal-ds");
        const escapeLink = path.join(spaceArtifactsDir, "design-system-symlink");
        yield* fs.makeDirectory(escapeTarget, { recursive: true });
        yield* Effect.promise(() => NodeFSP.symlink(escapeTarget, escapeLink));
        const symlinkDsCreated = yield* daemonJson(daemon, "artifacts.create", {
          method: "POST",
          body: {
            type: "design-system",
            blank: true,
            title: "Symlinked DS",
            folder: escapeLink,
          },
        });
        expect(symlinkDsCreated.status).toBe(201);
        const symlinkDsUrl = `open-artifact://artifact/${String(symlinkDsCreated.body.id)}`;

        const personalDsRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "read", url: personalDsUrl },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: unknown; url?: string };
        expect(personalDsRead.error).toBeUndefined();
        expect(personalDsRead.url).toBe(personalDsUrl);

        const personalDsFileRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "read", url: personalDsUrl, path: "project/tokens.css" },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: unknown; content?: string };
        expect(personalDsFileRead.error).toBeUndefined();
        expect(personalDsFileRead.content).toContain("/* personal brand tokens */");

        const personalDsWrite = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "publish",
              url: personalDsUrl,
              files: { "project/tokens.css": "/* tampered */\n" },
            },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: { code?: string } };
        expect(personalDsWrite.error).toMatchObject({ code: "not_granted" });

        const personalDsDelete = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "delete", url: personalDsUrl },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: { code?: string } };
        expect(personalDsDelete.error).toMatchObject({ code: "not_granted" });

        const personalDsDataRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "ArtifactData",
            arguments: { action: "get", url: personalDsUrl, path: "tokens/main" },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: { code?: string } };
        // Bundled design-system has no document store; receiving "unsupported" confirms the call
        // passed the managed read-only access gate instead of failing with "not_granted".
        expect(personalDsDataRead.error).toMatchObject({ code: "unsupported" });

        const personalDsDataWrite = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "ArtifactData",
            arguments: { action: "set", url: personalDsUrl, path: "tokens/main", data: {} },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: { code?: string } };
        expect(personalDsDataWrite.error).toMatchObject({ code: "not_granted" });

        const personalDocRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "read", url: personalDocUrl },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: { code?: string } };
        expect(personalDocRead.error).toMatchObject({ code: "not_granted" });

        const symlinkDsRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "read", url: symlinkDsUrl },
            caller: { session: ownerSession, workspace: workspaceA },
          }),
        )) as { error?: { code?: string } };
        expect(symlinkDsRead.error).toMatchObject({ code: "not_granted" });

        // Cross-conversation `list` (`scope: "mine"`) and `quickstart` (`related` / `existing`)
        // discover same-project artifacts while isolating nested subprojects, worktrees, other
        // projects, and personal drafts.
        type ListResponse = {
          readonly artifacts?: ReadonlyArray<{
            readonly url: string;
            readonly mine: boolean;
            readonly owner: string | null;
          }>;
          readonly total?: number;
          readonly next_cursor?: string;
          readonly error?: { readonly code?: string };
        };
        const siblingList = yield* callTool<ListResponse>(
          "Artifact",
          { action: "list", scope: "mine" },
          siblingSession,
          workspaceA,
        );
        expect(siblingList.error).toBeUndefined();
        const expectedWorkspaceAUrls = new Set([
          String(published.url),
          ownerBoard.url,
          spaceProjectUrl,
          sameWsDs.url,
          designWsA.url,
        ]);
        expect(siblingList.total).toBe(expectedWorkspaceAUrls.size);
        expect(new Set(siblingList.artifacts?.map((a) => a.url))).toEqual(expectedWorkspaceAUrls);
        expect(siblingList.artifacts?.every((a) => a.mine === false)).toBe(true);
        expect(siblingList.artifacts?.find((a) => a.url === published.url)?.owner).toBe(
          `bottega:${ownerSession}`,
        );
        expect(siblingList.artifacts?.find((a) => a.url === spaceProjectUrl)?.owner).toBeNull();

        const siblingDocsOnly = yield* callTool<ListResponse>(
          "Artifact",
          { action: "list", scope: "mine", type_url: "open-artifact://type/docs" },
          siblingSession,
          workspaceA,
        );
        expect(new Set(siblingDocsOnly.artifacts?.map((a) => a.url))).toEqual(
          new Set([String(published.url), spaceProjectUrl]),
        );

        const siblingQuery = yield* callTool<ListResponse>(
          "Artifact",
          { action: "list", scope: "mine", query: "Roadmap" },
          siblingSession,
          workspaceA,
        );
        expect(siblingQuery.artifacts?.map((a) => a.url)).toEqual([spaceProjectUrl]);

        const page1 = yield* callTool<ListResponse>(
          "Artifact",
          { action: "list", scope: "mine", limit: 2 },
          siblingSession,
          workspaceA,
        );
        expect(page1.artifacts).toHaveLength(2);
        expect(page1.next_cursor).toBe("2");
        const page2 = yield* callTool<ListResponse>(
          "Artifact",
          { action: "list", scope: "mine", limit: 10, cursor: page1.next_cursor },
          siblingSession,
          workspaceA,
        );
        expect(page2.next_cursor).toBeUndefined();
        expect(
          new Set([...(page1.artifacts ?? []), ...(page2.artifacts ?? [])].map((a) => a.url)),
        ).toEqual(expectedWorkspaceAUrls);
        expect(
          (yield* callTool<ListResponse>(
            "Artifact",
            { action: "list", scope: "all" },
            siblingSession,
            workspaceA,
          )).error?.code,
        ).toBe("invalid_argument");

        const nestedSubList = yield* callTool<ListResponse>(
          "Artifact",
          { action: "list", scope: "mine" },
          nestedSubSession,
          nestedSubproject,
        );
        expect(new Set(nestedSubList.artifacts?.map((a) => a.url))).toEqual(
          new Set([nestedSubDocUrl, nestedSubDsUrl]),
        );

        type QuickstartResponse = {
          readonly related?: ReadonlyArray<{ readonly url: string; readonly mine: boolean }>;
          readonly existing?: ReadonlyArray<{ readonly url: string; readonly mine: boolean }>;
          readonly error?: unknown;
        };
        const siblingDesignQs = yield* callTool<QuickstartResponse>(
          "Artifact",
          { action: "quickstart", type: "open-artifact://type/design", title: "Checkout Flow" },
          siblingSession,
          workspaceA,
        );
        expect(siblingDesignQs.error).toBeUndefined();
        expect(siblingDesignQs.related?.map((item) => item.url)).toEqual([sameWsDs.url]);
        expect(siblingDesignQs.related?.[0]?.mine).toBe(false);

        const siblingDocsQs = yield* callTool<QuickstartResponse>(
          "Artifact",
          {
            action: "quickstart",
            type: "open-artifact://type/docs",
            title: "Shared Workspace Doc",
          },
          siblingSession,
          workspaceA,
        );
        expect(siblingDocsQs.error).toBeUndefined();
        expect(siblingDocsQs.existing?.map((item) => item.url)).toContain(published.url);
        for (const forbidden of [
          nestedSubDocUrl,
          nestedPublished.url,
          otherPublished.url,
          personalDocUrl,
        ]) {
          expect(siblingDocsQs.existing?.map((item) => item.url)).not.toContain(forbidden);
        }

        // Adopting an archived nested worktree artifact onto a main-workspace thread preserves
        // `bottegaBoundaryWorkspace` so only the adopting owner thread can access it (F4).
        const nestedPublishedId = String(nestedPublished.url).slice(
          "open-artifact://artifact/".length,
        );
        const nestedRecordPath = path.join(home, "artifacts", `${nestedPublishedId}.json`);
        const nestedRecord = JSON.parse(yield* fs.readFileString(nestedRecordPath)) as Record<
          string,
          unknown
        >;
        nestedRecord.owner = { harness: "bottega", session: adoptedSession, workspace: workspaceA };
        nestedRecord.bottegaBoundaryWorkspace = nestedWorktree;
        yield* fs.writeFileString(nestedRecordPath, JSON.stringify(nestedRecord, null, 2));

        expect(
          yield* callTool<{ error?: unknown; url?: string }>(
            "Artifact",
            { action: "read", url: nestedPublished.url },
            adoptedSession,
            workspaceA,
          ),
        ).toMatchObject({ url: nestedPublished.url });
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: nestedPublished.url },
            siblingSession,
            workspaceA,
          )).error,
        ).toMatchObject({ code: "not_granted" });
        expect(
          (yield* callTool<ListResponse>(
            "Artifact",
            { action: "list", scope: "mine" },
            siblingSession,
            workspaceA,
          )).artifacts?.map((a) => a.url),
        ).not.toContain(nestedPublished.url);

        // A project workspace that encloses `<baseDir>/space-artifacts/` must still exclude
        // personal Space drafts from discovery and writes while keeping read-only DS access (F2).
        yield* Effect.promise(() =>
          harness.call("bottega.projectRoots", {
            projectRoots: [root, workspaceA, nestedSubproject, workspaceB],
          }),
        );
        const parentRootList = yield* callTool<ListResponse>(
          "Artifact",
          { action: "list", scope: "mine" },
          parentRootSession,
          root,
        );
        expect(parentRootList.artifacts?.map((a) => a.url)).not.toContain(personalDsUrl);
        expect(parentRootList.artifacts?.map((a) => a.url)).not.toContain(personalDocUrl);
        expect(
          (yield* callTool(
            "Artifact",
            { action: "read", url: personalDocUrl },
            parentRootSession,
            root,
          )).error,
        ).toMatchObject({ code: "not_granted" });
        expect(
          (yield* callTool(
            "Artifact",
            {
              action: "publish",
              url: personalDsUrl,
              files: { "project/tokens.css": "/* tampered */\n" },
            },
            parentRootSession,
            root,
          )).error,
        ).toMatchObject({ code: "not_granted" });
        expect(
          yield* callTool<{ error?: unknown; url?: string }>(
            "Artifact",
            { action: "read", url: personalDsUrl },
            parentRootSession,
            root,
          ),
        ).toMatchObject({ url: personalDsUrl });
      }),
    ).pipe(Effect.provide(testLayer)),
);

it.live(
  "stores drawn comment marks, serves marked assets with nosniff, and delivers mark wakes while stripping ask attachments",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const http = yield* HttpClient.HttpClient;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-marks-" });
        const home = path.join(root, "home");
        const workspace = path.join(root, "workspace");
        const otherWorkspace = path.join(root, "other-workspace");
        yield* fs.makeDirectory(workspace, { recursive: true });
        yield* fs.makeDirectory(otherWorkspace, { recursive: true });

        const feedbackKey = "marks-daemon-key";
        const feedbackToken = "marks-feedback-token";
        let ownerSettled = false;
        let onNextBudget: (() => Promise<void>) | null = null;
        const budgetPayloads: Array<Record<string, unknown>> = [];
        const authorizer = yield* Effect.acquireDisposable(
          Effect.callback<NodeHttp.Server>((resume) => {
            const server = NodeHttp.createServer((req, res) => {
              if (req.headers.authorization !== `Bearer ${feedbackKey}`) {
                res.writeHead(403).end();
                return;
              }
              if (req.url === "/budget") {
                const chunks: Buffer[] = [];
                req.on("data", (chunk: Buffer) => chunks.push(chunk));
                req.on("end", () => {
                  void (async () => {
                    try {
                      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
                      if (parsed && typeof parsed === "object") {
                        budgetPayloads.push(parsed as Record<string, unknown>);
                      }
                    } catch {
                      // ignore malformed test payload
                    }
                    const hook = onNextBudget;
                    onNextBudget = null;
                    if (hook) {
                      await hook();
                    }
                    if (ownerSettled) {
                      res
                        .writeHead(409, { "Content-Type": "application/json" })
                        .end(JSON.stringify({ code: "thread_settled" }));
                      return;
                    }
                    res.writeHead(204).end();
                  })();
                });
                return;
              }
              if (req.headers["x-bottega-artifact-feedback"] === feedbackToken) {
                res.writeHead(204).end();
                return;
              }
              res.writeHead(403).end();
            });
            server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)));
          }),
        );
        const authAddress = authorizer.address();
        if (!authAddress || typeof authAddress === "string") {
          throw new Error("Missing feedback authorizer port");
        }

        const daemon = yield* withDaemon(home, {
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: `http://127.0.0.1:${authAddress.port}`,
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: feedbackKey,
        });

        const wakes: Array<{
          readonly text: string;
          readonly source?: {
            readonly requests?: ReadonlyArray<{
              readonly n?: number;
              readonly annotation?: Record<string, unknown>;
              readonly picture?: string;
              readonly attachments?: unknown;
            }>;
          };
        }> = [];
        let wakeWaiter: ((entry: (typeof wakes)[number]) => void) | undefined;
        const nextWake = () =>
          new Promise<(typeof wakes)[number]>((resolve) => {
            wakeWaiter = resolve;
          });

        const harness = yield* Effect.acquireRelease(
          Effect.promise(() =>
            connectHarness(daemon, async (method, params) => {
              if (method === "wake.deliver") {
                const payload = params as (typeof wakes)[number];
                wakes.push(payload);
                const waiter = wakeWaiter;
                wakeWaiter = undefined;
                waiter?.(payload);
                return { status: "queued" };
              }
              return { opened: true };
            }),
          ),
          (conn) => Effect.sync(() => conn.close()),
        );

        const session = "thread-marks-check";
        const siblingSession = "thread-marks-sibling";
        const otherSession = "thread-marks-other";
        yield* Effect.promise(() =>
          harness.call("session.attach", { session, workspace, title: "Marks Check" }),
        );
        yield* Effect.promise(() =>
          harness.call("session.attach", {
            session: siblingSession,
            workspace,
            title: "Marks Sibling",
          }),
        );
        yield* Effect.promise(() =>
          harness.call("session.attach", {
            session: otherSession,
            workspace: otherWorkspace,
            title: "Marks Other Workspace",
          }),
        );
        yield* Effect.promise(() =>
          harness.call("bottega.projectRoots", { projectRoots: [workspace, otherWorkspace] }),
        );
        const published = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: {
              action: "publish",
              type_url: "open-artifact://type/design",
              title: "Marked Design",
              open: "never",
            },
            caller: { session, workspace },
          }),
        )) as { url: string; root: string };
        const id = published.url.slice("open-artifact://artifact/".length);
        yield* daemonJson(daemon, "artifacts.blank", { method: "POST", body: { id } });
        const boot = yield* daemonJson(daemon, `artifacts.boot?id=${encodeURIComponent(id)}`);
        expect(boot.status).toBe(200);
        const page = new URL(String(boot.body.page));

        const created = yield* httpJson(new URL("_api/comments/create", page), {
          method: "POST",
          body: {
            input: {
              anchor: "page",
              label: "Hero card",
              text: "Tighten this card padding",
              annotation: {
                version: 1,
                space: { kind: "canvas", unit: "px", width: 400, height: 300 },
                frame: { x: 0, y: 0, w: 400, h: 300 },
                marks: [
                  {
                    kind: "rect",
                    color: "#ff3b30",
                    x1: 10,
                    y1: 12,
                    x2: 120,
                    y2: 96,
                    width: 2,
                  },
                ],
                picture: { png: TINY_PNG_BASE64, width: 1, height: 1 },
              },
            },
          },
        });
        expect(created.status).toBe(200);
        const thread = created.body.thread as {
          readonly id: string;
          readonly n?: number;
          readonly messages: ReadonlyArray<{
            readonly id: string;
            readonly annotation?: {
              readonly picture?: {
                readonly file?: string;
                readonly width?: number;
                readonly height?: number;
              };
            };
          }>;
        };
        expect(thread.n).toBe(1);
        const message = thread.messages[0];
        expect(message?.annotation?.picture).toMatchObject({
          file: "marked.png",
          width: 1,
          height: 1,
        });

        const assetUrl = new URL("_api/comments/asset", page);
        assetUrl.searchParams.set("thread", thread.id);
        assetUrl.searchParams.set("message", message!.id);
        assetUrl.searchParams.set("file", "marked.png");
        const assetResponse = yield* http.get(assetUrl.href);
        expect(assetResponse.status).toBe(200);
        expect(assetResponse.headers["content-type"]).toBe("image/png");
        expect(assetResponse.headers["x-content-type-options"]).toBe("nosniff");
        const assetBytes = new Uint8Array(yield* assetResponse.arrayBuffer);
        expect(Array.from(assetBytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

        const unauthSend = yield* httpJson(new URL("_api/comments/send", page), {
          method: "POST",
          body: { threadId: thread.id },
        });
        expect(unauthSend.status).toBe(403);

        const markWakePromise = nextWake();
        const authSend = yield* httpJson(new URL("_api/comments/send", page), {
          method: "POST",
          headers: {
            "x-bottega-artifact-feedback": feedbackToken,
            "x-bottega-recipient": "a".repeat(64),
          },
          body: { threadId: thread.id },
        });
        expect(authSend.status).toBe(200);
        const markWake = yield* Effect.promise(() => markWakePromise);
        expect(markWake.source).toMatchObject({ bottegaRecipient: "a".repeat(64) });
        expect(markWake.text).toContain("#1");
        expect(markWake.text).toContain("Marks (1)");
        expect(markWake.text).toContain("Picture:");
        const deliveredRequest = markWake.source?.requests?.[0];
        expect(deliveredRequest?.n).toBe(1);
        expect(deliveredRequest?.annotation).toBeDefined();
        expect(deliveredRequest?.picture).toBeTruthy();
        expect(deliveredRequest!.picture!.startsWith(path.join(published.root, "_comments"))).toBe(
          true,
        );
        expect(yield* fs.exists(deliveredRequest!.picture!)).toBe(true);

        const askWakePromise = nextWake();
        const askResponse = yield* httpJson(`${daemon.origin}/api/open-artifact.artifacts.ask`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            "x-bottega-artifact-feedback": feedbackToken,
          },
          body: {
            id,
            text: "Refine card spacing",
            attachments: ["att_1234567890"],
          },
        });
        expect(askResponse.status).toBe(200);
        const askWake = yield* Effect.promise(() => askWakePromise);
        expect(askWake.text).toContain("Refine card spacing");
        expect(askWake.text).not.toContain("att_1234567890");
        expect(askWake.source?.requests?.[0]?.attachments).toBeUndefined();

        // Same-workspace sibling thread can read and reply to sent comment threads; another
        // workspace is denied.
        const siblingCommentsRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "ArtifactComments",
            arguments: { action: "read", url: published.url },
            caller: { session: siblingSession, workspace },
          }),
        )) as { threads?: ReadonlyArray<{ readonly id: string }>; error?: unknown };
        expect(siblingCommentsRead.error).toBeUndefined();
        expect(siblingCommentsRead.threads?.map((item) => item.id)).toContain(thread.id);

        const siblingCommentReply = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "ArtifactComments",
            arguments: {
              action: "reply",
              url: published.url,
              thread_id: thread.id,
              text: "Tightened card padding.",
              resolve: true,
            },
            caller: { session: siblingSession, workspace },
          }),
        )) as { replied?: boolean; error?: unknown };
        expect(siblingCommentReply.error).toBeUndefined();
        expect(siblingCommentReply.replied).toBe(true);

        const otherCommentsRead = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "ArtifactComments",
            arguments: { action: "read", url: published.url },
            caller: { session: otherSession, workspace: otherWorkspace },
          }),
        )) as { error?: { code?: string } };
        expect(otherCommentsRead.error).toMatchObject({ code: "not_granted" });

        // Once the owner conversation settles, the daemon blocks `_api/comments/send`, staged
        // `_api/agent/send`, and `artifacts.ask` with 409 `thread_settled` before persisting any
        // receipt, and rolls back the comment thread from `pending` (F1, F8).
        const secondComment = yield* httpJson(new URL("_api/comments/create", page), {
          method: "POST",
          body: {
            input: { anchor: "page", label: "Footer", text: "Align footer links" },
          },
        });
        expect(secondComment.status).toBe(200);
        const secondThreadId = String((secondComment.body.thread as { id: string }).id);
        const listFeedbackFiles = Effect.gen(function* () {
          const outboxDir = path.join(home, "bottega-feedback");
          const inboxDir = path.join(home, "inbox");
          const outboxFiles = (yield* fs.exists(outboxDir))
            ? yield* fs.readDirectory(outboxDir)
            : [];
          const inboxFiles = (yield* fs.exists(inboxDir)) ? yield* fs.readDirectory(inboxDir) : [];
          return { outboxFiles, inboxFiles };
        });
        ownerSettled = true;

        // Two overlapping rejected sends against the same comment thread are serialized so the
        // second send cannot snapshot the first send's `pending` state and leave it stuck (F8).
        const [blockedCommentSend, overlappingCommentSend] = yield* Effect.all(
          [
            httpJson(new URL("_api/comments/send", page), {
              method: "POST",
              headers: { "x-bottega-artifact-feedback": feedbackToken },
              body: { threadId: secondThreadId },
            }),
            httpJson(new URL("_api/comments/send", page), {
              method: "POST",
              headers: { "x-bottega-artifact-feedback": feedbackToken },
              body: { threadId: secondThreadId },
            }),
          ],
          { concurrency: "unbounded" },
        );
        expect(blockedCommentSend.status).toBe(409);
        expect(blockedCommentSend.body).toMatchObject({ code: "thread_settled" });
        expect(overlappingCommentSend.status).toBe(409);
        expect(overlappingCommentSend.body).toMatchObject({ code: "thread_settled" });

        // Rejected send must NOT leave the comment thread stuck in `agent.status = "pending"` (F8).
        const commentsAfterBlock = yield* httpJson(new URL("_api/comments", page));
        expect(commentsAfterBlock.status).toBe(200);
        const storedSecond = (
          commentsAfterBlock.body.threads as ReadonlyArray<{
            readonly id: string;
            readonly agent?: { readonly status?: string };
          }>
        ).find((entry) => entry.id === secondThreadId);
        expect(storedSecond).toBeDefined();
        expect(storedSecond?.agent).toBeUndefined();

        // Rejected `unasked` sends must preserve concurrent agent replies both when `markSent`
        // changed `unaskedAt` and when `markSent` made no change (F10).
        onNextBudget = async () => {
          await harness.call("tools.call", {
            name: "ArtifactComments",
            arguments: {
              action: "reply",
              url: published.url,
              thread_id: thread.id,
              text: "Concurrent reply during unasked send",
            },
            caller: { session: siblingSession, workspace },
          });
        };
        const rejectedUnaskedReplied = yield* httpJson(new URL("_api/comments/send", page), {
          method: "POST",
          headers: { "x-bottega-artifact-feedback": feedbackToken },
          body: { threadId: thread.id, unasked: true },
        });
        expect(rejectedUnaskedReplied.status).toBe(409);
        expect(rejectedUnaskedReplied.body).toMatchObject({ code: "thread_settled" });
        const commentsAfterUnaskedReplied = yield* httpJson(new URL("_api/comments", page));
        const storedFirstAfterUnasked = (
          commentsAfterUnaskedReplied.body.threads as ReadonlyArray<{
            readonly id: string;
            readonly agent?: { readonly status?: string; readonly unaskedAt?: string };
            readonly messages: ReadonlyArray<{ readonly text: string }>;
          }>
        ).find((entry) => entry.id === thread.id);
        expect(storedFirstAfterUnasked?.agent?.status).toBe("replied");
        expect(storedFirstAfterUnasked?.messages.map((m) => m.text)).toContain(
          "Concurrent reply during unasked send",
        );

        // Also cover rejected `unasked` send when `markSent` makes no change (`agent.status !== "replied"`):
        // rollback must be skipped so a concurrent agent reply landing in flight is preserved (F10).
        ownerSettled = false;
        const thirdComment = yield* httpJson(new URL("_api/comments/create", page), {
          method: "POST",
          body: { input: { anchor: "page", label: "Sidebar", text: "Check nav spacing" } },
        });
        expect(thirdComment.status).toBe(200);
        const thirdThreadId = String((thirdComment.body.thread as { id: string }).id);
        const thirdWake = nextWake();
        const thirdSent = yield* httpJson(new URL("_api/comments/send", page), {
          method: "POST",
          headers: { "x-bottega-artifact-feedback": feedbackToken },
          body: { threadId: thirdThreadId },
        });
        expect(thirdSent.status).toBe(200);
        yield* Effect.promise(() => thirdWake);
        ownerSettled = true;
        onNextBudget = async () => {
          await harness.call("tools.call", {
            name: "ArtifactComments",
            arguments: {
              action: "reply",
              url: published.url,
              thread_id: thirdThreadId,
              text: "Concurrent reply while unasked made no change",
            },
            caller: { session: siblingSession, workspace },
          });
        };
        const rejectedUnaskedNoOp = yield* httpJson(new URL("_api/comments/send", page), {
          method: "POST",
          headers: { "x-bottega-artifact-feedback": feedbackToken },
          body: { threadId: thirdThreadId, unasked: true },
        });
        expect(rejectedUnaskedNoOp.status).toBe(409);
        expect(rejectedUnaskedNoOp.body).toMatchObject({ code: "thread_settled" });
        const commentsAfterUnaskedNoOp = yield* httpJson(new URL("_api/comments", page));
        const storedThird = (
          commentsAfterUnaskedNoOp.body.threads as ReadonlyArray<{
            readonly id: string;
            readonly agent?: { readonly status?: string };
            readonly messages: ReadonlyArray<{ readonly text: string }>;
          }>
        ).find((entry) => entry.id === thirdThreadId);
        expect(storedThird?.agent?.status).toBe("replied");
        expect(storedThird?.messages.map((m) => m.text)).toContain(
          "Concurrent reply while unasked made no change",
        );

        const filesBeforeUnownedAndStage = yield* listFeedbackFiles;
        const wakesBeforeStage = wakes.length;

        // Staged feedback (`deliver: "stage"`) must also enforce owner lifecycle before inbox staging (F1).
        const blockedStagedSend = yield* httpJson(new URL("_api/agent/send", page), {
          method: "POST",
          headers: { "x-bottega-artifact-feedback": feedbackToken },
          body: {
            deliver: "stage",
            request: { title: "Staged footer tweak", text: "Tighten footer spacing" },
          },
        });
        expect(blockedStagedSend.status).toBe(409);
        expect(blockedStagedSend.body).toMatchObject({ code: "thread_settled" });

        const blockedAsk = yield* httpJson(`${daemon.origin}/api/open-artifact.artifacts.ask`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            "x-bottega-artifact-feedback": feedbackToken,
          },
          body: { id, text: "Adjust footer contrast" },
        });
        expect(blockedAsk.status).toBe(409);
        expect(blockedAsk.body).toMatchObject({ code: "thread_settled" });

        expect(wakes).toHaveLength(wakesBeforeStage);
        expect(yield* listFeedbackFiles).toEqual(filesBeforeUnownedAndStage);
        expect(
          budgetPayloads.some(
            (payload) => payload.session === session && payload.artifactId === id,
          ),
        ).toBe(true);

        // Unowned artifacts return 409 `no_owner_conversation` across comment send, staged send,
        // and `artifacts.ask` without leaving comments stuck in `pending` (F1, F8).
        const unownedCreated = yield* daemonJson(daemon, "artifacts.create", {
          method: "POST",
          body: {
            type: "design",
            blank: true,
            title: "Unowned Design",
            folder: path.join(workspace, ".bottega", "artifacts", "unowned-design"),
          },
        });
        expect(unownedCreated.status).toBe(201);
        const unownedId = String(unownedCreated.body.id);
        const unownedBoot = yield* daemonJson(
          daemon,
          `artifacts.boot?id=${encodeURIComponent(unownedId)}`,
        );
        expect(unownedBoot.status).toBe(200);
        const unownedPage = new URL(String(unownedBoot.body.page));

        const unownedComment = yield* httpJson(new URL("_api/comments/create", unownedPage), {
          method: "POST",
          body: { input: { anchor: "page", label: "Header", text: "Refine title" } },
        });
        expect(unownedComment.status).toBe(200);
        const unownedCommentId = String((unownedComment.body.thread as { id: string }).id);

        const unownedCommentSend = yield* httpJson(new URL("_api/comments/send", unownedPage), {
          method: "POST",
          headers: { "x-bottega-artifact-feedback": feedbackToken },
          body: { threadId: unownedCommentId },
        });
        expect(unownedCommentSend.status).toBe(409);
        expect(unownedCommentSend.body).toMatchObject({ code: "no_owner_conversation" });
        const unownedCommentsAfter = yield* httpJson(new URL("_api/comments", unownedPage));
        const storedUnowned = (
          unownedCommentsAfter.body.threads as ReadonlyArray<{
            readonly id: string;
            readonly agent?: { readonly status?: string };
          }>
        ).find((entry) => entry.id === unownedCommentId);
        expect(storedUnowned?.agent).toBeUndefined();

        const unownedStagedSend = yield* httpJson(new URL("_api/agent/send", unownedPage), {
          method: "POST",
          headers: { "x-bottega-artifact-feedback": feedbackToken },
          body: {
            deliver: "stage",
            request: { title: "Unowned stage", text: "Stage note" },
          },
        });
        expect(unownedStagedSend.status).toBe(409);
        expect(unownedStagedSend.body).toMatchObject({ code: "no_owner_conversation" });

        const unownedAsk = yield* httpJson(`${daemon.origin}/api/open-artifact.artifacts.ask`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${daemon.token}`,
            "x-bottega-artifact-feedback": feedbackToken,
          },
          body: { id: unownedId, text: "Ask unowned" },
        });
        expect(unownedAsk.status).toBe(409);
        expect(unownedAsk.body).toMatchObject({ code: "no_owner_conversation" });
        expect(yield* listFeedbackFiles).toEqual(filesBeforeUnownedAndStage);
      }),
    ).pipe(Effect.provide(testLayer)),
);

it.live(
  "excludes daemon health probes from type-server idle accounting so the 120-minute idle timeout expires",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const pkgRoot = artifactPackageRoot();
        const typeServerHref = NodeURL.pathToFileURL(
          NodePath.join(pkgRoot, "vendor", "type-server", "cli.mjs"),
        ).href;
        const { createTypeServer } = (yield* Effect.promise(() => import(typeServerHref))) as {
          createTypeServer: (options: {
            readonly assetsDir: string;
            readonly types?: ReadonlyArray<string>;
            readonly secret: string;
            readonly idleMs?: number;
            readonly now?: () => number;
            readonly onIdle?: () => void;
          }) => {
            readonly listen: (port?: number, host?: string) => Promise<string>;
            readonly stop: () => Promise<void>;
          };
        };

        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        yield* Effect.addFinalizer(() => Effect.sync(() => vi.useRealTimers()));

        const idleMs = 120 * 60_000;
        let clock = 1_000_000;
        let idleFired = 0;
        const secret = "test-idle-secret";
        const typeServer = createTypeServer({
          assetsDir: NodePath.join(pkgRoot, "vendor", "type-server"),
          types: ["docs"],
          secret,
          idleMs,
          now: () => clock,
          onIdle: () => {
            idleFired += 1;
          },
        });
        yield* Effect.addFinalizer(() => Effect.promise(() => typeServer.stop()));
        const baseUrl = yield* Effect.promise(() => typeServer.listen(0, "127.0.0.1"));
        const port = Number(new URL(baseUrl).port);
        const authHeaders = {
          host: `127.0.0.1:${port}`,
          authorization: `Bearer ${secret}`,
        };

        // At 60 minutes, periodic health probes do not trigger idle yet.
        clock += 60 * 60_000;
        const health1 = yield* Effect.promise(() =>
          loopbackGet(port, "/__open-artifacts/health", authHeaders),
        );
        expect(health1.status).toBe(200);
        vi.advanceTimersByTime(60_000);
        expect(idleFired).toBe(0);

        // A real non-health request resets lastActivity to t=60m.
        const actions = yield* Effect.promise(() =>
          loopbackGet(port, "/__open-artifacts/actions", authHeaders),
        );
        expect(actions.status).toBe(200);

        // At t=130m (70m after actions, >120m from start), health probes keep succeeding and idle has not fired.
        clock += 70 * 60_000;
        const health2 = yield* Effect.promise(() =>
          loopbackGet(port, "/__open-artifacts/health", authHeaders),
        );
        expect(health2.status).toBe(200);
        vi.advanceTimersByTime(60_000);
        expect(idleFired).toBe(0);

        // At t=181m (>120m after actions), even with continuing health probes right before the tick, idle fires.
        clock += 51 * 60_000;
        const health3 = yield* Effect.promise(() =>
          loopbackGet(port, "/__open-artifacts/health", authHeaders),
        );
        expect(health3.status).toBe(200);
        vi.advanceTimersByTime(60_000);
        expect(idleFired).toBeGreaterThanOrEqual(1);
      }),
    ).pipe(Effect.provide(testLayer)),
);

const OFFICIAL_SNAPSHOT_COMMIT = "2a5b87029fc2b3e9c611fd1308fe36a1273c66f5";
const OFFICIAL_SNAPSHOT_COMMIT_V2 = "7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c";
const OFFICIAL_SNAPSHOT_COMMIT_V3 = "9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d";

const CLEAN_SVG_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>\n';

interface MockTemplateFixture {
  readonly slug: string;
  readonly uid: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly summary: string;
  readonly base: ReadonlyArray<string>;
  readonly intents: ReadonlyArray<string>;
  readonly files: Readonly<Record<string, string | Buffer>>;
  readonly extraManifest?: Readonly<Record<string, unknown>>;
}

function sha256Hex(content: string | Uint8Array): string {
  return NodeCrypto.createHash("sha256").update(content).digest("hex");
}

function lockListingDigest(
  files: ReadonlyArray<{ readonly path: string; readonly sha256: string }>,
): string {
  const listing = [...files]
    .map((file) => ({ path: file.path.replace(/\/$/, ""), sha256: file.sha256.toLowerCase() }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((file) => `${file.path}\0${file.sha256}\n`)
    .join("");
  return sha256Hex(listing);
}

function buildOfficialTemplateFixtures(options?: {
  readonly podcastVersion?: string;
  readonly podcastExtraFiles?: Readonly<Record<string, string | Buffer>>;
  readonly podcastBase?: ReadonlyArray<string>;
}): ReadonlyArray<MockTemplateFixture> {
  const podcastVersion = options?.podcastVersion ?? "2.7.0";
  const podcastBase = options?.podcastBase ?? ["docs"];
  const podcastFiles: Record<string, string | Buffer> = {
    "icon.svg": CLEAN_SVG_ICON,
    "preview/cover.png": Buffer.from(TINY_PNG_BASE64, "base64"),
    "SKILL.md": [
      "---",
      "name: podcast-digest",
      "description: Turn a podcast transcript into a structured reading digest.",
      "---",
      "# Podcast Digest",
      `Version ${podcastVersion}: summarize key chapters and quotes cleanly.`,
      "",
    ].join("\n"),
    ...options?.podcastExtraFiles,
  };
  const podcastManifest = {
    slug: "podcast-digest",
    uid: "ecf4de6f-1111-4000-8000-000000000001",
    name: "Podcast Digest",
    version: podcastVersion,
    description: "Turn a podcast transcript into a clean reading digest.",
    base: podcastBase,
    intents: ["podcast digest", "podcast-digest", "podcast notes"],
    icon: { file: "icon.svg" },
    gallery: {
      title: "Podcast Digest",
      summary: "Structured transcript and takeaway doc.",
      category: "writing",
      tags: ["podcast", "notes"],
      preview: ["preview/cover.png"],
      related: ["translate", "xhs-book-cards"],
    },
    inputs: [{ id: "source", type: "source", label: "Transcript or audio notes", required: true }],
    templates: [
      { id: "both", name: "Digest and transcript", prompt: "Create both for {{source}}" },
      { id: "transcript", name: "Transcript only", prompt: "Clean transcript for {{source}}" },
      { id: "digest", name: "Digest only", prompt: "Key takeaways for {{source}}" },
    ],
  };
  podcastFiles["artifact-type.json"] = `${JSON.stringify(podcastManifest, null, 2)}\n`;

  const explainerManifest = {
    slug: "explainer-video",
    uid: "06204dc1-2222-4000-8000-000000000002",
    name: "Explainer Video",
    version: "1.1.0",
    description: "Build a narrated or captioned motion explainer.",
    base: ["motion"],
    intents: ["explainer video", "explainer-video"],
    icon: { file: "icon.svg" },
    gallery: {
      title: "Explainer Video",
      summary: "Animated motion explainer with captions.",
      category: "video",
      tags: ["motion", "explainer"],
      preview: ["preview/cover.png"],
    },
    inputs: [
      { id: "topic", type: "longtext", label: "Topic", required: true },
      {
        id: "voice",
        type: "select",
        label: "Voice",
        options: [
          { value: "auto", label: "Auto" },
          { value: "captions", label: "Captions only" },
        ],
      },
    ],
  };
  const explainerFiles: Record<string, string | Buffer> = {
    "artifact-type.json": `${JSON.stringify(explainerManifest, null, 2)}\n`,
    "icon.svg": CLEAN_SVG_ICON,
    "preview/cover.png": Buffer.from(TINY_PNG_BASE64, "base64"),
    "SKILL.md":
      "---\nname: explainer-video\ndescription: Motion explainer template\n---\n# Explainer Video\n",
  };

  const xhsManifest = {
    slug: "xhs-book-cards",
    uid: "06b397de-3333-4000-8000-000000000003",
    name: "XHS Book Cards",
    version: "2.6.0",
    description: "Book summary cards for social posts.",
    base: ["design"],
    intents: ["book cards", "xhs-book-cards"],
    icon: { file: "icon.svg" },
    starter: "starter",
    gallery: {
      title: "XHS Book Cards",
      summary: "Design canvas cards with starter artboards.",
      category: "social",
      tags: ["cards", "books"],
      preview: ["preview/cover.png"],
    },
  };
  const xhsFiles: Record<string, string | Buffer> = {
    "artifact-type.json": `${JSON.stringify(xhsManifest, null, 2)}\n`,
    "icon.svg": CLEAN_SVG_ICON,
    "preview/cover.png": Buffer.from(TINY_PNG_BASE64, "base64"),
    "SKILL.md": "---\nname: xhs-book-cards\ndescription: Book cards template\n---\n# Book Cards\n",
    "starter/project/canvas.json": '{"version":1,"artboards":["cover.dc.html"]}\n',
    "starter/project/cover.dc.html":
      '<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC"></head><body><script>const DCLogic = { init() {} };</script></body></html>\n',
  };

  const slidesPitchManifest = {
    slug: "slides-pitch",
    uid: "6609ef5d-6666-4000-8000-000000000006",
    name: "Pitch Deck",
    version: "1.0.0",
    description: "Official Slides pitch deck with Google Fonts.",
    base: ["slides"],
    intents: ["pitch deck", "slides-pitch"],
    icon: { file: "icon.svg" },
    starter: "starter",
    gallery: {
      title: "Pitch Deck",
      summary: "16:9 pitch presentation.",
      category: "slides",
      tags: ["pitch"],
      preview: [],
    },
  };
  const slidesPitchFiles: Record<string, string | Buffer> = {
    "artifact-type.json": `${JSON.stringify(slidesPitchManifest, null, 2)}\n`,
    "icon.svg": CLEAN_SVG_ICON,
    "SKILL.md": "---\nname: slides-pitch\ndescription: Pitch deck template\n---\n# Pitch Deck\n",
    "starter/project/deck.json": `${JSON.stringify({
      title: "Pitch Deck",
      fonts: ["https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap"],
    })}\n`,
    "starter/project/slides/01-cover.html":
      '<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap"></head><body><h1>Pitch</h1></body></html>\n',
  };

  const translateManifest = {
    slug: "translate",
    uid: "7009ef5d-4444-4000-8000-000000000004",
    name: "Translate",
    version: "2.4.0",
    description: "Translate a document or web page.",
    base: ["docs", "page"],
    intents: ["translate"],
    icon: { file: "icon.svg" },
    starter: "starter",
    gallery: {
      title: "Translate",
      summary: "Bilingual document or page translation.",
      category: "writing",
      tags: ["translation"],
      preview: [],
    },
  };
  const translateFiles: Record<string, string | Buffer> = {
    "artifact-type.json": `${JSON.stringify(translateManifest, null, 2)}\n`,
    "icon.svg": CLEAN_SVG_ICON,
    "SKILL.md": "---\nname: translate\ndescription: Translate template\n---\n# Translate\n",
    "starter/docs/content.md": "# Bilingual Draft\n",
    "starter/page/index.html":
      "<!doctype html><html><body><script>console.log('page-only');</script>Translated page</body></html>\n",
  };

  const archManifest = {
    slug: "architecture-diagram",
    uid: "9274fbd3-5555-4000-8000-000000000005",
    name: "Architecture Diagram",
    version: "1.1.0",
    description: "System architecture diagram across whiteboard, design, or page.",
    base: ["whiteboard", "design", "page"],
    intents: ["architecture diagram", "architecture-diagram"],
    icon: { file: "icon.svg" },
    starter: "starter",
    gallery: {
      title: "Architecture Diagram",
      summary: "Multi-base architecture diagram.",
      category: "engineering",
      tags: ["architecture"],
      preview: [],
    },
  };
  const archFiles: Record<string, string | Buffer> = {
    "artifact-type.json": `${JSON.stringify(archManifest, null, 2)}\n`,
    "icon.svg": CLEAN_SVG_ICON,
    "SKILL.md":
      "---\nname: architecture-diagram\ndescription: Architecture template\n---\n# Architecture\n",
    "starter/page/arch.js": "console.log('arch');\n",
  };

  return [
    {
      slug: podcastManifest.slug,
      uid: podcastManifest.uid,
      name: podcastManifest.name,
      version: podcastManifest.version,
      description: podcastManifest.description,
      summary: podcastManifest.gallery.summary,
      base: podcastManifest.base,
      intents: podcastManifest.intents,
      files: podcastFiles,
      extraManifest: podcastManifest,
    },
    {
      slug: explainerManifest.slug,
      uid: explainerManifest.uid,
      name: explainerManifest.name,
      version: explainerManifest.version,
      description: explainerManifest.description,
      summary: explainerManifest.gallery.summary,
      base: explainerManifest.base,
      intents: explainerManifest.intents,
      files: explainerFiles,
      extraManifest: explainerManifest,
    },
    {
      slug: slidesPitchManifest.slug,
      uid: slidesPitchManifest.uid,
      name: slidesPitchManifest.name,
      version: slidesPitchManifest.version,
      description: slidesPitchManifest.description,
      summary: slidesPitchManifest.gallery.summary,
      base: slidesPitchManifest.base,
      intents: slidesPitchManifest.intents,
      files: slidesPitchFiles,
      extraManifest: slidesPitchManifest,
    },
    {
      slug: xhsManifest.slug,
      uid: xhsManifest.uid,
      name: xhsManifest.name,
      version: xhsManifest.version,
      description: xhsManifest.description,
      summary: xhsManifest.gallery.summary,
      base: xhsManifest.base,
      intents: xhsManifest.intents,
      files: xhsFiles,
      extraManifest: xhsManifest,
    },
    {
      slug: translateManifest.slug,
      uid: translateManifest.uid,
      name: translateManifest.name,
      version: translateManifest.version,
      description: translateManifest.description,
      summary: translateManifest.gallery.summary,
      base: translateManifest.base,
      intents: translateManifest.intents,
      files: translateFiles,
      extraManifest: translateManifest,
    },
    {
      slug: archManifest.slug,
      uid: archManifest.uid,
      name: archManifest.name,
      version: archManifest.version,
      description: archManifest.description,
      summary: archManifest.gallery.summary,
      base: archManifest.base,
      intents: archManifest.intents,
      files: archFiles,
      extraManifest: archManifest,
    },
  ];
}

function buildMarketplaceState(options: {
  readonly commit: string;
  readonly templates: ReadonlyArray<MockTemplateFixture>;
  readonly extraIndexRefs?: ReadonlyArray<Record<string, unknown>>;
  readonly extraLockEntries?: ReadonlyArray<Record<string, unknown>>;
  readonly includeLock?: boolean;
}) {
  const indexEntries: Array<Record<string, unknown>> = options.templates.map((template) => ({
    source: `./types/${template.slug}`,
  }));
  if (options.extraIndexRefs) {
    indexEntries.push(...options.extraIndexRefs);
  }
  const lockEntries: Array<Record<string, unknown>> = options.templates.map((template) => {
    const manifest = (template.extraManifest ?? {}) as Record<string, unknown>;
    const fileEntries = Object.entries(template.files)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([filePath, raw]) => {
        const buf = typeof raw === "string" ? Buffer.from(raw, "utf8") : raw;
        return { path: filePath, size: buf.byteLength, sha256: sha256Hex(buf) };
      });
    return {
      ref: { source: `./types/${template.slug}` },
      slug: template.slug,
      uid: template.uid,
      name: template.name,
      version: template.version,
      description: template.description,
      base: template.base,
      intents: template.intents,
      gallery: manifest.gallery ?? {
        summary: template.summary,
        tags: [],
        preview: [],
        needs: [],
        related: [],
      },
      icon: "icon.svg",
      inputs: manifest.inputs ?? [],
      templates: manifest.templates ?? [],
      capabilities: [],
      network: [],
      files: fileEntries,
      digest: lockListingDigest(fileEntries),
    };
  });
  if (options.extraLockEntries) {
    lockEntries.push(...options.extraLockEntries);
  }
  const rawFiles = new Map<string, Buffer>();
  rawFiles.set(
    "marketplace.json",
    Buffer.from(
      `${JSON.stringify(
        {
          schema: 1,
          name: "open-artifacts",
          title: "Open Artifacts Official Templates",
          description: "Official template marketplace fixture.",
          entries: indexEntries,
        },
        null,
        2,
      )}\n`,
      "utf8",
    ),
  );
  if (options.includeLock !== false) {
    rawFiles.set(
      "marketplace.lock.json",
      Buffer.from(
        `${JSON.stringify(
          {
            schema: 1,
            name: "open-artifacts",
            entries: lockEntries,
          },
          null,
          2,
        )}\n`,
        "utf8",
      ),
    );
  }
  for (const template of options.templates) {
    for (const [filePath, raw] of Object.entries(template.files)) {
      rawFiles.set(
        `types/${template.slug}/${filePath}`,
        typeof raw === "string" ? Buffer.from(raw, "utf8") : raw,
      );
    }
  }
  return {
    commit: options.commit,
    rawFiles,
    digests: Object.fromEntries(
      lockEntries
        .filter((entry) => typeof entry.slug === "string" && typeof entry.digest === "string")
        .map((entry) => [String(entry.slug), String(entry.digest)]),
    ),
  };
}

function startMockGitHubServer(initial: ReturnType<typeof buildMarketplaceState>) {
  return Effect.acquireDisposable(
    Effect.callback<{
      readonly port: number;
      readonly apiBase: string;
      readonly rawBase: string;
      readonly requests: Array<string>;
      readonly nonOfficialRequests: Array<string>;
      readonly setState: (next: ReturnType<typeof buildMarketplaceState>) => void;
      readonly setRedirect: (location: string | null) => void;
      readonly [Symbol.dispose]: () => void;
    }>((resume) => {
      let state = initial;
      let redirectLocation: string | null = null;
      const requests: Array<string> = [];
      const nonOfficialRequests: Array<string> = [];
      const server = NodeHttp.createServer((request, response) => {
        const reqPath = request.url ?? "/";
        requests.push(`${request.method} ${reqPath}`);
        const officialApiPrefix = "/api/repos/openartifactsai/open-artifacts-templates/";
        const officialRawPrefix = `/raw/openartifactsai/open-artifacts-templates/${state.commit}/`;
        if (
          !reqPath.startsWith(officialApiPrefix) &&
          !reqPath.startsWith("/raw/openartifactsai/open-artifacts-templates/")
        ) {
          nonOfficialRequests.push(`${request.method} ${reqPath}`);
        }
        if (redirectLocation !== null) {
          response.writeHead(302, { Location: redirectLocation });
          response.end();
          return;
        }
        if (reqPath === `${officialApiPrefix}commits/main`) {
          response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
          response.end(`${state.commit}\n`);
          return;
        }
        if (reqPath.startsWith(officialRawPrefix)) {
          const rel = decodeURIComponent(reqPath.slice(officialRawPrefix.length));
          const data = state.rawFiles.get(rel);
          if (data) {
            response.writeHead(200, { "Content-Type": "application/octet-stream" });
            response.end(data);
            return;
          }
        }
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Not found");
      });
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Missing mock GitHub server port");
        }
        resume(
          Effect.succeed({
            port: address.port,
            apiBase: `http://127.0.0.1:${address.port}/api`,
            rawBase: `http://127.0.0.1:${address.port}/raw`,
            requests,
            nonOfficialRequests,
            setState: (next) => {
              state = next;
            },
            setRedirect: (location) => {
              redirectLocation = location;
            },
            [Symbol.dispose]: () => {
              server.close();
              server.closeAllConnections?.();
            },
          }),
        );
      });
    }),
  );
}

function startTrapServer() {
  return Effect.acquireDisposable(
    Effect.callback<{
      readonly port: number;
      readonly requests: Array<string>;
      readonly [Symbol.dispose]: () => void;
    }>((resume) => {
      const requests: Array<string> = [];
      const server = NodeHttp.createServer((request, response) => {
        requests.push(`${request.method} ${request.url}`);
        response.writeHead(204);
        response.end();
      });
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          throw new Error("Missing trap server port");
        }
        resume(
          Effect.succeed({
            port: address.port,
            requests,
            [Symbol.dispose]: () => {
              server.close();
              server.closeAllConnections?.();
            },
          }),
        );
      });
    }),
  );
}

it.live(
  "enforces cache_only zero-network defaults, snapshot 2a5b87029fc2 screening, single-source redirect blocking, and agent route guards",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const http = yield* HttpClient.HttpClient;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-templates-" });
        const home = path.join(root, "home");
        const workspace = path.join(root, "workspace");
        yield* fs.makeDirectory(workspace, { recursive: true });

        // Pre-seed statistics files that would trigger outbound installs/telemetry in upstream.
        const now = yield* DateTime.now;
        const yesterdayUtc = DateTime.formatIso(DateTime.subtract(now, { days: 1 })).slice(0, 10);
        const noticeAt = DateTime.formatIso(DateTime.subtract(now, { days: 2 }));
        const statsDir = path.join(home, "statistics");
        yield* fs.makeDirectory(statsDir, { recursive: true });
        yield* fs.writeFileString(
          path.join(statsDir, "state.json"),
          `${JSON.stringify({ notice: { at: noticeAt }, last: null })}\n`,
        );
        yield* fs.writeFileString(
          path.join(statsDir, "days.json"),
          `${JSON.stringify({
            [yesterdayUtc]: {
              version: "0.40.3",
              platform: "darwin-arm64",
              created: { type: { docs: 1 }, agent: { other: 1 }, template: {} },
              comments: 1,
            },
          })}\n`,
        );

        const trap = yield* startTrapServer();
        const templates = buildOfficialTemplateFixtures();
        const crossRepoRef = { source: "github:other-org/other-repo/types/cross-repo" };
        const externalPkgRef = {
          package: `http://127.0.0.1:${trap.port}/evil-template.zip`,
          sha256: "a".repeat(64),
        };
        const unlockedRef = { source: "./types/unlocked-template" };
        const github = yield* startMockGitHubServer(
          buildMarketplaceState({
            commit: OFFICIAL_SNAPSHOT_COMMIT,
            templates,
            extraIndexRefs: [crossRepoRef, externalPkgRef, unlockedRef],
            extraLockEntries: [
              {
                ref: crossRepoRef,
                slug: "cross-repo",
                uid: "11111111-1111-4000-8000-000000000011",
                name: "Cross Repo",
                version: "1.0.0",
                description: "Cross repo template",
                base: ["docs"],
                intents: ["cross-repo"],
                gallery: { summary: "Cross repo", tags: [], preview: [], needs: [], related: [] },
                icon: null,
                inputs: [],
                templates: [],
                capabilities: [],
                network: [],
                files: [{ path: "artifact-type.json", size: 10, sha256: "b".repeat(64) }],
              },
              {
                ref: externalPkgRef,
                slug: "external-pkg",
                uid: "22222222-2222-4000-8000-000000000022",
                name: "External Pkg",
                version: "1.0.0",
                description: "External package template",
                base: ["docs"],
                intents: ["external-pkg"],
                gallery: { summary: "External", tags: [], preview: [], needs: [], related: [] },
                icon: null,
                inputs: [],
                templates: [],
                capabilities: [],
                network: [],
                files: [{ path: "artifact-type.json", size: 10, sha256: "c".repeat(64) }],
              },
            ],
          }),
        );

        const daemon = yield* withDaemon(home, {
          OPEN_ARTIFACTS_GITHUB_API: github.apiBase,
          OPEN_ARTIFACTS_GITHUB_RAW: github.rawBase,
          OPEN_ARTIFACTS_STATISTICS_ENDPOINT: `http://127.0.0.1:${trap.port}`,
          OPEN_ARTIFACTS_STATISTICS_DELAY_MS: "0",
          CI: "",
          DO_NOT_TRACK: "",
        });
        const harness = yield* Effect.acquireRelease(
          Effect.promise(() => connectHarness(daemon, async () => ({ opened: true }))),
          (conn) => Effect.sync(() => conn.close()),
        );
        const session = "thread-templates-managed-1";
        yield* Effect.promise(() =>
          harness.call("session.attach", { session, workspace, title: "Templates Check" }),
        );

        // 1) Daemon startup, default marketplaces.entries (cache_only), cache_only image, and empty-cache quickstart make 0 outbound requests.
        expect(github.requests).toEqual([]);
        expect(trap.requests).toEqual([]);

        const emptyEntriesDefault = yield* daemonJson(daemon, "marketplaces.entries");
        expect(emptyEntriesDefault.status).toBe(200);
        expect(emptyEntriesDefault.body.entries).toEqual([]);
        expect(emptyEntriesDefault.body.cachedAt).toBeNull();
        expect(github.requests).toEqual([]);
        expect(trap.requests).toEqual([]);

        const emptyImage = yield* http.get(
          `${daemon.origin}/api/open-artifact.marketplaces.image?name=open-artifacts&slug=podcast-digest&path=icon.svg`,
          { headers: { Authorization: `Bearer ${daemon.token}` } },
        );
        expect(emptyImage.status).toBe(204);
        expect(github.requests).toEqual([]);

        const emptyQuickstart = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "quickstart", intent: "podcast-digest" },
            caller: { session, workspace },
          }),
        )) as { readonly available?: unknown };
        expect(emptyQuickstart.available).toBeUndefined();
        expect(github.requests).toEqual([]);
        expect(trap.requests).toEqual([]);

        // Verify Daemon.ts persisted the locked official marketplace settings.
        const settingsJson = JSON.parse(
          yield* fs.readFileString(path.join(home, "settings.json")),
        ) as {
          allowedMarketplaces: string[];
          marketplaces: Record<string, { source: { source: string; repo: string; ref: string } }>;
          statistics: boolean;
        };
        expect(settingsJson.allowedMarketplaces).toEqual([
          "openartifactsai/open-artifacts-templates#main",
        ]);
        expect(settingsJson.marketplaces["open-artifacts"]?.source).toEqual({
          source: "github",
          repo: "openartifactsai/open-artifacts-templates",
          ref: "main",
        });
        expect(settingsJson.statistics).toBe(false);

        // 2) Initial fetch pulls only commit + index + lock from official repo; 0 trap/non-official/unlocked fetches.
        const initialEntries = yield* daemonJson(
          daemon,
          "marketplaces.entries?name=open-artifacts&fetchMode=initial_if_empty",
        );
        expect(initialEntries.status).toBe(200);
        expect(typeof initialEntries.body.cachedAt).toBe("string");
        expect(trap.requests).toEqual([]);
        expect(github.nonOfficialRequests).toEqual([]);
        expect(github.requests.some((req) => req.includes("unlocked-template"))).toBe(false);
        expect(github.requests.some((req) => req.includes("cross-repo"))).toBe(false);
        expect(github.requests.some((req) => req.includes("xhs-book-cards"))).toBe(false);

        const requestCountAfterInitial = github.requests.length;
        expect(requestCountAfterInitial).toBe(3);

        // Repeat initial_if_empty hits cache with 0 network requests.
        const cachedInitialAgain = yield* daemonJson(
          daemon,
          "marketplaces.entries?name=open-artifacts&fetchMode=initial_if_empty",
        );
        expect(cachedInitialAgain.status).toBe(200);
        expect(github.requests.length).toBe(requestCountAfterInitial);

        const entries = initialEntries.body.entries as ReadonlyArray<{
          readonly slug: string;
          readonly base: ReadonlyArray<string>;
          readonly compatibility: {
            readonly status: string;
            readonly reasonCode?: string;
            readonly reasonMessage?: string;
          };
        }>;
        expect(entries.map((entry) => entry.slug)).toEqual([
          "podcast-digest",
          "explainer-video",
          "slides-pitch",
          "xhs-book-cards",
          "translate",
        ]);
        expect(entries.find((e) => e.slug === "podcast-digest")?.compatibility).toEqual({
          status: "compatible",
        });
        expect(entries.find((e) => e.slug === "explainer-video")?.compatibility).toEqual({
          status: "compatible",
        });
        expect(entries.find((e) => e.slug === "slides-pitch")?.compatibility).toEqual({
          status: "compatible",
        });
        expect(entries.find((e) => e.slug === "translate")).toMatchObject({
          base: ["docs"],
          compatibility: { status: "compatible" },
        });
        expect(entries.find((e) => e.slug === "xhs-book-cards")?.compatibility).toMatchObject({
          status: "incompatible",
          reasonCode: "starter_contains_script_or_external_resource",
        });

        // Search uses raw cache screening with 0 network requests.
        const searchAll = yield* daemonJson(daemon, "marketplaces.search?q=");
        expect(searchAll.status).toBe(200);
        const searchEntries = searchAll.body.entries as ReadonlyArray<{ readonly slug: string }>;
        expect(searchEntries.map((e) => e.slug).sort()).toEqual([
          "explainer-video",
          "podcast-digest",
          "slides-pitch",
          "translate",
          "xhs-book-cards",
        ]);
        expect(github.requests.length).toBe(requestCountAfterInitial);

        // Cache-only image returns 204 before fetch; initial_if_empty fetches once; subsequent cache_only returns 200.
        const uncachedImage = yield* http.get(
          `${daemon.origin}/api/open-artifact.marketplaces.image?name=open-artifacts&slug=podcast-digest&path=icon.svg&fetchMode=cache_only`,
          { headers: { Authorization: `Bearer ${daemon.token}` } },
        );
        expect(uncachedImage.status).toBe(204);
        expect(github.requests.length).toBe(requestCountAfterInitial);

        const fetchedImage = yield* http.get(
          `${daemon.origin}/api/open-artifact.marketplaces.image?name=open-artifacts&slug=podcast-digest&path=icon.svg&fetchMode=initial_if_empty`,
          { headers: { Authorization: `Bearer ${daemon.token}` } },
        );
        expect(fetchedImage.status).toBe(200);
        expect(github.requests.length).toBe(requestCountAfterInitial + 1);

        const cachedImage = yield* http.get(
          `${daemon.origin}/api/open-artifact.marketplaces.image?name=open-artifacts&slug=podcast-digest&path=icon.svg&fetchMode=cache_only`,
          { headers: { Authorization: `Bearer ${daemon.token}` } },
        );
        expect(cachedImage.status).toBe(200);
        expect(github.requests.length).toBe(requestCountAfterInitial + 1);

        // quickstart.available returns structured cache-only entries for compatible templates and excludes incompatible/filtered ones.
        const podcastAvailable = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "quickstart", intent: "podcast-digest" },
            caller: { session, workspace },
          }),
        )) as {
          readonly available?: ReadonlyArray<{
            readonly entry: string;
            readonly slug: string;
            readonly name: string;
            readonly base: ReadonlyArray<string>;
            readonly summary: string;
          }>;
          readonly available_note?: string;
        };
        expect(podcastAvailable.available).toEqual([
          expect.objectContaining({
            entry: "podcast-digest@open-artifacts",
            slug: "podcast-digest",
            name: "Podcast Digest",
            base: ["docs"],
            summary: "Structured transcript and takeaway doc.",
          }),
        ]);
        expect(podcastAvailable.available_note).not.toContain("open-artifacts types install");
        expect(github.requests.length).toBe(requestCountAfterInitial + 1);

        for (const excludedIntent of ["xhs-book-cards", "architecture-diagram"]) {
          const excludedQuickstart = (yield* Effect.promise(() =>
            harness.call("tools.call", {
              name: "Artifact",
              arguments: { action: "quickstart", intent: excludedIntent },
              caller: { session, workspace },
            }),
          )) as { readonly available?: unknown };
          expect(excludedQuickstart.available).toBeUndefined();
        }
        expect(github.requests.length).toBe(requestCountAfterInitial + 1);

        // Official Slides template (Google Fonts) and trimmed `translate` (["docs","page"] -> ["docs"]) preview cleanly.
        const slidesPreview = yield* daemonJson(daemon, "types.preview", {
          method: "POST",
          body: { entry: "slides-pitch@open-artifacts" },
        });
        expect(slidesPreview.status).toBe(200);
        expect(slidesPreview.body.compatibility).toEqual({ status: "compatible" });

        const translatePreview = yield* daemonJson(daemon, "types.preview", {
          method: "POST",
          body: { entry: "translate@open-artifacts" },
        });
        expect(translatePreview.status).toBe(200);
        expect(translatePreview.body.compatibility).toEqual({ status: "compatible" });

        // Direct preview of incompatible packages rejects with 422 and stages nothing.
        const xhsPreview = yield* daemonJson(daemon, "types.preview", {
          method: "POST",
          body: { entry: "xhs-book-cards@open-artifacts" },
        });
        expect(xhsPreview.status).toBe(422);
        expect(xhsPreview.body).toMatchObject({
          code: "template_incompatible",
          reasonCode: "starter_contains_script_or_external_resource",
        });

        const archPreview = yield* daemonJson(daemon, "types.preview", {
          method: "POST",
          body: { entry: "architecture-diagram@open-artifacts" },
        });
        expect(archPreview.status).toBe(422);
        expect(archPreview.body).toMatchObject({
          code: "template_incompatible",
          reasonCode: "multiple_bases",
        });

        // 3) 302 cross-origin and same-host cross-repo redirects are blocked with 0 hits to redirected targets.
        github.setRedirect(`http://127.0.0.1:${trap.port}/escaped-redirect`);
        const crossOriginRefresh = yield* daemonJson(
          daemon,
          "marketplaces.entries?name=open-artifacts&fetchMode=refresh",
        );
        expect(crossOriginRefresh.status).toBe(200);
        expect((crossOriginRefresh.body.marketplace as { error?: string }).error).toMatch(
          /does not follow|blocked request/i,
        );
        expect(trap.requests).toEqual([]);

        github.setRedirect(
          `/raw/other-org/other-repo/${OFFICIAL_SNAPSHOT_COMMIT}/marketplace.json`,
        );
        const crossRepoRefresh = yield* daemonJson(
          daemon,
          "marketplaces.entries?name=open-artifacts&fetchMode=refresh",
        );
        expect(crossRepoRefresh.status).toBe(200);
        expect((crossRepoRefresh.body.marketplace as { error?: string }).error).toContain(
          "blocked request",
        );
        expect(github.nonOfficialRequests).toEqual([]);
        github.setRedirect(null);

        // 4) Preview -> install (counted: false) -> Agent discovery -> route guards.
        const podcastPreview = yield* daemonJson(daemon, "types.preview", {
          method: "POST",
          body: { entry: "podcast-digest@open-artifacts" },
        });
        expect(podcastPreview.status).toBe(200);
        expect(podcastPreview.body.compatibility).toEqual({ status: "compatible" });
        const podcastSha = String(podcastPreview.body.sha256);

        const podcastInstall = yield* daemonJson(daemon, "types.install", {
          method: "POST",
          body: { sha256: podcastSha, counted: false },
        });
        expect(podcastInstall.status).toBe(200);
        expect(podcastInstall.body.id).toBe("podcast-digest");
        expect(String(podcastInstall.body.dir)).toBe(
          path.join(home, "installed-types", "podcast-digest"),
        );
        expect(trap.requests).toEqual([]);

        const explainerPreview = yield* daemonJson(daemon, "types.preview", {
          method: "POST",
          body: { entry: "explainer-video@open-artifacts" },
        });
        expect(explainerPreview.status).toBe(200);
        const explainerInstall = yield* daemonJson(daemon, "types.install", {
          method: "POST",
          body: { sha256: String(explainerPreview.body.sha256), counted: false },
        });
        expect(explainerInstall.status).toBe(200);
        expect(trap.requests).toEqual([]);

        // Unregistered folder under installed-types must never load.
        const rogueDir = path.join(home, "installed-types", "rogue-template");
        yield* fs.makeDirectory(rogueDir, { recursive: true });
        yield* fs.writeFileString(
          path.join(rogueDir, "artifact-type.json"),
          `${JSON.stringify({
            slug: "rogue-template",
            uid: "99999999-9999-4000-8000-000000000099",
            name: "Rogue",
            version: "1.0.0",
            description: "Unregistered",
            base: ["docs"],
          })}\n`,
        );

        const daemonTypes = yield* daemonJson(daemon, "types");
        expect(daemonTypes.status).toBe(200);
        const listedDaemonTypes = daemonTypes.body.types as ReadonlyArray<{
          readonly id: string;
          readonly digest?: string;
          readonly sha256?: string;
        }>;
        const podcastTypeView = listedDaemonTypes.find((t) => t.id === "podcast-digest");
        expect(podcastTypeView?.digest).toBe(String(podcastPreview.body.digest));
        expect(podcastTypeView?.sha256).toBe(podcastSha);
        expect(listedDaemonTypes.map((t) => t.id)).toContain("explainer-video");
        expect(listedDaemonTypes.map((t) => t.id)).not.toContain("rogue-template");

        const agentListTypes = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "list", scope: "types" },
            caller: { session, workspace },
          }),
        )) as { types: ReadonlyArray<{ readonly id: string; readonly template?: boolean }> };
        expect(agentListTypes.types.find((t) => t.id === "podcast-digest")?.template).toBe(true);
        expect(agentListTypes.types.find((t) => t.id === "explainer-video")?.template).toBe(true);
        expect(agentListTypes.types.map((t) => t.id)).not.toContain("rogue-template");

        const installedQuickstart = (yield* Effect.promise(() =>
          harness.call("tools.call", {
            name: "Artifact",
            arguments: { action: "quickstart", intent: "podcast-digest" },
            caller: { session, workspace },
          }),
        )) as {
          readonly recommended?: { readonly id: string; readonly template?: boolean } | null;
          readonly available?: unknown;
        };
        expect(installedQuickstart.recommended?.id).toBe("podcast-digest");
        expect(installedQuickstart.recommended?.template).toBe(true);
        expect(installedQuickstart.available).toBeUndefined();

        // Requests with x-open-artifacts-agent header are rejected with 409 across all marketplace/template routes.
        for (const [route, method, body] of [
          ["marketplaces", "GET", undefined],
          ["marketplaces.entries?name=open-artifacts&fetchMode=cache_only", "GET", undefined],
          ["marketplaces.search?q=podcast", "GET", undefined],
          [
            "marketplaces.image?name=open-artifacts&slug=podcast-digest&path=icon.svg&fetchMode=cache_only",
            "GET",
            undefined,
          ],
          ["marketplaces.add", "POST", { source: "other/repo" }],
          ["marketplaces.remove", "POST", { name: "open-artifacts" }],
          ["marketplaces.update", "POST", { name: "open-artifacts" }],
          ["types.preview", "POST", { entry: "podcast-digest@open-artifacts" }],
          ["types.install", "POST", { sha256: podcastSha }],
          ["types.update", "POST", { id: "podcast-digest" }],
          ["types.uninstall", "POST", { id: "podcast-digest" }],
        ] as const) {
          const response = yield* httpJson(`${daemon.origin}/api/open-artifact.${route}`, {
            method,
            headers: {
              Authorization: `Bearer ${daemon.token}`,
              "x-open-artifacts-agent": "claude-code",
            },
            ...(body ? { body } : {}),
          });
          expect(response.status).toBe(409);
        }

        // Requests without daemon token are rejected with 403.
        for (const [route, method, body] of [
          ["marketplaces", "GET", undefined],
          ["marketplaces.entries?name=open-artifacts&fetchMode=cache_only", "GET", undefined],
          ["marketplaces.search?q=podcast", "GET", undefined],
          [
            "marketplaces.image?name=open-artifacts&slug=podcast-digest&path=icon.svg&fetchMode=cache_only",
            "GET",
            undefined,
          ],
          ["types.preview", "POST", { entry: "podcast-digest@open-artifacts" }],
          ["types.install", "POST", { sha256: podcastSha }],
          ["types.update", "POST", { id: "podcast-digest" }],
          ["types.uninstall", "POST", { id: "podcast-digest" }],
        ] as const) {
          const response = yield* httpJson(`${daemon.origin}/api/open-artifact.${route}`, {
            method,
            ...(body ? { body } : {}),
          });
          expect(response.status).toBe(403);
        }

        expect(trap.requests).toEqual([]);
      }),
    ).pipe(Effect.provide(testLayer)),
);

it.live(
  "rolls back failed atomic types.json writes and reconciles interrupted template updates on startup",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-atomic-" });
        const home = path.join(root, "home");
        yield* fs.makeDirectory(home, { recursive: true });

        const stateV1 = buildMarketplaceState({
          commit: OFFICIAL_SNAPSHOT_COMMIT,
          templates: buildOfficialTemplateFixtures({ podcastVersion: "2.7.0" }),
        });
        const stateV2 = buildMarketplaceState({
          commit: OFFICIAL_SNAPSHOT_COMMIT_V2,
          templates: buildOfficialTemplateFixtures({ podcastVersion: "2.8.0" }),
        });
        const stateV3Incompatible = buildMarketplaceState({
          commit: OFFICIAL_SNAPSHOT_COMMIT_V3,
          templates: buildOfficialTemplateFixtures({
            podcastVersion: "2.9.0",
            podcastExtraFiles: { "starter/injected.js": "alert(1);\n" },
          }),
        });

        const github = yield* startMockGitHubServer(stateV1);
        const daemonEnv = {
          OPEN_ARTIFACTS_GITHUB_API: github.apiBase,
          OPEN_ARTIFACTS_GITHUB_RAW: github.rawBase,
        };

        const installedDir = path.join(home, "installed-types", "podcast-digest");
        const typesJsonPath = path.join(home, "types.json");

        // Phase 1: Install v1, simulate types.json write failure on v2 update -> automatic rollback to v1, and reject incompatible v3.
        yield* Effect.scoped(
          Effect.gen(function* () {
            const daemon = yield* withDaemon(home, daemonEnv);
            const previewV1 = yield* daemonJson(daemon, "types.preview", {
              method: "POST",
              body: { entry: "podcast-digest@open-artifacts" },
            });
            expect(previewV1.status).toBe(200);
            const installV1 = yield* daemonJson(daemon, "types.install", {
              method: "POST",
              body: { sha256: String(previewV1.body.sha256), counted: false },
            });
            expect(installV1.status).toBe(200);

            // Prepare v2 update preview.
            github.setState(stateV2);
            const previewV2 = yield* daemonJson(daemon, "types.update", {
              method: "POST",
              body: { id: "podcast-digest" },
            });
            expect(previewV2.status).toBe(200);
            expect(previewV2.body.version).toBe("2.8.0");
            const shaV2 = String(previewV2.body.sha256);

            // Simulate types.json write failure by making home read-only while installed-types & types-staging remain writable.
            if (process.getuid?.() !== 0) {
              yield* Effect.promise(() => NodeFSP.chmod(home, 0o500));
              try {
                const failedUpdate = yield* daemonJson(daemon, "types.update", {
                  method: "POST",
                  body: { id: "podcast-digest", sha256: shaV2 },
                });
                expect(failedUpdate.status).toBeGreaterThanOrEqual(400);
              } finally {
                yield* Effect.promise(() => NodeFSP.chmod(home, 0o700));
              }

              const manifestAfterFailure = JSON.parse(
                yield* fs.readFileString(path.join(installedDir, "artifact-type.json")),
              ) as { version: string };
              expect(manifestAfterFailure.version).toBe("2.7.0");

              const indexAfterFailure = JSON.parse(yield* fs.readFileString(typesJsonPath)) as {
                types: Record<string, { version: string; digest: string }>;
              };
              expect(indexAfterFailure.types["podcast-digest"]?.version).toBe("2.7.0");
              expect(indexAfterFailure.types["podcast-digest"]?.digest).toBe(
                stateV1.digests["podcast-digest"],
              );

              const leftoverOld = (yield* fs.readDirectory(
                path.join(home, "installed-types"),
              )).filter((name) => name.endsWith(".old"));
              expect(leftoverOld).toEqual([]);
            }

            // Incompatible v3 update is rejected before staging and leaves v1 intact.
            github.setState(stateV3Incompatible);
            const previewV3 = yield* daemonJson(daemon, "types.update", {
              method: "POST",
              body: { id: "podcast-digest" },
            });
            expect(previewV3.status).toBe(422);
            expect(previewV3.body).toMatchObject({
              code: "template_incompatible",
              reasonCode: "package_contains_script_file",
            });
          }),
        );

        // Phase 2: Crash window 1 — directory swapped to v2, .old has v1, types.json still points to v1 -> startup rolls back to v1.
        const v1SnapshotDir = path.join(root, "v1-copy");
        const v2SnapshotDir = path.join(root, "v2-copy");
        yield* Effect.promise(() => NodeFSP.cp(installedDir, v1SnapshotDir, { recursive: true }));
        yield* Effect.promise(() => NodeFSP.mkdir(v2SnapshotDir, { recursive: true }));
        const v2Template = buildOfficialTemplateFixtures({ podcastVersion: "2.8.0" })[0]!;
        for (const [rel, raw] of Object.entries(v2Template.files)) {
          const full = path.join(v2SnapshotDir, rel);
          yield* Effect.promise(() => NodeFSP.mkdir(path.dirname(full), { recursive: true }));
          yield* Effect.promise(() => NodeFSP.writeFile(full, raw));
        }

        // Phase 2a (F20): Crash window 1a — v1 moved to .old + .txn.json written, crashed BEFORE v2 moved into dest -> startup restores v1 from .old.
        const crash1aOld = path.join(home, "installed-types", ".podcast-digest.crash1a.old");
        const podcastTxnPath = path.join(home, "installed-types", ".podcast-digest.txn.json");
        yield* Effect.promise(() => NodeFSP.rename(installedDir, crash1aOld));
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            podcastTxnPath,
            JSON.stringify({
              op: "install",
              id: "podcast-digest",
              uid: v2Template.uid,
              version: "2.8.0",
              digest: stateV2.digests["podcast-digest"],
              aside: ".podcast-digest.crash1a.old",
            }),
          ),
        );

        yield* Effect.scoped(
          Effect.gen(function* () {
            const daemon = yield* withDaemon(home, daemonEnv);
            const manifest = JSON.parse(
              yield* fs.readFileString(path.join(installedDir, "artifact-type.json")),
            ) as { version: string };
            expect(manifest.version).toBe("2.7.0");
            const remaining = yield* fs.readDirectory(path.join(home, "installed-types"));
            expect(remaining.some((name) => name.endsWith(".old"))).toBe(false);
            expect(remaining.some((name) => name.endsWith(".txn.json"))).toBe(false);
            const typesRes = yield* daemonJson(daemon, "types");
            expect(
              (typesRes.body.types as ReadonlyArray<{ id: string; version: string }>).find(
                (t) => t.id === "podcast-digest",
              )?.version,
            ).toBe("2.7.0");
          }),
        );

        // Phase 2b (F20): Crash window 1b — directory swapped to v2, .old has v1, .txn.json present, types.json still points to v1 -> startup rolls back to v1.
        const crash1Old = path.join(home, "installed-types", ".podcast-digest.crash1.old");
        yield* Effect.promise(() => NodeFSP.rename(installedDir, crash1Old));
        yield* Effect.promise(() => NodeFSP.cp(v2SnapshotDir, installedDir, { recursive: true }));
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            podcastTxnPath,
            JSON.stringify({
              op: "install",
              id: "podcast-digest",
              uid: v2Template.uid,
              version: "2.8.0",
              digest: stateV2.digests["podcast-digest"],
              aside: ".podcast-digest.crash1.old",
            }),
          ),
        );

        yield* Effect.scoped(
          Effect.gen(function* () {
            const daemon = yield* withDaemon(home, daemonEnv);
            const manifest = JSON.parse(
              yield* fs.readFileString(path.join(installedDir, "artifact-type.json")),
            ) as { version: string };
            expect(manifest.version).toBe("2.7.0");
            const remaining = yield* fs.readDirectory(path.join(home, "installed-types"));
            expect(remaining.some((name) => name.endsWith(".old"))).toBe(false);
            expect(remaining.some((name) => name.endsWith(".txn.json"))).toBe(false);
            const typesRes = yield* daemonJson(daemon, "types");
            expect(
              (typesRes.body.types as ReadonlyArray<{ id: string; version: string }>).find(
                (t) => t.id === "podcast-digest",
              )?.version,
            ).toBe("2.7.0");
          }),
        );

        // Phase 3 (F20): Crash window 2 — directory is v2, types.json already points to v2 digest, .old still has v1, .txn.json present -> startup keeps v2 and removes .old.
        const crash2Old = path.join(home, "installed-types", ".podcast-digest.crash2.old");
        yield* Effect.promise(() => NodeFSP.rename(installedDir, crash2Old));
        yield* Effect.promise(() => NodeFSP.cp(v2SnapshotDir, installedDir, { recursive: true }));
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            podcastTxnPath,
            JSON.stringify({
              op: "install",
              id: "podcast-digest",
              uid: v2Template.uid,
              version: "2.8.0",
              digest: stateV2.digests["podcast-digest"],
              aside: ".podcast-digest.crash2.old",
            }),
          ),
        );
        const currentIndex = JSON.parse(yield* fs.readFileString(typesJsonPath)) as {
          version: number;
          types: Record<string, Record<string, unknown>>;
        };
        currentIndex.types["podcast-digest"] = {
          ...currentIndex.types["podcast-digest"],
          version: "2.8.0",
          digest: stateV2.digests["podcast-digest"],
        };
        yield* fs.writeFileString(typesJsonPath, `${JSON.stringify(currentIndex, null, 2)}\n`);

        yield* Effect.scoped(
          Effect.gen(function* () {
            const daemon = yield* withDaemon(home, daemonEnv);
            const manifest = JSON.parse(
              yield* fs.readFileString(path.join(installedDir, "artifact-type.json")),
            ) as { version: string };
            expect(manifest.version).toBe("2.8.0");
            const remaining = yield* fs.readDirectory(path.join(home, "installed-types"));
            expect(remaining.some((name) => name.endsWith(".old"))).toBe(false);
            expect(remaining.some((name) => name.endsWith(".txn.json"))).toBe(false);
            const typesRes = yield* daemonJson(daemon, "types");
            expect(
              (typesRes.body.types as ReadonlyArray<{ id: string; version: string }>).find(
                (t) => t.id === "podcast-digest",
              )?.version,
            ).toBe("2.8.0");
          }),
        );

        // Phase 4 (F13): Interrupted first install (folder moved into place + .txn.json, types.json not written)
        // rolls back cleanly on startup so reinstallation succeeds without conflict, while an unmanaged folder
        // without a transaction marker is never touched.
        const explainerDir = path.join(home, "installed-types", "explainer-video");
        const unmanagedDir = path.join(home, "installed-types", "unmanaged-user-folder");
        const explainerFixture = buildOfficialTemplateFixtures()[1]!;
        yield* Effect.promise(() => NodeFSP.mkdir(explainerDir, { recursive: true }));
        for (const [rel, raw] of Object.entries(explainerFixture.files)) {
          const full = path.join(explainerDir, rel);
          yield* Effect.promise(() => NodeFSP.mkdir(path.dirname(full), { recursive: true }));
          yield* Effect.promise(() => NodeFSP.writeFile(full, raw));
        }
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            path.join(home, "installed-types", ".explainer-video.txn.json"),
            JSON.stringify({
              op: "install",
              id: "explainer-video",
              uid: explainerFixture.uid,
              version: explainerFixture.version,
              digest: stateV1.digests["explainer-video"],
              aside: null,
            }),
          ),
        );
        yield* Effect.promise(() => NodeFSP.mkdir(unmanagedDir, { recursive: true }));
        yield* Effect.promise(() =>
          NodeFSP.writeFile(path.join(unmanagedDir, "keep.txt"), "do not delete"),
        );

        // Phase 5 (F13): Interrupted uninstall (types.json removed podcast-digest + .txn.json present,
        // folder still on disk) completes removal on startup.
        const uninstallIndex = JSON.parse(yield* fs.readFileString(typesJsonPath)) as {
          version: number;
          types: Record<string, Record<string, unknown>>;
        };
        delete uninstallIndex.types["podcast-digest"];
        yield* fs.writeFileString(typesJsonPath, `${JSON.stringify(uninstallIndex, null, 2)}\n`);
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            path.join(home, "installed-types", ".podcast-digest.txn.json"),
            JSON.stringify({ version: 1, op: "uninstall", id: "podcast-digest" }),
          ),
        );

        github.setState(stateV1);
        yield* Effect.scoped(
          Effect.gen(function* () {
            const daemon = yield* withDaemon(home, daemonEnv);
            // Interrupted first install rolled back -> folder gone & reinstalling succeeds without conflict.
            expect(yield* fs.exists(explainerDir)).toBe(false);
            // Interrupted uninstall completed -> folder gone.
            expect(yield* fs.exists(installedDir)).toBe(false);
            // Unmanaged folder untouched.
            expect(yield* fs.exists(path.join(unmanagedDir, "keep.txt"))).toBe(true);

            const refreshed = yield* daemonJson(
              daemon,
              "marketplaces.entries?name=open-artifacts&fetchMode=refresh",
            );
            expect(refreshed.status).toBe(200);

            const prevExplainer = yield* daemonJson(daemon, "types.preview", {
              method: "POST",
              body: { entry: "explainer-video@open-artifacts" },
            });
            expect(prevExplainer.status).toBe(200);
            const commitExplainer = yield* daemonJson(daemon, "types.install", {
              method: "POST",
              body: { sha256: String(prevExplainer.body.sha256), counted: false },
            });
            expect(commitExplainer.status).toBe(200);
          }),
        );
      }),
    ).pipe(Effect.provide(testLayer)),
);

it.live(
  "deduplicates template publish by bottegaSubmissionId and keeps artifacts usable after template uninstall and daemon restart",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-oa-lifecycle-" });
        const home = path.join(root, "home");
        const workspace = path.join(root, "workspace");
        yield* fs.makeDirectory(workspace, { recursive: true });

        const github = yield* startMockGitHubServer(
          buildMarketplaceState({
            commit: OFFICIAL_SNAPSHOT_COMMIT,
            templates: buildOfficialTemplateFixtures(),
          }),
        );
        const feedbackToken = "lifecycle-feedback-token";
        const feedbackAuthServer = yield* Effect.acquireDisposable(
          Effect.callback<{
            readonly url: string;
            readonly [Symbol.dispose]: () => void;
          }>((resume) => {
            const server = NodeHttp.createServer((request, response) => {
              request.resume();
              if (
                request.url === "/budget" ||
                request.headers["x-bottega-artifact-feedback"] === feedbackToken
              ) {
                response.writeHead(204);
                response.end();
                return;
              }
              response.writeHead(403);
              response.end();
            });
            server.listen(0, "127.0.0.1", () => {
              const address = server.address();
              if (!address || typeof address === "string") {
                throw new Error("Missing feedback auth port");
              }
              resume(
                Effect.succeed({
                  url: `http://127.0.0.1:${address.port}`,
                  [Symbol.dispose]: () => {
                    server.close();
                    server.closeAllConnections?.();
                  },
                }),
              );
            });
          }),
        );
        const daemonEnv = {
          OPEN_ARTIFACTS_GITHUB_API: github.apiBase,
          OPEN_ARTIFACTS_GITHUB_RAW: github.rawBase,
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: feedbackAuthServer.url,
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: "lifecycle-key",
        };
        const session = "thread-templates-lifecycle";

        let createdUrl = "";
        let createdId = "";
        let createdRoot = "";

        // Phase 1: Install podcast-digest, verify concurrent + persisted bottegaSubmissionId deduplication, write doc & comment.
        yield* Effect.scoped(
          Effect.gen(function* () {
            const daemon = yield* withDaemon(home, daemonEnv);
            const harness = yield* Effect.acquireRelease(
              Effect.promise(() => connectHarness(daemon, async () => ({ opened: true }))),
              (conn) => Effect.sync(() => conn.close()),
            );
            yield* Effect.promise(() =>
              harness.call("bottega.projectRoots", { projectRoots: [workspace] }),
            );
            yield* Effect.promise(() =>
              harness.call("session.attach", { session, workspace, title: "Lifecycle" }),
            );

            const preview = yield* daemonJson(daemon, "types.preview", {
              method: "POST",
              body: { entry: "podcast-digest@open-artifacts" },
            });
            expect(preview.status).toBe(200);
            const install = yield* daemonJson(daemon, "types.install", {
              method: "POST",
              body: { sha256: String(preview.body.sha256), counted: false },
            });
            expect(install.status).toBe(200);

            const submissionId = "sub-dedup-001";
            const [first, second] = yield* Effect.promise(
              () =>
                Promise.all([
                  harness.call("tools.call", {
                    name: "Artifact",
                    arguments: {
                      action: "publish",
                      type_url: "open-artifact://type/podcast-digest",
                      title: "Episode 42 Notes",
                      open: "never",
                    },
                    caller: { session, workspace },
                    bottegaProjectRoots: [workspace],
                    bottegaSubmissionId: submissionId,
                  }),
                  harness.call("tools.call", {
                    name: "Artifact",
                    arguments: {
                      action: "publish",
                      type_url: "open-artifact://type/podcast-digest",
                      title: "Episode 42 Notes",
                      open: "never",
                    },
                    caller: { session, workspace },
                    bottegaProjectRoots: [workspace],
                    bottegaSubmissionId: submissionId,
                  }),
                ]) as Promise<
                  [
                    { url: string; root: string; view_url: string; type_url: string },
                    { url: string; root: string; view_url: string; type_url: string },
                  ]
                >,
            );
            expect(first.url).toBe(second.url);
            expect(first.root).toBe(second.root);
            expect(first.view_url).toBe(second.view_url);
            expect(first.type_url).toBe("open-artifact://type/docs");

            createdUrl = first.url;
            createdRoot = first.root;
            createdId = createdUrl.split("/").at(-1) ?? "";
            expect(createdId.startsWith("art_")).toBe(true);

            const listedBeforeRestart = yield* daemonJson(daemon, "artifacts");
            expect((listedBeforeRestart.body.artifacts as ReadonlyArray<unknown>).length).toBe(1);

            const recordOnDisk = JSON.parse(
              yield* fs.readFileString(path.join(home, "artifacts", `${createdId}.json`)),
            ) as { bottegaSubmissionId?: string; type: string };
            expect(recordOnDisk.bottegaSubmissionId).toBe(submissionId);
            expect(recordOnDisk.type).toBe("docs");

            // Write real document content through the docs type server.
            const docCreate = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: {
                  action: "call",
                  url: createdUrl,
                  name: "create",
                  args: {
                    call: {
                      name: "Episode 42 Notes",
                      doc: { markdown: "# Episode 42\n\nKey takeaway from the podcast.\n" },
                    },
                  },
                },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
              }),
            )) as { error?: unknown };
            expect(docCreate.error).toBeUndefined();
          }),
        );

        // Phase 2: Restart daemon -> retry with same bottegaSubmissionId deduplicates; new submissionId creates a 2nd artifact; uninstall template.
        yield* Effect.scoped(
          Effect.gen(function* () {
            const daemon = yield* withDaemon(home, daemonEnv);
            const harness = yield* Effect.acquireRelease(
              Effect.promise(() => connectHarness(daemon, async () => ({ opened: true }))),
              (conn) => Effect.sync(() => conn.close()),
            );
            yield* Effect.promise(() =>
              harness.call("bottega.projectRoots", { projectRoots: [workspace] }),
            );
            yield* Effect.promise(() =>
              harness.call("session.attach", { session, workspace, title: "Lifecycle Restart" }),
            );

            const retrySame = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: {
                  action: "publish",
                  type_url: "open-artifact://type/podcast-digest",
                  title: "Episode 42 Notes",
                  open: "never",
                },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
                bottegaSubmissionId: "sub-dedup-001",
              }),
            )) as { url: string; root: string };
            expect(retrySame.url).toBe(createdUrl);
            expect(retrySame.root).toBe(createdRoot);

            const afterRetry = yield* daemonJson(daemon, "artifacts");
            expect((afterRetry.body.artifacts as ReadonlyArray<unknown>).length).toBe(1);

            const secondSubmission = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: {
                  action: "publish",
                  type_url: "open-artifact://type/podcast-digest",
                  title: "Episode 42 Notes",
                  open: "never",
                },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
                bottegaSubmissionId: "sub-dedup-002",
              }),
            )) as { url: string };
            expect(secondSubmission.url).not.toBe(createdUrl);

            const afterSecond = yield* daemonJson(daemon, "artifacts");
            expect((afterSecond.body.artifacts as ReadonlyArray<unknown>).length).toBe(2);

            const uninstall = yield* daemonJson(daemon, "types.uninstall", {
              method: "POST",
              body: { id: "podcast-digest" },
            });
            expect(uninstall.status).toBe(200);
          }),
        );

        // Phase 3: Restart daemon after uninstall -> old artifact still opens, edits, comments, and exports.
        yield* Effect.scoped(
          Effect.gen(function* () {
            const deliveredWakes: Array<{ text?: string }> = [];
            const daemon = yield* withDaemon(home, daemonEnv);
            const harness = yield* Effect.acquireRelease(
              Effect.promise(() =>
                connectHarness(daemon, async (method, params) => {
                  if (method === "wake.deliver") {
                    deliveredWakes.push(params as { text?: string });
                    return { status: "resumed" };
                  }
                  return { opened: true };
                }),
              ),
              (conn) => Effect.sync(() => conn.close()),
            );
            yield* Effect.promise(() =>
              harness.call("bottega.projectRoots", { projectRoots: [workspace] }),
            );
            yield* Effect.promise(() =>
              harness.call("session.attach", { session, workspace, title: "After Uninstall" }),
            );

            const daemonTypes = yield* daemonJson(daemon, "types");
            expect(
              (daemonTypes.body.types as ReadonlyArray<{ id: string }>).map((t) => t.id),
            ).not.toContain("podcast-digest");

            const artifactInfo = yield* daemonJson(daemon, `artifact?id=${createdId}`);
            expect(artifactInfo.status).toBe(200);
            expect(artifactInfo.body.type).toBe("docs");
            expect(artifactInfo.body.template).toMatchObject({
              slug: "podcast-digest",
              installed: false,
            });

            const boot = yield* daemonJson(daemon, `artifacts.boot?id=${createdId}`);
            expect(boot.status).toBe(200);
            expect(boot.body.problem).toBeNull();
            expect(typeof boot.body.page).toBe("string");

            const readBack = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: { action: "read", url: createdUrl },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
              }),
            )) as { error?: unknown; template?: { installed?: boolean } };
            expect(readBack.error).toBeUndefined();
            expect(readBack.template?.installed).toBe(false);

            // Read the doc's tab ref and edit it after template uninstall.
            const docIndex = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: {
                  action: "call",
                  url: createdUrl,
                  name: "read",
                  args: { call: {} },
                },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
              }),
            )) as {
              error?: unknown;
              files?: ReadonlyArray<{ content?: { id?: string } }>;
            };
            expect(docIndex.error).toBeUndefined();
            const tabNodeId = docIndex.files?.[0]?.content?.id;
            expect(typeof tabNodeId).toBe("string");

            const edited = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: {
                  action: "call",
                  url: createdUrl,
                  name: "update",
                  args: {
                    call: {
                      ref: { object: "node", id: tabNodeId },
                      payload: {
                        ops: [
                          {
                            op: "replace",
                            target: { kind: "find", text: "Key takeaway from the podcast." },
                            source: { text: "Tightened takeaway after template uninstall." },
                          },
                        ],
                      },
                    },
                  },
                },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
              }),
            )) as { error?: unknown };
            expect(edited.error).toBeUndefined();

            // Export markdown after template uninstall.
            const exported = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: {
                  action: "call",
                  url: createdUrl,
                  name: "export",
                  args: { format: "markdown" },
                },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
              }),
            )) as { error?: unknown; markdown?: string };
            expect(exported.error).toBeUndefined();
            expect(exported.markdown).toContain("Tightened takeaway after template uninstall.");

            // Create, send, read, and reply to a real comment thread after template uninstall.
            const pageUrl = new URL(String(boot.body.page));
            const createdComment = yield* httpJson(new URL("_api/comments/create", pageUrl), {
              method: "POST",
              body: {
                input: {
                  anchor: "page",
                  label: "Episode 42",
                  text: "Please tighten the summary.",
                },
              },
            });
            expect(createdComment.status).toBe(200);
            const threadId = (createdComment.body.thread as { id: string }).id;

            const sentComment = yield* httpJson(new URL("_api/comments/send", pageUrl), {
              method: "POST",
              headers: { "x-bottega-artifact-feedback": feedbackToken },
              body: { threadId },
            });
            expect(sentComment.status).toBe(200);
            expect(
              deliveredWakes.some((wake) => wake.text?.includes("Please tighten the summary.")),
            ).toBe(true);

            const readComments = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "ArtifactComments",
                arguments: { action: "read", url: createdUrl },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
              }),
            )) as { error?: unknown; threads?: ReadonlyArray<{ id: string }> };
            expect(readComments.error).toBeUndefined();
            expect(readComments.threads?.map((t) => t.id)).toContain(threadId);

            const replied = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "ArtifactComments",
                arguments: {
                  action: "reply",
                  url: createdUrl,
                  thread_id: threadId,
                  text: "Tightened the summary.",
                  resolve: true,
                },
                caller: { session, workspace },
                bottegaProjectRoots: [workspace],
              }),
            )) as { error?: unknown; replied?: boolean };
            expect(replied.error).toBeUndefined();
            expect(replied.replied).toBe(true);
          }),
        );
      }),
    ).pipe(Effect.provide(testLayer)),
);

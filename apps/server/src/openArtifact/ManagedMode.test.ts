/**
 * [INPUT]: The patched Open Artifact 0.20.0 daemon, temporary isolated state directories, and loopback HTTP/Harness clients.
 * [OUTPUT]: End-to-end checks for managed-mode boundaries, held-back upstream features, browser downloads, and 0.17.0 upgrade compatibility.
 * [POS]: Integration tests for Bottega's managed Open Artifact daemon and type servers.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off -- Tests raw loopback Host/Origin headers against the real daemon and type server.
import * as NodeHttp from "node:http";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { FetchHttpClient, HttpBody, HttpClient } from "effect/http";
import { startDaemon, type Daemon } from "./Daemon.ts";
import { connectHarness } from "./Harness.ts";

const testLayer = Layer.merge(NodeServices.layer, FetchHttpClient.layer);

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
  readonly close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const request = NodeHttp.request({ host: "127.0.0.1", port, path, headers }, (response) => {
      const ended = new Promise<void>((onEnd) => {
        response.once("end", onEnd);
        response.once("close", onEnd);
      });
      response.resume();
      resolve({
        status: response.statusCode ?? 0,
        ended,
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

        const daemon = yield* withDaemon(home, {
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: "http://127.0.0.1:1",
          OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: "test-key",
        });

        expect(new URL(daemon.origin).hostname).toBe("127.0.0.1");

        const hello = yield* Effect.promise(() => rawHarnessHello(daemon));
        const features = Array.isArray(hello.features) ? hello.features : [];
        expect(features).not.toContain("sample.create");
        expect(features).not.toContain("mcp.proxy");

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

        const remotes = yield* daemonJson(daemon, "remotes");
        expect(remotes.status).toBe(200);
        expect(remotes.body.remotes).toEqual([]);

        for (const [route, method, body] of [
          ["models.list", "GET", undefined],
          ["models.set", "POST", { provider: "openai", apiKey: "sk-test" }],
          ["grants.list", "GET", undefined],
          ["usage.summary", "GET", undefined],
        ] as const) {
          const response = yield* daemonJson(daemon, route, {
            method,
            ...(body ? { body } : {}),
          });
          expect(response.status).toBe(409);
        }

        const homeResponse = yield* http.get(`${daemon.origin}/`);
        const homeHtml = yield* homeResponse.text;
        expect(homeHtml).toContain('[data-testid="model-settings"]');

        const session = "thread-managed-check";
        yield* Effect.promise(() =>
          harness.call("session.attach", { session, workspace, title: "Managed Check" }),
        );

        const publishAndBoot = (type: "docs" | "sheets" | "data" | "design", title: string) =>
          Effect.gen(function* () {
            const published = (yield* Effect.promise(() =>
              harness.call("tools.call", {
                name: "Artifact",
                arguments: { action: "publish", type_url: `open-artifact://type/${type}`, title },
                caller: { session, workspace },
              }),
            )) as { url: string };
            const id = published.url.slice("open-artifact://artifact/".length);
            const blanked = yield* daemonJson(daemon, "artifacts.blank", {
              method: "POST",
              body: { id },
            });
            expect(blanked.status).toBe(200);
            const boot = yield* daemonJson(daemon, `artifacts.boot?id=${encodeURIComponent(id)}`);
            expect(boot.status).toBe(200);
            const page = new URL(String(boot.body.page));
            expect(page.hostname).toBe("127.0.0.1");
            return { id, boot: boot.body, page };
          });

        const docs = yield* publishAndBoot("docs", "Managed Doc");

        // An iPhone's preview tunnel reaches the daemon as `localhost` and carries no `127.0.0.1`
        // address; it must get a localhost editor URL and its own CORS origin even right after a
        // 127.0.0.1 Shell opened the same artifact.
        const daemonPort = Number(new URL(daemon.origin).port);
        const localhostOrigin = `http://localhost:${daemonPort}`;
        const shell127 = yield* Effect.promise(() =>
          loopbackGet(daemonPort, `/a/${encodeURIComponent(docs.id)}`, {
            host: `127.0.0.1:${daemonPort}`,
          }),
        );
        expect(shell127.status).toBe(200);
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
        expect(localhostPage.searchParams.get("open_artifact_shell")).toBe(localhostOrigin);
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
        const relocatedPage = new URL(String(bootAfterRelocate.page));
        expect(relocatedPage.pathname).not.toBe(localhostPage.pathname);
        const relocatedSession = yield* Effect.promise(() =>
          loopbackGet(Number(relocatedPage.port), new URL("_api/session", relocatedPage).pathname, {
            host: relocatedPage.host,
            origin: localhostOrigin,
          }),
        );
        expect(relocatedSession.status).toBe(200);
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
        const designHtml = yield* (yield* http.get(design.page.href)).text;
        const designEntryMatch =
          /src="(\/_open-artifact\/editors\/design\/assets\/bottega-design-[a-f0-9]{64}\.js)"/.exec(
            designHtml,
          );
        expect(designEntryMatch?.[1]).toBeTruthy();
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

      const remainingPrimary = yield* fs.readDirectory(path.join(home, "bottega-feedback"));
      const remainingFallback = yield* fs.readDirectory(
        path.join(home, "inbox", "bottega-feedback"),
      );
      expect(remainingPrimary).toEqual([]);
      expect(remainingFallback).toEqual([]);
    }),
  ).pipe(Effect.provide(testLayer)),
);

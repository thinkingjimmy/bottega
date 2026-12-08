/**
 * [INPUT]: The patched Open Artifact 0.20.0 daemon, temporary isolated state directories, and loopback HTTP/Harness clients.
 * [OUTPUT]: End-to-end checks for managed-mode boundaries, held-back upstream features, browser downloads, and 0.17.0 upgrade compatibility.
 * [POS]: Integration tests for Bottega's managed Open Artifact daemon and type servers.
 * [PROTOCOL]: Update this header when making changes.
 */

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

        const publishAndBoot = (type: "docs" | "sheets" | "data", title: string) =>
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

        // An iPhone's preview tunnel reaches the daemon as `localhost` and carries no `127.0.0.1` address.
        const aliased = yield* httpJson(
          `http://localhost:${new URL(daemon.origin).port}/api/open-artifact.artifacts.boot?id=${encodeURIComponent(docs.id)}&fresh=1`,
          { headers: { Authorization: `Bearer ${daemon.token}` } },
        );
        expect(aliased.status).toBe(200);
        const aliasedPage = new URL(String(aliased.body.page));
        expect(aliasedPage.hostname).toBe("localhost");
        expect(aliasedPage.port).toBe(docs.page.port);
        expect(new URL(String(aliased.body.pageUrl)).hostname).toBe("localhost");
        const aliasedSession = yield* httpJson(new URL("_api/session", aliasedPage));
        expect(aliasedSession.status).toBe(200);
        expect(aliasedSession.body.viewer).toMatchObject({ role: "owner" });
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

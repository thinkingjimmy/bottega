/**
 * [INPUT]: An isolated feedback listener and intercepted artifact feedback requests.
 * [OUTPUT]: Checks that forwarding requires the current preview and artifact, and that the daemon key alone cannot authorize it.
 * [POS]: Tests of the Open Artifact feedback authorization service.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { chromium, type Frame, type Page, type Route } from "playwright-core";
import * as ServerConfig from "../config.ts";
import {
  artifactShellBridgeScript,
  FeedbackAuthorization,
  layer,
} from "./FeedbackAuthorization.ts";

it.live("forwards feedback only for the active authorized artifact", () =>
  Effect.gen(function* () {
    const authorization = yield* FeedbackAuthorization;
    const { OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: url, OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: key } =
      authorization.daemonEnv;
    const check = (authorization?: string) =>
      HttpClient.post(url!, authorization ? { headers: { authorization } } : {}).pipe(
        Effect.map((response) => response.status),
        Effect.provide(FetchHttpClient.layer),
      );
    expect(yield* check()).toBe(403);
    expect(yield* check(`Bearer ${key}`)).toBe(403);

    const artifact = "art_0123456789";
    const shell = new URL(`http://127.0.0.1:9180/a/${artifact}`);
    const ask = new URL("/api/open-artifact.artifacts.ask", shell);
    const mainFrame = {};
    let active = shell.href;
    let canSend = true;
    let intercept: ((route: Route) => Promise<void>) | undefined;
    const page = {
      url: () => active,
      mainFrame: () => mainFrame,
      async route(matches: (url: URL) => boolean, handle: (route: Route) => Promise<void>) {
        expect(matches(ask)).toBe(true);
        intercept = handle;
      },
    } as unknown as Page;
    yield* Effect.promise(() => authorization.guardStream(page, shell, () => canSend));
    expect(intercept).toBeDefined();

    const send = (id: string) =>
      Effect.promise(async () => {
        let status: number | undefined;
        await intercept!({
          request: () => ({
            method: () => "POST",
            url: () => ask.href,
            frame: () => mainFrame,
            postDataJSON: () => ({ id }),
            postDataBuffer: () => Buffer.from(JSON.stringify({ id })),
            allHeaders: async () => ({ "content-type": "application/json" }),
          }),
          async fulfill(response: { status: number }) {
            status = response.status;
          },
          async continue() {},
        } as unknown as Route);
        return status;
      });
    canSend = false;
    expect(yield* send(artifact)).toBeUndefined();
    canSend = true;
    expect(yield* send("art_9876543210")).toBeUndefined();
    active = `${shell.origin}/a/art_9876543210`;
    expect(yield* send(artifact)).toBeUndefined();
    active = shell.href;
    expect(yield* send(artifact)).toBe(202);
  }).pipe(
    Effect.provide(
      layer.pipe(
        Layer.provide(
          ServerConfig.layerTest(process.cwd(), { prefix: "artifact-feedback-" }).pipe(
            Layer.provide(NodeServices.layer),
          ),
        ),
        Layer.provide(
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make((request) =>
              Effect.sync(() => {
                expect(request.headers["x-bottega-artifact-feedback"]).toMatch(/^[a-f0-9]{64}$/);
                return HttpClientResponse.fromWeb(request, new Response(null, { status: 202 }));
              }),
            ),
          ),
        ),
      ),
    ),
  ),
);

it.live(
  "authorizes Sheets connected-table refreshes while letting ordinary sheet edits pass through",
  () => {
    const artifact = "art_0123456789";
    let viewerRole = "owner";
    let forwarded = 0;
    const configLayer = ServerConfig.layerTest(process.cwd(), {
      prefix: "artifact-sheet-refresh-",
    }).pipe(Layer.provide(NodeServices.layer));
    const httpLayer = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.sync(() => {
          if (request.method === "GET" && request.url.endsWith("/_api/session")) {
            return HttpClientResponse.fromWeb(
              request,
              Response.json({
                artifact: { id: artifact, type: "sheets" },
                viewer: { role: viewerRole },
              }),
            );
          }
          expect(request.headers["x-bottega-artifact-feedback"]).toMatch(/^[a-f0-9]{64}$/);
          forwarded += 1;
          return HttpClientResponse.fromWeb(
            request,
            Response.json({ kind: "refreshAsked" }, { status: 200 }),
          );
        }),
      ),
    );
    return Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const authorization = yield* FeedbackAuthorization;
      const shell = new URL(`http://127.0.0.1:9180/a/${artifact}`);
      const mount = "/sheets/0123456789abcdef0123456789abcdef/";
      const editorOrigin = "http://127.0.0.1:9280";
      const sheetSend = new URL(`${mount}_api/sheet/send`, editorOrigin);
      const nonSheetSend = new URL(
        "/docs/0123456789abcdef0123456789abcdef/_api/sheet/send",
        editorOrigin,
      );
      const serversDir = path.join(config.baseDir, "open-artifact", "servers");
      yield* fs.makeDirectory(serversDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(serversDir, "sheets.json"),
        JSON.stringify({ url: editorOrigin }),
      );

      const mainFrame = {
        childFrames: () => [editorFrame],
      };
      const editorFrame = {
        url: () => `${editorOrigin}${mount}`,
        parentFrame: () => mainFrame,
      };
      let canSend = true;
      let canSendCalls = 0;
      let intercept: ((route: Route) => Promise<void>) | undefined;
      const page = {
        url: () => shell.href,
        mainFrame: () => mainFrame,
        async route(matches: (url: URL) => boolean, handle: (route: Route) => Promise<void>) {
          expect(matches(sheetSend)).toBe(true);
          expect(matches(nonSheetSend)).toBe(false);
          intercept = handle;
        },
      } as unknown as Page;

      yield* Effect.promise(() =>
        authorization.guardStream(page, shell, () => {
          canSendCalls += 1;
          return canSend;
        }),
      );

      const postSheet = (body: object) =>
        Effect.promise(async () => {
          let fulfilled: number | undefined;
          let continued = false;
          await intercept!({
            request: () => ({
              method: () => "POST",
              url: () => sheetSend.href,
              frame: () => editorFrame,
              postDataJSON: () => body,
              postDataBuffer: () => Buffer.from(JSON.stringify(body)),
              allHeaders: async () => ({ "content-type": "application/json" }),
            }),
            async fulfill(response: { status: number }) {
              fulfilled = response.status;
            },
            async continue() {
              continued = true;
            },
          } as unknown as Route);
          return { fulfilled, continued };
        });

      const editResult = yield* postSheet({ kind: "edit", sheetId: "s1", changes: [] });
      expect(editResult).toEqual({ fulfilled: undefined, continued: true });
      expect(canSendCalls).toBe(0);
      expect(forwarded).toBe(0);

      canSend = false;
      expect(
        yield* postSheet({ kind: "refreshConnectedTable", sheetId: "s1", callDigest: "abc" }),
      ).toEqual({ fulfilled: undefined, continued: true });
      expect(forwarded).toBe(0);

      canSend = true;
      viewerRole = "viewer";
      expect(
        yield* postSheet({ kind: "refreshConnectedTable", sheetId: "s1", callDigest: "abc" }),
      ).toEqual({ fulfilled: undefined, continued: true });
      expect(forwarded).toBe(0);

      viewerRole = "owner";
      expect(
        yield* postSheet({ kind: "refreshConnectedTable", sheetId: "s1", callDigest: "abc" }),
      ).toEqual({ fulfilled: 200, continued: false });
      expect(forwarded).toBe(1);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          NodeServices.layer,
          configLayer,
          layer.pipe(Layer.provide(configLayer), Layer.provide(httpLayer)),
        ),
      ),
    );
  },
);

it.live(
  "enforces real DOM visibility in Chromium and authorizes __bottegaSpaceAskAgent by frame and session",
  () => {
    const configLayer = ServerConfig.layerTest(process.cwd(), {
      prefix: "artifact-bridge-dom-",
    }).pipe(Layer.provide(NodeServices.layer));
    return Effect.scoped(
      Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const authorization = yield* FeedbackAuthorization;
        const artifact = "art_0123456789";
        const shell = new URL(`http://127.0.0.1:9180/a/${artifact}`);
        const editorOrigin = "http://127.0.0.1:9281";
        const editorMount = "/docs/0123456789abcdef0123456789abcdef/";
        const serversDir = path.join(config.baseDir, "open-artifact", "servers");
        yield* fs.makeDirectory(serversDir, { recursive: true });
        yield* fs.writeFileString(
          path.join(serversDir, "docs.json"),
          JSON.stringify({ url: editorOrigin }),
        );

        const askCalls: Array<{ artifactId: string; sessionId: string | null }> = [];
        authorization.setBridge({
          onAskAgent(input) {
            askCalls.push(input);
          },
          inspectSend: async () => ({ action: "forward" }),
        });

        let activeUrl = shell.href;
        let canSend = true;
        let activeSessionId: string | null = "session-alpha";
        let boundAsk: ((source: { frame: Frame }) => Promise<void>) | undefined;
        const mainFrame = {
          url: () => shell.href,
          parentFrame: () => null,
        } as unknown as Frame;
        const verifiedEditorFrame = {
          url: () => `${editorOrigin}${editorMount}`,
          parentFrame: () => mainFrame,
        } as unknown as Frame;
        const nestedUntrustedFrame = {
          url: () => "https://evil.example/frame",
          parentFrame: () => verifiedEditorFrame,
        } as unknown as Frame;
        const page = {
          url: () => activeUrl,
          mainFrame: () => mainFrame,
          addInitScript: async () => {},
          exposeBinding: async (
            name: string,
            handler: (source: { frame: Frame }) => Promise<void>,
          ) => {
            if (name === "__bottegaSpaceAskAgent") boundAsk = handler;
          },
          route: async () => {},
        } as unknown as Page;

        yield* Effect.promise(() =>
          authorization.guardStream(page, shell, () => canSend, {
            mode: "space",
            resolveSessionId: () => activeSessionId,
          }),
        );
        expect(boundAsk).toBeDefined();

        // Unauthorized controller (null session), navigated-away page, and nested untrusted frames are ignored.
        activeSessionId = null;
        yield* Effect.promise(() => boundAsk!({ frame: mainFrame }));
        expect(askCalls).toHaveLength(0);

        activeSessionId = "session-alpha";
        activeUrl = `${shell.origin}/a/art_9999999999`;
        yield* Effect.promise(() => boundAsk!({ frame: mainFrame }));
        expect(askCalls).toHaveLength(0);

        activeUrl = shell.href;
        yield* Effect.promise(() => boundAsk!({ frame: nestedUntrustedFrame }));
        expect(askCalls).toHaveLength(0);

        // Authorized main frame and verified direct child editor frame succeed with session scoping.
        yield* Effect.promise(() => boundAsk!({ frame: mainFrame }));
        yield* Effect.promise(() => boundAsk!({ frame: verifiedEditorFrame }));
        expect(askCalls).toEqual([
          { artifactId: artifact, sessionId: "session-alpha" },
          { artifactId: artifact, sessionId: "session-alpha" },
        ]);

        // Verify real DOM behavior in headless Chromium for both thread and space scripts.
        const browser = yield* Effect.acquireRelease(
          Effect.promise(() => chromium.launch()),
          (instance) => Effect.promise(() => instance.close()),
        );
        const fixtureHtml = `<!doctype html><html><body>
          <button id="toolbar-ask" data-bottega-ask-tool>Ask agent</button>
          <button id="doc-foot-ask" data-testid="doc-foot-ask">Ask Agent</button>
          <div id="inline-dock" data-testid="ask-dock"><input placeholder="Ask Agent to write" /></div>
        </body></html>`;

        const threadPage = yield* Effect.acquireRelease(
          Effect.promise(() => browser.newPage()),
          (p) => Effect.promise(() => p.close()),
        );
        yield* Effect.promise(async () => {
          await threadPage.setContent(fixtureHtml);
          await threadPage.addScriptTag({ content: artifactShellBridgeScript("thread") });
        });
        const readDisplayScript = `(() => ({
          toolbar: getComputedStyle(document.getElementById("toolbar-ask")).display,
          footAsk: getComputedStyle(document.getElementById("doc-foot-ask")).display,
          inlineDock: getComputedStyle(document.getElementById("inline-dock")).display,
        }))()`;
        const threadDisplay = yield* Effect.promise(
          () =>
            threadPage.evaluate(readDisplayScript) as Promise<{
              toolbar: string;
              footAsk: string;
              inlineDock: string;
            }>,
        );
        expect(threadDisplay).toEqual({
          toolbar: "none",
          footAsk: "none",
          inlineDock: "none",
        });

        const spacePage = yield* Effect.acquireRelease(
          Effect.promise(() => browser.newPage()),
          (p) => Effect.promise(() => p.close()),
        );
        let spaceClicks = 0;
        yield* Effect.promise(async () => {
          await spacePage.exposeBinding("__bottegaSpaceAskAgent", () => {
            spaceClicks += 1;
          });
          await spacePage.setContent(fixtureHtml);
          await spacePage.addScriptTag({ content: artifactShellBridgeScript("space") });
        });
        const spaceDisplay = yield* Effect.promise(
          () =>
            spacePage.evaluate(readDisplayScript) as Promise<{
              toolbar: string;
              footAsk: string;
              inlineDock: string;
            }>,
        );
        expect(spaceDisplay.inlineDock).toBe("none");
        expect(spaceDisplay.toolbar).not.toBe("none");
        expect(spaceDisplay.footAsk).not.toBe("none");
        yield* Effect.promise(() => spacePage.click("#toolbar-ask"));
        expect(spaceClicks).toBe(1);
      }),
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          NodeServices.layer,
          configLayer,
          layer.pipe(Layer.provide(configLayer), Layer.provide(FetchHttpClient.layer)),
        ),
      ),
    );
  },
);

it.live(
  "holds and replays an authorized saved-comment-by-ID POST with full headers and body",
  () => {
    const artifact = "art_0123456789";
    let forwardStatus = 500;
    const forwardedRequests: Array<{
      url: string;
      cookie: string | undefined;
      body: string;
    }> = [];
    const configLayer = ServerConfig.layerTest(process.cwd(), {
      prefix: "artifact-comment-replay-",
    }).pipe(Layer.provide(NodeServices.layer));
    const httpLayer = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.sync(() => {
          if (request.method === "GET" && request.url.endsWith("/_api/session")) {
            return HttpClientResponse.fromWeb(
              request,
              Response.json({
                artifact: { id: artifact, type: "docs" },
                viewer: { role: "owner" },
              }),
            );
          }
          expect(request.headers["x-bottega-artifact-feedback"]).toMatch(/^[a-f0-9]{64}$/);
          const bodyBytes =
            request.body._tag === "Uint8Array" ? request.body.body : new Uint8Array();
          forwardedRequests.push({
            url: request.url,
            cookie: request.headers.cookie,
            body: Buffer.from(bodyBytes).toString("utf8"),
          });
          return HttpClientResponse.fromWeb(
            request,
            Response.json({ ok: forwardStatus === 200 }, { status: forwardStatus }),
          );
        }),
      ),
    );
    return Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const authorization = yield* FeedbackAuthorization;
      const shell = new URL(`http://127.0.0.1:9180/a/${artifact}`);
      const mount = "/docs/0123456789abcdef0123456789abcdef/";
      const editorOrigin = "http://127.0.0.1:9282";
      const commentsSend = new URL(`${mount}_api/comments/send`, editorOrigin);
      const serversDir = path.join(config.baseDir, "open-artifact", "servers");
      yield* fs.makeDirectory(serversDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(serversDir, "docs.json"),
        JSON.stringify({ url: editorOrigin }),
      );

      let capturedPendingId: string | undefined;
      authorization.setBridge({
        onAskAgent() {},
        inspectSend: async ({ holdPendingRequest }) => {
          capturedPendingId = holdPendingRequest();
          return {
            action: "block",
            status: 409,
            body: { code: "needs_chat_resolution" },
          };
        },
      });

      const mainFrame = {
        childFrames: () => [editorFrame],
      };
      const editorFrame = {
        url: () => `${editorOrigin}${mount}`,
        parentFrame: () => mainFrame,
      };
      let intercept: ((route: Route) => Promise<void>) | undefined;
      const page = {
        url: () => shell.href,
        mainFrame: () => mainFrame,
        async route(_matches: (url: URL) => boolean, handle: (route: Route) => Promise<void>) {
          intercept = handle;
        },
      } as unknown as Page;

      yield* Effect.promise(() =>
        authorization.guardStream(page, shell, () => true, {
          mode: "space",
          resolveSessionId: () => "session-owner",
        }),
      );

      const savedCommentsPayload = {
        threadIds: ["comment_thread_1", "comment_thread_2"],
        selection: { blockId: "para-7", from: 4, to: 18 },
      };
      let blockedStatus: number | undefined;
      yield* Effect.promise(() =>
        intercept!({
          request: () => ({
            method: () => "POST",
            url: () => commentsSend.href,
            frame: () => editorFrame,
            postDataJSON: () => savedCommentsPayload,
            postDataBuffer: () => Buffer.from(JSON.stringify(savedCommentsPayload)),
            allHeaders: async () => ({
              "content-type": "application/json",
              cookie: "oa_session=abc123",
            }),
          }),
          async fulfill(response: { status: number }) {
            blockedStatus = response.status;
          },
          async continue() {},
        } as unknown as Route),
      );

      expect(blockedStatus).toBe(409);
      expect(capturedPendingId).toBeDefined();
      expect(forwardedRequests).toHaveLength(0);

      // Wrong session or wrong artifact cannot replay or consume the held request.
      expect(
        yield* authorization.replayPendingRequest({
          pendingRequestId: capturedPendingId!,
          artifactId: artifact,
          sessionId: "session-other",
        }),
      ).toBe(false);
      expect(
        yield* authorization.replayPendingRequest({
          pendingRequestId: capturedPendingId!,
          artifactId: "art_9999999999",
          sessionId: "session-owner",
        }),
      ).toBe(false);
      expect(forwardedRequests).toHaveLength(0);

      // A failed forward keeps the held request available for retry instead of dropping it.
      expect(
        yield* authorization.replayPendingRequest({
          pendingRequestId: capturedPendingId!,
          artifactId: artifact,
          sessionId: "session-owner",
        }),
      ).toBe(false);
      expect(forwardedRequests).toHaveLength(1);

      // Matching session and artifact replays the exact original POST body and headers once on 2xx.
      forwardStatus = 200;
      expect(
        yield* authorization.replayPendingRequest({
          pendingRequestId: capturedPendingId!,
          artifactId: artifact,
          sessionId: "session-owner",
        }),
      ).toBe(true);
      expect(forwardedRequests[1]).toEqual({
        url: commentsSend.href,
        cookie: "oa_session=abc123",
        body: JSON.stringify(savedCommentsPayload),
      });

      // One-shot: a second replay is ignored.
      expect(
        yield* authorization.replayPendingRequest({
          pendingRequestId: capturedPendingId!,
          artifactId: artifact,
          sessionId: "session-owner",
        }),
      ).toBe(false);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          NodeServices.layer,
          configLayer,
          layer.pipe(Layer.provide(configLayer), Layer.provide(httpLayer)),
        ),
      ),
    );
  },
);

/**
 * [INPUT]: An isolated feedback listener and intercepted artifact feedback requests.
 * [OUTPUT]: Checks that forwarding requires the current preview and artifact, and that the daemon key alone cannot authorize it.
 * [POS]: Tests of the Open Artifact feedback authorization service.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeNet from "node:net";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  type SpaceArtifactToolbarAction,
  type SpaceArtifactToolbarConfig,
} from "@t3tools/contracts/bottega";
import { buildSpaceArtifactToolbarUpdateScript } from "@t3tools/shared/bottega/spaceArtifactToolbarScript";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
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
        const toolbarActionCalls: Array<{
          artifactId: string;
          tabId?: string | undefined;
          action: SpaceArtifactToolbarAction;
          sessionId: string | null;
        }> = [];
        authorization.setBridge({
          onAskAgent(input) {
            askCalls.push(input);
          },
          onToolbarAction(input) {
            toolbarActionCalls.push(input);
          },
          inspectSend: async () => ({ action: "forward" }),
        });

        let activeUrl = shell.href;
        const canSend = true;
        let activeSessionId: string | null = "session-alpha";
        let navSessionId: string | null = "session-alpha";
        let boundAsk: ((source: { frame: Frame }) => Promise<void>) | undefined;
        let boundToolbarAction:
          | ((source: { frame: Frame }, rawAction: unknown) => Promise<void>)
          | undefined;
        const pageCloseListeners: Array<() => void> = [];
        const initScripts: string[] = [];
        const evaluatedScripts: string[] = [];
        let failEvaluate = false;
        const mainFrame = {
          url: () => shell.href,
          parentFrame: () => null,
          evaluate: async (script: string) => {
            evaluatedScripts.push(script);
            if (failEvaluate) throw new Error("evaluation failed");
            return true;
          },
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
          addInitScript: async (script: string) => {
            initScripts.push(script);
          },
          once: (event: string, listener: () => void) => {
            if (event === "close") pageCloseListeners.push(listener);
          },
          exposeBinding: async (
            name: string,
            handler: (source: { frame: Frame }, arg?: unknown) => Promise<void>,
          ) => {
            if (name === "__bottegaSpaceAskAgent") boundAsk = handler;
            if (name === "__bottegaSpaceToolbarAction") boundToolbarAction = handler;
          },
          route: async () => {},
        } as unknown as Page;

        const spaceToolbarFixture: SpaceArtifactToolbarConfig = {
          showBack: true,
          showMore: true,
          pinned: false,
          insetLeft: 0,
          insetRight: 0,
          toolbarHeight: 42,
          labels: {
            back: "Space",
            backAriaLabel: "Back to Space",
            more: "More options for Demo Deck",
            addToSidebar: "Add to sidebar",
            removeFromSidebar: "Remove from sidebar",
            moveToFolder: "Move to folder…",
            rename: "Rename",
            delete: "Delete",
          },
        };
        const artifactIdTyped =
          artifact as typeof import("@t3tools/contracts/bottega").OpenArtifactId.Type;
        authorization.registerSpaceToolbar({
          artifactId: artifactIdTyped,
          tabId: "tab-space-1",
          spaceToolbar: spaceToolbarFixture,
        });
        authorization.registerSpaceToolbar({
          artifactId: artifactIdTyped,
          tabId: "tab-space-2",
          spaceToolbar: { ...spaceToolbarFixture, showBack: false },
        });

        yield* Effect.promise(() =>
          authorization.guardStream(page, shell, () => canSend, {
            mode: "space",
            tabId: "tab-space-1",
            resolveSessionId: () => activeSessionId,
            resolveNavigationSessionId: () => navSessionId,
          }),
        );
        expect(boundAsk).toBeDefined();
        expect(boundToolbarAction).toBeDefined();
        // Already-loaded Shell page gets immediate idempotent initialization on attach (F12).
        expect(evaluatedScripts.length).toBeGreaterThanOrEqual(1);
        expect(evaluatedScripts[0]).toContain('"showBack":true');
        // Tab-scoped registration keeps concurrent tabs isolated and survives page close/crash reopen until clearSpaceToolbar.
        expect(initScripts[0]).toContain('"showBack":true');
        for (const listener of pageCloseListeners.splice(0)) listener();
        yield* Effect.promise(() =>
          authorization.guardStream(page, shell, () => canSend, {
            mode: "space",
            tabId: "tab-space-1",
            resolveSessionId: () => activeSessionId,
            resolveNavigationSessionId: () => navSessionId,
          }),
        );
        expect(initScripts[1]).toContain('"showBack":true');

        // Injection failures propagate from setSpaceToolbar so the client can restore its fallback header (F5).
        failEvaluate = true;
        const failedSync = yield* authorization
          .setSpaceToolbar({
            artifactId: artifactIdTyped,
            tabId: "tab-space-1",
            spaceToolbar: spaceToolbarFixture,
          })
          .pipe(Effect.flip);
        expect(failedSync.code).toBe("unavailable");
        failEvaluate = false;

        // Unauthorized controller (null session), navigated-away page, and nested untrusted frames are ignored.
        activeSessionId = null;
        navSessionId = null;
        yield* Effect.promise(() => boundAsk!({ frame: mainFrame }));
        yield* Effect.promise(() => boundToolbarAction!({ frame: mainFrame }, "space_back"));
        expect(askCalls).toHaveLength(0);
        expect(toolbarActionCalls).toHaveLength(0);

        // Read-only preview viewer (preview operate without orchestration operate) can navigate Back but cannot run mutations.
        navSessionId = "session-readonly";
        yield* Effect.promise(() => boundToolbarAction!({ frame: mainFrame }, "space_back"));
        yield* Effect.promise(() => boundToolbarAction!({ frame: mainFrame }, "space_delete"));
        expect(toolbarActionCalls).toEqual([
          {
            artifactId: artifact,
            tabId: "tab-space-1",
            action: "space_back",
            sessionId: "session-readonly",
          },
        ]);
        toolbarActionCalls.length = 0;

        activeSessionId = "session-alpha";
        navSessionId = "session-alpha";
        activeUrl = `${shell.origin}/a/art_9999999999`;
        yield* Effect.promise(() => boundAsk!({ frame: mainFrame }));
        yield* Effect.promise(() => boundToolbarAction!({ frame: mainFrame }, "space_back"));
        expect(askCalls).toHaveLength(0);
        expect(toolbarActionCalls).toHaveLength(0);

        activeUrl = shell.href;
        yield* Effect.promise(() => boundAsk!({ frame: nestedUntrustedFrame }));
        yield* Effect.promise(() =>
          boundToolbarAction!({ frame: verifiedEditorFrame }, "space_back"),
        );
        yield* Effect.promise(() => boundToolbarAction!({ frame: mainFrame }, "invalid_action"));
        expect(askCalls).toHaveLength(0);
        expect(toolbarActionCalls).toHaveLength(0);

        // Authorized main frame and verified direct child editor frame succeed with session & tab scoping.
        yield* Effect.promise(() => boundAsk!({ frame: mainFrame }));
        yield* Effect.promise(() => boundAsk!({ frame: verifiedEditorFrame }));
        yield* Effect.promise(() => boundToolbarAction!({ frame: mainFrame }, "space_back"));
        yield* Effect.promise(() => boundToolbarAction!({ frame: mainFrame }, "space_toggle_pin"));
        expect(askCalls).toEqual([
          { artifactId: artifact, sessionId: "session-alpha" },
          { artifactId: artifact, sessionId: "session-alpha" },
        ]);
        expect(toolbarActionCalls).toEqual([
          {
            artifactId: artifact,
            tabId: "tab-space-1",
            action: "space_back",
            sessionId: "session-alpha",
          },
          {
            artifactId: artifact,
            tabId: "tab-space-1",
            action: "space_toggle_pin",
            sessionId: "session-alpha",
          },
        ]);
        authorization.clearSpaceToolbar({ artifactId: artifactIdTyped, tabId: "tab-space-1" });
        authorization.clearSpaceToolbar({ artifactId: artifactIdTyped, tabId: "tab-space-2" });
        // Late updates for cleared/unregistered tabs fail instead of recreating leaked entries (F3).
        const staleSync = yield* authorization
          .setSpaceToolbar({
            artifactId: artifactIdTyped,
            tabId: "tab-space-1",
            spaceToolbar: spaceToolbarFixture,
          })
          .pipe(Effect.flip);
        expect(staleSync.code).toBe("not_found");

        // Verify real DOM behavior in headless Chromium for both thread and space scripts.
        const browser = yield* Effect.acquireRelease(
          Effect.promise(() => chromium.launch()),
          (instance) => Effect.promise(() => instance.close()),
        );
        const fixtureHtml = `<!doctype html><html><body>
          <header data-bottega-toolbar="" class="flex h-12 items-center gap-2">
            <div class="left"><button data-bottega-artifact-title="">Demo Deck</button></div>
            <div class="right"><button id="history-btn">History</button><button id="comments-btn">Comments</button></div>
          </header>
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
          await threadPage.addScriptTag({
            content: artifactShellBridgeScript("thread", spaceToolbarFixture),
          });
        });
        const readDisplayScript = `(() => ({
          toolbar: getComputedStyle(document.getElementById("toolbar-ask")).display,
          footAsk: getComputedStyle(document.getElementById("doc-foot-ask")).display,
          inlineDock: getComputedStyle(document.getElementById("inline-dock")).display,
          hasSpaceBack: document.querySelector("[data-bottega-space-back]") !== null,
          hasSpaceMore: document.querySelector("[data-bottega-space-more]") !== null,
        }))()`;
        const threadDisplay = yield* Effect.promise(
          () =>
            threadPage.evaluate(readDisplayScript) as Promise<{
              toolbar: string;
              footAsk: string;
              inlineDock: string;
              hasSpaceBack: boolean;
              hasSpaceMore: boolean;
            }>,
        );
        expect(threadDisplay).toEqual({
          toolbar: "none",
          footAsk: "none",
          inlineDock: "none",
          hasSpaceBack: false,
          hasSpaceMore: false,
        });
        // Thread-mode toolbar sync applies Multi-column card insets/height while never creating Space Back/More controls.
        const threadHeaderMetrics = yield* Effect.promise(
          () =>
            threadPage.evaluate(`(() => {
              const h = document.querySelector("header[data-bottega-toolbar]");
              return {
                activeAttr: h.getAttribute("data-bottega-space-toolbar"),
                insetLeft: h.style.getPropertyValue("--bottega-space-inset-left"),
                insetRight: h.style.getPropertyValue("--bottega-space-inset-right"),
                height: h.style.getPropertyValue("--bottega-space-toolbar-height"),
              };
            })()`) as Promise<{
              activeAttr: string | null;
              insetLeft: string;
              insetRight: string;
              height: string;
            }>,
        );
        expect(threadHeaderMetrics).toEqual({
          activeAttr: "active",
          insetLeft: "0px",
          insetRight: "0px",
          height: "42px",
        });
        yield* Effect.promise(() =>
          threadPage.evaluate(
            buildSpaceArtifactToolbarUpdateScript({
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 30,
              insetRight: 60,
              toolbarHeight: 40,
            }),
          ),
        );
        const threadUpdatedMetrics = yield* Effect.promise(
          () =>
            threadPage.evaluate(`(() => {
              const h = document.querySelector("header[data-bottega-toolbar]");
              return {
                insetLeft: h.style.getPropertyValue("--bottega-space-inset-left"),
                insetRight: h.style.getPropertyValue("--bottega-space-inset-right"),
                height: h.style.getPropertyValue("--bottega-space-toolbar-height"),
                hasSpaceBack: document.querySelector("[data-bottega-space-back]") !== null,
                hasSpaceMore: document.querySelector("[data-bottega-space-more]") !== null,
              };
            })()`) as Promise<{
              insetLeft: string;
              insetRight: string;
              height: string;
              hasSpaceBack: boolean;
              hasSpaceMore: boolean;
            }>,
        );
        expect(threadUpdatedMetrics).toEqual({
          insetLeft: "30px",
          insetRight: "60px",
          height: "40px",
          hasSpaceBack: false,
          hasSpaceMore: false,
        });

        // Verify live thread-mode ownership, control-generation validation, and real Chromium DOM updates
        // (including clearing insets on release/handoff and rejecting stale/uncontrolled updates).
        const readThreadToolbarDom = () =>
          threadPage.evaluate(`(() => {
            const h = document.querySelector("header[data-bottega-toolbar]");
            return {
              active: h?.getAttribute("data-bottega-space-toolbar") ?? null,
              insetLeft: h?.style.getPropertyValue("--bottega-space-inset-left") ?? "",
              insetRight: h?.style.getPropertyValue("--bottega-space-inset-right") ?? "",
              height: h?.style.getPropertyValue("--bottega-space-toolbar-height") ?? "",
              hasSpaceBack: document.querySelector("[data-bottega-space-back]") !== null,
              hasSpaceMore: document.querySelector("[data-bottega-space-more]") !== null,
            };
          })()`) as Promise<{
            active: string | null;
            insetLeft: string;
            insetRight: string;
            height: string;
            hasSpaceBack: boolean;
            hasSpaceMore: boolean;
          }>;
        let threadControllerSession: string | null = "session-a";
        let threadControlGen = 1;
        yield* Effect.promise(async () => {
          await threadPage.route(shell.href, (route) =>
            route.fulfill({ contentType: "text/html", body: fixtureHtml }),
          );
          await threadPage.goto(shell.href);
        });
        authorization.registerThreadToolbar({ url: shell.href, tabId: "tab-thread-1" });
        yield* Effect.promise(() =>
          authorization.guardStream(threadPage, shell, () => true, {
            mode: "thread",
            tabId: "tab-thread-1",
            resolveNavigationSessionId: () => threadControllerSession,
            resolveControlGeneration: () => threadControlGen,
          }),
        );
        yield* authorization.setSpaceToolbar({
          artifactId: artifactIdTyped,
          tabId: "tab-thread-1",
          callerSessionId: "session-a",
          controlGeneration: 1,
          spaceToolbar: {
            ...spaceToolbarFixture,
            showBack: true,
            showMore: true,
            insetLeft: 30,
            insetRight: 60,
            toolbarHeight: 40,
            labels: {
              ...spaceToolbarFixture.labels,
              closeCard: "Close preview",
            },
          },
        });
        expect(yield* Effect.promise(readThreadToolbarDom)).toEqual({
          active: "active",
          insetLeft: "30px",
          insetRight: "60px",
          height: "40px",
          hasSpaceBack: false,
          hasSpaceMore: false,
        });
        const threadModeAttr = yield* Effect.promise(() =>
          threadPage.evaluate(
            'document.querySelector("header[data-bottega-toolbar]")?.getAttribute("data-bottega-toolbar-mode") ?? null',
          ),
        );
        expect(threadModeAttr).toBe("thread");

        // Owning session receives card_close with its tabId and sessionId.
        const actionsBeforeCardClose = toolbarActionCalls.length;
        yield* Effect.promise(() =>
          threadPage.evaluate('window.__bottegaSpaceToolbarAction?.("card_close")'),
        );
        expect(toolbarActionCalls.slice(actionsBeforeCardClose)).toEqual([
          {
            artifactId: artifact,
            tabId: "tab-thread-1",
            action: "card_close",
            sessionId: "session-a",
          },
        ]);

        // A non-controlling session cannot overwrite or clear the controlling session's thread toolbar.
        const foreignSet = yield* authorization
          .setSpaceToolbar({
            artifactId: artifactIdTyped,
            tabId: "tab-thread-1",
            callerSessionId: "session-b",
            controlGeneration: 1,
            spaceToolbar: {
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 12,
              insetRight: 20,
              toolbarHeight: 40,
            },
          })
          .pipe(Effect.flip);
        expect(foreignSet.code).toBe("invalid_request");
        yield* authorization.setSpaceToolbar({
          artifactId: artifactIdTyped,
          tabId: "tab-thread-1",
          callerSessionId: "session-b",
          controlGeneration: 1,
          spaceToolbar: null,
        });
        expect((yield* Effect.promise(readThreadToolbarDom)).insetRight).toBe("60px");

        // Releasing control clears insets in the live DOM and rejects delayed requests while uncontrolled.
        threadControllerSession = null;
        threadControlGen = 2;
        authorization.syncThreadToolbarController({
          tabId: "tab-thread-1",
          controllerSessionId: null,
          controllerViewerId: null,
          controlGeneration: 2,
        });
        yield* Effect.promise(() =>
          threadPage.waitForFunction(
            'document.querySelector("header[data-bottega-toolbar]")?.getAttribute("data-bottega-space-toolbar") === null',
          ),
        );
        expect(yield* Effect.promise(readThreadToolbarDom)).toEqual({
          active: null,
          insetLeft: "",
          insetRight: "",
          height: "",
          hasSpaceBack: false,
          hasSpaceMore: false,
        });
        const actionsAfterRelease = toolbarActionCalls.length;
        yield* Effect.promise(() =>
          threadPage.evaluate('window.__bottegaSpaceToolbarAction?.("card_close")'),
        );
        expect(toolbarActionCalls.length).toBe(actionsAfterRelease);
        const delayedAfterRelease = yield* authorization
          .setSpaceToolbar({
            artifactId: artifactIdTyped,
            tabId: "tab-thread-1",
            callerSessionId: "session-a",
            controlGeneration: 1,
            spaceToolbar: {
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 30,
              insetRight: 60,
              toolbarHeight: 40,
            },
          })
          .pipe(Effect.flip);
        expect(delayedAfterRelease.code).toBe("invalid_request");

        // A new controller sharing the same session cookie advances controlGeneration; stale generation updates/clears are rejected.
        threadControllerSession = "session-a";
        threadControlGen = 3;
        authorization.syncThreadToolbarController({
          tabId: "tab-thread-1",
          controllerSessionId: "session-a",
          controllerViewerId: "viewer-2",
          controlGeneration: 3,
        });
        yield* authorization.setSpaceToolbar({
          artifactId: artifactIdTyped,
          tabId: "tab-thread-1",
          callerSessionId: "session-a",
          controlGeneration: 3,
          spaceToolbar: {
            ...spaceToolbarFixture,
            showBack: true,
            showMore: true,
            insetLeft: 24,
            insetRight: 36,
            toolbarHeight: 44,
          },
        });
        expect(yield* Effect.promise(readThreadToolbarDom)).toEqual({
          active: "active",
          insetLeft: "24px",
          insetRight: "36px",
          height: "44px",
          hasSpaceBack: false,
          hasSpaceMore: false,
        });
        const staleSameSession = yield* authorization
          .setSpaceToolbar({
            artifactId: artifactIdTyped,
            tabId: "tab-thread-1",
            callerSessionId: "session-a",
            controlGeneration: 1,
            spaceToolbar: {
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 10,
              insetRight: 10,
              toolbarHeight: 40,
            },
          })
          .pipe(Effect.flip);
        expect(staleSameSession.code).toBe("invalid_request");
        yield* authorization.setSpaceToolbar({
          artifactId: artifactIdTyped,
          tabId: "tab-thread-1",
          callerSessionId: "session-a",
          controlGeneration: 1,
          spaceToolbar: null,
        });
        expect((yield* Effect.promise(readThreadToolbarDom)).insetRight).toBe("36px");

        // Closing the thread page removes its registered toolbar entry cleanly.
        yield* Effect.promise(() => threadPage.close());
        const afterThreadClose = yield* authorization
          .setSpaceToolbar({
            artifactId: artifactIdTyped,
            tabId: "tab-thread-1",
            spaceToolbar: null,
          })
          .pipe(Effect.flip);
        expect(afterThreadClose.code).toBe("not_found");

        const spacePage = yield* Effect.acquireRelease(
          Effect.promise(() => browser.newPage()),
          (p) => Effect.promise(() => p.close()),
        );
        let spaceClicks = 0;
        let spaceToolbarReadyCalls = 0;
        let spaceToolbarErrorCalls = 0;
        const readyDeferred = Promise.withResolvers<void>();
        const errorDeferred = Promise.withResolvers<void>();
        const spaceToolbarActions: string[] = [];
        const prebootFixtureHtml = fixtureHtml.replace(
          "<body>",
          '<body><div id="oa-preboot" style="height:48px"><div id="oa-preboot-error" hidden>Failed</div></div>',
        );
        yield* Effect.promise(async () => {
          await spacePage.exposeBinding("__bottegaSpaceAskAgent", () => {
            spaceClicks += 1;
          });
          await spacePage.exposeBinding(
            "__bottegaSpaceToolbarAction",
            (_source, action: string) => {
              spaceToolbarActions.push(action);
            },
          );
          await spacePage.exposeBinding("__bottegaSpaceToolbarReady", () => {
            spaceToolbarReadyCalls += 1;
            readyDeferred.resolve();
          });
          await spacePage.exposeBinding("__bottegaSpaceToolbarError", () => {
            spaceToolbarErrorCalls += 1;
            errorDeferred.resolve();
          });

          // An unconfigured header or arbitrary #root content without an active merged toolbar must never emit ready.
          await spacePage.setContent(
            `<!doctype html><html><body><div id="root"><div>Booting…</div></div></body></html>`,
          );
          await spacePage.evaluate(`(() => {
            const queue = [];
            window.__flushTestRaf = () => {
              let count = 0;
              while (queue.length > 0 && count < 16) {
                const cb = queue.shift();
                count += 1;
                cb(0);
              }
              return count;
            };
            window.requestAnimationFrame = (cb) => {
              queue.push(cb);
              return queue.length;
            };
          })()`);
          await spacePage.addScriptTag({
            content: artifactShellBridgeScript("space", null),
          });
          await spacePage.evaluate(
            `document.body.insertAdjacentHTML("afterbegin", '<header data-bottega-toolbar=""></header>')`,
          );
          const unconfiguredRafCount = (await spacePage.evaluate(
            `window.__flushTestRaf()`,
          )) as number;
          expect(unconfiguredRafCount).toBe(0);
          expect(spaceToolbarReadyCalls).toBe(0);
          expect(spaceToolbarErrorCalls).toBe(0);

          // Start a fresh window before testing the preboot -> error -> ready lifecycle.
          await spacePage.goto("about:blank");

          // Preboot shell blocks ready even after flushing any queued animation frames; explicit preboot error reports separately.
          await spacePage.setContent(prebootFixtureHtml);
          await spacePage.evaluate(`(() => {
            const origRaf = window.requestAnimationFrame.bind(window);
            const queue = [];
            window.__restoreTestRaf = () => {
              window.requestAnimationFrame = origRaf;
            };
            window.__flushTestRaf = () => {
              let count = 0;
              while (queue.length > 0 && count < 16) {
                const cb = queue.shift();
                count += 1;
                cb(0);
              }
              return count;
            };
            window.requestAnimationFrame = (cb) => {
              queue.push(cb);
              return queue.length;
            };
          })()`);
          await spacePage.addScriptTag({
            content: artifactShellBridgeScript("space", spaceToolbarFixture),
          });
          const prebootRafCount = (await spacePage.evaluate(`window.__flushTestRaf()`)) as number;
          expect(prebootRafCount).toBe(0);
          expect(spaceToolbarReadyCalls).toBe(0);
          await spacePage.evaluate(`window.__restoreTestRaf()`);
          await spacePage.evaluate(`document.getElementById("oa-preboot-error").hidden = false`);
          await errorDeferred.promise;
          expect(spaceToolbarErrorCalls).toBe(1);
          expect(spaceToolbarReadyCalls).toBe(0);

          // Once #oa-preboot is removed and the merged toolbar is active, __bottegaSpaceToolbarReady resolves deterministically.
          await spacePage.evaluate(`document.getElementById("oa-preboot")?.remove()`);
          await readyDeferred.promise;
        });
        expect(spaceToolbarReadyCalls).toBe(1);
        const spaceDisplay = yield* Effect.promise(
          () =>
            spacePage.evaluate(readDisplayScript) as Promise<{
              toolbar: string;
              footAsk: string;
              inlineDock: string;
              hasSpaceBack: boolean;
              hasSpaceMore: boolean;
            }>,
        );
        expect(spaceDisplay.inlineDock).toBe("none");
        expect(spaceDisplay.toolbar).not.toBe("none");
        expect(spaceDisplay.footAsk).not.toBe("none");
        expect(spaceDisplay.hasSpaceBack).toBe(true);
        expect(spaceDisplay.hasSpaceMore).toBe(true);

        // Verify exact DOM placement: Back precedes left title group, More sits immediately before right buttons.
        const order = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `Array.from(document.querySelector("header[data-bottega-toolbar]").children).map((el) =>
                el.hasAttribute("data-bottega-space-back-wrap")
                  ? "back"
                  : el.hasAttribute("data-bottega-space-more-wrap")
                    ? "more"
                    : el.className,
              )`,
            ) as Promise<ReadonlyArray<string>>,
        );
        expect(order).toEqual(["back", "left", "more", "right"]);

        // Clicking Back and More menu items emits the expected toolbar actions and reflects live pinned updates.
        yield* Effect.promise(async () => {
          await spacePage.click("#toolbar-ask");
          await spacePage.click("[data-bottega-space-back]");
          await spacePage.click("[data-bottega-space-more]");
          await spacePage.click('[data-bottega-space-more-item="space_toggle_pin"]');
          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript({ ...spaceToolbarFixture, pinned: true }),
          );
          await spacePage.click("[data-bottega-space-more]");
        });
        const pinLabelAfterUpdate = yield* Effect.promise(() =>
          spacePage.textContent('[data-bottega-space-more-item="space_toggle_pin"]'),
        );
        expect(pinLabelAfterUpdate).toBe("Remove from sidebar");
        yield* Effect.promise(async () => {
          await spacePage.click('[data-bottega-space-more-item="space_move_to_folder"]');
          await spacePage.click("[data-bottega-space-more]");
          await spacePage.click('[data-bottega-space-more-item="space_rename"]');
          await spacePage.click("[data-bottega-space-more]");
          await spacePage.click('[data-bottega-space-more-item="space_delete"]');
        });
        expect(spaceClicks).toBe(1);
        expect(spaceToolbarActions).toEqual([
          "space_back",
          "space_toggle_pin",
          "space_move_to_folder",
          "space_rename",
          "space_delete",
        ]);

        // Keyboard navigation: Enter/ArrowDown focuses the first menu item, Escape restores focus to More, and Tab closes on focus departure.
        yield* Effect.promise(async () => {
          await spacePage.focus("[data-bottega-space-more]");
          await spacePage.keyboard.press("Enter");
        });
        const kbStateAfterOpen = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `({
                activeItem: document.activeElement?.getAttribute("data-bottega-space-more-item") ?? null,
                menuHidden: document.querySelector("[data-bottega-space-more-menu]").hidden,
              })`,
            ) as Promise<{ activeItem: string | null; menuHidden: boolean }>,
        );
        expect(kbStateAfterOpen).toEqual({ activeItem: "space_toggle_pin", menuHidden: false });

        yield* Effect.promise(async () => {
          await spacePage.keyboard.press("ArrowDown");
        });
        const secondFocused = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `document.activeElement?.getAttribute("data-bottega-space-more-item") ?? null`,
            ) as Promise<string | null>,
        );
        expect(secondFocused).toBe("space_move_to_folder");

        yield* Effect.promise(async () => {
          await spacePage.keyboard.press("Escape");
        });
        const kbStateAfterEsc = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `({
                onMore: document.activeElement?.hasAttribute("data-bottega-space-more") ?? false,
                menuHidden: document.querySelector("[data-bottega-space-more-menu]").hidden,
              })`,
            ) as Promise<{ onMore: boolean; menuHidden: boolean }>,
        );
        expect(kbStateAfterEsc).toEqual({ onMore: true, menuHidden: true });

        yield* Effect.promise(async () => {
          await spacePage.keyboard.press("ArrowDown");
          await spacePage.focus("#history-btn");
        });
        const menuHiddenAfterFocusMove = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `document.querySelector("[data-bottega-space-more-menu]").hidden`,
            ) as Promise<boolean>,
        );
        expect(menuHiddenAfterFocusMove).toBe(true);

        // A desktop-owned sync cannot overwrite or hijack a server-owned Space toolbar controller.
        let desktopHijackCalls = 0;
        yield* Effect.promise(async () => {
          await spacePage.exposeBinding("__testDesktopHijack", () => {
            desktopHijackCalls += 1;
          });
          await spacePage.evaluate(`(() => {
            const ctrl = globalThis[Symbol.for("__bottegaSpaceToolbar")];
            ctrl.sync(null, () => globalThis.__testDesktopHijack(), "desktop");
          })()`);
          await spacePage.click("[data-bottega-space-back]");
        });
        expect(desktopHijackCalls).toBe(0);
        expect(spaceToolbarActions.at(-1)).toBe("space_back");

        // Read-only pinned view (both Back and More hidden) still preserves toolbar layout insets & height (F13).
        yield* Effect.promise(() =>
          spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript({
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 44,
              insetRight: 12,
              toolbarHeight: 42,
            }),
          ),
        );
        const readOnlyPinnedState = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `(() => {
                const h = document.querySelector("header[data-bottega-toolbar]");
                return {
                  activeAttr: h.getAttribute("data-bottega-space-toolbar"),
                  insetLeft: h.style.getPropertyValue("--bottega-space-inset-left"),
                  insetRight: h.style.getPropertyValue("--bottega-space-inset-right"),
                  height: h.style.getPropertyValue("--bottega-space-toolbar-height"),
                  backHidden: document.querySelector("[data-bottega-space-back-wrap]").hidden,
                  moreHidden: document.querySelector("[data-bottega-space-more-wrap]").hidden,
                };
              })()`,
            ) as Promise<{
              activeAttr: string | null;
              insetLeft: string;
              insetRight: string;
              height: string;
              backHidden: boolean;
              moreHidden: boolean;
            }>,
        );
        expect(readOnlyPinnedState).toEqual({
          activeAttr: "active",
          insetLeft: "44px",
          insetRight: "12px",
          height: "42px",
          backHidden: true,
          moreHidden: true,
        });

        // Registering a Desktop drag-region listener on a server-owned toolbar measures the blank middle gap
        // between left controls and right controls without disturbing server ownership, clears on narrow layouts
        // and toolbar removal, and keeps all interactive controls outside the draggable span.
        const dragRegions: Array<{ leftRatio: number; widthRatio: number } | null> = [];
        yield* Effect.promise(async () => {
          await spacePage.exposeBinding(
            "__testDragRegion",
            (_source, region: { leftRatio: number; widthRatio: number } | null) => {
              dragRegions.push(region);
            },
          );
          await spacePage.evaluate(buildSpaceArtifactToolbarUpdateScript(spaceToolbarFixture));
          await spacePage.evaluate(`(() => {
            const h = document.querySelector("header[data-bottega-toolbar]");
            h.style.display = "flex";
            h.style.alignItems = "center";
            h.style.gap = "8px";
            h.style.width = "1000px";
            h.style.boxSizing = "border-box";
            const left = h.querySelector(".left");
            left.style.flex = "1";
            left.style.minWidth = "0";
            const right = h.querySelector(".right");
            right.style.display = "inline-flex";
            right.style.flexShrink = "0";
            right.style.gap = "4px";
            const ctrl = globalThis[Symbol.for("__bottegaSpaceToolbar")];
            ctrl.setDragRegionListener((region) => globalThis.__testDragRegion(region));
          })()`);
          await spacePage.waitForTimeout(40);
        });
        const toolbarBounds = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `(() => {
                const h = document.querySelector("header[data-bottega-toolbar]").getBoundingClientRect();
                const title = document.querySelector("[data-bottega-artifact-title]").getBoundingClientRect();
                const more = document.querySelector("[data-bottega-space-more]").getBoundingClientRect();
                return {
                  headerLeft: h.left,
                  headerWidth: h.width,
                  titleRight: title.right,
                  moreLeft: more.left,
                };
              })()`,
            ) as Promise<{
              headerLeft: number;
              headerWidth: number;
              titleRight: number;
              moreLeft: number;
            }>,
        );
        const wideDragRegion = dragRegions.at(-1);
        expect(wideDragRegion).not.toBeNull();
        expect(wideDragRegion).toBeDefined();
        const dragStartPx =
          toolbarBounds.headerLeft + wideDragRegion!.leftRatio * toolbarBounds.headerWidth;
        const dragEndPx = dragStartPx + wideDragRegion!.widthRatio * toolbarBounds.headerWidth;
        expect(dragStartPx).toBeGreaterThanOrEqual(toolbarBounds.titleRight + 4);
        expect(dragEndPx).toBeLessThanOrEqual(toolbarBounds.moreLeft - 4);
        expect(dragEndPx - dragStartPx).toBeGreaterThan(400);

        // Server ownership remains intact: clicking Back still routes to server __bottegaSpaceToolbarAction.
        const beforeBackCount = spaceToolbarActions.length;
        yield* Effect.promise(() => spacePage.click("[data-bottega-space-back]"));
        expect(spaceToolbarActions.length).toBe(beforeBackCount + 1);
        expect(spaceToolbarActions.at(-1)).toBe("space_back");

        // Shrinking the header until no 24px gap remains emits null so no button is ever overlapped.
        yield* Effect.promise(async () => {
          await spacePage.evaluate(`(() => {
            const h = document.querySelector("header[data-bottega-toolbar]");
            h.style.width = "260px";
          })()`);
          await spacePage.waitForTimeout(40);
        });
        expect(dragRegions.at(-1)).toBeNull();

        // Restoring width restores the drag region, then clearing the toolbar from the server owner emits null.
        yield* Effect.promise(async () => {
          await spacePage.evaluate(`(() => {
            const h = document.querySelector("header[data-bottega-toolbar]");
            h.style.width = "1000px";
          })()`);
          await spacePage.waitForTimeout(40);
        });
        expect(dragRegions.at(-1)).not.toBeNull();

        // Thread merged-header adaptive stages: full (440px with padded insets), mid (320px with
        // CSS-hidden controls excluded and keyboard menu navigation), and narrow (240px hiding both).
        yield* Effect.promise(async () => {
          await spacePage.evaluate(`(() => {
            const h = document.querySelector("header[data-bottega-toolbar]");
            const right = h.querySelector(".right");
            right.innerHTML = "";
            const addBtn = (label, cssHidden = false) => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.setAttribute("aria-label", label);
              btn.textContent = label;
              if (cssHidden) btn.style.display = "none";
              right.appendChild(btn);
            };
            addBtn("History");
            addBtn("Refresh");
            const hiddenWrap = document.createElement("span");
            hiddenWrap.style.display = "none";
            const shareBtn = document.createElement("button");
            shareBtn.type = "button";
            shareBtn.setAttribute("aria-label", "Share");
            shareBtn.textContent = "Share";
            hiddenWrap.appendChild(shareBtn);
            right.appendChild(hiddenWrap);
            addBtn("Export", true);
            h.style.width = "440px";
          })()`);
          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript({
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 32,
              insetRight: 96,
              headerStage: "full",
              labels: {
                ...spaceToolbarFixture.labels,
                more: "More tools",
                closeCard: "Close preview",
              },
            }),
          );
        });
        const fullStageState = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `({
                rightDisplay: getComputedStyle(document.querySelector("[data-bottega-thread-right-group]")).display,
                moreDisplay: getComputedStyle(document.querySelector("[data-bottega-thread-tools-more-wrap]")).display,
              })`,
            ) as Promise<{ rightDisplay: string; moreDisplay: string }>,
        );
        expect(fullStageState.rightDisplay).not.toBe("none");
        expect(fullStageState.moreDisplay).toBe("none");

        yield* Effect.promise(async () => {
          await spacePage.evaluate(`(() => {
            document.querySelector("header[data-bottega-toolbar]").style.width = "320px";
          })()`);
          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript({
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 32,
              insetRight: 96,
              headerStage: "mid",
              labels: {
                ...spaceToolbarFixture.labels,
                more: "More tools",
                closeCard: "Close preview",
              },
            }),
          );
        });
        const midStageState = yield* Effect.promise(async () => {
          const trigger = spacePage.locator("[data-bottega-thread-tools-more]");
          await trigger.focus();
          await spacePage.keyboard.press("Enter");
          const opened = (await spacePage.evaluate(
            `(() => {
              const items = Array.from(document.querySelectorAll('[data-bottega-thread-tools-menu] button[role="menuitem"]'));
              return {
                rightDisplay: getComputedStyle(document.querySelector("[data-bottega-thread-right-group]")).display,
                moreDisplay: getComputedStyle(document.querySelector("[data-bottega-thread-tools-more-wrap]")).display,
                labels: items.map((el) => el.textContent),
                focusedLabel: document.activeElement?.textContent ?? null,
              };
            })()`,
          )) as {
            rightDisplay: string;
            moreDisplay: string;
            labels: string[];
            focusedLabel: string | null;
          };
          await spacePage.keyboard.press("ArrowDown");
          const afterDown = (await spacePage.evaluate(
            `document.activeElement?.textContent ?? null`,
          )) as string | null;
          await spacePage.keyboard.press("Escape");
          const afterEscape = (await spacePage.evaluate(
            `({
              menuHidden: document.querySelector("[data-bottega-thread-tools-menu]").hidden,
              focusedTrigger: document.activeElement === document.querySelector("[data-bottega-thread-tools-more]"),
            })`,
          )) as { menuHidden: boolean; focusedTrigger: boolean };
          return { ...opened, afterDown, afterEscape };
        });
        expect(midStageState).toEqual({
          rightDisplay: "none",
          moreDisplay: "flex",
          labels: ["History", "Refresh"],
          focusedLabel: "History",
          afterDown: "Refresh",
          afterEscape: { menuHidden: true, focusedTrigger: true },
        });

        yield* Effect.promise(async () => {
          await spacePage.evaluate(`(() => {
            document.querySelector("header[data-bottega-toolbar]").style.width = "240px";
          })()`);
          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript({
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 32,
              insetRight: 64,
              headerStage: "narrow",
              labels: {
                ...spaceToolbarFixture.labels,
                more: "More tools",
                closeCard: "Close preview",
              },
            }),
          );
        });
        const narrowStageState = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `({
                rightDisplay: getComputedStyle(document.querySelector("[data-bottega-thread-right-group]")).display,
                moreDisplay: getComputedStyle(document.querySelector("[data-bottega-thread-tools-more-wrap]")).display,
              })`,
            ) as Promise<{ rightDisplay: string; moreDisplay: string }>,
        );
        expect(narrowStageState).toEqual({
          rightDisplay: "none",
          moreDisplay: "none",
        });

        // A guest that hides its entire right group must not expose those buttons through overflow at mid width.
        yield* Effect.promise(async () => {
          await spacePage.evaluate(`(() => {
            const h = document.querySelector("header[data-bottega-toolbar]");
            h.style.width = "320px";
            h.querySelector(".right").style.display = "none";
          })()`);
          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript({
              ...spaceToolbarFixture,
              showBack: false,
              showMore: false,
              insetLeft: 32,
              insetRight: 96,
              headerStage: "mid",
              labels: {
                ...spaceToolbarFixture.labels,
                more: "More tools",
                closeCard: "Close preview",
              },
            }),
          );
        });
        const guestHiddenGroupState = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `({
                overflowAttr: document.querySelector("header[data-bottega-toolbar]").getAttribute("data-bottega-thread-tools-overflow"),
                moreHidden: document.querySelector("[data-bottega-thread-tools-more-wrap]").hidden,
              })`,
            ) as Promise<{ overflowAttr: string | null; moreHidden: boolean }>,
        );
        expect(guestHiddenGroupState).toEqual({ overflowAttr: null, moreHidden: true });

        // Multi-column thread artifacts operate without labels.closeCard (no injected Close preview or duplicate separator),
        // honor authoritative host hover in streamed mode (even when Chromium's virtual pointer exits without a leave),
        // and use native guest hover + hover callbacks when Electron attaches a header-hover listener.
        const unfocusedAndMenuState = yield* Effect.promise(async () => {
          const hoverEvents: boolean[] = [];
          await spacePage.exposeFunction("__reportHeaderHover", (hovered: boolean) => {
            hoverEvents.push(hovered);
          });
          await spacePage.evaluate(`(() => {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            const h = document.querySelector("header[data-bottega-toolbar]");
            h.style.width = "440px";
            h.querySelector(".right").style.display = "flex";
            const left = Array.from(h.children).find(
              (el) =>
                !el.hasAttribute("data-bottega-space-back-wrap") &&
                !el.hasAttribute("data-bottega-space-more-wrap") &&
                !el.hasAttribute("data-bottega-thread-tools-more-wrap"),
            );
            let titleBtn = left.querySelector("button[data-title-trigger]");
            if (!titleBtn) {
              titleBtn = document.createElement("button");
              titleBtn.type = "button";
              titleBtn.setAttribute("data-title-trigger", "");
              titleBtn.setAttribute("aria-expanded", "false");
              titleBtn.textContent = "Demo Deck";
              left.appendChild(titleBtn);
            }
          })()`);

          const threadConfig = (overrides: Partial<SpaceArtifactToolbarConfig> = {}) => ({
            ...spaceToolbarFixture,
            showBack: false,
            showMore: false,
            insetLeft: 32,
            insetRight: 96,
            headerStage: "full" as const,
            cardFocused: false,
            cardHeaderHovered: false,
            labels: {
              ...spaceToolbarFixture.labels,
              more: "More tools",
            },
            ...overrides,
          });
          const readOpacities = () =>
            spacePage.evaluate(
              `(() => {
                const h = document.querySelector("header[data-bottega-toolbar]");
                void h.offsetHeight;
                for (const a of document.getAnimations()) a.finish();
                const left = Array.from(h.children).find(
                  (el) =>
                    !el.hasAttribute("data-bottega-space-back-wrap") &&
                    !el.hasAttribute("data-bottega-space-more-wrap") &&
                    !el.hasAttribute("data-bottega-thread-tools-more-wrap"),
                );
                return {
                  mode: h.getAttribute("data-bottega-toolbar-mode"),
                  leftOpacity: Number.parseFloat(getComputedStyle(left).opacity),
                  rightOpacity: Number.parseFloat(getComputedStyle(document.querySelector("[data-bottega-thread-right-group]")).opacity),
                };
              })()`,
            ) as Promise<{ mode: string | null; leftOpacity: number; rightOpacity: number }>;
          const inspectTitleMenu = () =>
            spacePage.evaluate(
              `(async () => {
                const titleBtn = document.querySelector("button[data-title-trigger]");
                titleBtn.setAttribute("aria-expanded", "true");
                const menu = document.createElement("div");
                menu.setAttribute("role", "menu");
                const sep = document.createElement("div");
                sep.setAttribute("role", "separator");
                const del = document.createElement("button");
                del.setAttribute("role", "menuitem");
                del.className = "text-danger";
                del.textContent = "Delete";
                menu.appendChild(sep);
                menu.appendChild(del);
                document.body.appendChild(menu);
                globalThis[Symbol.for("__bottegaSpaceToolbar")].reapply();
                await Promise.resolve();
                const result = {
                  closeCount: menu.querySelectorAll("[data-bottega-card-close]").length,
                  separatorCount: menu.querySelectorAll('[role="separator"]').length,
                };
                menu.remove();
                titleBtn.setAttribute("aria-expanded", "false");
                return result;
              })()`,
            ) as Promise<{ closeCount: number; separatorCount: number }>;

          // Streamed viewer controlling an Electron-backed server tab (header-hover listener STILL attached):
          // explicit cardHostHoverOnly: true ignores stale Chromium :hover even with the listener present.
          await spacePage.evaluate(`(() => {
            const ctrl = globalThis[Symbol.for("__bottegaSpaceToolbar")];
            ctrl.setHeaderHoverListener((hovered) => {
              void window.__reportHeaderHover(hovered);
            });
          })()`);
          const headerBox = await spacePage.locator("header[data-bottega-toolbar]").boundingBox();
          const headerX = (headerBox?.x ?? 0) + 40;
          const headerY = (headerBox?.y ?? 0) + Math.floor((headerBox?.height ?? 38) / 2);
          await spacePage.mouse.move(headerX, headerY);

          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript(threadConfig({ cardHostHoverOnly: true })),
          );
          const streamedExitedDimmed = await readOpacities();

          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript(
              threadConfig({ cardHostHoverOnly: true, cardHeaderHovered: true }),
            ),
          );
          const streamedHostHovered = await readOpacities();

          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript(
              threadConfig({ cardHostHoverOnly: true, cardHeaderHovered: false }),
            ),
          );
          const streamedReDimmed = await readOpacities();

          // Without labels.closeCard, neither Close preview nor a duplicate separator is injected.
          const openTitleMenuWithoutCloseCard = await inspectTitleMenu();

          // Native Electron mode (cardHostHoverOnly omitted): native guest :hover and hover reporting activate.
          await spacePage.mouse.move(10, 200);
          await spacePage.evaluate(buildSpaceArtifactToolbarUpdateScript(threadConfig()));
          const nativeDimmed = await readOpacities();
          await spacePage.mouse.move(headerX, headerY);
          const nativeGuestHovered = await readOpacities();
          await spacePage.mouse.move(10, 200);

          // Even for a legacy caller passing labels.closeCard, never inject a duplicate separator when Delete already follows one.
          await spacePage.evaluate(
            buildSpaceArtifactToolbarUpdateScript(
              threadConfig({
                cardFocused: true,
                labels: {
                  ...spaceToolbarFixture.labels,
                  more: "More tools",
                  closeCard: "Close preview",
                },
              }),
            ),
          );
          const legacySingleSeparator = await inspectTitleMenu();

          return {
            streamedExitedDimmed,
            streamedHostHovered,
            streamedReDimmed,
            nativeDimmed,
            nativeGuestHovered,
            openTitleMenuWithoutCloseCard,
            hoverEvents,
            legacySingleSeparator,
          };
        });
        expect(unfocusedAndMenuState.streamedExitedDimmed.mode).toBe("thread");
        expect(unfocusedAndMenuState.streamedExitedDimmed.leftOpacity).toBeCloseTo(0.45, 2);
        expect(unfocusedAndMenuState.streamedExitedDimmed.rightOpacity).toBeCloseTo(0.45, 2);
        expect(unfocusedAndMenuState.streamedHostHovered.rightOpacity).toBeCloseTo(1, 2);
        expect(unfocusedAndMenuState.streamedReDimmed.rightOpacity).toBeCloseTo(0.45, 2);
        expect(unfocusedAndMenuState.nativeDimmed.rightOpacity).toBeCloseTo(0.45, 2);
        expect(unfocusedAndMenuState.nativeGuestHovered.rightOpacity).toBeCloseTo(1, 2);
        expect(unfocusedAndMenuState.hoverEvents).toEqual([true, false]);
        expect(unfocusedAndMenuState.openTitleMenuWithoutCloseCard).toEqual({
          closeCount: 0,
          separatorCount: 1,
        });
        expect(unfocusedAndMenuState.legacySingleSeparator).toEqual({
          closeCount: 1,
          separatorCount: 1,
        });

        // Clearing the toolbar from the server owner hides Back and More without removing React children.
        yield* Effect.promise(async () => {
          await spacePage.evaluate(buildSpaceArtifactToolbarUpdateScript(null));
          await spacePage.waitForTimeout(20);
        });
        expect(dragRegions.at(-1)).toBeNull();
        const hiddenAfterClear = yield* Effect.promise(
          () =>
            spacePage.evaluate(
              `({
                backHidden: document.querySelector("[data-bottega-space-back-wrap]").hidden,
                moreHidden: document.querySelector("[data-bottega-space-more-wrap]").hidden,
              })`,
            ) as Promise<{ backHidden: boolean; moreHidden: boolean }>,
        );
        expect(hiddenAfterClear).toEqual({ backHidden: true, moreHidden: true });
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

it.live(
  "enforces real owner thread state on POST /budget even when transport auth comes from a tunnel socket",
  () => {
    const artifact = OpenArtifactId.make("art_0123456789");
    const settledOwner = ThreadId.make("thread-settled-owner");
    const activeOwner = ThreadId.make("thread-active-owner");
    const configLayer = ServerConfig.layerTest(process.cwd(), {
      prefix: "artifact-tunnel-owner-check-",
    }).pipe(Layer.provide(NodeServices.layer));

    return Effect.scoped(
      Effect.gen(function* () {
        const authorization = yield* FeedbackAuthorization;
        const { OPEN_ARTIFACT_BOTTEGA_FEEDBACK_URL: url, OPEN_ARTIFACT_BOTTEGA_FEEDBACK_KEY: key } =
          authorization.daemonEnv;
        const checked: Array<{ readonly threadId: ThreadId; readonly artifactId?: string }> = [];
        authorization.setBridge({
          onAskAgent() {},
          async inspectSend() {
            return { action: "forward" };
          },
          async checkOwnerThread({ threadId, artifactId }) {
            checked.push({
              threadId,
              ...(artifactId !== undefined ? { artifactId } : {}),
            });
            if (threadId === settledOwner) {
              return {
                action: "block",
                status: 409,
                body: { code: "thread_settled" },
              };
            }
            return { action: "forward" };
          },
        });

        let resolveAccepted!: (pair: {
          readonly remotePort: number;
          readonly localPort: number;
        }) => void;
        const acceptedPromise = new Promise<{
          readonly remotePort: number;
          readonly localPort: number;
        }>((resolve) => {
          resolveAccepted = resolve;
        });
        const peerSockets: NodeNet.Socket[] = [];
        const peerServer = yield* Effect.acquireRelease(
          Effect.callback<NodeNet.Server>((resume) => {
            const server = NodeNet.createServer((socket) => {
              peerSockets.push(socket);
              resolveAccepted({
                remotePort: socket.remotePort ?? 0,
                localPort: socket.localPort ?? 0,
              });
            });
            server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)));
          }),
          (server) =>
            Effect.sync(() => {
              for (const s of peerSockets) s.destroy();
              server.close();
            }),
        );
        const peerAddress = peerServer.address();
        if (!peerAddress || typeof peerAddress === "string") {
          throw new Error("Missing loopback peer port");
        }

        // Open a tunnel socket like remote desktop / mobile previews do (bypassing inspectSend).
        const socket = yield* authorization.tunnelSocket(peerAddress.port, "5 seconds");
        const _reader = yield* socket.reader;
        const accepted = yield* Effect.promise(() => acceptedPromise);

        const http = yield* HttpClient.HttpClient;
        const tunnelAuthResponse = yield* http.post(
          `${url}/${accepted.remotePort}/${accepted.localPort}`,
          {
            headers: { authorization: `Bearer ${key}` },
          },
        );
        expect(tunnelAuthResponse.status).toBe(204);

        // Before the daemon persists any receipt, POST /budget blocks a settled owner thread with 409.
        const blockedBudget = yield* http.post(`${url}/budget`, {
          headers: {
            authorization: `Bearer ${key}`,
          },
          body: HttpBody.text(
            JSON.stringify({
              text: "Tighten spacing",
              session: settledOwner,
              artifactId: artifact,
            }),
            "application/json",
          ),
        });
        expect(blockedBudget.status).toBe(409);
        expect(yield* blockedBudget.json).toEqual({ code: "thread_settled" });

        // Active owner thread passes POST /budget with 204.
        const allowedBudget = yield* http.post(`${url}/budget`, {
          headers: {
            authorization: `Bearer ${key}`,
          },
          body: HttpBody.text(
            JSON.stringify({
              text: "Tighten spacing",
              session: activeOwner,
              artifactId: artifact,
            }),
            "application/json",
          ),
        });
        expect(allowedBudget.status).toBe(204);
        expect(checked).toEqual([
          { threadId: settledOwner, artifactId: artifact },
          { threadId: activeOwner, artifactId: artifact },
        ]);
      }),
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          NodeServices.layer,
          FetchHttpClient.layer,
          configLayer,
          layer.pipe(Layer.provide(configLayer), Layer.provide(FetchHttpClient.layer)),
        ),
      ),
    );
  },
);

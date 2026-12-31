/**
 * [INPUT]: Open Artifact bridge configs, jsdom shell + cross-port editor iframe fixtures, mocked fetch, and native bridge handlers.
 * [OUTPUT]: Tests verifying exact-path binding, closure-private token authentication, sessionKey token stability across pooled handoffs, canvas Ask UI hiding, Sheets refresh passthrough, settled blocking, cross-port editor relay + hold-and-replay, and shell-to-editor interception.
 * [POS]: Exercises the injected WebView collaboration script end-to-end across Shell and sibling-port editor frames inside jsdom.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";

import {
  ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT,
  ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT,
  buildArtifactWebViewBridgeScript,
  buildResolveHeldArtifactRequestScript,
  clearArtifactBridgeToken,
  getOrCreateArtifactBridgeToken,
  parseArtifactWebViewBridgeMessage,
  resolveArtifactBridgeAllowedTarget,
  resolveArtifactWebViewBridgeConfig,
} from "./artifactWebViewBridge.logic";

const DOCS_MOUNT = "/docs/0123456789abcdef0123456789abcdef";
const SHEETS_MOUNT = "/sheets/0123456789abcdef0123456789abcdef";

function evaluateBridgeScript(script: string) {
  const fn = new Function(script);
  fn();
}

function evaluateBridgeScriptInWindow(targetWindow: Record<string, unknown>, script: string) {
  const fn = new Function("globalThis", "window", "document", script);
  fn(targetWindow, targetWindow, targetWindow.document);
}

describe("artifactWebViewBridge.logic", () => {
  it("only parks Docs after the editor renders editable content, even when the frame is already loaded", async () => {
    const doc = document.implementation.createHTMLDocument("editor");
    const postMessage = vi.fn();
    const editor = {
      location: new URL(`http://127.0.0.1:4200${DOCS_MOUNT}/index.html`),
      document: doc,
      top: { postMessage },
      addEventListener: vi.fn(),
      MutationObserver,
    };
    const script = buildArtifactWebViewBridgeScript(
      resolveArtifactWebViewBridgeConfig({
        origin: "space",
        threadState: "active",
        shellOrigin: "http://127.0.0.1:4100",
        shellPath: "/a/art_0123456789",
        bridgeToken: "test-token",
      }),
    )!;
    evaluateBridgeScriptInWindow(editor, script);
    doc.body.innerHTML = '<div class="doc-editor"></div>';
    await Promise.resolve();
    expect(postMessage).not.toHaveBeenCalled();
    doc.body.firstElementChild!.innerHTML = '<div contenteditable="true"></div>';
    await Promise.resolve();
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { type: "bottega:editor-ready" } }),
      "http://127.0.0.1:4100",
    );
  });

  it("resolves bridge configs, exact allowed shell target, and session-scoped bridge tokens", () => {
    expect(resolveArtifactWebViewBridgeConfig({ origin: null, threadState: "active" })).toBeNull();
    expect(buildArtifactWebViewBridgeScript(null)).toBeNull();

    expect(resolveArtifactBridgeAllowedTarget("http://127.0.0.1:41234/a/art_1234567890/")).toEqual({
      origin: "http://127.0.0.1:41234",
      shellPath: "/a/art_1234567890",
      allowedUrl: "http://127.0.0.1:41234/a/art_1234567890",
    });
    expect(resolveArtifactBridgeAllowedTarget("http://127.0.0.1:41234/other")).toBeUndefined();
    expect(resolveArtifactBridgeAllowedTarget("javascript:alert(1)")).toBeUndefined();

    // Pooled handoffs sharing a sessionKey reuse one token until explicitly cleared.
    const tokA = getOrCreateArtifactBridgeToken("pool-session-1");
    const tokB = getOrCreateArtifactBridgeToken("pool-session-1");
    expect(tokA).toBe(tokB);
    clearArtifactBridgeToken("pool-session-1");
    const tokC = getOrCreateArtifactBridgeToken("pool-session-1");
    expect(tokC).not.toBe(tokA);
    clearArtifactBridgeToken("pool-session-1");

    for (const origin of ["thread", "space"] as const) {
      expect(
        resolveArtifactWebViewBridgeConfig({
          origin,
          threadState: "active",
          requireApproval: true,
        }),
      ).toMatchObject({
        blockSendToAgent: true,
        holdSendToAgent: true,
        notifySendToAgent: true,
      });
    }
    expect(resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "active" })).toEqual(
      {
        origin: "thread",
        hideCanvasAskUi: true,
        blockSendToAgent: false,
        holdSendToAgent: false,
        notifySendToAgent: false,
      },
    );

    expect(
      resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "settled" }),
    ).toEqual({
      origin: "thread",
      hideCanvasAskUi: true,
      blockSendToAgent: true,
      holdSendToAgent: false,
      notifySendToAgent: true,
    });

    expect(resolveArtifactWebViewBridgeConfig({ origin: "space", threadState: "active" })).toEqual({
      origin: "space",
      hideCanvasAskUi: true,
      blockSendToAgent: false,
      holdSendToAgent: false,
      notifySendToAgent: true,
    });

    expect(
      resolveArtifactWebViewBridgeConfig({
        origin: "pinned",
        threadState: "none",
        shellOrigin: "http://127.0.0.1:4100",
        shellPath: "/a/art_1234567890",
        bridgeToken: "tok_1",
      }),
    ).toEqual({
      origin: "pinned",
      hideCanvasAskUi: true,
      blockSendToAgent: true,
      holdSendToAgent: true,
      notifySendToAgent: true,
      shellOrigin: "http://127.0.0.1:4100",
      shellPath: "/a/art_1234567890",
      bridgeToken: "tok_1",
    });
  });

  it("parses valid native bridge messages including replayId and rejects malformed payloads", () => {
    expect(
      parseArtifactWebViewBridgeMessage(
        JSON.stringify({ type: ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT }),
      ),
    ).toEqual({ type: "ask-agent" });
    expect(
      parseArtifactWebViewBridgeMessage(
        JSON.stringify({
          type: ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT,
          endpoint: `${DOCS_MOUNT}/_api/comments/send`,
          replayId: "replay_1",
        }),
      ),
    ).toEqual({
      type: "send-to-agent",
      endpoint: `${DOCS_MOUNT}/_api/comments/send`,
      replayId: "replay_1",
    });
    expect(parseArtifactWebViewBridgeMessage("not-json")).toBeNull();
    expect(parseArtifactWebViewBridgeMessage(JSON.stringify({ type: "other" }))).toBeNull();
  });

  it("hides Ask UI, skips Sheets refreshConnectedTable, blocks settled Thread sends, and holds/replays Space feedback", async () => {
    const posted: string[] = [];
    const upstreamFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return { ok: true, status: 200, url, body: init?.body };
    });

    const originalFetch = globalThis.fetch;
    const g = globalThis as Record<PropertyKey, unknown>;
    g.fetch = upstreamFetch;
    g.webkit = {
      messageHandlers: {
        bottegaBridge: {
          postMessage: (msg: string) => posted.push(msg),
        },
      },
    };
    delete g.__bottegaUpdateBridgeConfig;
    delete g.__bottegaResolveHeldRequest;

    document.head.innerHTML = "";
    document.body.innerHTML = `
      <div data-bottega-ask>Floating ask card</div>
      <div role="menuitem">Ask Agent</div>
      <div role="menuitem">Export</div>
      <button data-bottega-ask-tool>Ask Agent</button>
      <div data-testid="ask-dock">
        <textarea placeholder="Ask Agent to write or edit here"></textarea>
      </div>
      <button data-testid="doc-foot-ask">Ask Agent</button>
    `;

    const origin = window.location.origin;

    try {
      evaluateBridgeScript(
        buildArtifactWebViewBridgeScript(
          resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "settled" }),
        )!,
      );

      const styleEl = document.getElementById("__bottega-mobile-artifact-style");
      expect(styleEl?.textContent).toContain("[data-bottega-ask]");
      expect(styleEl?.textContent).toContain('[data-testid="ask-dock"]');

      const menuItems = document.querySelectorAll('[role="menuitem"]');
      expect(menuItems[0]?.getAttribute("data-bottega-mobile-hidden")).toBe("1");
      expect(menuItems[1]?.getAttribute("data-bottega-mobile-hidden")).toBeNull();

      // Local comment creation must NOT be blocked.
      await globalThis.fetch(`${origin}${DOCS_MOUNT}/_api/comments/create`, { method: "POST" });
      expect(upstreamFetch).toHaveBeenCalledTimes(1);
      expect(posted).toHaveLength(0);

      // Sheets connected-table refresh must NOT be treated as agent feedback.
      await globalThis.fetch(`${origin}${SHEETS_MOUNT}/_api/sheet/send`, {
        method: "POST",
        body: JSON.stringify({ kind: "refreshConnectedTable", table: "Roadmap" }),
      });
      expect(upstreamFetch).toHaveBeenCalledTimes(2);
      expect(posted).toHaveLength(0);

      // Non-POST or non-editor paths must NOT be intercepted.
      await globalThis.fetch(`${origin}${DOCS_MOUNT}/_api/comments/send`, { method: "GET" });
      await globalThis.fetch(`${origin}/other/_api/comments/send`, { method: "POST" });
      expect(upstreamFetch).toHaveBeenCalledTimes(4);
      expect(posted).toHaveLength(0);

      // Settled Thread feedback POST is immediately blocked with 409 (no replayId) and notifies native.
      const blockedRes = await globalThis.fetch(`${origin}${DOCS_MOUNT}/_api/comments/send`, {
        method: "POST",
        body: JSON.stringify({ text: "Fix heading" }),
      });
      expect(blockedRes.status).toBe(409);
      expect(upstreamFetch).toHaveBeenCalledTimes(4);
      expect(posted).toHaveLength(1);
      expect(parseArtifactWebViewBridgeMessage(posted[0]!)).toEqual({
        type: "send-to-agent",
        endpoint: `${origin}${DOCS_MOUNT}/_api/comments/send`,
      });

      // Space + settled: holds the feedback request until native chooses a thread, then replays once.
      posted.length = 0;
      evaluateBridgeScript(
        buildArtifactWebViewBridgeScript(
          resolveArtifactWebViewBridgeConfig({ origin: "space", threadState: "settled" }),
        )!,
      );

      const feedbackPayload = JSON.stringify({ text: "Please update Q4 numbers" });
      const heldPromise = globalThis.fetch(`${origin}${DOCS_MOUNT}/_api/comments/send`, {
        method: "POST",
        body: feedbackPayload,
      });
      expect(upstreamFetch).toHaveBeenCalledTimes(4);
      expect(posted).toHaveLength(1);
      const heldMsg = parseArtifactWebViewBridgeMessage(posted[0]!);
      expect(heldMsg).toMatchObject({
        type: "send-to-agent",
        endpoint: `${origin}${DOCS_MOUNT}/_api/comments/send`,
      });
      const replayId = heldMsg?.type === "send-to-agent" ? (heldMsg.replayId ?? "") : "";
      expect(replayId).toBeTruthy();

      evaluateBridgeScript(buildResolveHeldArtifactRequestScript(replayId, "replay"));
      const replayedRes = (await heldPromise) as unknown as {
        readonly status: number;
        readonly body: string;
      };
      expect(replayedRes.status).toBe(200);
      expect(replayedRes.body).toBe(feedbackPayload);
      expect(upstreamFetch).toHaveBeenCalledTimes(5);

      // Discarding a held request resolves cleanly with 409 without hitting upstream.
      posted.length = 0;
      const discardPromise = globalThis.fetch(`${origin}${DOCS_MOUNT}/_api/comments/send`, {
        method: "POST",
        body: JSON.stringify({ text: "Cancelled" }),
      });
      const discardMsg = parseArtifactWebViewBridgeMessage(posted[0]!);
      const discardId = discardMsg?.type === "send-to-agent" ? (discardMsg.replayId ?? "") : "";
      evaluateBridgeScript(buildResolveHeldArtifactRequestScript(discardId, "discard"));
      const discardedRes = await discardPromise;
      expect(discardedRes.status).toBe(409);
      expect(upstreamFetch).toHaveBeenCalledTimes(5);

      // Clicking an Ask Agent trigger in Space cancels in-canvas popup and notifies native ask-agent.
      posted.length = 0;
      const clickSpy = vi.fn();
      const askTool = document.querySelector<HTMLButtonElement>("[data-bottega-ask-tool]")!;
      askTool.addEventListener("click", clickSpy);
      askTool.click();
      expect(clickSpy).not.toHaveBeenCalled();
      expect(posted.map((entry) => parseArtifactWebViewBridgeMessage(entry))).toEqual([
        { type: "ask-agent" },
      ]);
    } finally {
      g.fetch = originalFetch;
      delete g.webkit;
      delete g.__bottegaUpdateBridgeConfig;
      delete g.__bottegaResolveHeldRequest;
      document.head.innerHTML = "";
      document.body.innerHTML = "";
    }
  });

  it("relays cross-port editor iframe hold/replay via closure-private token, binds to exact artifact path, and intercepts shell-to-editor POSTs", async () => {
    const shellOrigin = "http://127.0.0.1:4100";
    const shellPath = "/a/art_doc0000001";
    const editorOrigin = "http://127.0.0.1:4200";
    const bridgeToken = "session-secret-token";
    const postedToNative: string[] = [];

    const shellListeners: Array<
      (event: { data: unknown; origin: string; source: unknown }) => void
    > = [];
    const editorListeners: Array<
      (event: { data: unknown; origin: string; source: unknown }) => void
    > = [];

    const shellDoc = document.implementation.createHTMLDocument("shell");
    const editorDoc = document.implementation.createHTMLDocument("editor");
    shellDoc.body.innerHTML = `<iframe sandbox="allow-scripts" src="${editorOrigin}${DOCS_MOUNT}/index.html"></iframe>`;
    const editorIframeEl = shellDoc.querySelector("iframe")!;

    const shellUpstreamFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => ({
      ok: true,
      status: 200,
      url: String(input),
      body: init?.body,
    }));
    const editorUpstreamFetch = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => ({
        ok: true,
        status: 200,
        url: String(input),
        body: init?.body,
      }),
    );

    const shellWin: Record<PropertyKey, unknown> = {
      location: new URL(`${shellOrigin}${shellPath}`),
      document: shellDoc,
      fetch: shellUpstreamFetch,
      Response,
      __bottegaBridge: {
        postMessage: (msg: string) => postedToNative.push(msg),
      },
      addEventListener: (
        type: string,
        fn: (event: { data: unknown; origin: string; source: unknown }) => void,
      ) => {
        if (type === "message") shellListeners.push(fn);
      },
      postMessage: (data: unknown, targetOrigin: string) => {
        if (targetOrigin !== shellOrigin) {
          throw new Error(`Unexpected shell targetOrigin: ${targetOrigin}`);
        }
        for (const fn of shellListeners) {
          fn({ data, origin: editorOrigin, source: editorWin });
        }
      },
    };
    shellWin.top = shellWin;

    const editorWin: Record<PropertyKey, unknown> = {
      location: new URL(`${editorOrigin}${DOCS_MOUNT}/index.html`),
      document: editorDoc,
      top: shellWin,
      fetch: editorUpstreamFetch,
      Response,
      addEventListener: (
        type: string,
        fn: (event: { data: unknown; origin: string; source: unknown }) => void,
      ) => {
        if (type === "message") editorListeners.push(fn);
      },
      postMessage: (data: unknown, targetOrigin: string) => {
        if (targetOrigin !== editorOrigin) {
          throw new Error(`Unexpected editor targetOrigin: ${targetOrigin}`);
        }
        for (const fn of editorListeners) {
          fn({ data, origin: shellOrigin, source: shellWin });
        }
      },
    };

    Object.defineProperty(editorIframeEl, "contentWindow", { value: editorWin });

    // A different artifact path on the same Shell origin must NOT activate the bridge.
    const otherArtifactDoc = document.implementation.createHTMLDocument("other");
    const otherArtifactWin: Record<PropertyKey, unknown> = {
      location: new URL(`${shellOrigin}/a/art_other00001`),
      document: otherArtifactDoc,
      fetch: vi.fn(),
      addEventListener: vi.fn(),
    };
    otherArtifactWin.top = otherArtifactWin;

    const script = buildArtifactWebViewBridgeScript(
      resolveArtifactWebViewBridgeConfig({
        origin: "space",
        threadState: "settled",
        shellOrigin,
        shellPath,
        bridgeToken,
      }),
    )!;

    evaluateBridgeScriptInWindow(otherArtifactWin, script);
    expect(otherArtifactWin.__bottegaResolveHeldRequest).toBeUndefined();
    expect(otherArtifactWin.__bottegaUpdateBridgeConfig).toBeUndefined();

    // Inject the same document-start script into both Shell and sibling-port Editor iframe.
    evaluateBridgeScriptInWindow(shellWin, script);
    evaluateBridgeScriptInWindow(editorWin, script);

    // Zero page-visible shared state object on globalThis (token/verifier/sender remain strictly closure-private).
    expect(Object.getOwnPropertySymbols(shellWin)).toHaveLength(0);
    expect(Object.getOwnPropertySymbols(editorWin)).toHaveLength(0);

    // 1) Untrusted third-party iframe message or forged token is rejected by Shell.
    for (const fn of shellListeners) {
      fn({
        data: {
          __bottegaArtifactChildEvent: true,
          token: "wrong-token",
          payload: { type: ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT },
        },
        origin: editorOrigin,
        source: editorWin,
      });
      fn({
        data: {
          __bottegaArtifactChildEvent: true,
          token: bridgeToken,
          payload: { type: ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT },
        },
        origin: "https://evil.example",
        source: {},
      });
    }
    expect(postedToNative).toHaveLength(0);

    // 2) Editor iframe feedback POST is held in the child frame, relayed to Shell -> native, and replayed from Shell.
    const editorBody = JSON.stringify({ text: "Editor iframe feedback" });
    const editorFetch = editorWin.fetch as (
      input: string,
      init?: RequestInit,
    ) => Promise<{ status: number; body: string }>;
    const heldChildPromise = editorFetch(`${editorOrigin}${DOCS_MOUNT}/_api/comments/send`, {
      method: "POST",
      body: editorBody,
    });
    expect(editorUpstreamFetch).not.toHaveBeenCalled();
    expect(postedToNative).toHaveLength(1);

    const childMsg = parseArtifactWebViewBridgeMessage(postedToNative[0]!);
    expect(childMsg).toMatchObject({
      type: "send-to-agent",
      endpoint: `${editorOrigin}${DOCS_MOUNT}/_api/comments/send`,
    });
    const childReplayId = childMsg?.type === "send-to-agent" ? (childMsg.replayId ?? "") : "";
    expect(childReplayId).toBeTruthy();

    // Wrong token cannot resolve held request.
    evaluateBridgeScriptInWindow(
      shellWin,
      buildResolveHeldArtifactRequestScript(childReplayId, "replay", "wrong-token"),
    );
    expect(editorUpstreamFetch).not.toHaveBeenCalled();

    // Valid token relays replay from Shell -> Editor iframe and delivers original POST.
    evaluateBridgeScriptInWindow(
      shellWin,
      buildResolveHeldArtifactRequestScript(childReplayId, "replay", bridgeToken, "a".repeat(64)),
    );
    const replayedChildRes = await heldChildPromise;
    expect(replayedChildRes.status).toBe(200);
    expect(
      new Headers(editorUpstreamFetch.mock.calls[0]?.[1]?.headers).get("x-bottega-recipient"),
    ).toBe("a".repeat(64));
    expect(replayedChildRes.body).toBe(editorBody);
    expect(editorUpstreamFetch).toHaveBeenCalledTimes(1);

    // 3) Shell posting directly to its active sibling-port editor (F5) is also held and replayed.
    postedToNative.length = 0;
    const shellBody = JSON.stringify({ text: "Shell-originated feedback" });
    const shellFetch = shellWin.fetch as (
      input: string,
      init?: RequestInit,
    ) => Promise<{ status: number; body: string }>;
    const heldShellPromise = shellFetch(`${editorOrigin}${DOCS_MOUNT}/_api/comments/send`, {
      method: "POST",
      body: shellBody,
    });
    expect(shellUpstreamFetch).not.toHaveBeenCalled();
    expect(postedToNative).toHaveLength(1);
    const shellMsg = parseArtifactWebViewBridgeMessage(postedToNative[0]!);
    const shellReplayId = shellMsg?.type === "send-to-agent" ? (shellMsg.replayId ?? "") : "";
    expect(shellReplayId).toBeTruthy();

    evaluateBridgeScriptInWindow(
      shellWin,
      buildResolveHeldArtifactRequestScript(shellReplayId, "replay", bridgeToken),
    );
    const replayedShellRes = await heldShellPromise;
    expect(replayedShellRes.status).toBe(200);
    expect(replayedShellRes.body).toBe(shellBody);
    expect(shellUpstreamFetch).toHaveBeenCalledTimes(1);

    // Shell posting to an unrelated port/mount is NOT intercepted.
    postedToNative.length = 0;
    await shellFetch(`http://127.0.0.1:4999${DOCS_MOUNT}/_api/comments/send`, {
      method: "POST",
      body: JSON.stringify({ text: "Wrong port" }),
    });
    expect(shellUpstreamFetch).toHaveBeenCalledTimes(2);
    expect(postedToNative).toHaveLength(0);
  });
});

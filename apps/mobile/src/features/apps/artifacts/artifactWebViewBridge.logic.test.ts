/**
 * [INPUT]: Open Artifact bridge configs, jsdom shell + iframe DOM fixtures, mocked fetch, and native bridge handlers.
 * [OUTPUT]: Tests verifying canvas Ask UI hiding, Sheets refresh passthrough, settled blocking, and Space feedback hold-and-replay.
 * [POS]: Exercises the injected WebView collaboration script end-to-end inside jsdom.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";

import {
  ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT,
  ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT,
  buildArtifactWebViewBridgeScript,
  buildResolveHeldArtifactRequestScript,
  parseArtifactWebViewBridgeMessage,
  resolveArtifactBridgeAllowedOrigin,
  resolveArtifactWebViewBridgeConfig,
} from "./artifactWebViewBridge.logic";

const DOCS_MOUNT = "/docs/0123456789abcdef0123456789abcdef";
const SHEETS_MOUNT = "/sheets/0123456789abcdef0123456789abcdef";

function evaluateBridgeScript(script: string) {
  const fn = new Function(script);
  fn();
}

describe("artifactWebViewBridge.logic", () => {
  it("resolves bridge configs and allowed origin for non-artifact, Thread, and Space/pinned entries", () => {
    expect(resolveArtifactWebViewBridgeConfig({ origin: null, threadState: "active" })).toBeNull();
    expect(buildArtifactWebViewBridgeScript(null)).toBeNull();
    expect(resolveArtifactBridgeAllowedOrigin("http://127.0.0.1:41234/a/art_1234567890")).toBe(
      "http://127.0.0.1:41234",
    );
    expect(resolveArtifactBridgeAllowedOrigin("javascript:alert(1)")).toBeUndefined();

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

    expect(resolveArtifactWebViewBridgeConfig({ origin: "pinned", threadState: "none" })).toEqual({
      origin: "pinned",
      hideCanvasAskUi: true,
      blockSendToAgent: true,
      holdSendToAgent: true,
      notifySendToAgent: true,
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
    const g = globalThis as Record<string, unknown>;
    g.fetch = upstreamFetch;
    g.webkit = {
      messageHandlers: {
        bottegaBridge: {
          postMessage: (msg: string) => posted.push(msg),
        },
      },
    };
    delete g.__bottegaArtifactBridgeInstalled;
    delete g.__bottegaArtifactBridgeConfig;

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
      <iframe id="editor-frame"></iframe>
    `;

    const iframe = document.getElementById("editor-frame") as HTMLIFrameElement;
    const iframeDoc = iframe.contentDocument!;
    iframeDoc.body.innerHTML = `
      <div data-testid="ask-prompt"><textarea placeholder="Ask Agent to write or edit here"></textarea></div>
      <button data-testid="doc-foot-ask">Ask Agent</button>
    `;

    const origin = window.location.origin;

    try {
      // 1) Thread + settled: hides canvas Ask UI, lets local comments & Sheets refresh through, blocks feedback POSTs.
      evaluateBridgeScript(
        buildArtifactWebViewBridgeScript(
          resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "settled" }),
        )!,
      );

      const styleEl = document.getElementById("__bottega-mobile-artifact-style");
      expect(styleEl?.textContent).toContain("[data-bottega-ask]");
      expect(styleEl?.textContent).toContain('[data-testid="ask-dock"]');
      expect(iframeDoc.getElementById("__bottega-mobile-artifact-style")).not.toBeNull();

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

      // 2) Space + settled: holds the feedback request until native chooses a thread, then replays the original POST once.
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
      expect(heldMsg?.type === "send-to-agent" ? heldMsg.replayId : undefined).toBeTruthy();

      const replayId = heldMsg?.type === "send-to-agent" ? heldMsg.replayId! : "";
      evaluateBridgeScript(buildResolveHeldArtifactRequestScript(replayId, "replay"));
      const replayedRes = (await heldPromise) as unknown as {
        readonly status: number;
        readonly body: string;
      };
      expect(replayedRes.status).toBe(200);
      expect(replayedRes.body).toBe(feedbackPayload);
      expect(upstreamFetch).toHaveBeenCalledTimes(5);

      // 3) Discarding a held request resolves cleanly with 409 without hitting upstream.
      posted.length = 0;
      const discardPromise = globalThis.fetch(`${origin}${DOCS_MOUNT}/_api/comments/send`, {
        method: "POST",
        body: JSON.stringify({ text: "Cancelled" }),
      });
      const discardMsg = parseArtifactWebViewBridgeMessage(posted[0]!);
      const discardId = discardMsg?.type === "send-to-agent" ? discardMsg.replayId! : "";
      evaluateBridgeScript(buildResolveHeldArtifactRequestScript(discardId, "discard"));
      const discardedRes = await discardPromise;
      expect(discardedRes.status).toBe(409);
      expect(upstreamFetch).toHaveBeenCalledTimes(5);

      // 4) Clicking an Ask Agent trigger in Space cancels in-canvas popup and notifies native ask-agent.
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
      delete g.__bottegaArtifactBridgeInstalled;
      delete g.__bottegaArtifactBridgeConfig;
      delete g.__bottegaResolveHeldRequest;
      document.head.innerHTML = "";
      document.body.innerHTML = "";
    }
  });
});

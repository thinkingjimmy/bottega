/**
 * [INPUT]: Open Artifact bridge configs, jsdom shell + iframe DOM fixtures, mocked fetch, and native bridge handlers.
 * [OUTPUT]: Tests verifying canvas Ask Agent hiding, Docs/Slides inline Ask hiding, Send to agent interception, and live config updates.
 * [POS]: Exercises the injected WebView collaboration script end-to-end inside jsdom.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";

import {
  ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT,
  ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT,
  buildArtifactWebViewBridgeScript,
  parseArtifactWebViewBridgeMessage,
  resolveArtifactWebViewBridgeConfig,
} from "./artifactWebViewBridge.logic";

function evaluateBridgeScript(script: string) {
  const fn = new Function(script);
  fn();
}

describe("artifactWebViewBridge.logic", () => {
  it("resolves bridge configs for non-artifact, Thread, and Space/pinned origins", () => {
    expect(resolveArtifactWebViewBridgeConfig({ origin: null, threadState: "active" })).toBeNull();
    expect(buildArtifactWebViewBridgeScript(null)).toBeNull();

    expect(resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "active" })).toEqual(
      {
        origin: "thread",
        hideCanvasAskUi: true,
        blockSendToAgent: false,
        notifySendToAgent: false,
      },
    );

    expect(
      resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "settled" }),
    ).toEqual({
      origin: "thread",
      hideCanvasAskUi: true,
      blockSendToAgent: true,
      notifySendToAgent: true,
    });

    expect(resolveArtifactWebViewBridgeConfig({ origin: "space", threadState: "active" })).toEqual({
      origin: "space",
      hideCanvasAskUi: true,
      blockSendToAgent: false,
      notifySendToAgent: true,
    });

    expect(resolveArtifactWebViewBridgeConfig({ origin: "pinned", threadState: "none" })).toEqual({
      origin: "pinned",
      hideCanvasAskUi: true,
      blockSendToAgent: true,
      notifySendToAgent: true,
    });
  });

  it("parses valid native bridge messages and rejects malformed payloads", () => {
    expect(
      parseArtifactWebViewBridgeMessage(
        JSON.stringify({ type: ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT }),
      ),
    ).toEqual({ type: "ask-agent" });
    expect(
      parseArtifactWebViewBridgeMessage(
        JSON.stringify({
          type: ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT,
          endpoint: "/docs/abc/_api/comments/send",
        }),
      ),
    ).toEqual({ type: "send-to-agent", endpoint: "/docs/abc/_api/comments/send" });
    expect(parseArtifactWebViewBridgeMessage("not-json")).toBeNull();
    expect(parseArtifactWebViewBridgeMessage(JSON.stringify({ type: "other" }))).toBeNull();
  });

  it("hides canvas Ask UI across main frame + iframe, preserves local comments, and intercepts settled Send to agent", async () => {
    const posted: string[] = [];
    const upstreamFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return { ok: true, status: 200, url };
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

    try {
      // 1) Thread + settled: hides canvas Ask UI, lets local comment creation through, blocks Send to agent.
      const settledScript = buildArtifactWebViewBridgeScript(
        resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "settled" }),
      )!;
      evaluateBridgeScript(settledScript);

      const styleEl = document.getElementById("__bottega-mobile-artifact-style");
      expect(styleEl?.textContent).toContain("[data-bottega-ask]");
      expect(styleEl?.textContent).toContain('[data-testid="ask-dock"]');
      expect(styleEl?.textContent).toContain('[data-testid="doc-foot-ask"]');
      expect(styleEl?.textContent).toContain("[data-bottega-ask-tool]");
      expect(iframeDoc.getElementById("__bottega-mobile-artifact-style")).not.toBeNull();

      const menuItems = document.querySelectorAll('[role="menuitem"]');
      expect(menuItems[0]?.getAttribute("data-bottega-mobile-hidden")).toBe("1");
      expect(menuItems[1]?.getAttribute("data-bottega-mobile-hidden")).toBeNull();

      // Local comment creation must NOT be blocked.
      await globalThis.fetch("http://127.0.0.1:41234/docs/abc/_api/comments/create", {
        method: "POST",
      });
      expect(upstreamFetch).toHaveBeenCalledTimes(1);
      expect(posted).toHaveLength(0);

      // Send to agent IS blocked and forwarded to native.
      const blockedRes = await globalThis.fetch(
        "http://127.0.0.1:41234/docs/abc/_api/comments/send",
        { method: "POST" },
      );
      expect(blockedRes.status).toBe(409);
      expect(upstreamFetch).toHaveBeenCalledTimes(1);
      expect(posted).toHaveLength(1);
      expect(parseArtifactWebViewBridgeMessage(posted[0]!)).toEqual({
        type: "send-to-agent",
        endpoint: "http://127.0.0.1:41234/docs/abc/_api/comments/send",
      });

      // 2) Live update to Thread + active (without reload): Send to agent passes through cleanly.
      posted.length = 0;
      const activeScript = buildArtifactWebViewBridgeScript(
        resolveArtifactWebViewBridgeConfig({ origin: "thread", threadState: "active" }),
      )!;
      evaluateBridgeScript(activeScript);
      await globalThis.fetch("http://127.0.0.1:41234/docs/abc/_api/comments/send", {
        method: "POST",
      });
      expect(upstreamFetch).toHaveBeenCalledTimes(2);
      expect(posted).toHaveLength(0);

      // 3) Live update to Space + archived: clicking an Ask Agent trigger forwards to native ask-agent.
      const spaceArchivedScript = buildArtifactWebViewBridgeScript(
        resolveArtifactWebViewBridgeConfig({ origin: "space", threadState: "archived" }),
      )!;
      evaluateBridgeScript(spaceArchivedScript);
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
      document.head.innerHTML = "";
      document.body.innerHTML = "";
    }
  });
});

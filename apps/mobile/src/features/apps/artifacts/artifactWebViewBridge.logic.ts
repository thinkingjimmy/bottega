/**
 * [INPUT]: Open Artifact preview entry origin and resolved thread state, plus raw WebView bridge payloads.
 * [OUTPUT]: Pure WebView bridge configuration, idempotent injected JS (main frame + same-origin iframe), and message parser.
 * [POS]: Bridges TunnelWebView canvas Ask Agent / Send to agent actions with native mobile collaboration flows.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceArtifactThreadState } from "../space/spaceTypes";
import type { ArtifactPreviewEntryOrigin } from "./artifactCollaboration.logic";

export interface ArtifactWebViewBridgeConfig {
  readonly origin: ArtifactPreviewEntryOrigin;
  /** Hide canvas Ask Agent triggers, floating Ask cards, and inline Docs/Slides Ask inputs. */
  readonly hideCanvasAskUi: boolean;
  /** Block _api/{comments,agent,sheet}/send from hitting the host daemon (settled/archived/unowned). */
  readonly blockSendToAgent: boolean;
  /** Forward _api/{comments,agent,sheet}/send attempts to native onSendToAgent(). */
  readonly notifySendToAgent: boolean;
}

export type ArtifactWebViewBridgeMessage =
  | { readonly type: "ask-agent" }
  | { readonly type: "send-to-agent"; readonly endpoint?: string };

export const ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT = "bottega:ask-agent";
export const ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT = "bottega:send-to-agent";

export function resolveArtifactWebViewBridgeConfig(input: {
  readonly origin: ArtifactPreviewEntryOrigin | null;
  readonly threadState: SpaceArtifactThreadState;
}): ArtifactWebViewBridgeConfig | null {
  if (input.origin === null) return null;

  if (input.origin === "thread") {
    const isSettled = input.threadState === "settled";
    return {
      origin: "thread",
      hideCanvasAskUi: true,
      blockSendToAgent: isSettled,
      notifySendToAgent: isSettled,
    };
  }

  // Space / pinned sidebar / Home Dock: native top bar hosts the single unified "Ask agent" button.
  // Hide duplicate canvas Ask buttons & inline Ask inputs; intercept Send to agent on non-active threads
  // so settled/archived threads never silently wake and unowned artifacts adopt into a new thread.
  const isActive = input.threadState === "active";
  return {
    origin: input.origin,
    hideCanvasAskUi: true,
    blockSendToAgent: !isActive,
    notifySendToAgent: true,
  };
}

export function parseArtifactWebViewBridgeMessage(
  raw: string,
): ArtifactWebViewBridgeMessage | null {
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as {
      readonly type?: unknown;
      readonly endpoint?: unknown;
    };
    if (parsed?.type === ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT) {
      return { type: "ask-agent" };
    }
    if (parsed?.type === ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT) {
      return {
        type: "send-to-agent",
        ...(typeof parsed.endpoint === "string" ? { endpoint: parsed.endpoint } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

const HIDE_CANVAS_ASK_CSS =
  [
    "[data-bottega-ask]",
    "[data-bottega-ask-tool]",
    '[data-testid="doc-foot-ask"]',
    '[data-testid="ask-dock"]',
    '[data-testid="ask-prompt"]',
    '[data-wb-region="ask"]',
    ".wb-ask-panel",
    'form:has(> input[aria-label^="Ask "])',
    '[data-bottega-mobile-hidden="1"]',
  ].join(", ") + " { display: none !important; }";

/**
 * Generates an idempotent JavaScript snippet injected into both the Open Artifact shell main frame
 * and same-origin editor iframes. Re-evaluating with a new config updates behavior live without reload.
 */
export function buildArtifactWebViewBridgeScript(
  config: ArtifactWebViewBridgeConfig | null,
): string | null {
  if (!config) return null;
  const serializedConfig = JSON.stringify(config);
  const serializedCss = JSON.stringify(HIDE_CANVAS_ASK_CSS);

  // oxlint-disable-next-line t3code/no-untranslated-copy -- injected WebView JavaScript source, not user-facing copy
  return `(() => {
  const CFG = ${serializedConfig};
  const HIDE_CSS = ${serializedCss};
  const STYLE_ID = "__bottega-mobile-artifact-style";
  const SEND_API_RE = /\\/_api\\/(?:comments\\/send|agent\\/send|sheet\\/send)(?:\\?|$)/;
  const ASK_LABEL_RE = /^ask\\s+agent$/i;
  const INLINE_ASK_PLACEHOLDER_RE = /ask\\s+agent\\s+to\\s+write\\s+or\\s+edit/i;

  function postToNative(payload) {
    try {
      const json = JSON.stringify(payload);
      const webkitHandler =
        globalThis.webkit &&
        globalThis.webkit.messageHandlers &&
        globalThis.webkit.messageHandlers.bottegaBridge;
      if (webkitHandler && typeof webkitHandler.postMessage === "function") {
        webkitHandler.postMessage(json);
        return true;
      }
      const androidBridge = globalThis.__bottegaBridge;
      if (androidBridge && typeof androidBridge.postMessage === "function") {
        androidBridge.postMessage(json);
        return true;
      }
      if (globalThis.top && globalThis.top !== globalThis) {
        const topWebkit =
          globalThis.top.webkit &&
          globalThis.top.webkit.messageHandlers &&
          globalThis.top.webkit.messageHandlers.bottegaBridge;
        if (topWebkit && typeof topWebkit.postMessage === "function") {
          topWebkit.postMessage(json);
          return true;
        }
        const topAndroid = globalThis.top.__bottegaBridge;
        if (topAndroid && typeof topAndroid.postMessage === "function") {
          topAndroid.postMessage(json);
          return true;
        }
      }
    } catch {}
    return false;
  }

  function requestUrlOf(input) {
    try {
      if (typeof input === "string") return input;
      if (input && typeof input.url === "string") return input.url;
      if (input && typeof input.href === "string") return input.href;
    } catch {}
    return "";
  }

  function applyToWindow(win, cfg) {
    if (!win) return;
    let doc;
    try {
      doc = win.document;
    } catch {
      return;
    }
    if (!doc) return;

    win.__bottegaArtifactBridgeConfig = cfg;

    function syncStyle() {
      const root = doc.head || doc.documentElement;
      if (!root) return;
      let style = doc.getElementById(STYLE_ID);
      if (cfg.hideCanvasAskUi) {
        if (!style) {
          style = doc.createElement("style");
          style.id = STYLE_ID;
          root.appendChild(style);
        }
        if (style.textContent !== HIDE_CSS) {
          style.textContent = HIDE_CSS;
        }
      } else if (style) {
        style.remove();
      }
    }

    function sweepDom() {
      const current = win.__bottegaArtifactBridgeConfig || cfg;
      if (!current.hideCanvasAskUi) return;
      try {
        const menuItems = doc.querySelectorAll('[role="menuitem"]');
        for (let i = 0; i < menuItems.length; i++) {
          const item = menuItems[i];
          const text = (item.textContent || "").trim();
          if (ASK_LABEL_RE.test(text)) {
            item.setAttribute("data-bottega-mobile-hidden", "1");
          }
        }
        const fields = doc.querySelectorAll("input[placeholder], textarea[placeholder]");
        for (let i = 0; i < fields.length; i++) {
          const field = fields[i];
          const ph = field.getAttribute("placeholder") || "";
          if (INLINE_ASK_PLACEHOLDER_RE.test(ph)) {
            const container = field.closest("[data-bottega-ask], [data-testid], form") || field;
            container.setAttribute("data-bottega-mobile-hidden", "1");
          }
        }
      } catch {}
    }

    function syncIframes() {
      const current = win.__bottegaArtifactBridgeConfig || cfg;
      try {
        const iframes = doc.querySelectorAll("iframe");
        for (let i = 0; i < iframes.length; i++) {
          const iframe = iframes[i];
          if (!iframe.__bottegaBridgeLoadBound) {
            iframe.__bottegaBridgeLoadBound = true;
            iframe.addEventListener("load", () => {
              try {
                applyToWindow(iframe.contentWindow, win.__bottegaArtifactBridgeConfig || current);
              } catch {}
            });
          }
          try {
            if (iframe.contentWindow) {
              applyToWindow(iframe.contentWindow, current);
            }
          } catch {}
        }
      } catch {}
    }

    syncStyle();
    sweepDom();
    syncIframes();

    if (!win.__bottegaArtifactBridgeInstalled) {
      win.__bottegaArtifactBridgeInstalled = true;

      if (typeof win.fetch === "function") {
        const origFetch = win.fetch.bind(win);
        win.fetch = function bottegaWrappedFetch(input, init) {
          const current = win.__bottegaArtifactBridgeConfig;
          const url = requestUrlOf(input);
          if (current && SEND_API_RE.test(url)) {
            if (current.notifySendToAgent) {
              postToNative({ type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT)}, endpoint: url });
            }
            if (current.blockSendToAgent) {
              const payload = JSON.stringify({
                ok: false,
                blocked: true,
                reason: "mobile-collaboration-intercepted",
              });
              if (typeof win.Response === "function") {
                return Promise.resolve(
                  new win.Response(payload, {
                    status: 409,
                    headers: { "content-type": "application/json" },
                  }),
                );
              }
              return Promise.resolve({
                ok: false,
                status: 409,
                json: () => Promise.resolve({ ok: false, blocked: true }),
                text: () => Promise.resolve(payload),
              });
            }
          }
          return origFetch(input, init);
        };
      }

      doc.addEventListener(
        "click",
        (event) => {
          const current = win.__bottegaArtifactBridgeConfig;
          if (!current || !current.hideCanvasAskUi) return;
          const target = event.target;
          if (!target || typeof target.closest !== "function") return;
          const askEl = target.closest(
            '[data-bottega-ask-tool], [data-testid="doc-foot-ask"], [role="menuitem"]',
          );
          if (!askEl) return;
          if (
            askEl.getAttribute("role") === "menuitem" &&
            !ASK_LABEL_RE.test((askEl.textContent || "").trim())
          ) {
            return;
          }
          event.preventDefault();
          event.stopImmediatePropagation();
          if (current.origin === "space" || current.origin === "pinned") {
            postToNative({ type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT)} });
          }
        },
        true,
      );

      const startObserver = () => {
        syncStyle();
        sweepDom();
        syncIframes();
        if (typeof win.MutationObserver === "function" && doc.documentElement) {
          const observer = new win.MutationObserver(() => {
            syncStyle();
            sweepDom();
            syncIframes();
          });
          observer.observe(doc.documentElement, { childList: true, subtree: true });
        }
      };

      if (doc.readyState === "loading") {
        doc.addEventListener("DOMContentLoaded", startObserver, { once: true });
      } else {
        startObserver();
      }
    }
  }

  applyToWindow(globalThis, CFG);
})();`;
}

/**
 * [INPUT]: Open Artifact preview entry origin, resolved thread state, verified shell origin/token, and raw WebView bridge payloads.
 * [OUTPUT]: Pure WebView bridge configuration, cross-port shell/editor injected JS (with token-authenticated postMessage relay, feedback hold/replay, and Sheets refresh passthrough), and message parser.
 * [POS]: Bridges TunnelWebView Shell and sibling-port editor iframes with native mobile collaboration flows without exposing the native bridge to untrusted frames.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceArtifactThreadState } from "../space/spaceTypes";
import type { ArtifactPreviewEntryOrigin } from "./artifactCollaboration.logic";

export interface ArtifactWebViewBridgeConfig {
  readonly origin: ArtifactPreviewEntryOrigin;
  /** Hide canvas Ask Agent triggers, floating Ask cards, and inline Docs/Slides Ask inputs. */
  readonly hideCanvasAskUi: boolean;
  /** Block _api/{comments,agent,sheet}/send from hitting the host daemon immediately. */
  readonly blockSendToAgent: boolean;
  /** Hold blocked Space/pinned feedback requests in memory so native can replay them after thread adoption/reopen. */
  readonly holdSendToAgent: boolean;
  /** Forward _api/{comments,agent,sheet}/send attempts to native onSendToAgent(). */
  readonly notifySendToAgent: boolean;
  /** Verified artifact shell origin (`http://127.0.0.1:<shellPort>`) used for frame & postMessage verification. */
  readonly shellOrigin?: string | undefined;
  /** Per-session secret kept in script closure to authenticate Shell <-> cross-port editor postMessage relays. */
  readonly bridgeToken?: string | undefined;
}

export type ArtifactWebViewBridgeMessage =
  | { readonly type: "ask-agent" }
  | {
      readonly type: "send-to-agent";
      readonly endpoint?: string;
      readonly replayId?: string;
    };

export const ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT = "bottega:ask-agent";
export const ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT = "bottega:send-to-agent";

export function createArtifactBridgeToken(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export function resolveArtifactBridgeAllowedOrigin(
  url: string | null | undefined,
): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

export function resolveArtifactWebViewBridgeConfig(input: {
  readonly origin: ArtifactPreviewEntryOrigin | null;
  readonly threadState: SpaceArtifactThreadState;
  readonly shellOrigin?: string | undefined;
  readonly bridgeToken?: string | undefined;
}): ArtifactWebViewBridgeConfig | null {
  if (input.origin === null) return null;

  const shared = {
    ...(input.shellOrigin ? { shellOrigin: input.shellOrigin } : {}),
    ...(input.bridgeToken ? { bridgeToken: input.bridgeToken } : {}),
  };

  if (input.origin === "thread") {
    const isSettled = input.threadState === "settled";
    return {
      origin: "thread",
      hideCanvasAskUi: true,
      blockSendToAgent: isSettled,
      holdSendToAgent: false,
      notifySendToAgent: isSettled,
      ...shared,
    };
  }

  // Space / pinned sidebar / Home Dock: native top bar hosts the single unified "Ask agent" button.
  // Hide duplicate canvas Ask buttons & inline Ask inputs; hold Send to agent on non-active threads
  // so native can adopt/reopen a thread and replay the original feedback request once ready.
  const isActive = input.threadState === "active";
  return {
    origin: input.origin,
    hideCanvasAskUi: true,
    blockSendToAgent: !isActive,
    holdSendToAgent: !isActive,
    notifySendToAgent: true,
    ...shared,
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
      readonly replayId?: unknown;
    };
    if (parsed?.type === ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT) {
      return { type: "ask-agent" };
    }
    if (parsed?.type === ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT) {
      return {
        type: "send-to-agent",
        ...(typeof parsed.endpoint === "string" ? { endpoint: parsed.endpoint } : {}),
        ...(typeof parsed.replayId === "string" && parsed.replayId.length > 0
          ? { replayId: parsed.replayId }
          : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildResolveHeldArtifactRequestScript(
  replayId: string,
  action: "replay" | "discard",
  bridgeToken?: string,
): string {
  const idJson = JSON.stringify(replayId);
  const actionJson = JSON.stringify(action);
  const tokenJson = JSON.stringify(bridgeToken ?? "");
  return `(() => {
  try {
    const resolver = globalThis.__bottegaResolveHeldRequest;
    if (typeof resolver === "function") {
      resolver(${idJson}, ${actionJson}, ${tokenJson});
    }
  } catch {}
})();`;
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
 * Generates an idempotent JavaScript snippet injected at document-start into both the Open Artifact
 * Shell main frame and cross-port loopback editor iframes. Only the verified Shell main frame posts
 * to native; child editor iframes relay events and receive replay/config updates through
 * token-authenticated `window.postMessage`.
 */
export function buildArtifactWebViewBridgeScript(
  config: ArtifactWebViewBridgeConfig | null,
): string | null {
  if (!config) return null;
  const publicConfig = {
    origin: config.origin,
    hideCanvasAskUi: config.hideCanvasAskUi,
    blockSendToAgent: config.blockSendToAgent,
    holdSendToAgent: config.holdSendToAgent,
    notifySendToAgent: config.notifySendToAgent,
  };
  const serializedConfig = JSON.stringify(publicConfig);
  const serializedShellOrigin = JSON.stringify(config.shellOrigin ?? "");
  const serializedToken = JSON.stringify(config.bridgeToken ?? "");
  const serializedCss = JSON.stringify(HIDE_CANVAS_ASK_CSS);

  // oxlint-disable-next-line t3code/no-untranslated-copy -- injected WebView JavaScript source, not user-facing copy
  return `(() => {
  const CFG = ${serializedConfig};
  const SHELL_ORIGIN = ${serializedShellOrigin};
  const BRIDGE_TOKEN = ${serializedToken};
  const HIDE_CSS = ${serializedCss};
  const STYLE_ID = "__bottega-mobile-artifact-style";
  const SHELL_PATH_RE = /^\\/a\\/art_[0-9a-z]{10,40}\\/?$/;
  const EDITOR_MOUNT_RE =
    /^(\\/(docs|slides|sheets|design|data|whiteboard|motion|design-system)\\/[a-f0-9]{32})(?:\\/|$)/;
  const EDITOR_SEND_PATH_RE =
    /^(\\/(docs|slides|sheets|design|data|whiteboard|motion|design-system)\\/[a-f0-9]{32}\\/)(_api\\/(?:comments\\/send|agent\\/send|sheet\\/send))$/;
  const ASK_LABEL_RE = /^ask\\s+agent$/i;
  const INLINE_ASK_PLACEHOLDER_RE = /ask\\s+agent\\s+to\\s+write\\s+or\\s+edit/i;
  const STATE_SYMBOL = Symbol.for("__bottegaMobileArtifactBridgeState");

  function isLoopbackHost(host) {
    if (!host) return false;
    const lower = String(host).toLowerCase();
    return (
      lower === "127.0.0.1" ||
      lower === "localhost" ||
      lower === "::1" ||
      lower === "[::1]" ||
      lower === "t3lo.test" ||
      lower.endsWith(".t3lo.test")
    );
  }

  function effectivePort(url) {
    if (url.port) return url.port;
    return url.protocol === "https:" ? "443" : "80";
  }

  function parseHttpUrl(raw, base) {
    if (!raw) return null;
    try {
      const parsed = base ? new URL(raw, base) : new URL(raw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function matchesLoopbackOrigin(rawA, rawB) {
    const a = parseHttpUrl(rawA);
    const b = parseHttpUrl(rawB);
    if (!a || !b) return false;
    if (a.protocol !== b.protocol) return false;
    if (effectivePort(a) !== effectivePort(b)) return false;
    const hostA = a.hostname.toLowerCase();
    const hostB = b.hostname.toLowerCase();
    if (hostA === hostB) return true;
    return isLoopbackHost(hostA) && isLoopbackHost(hostB);
  }

  function isLoopbackEditorUrl(rawUrl, base) {
    const parsed = parseHttpUrl(rawUrl, base);
    if (!parsed || parsed.protocol !== "http:" || !parsed.port) return null;
    if (!isLoopbackHost(parsed.hostname)) return null;
    const match = EDITOR_MOUNT_RE.exec(parsed.pathname);
    if (!match) return null;
    return {
      url: parsed,
      origin: parsed.origin,
      mountPrefix: match[1] + "/",
      editorType: match[2],
    };
  }

  function isTopWindow(win) {
    try {
      return !win.top || win.top === win;
    } catch {
      return false;
    }
  }

  function isFrameAuthorized(win) {
    if (!SHELL_ORIGIN) return true;
    const href = win.location && win.location.href ? win.location.href : "";
    const top = isTopWindow(win);
    if (top) {
      const parsed = parseHttpUrl(href);
      if (!parsed) return false;
      return (
        matchesLoopbackOrigin(parsed.origin, SHELL_ORIGIN) && SHELL_PATH_RE.test(parsed.pathname)
      );
    }
    return isLoopbackEditorUrl(href) !== null;
  }

  function resolveTopShellTargetOrigin(win) {
    if (!SHELL_ORIGIN) {
      try {
        if (win.document && win.document.referrer) {
          const ref = parseHttpUrl(win.document.referrer);
          if (ref) return ref.origin;
        }
      } catch {}
      return "*";
    }
    try {
      if (win.document && win.document.referrer) {
        const ref = parseHttpUrl(win.document.referrer);
        if (ref && matchesLoopbackOrigin(ref.origin, SHELL_ORIGIN)) {
          return ref.origin;
        }
      }
    } catch {}
    const parsedShell = parseHttpUrl(SHELL_ORIGIN);
    const current = parseHttpUrl(win.location && win.location.href ? win.location.href : "");
    if (
      parsedShell &&
      current &&
      isLoopbackHost(parsedShell.hostname) &&
      isLoopbackHost(current.hostname)
    ) {
      const portPart = parsedShell.port ? ":" + parsedShell.port : "";
      return parsedShell.protocol + "//" + current.hostname + portPart;
    }
    return SHELL_ORIGIN;
  }

  function findVerifiedEditorIframes(doc, baseHref) {
    const results = [];
    if (!doc || typeof doc.querySelectorAll !== "function") return results;
    const iframes = doc.querySelectorAll("iframe");
    for (let i = 0; i < iframes.length; i++) {
      const iframe = iframes[i];
      const src = iframe.getAttribute("src") || iframe.src || "";
      const info = isLoopbackEditorUrl(src, baseHref);
      if (info) {
        results.push({ iframe, info });
      }
    }
    return results;
  }

  function postDirectlyToNative(win, payload) {
    try {
      const json = JSON.stringify(payload);
      const webkitHandler =
        win.webkit &&
        win.webkit.messageHandlers &&
        win.webkit.messageHandlers.bottegaBridge;
      if (webkitHandler && typeof webkitHandler.postMessage === "function") {
        webkitHandler.postMessage(json);
        return true;
      }
      const androidBridge = win.__bottegaBridge;
      if (androidBridge && typeof androidBridge.postMessage === "function") {
        androidBridge.postMessage(json);
        return true;
      }
    } catch {}
    return false;
  }

  function postBridgeEvent(win, token, payload) {
    if (isTopWindow(win)) {
      return postDirectlyToNative(win, payload);
    }
    try {
      if (win.top && typeof win.top.postMessage === "function") {
        win.top.postMessage(
          {
            __bottegaArtifactChildEvent: true,
            token,
            payload,
          },
          resolveTopShellTargetOrigin(win),
        );
        return true;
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

  function requestMethodOf(input, init) {
    try {
      const raw =
        (init && typeof init.method === "string" && init.method) ||
        (input && typeof input.method === "string" && input.method) ||
        "GET";
      return raw.toUpperCase();
    } catch {
      return "GET";
    }
  }

  function matchVerifiedFeedbackTarget(win, doc, rawUrl, method) {
    if (method !== "POST" || !rawUrl) return null;
    try {
      const base = win.location && win.location.href ? win.location.href : "http://127.0.0.1";
      const parsed = new URL(rawUrl, base);
      const match = EDITOR_SEND_PATH_RE.exec(parsed.pathname);
      if (!match) return null;
      const mountPrefix = match[1];
      const editorType = match[2];
      const action = match[3];
      if (action === "_api/sheet/send" && editorType !== "sheets") return null;

      const winOrigin =
        win.location && win.location.origin && win.location.origin !== "null"
          ? win.location.origin
          : null;
      if (winOrigin && parsed.origin === winOrigin) {
        return { editorType, action, url: parsed.href };
      }

      // Shell main frame may POST directly to its verified sibling-port editor iframe.
      if (isTopWindow(win)) {
        const editors = findVerifiedEditorIframes(doc, base);
        for (let i = 0; i < editors.length; i++) {
          const info = editors[i].info;
          if (
            matchesLoopbackOrigin(parsed.origin, info.origin) &&
            mountPrefix === info.mountPrefix
          ) {
            return { editorType, action, url: parsed.href };
          }
        }
      }

      if (!winOrigin) {
        return { editorType, action, url: parsed.href };
      }
      return null;
    } catch {
      return null;
    }
  }

  function isSheetConnectedTableRefresh(init) {
    try {
      const body = init && init.body;
      if (typeof body !== "string" || body.length === 0) return false;
      const parsed = JSON.parse(body);
      return Boolean(
        parsed && typeof parsed === "object" && parsed.kind === "refreshConnectedTable",
      );
    } catch {
      return false;
    }
  }

  function makeBlockedResponse(win) {
    const payload = JSON.stringify({
      ok: false,
      blocked: true,
      reason: "mobile-collaboration-intercepted",
    });
    if (typeof win.Response === "function") {
      return new win.Response(payload, {
        status: 409,
        headers: { "content-type": "application/json" },
      });
    }
    return {
      ok: false,
      status: 409,
      json: () => Promise.resolve({ ok: false, blocked: true }),
      text: () => Promise.resolve(payload),
    };
  }

  function applyToWindow(win, cfg) {
    if (!win || !isFrameAuthorized(win)) return;
    let doc;
    try {
      doc = win.document;
    } catch {
      return;
    }
    if (!doc) return;

    const existing = win[STATE_SYMBOL];
    const state = existing || {
      config: cfg,
      shellOrigin: SHELL_ORIGIN,
      heldRequests: new Map(),
      nextReplaySeq: 1,
      installed: false,
      emitEvent: (payload) => postBridgeEvent(win, BRIDGE_TOKEN, payload),
      verifyToken: (candidate) => !BRIDGE_TOKEN || candidate === BRIDGE_TOKEN,
      postToEditor: (iframe, origin, body) => {
        if (iframe.contentWindow && typeof iframe.contentWindow.postMessage === "function") {
          iframe.contentWindow.postMessage({ ...body, token: BRIDGE_TOKEN }, origin);
          return true;
        }
        return false;
      },
    };
    state.config = cfg;
    if (SHELL_ORIGIN) state.shellOrigin = SHELL_ORIGIN;
    if (BRIDGE_TOKEN) {
      state.emitEvent = (payload) => postBridgeEvent(win, BRIDGE_TOKEN, payload);
      state.verifyToken = (candidate) => candidate === BRIDGE_TOKEN;
      state.postToEditor = (iframe, origin, body) => {
        if (iframe.contentWindow && typeof iframe.contentWindow.postMessage === "function") {
          iframe.contentWindow.postMessage({ ...body, token: BRIDGE_TOKEN }, origin);
          return true;
        }
        return false;
      };
    }
    win[STATE_SYMBOL] = state;

    function syncStyle() {
      const root = doc.head || doc.documentElement;
      if (!root) return;
      let style = doc.getElementById(STYLE_ID);
      if (state.config.hideCanvasAskUi) {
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
      if (!state.config.hideCanvasAskUi) return;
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

    function pushConfigToVerifiedEditors() {
      if (!isTopWindow(win)) return;
      const baseHref = win.location && win.location.href ? win.location.href : "";
      const editors = findVerifiedEditorIframes(doc, baseHref);
      for (let i = 0; i < editors.length; i++) {
        const { iframe, info } = editors[i];
        if (!iframe.__bottegaBridgeLoadBound) {
          iframe.__bottegaBridgeLoadBound = true;
          iframe.addEventListener("load", () => {
            try {
              state.postToEditor(iframe, info.origin, {
                __bottegaArtifactConfigUpdate: true,
                config: state.config,
              });
            } catch {}
          });
        }
        try {
          state.postToEditor(iframe, info.origin, {
            __bottegaArtifactConfigUpdate: true,
            config: state.config,
          });
        } catch {}
      }
    }

    function resolveLocalHeldRequest(replayId, action) {
      const entry = state.heldRequests.get(replayId);
      if (!entry) return false;
      state.heldRequests.delete(replayId);
      if (action === "replay") {
        Promise.resolve(entry.origFetch(entry.input, entry.init)).then(
          entry.resolve,
          entry.reject,
        );
      } else {
        entry.resolve(makeBlockedResponse(win));
      }
      return true;
    }

    syncStyle();
    sweepDom();
    pushConfigToVerifiedEditors();

    if (!state.installed) {
      state.installed = true;

      if (isTopWindow(win)) {
        win.__bottegaResolveHeldRequest = function bottegaResolveHeldRequest(
          replayId,
          action,
          expectedToken,
        ) {
          if (!state.verifyToken(expectedToken)) return false;
          if (resolveLocalHeldRequest(replayId, action)) return true;
          const baseHref = win.location && win.location.href ? win.location.href : "";
          const editors = findVerifiedEditorIframes(doc, baseHref);
          let relayed = false;
          for (let i = 0; i < editors.length; i++) {
            const { iframe, info } = editors[i];
            try {
              if (
                state.postToEditor(iframe, info.origin, {
                  __bottegaArtifactResolveHeld: true,
                  replayId,
                  action,
                })
              ) {
                relayed = true;
              }
            } catch {}
          }
          return relayed;
        };

        win.addEventListener("message", (event) => {
          const data = event.data;
          if (!data || data.__bottegaArtifactChildEvent !== true) return;
          if (!state.verifyToken(data.token)) return;
          const baseHref = win.location && win.location.href ? win.location.href : "";
          const editors = findVerifiedEditorIframes(doc, baseHref);
          let verifiedSource = false;
          for (let i = 0; i < editors.length; i++) {
            const { iframe, info } = editors[i];
            if (
              iframe.contentWindow === event.source &&
              matchesLoopbackOrigin(event.origin, info.origin)
            ) {
              verifiedSource = true;
              break;
            }
          }
          if (!verifiedSource || !data.payload || typeof data.payload !== "object") return;
          postDirectlyToNative(win, data.payload);
        });
      } else {
        win.addEventListener("message", (event) => {
          const data = event.data;
          if (!data || typeof data !== "object") return;
          if (event.source !== win.top) return;
          if (state.shellOrigin && !matchesLoopbackOrigin(event.origin, state.shellOrigin)) return;
          if (!state.verifyToken(data.token)) return;
          if (data.__bottegaArtifactResolveHeld === true && typeof data.replayId === "string") {
            resolveLocalHeldRequest(
              data.replayId,
              data.action === "replay" ? "replay" : "discard",
            );
            return;
          }
          if (data.__bottegaArtifactConfigUpdate === true && data.config) {
            state.config = data.config;
            syncStyle();
            sweepDom();
          }
        });
      }

      if (typeof win.fetch === "function") {
        const origFetch = win.fetch.bind(win);
        win.fetch = function bottegaWrappedFetch(input, init) {
          const current = state.config;
          const rawUrl = requestUrlOf(input);
          const method = requestMethodOf(input, init);
          const target = current ? matchVerifiedFeedbackTarget(win, doc, rawUrl, method) : null;
          if (
            current &&
            target &&
            !(target.action === "_api/sheet/send" && isSheetConnectedTableRefresh(init))
          ) {
            if (current.blockSendToAgent && current.holdSendToAgent) {
              const replayId = "replay_" + Date.now() + "_" + state.nextReplaySeq++;
              const heldInput =
                input && typeof input.clone === "function" ? input.clone() : input;
              return new Promise((resolve, reject) => {
                state.heldRequests.set(replayId, {
                  input: heldInput,
                  init,
                  origFetch,
                  resolve,
                  reject,
                });
                const delivered = state.emitEvent({
                  type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT)},
                  endpoint: target.url,
                  replayId,
                });
                if (!delivered) {
                  state.heldRequests.delete(replayId);
                  resolve(makeBlockedResponse(win));
                }
              });
            }
            if (current.notifySendToAgent) {
              state.emitEvent({
                type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT)},
                endpoint: target.url,
              });
            }
            if (current.blockSendToAgent) {
              return Promise.resolve(makeBlockedResponse(win));
            }
          }
          return origFetch(input, init);
        };
      }

      doc.addEventListener(
        "click",
        (event) => {
          const current = state.config;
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
            state.emitEvent({
              type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT)},
            });
          }
        },
        true,
      );

      const startObserver = () => {
        syncStyle();
        sweepDom();
        pushConfigToVerifiedEditors();
        if (typeof win.MutationObserver === "function" && doc.documentElement) {
          const observer = new win.MutationObserver(() => {
            syncStyle();
            sweepDom();
            pushConfigToVerifiedEditors();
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

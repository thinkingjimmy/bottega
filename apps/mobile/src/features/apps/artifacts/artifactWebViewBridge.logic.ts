/**
 * [INPUT]: Open Artifact preview entry origin, resolved thread state, verified shell URL (origin + exact /a/art_... path), session-scoped token, and raw WebView bridge payloads.
 * [OUTPUT]: Pure WebView bridge configuration, cross-port shell/editor injected JS (with closure-private token authentication, feedback hold/replay, and Sheets refresh passthrough), session token cache, and message parser.
 * [POS]: Bridges TunnelWebView Shell and sibling-port editor iframes with native mobile collaboration flows without exposing the native bridge or relay token to untrusted frames or page scripts.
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
  /** Verified exact artifact shell path (`/a/art_<id>`) used to bind the bridge strictly to one artifact. */
  readonly shellPath?: string | undefined;
  /** Session-scoped secret kept strictly inside closure to authenticate Shell <-> cross-port editor postMessage relays. */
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

const SHELL_PATH_REGEX = /^\/a\/art_[0-9a-z]{10,40}$/;

/**
 * Keeps one bridge token per pooled native TunnelWebView `sessionKey` so maximizing or collapsing
 * a pane hands off the live Shell and already-loaded editor iframe with the exact same secret.
 */
const sessionBridgeTokens = new Map<string, string>();

export function createArtifactBridgeToken(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export function getOrCreateArtifactBridgeToken(sessionKey: string | undefined): string {
  if (!sessionKey) return createArtifactBridgeToken();
  const existing = sessionBridgeTokens.get(sessionKey);
  if (existing) return existing;
  const created = createArtifactBridgeToken();
  sessionBridgeTokens.set(sessionKey, created);
  return created;
}

export function clearArtifactBridgeToken(sessionKey: string | undefined): void {
  if (!sessionKey) return;
  sessionBridgeTokens.delete(sessionKey);
}

export function resolveArtifactBridgeAllowedTarget(
  url: string | null | undefined,
):
  | { readonly origin: string; readonly shellPath: string; readonly allowedUrl: string }
  | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    const normalizedPath =
      parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
        ? parsed.pathname.slice(0, -1)
        : parsed.pathname;
    if (!SHELL_PATH_REGEX.test(normalizedPath)) return undefined;
    return {
      origin: parsed.origin,
      shellPath: normalizedPath,
      allowedUrl: `${parsed.origin}${normalizedPath}`,
    };
  } catch {
    return undefined;
  }
}

export function resolveArtifactWebViewBridgeConfig(input: {
  readonly requireApproval?: boolean;
  readonly origin: ArtifactPreviewEntryOrigin | null;
  readonly threadState: SpaceArtifactThreadState;
  readonly shellOrigin?: string | undefined;
  readonly shellPath?: string | undefined;
  readonly bridgeToken?: string | undefined;
}): ArtifactWebViewBridgeConfig | null {
  if (input.origin === null) return null;

  const shared = {
    ...(input.shellOrigin ? { shellOrigin: input.shellOrigin } : {}),
    ...(input.shellPath ? { shellPath: input.shellPath } : {}),
    ...(input.bridgeToken ? { bridgeToken: input.bridgeToken } : {}),
  };

  if (input.origin === "thread") {
    const isSettled = input.threadState === "settled";
    return {
      origin: "thread",
      hideCanvasAskUi: true,
      blockSendToAgent: isSettled || !!input.requireApproval,
      holdSendToAgent: !isSettled && !!input.requireApproval,
      notifySendToAgent: isSettled || !!input.requireApproval,
      ...shared,
    };
  }

  // Space / pinned sidebar / Home Dock: native top bar hosts the single unified "Ask agent" button.
  // Hide duplicate canvas Ask buttons & inline Ask inputs; hold Send to agent on non-active threads
  // so native can adopt/reopen a thread and replay the original feedback request once ready.
  const isActive = input.threadState === "active" && !input.requireApproval;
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
  recipient?: string,
): string {
  const idJson = JSON.stringify(replayId);
  const actionJson = JSON.stringify(action);
  const tokenJson = JSON.stringify(bridgeToken ?? "");
  return `(() => {
  try {
    const resolver = globalThis.__bottegaResolveHeldRequest;
    if (typeof resolver === "function") {
      resolver(${idJson}, ${actionJson}, ${tokenJson}, ${JSON.stringify(recipient ?? "")});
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

export const ARTIFACT_EDITOR_READY = JSON.stringify({ type: "bottega:editor-ready" });

/**
 * Builds the idempotent document-start script for the verified Shell and sibling-port editor iframes.
 * Keeps the session token strictly closure-private so only the Shell main frame talks to native.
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
  const serializedShellPath = JSON.stringify(config.shellPath ?? "");
  const serializedToken = JSON.stringify(config.bridgeToken ?? "");
  const serializedCss = JSON.stringify(HIDE_CANVAS_ASK_CSS);

  // oxlint-disable-next-line t3code/no-untranslated-copy -- injected WebView JavaScript source, not user-facing copy
  return `(() => {
  const CFG = ${serializedConfig};
  const SHELL_ORIGIN = ${serializedShellOrigin};
  const SHELL_PATH = ${serializedShellPath};
  const BRIDGE_TOKEN = ${serializedToken};
  const HIDE_CSS = ${serializedCss};
  const STYLE_ID = "__bottega-mobile-artifact-style";
  const SHELL_PATH_RE = /^\\/a\\/art_[0-9a-z]{10,40}$/;
  const EDITOR_MOUNT_RE =
    /^(\\/(docs|slides|sheets|design|data|whiteboard|motion|design-system)\\/[a-f0-9]{32})(?:\\/|$)/;
  const EDITOR_SEND_PATH_RE =
    /^(\\/(docs|slides|sheets|design|data|whiteboard|motion|design-system)\\/[a-f0-9]{32}\\/)(_api\\/(?:comments\\/send|agent\\/send|sheet\\/send))$/;
  const ASK_LABEL_RE = /^ask\\s+agent$/i;
  const INLINE_ASK_PLACEHOLDER_RE = /ask\\s+agent\\s+to\\s+write\\s+or\\s+edit/i;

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

  function normalizeShellPath(pathname) {
    if (!pathname) return "";
    return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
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
    if (!SHELL_ORIGIN && !SHELL_PATH) return true;
    const href = win.location && win.location.href ? win.location.href : "";
    if (isTopWindow(win)) {
      const parsed = parseHttpUrl(href);
      if (!parsed) return false;
      if (SHELL_ORIGIN && !matchesLoopbackOrigin(parsed.origin, SHELL_ORIGIN)) return false;
      const normalized = normalizeShellPath(parsed.pathname);
      if (SHELL_PATH) return normalized === SHELL_PATH;
      return SHELL_PATH_RE.test(normalized);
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

  const win = globalThis;
  if (!win || !isFrameAuthorized(win)) return;
  let doc;
  try {
    doc = win.document;
  } catch {
    return;
  }
  if (!doc) return;

  // If the bridge is already installed in this frame, update config through the closure-private
  // token-gated updater instead of exposing mutable state on globalThis.
  if (typeof win.__bottegaUpdateBridgeConfig === "function") {
    win.__bottegaUpdateBridgeConfig(CFG, BRIDGE_TOKEN);
    return;
  }

  // All bridge state (config, token, heldRequests, relay helpers) stays strictly closure-private.
  let currentConfig = CFG;
  const sessionToken = BRIDGE_TOKEN;
  const heldRequests = new Map();
  let nextReplaySeq = 1;

  function tokenMatches(candidate) {
    return !sessionToken || candidate === sessionToken;
  }

  function postBridgeEvent(payload) {
    if (isTopWindow(win)) {
      return postDirectlyToNative(win, payload);
    }
    try {
      if (win.top && typeof win.top.postMessage === "function") {
        win.top.postMessage(
          {
            __bottegaArtifactChildEvent: true,
            token: sessionToken,
            payload,
          },
          resolveTopShellTargetOrigin(win),
        );
        return true;
      }
    } catch {}
    return false;
  }

  function postToEditorIframe(iframe, origin, body) {
    try {
      if (iframe.contentWindow && typeof iframe.contentWindow.postMessage === "function") {
        iframe.contentWindow.postMessage({ ...body, token: sessionToken }, origin);
        return true;
      }
    } catch {}
    return false;
  }

  function syncStyle() {
    const root = doc.head || doc.documentElement;
    if (!root) return;
    let style = doc.getElementById(STYLE_ID);
    if (currentConfig.hideCanvasAskUi) {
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
    if (!currentConfig.hideCanvasAskUi) return;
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
          postToEditorIframe(iframe, info.origin, {
            __bottegaArtifactConfigUpdate: true,
            config: currentConfig,
          });
        });
      }
      postToEditorIframe(iframe, info.origin, {
        __bottegaArtifactConfigUpdate: true,
        config: currentConfig,
      });
    }
  }

  function resolveLocalHeldRequest(replayId, action, recipient) {
    const entry = heldRequests.get(replayId);
    if (!entry) return false;
    heldRequests.delete(replayId);
    if (action === "replay") {
      const init = entry.init || {};
      const headers = new Headers(init.headers || entry.input.headers);
      if (recipient) headers.set("x-bottega-recipient", recipient);
      Promise.resolve(entry.origFetch(entry.input, recipient ? { ...init, headers } : entry.init)).then(entry.resolve, entry.reject);
    } else {
      entry.resolve(makeBlockedResponse(win));
    }
    return true;
  }

  function applyConfigUpdate(nextConfig, expectedToken) {
    if (!tokenMatches(expectedToken) || !nextConfig || typeof nextConfig !== "object") return false;
    currentConfig = nextConfig;
    syncStyle();
    sweepDom();
    pushConfigToVerifiedEditors();
    return true;
  }

  Object.defineProperty(win, "__bottegaUpdateBridgeConfig", {
    value: applyConfigUpdate,
    writable: false,
    configurable: true,
    enumerable: false,
  });

  if (isTopWindow(win)) {
    Object.defineProperty(win, "__bottegaResolveHeldRequest", {
      value: function bottegaResolveHeldRequest(replayId, action, expectedToken, recipient) {
        if (!tokenMatches(expectedToken)) return false;
        if (resolveLocalHeldRequest(replayId, action, recipient)) return true;
        const baseHref = win.location && win.location.href ? win.location.href : "";
        const editors = findVerifiedEditorIframes(doc, baseHref);
        let relayed = false;
        for (let i = 0; i < editors.length; i++) {
          const { iframe, info } = editors[i];
          if (
            postToEditorIframe(iframe, info.origin, {
              __bottegaArtifactResolveHeld: true,
              replayId,
              action,
              recipient,
            })
          ) {
            relayed = true;
          }
        }
        return relayed;
      },
      writable: false,
      configurable: true,
      enumerable: false,
    });

    win.addEventListener("message", (event) => {
      const data = event.data;
      if (!data || data.__bottegaArtifactChildEvent !== true) return;
      if (!tokenMatches(data.token)) return;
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
      if (SHELL_ORIGIN && !matchesLoopbackOrigin(event.origin, SHELL_ORIGIN)) return;
      if (!tokenMatches(data.token)) return;
      if (data.__bottegaArtifactResolveHeld === true && typeof data.replayId === "string") {
        resolveLocalHeldRequest(
          data.replayId,
          data.action === "replay" ? "replay" : "discard",
          data.recipient,
        );
        return;
      }
      if (data.__bottegaArtifactConfigUpdate === true && data.config) {
        applyConfigUpdate(data.config, data.token);
      }
    });
  }

  // "oa:frame-ready" precedes the editor's own reads. Parking there interrupts Android fetches.
  const editor = !isTopWindow(win) && isLoopbackEditorUrl(win.location.href);
  let observeRead = null;
  if (editor && win.MutationObserver && editor.editorType === "docs") {
    const check = () => {
      if (!doc.querySelector('.doc-editor [contenteditable="true"]')) return;
      observer.disconnect();
      postBridgeEvent({ type: "bottega:editor-ready" });
    };
    const observer = new win.MutationObserver(check);
    observer.observe(doc, { childList: true, subtree: true, attributes: true, attributeFilter: ["contenteditable"] });
    check();
  } else if (editor && win.setTimeout) {
    // Other editor types have no common DOM. Wait for the initial burst of reads to settle.
    let loaded = doc.readyState === "complete";
    let pending = 0;
    let timer;
    const check = () => {
      win.clearTimeout(timer);
      if (!loaded || pending || !observeRead) return;
      timer = win.setTimeout(() => {
        observeRead = null;
        postBridgeEvent({ type: "bottega:editor-ready" });
      }, 500);
    };
    observeRead = (request) => {
      pending++;
      check();
      const done = () => { pending--; check(); };
      request.then(done, done);
    };
    if (loaded) check();
    else win.addEventListener("load", () => { loaded = true; check(); }, { once: true });
  }

  if (typeof win.fetch === "function") {
    const origFetch = win.fetch.bind(win);
    win.fetch = function bottegaWrappedFetch(input, init) {
      const current = currentConfig;
      const rawUrl = requestUrlOf(input);
      const method = requestMethodOf(input, init);
      const target = current ? matchVerifiedFeedbackTarget(win, doc, rawUrl, method) : null;
      if (
        current &&
        target &&
        !(target.action === "_api/sheet/send" && isSheetConnectedTableRefresh(init))
      ) {
        if (current.blockSendToAgent && current.holdSendToAgent) {
          const replayId = "replay_" + Date.now() + "_" + nextReplaySeq++;
          const heldInput = input && typeof input.clone === "function" ? input.clone() : input;
          return new Promise((resolve, reject) => {
            heldRequests.set(replayId, {
              input: heldInput,
              init,
              origFetch,
              resolve,
              reject,
            });
            const delivered = postBridgeEvent({
              type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT)},
              endpoint: target.url,
              replayId,
            });
            if (!delivered) {
              heldRequests.delete(replayId);
              resolve(makeBlockedResponse(win));
            }
          });
        }
        if (current.notifySendToAgent) {
          postBridgeEvent({
            type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_SEND_TO_AGENT)},
            endpoint: target.url,
          });
        }
        if (current.blockSendToAgent) {
          return Promise.resolve(makeBlockedResponse(win));
        }
      }
      const request = origFetch(input, init);
      if (observeRead) observeRead(request);
      return request;
    };
  }

  doc.addEventListener(
    "click",
    (event) => {
      const current = currentConfig;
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
        postBridgeEvent({
          type: ${JSON.stringify(ARTIFACT_BRIDGE_MESSAGE_ASK_AGENT)},
        });
      }
    },
    true,
  );

  syncStyle();
  sweepDom();
  pushConfigToVerifiedEditors();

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
})();`;
}

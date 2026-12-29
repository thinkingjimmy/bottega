/**
 * [INPUT]: Desktop preview webContents and a typed Open Artifact bridge configuration.
 * [OUTPUT]: Authenticated loopback-only frame controller covering the Shell frame and direct child editor iframes with durable request replay.
 * [POS]: Ensures Electron Desktop webviews enforce Thread/Space Ask agent and comment-send rules without trusting guest console output.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Uses constant-time token comparison and CSPRNG tokens in Electron main process.
import * as NodeCrypto from "node:crypto";
import { isOpenArtifactTypeId, OpenArtifactId } from "@t3tools/contracts/bottega";
import type {
  DesktopPreviewArtifactBridgeConfig,
  DesktopPreviewArtifactBridgeEvent,
  DesktopPreviewSpaceToolbarDragRegion,
} from "@t3tools/contracts/ipc";
import { buildSpaceArtifactToolbarRuntimeHelper } from "@t3tools/shared/bottega/spaceArtifactToolbarScript";
import type { IpcMainEvent, WebContents, WebFrameMain } from "electron";
import * as Schema from "effect/Schema";
import { PREVIEW_ARTIFACT_BRIDGE_EVENT_CHANNEL } from "../ipc/channels.ts";
import { ARTIFACT_BRIDGE_EVENT_CHANNEL } from "./GuestProtocol.ts";

const isArtifactId = Schema.is(OpenArtifactId);
const editorMountPath = /^\/([a-z-]+)\/[a-f0-9]{32}\//;

interface TabBridgeState {
  config: DesktopPreviewArtifactBridgeConfig;
  readonly token: string;
}

function isLoopbackHttpUrl(rawUrl: string): URL | null {
  const parsed = URL.parse(rawUrl);
  if (!parsed || parsed.protocol !== "http:" || !parsed.port) return null;
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") return null;
  return parsed;
}

export function isShellArtifactFrameUrl(
  rawUrl: string,
  expectedArtifactId?: string | null,
  expectedShellOrigin?: string | null,
): boolean {
  const parsed = isLoopbackHttpUrl(rawUrl);
  if (!parsed || !parsed.pathname.startsWith("/a/")) return false;
  if (expectedShellOrigin && parsed.origin !== expectedShellOrigin) return false;
  const id = parsed.pathname.slice("/a/".length);
  if (!isArtifactId(id)) return false;
  if (expectedArtifactId && id !== expectedArtifactId) return false;
  return true;
}

export function isDirectEditorFrameUrl(rawUrl: string): boolean {
  const parsed = isLoopbackHttpUrl(rawUrl);
  if (!parsed) return false;
  const match = editorMountPath.exec(parsed.pathname);
  const type = match?.[1];
  return type !== undefined && isOpenArtifactTypeId(type);
}

export function isLoopbackArtifactFrameUrl(rawUrl: string): boolean {
  return isShellArtifactFrameUrl(rawUrl) || isDirectEditorFrameUrl(rawUrl);
}

function selectAuthorizedFrames(
  wc: WebContents,
  config: DesktopPreviewArtifactBridgeConfig,
): { readonly shellOrigin: string; readonly frames: ReadonlyArray<WebFrameMain> } | null {
  if (wc.isDestroyed()) return null;
  const mainFrame = wc.mainFrame;
  if (!mainFrame || mainFrame.isDestroyed?.()) return null;
  // Require the main frame to match the registered daemon Shell origin.
  if (
    !config.shellOrigin ||
    !isShellArtifactFrameUrl(mainFrame.url, config.artifactId, config.shellOrigin)
  ) {
    return null;
  }
  const shellOrigin = new URL(mainFrame.url).origin;
  const frames: WebFrameMain[] = [mainFrame];
  const directChildren = Array.isArray(mainFrame.frames) ? mainFrame.frames : [];
  for (const child of directChildren) {
    if (!child || child.isDestroyed?.()) continue;
    if (isDirectEditorFrameUrl(child.url)) {
      frames.push(child);
    }
  }
  return { shellOrigin, frames };
}

function tokensEqual(actual: string, expected: string): boolean {
  const actualBuf = Buffer.from(actual);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length) return false;
  return NodeCrypto.timingSafeEqual(actualBuf, expectedBuf);
}

function buildDesktopArtifactFrameScript(
  config: DesktopPreviewArtifactBridgeConfig,
  auth: { readonly token: string; readonly shellOrigin: string },
): string {
  return `(() => {
    const mode = ${JSON.stringify(config.mode)};
    const artifactId = ${JSON.stringify(config.artifactId)};
    const threadState = ${JSON.stringify(config.threadState)};
    const spaceToolbar = ${config.spaceToolbar === undefined ? "undefined" : JSON.stringify(config.spaceToolbar)};
    const bridgeToken = ${JSON.stringify(auth.token)};
    const shellOrigin = ${JSON.stringify(auth.shellOrigin)};
    // Keep one stable per-frame bridge state so config updates preserve pendingRequests,
    // while keeping bridgeToken strictly inside closures (never stored on globalThis or sharedState).
    const stateSymbol = Symbol.for("__bottegaArtifactBridgeState");
    const existing = globalThis[stateSymbol];
    const sharedState = existing || {
      config: { mode, artifactId, threadState, spaceToolbar },
      shellOrigin,
      pendingRequests: new Map(),
      observer: null,
      fetchWrapped: false,
      askListenerBound: false,
      emitHostEvent: () => {},
      resolveRequest: null,
    };
    sharedState.config = { mode, artifactId, threadState, spaceToolbar };
    sharedState.shellOrigin = shellOrigin;
    sharedState.emitHostEvent = (kind, resolvedId, replayId, dragRegion, hovered) => {
      try {
        const targetWindow = window.top || window;
        targetWindow.postMessage(
          {
            __bottegaArtifactBridgeEvent: true,
            token: bridgeToken,
            kind,
            artifactId: resolvedId || null,
            ...(replayId ? { replayId } : {}),
            ...(dragRegion !== undefined ? { dragRegion } : {}),
            ...(typeof hovered === "boolean" ? { hovered } : {}),
          },
          sharedState.shellOrigin,
        );
      } catch {}
    };
    globalThis[stateSymbol] = sharedState;

    const askLabelRe = /^(?:ask\\s+agent|询问\\s*agent|问\\s*agent)$/i;
    const isAskButton = (el) => {
      if (!(el instanceof Element)) return false;
      const target = el.closest('button, [role="button"], [role="menuitem"]');
      if (!target) return false;
      if (
        target.hasAttribute("data-bottega-ask-tool") ||
        target.getAttribute("data-testid") === "doc-foot-ask"
      ) {
        return true;
      }
      const aria = (target.getAttribute("aria-label") || "").trim();
      const text = (target.textContent || "").trim();
      return askLabelRe.test(aria) || askLabelRe.test(text);
    };
    const hideInlineAsk = (root) => {
      if (!(root instanceof Element || root instanceof Document)) return;
      if (
        root instanceof Element &&
        root.matches('[data-testid="ask-dock"], [data-bottega-ask]')
      ) {
        root.setAttribute("data-bottega-hidden-inline-ask", "");
      }
      const docks = root.querySelectorAll('[data-testid="ask-dock"], [data-bottega-ask]');
      for (const dock of docks) dock.setAttribute("data-bottega-hidden-inline-ask", "");
      const inputs = [];
      if (
        root instanceof Element &&
        root.matches("input[placeholder], textarea[placeholder]")
      ) {
        inputs.push(root);
      }
      for (const input of root.querySelectorAll("input[placeholder], textarea[placeholder]")) {
        inputs.push(input);
      }
      for (const input of inputs) {
        const placeholder = (input.getAttribute("placeholder") || "").trim();
        if (/^ask\\s+agent\\b/i.test(placeholder)) {
          const container =
            input.closest('[data-testid="ask-dock"]') ||
            input.closest("form") ||
            input.parentElement?.parentElement;
          if (container instanceof HTMLElement) {
            container.setAttribute("data-bottega-hidden-inline-ask", "");
          }
        }
      }
    };
    const hideAskButtons = (root) => {
      if (!(root instanceof Element || root instanceof Document)) return;
      if (root instanceof Element && isAskButton(root)) {
        root.setAttribute("data-bottega-hidden-ask", "");
      }
      const controls = root.querySelectorAll('button, [role="button"], [role="menuitem"]');
      for (const control of controls) {
        if (isAskButton(control)) control.setAttribute("data-bottega-hidden-ask", "");
      }
    };
    const styleHost = document.head || document.documentElement;
    if (styleHost) {
      let style = document.querySelector("style[data-bottega-artifact-bridge-style]");
      if (!style) {
        style = document.createElement("style");
        style.setAttribute("data-bottega-artifact-bridge-style", "");
        styleHost.appendChild(style);
      }
      style.textContent =
        mode === "thread"
          ? '[data-bottega-ask-tool], [data-bottega-ask], [data-testid="ask-dock"], [data-testid="doc-foot-ask"], [data-bottega-hidden-ask], [data-bottega-hidden-inline-ask] { display: none !important; }'
          : '[data-bottega-ask], [data-testid="ask-dock"], [data-bottega-hidden-inline-ask] { display: none !important; }';
    }
    ${buildSpaceArtifactToolbarRuntimeHelper()}
    const spaceToolbarController = window === window.top ? ensureSpaceToolbarController() : null;
    if (spaceToolbarController && typeof spaceToolbarController.setDragRegionListener === "function") {
      if (sharedState.config.mode === "space") {
        spaceToolbarController.setDragRegionListener((dragRegion) => {
          const cfg = sharedState.config;
          const resolvedId =
            cfg.artifactId ||
            (location.pathname.startsWith("/a/") ? location.pathname.slice("/a/".length) : "");
          if (resolvedId) {
            sharedState.emitHostEvent("space_toolbar_drag_region", resolvedId, undefined, dragRegion);
          }
        });
      } else {
        spaceToolbarController.setDragRegionListener(null);
      }
    }
    if (spaceToolbarController && typeof spaceToolbarController.setHeaderHoverListener === "function") {
      if (sharedState.config.mode === "thread") {
        spaceToolbarController.setHeaderHoverListener((hovered) => {
          const cfg = sharedState.config;
          const resolvedId =
            cfg.artifactId ||
            (location.pathname.startsWith("/a/")
              ? location.pathname.slice("/a/".length).split("/")[0] || ""
              : "");
          sharedState.emitHostEvent("thread_header_hover", resolvedId, undefined, undefined, hovered);
        });
      } else {
        spaceToolbarController.setHeaderHoverListener(null);
      }
    }
    const syncSpaceToolbar = (configChanged) => {
      if (!spaceToolbarController) return;
      const cfg = sharedState.config;
      if (cfg.spaceToolbar === undefined) {
        if (!configChanged) spaceToolbarController.reapply();
        return;
      }
      const resolvedId =
        cfg.artifactId ||
        (location.pathname.startsWith("/a/") ? location.pathname.slice("/a/".length) : "");
      if (configChanged) {
        const effectiveToolbar =
          cfg.spaceToolbar && cfg.mode === "thread"
            ? { ...cfg.spaceToolbar, showBack: false, showMore: false }
            : cfg.mode === "space"
              ? cfg.spaceToolbar
              : null;
        spaceToolbarController.sync(
          effectiveToolbar,
          (action) => {
            if ((cfg.mode === "space" || action === "card_close") && resolvedId) {
              sharedState.emitHostEvent(action, resolvedId);
            }
          },
          "desktop",
        );
      } else {
        spaceToolbarController.reapply();
      }
    };
    const applyDomRules = (root) => {
      hideInlineAsk(root);
      if (sharedState.config.mode === "thread") hideAskButtons(root);
      syncSpaceToolbar(false);
    };
    applyDomRules(document);
    syncSpaceToolbar(true);
    if (
      spaceToolbarController &&
      typeof spaceToolbarController.setLifecycleListener === "function"
    ) {
      if (sharedState.config.mode === "space") {
        spaceToolbarController.setLifecycleListener("desktop", (status) => {
          const cfg = sharedState.config;
          const resolvedId =
            cfg.artifactId ||
            (location.pathname.startsWith("/a/") ? location.pathname.slice("/a/".length) : "");
          if (resolvedId) {
            sharedState.emitHostEvent(
              status === "error" ? "space_toolbar_error" : "space_toolbar_ready",
              resolvedId,
            );
          }
        });
      } else {
        spaceToolbarController.setLifecycleListener("desktop", null);
      }
    }
    if (!sharedState.observer && document.body) {
      sharedState.observer = new MutationObserver((records) => {
        let shouldReapplyToolbar = false;
        for (const record of records) {
          if (record.type === "attributes") {
            if (
              record.target instanceof Element &&
              (record.target.id === "oa-preboot" || record.target.id === "oa-preboot-error")
            ) {
              shouldReapplyToolbar = true;
            }
            continue;
          }
          for (const added of record.addedNodes) {
            if (
              added instanceof Element &&
              !added.hasAttribute("data-bottega-space-back-wrap") &&
              !added.hasAttribute("data-bottega-space-more-wrap") &&
              !added.hasAttribute("data-bottega-space-more-menu")
            ) {
              applyDomRules(added);
            }
          }
          for (const removed of record.removedNodes) {
            if (removed instanceof Element && removed.id === "oa-preboot") {
              shouldReapplyToolbar = true;
            }
          }
        }
        if (shouldReapplyToolbar) {
          syncSpaceToolbar(false);
        }
      });
      sharedState.observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "style"],
      });
    }
    const prunePending = () => {
      const now = Date.now();
      for (const [id, entry] of sharedState.pendingRequests) {
        if (now - entry.createdAt > 600000) {
          sharedState.pendingRequests.delete(id);
          entry.discard();
        }
      }
    };
    sharedState.resolveRequest = (replayId, action, expectedToken) => {
      if (expectedToken !== bridgeToken) return false;
      const entry = sharedState.pendingRequests.get(replayId);
      if (!entry) return false;
      sharedState.pendingRequests.delete(replayId);
      if (action === "replay") {
        entry.replay();
      } else {
        entry.discard();
      }
      return true;
    };
    if (!sharedState.fetchWrapped && typeof window.fetch === "function") {
      sharedState.fetchWrapped = true;
      const origFetch = window.fetch.bind(window);
      const sendPathRe = /(?:\\/api\\/open-artifacts?\\.artifacts\\.ask|\\/_api\\/(?:agent|comments)\\/send)(?:\\?|$)/;
      window.fetch = (input, init) => {
        const cfg = sharedState.config;
        const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
        const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (cfg && method === "POST" && sendPathRe.test(rawUrl)) {
          const resolvedId =
            cfg.artifactId ||
            (location.pathname.startsWith("/a/") ? location.pathname.slice("/a/".length) : "");
          if (cfg.mode === "thread") {
            if (cfg.threadState === "settled" || cfg.threadState === "archived") {
              if (cfg.threadState === "settled") {
                sharedState.emitHostEvent("settled_send_blocked", resolvedId);
              }
              return Promise.resolve(
                new Response(
                  JSON.stringify({
                    code: cfg.threadState === "settled" ? "thread_settled" : "thread_archived",
                  }),
                  { status: 409, headers: { "content-type": "application/json" } },
                ),
              );
            }
            return origFetch(input, init).then((response) => {
              if (response.status === 409) {
                response
                  .clone()
                  .json()
                  .then((body) => {
                    if (body && body.code === "thread_settled") {
                      sharedState.emitHostEvent("settled_send_blocked", resolvedId);
                    }
                  })
                  .catch(() => {});
              }
              return response;
            });
          }
          if (cfg.threadState === "active") {
            return origFetch(input, init).then((response) => {
              if (response.ok && resolvedId) {
                sharedState.emitHostEvent("comment_sent", resolvedId);
              }
              return response;
            });
          }
          if (resolvedId) {
            prunePending();
            const replayId =
              typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : String(Date.now()) + "-" + String(Math.random()).slice(2);
            const requestClone = input instanceof Request ? input.clone() : input;
            return new Promise((resolveResponse, rejectResponse) => {
              sharedState.pendingRequests.set(replayId, {
                createdAt: Date.now(),
                replay: () => {
                  origFetch(requestClone, init).then(
                    (response) => {
                      if (response.ok) {
                        sharedState.emitHostEvent("comment_sent", resolvedId);
                      }
                      resolveResponse(response);
                    },
                    rejectResponse,
                  );
                },
                discard: () => {
                  resolveResponse(
                    new Response(JSON.stringify({ code: "needs_chat_resolution" }), {
                      status: 409,
                      headers: { "content-type": "application/json" },
                    }),
                  );
                },
              });
              sharedState.emitHostEvent("comment_needs_chat", resolvedId, replayId);
            });
          }
          return Promise.resolve(
            new Response(JSON.stringify({ code: "needs_chat_resolution" }), {
              status: 409,
              headers: { "content-type": "application/json" },
            }),
          );
        }
        return origFetch(input, init);
      };
    }
    if (!sharedState.askListenerBound) {
      sharedState.askListenerBound = true;
      document.addEventListener(
        "click",
        (event) => {
          const cfg = sharedState.config;
          if (!cfg || cfg.mode !== "space") return;
          const target = event.target;
          if (!(target instanceof Element) || !isAskButton(target)) return;
          event.preventDefault();
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === "function") {
            event.stopImmediatePropagation();
          }
          const resolvedId =
            cfg.artifactId ||
            (location.pathname.startsWith("/a/") ? location.pathname.slice("/a/".length) : "");
          if (resolvedId) {
            sharedState.emitHostEvent("ask_agent", resolvedId);
          }
        },
        true,
      );
    }
  })();`;
}

function buildResolveRequestScript(
  replayId: string,
  action: "replay" | "discard",
  token: string,
): string {
  return `(() => {
    const shared = globalThis[Symbol.for("__bottegaArtifactBridgeState")];
    if (!shared || typeof shared.resolveRequest !== "function") return false;
    return shared.resolveRequest(${JSON.stringify(replayId)}, ${JSON.stringify(action)}, ${JSON.stringify(token)});
  })();`;
}

export function applyDesktopArtifactBridgeToWebContents(
  wc: WebContents,
  config: DesktopPreviewArtifactBridgeConfig,
  token: string,
): void {
  const selection = selectAuthorizedFrames(wc, config);
  if (!selection) return;
  const script = buildDesktopArtifactFrameScript(config, {
    token,
    shellOrigin: selection.shellOrigin,
  });
  for (const frame of selection.frames) {
    void frame.executeJavaScript(script, false).catch(() => {});
  }
}

function parseDragRegion(raw: unknown): DesktopPreviewSpaceToolbarDragRegion | null | undefined {
  if (raw === null) return null;
  if (typeof raw !== "object" || raw === undefined) return undefined;
  const candidate = raw as Record<string, unknown>;
  const leftRatio = candidate.leftRatio;
  const widthRatio = candidate.widthRatio;
  if (
    typeof leftRatio !== "number" ||
    !Number.isFinite(leftRatio) ||
    typeof widthRatio !== "number" ||
    !Number.isFinite(widthRatio)
  ) {
    return undefined;
  }
  if (leftRatio < 0 || leftRatio > 1 || widthRatio <= 0 || widthRatio > 1) {
    return undefined;
  }
  if (leftRatio + widthRatio > 1.001) {
    return undefined;
  }
  return {
    leftRatio,
    widthRatio: Math.min(widthRatio, 1 - leftRatio),
  };
}

function parseBridgeEventPayload(raw: unknown): {
  readonly token: string;
  readonly kind: DesktopPreviewArtifactBridgeEvent["kind"];
  readonly artifactId: string | null;
  readonly replayId?: string | undefined;
  readonly dragRegion?: DesktopPreviewSpaceToolbarDragRegion | null | undefined;
  readonly hovered?: boolean | undefined;
} | null {
  if (typeof raw !== "object" || raw === null) return null;
  const candidate = raw as Record<string, unknown>;
  if (candidate.__bottegaArtifactBridgeEvent !== true) return null;
  if (typeof candidate.token !== "string" || candidate.token.length < 16) return null;
  const kind = candidate.kind;
  if (
    kind !== "ask_agent" &&
    kind !== "comment_sent" &&
    kind !== "comment_needs_chat" &&
    kind !== "settled_send_blocked" &&
    kind !== "space_back" &&
    kind !== "space_toggle_pin" &&
    kind !== "space_move_to_folder" &&
    kind !== "space_rename" &&
    kind !== "space_delete" &&
    kind !== "card_close" &&
    kind !== "space_toolbar_drag_region" &&
    kind !== "thread_header_hover" &&
    kind !== "space_toolbar_ready" &&
    kind !== "space_toolbar_error"
  ) {
    return null;
  }
  const dragRegion =
    kind === "space_toolbar_drag_region" ? parseDragRegion(candidate.dragRegion) : undefined;
  if (kind === "space_toolbar_drag_region" && dragRegion === undefined) {
    return null;
  }
  const hovered =
    kind === "thread_header_hover"
      ? typeof candidate.hovered === "boolean"
        ? candidate.hovered
        : undefined
      : undefined;
  if (kind === "thread_header_hover" && hovered === undefined) {
    return null;
  }
  const artifactId =
    candidate.artifactId === null || candidate.artifactId === undefined
      ? null
      : typeof candidate.artifactId === "string" && isArtifactId(candidate.artifactId)
        ? candidate.artifactId
        : null;
  const replayId =
    typeof candidate.replayId === "string" &&
    candidate.replayId.length > 0 &&
    candidate.replayId.length <= 128
      ? candidate.replayId
      : undefined;
  return {
    token: candidate.token,
    kind,
    artifactId,
    ...(replayId !== undefined ? { replayId } : {}),
    ...(dragRegion !== undefined ? { dragRegion } : {}),
    ...(hovered !== undefined ? { hovered } : {}),
  };
}

export function createDesktopArtifactBridgeController() {
  const states = new Map<string, TabBridgeState>();

  const applyToTab = (tabId: string, wc: WebContents): void => {
    const state = states.get(tabId);
    if (!state) return;
    applyDesktopArtifactBridgeToWebContents(wc, state.config, state.token);
  };

  return {
    attachGuest(tabId: string, wc: WebContents): () => void {
      const onFrameLoad = () => applyToTab(tabId, wc);
      const onBridgeEvent = (event: IpcMainEvent, rawPayload: unknown) => {
        if (wc.isDestroyed()) return;
        // Only the main frame's isolated preload may report bridge events.
        if (event.senderFrame !== wc.mainFrame) return;
        const state = states.get(tabId);
        if (!state) return;
        if (
          !state.config.shellOrigin ||
          !isShellArtifactFrameUrl(
            wc.mainFrame.url,
            state.config.artifactId,
            state.config.shellOrigin,
          )
        ) {
          return;
        }
        const parsed = parseBridgeEventPayload(rawPayload);
        if (!parsed || !tokensEqual(parsed.token, state.token)) return;
        if (parsed.kind === "card_close") {
          const toolbar = state.config.spaceToolbar;
          if (!toolbar || !toolbar.labels.closeCard) return;
        } else if (
          parsed.kind === "space_back" ||
          parsed.kind === "space_toggle_pin" ||
          parsed.kind === "space_move_to_folder" ||
          parsed.kind === "space_rename" ||
          parsed.kind === "space_delete"
        ) {
          const toolbar = state.config.mode === "space" ? state.config.spaceToolbar : null;
          if (!toolbar) return;
          if (parsed.kind === "space_back" ? !toolbar.showBack : !toolbar.showMore) return;
        } else if (parsed.kind === "thread_header_hover") {
          if (state.config.mode !== "thread") return;
        } else if (
          parsed.kind === "space_toolbar_drag_region" ||
          parsed.kind === "space_toolbar_ready" ||
          parsed.kind === "space_toolbar_error"
        ) {
          if (state.config.mode !== "space") return;
        }
        if (
          state.config.artifactId &&
          parsed.artifactId !== null &&
          parsed.artifactId !== state.config.artifactId
        ) {
          return;
        }
        const host = wc.hostWebContents;
        if (!host || host.isDestroyed()) return;
        const outbound: DesktopPreviewArtifactBridgeEvent = {
          tabId,
          kind: parsed.kind,
          artifactId: state.config.artifactId ?? parsed.artifactId,
          ...(parsed.replayId !== undefined ? { replayId: parsed.replayId } : {}),
          ...(parsed.dragRegion !== undefined ? { dragRegion: parsed.dragRegion } : {}),
          ...(parsed.hovered !== undefined ? { hovered: parsed.hovered } : {}),
        };
        host.send(PREVIEW_ARTIFACT_BRIDGE_EVENT_CHANNEL, outbound);
      };

      wc.on("dom-ready", onFrameLoad);
      wc.on("did-frame-finish-load", onFrameLoad);
      wc.ipc.on(ARTIFACT_BRIDGE_EVENT_CHANNEL, onBridgeEvent);
      applyToTab(tabId, wc);

      return () => {
        wc.off("dom-ready", onFrameLoad);
        wc.off("did-frame-finish-load", onFrameLoad);
        wc.ipc.off(ARTIFACT_BRIDGE_EVENT_CHANNEL, onBridgeEvent);
      };
    },

    setConfig(
      tabId: string,
      bridge: DesktopPreviewArtifactBridgeConfig | null,
      wc: WebContents | undefined,
    ): void {
      if (bridge === null) {
        states.delete(tabId);
        return;
      }
      const existing = states.get(tabId);
      const next: TabBridgeState = existing
        ? { config: bridge, token: existing.token }
        : { config: bridge, token: NodeCrypto.randomBytes(32).toString("hex") };
      states.set(tabId, next);
      if (wc && !wc.isDestroyed()) {
        applyDesktopArtifactBridgeToWebContents(wc, next.config, next.token);
      }
    },

    resolveRequest(
      tabId: string,
      replayId: string,
      action: "replay" | "discard",
      wc: WebContents | undefined,
    ): void {
      const state = states.get(tabId);
      if (!state || !wc || wc.isDestroyed()) return;
      const selection = selectAuthorizedFrames(wc, state.config);
      if (!selection) return;
      const script = buildResolveRequestScript(replayId, action, state.token);
      for (const frame of selection.frames) {
        void frame.executeJavaScript(script, false).catch(() => {});
      }
    },

    closeTab(tabId: string): void {
      states.delete(tabId);
    },
  };
}

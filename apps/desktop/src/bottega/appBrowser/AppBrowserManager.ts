/**
 * [INPUT]: Electron WebContents/BrowserWindow instances, shared BrowserSession partitions, and validated AppBrowserManifest declarations.
 * [OUTPUT]: Isolated App-owned Browser View session manager (primary + non-observable detail webviews), generation-gated card observation and local preview access, and shared-profile OAuth sign-in helper window.
 * [POS]: Separate from PreviewManager tabs; never registers virtual threads or exposes App webviews to preview_* automation tools.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DesktopEnvironment } from "../../app/DesktopEnvironment.ts";
import { createPreviewStore } from "./PreviewStore.ts";
import {
  APP_BROWSER_MAX_SNAPSHOT_BYTES,
  matchBrowserPathTemplate,
  normalizeBrowserPathname,
  type AppBrowserManifest,
  type AppBrowserInteraction,
  type AppBrowserObserveEvent,
  type AppBrowserResetReason,
} from "@t3tools/contracts/bottega";
import type {
  DesktopAppBrowserExternalLinkEvent,
  DesktopAppBrowserNavState,
} from "@t3tools/contracts/ipc";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { BrowserWindow, ipcMain, webContents, type IpcMainEvent, type WebContents } from "electron";
import {
  DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL,
  DESKTOP_APP_BROWSER_NAV_STATE_CHANNEL,
  DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL,
  DESKTOP_APP_BROWSER_SIGN_IN_CLOSED_CHANNEL,
} from "../../ipc/channels.ts";
import {
  APP_BROWSER_CACHE_THUMBNAIL_CHANNEL,
  APP_BROWSER_OBSERVE_CONFIG_CHANNEL,
  APP_BROWSER_OBSERVE_EVENT_CHANNEL,
} from "../../preview/GuestProtocol.ts";
import { GUEST_NAVIGATION, isXPost, type NavigationConfig } from "./GuestNavigation.ts";
import type { AppBrowserPreloadObserveConfig } from "./AppBrowserPreload.ts";

const TEXT_ENCODER = new TextEncoder();

export interface AppBrowserWebContentsLike {
  readonly id: number;
  isDestroyed(): boolean;
  getURL(): string;
  isLoadingMainFrame(): boolean;
  readonly navigationHistory: {
    canGoBack(): boolean;
    canGoForward(): boolean;
    goBack(): void;
    goForward(): void;
  };
  loadURL(url: string): Promise<void>;
  reload(): void;
  send(channel: string, ...args: unknown[]): void;
  setAudioMuted?(muted: boolean): void;
  setWindowOpenHandler(
    handler: (details: { readonly url: string }) => { readonly action: "deny" },
  ): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  once(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface AppBrowserWindowLike {
  isDestroyed(): boolean;
  isFocused(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface AppBrowserObserveFlags {
  readonly granted: boolean;
  readonly paused: boolean;
  readonly contentVisible: boolean;
  readonly hostOnline: boolean;
  readonly subscribed: boolean;
}

interface BoundGuest {
  readonly webContentsId: number;
  readonly contents: AppBrowserWebContentsLike;
  readonly disposeListeners: () => void;
}

interface AppBrowserSessionRecord {
  readonly sessionId: string;
  readonly ownerWebContentsId: number;
  readonly ownerContents: AppBrowserWebContentsLike;
  readonly environmentId: string;
  readonly profileId: string | undefined;
  readonly incognito: boolean;
  readonly manifest: AppBrowserManifest;
  readonly previewScope: string | undefined;
  readonly allowedObservePaths: ReadonlySet<string>;
  readonly maxSnapshotBytes: number;
  generation: number;
  lastDeliveredSeq: number;
  observeFlags: AppBrowserObserveFlags;
  observeGateOpen: boolean;
  windowFocused: boolean;
  primary: BoundGuest | null;
  detail: BoundGuest | null;
  signInWindow: BrowserWindow | null;
  readonly disposeWindowListeners: () => void;
}

export interface AppBrowserManagerDeps {
  readonly previews?: ReturnType<typeof createPreviewStore>;
  readonly resolveWebContents: (id: number) => AppBrowserWebContentsLike | undefined;
  readonly resolveWindowFromWebContents: (
    contents: AppBrowserWebContentsLike,
  ) => AppBrowserWindowLike | null;
  readonly openOAuthWindow?: (input: {
    readonly partition: string;
    readonly url: string;
    readonly onClosed: () => void;
  }) => BrowserWindow | null;
  readonly attachGuestIpc?: (listener: (senderId: number, payload: unknown) => void) => () => void;
}

function parseSafeHttpUrl(rawUrl: string): URL | null {
  const parsed = URL.parse(rawUrl);
  if (!parsed || parsed.username || parsed.password) return null;
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  return parsed;
}

function isUrlInObserveScope(
  rawUrl: string,
  origin: string,
  allowedPaths: ReadonlySet<string>,
): boolean {
  if (allowedPaths.size === 0) return false;
  const parsed = URL.parse(rawUrl);
  if (!parsed || parsed.origin !== origin) return false;
  const canonical = normalizeBrowserPathname(parsed.pathname);
  return canonical !== null && allowedPaths.has(canonical);
}

function isAllowedDetailUrl(rawUrl: string, manifest: AppBrowserManifest): boolean {
  const detailPaths = manifest.detailPaths;
  if (!detailPaths || detailPaths.length === 0) return false;
  const parsed = URL.parse(rawUrl);
  if (!parsed || parsed.origin !== manifest.origin) return false;
  const canonical = normalizeBrowserPathname(parsed.pathname);
  if (!canonical) return false;
  return detailPaths.some((template) => matchBrowserPathTemplate(template, canonical));
}

function isValidObserveEventPayload(
  value: unknown,
): value is Exclude<AppBrowserObserveEvent, AppBrowserInteraction> {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  const kind = record["kind"];
  if (
    typeof record["generation"] !== "number" ||
    !Number.isSafeInteger(record["generation"]) ||
    typeof record["seq"] !== "number" ||
    !Number.isSafeInteger(record["seq"]) ||
    record["seq"] <= 0
  ) {
    return false;
  }
  if (kind === "reset") {
    return typeof record["reason"] === "string";
  }
  if (kind !== "enter" && kind !== "update" && kind !== "leave") return false;
  return (
    typeof record["itemKey"] === "string" &&
    record["itemKey"].length > 0 &&
    record["itemKey"].length <= 128 &&
    typeof record["visibleHeight"] === "number" &&
    Number.isFinite(record["visibleHeight"]) &&
    typeof record["itemHeight"] === "number" &&
    Number.isFinite(record["itemHeight"]) &&
    typeof record["viewportHeight"] === "number" &&
    Number.isFinite(record["viewportHeight"]) &&
    typeof record["bodyTruncated"] === "boolean" &&
    typeof record["structuralTruncated"] === "boolean"
  );
}

export interface AppBrowserManagerService {
  readonly createSession: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly appScope?: string;
    readonly environmentId: string;
    readonly profileId: string | undefined;
    readonly incognito: boolean;
    readonly manifest: AppBrowserManifest;
  }) => boolean;
  readonly registerWebview: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly role: "primary" | "detail";
    readonly webContentsId: number;
  }) => boolean;
  readonly setObserveState: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly flags: AppBrowserObserveFlags;
  }) => { readonly generation: number; readonly active: boolean };
  readonly navigate: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly role: "primary" | "detail";
    readonly url: string;
  }) => Promise<boolean>;
  readonly goBack: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly role: "primary" | "detail";
  }) => void;
  readonly goForward: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly role: "primary" | "detail";
  }) => void;
  readonly reload: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly role: "primary" | "detail";
  }) => void;
  readonly closeDetail: (sessionId: string, ownerWebContentsId: number) => void;
  readonly closeSession: (sessionId: string, ownerWebContentsId?: number) => void;
  readonly closeOwnerSessions: (ownerWebContentsId: number) => void;
  readonly openSignInWindow: (input: {
    readonly sessionId: string;
    readonly ownerWebContentsId: number;
    readonly partition: string;
    readonly url: string;
  }) => boolean;
  readonly cacheThumbnail: (senderId: number, payload: unknown) => string | null;
  readonly readThumbnail: (
    sessionId: string,
    ownerWebContentsId: number,
    ref: string,
  ) => string | null;
  readonly handleGuestObserveEvent: (senderId: number, payload: unknown) => boolean;
  readonly dispose: () => void;
}

export function createAppBrowserManager(deps: AppBrowserManagerDeps): AppBrowserManagerService {
  const sessions = new Map<string, AppBrowserSessionRecord>();
  const primaryGuestToSession = new Map<number, string>();
  const detailGuestToSession = new Map<number, string>();
  const watchedOwners = new Set<number>();

  const sendToOwner = (session: AppBrowserSessionRecord, channel: string, payload: unknown) => {
    if (session.ownerContents.isDestroyed()) return;
    session.ownerContents.send(channel, payload);
  };

  const pushPreloadConfig = (
    guest: AppBrowserWebContentsLike | null | undefined,
    config: AppBrowserPreloadObserveConfig,
  ) => {
    if (!guest || guest.isDestroyed()) return;
    guest.send(APP_BROWSER_OBSERVE_CONFIG_CHANNEL, config);
  };

  const emitHostReset = (session: AppBrowserSessionRecord, reason: AppBrowserResetReason) => {
    const event: AppBrowserObserveEvent = {
      kind: "reset",
      generation: session.generation,
      seq: ++session.lastDeliveredSeq,
      reason,
    };
    sendToOwner(session, DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL, {
      sessionId: session.sessionId,
      event,
    });
  };

  const emitNavState = (
    session: AppBrowserSessionRecord,
    role: "primary" | "detail",
    guest: AppBrowserWebContentsLike,
  ) => {
    if (guest.isDestroyed()) return;
    const url = guest.getURL();
    const parsed = URL.parse(url);
    const state: DesktopAppBrowserNavState = {
      sessionId: session.sessionId,
      role,
      url,
      hostname: parsed?.hostname ?? "",
      canGoBack: guest.navigationHistory.canGoBack(),
      canGoForward: guest.navigationHistory.canGoForward(),
      isLoading: guest.isLoadingMainFrame(),
      inObserveScope:
        role === "primary" &&
        !session.incognito &&
        Boolean(session.manifest.observe) &&
        isUrlInObserveScope(url, session.manifest.origin, session.allowedObservePaths),
      windowFocused: session.windowFocused,
    };
    sendToOwner(session, DESKTOP_APP_BROWSER_NAV_STATE_CHANNEL, state);
  };

  const closeGateAndReset = (
    session: AppBrowserSessionRecord,
    reason: AppBrowserResetReason,
    emitResetEvent = true,
  ) => {
    const wasOpen = session.observeGateOpen;
    session.observeGateOpen = false;
    session.generation += 1;
    session.lastDeliveredSeq = 0;
    pushPreloadConfig(session.primary?.contents, {
      active: false,
      generation: session.generation,
    });
    if (wasOpen && emitResetEvent) {
      emitHostReset(session, reason);
    }
  };

  const shouldObserveNow = (session: AppBrowserSessionRecord): boolean => {
    if (session.incognito || !session.manifest.observe) return false;
    if (!session.primary || session.primary.contents.isDestroyed()) return false;
    if (!session.windowFocused || session.detail) return false;
    const { granted, paused, contentVisible, hostOnline, subscribed } = session.observeFlags;
    if (!granted || paused || !contentVisible || !hostOnline || !subscribed) return false;
    return isUrlInObserveScope(
      session.primary.contents.getURL(),
      session.manifest.origin,
      session.allowedObservePaths,
    );
  };

  const resolveDisableReason = (session: AppBrowserSessionRecord): AppBrowserResetReason => {
    if (!session.observeFlags.granted) return "revoked";
    if (session.observeFlags.paused) return "paused";
    if (!session.observeFlags.contentVisible || session.detail) return "background";
    if (!session.observeFlags.hostOnline) return "offline";
    if (!session.windowFocused) return "background";
    return "out_of_scope";
  };

  function allowActions(
    session: AppBrowserSessionRecord,
    guest: AppBrowserWebContentsLike,
    detail: boolean,
  ) {
    const { granted, paused, contentVisible, hostOnline, subscribed } = session.observeFlags;
    const { manifest } = session;
    if (
      !manifest.observe?.interactions ||
      !granted ||
      paused ||
      !contentVisible ||
      !hostOnline ||
      !subscribed ||
      !session.windowFocused ||
      session.incognito ||
      guest.isDestroyed()
    )
      return false;
    if (!detail) return shouldObserveNow(session);
    const url = parseSafeHttpUrl(guest.getURL());
    return (
      !!url &&
      url.origin === manifest.origin &&
      isAllowedDetailUrl(url.href, manifest) &&
      manifest.observe.allowedLinks.some((path) => matchBrowserPathTemplate(path, url.pathname))
    );
  }

  function configureNavigation(session: AppBrowserSessionRecord) {
    for (const bound of [session.primary, session.detail]) {
      if (!bound || bound.contents.isDestroyed()) continue;
      const detail = bound === session.detail;
      bound.contents.send(GUEST_NAVIGATION, {
        manifest: session.manifest,
        detail,
        generation: session.generation,
        recording: allowActions(session, bound.contents, detail),
      } satisfies NavigationConfig);
    }
  }

  const reconcileObservation = (
    session: AppBrowserSessionRecord,
    explicitResetReason?: AppBrowserResetReason,
  ) => {
    // A detail can confirm a specific action but must never supply card snapshots.
    if (session.detail) {
      pushPreloadConfig(session.detail.contents, { active: false, generation: 0 });
    }
    const desired = shouldObserveNow(session);
    if (!desired) {
      if (session.observeGateOpen) {
        closeGateAndReset(session, explicitResetReason ?? resolveDisableReason(session), true);
      } else {
        pushPreloadConfig(session.primary?.contents, {
          active: false,
          generation: session.generation,
        });
      }
      configureNavigation(session);
      return;
    }
    if (!session.observeGateOpen) {
      session.generation += 1;
      session.lastDeliveredSeq = 0;
      session.observeGateOpen = true;
    }
    configureNavigation(session);
    pushPreloadConfig(session.primary?.contents, {
      active: true,
      generation: session.generation,
      origin: session.manifest.origin,
      observe: session.manifest.observe,
    });
  };

  const detachGuest = (session: AppBrowserSessionRecord, role: "primary" | "detail") => {
    const bound = role === "primary" ? session.primary : session.detail;
    if (!bound) return;
    if (role === "primary") {
      closeGateAndReset(session, "closed", true);
      primaryGuestToSession.delete(bound.webContentsId);
      session.primary = null;
    } else {
      detailGuestToSession.delete(bound.webContentsId);
      session.detail = null;
    }
    bound.disposeListeners();
  };

  const closeSessionInternal = (sessionId: string) => {
    const session = sessions.get(sessionId);
    if (!session) return;
    detachGuest(session, "primary");
    detachGuest(session, "detail");
    if (session.signInWindow && !session.signInWindow.isDestroyed()) {
      session.signInWindow.close();
    }
    session.signInWindow = null;
    session.disposeWindowListeners();
    sessions.delete(sessionId);
  };

  const closeOwnerSessions = (ownerWebContentsId: number) => {
    for (const [sessionId, session] of sessions) {
      if (session.ownerWebContentsId === ownerWebContentsId) {
        closeSessionInternal(sessionId);
      }
    }
  };

  const ensureOwnerCleanup = (ownerContents: AppBrowserWebContentsLike) => {
    if (watchedOwners.has(ownerContents.id)) return;
    watchedOwners.add(ownerContents.id);
    const ownerId = ownerContents.id;
    ownerContents.once("destroyed", () => {
      watchedOwners.delete(ownerId);
      closeOwnerSessions(ownerId);
    });
    ownerContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame === true && isInPlace !== true) {
        closeOwnerSessions(ownerId);
      }
    });
  };

  function backOrClose(session: AppBrowserSessionRecord, guest: AppBrowserWebContentsLike) {
    const history = guest.navigationHistory;
    if (history.canGoBack()) history.goBack();
    else if (guest === session.detail?.contents)
      sendToOwner(session, DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL, {
        sessionId: session.sessionId,
        closeDetail: true,
        url: "",
        hostname: "",
      } satisfies DesktopAppBrowserExternalLinkEvent);
  }

  const bindGuest = (
    session: AppBrowserSessionRecord,
    role: "primary" | "detail",
    guest: AppBrowserWebContentsLike,
  ) => {
    const existing = role === "primary" ? session.primary : session.detail;
    if (existing?.webContentsId === guest.id) {
      if (role === "primary") {
        reconcileObservation(session);
      } else {
        pushPreloadConfig(guest, { active: false, generation: 0 });
        configureNavigation(session);
      }
      emitNavState(session, role, guest);
      return;
    }
    detachGuest(session, role);
    if (role === "primary") {
      primaryGuestToSession.set(guest.id, session.sessionId);
    } else {
      detailGuestToSession.set(guest.id, session.sessionId);
    }
    // The workspace can already have muted this guest while it was attaching.
    // Always disable observation on detail webviews, and start primary closed until reconciled.
    pushPreloadConfig(guest, {
      active: false,
      generation: role === "primary" ? session.generation : 0,
    });

    guest.setWindowOpenHandler(() => ({ action: "deny" }));
    const guardNavigation = (event: unknown, address: unknown) => {
      const e = event as { preventDefault(): void; url?: string };
      const next = parseSafeHttpUrl(typeof address === "string" ? address : (e.url ?? ""));
      if (next?.origin !== session.manifest.origin) e.preventDefault();
    };
    const beforeMouse = (event: unknown, raw: unknown) => {
      const { button, type } = raw as { button: string; type: string };
      if (
        (button !== "back" && button !== "forward") ||
        (type !== "mouseDown" && type !== "mouseUp")
      )
        return;
      (event as { preventDefault(): void }).preventDefault();
      if (type !== "mouseUp") return;
      const history = guest.navigationHistory;
      if (button === "forward") {
        if (history.canGoForward()) history.goForward();
      } else backOrClose(session, guest);
    };
    guest.on("before-mouse-event", beforeMouse);
    guest.on("will-navigate", guardNavigation);
    guest.on("will-redirect", guardNavigation);

    const onStartNav = (
      _event?: unknown,
      _url?: unknown,
      _isInPlace?: unknown,
      isMainFrame?: unknown,
    ) => {
      if (isMainFrame === false) return;
      if (role === "primary" && session.observeGateOpen) {
        closeGateAndReset(session, "navigation", true);
      }
      emitNavState(session, role, guest);
    };
    const onDidNavigate = () => {
      if (role === "primary") {
        // Every navigation bumps generation so stale in-flight events from the prior route are dropped.
        closeGateAndReset(session, "navigation", true);
        reconcileObservation(session, "navigation");
      } else {
        pushPreloadConfig(guest, { active: false, generation: 0 });
        configureNavigation(session);
      }
      emitNavState(session, role, guest);
    };
    const onDidNavigateInPage = (_event?: unknown, _url?: unknown, isMainFrame?: unknown) => {
      if (isMainFrame === false) return;
      onDidNavigate();
    };
    const onDidFailLoad = (
      _event?: unknown,
      _errorCode?: unknown,
      _errorDesc?: unknown,
      _validatedUrl?: unknown,
      isMainFrame?: unknown,
    ) => {
      if (isMainFrame === false) return;
      if (role === "primary") {
        reconcileObservation(session);
      }
      emitNavState(session, role, guest);
    };
    const onLoadingChange = () => emitNavState(session, role, guest);
    const onDomReady = () => {
      if (role === "primary") {
        reconcileObservation(session);
      } else {
        pushPreloadConfig(guest, { active: false, generation: 0 });
        configureNavigation(session);
      }
      emitNavState(session, role, guest);
    };
    const onDestroyed = () => {
      if (role === "primary" && session.primary?.webContentsId === guest.id) {
        closeGateAndReset(session, "reloaded", true);
        primaryGuestToSession.delete(guest.id);
        session.primary = null;
      } else if (role === "detail" && session.detail?.webContentsId === guest.id) {
        detailGuestToSession.delete(guest.id);
        session.detail = null;
        reconcileObservation(session);
      }
    };

    guest.on("did-start-navigation", onStartNav);
    guest.on("did-navigate", onDidNavigate);
    guest.on("did-navigate-in-page", onDidNavigateInPage);
    guest.on("did-fail-load", onDidFailLoad);
    guest.on("did-start-loading", onLoadingChange);
    guest.on("did-stop-loading", onLoadingChange);
    guest.on("dom-ready", onDomReady);
    guest.once("destroyed", onDestroyed);
    guest.on("render-process-gone", onDestroyed);

    const bound: BoundGuest = {
      webContentsId: guest.id,
      contents: guest,
      disposeListeners: () => {
        if (guest.isDestroyed()) return;
        guest.removeListener?.("before-mouse-event", beforeMouse);
        guest.removeListener?.("will-navigate", guardNavigation);
        guest.removeListener?.("will-redirect", guardNavigation);
        guest.removeListener?.("did-start-navigation", onStartNav);
        guest.removeListener?.("did-navigate", onDidNavigate);
        guest.removeListener?.("did-navigate-in-page", onDidNavigateInPage);
        guest.removeListener?.("did-fail-load", onDidFailLoad);
        guest.removeListener?.("did-start-loading", onLoadingChange);
        guest.removeListener?.("did-stop-loading", onLoadingChange);
        guest.removeListener?.("dom-ready", onDomReady);
        guest.removeListener?.("render-process-gone", onDestroyed);
      },
    };
    if (role === "primary") {
      session.primary = bound;
      reconcileObservation(session);
    } else {
      session.detail = bound;
      reconcileObservation(session);
    }
    emitNavState(session, role, guest);
  };

  const handleGuestObserveEvent = (senderId: number, payload: unknown): boolean => {
    const sessionId = primaryGuestToSession.get(senderId) ?? detailGuestToSession.get(senderId);
    if (!sessionId) return false;
    const session = sessions.get(sessionId);
    if (!session || session.ownerContents.isDestroyed() || !payload || typeof payload !== "object")
      return false;
    const detail = session.detail?.webContentsId === senderId;
    const guest = (detail ? session.detail : session.primary)?.contents;
    if (!guest || guest.isDestroyed() || guest.id !== senderId || !!session.detail !== detail)
      return false;
    const raw = payload as Record<string, unknown>;
    const manifest = session.manifest;
    if (raw.kind === "post-back") {
      const url = parseSafeHttpUrl(guest.getURL());
      if (
        !detail ||
        !session.windowFocused ||
        !session.observeFlags.contentVisible ||
        !url ||
        !isXPost(url) ||
        !isAllowedDetailUrl(url.href, manifest)
      )
        return false;
      backOrClose(session, guest);
      return true;
    }
    if (raw.kind === "link") {
      if (
        !session.windowFocused ||
        !session.observeFlags.contentVisible ||
        parseSafeHttpUrl(guest.getURL())?.origin !== manifest.origin ||
        typeof raw.url !== "string" ||
        raw.url.length > 8192
      )
        return false;
      const url = parseSafeHttpUrl(raw.url);
      if (!url) return false;
      const site = url.origin === manifest.origin;
      const openDetail = site && raw.detail === true && isAllowedDetailUrl(url.href, manifest);
      if (site && !openDetail) void guest.loadURL(url.href).catch(() => {});
      else
        sendToOwner(session, DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL, {
          sessionId,
          url: openDetail ? url.origin + url.pathname : url.href,
          hostname: url.hostname,
          system: !site && raw.system === true,
          detail: openDetail,
        } satisfies DesktopAppBrowserExternalLinkEvent);
      return true;
    }
    if (
      raw.kind === "account" ||
      raw.kind === "opened" ||
      raw.kind === "bookmark" ||
      raw.kind === "like"
    ) {
      if (raw.generation !== session.generation || !allowActions(session, guest, detail))
        return false;
      const account = raw.account;
      if (account !== null && (typeof account !== "string" || !/^[a-z0-9_]{1,32}$/.test(account)))
        return false;
      let event: AppBrowserInteraction;
      if (raw.kind === "account") event = { kind: raw.kind, account };
      else {
        const path = raw.path;
        if (
          !account ||
          typeof path !== "string" ||
          !manifest.observe?.allowedLinks.some((t) => matchBrowserPathTemplate(t, path))
        )
          return false;
        if (raw.kind === "opened") {
          if (!detail || URL.parse(guest.getURL())?.pathname !== path) return false;
          event = { kind: "opened", path, account };
        } else {
          if (typeof raw.saved !== "boolean") return false;
          event = { kind: raw.kind, path, account, saved: raw.saved };
        }
      }
      sendToOwner(session, DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL, { sessionId, event });
      return true;
    }
    if (!session.observeGateOpen) return false;
    if (!session.primary || session.primary.webContentsId !== senderId) return false;
    if (session.primary.contents.isDestroyed() || session.ownerContents.isDestroyed()) return false;
    if (!isValidObserveEventPayload(payload)) return false;

    // Drop stale-generation or non-monotonic events immediately.
    if (payload.generation !== session.generation) return false;
    if (payload.seq <= session.lastDeliveredSeq) return false;

    // Verify guest URL origin and canonical path on main-process side too.
    if (
      payload.kind !== "reset" &&
      !isUrlInObserveScope(
        session.primary.contents.getURL(),
        session.manifest.origin,
        session.allowedObservePaths,
      )
    ) {
      return false;
    }

    // Fail-closed: never forward a structurally truncated snapshot or an oversized payload.
    if (payload.kind !== "reset" && payload.structuralTruncated) return false;
    if (TEXT_ENCODER.encode(JSON.stringify(payload)).byteLength > session.maxSnapshotBytes) {
      return false;
    }

    session.lastDeliveredSeq = payload.seq;
    sendToOwner(session, DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL, {
      sessionId: session.sessionId,
      event: payload,
    });
    return true;
  };

  const detachGuestIpc = deps.attachGuestIpc?.(handleGuestObserveEvent);

  const getOwnedSession = (sessionId: string, ownerWebContentsId: number) => {
    const session = sessions.get(sessionId);
    if (!session || session.ownerWebContentsId !== ownerWebContentsId) return undefined;
    return session;
  };

  return {
    createSession({
      sessionId,
      ownerWebContentsId,
      appScope,
      environmentId,
      profileId,
      incognito,
      manifest,
    }) {
      const ownerContents = deps.resolveWebContents(ownerWebContentsId);
      if (!ownerContents || ownerContents.isDestroyed()) return false;
      closeSessionInternal(sessionId);
      ensureOwnerCleanup(ownerContents);

      const allowedObservePaths = new Set<string>();
      for (const path of manifest.observe?.paths ?? []) {
        const normalized = normalizeBrowserPathname(path);
        if (normalized) allowedObservePaths.add(normalized);
      }

      const ownerWindow = deps.resolveWindowFromWebContents(ownerContents);
      const isFocusedNow = () =>
        ownerWindow
          ? !ownerWindow.isDestroyed() &&
            ownerWindow.isFocused() &&
            ownerWindow.isVisible() &&
            !ownerWindow.isMinimized()
          : true;

      const onBlurOrHide = () => {
        const current = sessions.get(sessionId);
        if (!current) return;
        current.windowFocused = false;
        if (current.detail) current.generation++;
        reconcileObservation(current, "background");
        if (current.primary) {
          emitNavState(current, "primary", current.primary.contents);
        }
      };
      const onFocusOrShow = () => {
        const current = sessions.get(sessionId);
        if (!current) return;
        current.windowFocused = isFocusedNow();
        reconcileObservation(current);
        if (current.primary) {
          emitNavState(current, "primary", current.primary.contents);
        }
      };

      if (ownerWindow && !ownerWindow.isDestroyed()) {
        ownerWindow.on("blur", onBlurOrHide);
        ownerWindow.on("hide", onBlurOrHide);
        ownerWindow.on("minimize", onBlurOrHide);
        ownerWindow.on("focus", onFocusOrShow);
        ownerWindow.on("show", onFocusOrShow);
        ownerWindow.on("restore", onFocusOrShow);
      }

      sessions.set(sessionId, {
        sessionId,
        ownerWebContentsId,
        ownerContents,
        environmentId,
        profileId,
        incognito,
        manifest,
        allowedObservePaths,
        previewScope:
          appScope && !incognito && manifest.observe?.thumbnails?.cache
            ? JSON.stringify([
                environmentId,
                profileId,
                appScope,
                manifest.origin,
                manifest.observe.thumbnails.origin,
              ])
            : undefined,
        maxSnapshotBytes: Math.min(
          APP_BROWSER_MAX_SNAPSHOT_BYTES,
          manifest.observe?.maxSnapshotBytes ?? APP_BROWSER_MAX_SNAPSHOT_BYTES,
        ),
        generation: 1,
        lastDeliveredSeq: 0,
        observeFlags: {
          granted: false,
          paused: false,
          contentVisible: false,
          hostOnline: true,
          subscribed: false,
        },
        observeGateOpen: false,
        windowFocused: isFocusedNow(),
        primary: null,
        detail: null,
        signInWindow: null,
        disposeWindowListeners: () => {
          if (!ownerWindow || ownerWindow.isDestroyed()) return;
          ownerWindow.removeListener?.("blur", onBlurOrHide);
          ownerWindow.removeListener?.("hide", onBlurOrHide);
          ownerWindow.removeListener?.("minimize", onBlurOrHide);
          ownerWindow.removeListener?.("focus", onFocusOrShow);
          ownerWindow.removeListener?.("show", onFocusOrShow);
          ownerWindow.removeListener?.("restore", onFocusOrShow);
        },
      });
      return true;
    },

    registerWebview({ sessionId, ownerWebContentsId, role, webContentsId }) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      if (!session) return false;
      const guest = deps.resolveWebContents(webContentsId);
      if (!guest || guest.isDestroyed()) return false;
      bindGuest(session, role, guest);
      return true;
    },

    setObserveState({ sessionId, ownerWebContentsId, flags }) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      if (!session) return { generation: 0, active: false };
      if (session.detail && JSON.stringify(session.observeFlags) !== JSON.stringify(flags))
        session.generation++;
      session.observeFlags = flags;
      reconcileObservation(session);
      return { generation: session.generation, active: session.observeGateOpen };
    },

    async navigate({ sessionId, ownerWebContentsId, role, url }) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      if (!session) return false;
      const guest = role === "primary" ? session.primary?.contents : session.detail?.contents;
      if (!guest || guest.isDestroyed()) return false;
      if (role === "detail") {
        if (!isAllowedDetailUrl(url, session.manifest)) return false;
      } else {
        const parsed = URL.parse(url);
        if (!parsed || parsed.origin !== session.manifest.origin) return false;
      }
      await guest.loadURL(url);
      return true;
    },

    goBack({ sessionId, ownerWebContentsId, role }) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      const guest = role === "primary" ? session?.primary?.contents : session?.detail?.contents;
      if (guest && !guest.isDestroyed() && guest.navigationHistory.canGoBack()) {
        guest.navigationHistory.goBack();
      }
    },

    goForward({ sessionId, ownerWebContentsId, role }) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      const guest = role === "primary" ? session?.primary?.contents : session?.detail?.contents;
      if (guest && !guest.isDestroyed() && guest.navigationHistory.canGoForward()) {
        guest.navigationHistory.goForward();
      }
    },

    reload({ sessionId, ownerWebContentsId, role }) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      const guest = role === "primary" ? session?.primary?.contents : session?.detail?.contents;
      if (guest && !guest.isDestroyed()) guest.reload();
    },

    closeDetail(sessionId, ownerWebContentsId) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      if (!session) return;
      detachGuest(session, "detail");
      reconcileObservation(session);
    },

    closeSession(sessionId, ownerWebContentsId) {
      const session = sessions.get(sessionId);
      if (!session) return;
      if (ownerWebContentsId !== undefined && session.ownerWebContentsId !== ownerWebContentsId) {
        return;
      }
      closeSessionInternal(sessionId);
    },

    closeOwnerSessions,

    openSignInWindow({ sessionId, ownerWebContentsId, partition, url }) {
      const session = getOwnedSession(sessionId, ownerWebContentsId);
      if (!session) return false;
      const parsed = URL.parse(url);
      if (!parsed || parsed.protocol !== "https:" || parsed.origin !== session.manifest.origin) {
        return false;
      }
      if (session.signInWindow && !session.signInWindow.isDestroyed()) {
        session.signInWindow.focus();
        return true;
      }
      const onClosed = () => {
        const current = sessions.get(sessionId);
        if (!current) return;
        current.signInWindow = null;
        sendToOwner(current, DESKTOP_APP_BROWSER_SIGN_IN_CLOSED_CHANNEL, { sessionId });
      };
      const popup = deps.openOAuthWindow
        ? deps.openOAuthWindow({ partition, url: parsed.href, onClosed })
        : openSharedProfileSignInWindow({ partition, url: parsed.href, onClosed });
      session.signInWindow = popup;
      return popup !== null;
    },

    handleGuestObserveEvent,
    cacheThumbnail(senderId, payload) {
      const session = sessions.get(primaryGuestToSession.get(senderId) ?? "");
      if (
        !session?.previewScope ||
        session.primary?.webContentsId !== senderId ||
        session.ownerContents.isDestroyed() ||
        !session.observeGateOpen ||
        !shouldObserveNow(session) ||
        !payload ||
        typeof payload !== "object" ||
        !("generation" in payload) ||
        payload.generation !== session.generation ||
        !("bytes" in payload) ||
        !(payload.bytes instanceof Uint8Array)
      )
        return null;
      return deps.previews?.save(session.previewScope, payload.bytes) ?? null;
    },
    readThumbnail(sessionId, ownerWebContentsId, ref) {
      const scope = getOwnedSession(sessionId, ownerWebContentsId)?.previewScope;
      return scope ? (deps.previews?.read(scope, ref) ?? null) : null;
    },

    dispose() {
      deps.previews?.close();
      detachGuestIpc?.();
      for (const sessionId of Array.from(sessions.keys())) {
        closeSessionInternal(sessionId);
      }
    },
  };
}

function openSharedProfileSignInWindow(input: {
  readonly partition: string;
  readonly url: string;
  readonly onClosed: () => void;
}): BrowserWindow {
  const popup = new BrowserWindow({
    width: 980,
    height: 760,
    autoHideMenuBar: true,
    webPreferences: {
      partition: input.partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
    },
  });
  // Allow HTTPS OAuth provider popups (e.g. Google/Apple) inside the exact same shared browser profile partition.
  popup.webContents.setWindowOpenHandler(({ url }) => {
    const parsed = URL.parse(url);
    if (!parsed || parsed.protocol !== "https:") return { action: "deny" };
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 560,
        height: 680,
        autoHideMenuBar: true,
        webPreferences: {
          partition: input.partition,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          nodeIntegrationInSubFrames: false,
        },
      },
    };
  });
  popup.once("closed", input.onClosed);
  void popup.loadURL(input.url);
  return popup;
}

export class AppBrowserManager extends Context.Service<
  AppBrowserManager,
  AppBrowserManagerService
>()("@t3tools/desktop/bottega/appBrowser/AppBrowserManager") {}

export const layer = Layer.effect(
  AppBrowserManager,
  Effect.acquireRelease(
    Effect.gen(function* () {
      const environment = yield* DesktopEnvironment;
      const manager = createAppBrowserManager({
        previews: createPreviewStore(
          environment.path.join(environment.stateDir, "electron", "browser-previews.sqlite"),
        ),
        resolveWebContents: (id) =>
          webContents.fromId(id) as unknown as AppBrowserWebContentsLike | undefined,
        resolveWindowFromWebContents: (contents) =>
          (BrowserWindow.fromWebContents(
            contents as unknown as WebContents,
          ) as unknown as AppBrowserWindowLike | null) ?? null,
        attachGuestIpc: (listener) => {
          const handler = (event: IpcMainEvent, payload: unknown) => {
            listener(event.sender.id, payload);
          };
          ipcMain.on(APP_BROWSER_OBSERVE_EVENT_CHANNEL, handler);
          return () => {
            ipcMain.removeListener(APP_BROWSER_OBSERVE_EVENT_CHANNEL, handler);
            ipcMain.removeHandler(APP_BROWSER_CACHE_THUMBNAIL_CHANNEL);
          };
        },
      });
      ipcMain.handle(APP_BROWSER_CACHE_THUMBNAIL_CHANNEL, (event, payload: unknown) =>
        event.senderFrame === event.sender.mainFrame
          ? manager.cacheThumbnail(event.sender.id, payload)
          : null,
      );
      return manager;
    }),
    (manager) => Effect.sync(() => manager.dispose()),
  ),
);

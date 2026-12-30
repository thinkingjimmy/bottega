/**
 * [INPUT]: App browser manifest, device-local storage, active browser profile metadata, and runtime surface info.
 * [OUTPUT]: Pure permission/pause binding, capability resolution, browser status derivation, and one-time user-interaction gating for detail navigation.
 * [POS]: Pure logic backing AppBrowserShell and AppBrowserConsent, unit-testable without DOM rendering.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  appBrowserObserveFingerprint,
  matchBrowserPathTemplate,
  normalizeBrowserPathname,
  UNSUPPORTED_APP_BROWSER_CAPABILITIES,
  type AppBrowserCapabilities,
  type AppBrowserCapabilityState,
  type AppBrowserManifest,
  type AppBrowserStatus,
} from "@t3tools/contracts/bottega";
import type { AppSurface } from "../appBridge";

export type AppBrowserGrantDecision = "prompt" | "denied" | "granted";

export interface AppBrowserStoredGrant {
  readonly view: AppBrowserGrantDecision;
  readonly observe: AppBrowserGrantDecision;
  readonly cancelled: boolean;
}

export const INITIAL_APP_BROWSER_GRANT: AppBrowserStoredGrant = {
  view: "prompt",
  observe: "prompt",
  cancelled: false,
};

export interface AppBrowserPermissionScope {
  readonly environmentId: string;
  readonly projectId: string;
  readonly appId: string;
  readonly snapshotId: string;
  readonly profileId: string;
  readonly manifest: AppBrowserManifest;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Per-device key binding consent strictly to (env, project, app, snapshot, profile, origin, observeFingerprint). */
export function appBrowserGrantStorageKey(scope: AppBrowserPermissionScope): string {
  const fingerprint = appBrowserObserveFingerprint(scope.manifest);
  return [
    "bottega:app-browser:grant:v1",
    encodeURIComponent(scope.environmentId),
    encodeURIComponent(scope.projectId),
    encodeURIComponent(scope.appId),
    encodeURIComponent(scope.snapshotId),
    encodeURIComponent(scope.profileId),
    encodeURIComponent(scope.manifest.origin),
    encodeURIComponent(fingerprint),
  ].join(":");
}

/** Manual pause flag stored separately from snapshot/fingerprint so updates never auto-resume observation. */
function appBrowserPauseStorageKey(input: {
  readonly environmentId: string;
  readonly projectId: string;
  readonly appId: string;
}): string {
  return [
    "bottega:app-browser:pause:v1",
    encodeURIComponent(input.environmentId),
    encodeURIComponent(input.projectId),
    encodeURIComponent(input.appId),
  ].join(":");
}

function isGrantDecision(value: unknown): value is AppBrowserGrantDecision {
  return value === "prompt" || value === "denied" || value === "granted";
}

export function readStoredBrowserGrant(
  storage: StorageLike | null | undefined,
  scope: AppBrowserPermissionScope,
): AppBrowserStoredGrant {
  if (!storage) return INITIAL_APP_BROWSER_GRANT;
  try {
    const raw = storage.getItem(appBrowserGrantStorageKey(scope));
    if (!raw) return INITIAL_APP_BROWSER_GRANT;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return INITIAL_APP_BROWSER_GRANT;
    const record = parsed as Record<string, unknown>;
    const view = isGrantDecision(record["view"]) ? record["view"] : "prompt";
    const observe =
      view === "granted" && isGrantDecision(record["observe"]) ? record["observe"] : "prompt";
    return {
      view,
      observe,
      cancelled: record["cancelled"] === true,
    };
  } catch {
    return INITIAL_APP_BROWSER_GRANT;
  }
}

export function writeStoredBrowserGrant(
  storage: StorageLike | null | undefined,
  scope: AppBrowserPermissionScope,
  grant: AppBrowserStoredGrant,
): void {
  if (!storage) return;
  try {
    storage.setItem(appBrowserGrantStorageKey(scope), JSON.stringify(grant));
  } catch {
    // Storage quota or privacy mode failure falls back to in-memory state.
  }
}

export function readStoredBrowserPaused(
  storage: StorageLike | null | undefined,
  input: { readonly environmentId: string; readonly projectId: string; readonly appId: string },
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(appBrowserPauseStorageKey(input)) === "1";
  } catch {
    return false;
  }
}

export function writeStoredBrowserPaused(
  storage: StorageLike | null | undefined,
  input: { readonly environmentId: string; readonly projectId: string; readonly appId: string },
  paused: boolean,
): void {
  if (!storage) return;
  try {
    const key = appBrowserPauseStorageKey(input);
    if (paused) storage.setItem(key, "1");
    else storage.removeItem(key);
  } catch {
    // Ignore storage write errors.
  }
}

export function resolveAppBrowserCapabilities(input: {
  readonly isDesktop: boolean;
  readonly hasDesktopAppBrowser: boolean;
  readonly surface: AppSurface;
  readonly manifest: AppBrowserManifest | undefined;
  readonly incognito: boolean;
  readonly grant: AppBrowserStoredGrant;
}): AppBrowserCapabilities {
  if (
    !input.isDesktop ||
    !input.hasDesktopAppBrowser ||
    input.surface !== "page" ||
    !input.manifest
  ) {
    return UNSUPPORTED_APP_BROWSER_CAPABILITIES;
  }
  const view: AppBrowserCapabilityState = input.grant.view;
  let observe: AppBrowserCapabilityState = "unsupported";
  if (input.manifest.observe && !input.incognito) {
    observe =
      view === "granted"
        ? input.grant.observe
        : input.grant.view === "denied"
          ? "denied"
          : "prompt";
  }
  return {
    view,
    observe,
    // Phase 1 reserves decorate as unsupported (scheduled for Phase 2).
    decorate: "unsupported",
  };
}

export function deriveAppBrowserStatus(input: {
  readonly supported: boolean;
  readonly viewOpen: boolean;
  readonly observeDeclared: boolean;
  readonly observeGranted: boolean;
  readonly incognito: boolean;
  readonly paused: boolean;
  readonly contentVisible: boolean;
  readonly hostOnline: boolean;
  readonly inObserveScope: boolean;
  readonly subscribed?: boolean | undefined;
  readonly windowFocused?: boolean | undefined;
}): AppBrowserStatus {
  if (!input.supported) return "unavailable";
  if (!input.viewOpen) return "closed";
  if (!input.observeDeclared || input.incognito || !input.observeGranted) return "out_of_scope";
  if (!input.hostOnline) return "offline";
  if (
    input.paused ||
    !input.contentVisible ||
    input.windowFocused === false ||
    input.subscribed === false
  ) {
    return "paused";
  }
  if (!input.inObserveScope) return "out_of_scope";
  return "active";
}

export function resolveDetailTargetUrl(
  manifest: AppBrowserManifest,
  rawPath: string,
): string | null {
  const canonical = normalizeBrowserPathname(rawPath);
  if (!canonical) return null;
  const templates = manifest.detailPaths ?? [];
  if (!templates.some((template) => matchBrowserPathTemplate(template, canonical))) {
    return null;
  }
  return `${manifest.origin}${canonical}`;
}

/**
 * One-time user interaction budget for `browser.openDetail(path)`.
 * Prevents background or bulk detail opens when the user did not just interact with the App panel.
 */
export function createDetailInteractionGate(windowMs = 5_000) {
  let issuedAt: number | null = null;
  return {
    recordUserInteraction(nowMs: number) {
      issuedAt = nowMs;
    },
    consume(nowMs: number): boolean {
      if (issuedAt === null) return false;
      const fresh = nowMs - issuedAt >= 0 && nowMs - issuedAt <= windowMs;
      issuedAt = null;
      return fresh;
    },
    clear() {
      issuedAt = null;
    },
  };
}

/**
 * [INPUT]: Electron Session objects and restricted App frame prefix registrations from DesktopWindow / IPC.
 * [OUTPUT]: A single centralized session.webRequest.onBeforeRequest dispatcher that blocks outbound network requests from restricted App frames without interfering with sibling Apps or normal browser tabs.
 * [POS]: Defense-in-depth desktop network guard for strict-sandbox Apps (browser.observe and external installs).
 * [PROTOCOL]: Update this header when making changes.
 */

import { APP_ASSET_ROUTE_PREFIX, APP_FILE_ROUTE_PREFIX } from "@t3tools/contracts/bottega";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import type { Session } from "electron";
import { resolveAppFrameScopePrefix } from "../../window/AppFrameNavigation.ts";

export interface RestrictedFrameRegistration {
  readonly registrationId: string;
  readonly ownerWebContentsId: number;
  readonly framePrefix: string;
  readonly allowedRequestPrefixes: readonly string[];
}

export interface WebRequestDetailsLike {
  readonly url: string;
  readonly frame?: { readonly url: string } | null | undefined;
  readonly resourceType?: string | undefined;
}

export interface WebRequestSessionLike {
  readonly webRequest?: {
    onBeforeRequest?: (
      listener:
        | ((
            details: WebRequestDetailsLike,
            callback: (response: { cancel?: boolean }) => void,
          ) => void)
        | null,
    ) => void;
  };
}

interface SessionDispatcher {
  readonly registrations: Map<string, RestrictedFrameRegistration>;
}

/** Normalize an HTTP(S) URL to its exact `origin + pathname` with trailing slash for prefix matching. */
function normalizeScopeUrl(rawUrl: string): {
  readonly origin: string;
  readonly scopePath: string;
  readonly fullPrefix: string;
} | null {
  const scopePath = resolveAppFrameScopePrefix(rawUrl);
  if (!scopePath) return null;
  const parsed = URL.parse(rawUrl);
  if (!parsed || parsed.origin === "null") return null;
  return {
    origin: parsed.origin,
    scopePath,
    fullPrefix: `${parsed.origin}${scopePath}`,
  };
}

/** Build the default same-origin allowlist for a strict App frame prefix. */
function buildDefaultAllowedRequestPrefixes(frameUrl: string): readonly string[] | null {
  const scope = normalizeScopeUrl(frameUrl);
  if (!scope) return null;
  const prefixes = [scope.fullPrefix, `${scope.origin}/api/app-runtime/`];
  if (scope.scopePath.startsWith(APP_ASSET_ROUTE_PREFIX + "/")) {
    const projectSegment = scope.scopePath.slice(APP_ASSET_ROUTE_PREFIX.length + 1).split("/")[0];
    if (projectSegment) {
      prefixes.push(`${scope.origin}${APP_FILE_ROUTE_PREFIX}/${projectSegment}/`);
    }
  }
  return prefixes;
}

/** Pure request evaluation used by the centralized session dispatcher. */
function shouldCancelRestrictedFrameRequest(
  details: WebRequestDetailsLike,
  registrations: ReadonlyMap<string, RestrictedFrameRegistration>,
): boolean {
  if (registrations.size === 0) return false;
  const frameUrl = details.frame?.url;
  if (!frameUrl) return false;
  const frameParsed = URL.parse(frameUrl);
  if (!frameParsed || frameParsed.origin === "null") return false;
  const frameNormalized = `${frameParsed.origin}${frameParsed.pathname}`;

  let matched: RestrictedFrameRegistration | undefined;
  for (const registration of registrations.values()) {
    if (frameNormalized.startsWith(registration.framePrefix)) {
      matched = registration;
      break;
    }
  }
  if (!matched) return false;

  const target = URL.parse(details.url);
  if (!target) return true;
  if (target.protocol === "data:" || target.protocol === "blob:") return false;
  if (target.origin === "null") return true;
  const targetNormalized = `${target.origin}${target.pathname}`;
  return !matched.allowedRequestPrefixes.some((prefix) => targetNormalized.startsWith(prefix));
}

export interface AppFrameNetworkGuardService {
  readonly registerFrame: (input: {
    readonly session: WebRequestSessionLike;
    readonly ownerWebContentsId: number;
    readonly registrationId: string;
    readonly frameUrl: string;
    readonly extraAllowedPrefixes?: readonly string[] | undefined;
  }) => boolean;
  readonly unregisterFrame: (registrationId: string) => void;
  readonly unregisterOwner: (ownerWebContentsId: number) => void;
  readonly activeRegistrationCount: () => number;
}

export function createAppFrameNetworkGuard(): AppFrameNetworkGuardService {
  const dispatchers = new WeakMap<object, SessionDispatcher>();
  const registrationSession = new Map<string, SessionDispatcher>();

  const ensureDispatcher = (session: WebRequestSessionLike): SessionDispatcher => {
    const existing = dispatchers.get(session);
    if (existing) return existing;
    const dispatcher: SessionDispatcher = { registrations: new Map() };
    dispatchers.set(session, dispatcher);
    if (typeof session.webRequest?.onBeforeRequest === "function") {
      session.webRequest.onBeforeRequest((details, callback) => {
        const cancel = shouldCancelRestrictedFrameRequest(details, dispatcher.registrations);
        callback({ cancel });
      });
    }
    return dispatcher;
  };

  return {
    registerFrame({ session, ownerWebContentsId, registrationId, frameUrl, extraAllowedPrefixes }) {
      const scope = normalizeScopeUrl(frameUrl);
      const defaults = buildDefaultAllowedRequestPrefixes(frameUrl);
      if (!scope || !defaults) return false;
      const previous = registrationSession.get(registrationId);
      if (previous) {
        previous.registrations.delete(registrationId);
        registrationSession.delete(registrationId);
      }
      const dispatcher = ensureDispatcher(session);
      const allowedRequestPrefixes = [
        ...defaults,
        ...(extraAllowedPrefixes ?? []).filter((prefix) => {
          const parsed = URL.parse(prefix);
          return (
            parsed !== null &&
            parsed.origin === scope.origin &&
            (parsed.protocol === "http:" || parsed.protocol === "https:")
          );
        }),
      ];
      dispatcher.registrations.set(registrationId, {
        registrationId,
        ownerWebContentsId,
        framePrefix: scope.fullPrefix,
        allowedRequestPrefixes,
      });
      registrationSession.set(registrationId, dispatcher);
      return true;
    },
    unregisterFrame(registrationId) {
      const dispatcher = registrationSession.get(registrationId);
      if (!dispatcher) return;
      dispatcher.registrations.delete(registrationId);
      registrationSession.delete(registrationId);
    },
    unregisterOwner(ownerWebContentsId) {
      for (const [registrationId, dispatcher] of registrationSession) {
        const entry = dispatcher.registrations.get(registrationId);
        if (entry?.ownerWebContentsId === ownerWebContentsId) {
          dispatcher.registrations.delete(registrationId);
          registrationSession.delete(registrationId);
        }
      }
    },
    activeRegistrationCount() {
      return registrationSession.size;
    },
  };
}

export class AppFrameNetworkGuard extends Context.Service<
  AppFrameNetworkGuard,
  AppFrameNetworkGuardService
>()("@t3tools/desktop/bottega/appBrowser/AppFrameNetworkGuard") {}

export const layer = Layer.sync(AppFrameNetworkGuard, createAppFrameNetworkGuard);

export type ElectronAppFrameSession = Session;

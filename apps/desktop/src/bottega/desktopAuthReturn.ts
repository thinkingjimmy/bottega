/**
 * [INPUT]: Clerk Electron's native OAuth redirect URL, optional renderer locale, build Clerk host, and optional env override.
 * [OUTPUT]: Desktop IPC handler resolving the hosted website OAuth return URL with safe fallback to the native deep link.
 * [POS]: Main-process Bottega extension for desktop sign-in browser handoff.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_CLERK_FRONTEND_HOST,
  BOTTEGA_DESKTOP_AUTH_RETURN_URL,
  buildDesktopAuthReturnUrl,
  normalizeDesktopAuthReturnBaseUrl,
  resolveDesktopAuthReturnLocale,
} from "@t3tools/shared/bottega/desktopAuthReturn";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import * as DesktopClerk from "../app/DesktopClerk.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as IpcChannels from "../ipc/channels.ts";
import * as DesktopIpc from "../ipc/DesktopIpc.ts";

const RETURN_PAGE_PROBE_TIMEOUT_MS = 1_500;
const RETURN_PAGE_ENV_VAR = "BOTTEGA_DESKTOP_AUTH_RETURN_URL";

const ResolveDesktopAuthReturnUrlInput = Schema.Struct({
  nativeRedirectUrl: Schema.String,
  preferredLocale: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

export interface ResolveDesktopAuthReturnUrlDeps {
  readonly clerkFrontendApiHostname: string | undefined;
  readonly overrideBaseUrl: string | undefined;
  readonly preferredLanguages: readonly (string | null | undefined)[];
  readonly probeReturnPage: (url: string) => Promise<boolean>;
}

const verifiedReturnUrls = new Set<string>();

async function probeWebsiteReturnPage(url: string): Promise<boolean> {
  if (verifiedReturnUrls.has(url)) return true;
  try {
    const response = await Electron.net.fetch(url, {
      method: "HEAD",
      redirect: "follow",
      credentials: "omit",
      signal: AbortSignal.timeout(RETURN_PAGE_PROBE_TIMEOUT_MS),
    });
    if (response.ok) {
      verifiedReturnUrls.add(url);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function resolveDesktopAuthReturnRedirectUrl(
  nativeRedirectUrl: string,
  deps: ResolveDesktopAuthReturnUrlDeps,
): Promise<string> {
  const locale = resolveDesktopAuthReturnLocale(deps.preferredLanguages);

  const overrideBase = deps.overrideBaseUrl
    ? normalizeDesktopAuthReturnBaseUrl(deps.overrideBaseUrl)
    : null;
  if (overrideBase) {
    return (
      buildDesktopAuthReturnUrl(nativeRedirectUrl, {
        baseUrl: overrideBase.href,
        locale,
      }) ?? nativeRedirectUrl
    );
  }

  if (deps.clerkFrontendApiHostname !== BOTTEGA_CLERK_FRONTEND_HOST) {
    return nativeRedirectUrl;
  }

  const candidate = buildDesktopAuthReturnUrl(nativeRedirectUrl, {
    baseUrl: BOTTEGA_DESKTOP_AUTH_RETURN_URL,
    locale,
  });
  if (!candidate) return nativeRedirectUrl;

  const reachable = await deps.probeReturnPage(BOTTEGA_DESKTOP_AUTH_RETURN_URL);
  return reachable ? candidate : nativeRedirectUrl;
}

export const resolveDesktopAuthReturnUrl = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.RESOLVE_DESKTOP_AUTH_RETURN_URL_CHANNEL,
  payload: ResolveDesktopAuthReturnUrlInput,
  result: Schema.String,
  handler: Effect.fn("desktop.ipc.bottega.resolveDesktopAuthReturnUrl")(function* (input) {
    const electronApp = yield* ElectronApp.ElectronApp;
    const env = yield* HostProcess.Environment;
    const systemLanguages = yield* electronApp.preferredSystemLanguages;
    return yield* Effect.promise(() =>
      resolveDesktopAuthReturnRedirectUrl(input.nativeRedirectUrl, {
        clerkFrontendApiHostname: DesktopClerk.desktopClerkFrontendApiHostname,
        overrideBaseUrl: env[RETURN_PAGE_ENV_VAR],
        preferredLanguages: [input.preferredLocale, ...systemLanguages],
        probeReturnPage: probeWebsiteReturnPage,
      }),
    );
  }),
});

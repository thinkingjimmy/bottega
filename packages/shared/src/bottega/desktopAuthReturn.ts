/**
 * [INPUT]: Clerk Electron OAuth redirect URLs, desktop locale preferences, and browser query strings from the desktop sign-in return page.
 * [OUTPUT]: Canonical return-page constants, safe redirect-URL builder, locale resolver, and strict desktop handoff parser.
 * [POS]: Shared contract between apps/desktop (OAuth transport) and apps/website (/auth/desktop/ return page).
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_URL_SCHEME } from "@t3tools/shared/bottega/brand";

export const BOTTEGA_CLERK_FRONTEND_HOST = "clerk.getbottega.app";
export const BOTTEGA_DESKTOP_AUTH_RETURN_URL = "https://www.getbottega.app/auth/desktop/";
export const BOTTEGA_IOS_APP_STORE_URL = "https://apps.apple.com/app/id6838967669";
export const BOTTEGA_ANDROID_PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=app.getbottega.mobile";

const BOTTEGA_DESKTOP_AUTH_RETURN_LOCALES = ["en", "zh-CN", "ja", "fr", "es"] as const;
export type DesktopAuthReturnLocale = (typeof BOTTEGA_DESKTOP_AUTH_RETURN_LOCALES)[number];

const BOTTEGA_DESKTOP_AUTH_SCHEMES = [BOTTEGA_URL_SCHEME, `${BOTTEGA_URL_SCHEME}-dev`] as const;
export type DesktopAuthScheme = (typeof BOTTEGA_DESKTOP_AUTH_SCHEMES)[number];

const DESKTOP_AUTH_HOST = "app";
const ATTEMPT_PARAM = "__clerk_oauth_attempt";
const APP_SCHEME_PARAM = "app";
const LANG_PARAM = "lang";

const ALLOWED_SCHEME_SET: ReadonlySet<string> = new Set(BOTTEGA_DESKTOP_AUTH_SCHEMES);
const ALLOWED_LOCALE_SET: ReadonlySet<string> = new Set(BOTTEGA_DESKTOP_AUTH_RETURN_LOCALES);

function isAllowedScheme(value: string): value is DesktopAuthScheme {
  return ALLOWED_SCHEME_SET.has(value);
}

function isAllowedLocale(value: string): value is DesktopAuthReturnLocale {
  return ALLOWED_LOCALE_SET.has(value);
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
}

/** Map a language tag list (app language or OS preferred languages) to one of the website's 5 locales. */
export function resolveDesktopAuthReturnLocale(
  languages: readonly (string | null | undefined)[],
): DesktopAuthReturnLocale {
  for (const raw of languages) {
    const tag = raw?.trim().toLowerCase();
    if (!tag) continue;
    if (tag === "zh" || tag.startsWith("zh-") || tag.startsWith("zh_")) return "zh-CN";
    if (tag === "ja" || tag.startsWith("ja-") || tag.startsWith("ja_")) return "ja";
    if (tag === "fr" || tag.startsWith("fr-") || tag.startsWith("fr_")) return "fr";
    if (tag === "es" || tag.startsWith("es-") || tag.startsWith("es_")) return "es";
    if (tag === "en" || tag.startsWith("en-") || tag.startsWith("en_")) return "en";
  }
  return "en";
}

/** Validate a custom base URL for the desktop OAuth return page (HTTPS, or loopback HTTP for local testing). */
export function normalizeDesktopAuthReturnBaseUrl(rawBaseUrl: string): URL | null {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const isHttps = parsed.protocol === "https:";
  const isLoopbackHttp = parsed.protocol === "http:" && isLoopbackHost(parsed.hostname);
  if (!isHttps && !isLoopbackHttp) return null;
  parsed.search = "";
  parsed.hash = "";
  return parsed;
}

/**
 * Rewrite Clerk Electron's custom-scheme OAuth redirect (`bottega://app/?__clerk_oauth_attempt=...`)
 * into the hosted website return URL so the system browser paints the branded return page instead of
 * staying blank after a custom-protocol 302 redirect.
 */
export function buildDesktopAuthReturnUrl(
  nativeRedirectUrl: string,
  options: {
    readonly baseUrl?: string;
    readonly locale?: DesktopAuthReturnLocale;
  } = {},
): string | null {
  let nativeUrl: URL;
  try {
    nativeUrl = new URL(nativeRedirectUrl);
  } catch {
    return null;
  }
  const scheme = nativeUrl.protocol.replace(/:$/, "");
  if (
    !isAllowedScheme(scheme) ||
    nativeUrl.host !== DESKTOP_AUTH_HOST ||
    nativeUrl.pathname !== "/"
  ) {
    return null;
  }
  const attemptId = nativeUrl.searchParams.get(ATTEMPT_PARAM)?.trim();
  if (!attemptId) return null;

  const returnUrl = normalizeDesktopAuthReturnBaseUrl(
    options.baseUrl ?? BOTTEGA_DESKTOP_AUTH_RETURN_URL,
  );
  if (!returnUrl) return null;

  returnUrl.searchParams.set(ATTEMPT_PARAM, attemptId);
  if (scheme !== BOTTEGA_URL_SCHEME) {
    returnUrl.searchParams.set(APP_SCHEME_PARAM, scheme);
  }
  if (options.locale && options.locale !== "en") {
    returnUrl.searchParams.set(LANG_PARAM, options.locale);
  }
  return returnUrl.toString();
}

export interface DesktopAuthHandoff {
  readonly scheme: DesktopAuthScheme;
  readonly locale: DesktopAuthReturnLocale | null;
  readonly callbackUrl: string;
  readonly openAppUrl: string;
  readonly hasCallbackParams: boolean;
  readonly failed: boolean;
}

/**
 * Parse query parameters on the desktop OAuth return page and construct a strictly pinned
 * `bottega://app/` (or `bottega-dev://app/`) handoff URL.
 */
export function parseDesktopAuthHandoff(search: string): DesktopAuthHandoff {
  const incoming = new URLSearchParams(search);
  const rawScheme = incoming.get(APP_SCHEME_PARAM)?.trim() ?? "";
  const scheme: DesktopAuthScheme = isAllowedScheme(rawScheme) ? rawScheme : BOTTEGA_URL_SCHEME;

  const rawLang = incoming.get(LANG_PARAM)?.trim() ?? "";
  const locale: DesktopAuthReturnLocale | null = isAllowedLocale(rawLang) ? rawLang : null;

  const openAppUrl = `${scheme}://${DESKTOP_AUTH_HOST}/`;
  const forwarded = new URLSearchParams();
  for (const [key, value] of incoming.entries()) {
    if (key === APP_SCHEME_PARAM || key === LANG_PARAM) continue;
    forwarded.append(key, value);
  }

  const forwardedQuery = forwarded.toString();
  const callbackUrl = forwardedQuery ? `${openAppUrl}?${forwardedQuery}` : openAppUrl;
  const hasCallbackParams =
    forwarded.has(ATTEMPT_PARAM) ||
    forwarded.has("rotating_token_nonce") ||
    forwarded.has("__clerk_status") ||
    forwarded.has("__clerk_created_session");
  const failed = forwarded.get("__clerk_status") === "failed";

  return {
    scheme,
    locale,
    callbackUrl,
    openAppUrl,
    hasCallbackParams,
    failed,
  };
}

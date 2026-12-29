/**
 * [INPUT]: Official Bottega install links and GitHub repository or release links pasted into Apps.
 * [OUTPUT]: Package and version selections, Bottega handoff routes, and canonical install links.
 * [POS]: Shared install-link contract between apps/desktop, apps/web, and apps/website; allows only a public package slug and an optional exact version while rejecting URLs, paths, commands, and grant params.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseUrl } from "../url.ts";
import { BOTTEGA_URL_SCHEME } from "./brand.ts";

const PACKAGE_ID_RE = /^[a-z][a-z0-9-]{1,39}$/u;
const VERSION_RE = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?)$/u;
const APP_SCHEME_RE = new RegExp(`^${BOTTEGA_URL_SCHEME}(?:-[a-z]+)?:$`, "u");
const WEBSITE_HOSTS = new Set(["www.getbottega.app", "getbottega.app"]);
const LOCALE_PREFIXES = new Set(["zh-CN", "ja", "fr", "es"]);
export const WRITE_APP_SOURCE = {
  packageId: "zhuanxie",
  repo: "thinkingjimmy/bottega-write",
} as const;
export const X_APP_SOURCE = { packageId: "x-reader", repo: "thinkingjimmy/bottega-x" } as const;

export interface AppInstallLinkTarget {
  readonly packageId: string;
  readonly version?: string | undefined;
}

/** Normalize and validate an optional exact version query parameter (strips leading `v`). */
export function normalizeAppInstallVersion(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 48) return null;
  const match = VERSION_RE.exec(trimmed);
  return match?.[1] ?? null;
}

function readStrictVersionParam(url: URL): { readonly ok: true; readonly version?: string } | null {
  let version: string | undefined;
  for (const [key, value] of url.searchParams.entries()) {
    if (key !== "version") return null;
    if (version !== undefined) return null;
    const normalized = normalizeAppInstallVersion(value);
    if (normalized === null) return null;
    version = normalized;
  }
  return version !== undefined ? { ok: true, version } : { ok: true };
}

/**
 * Parse a `<scheme>://apps/install/<packageId>[?version=<semver>]` desktop deep link.
 * Rejects extra path segments, unknown query parameters, credentials, and fragments with unsafe payloads.
 */
export function parseAppInstallDeepLink(raw: string): AppInstallLinkTarget | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return null;
  const url = parseUrl(trimmed);
  if (!url) return null;
  if (!APP_SCHEME_RE.test(url.protocol)) return null;
  if (url.username !== "" || url.password !== "" || url.port !== "") return null;
  if (url.host !== "apps") return null;
  const segments = url.pathname.split("/").filter((segment) => segment.length > 0);
  if (segments.length !== 2 || segments[0] !== "install") return null;
  const packageId = segments[1]!;
  if (!PACKAGE_ID_RE.test(packageId)) return null;
  const versionCheck = readStrictVersionParam(url);
  if (!versionCheck) return null;
  return versionCheck.version !== undefined
    ? { packageId, version: versionCheck.version }
    : { packageId };
}

/**
 * Parse an official website install link (`https://[www.]getbottega.app[/<locale>]/apps/install/<packageId>/[?version=<semver>]`)
 * or a `bottega://apps/install/<packageId>` deep link.
 */
function parseAppInstallHandoff(raw: string): AppInstallLinkTarget | null {
  const fromDeepLink = parseAppInstallDeepLink(raw);
  if (fromDeepLink) return fromDeepLink;

  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return null;
  const url = parseUrl(trimmed);
  if (!url) return null;
  if (url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "" || url.port !== "") return null;
  if (!WEBSITE_HOSTS.has(url.hostname.toLowerCase())) return null;

  const segments = url.pathname.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 4 && LOCALE_PREFIXES.has(segments[0]!)) {
    segments.shift();
  }
  if (segments.length !== 3 || segments[0] !== "apps" || segments[1] !== "install") return null;
  const packageId = segments[2]!;
  if (!PACKAGE_ID_RE.test(packageId)) return null;
  const versionCheck = readStrictVersionParam(url);
  if (!versionCheck) return null;
  return versionCheck.version !== undefined
    ? { packageId, version: versionCheck.version }
    : { packageId };
}

/** GitHub links are only install requests when pasted into the install dialog. */
export function parseAppInstallLink(raw: string): AppInstallLinkTarget | null {
  const value = raw.trim();
  const link = /^(?:github\.com|(?:www\.)?getbottega\.app)\//iu.test(value)
    ? `https://${value}`
    : value;
  if (link.length > 512) return null;
  const url = parseUrl(link);
  if (url?.origin !== "https://github.com") return parseAppInstallHandoff(link);
  if (url.username || url.password || url.search || url.hash) return null;
  const path = url.pathname.slice(1).replace(/\/$/u, "");
  const [owner, repo, ...rest] = path.split("/");
  const source = [X_APP_SOURCE, WRITE_APP_SOURCE].find(
    (item) => item.repo === `${owner}/${repo}`.toLowerCase(),
  );
  if (!source) return null;
  const { packageId } = source;
  const suffix = rest.join("/");
  if (!suffix || suffix === "releases" || suffix === "releases/latest") return { packageId };
  if (rest.length !== 3 || rest[0] !== "releases" || rest[1] !== "tag") return null;
  const version = normalizeAppInstallVersion(rest[2]);
  return version ? { packageId, version } : null;
}

function formatInternalInstallPath(target: AppInstallLinkTarget): string {
  const base = `/apps/install/${encodeURIComponent(target.packageId)}`;
  if (!target.version) return base;
  const query = new URLSearchParams({ version: target.version });
  return `${base}?${query.toString()}`;
}

/** Map a `bottega://apps/install/<pkg>` deep link to the in-app confirmation route. */
export function appInstallDeepLinkAppPath(value: string): string | null {
  const target = parseAppInstallDeepLink(value);
  return target ? formatInternalInstallPath(target) : null;
}

/** Map either a `bottega://` or official `https://www.getbottega.app/apps/install/...` link to the confirmation route. */
export function appInstallAppPath(value: string): string | null {
  const target = parseAppInstallHandoff(value);
  return target ? formatInternalInstallPath(target) : null;
}

/** Build a canonical `bottega://apps/install/<packageId>` handoff URL. */
export function buildAppInstallDeepLink(
  packageId: string,
  version?: string | undefined,
  scheme: string = BOTTEGA_URL_SCHEME,
): string {
  if (!PACKAGE_ID_RE.test(packageId)) {
    throw new Error(`Invalid package identifier: ${packageId}`);
  }
  const normalizedVersion = version !== undefined ? normalizeAppInstallVersion(version) : null;
  const base = `${scheme}://apps/install/${packageId}`;
  if (!normalizedVersion) return base;
  return `${base}?version=${encodeURIComponent(normalizedVersion)}`;
}

/** Build the canonical public HTTPS install guide URL. */
export function buildAppInstallWebUrl(packageId: string, version?: string | undefined): string {
  if (!PACKAGE_ID_RE.test(packageId)) {
    throw new Error(`Invalid package identifier: ${packageId}`);
  }
  const normalizedVersion = version !== undefined ? normalizeAppInstallVersion(version) : null;
  const base = `https://www.getbottega.app/apps/install/${packageId}/`;
  if (!normalizedVersion) return base;
  return `${base}?version=${encodeURIComponent(normalizedVersion)}`;
}

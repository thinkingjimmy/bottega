/**
 * [INPUT]: Effect Schema and Bottega App manifest / browser sandbox specifications.
 * [OUTPUT]: Browser View permissions, panel layout, sanitized cards and opt-in thumbnail rules.
 * [POS]: Shared contract imported by server validation/CSP, desktop webview/preload guards, client bridge, and web host UI.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";

export const APP_INSTALLED_ASSET_ROUTE_PREFIX = "/api/installed-apps";

export const APP_BROWSER_MAX_SNAPSHOT_BYTES = 32_768;
export const APP_BROWSER_MAX_SNAPSHOT_BYTES_WITH_THUMBNAILS = 98_304;
const APP_BROWSER_MIN_SNAPSHOT_BYTES = 1_024;
const APP_BROWSER_MAX_NODE_MARKERS = 16;
const APP_BROWSER_MAX_ITEMS = 8;
const APP_BROWSER_MAX_EXCLUDE = 16;
const APP_BROWSER_MAX_PATHS = 16;
const APP_BROWSER_MAX_ALLOWED_LINKS = 16;
const APP_BROWSER_MAX_DETAIL_PATHS = 16;

const PATH_LITERAL_SEGMENT_RE = /^[A-Za-z0-9._~:@!$&'()+,-]+$/;
const PATH_PLACEHOLDER_SEGMENT_RE = /^\{([a-z][a-z0-9_]{0,23})\}$/;
const SIMPLE_TAG_RE = /^[a-z][a-z0-9-]{0,31}$/;
const SIMPLE_CLASS_RE = /^\.[A-Za-z_-][A-Za-z0-9_-]{0,63}$/;
const SIMPLE_ATTR_RE =
  /^\[([a-z][a-z0-9_-]{0,47})(?:=(?:"([^"\\]{0,96})"|'([^'\\]{0,96})'|([A-Za-z0-9_.:/-]{1,96})))?\]$/;

/** Exact HTTPS origin with no credentials, path, query, fragment, or wildcards. */
export function isExactHttpsOrigin(value: string): boolean {
  if (value.length === 0 || value.length > 512 || /\s/.test(value)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (parsed.hostname.length === 0 || parsed.hostname.includes("*")) return false;
  return parsed.origin === value;
}

/** Normalize a pathname to canonical form (single leading slash, no trailing slash except "/"). */
export function normalizeBrowserPathname(pathname: string): string | null {
  if (
    !pathname.startsWith("/") ||
    pathname.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(pathname)
  ) {
    return null;
  }
  if (pathname.includes("?") || pathname.includes("#")) return null;
  if (pathname === "/") return "/";
  const segments = pathname.split("/");
  const clean: string[] = [];
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i]!;
    if (seg === "" && i === segments.length - 1 && segments.length > 2) continue;
    if (seg === "" || seg === "." || seg === "..") return null;
    clean.push(seg);
  }
  return "/" + clean.join("/");
}

/** Canonical static path (no query, fragment, wildcards, dot segments, or trailing slash except "/"). */
export function isCanonicalBrowserPath(value: string): boolean {
  if (value.length === 0 || value.length > 256) return false;
  if (/[?#*\\]/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) return false;
  const normalized = normalizeBrowserPathname(value);
  return normalized !== null && normalized === value;
}

/** Canonical path template such as `/{handle}/status/{digits}` without query/fragment/wildcards. */
export function isValidBrowserPathTemplate(value: string): boolean {
  if (value.length === 0 || value.length > 256) return false;
  if (!value.startsWith("/") || /[?#*\\]/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  if (value === "/") return true;
  if (value.endsWith("/")) return false;
  const segments = value.slice(1).split("/");
  if (segments.length === 0 || segments.length > 12) return false;
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return false;
    if (PATH_PLACEHOLDER_SEGMENT_RE.test(segment)) continue;
    if (PATH_LITERAL_SEGMENT_RE.test(segment)) continue;
    return false;
  }
  return true;
}

/** Match a normalized pathname against a validated browser path template. */
export function matchBrowserPathTemplate(template: string, rawPathname: string): boolean {
  const pathname = normalizeBrowserPathname(rawPathname);
  if (pathname === null || !isValidBrowserPathTemplate(template)) return false;
  if (template === "/") return pathname === "/";
  if (pathname === "/") return false;
  const templateSegments = template.slice(1).split("/");
  const pathSegments = pathname.slice(1).split("/");
  if (templateSegments.length !== pathSegments.length) return false;
  for (let i = 0; i < templateSegments.length; i++) {
    const tSeg = templateSegments[i]!;
    const pSeg = pathSegments[i]!;
    const placeholder = PATH_PLACEHOLDER_SEGMENT_RE.exec(tSeg);
    if (!placeholder) {
      if (tSeg !== pSeg) return false;
      continue;
    }
    const kind = placeholder[1]!;
    if (kind === "digits") {
      if (!/^\d{1,32}$/.test(pSeg)) return false;
    } else if (kind === "handle") {
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(pSeg)) return false;
    } else if (pSeg.length === 0 || pSeg.length > 128 || /[?#\\/]/.test(pSeg)) {
      return false;
    }
  }
  return true;
}

/**
 * Restricted CSS selector subset for observe scope/items/exclude.
 * Permits compound selectors of tag + class + exact/presence attributes joined by descendant space or `>`.
 * Rejects comma lists, pseudo-classes/elements, combinators `~`/`+`, comments, escapes, and URLs.
 */
export function isSafeRestrictedCssSelector(selector: string): boolean {
  const trimmed = selector.trim();
  if (trimmed.length === 0 || trimmed.length > 200 || trimmed !== selector) return false;
  if (/[,:;(){}@~+\\/*]/.test(trimmed)) return false;
  const tokens: string[] = [];
  let current = "";
  let inBracket = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (inBracket) {
      current += ch;
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "]") inBracket = false;
      continue;
    }
    if (ch === "[") {
      inBracket = true;
      current += ch;
      continue;
    }
    if (ch === ">") {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      tokens.push(">");
      continue;
    }
    if (ch === " ") {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    if (/\s/.test(ch)) return false;
    current += ch;
  }
  if (inBracket || quote !== null) return false;
  if (current.length > 0) tokens.push(current);
  if (tokens.length === 0 || tokens.length > 15) return false;

  let expectCompound = true;
  for (const token of tokens) {
    if (token === ">") {
      if (expectCompound) return false;
      expectCompound = true;
      continue;
    }
    if (!isSafeCompoundSelector(token)) return false;
    expectCompound = false;
  }
  return !expectCompound;
}

function isSafeCompoundSelector(compound: string): boolean {
  if (compound.length === 0) return false;
  let index = 0;
  // Optional leading tag name
  const tagStart = index;
  while (index < compound.length && compound[index] !== "." && compound[index] !== "[") {
    index++;
  }
  if (index > tagStart) {
    const tag = compound.slice(tagStart, index);
    if (!SIMPLE_TAG_RE.test(tag)) return false;
  }
  let parts = index > tagStart ? 1 : 0;
  while (index < compound.length) {
    const ch = compound[index]!;
    if (ch === ".") {
      const start = index;
      index++;
      while (index < compound.length && compound[index] !== "." && compound[index] !== "[") {
        index++;
      }
      if (!SIMPLE_CLASS_RE.test(compound.slice(start, index))) return false;
      parts++;
      continue;
    }
    if (ch === "[") {
      const close = compound.indexOf("]", index);
      if (close === -1) return false;
      const attrExpr = compound.slice(index, close + 1);
      if (!SIMPLE_ATTR_RE.test(attrExpr)) return false;
      index = close + 1;
      parts++;
      continue;
    }
    return false;
  }
  return parts > 0 && parts <= 8;
}

const bounded = (minimum: number, maximum: number) =>
  Schema.String.check(Schema.isMinLength(minimum), Schema.isMaxLength(maximum));

export const AppBrowserOrigin = bounded(1, 512).check(
  Schema.makeFilter(isExactHttpsOrigin, { expected: "an exact HTTPS origin" }),
);

export const AppBrowserCanonicalPath = bounded(1, 256).check(
  Schema.makeFilter(isCanonicalBrowserPath, { expected: "a canonical browser path" }),
);

export const AppBrowserPathTemplate = bounded(1, 256).check(
  Schema.makeFilter(isValidBrowserPathTemplate, { expected: "a valid browser path template" }),
);

export const AppBrowserSelector = bounded(1, 200).check(
  Schema.makeFilter(isSafeRestrictedCssSelector, {
    expected: "a restricted CSS selector",
  }),
);

export const AppBrowserNodeMarkerAttr = Schema.Literals(["id", "data-testid", "role"]);
export type AppBrowserNodeMarkerAttr = typeof AppBrowserNodeMarkerAttr.Type;

export const AppBrowserNodeMarker = Schema.Struct({
  tag: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_-]{0,31}$/)),
  attr: AppBrowserNodeMarkerAttr,
  prefix: Schema.optionalKey(bounded(1, 64)),
  suffix: Schema.optionalKey(bounded(1, 64)),
}).check(
  Schema.makeFilter((marker) => marker.prefix !== undefined || marker.suffix !== undefined, {
    expected: "a node marker with prefix or suffix",
  }),
);
export type AppBrowserNodeMarker = typeof AppBrowserNodeMarker.Type;

const AppBrowserThumbnailKind = Schema.Literals(["avatar", "image", "video", "card"]);
export type AppBrowserThumbnail = {
  readonly kind: typeof AppBrowserThumbnailKind.Type;
  readonly dataUrl?: string | undefined;
};

export const AppBrowserObserveManifest = Schema.Struct({
  paths: Schema.Array(AppBrowserCanonicalPath).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(APP_BROWSER_MAX_PATHS),
  ),
  scope: AppBrowserSelector,
  items: Schema.Array(AppBrowserSelector).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(APP_BROWSER_MAX_ITEMS),
  ),
  exclude: Schema.optionalKey(
    Schema.Array(AppBrowserSelector).check(Schema.isMaxLength(APP_BROWSER_MAX_EXCLUDE)),
  ),
  allowedLinks: Schema.Array(AppBrowserPathTemplate).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(APP_BROWSER_MAX_ALLOWED_LINKS),
  ),
  nodeMarkers: Schema.optionalKey(
    Schema.Array(AppBrowserNodeMarker).check(Schema.isMaxLength(APP_BROWSER_MAX_NODE_MARKERS)),
  ),
  interactions: Schema.optionalKey(
    Schema.Struct({
      profileLink: AppBrowserSelector,
      like: AppBrowserSelector,
      unlike: AppBrowserSelector,
      bookmark: AppBrowserSelector,
      unbookmark: AppBrowserSelector,
    }),
  ),
  thumbnails: Schema.optionalKey(
    Schema.Struct({
      origin: AppBrowserOrigin,
      paths: Schema.Array(
        Schema.Struct({ prefix: AppBrowserCanonicalPath, kind: AppBrowserThumbnailKind }),
      ).check(Schema.isMinLength(1), Schema.isMaxLength(16)),
    }),
  ),
  maxSnapshotBytes: Schema.optionalKey(
    Schema.Int.check(
      Schema.isBetween({
        minimum: APP_BROWSER_MIN_SNAPSHOT_BYTES,
        maximum: APP_BROWSER_MAX_SNAPSHOT_BYTES_WITH_THUMBNAILS,
      }),
    ),
  ),
}).check(
  Schema.makeFilter(
    (observe) =>
      !!observe.thumbnails || (observe.maxSnapshotBytes ?? 0) <= APP_BROWSER_MAX_SNAPSHOT_BYTES,
    { expected: "a larger snapshot budget only with declared thumbnail rules" },
  ),
);
export type AppBrowserObserveManifest = typeof AppBrowserObserveManifest.Type;

export const AppBrowserManifest = Schema.Struct({
  origin: AppBrowserOrigin,
  startPath: AppBrowserCanonicalPath,
  detailPaths: Schema.optionalKey(
    Schema.Array(AppBrowserPathTemplate).check(Schema.isMaxLength(APP_BROWSER_MAX_DETAIL_PATHS)),
  ),
  panelTitle: Schema.optionalKey(bounded(1, 60)),
  panelHeader: Schema.optionalKey(Schema.Literal("app")),
  observe: Schema.optionalKey(AppBrowserObserveManifest),
});
export type AppBrowserManifest = typeof AppBrowserManifest.Type;

/** True for Apps that require strict no-CDN CSP, frame confinement, and centralized webRequest filtering. */
export function isStrictSandboxAppManifest(
  manifest: { readonly browser?: AppBrowserManifest | undefined; readonly projectFiles?: unknown },
  options?: { readonly installed?: boolean | undefined },
): boolean {
  return Boolean(options?.installed || manifest.browser?.observe || manifest.projectFiles);
}

/** Deterministic fingerprint of an App's browser origin and observation scope for permission binding. */
export function appBrowserObserveFingerprint(browser: AppBrowserManifest): string {
  const canonical = {
    origin: browser.origin,
    startPath: browser.startPath,
    detailPaths: browser.detailPaths ?? [],
    observe: browser.observe
      ? {
          paths: browser.observe.paths,
          scope: browser.observe.scope,
          items: browser.observe.items,
          exclude: browser.observe.exclude ?? [],
          allowedLinks: browser.observe.allowedLinks,
          nodeMarkers: (browser.observe.nodeMarkers ?? []).map((marker) => ({
            tag: marker.tag,
            attr: marker.attr,
            prefix: marker.prefix ?? null,
            suffix: marker.suffix ?? null,
          })),
          ...(browser.observe.interactions && { interactions: browser.observe.interactions }),
          maxSnapshotBytes: browser.observe.maxSnapshotBytes ?? APP_BROWSER_MAX_SNAPSHOT_BYTES,
          ...(browser.observe.thumbnails && { thumbnails: browser.observe.thumbnails }),
        }
      : null,
  };
  return JSON.stringify(canonical);
}

export const AppBrowserCapabilityState = Schema.Literals([
  "unsupported",
  "prompt",
  "denied",
  "granted",
]);
export type AppBrowserCapabilityState = typeof AppBrowserCapabilityState.Type;

export const AppBrowserCapabilities = Schema.Struct({
  view: AppBrowserCapabilityState,
  observe: AppBrowserCapabilityState,
  decorate: AppBrowserCapabilityState,
});
export type AppBrowserCapabilities = typeof AppBrowserCapabilities.Type;

export const UNSUPPORTED_APP_BROWSER_CAPABILITIES: AppBrowserCapabilities = {
  view: "unsupported",
  observe: "unsupported",
  decorate: "unsupported",
};

export const AppBrowserStatus = Schema.Literals([
  "closed",
  "active",
  "paused",
  "offline",
  "out_of_scope",
  "unavailable",
]);
export type AppBrowserStatus = typeof AppBrowserStatus.Type;

export const AppBrowserState = Schema.Struct({
  viewOpen: Schema.Boolean,
  detailOpen: Schema.Boolean,
  panelOpen: Schema.Boolean,
  canGoBack: Schema.Boolean,
  canGoForward: Schema.Boolean,
  status: AppBrowserStatus,
  capabilities: AppBrowserCapabilities,
});
export type AppBrowserState = typeof AppBrowserState.Type;

export interface AppBrowserSanitizedNode {
  readonly tag?: string | undefined;
  readonly text?: string | undefined;
  readonly role?: string | undefined;
  readonly testId?: string | undefined;
  readonly ariaLabel?: string | undefined;
  readonly dateTime?: string | undefined;
  readonly alt?: string | undefined;
  readonly thumbnail?: AppBrowserThumbnail | undefined;
  readonly path?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly children?: readonly AppBrowserSanitizedNode[] | undefined;
}

export const AppBrowserResetReason = Schema.Literals([
  "navigation",
  "paused",
  "panel_open",
  "background",
  "out_of_scope",
  "offline",
  "revoked",
  "closed",
  "reloaded",
  "modal",
  "input_focus",
]);
export type AppBrowserResetReason = typeof AppBrowserResetReason.Type;

export type AppBrowserInteraction =
  | { readonly kind: "account"; readonly account: string | null }
  | { readonly kind: "opened"; readonly account: string; readonly path: string }
  | {
      readonly kind: "like" | "bookmark";
      readonly account: string;
      readonly path: string;
      readonly saved: boolean;
    };

export type AppBrowserObserveEvent =
  | AppBrowserInteraction
  | {
      readonly kind: "reset";
      readonly generation: number;
      readonly seq: number;
      readonly reason: AppBrowserResetReason;
    }
  | {
      readonly kind: "enter" | "update" | "leave";
      readonly generation: number;
      readonly seq: number;
      readonly itemKey: string;
      readonly visibleHeight: number;
      readonly itemHeight: number;
      readonly viewportHeight: number;
      readonly bodyTruncated: boolean;
      readonly structuralTruncated: boolean;
      readonly snapshot?: AppBrowserSanitizedNode | undefined;
    };

export const AppBrowserOpenDetailInput = Schema.Struct({
  path: bounded(1, 1_024),
});
export type AppBrowserOpenDetailInput = typeof AppBrowserOpenDetailInput.Type;

export const AppBrowserErrorCode = Schema.Literals([
  "UNSUPPORTED",
  "NOT_GRANTED",
  "OUT_OF_SCOPE",
  "READ_ONLY",
  "OFFLINE",
  "CONFLICT",
  "DAY_CHANGED",
  "SESSION_ENDED",
]);
export type AppBrowserErrorCode = typeof AppBrowserErrorCode.Type;

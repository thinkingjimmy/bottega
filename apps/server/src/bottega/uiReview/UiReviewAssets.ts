/**
 * [INPUT]: Signed UI review grant requests and UiReviewService asset resolution.
 * [OUTPUT]: Sandboxed, strictly offline HTTP responses for built UI Journey review bundles.
 * [POS]: Serves generated UI review bundles inside Bottega's Browser panel without detached local servers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { UI_REVIEW_ROUTE_PREFIX } from "@t3tools/contracts/bottega";
import { bottegaDesktopScheme } from "@t3tools/shared/bottega/brand";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Mime from "effect/http/Mime";
import * as Option from "effect/Option";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { requestUrl } from "../../requestUrl.ts";
import { UiReviewService } from "./UiReviewService.ts";

const notFound = HttpServerResponse.text("Not Found", { status: 404 });

// Keep grant tokens out of spans and access logs, matching AppAssets and signed asset routes.
const GRANT_URL_ROUTE_OPTIONS = { redactedParams: ["*"] };

const baseHeaders = {
  "access-control-allow-origin": "*",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store, no-transform",
};

function uiReviewDocumentPolicy(origin: string): string {
  const ancestors = [
    "'self'",
    `${bottegaDesktopScheme(false)}://app`,
    `${bottegaDesktopScheme(true)}://app`,
  ];
  const assetPrefix = `${origin}${UI_REVIEW_ROUTE_PREFIX}/`;
  return [
    "sandbox allow-scripts",
    "default-src 'none'",
    `script-src ${assetPrefix}`,
    `style-src 'unsafe-inline' ${assetPrefix}`,
    `img-src data: blob: ${assetPrefix}`,
    `font-src ${assetPrefix}`,
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${ancestors.join(" ")}`,
  ].join("; ");
}

const UI_REVIEW_GRANT_PATH_RE = new RegExp(
  `^${UI_REVIEW_ROUTE_PREFIX}/~[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+(?:/(?:index\\.html)?)?$`,
);

function normalizeHostname(hostname: string): string {
  const lower = hostname.toLowerCase();
  return lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
}

export function isUiReviewPreviewUrl(
  url: string | undefined,
  server: { readonly port: number; readonly host?: string | undefined },
): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
  if (port !== server.port) return false;
  const hostname = normalizeHostname(parsed.hostname);
  const configuredHost = server.host ? normalizeHostname(server.host) : undefined;
  const isServerHost =
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "::1" ||
    (configuredHost !== undefined &&
      configuredHost !== "0.0.0.0" &&
      configuredHost !== "::" &&
      hostname === configuredHost);
  if (!isServerHost) return false;
  return UI_REVIEW_GRANT_PATH_RE.test(parsed.pathname);
}

function contentTypeFor(filePath: string): string {
  if (/\.html$/i.test(filePath)) return "text/html; charset=utf-8";
  if (/\.js$/i.test(filePath)) return "text/javascript; charset=utf-8";
  if (/\.css$/i.test(filePath)) return "text/css; charset=utf-8";
  if (/\.woff2$/i.test(filePath)) return "font/woff2";
  if (/\.json$/i.test(filePath)) return "application/json; charset=utf-8";
  if (/\.md$/i.test(filePath)) return "text/markdown; charset=utf-8";
  return Option.getOrElse(Mime.getType(filePath), () => "application/octet-stream");
}

function pathParts(url: URL, prefix: string): string[] | null {
  try {
    if (!url.pathname.startsWith(`${prefix}/`)) return null;
    return url.pathname
      .slice(prefix.length + 1)
      .split("/")
      .map(decodeURIComponent);
  } catch {
    return null;
  }
}

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const uiReview = yield* UiReviewService;
    return HttpRouter.add(
      "GET",
      `${UI_REVIEW_ROUTE_PREFIX}/*`,
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const url = requestUrl(request);
        if (Option.isNone(url)) return notFound;
        const parts = pathParts(url.value, UI_REVIEW_ROUTE_PREFIX);
        if (!parts || parts.length < 2) return notFound;
        const [token, ...rest] = parts;
        if (!token || !token.startsWith("~")) return notFound;
        const relativePath = rest.length === 1 && rest[0] === "" ? "index.html" : rest.join("/");
        const asset = yield* uiReview.resolveAsset(token, relativePath);
        if (!asset) return notFound;
        const csp = asset.isHtml
          ? uiReviewDocumentPolicy(url.value.origin)
          : "default-src 'none'; sandbox";
        return HttpServerResponse.uint8Array(asset.body, {
          headers: {
            ...baseHeaders,
            "content-type": contentTypeFor(asset.filePath),
            "content-security-policy": csp,
          },
        });
      }).pipe(Effect.orElseSucceed(() => notFound)),
      GRANT_URL_ROUTE_OPTIONS,
    );
  }),
);

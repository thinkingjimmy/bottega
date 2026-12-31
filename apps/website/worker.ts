/**
 * [INPUT]: Every page request to getbottega.app and www.getbottega.app, plus the static export bound as ASSETS
 * [OUTPUT]: Canonical redirects, private auth callbacks, no-referrer auth, checkout and install handoffs, and public HTML or Markdown with Vary: Accept
 * [POS]: Cloudflare Worker in front of the exported pages; wrangler.jsonc sends files past it, and public/_headers sets their headers
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  appendVaryAccept,
  htmlToMarkdown,
  notFoundMarkdown,
  prefersMarkdown,
} from "./lib/seo/html-to-markdown.ts";
import { stripLocale } from "./lib/i18n/locale.ts";
import { SITE_URL } from "./lib/seo/site.ts";

const CANONICAL_HOST = new URL(SITE_URL).host;
const RENAMED_PAGE =
  /^(\/(?:zh-CN|ja|fr|es))?\/(features\/agents|features\/review-ui|blog\/topic\/craft)\/?$/;
const RENAMED_TARGETS: Record<string, string> = {
  "features/agents": "/features/why-all-in-one/",
  "features/review-ui": "/blog/claude-code-visual-ui-review/",
  "blog/topic/craft": "/design-notes/",
};
const AUTH_ROUTE_PREFIX = "/auth/";
const AUTH_HTML_CACHE_CONTROL = "private, no-store";
const MARKDOWN_CONTENT_TYPE = "text/markdown; charset=utf-8";
const PURCHASE_RETURN_PATH = "/purchase/done/";
const APP_INSTALL_ROUTE_PREFIX = "/apps/install/";
const NO_REFERRER = "no-referrer";

// Set the policy before the browser can preload assets with a handoff URL as the referrer.
function handoffHeaders(pathname: string): Record<string, string> | null {
  if (pathname.startsWith(AUTH_ROUTE_PREFIX)) {
    return { "cache-control": AUTH_HTML_CACHE_CONTROL, "referrer-policy": NO_REFERRER };
  }
  const logical = stripLocale(pathname);
  return logical === PURCHASE_RETURN_PATH || logical.startsWith(APP_INSTALL_ROUTE_PREFIX)
    ? { "referrer-policy": NO_REFERRER }
    : null;
}

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const legacyMatch = RENAMED_PAGE.exec(url.pathname);
    const legacyTarget = legacyMatch ? RENAMED_TARGETS[legacyMatch[2]] : undefined;
    if (legacyMatch && legacyTarget) {
      url.protocol = "https:";
      url.host = CANONICAL_HOST;
      url.pathname = (legacyMatch[1] ?? "") + legacyTarget;
      return Response.redirect(url.toString(), 301);
    }

    const lastSegment = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
    // Assets' own trailing-slash redirect is a 307; search engines need a permanent one.
    const needsSlash = lastSegment !== "" && !lastSegment.includes(".");

    if (url.protocol !== "https:" || url.host !== CANONICAL_HOST || needsSlash) {
      url.protocol = "https:";
      url.host = CANONICAL_HOST;
      if (needsSlash) url.pathname += "/";
      const headers = handoffHeaders(url.pathname);
      if (headers) {
        return new Response(null, {
          status: 301,
          headers: { location: url.toString(), ...headers },
        });
      }
      return Response.redirect(url.toString(), 301);
    }

    const isReadMethod = request.method === "GET" || request.method === "HEAD";
    const handoff = handoffHeaders(url.pathname);
    const wantsMarkdown =
      !handoff && isReadMethod && prefersMarkdown(request.headers.get("accept"));

    // Public HTML relies on Cloudflare Assets' deployment-aware edge cache and
    // browser ETag revalidation (`max-age=0, must-revalidate`) so deploys never
    // serve stale HTML pointing at removed /_next/static chunks. Auth callbacks
    // override to private, no-store so OAuth parameters are never cached.
    let assetRequest = request;
    if (
      wantsMarkdown &&
      (request.headers.has("if-none-match") || request.headers.has("if-modified-since"))
    ) {
      const stripped = new Headers(request.headers);
      stripped.delete("if-none-match");
      stripped.delete("if-modified-since");
      assetRequest = new Request(request.url, { method: request.method, headers: stripped });
    }
    const response = await env.ASSETS.fetch(assetRequest);
    const isHtml = (response.headers.get("content-type") ?? "").toLowerCase().includes("text/html");

    if (handoff) {
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(handoff)) headers.set(name, value);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    if (isReadMethod && isHtml && (response.status === 200 || response.status === 404)) {
      const headers = new Headers(response.headers);
      appendVaryAccept(headers);

      if (wantsMarkdown) {
        headers.set("content-type", MARKDOWN_CONTENT_TYPE);
        headers.delete("content-length");
        headers.delete("etag");

        if (request.method === "HEAD") {
          await response.body?.cancel();
          return new Response(null, {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
        }

        const markdown =
          response.status === 404
            ? notFoundMarkdown(url.pathname)
            : htmlToMarkdown(await response.text(), url.toString());

        return new Response(markdown, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return response;
  },
};

/**
 * [INPUT]: Every page request to getbottega.app and www.getbottega.app, plus the static export bound as ASSETS
 * [OUTPUT]: A 301 to the canonical https www, renamed feature route, or trailing-slash URL, or the exported page with private no-store caching on /auth/ callbacks
 * [POS]: Cloudflare Worker in front of the exported pages; wrangler.jsonc sends files past it, and public/_headers sets their headers
 * [PROTOCOL]: Update this header when making changes.
 */

import { SITE_URL } from "./lib/seo/site.ts";

const CANONICAL_HOST = new URL(SITE_URL).host;
const LEGACY_AGENTS_ROUTE = /^(\/(?:zh-CN|ja|fr|es))?\/features\/agents\/?$/;
const AUTH_ROUTE_PREFIX = "/auth/";
const AUTH_HTML_CACHE_CONTROL = "private, no-store";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const legacyMatch = LEGACY_AGENTS_ROUTE.exec(url.pathname);
    if (legacyMatch) {
      url.protocol = "https:";
      url.host = CANONICAL_HOST;
      url.pathname = `${legacyMatch[1] ?? ""}/features/why-all-in-one/`;
      return Response.redirect(url.toString(), 301);
    }

    const lastSegment = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
    // Assets' own trailing-slash redirect is a 307; search engines need a permanent one.
    const needsSlash = lastSegment !== "" && !lastSegment.includes(".");

    if (url.protocol !== "https:" || url.host !== CANONICAL_HOST || needsSlash) {
      url.protocol = "https:";
      url.host = CANONICAL_HOST;
      if (needsSlash) url.pathname += "/";
      if (url.pathname.startsWith(AUTH_ROUTE_PREFIX)) {
        return new Response(null, {
          status: 301,
          headers: {
            location: url.toString(),
            "cache-control": AUTH_HTML_CACHE_CONTROL,
          },
        });
      }
      return Response.redirect(url.toString(), 301);
    }

    // Public HTML relies on Cloudflare Assets' deployment-aware edge cache and
    // browser ETag revalidation (`max-age=0, must-revalidate`) so deploys never
    // serve stale HTML pointing at removed /_next/static chunks. Auth callbacks
    // override to private, no-store so OAuth parameters are never cached.
    const response = await env.ASSETS.fetch(request);
    if (
      url.pathname.startsWith(AUTH_ROUTE_PREFIX) &&
      (request.method === "GET" || request.method === "HEAD") &&
      response.status === 200 &&
      (response.headers.get("content-type") ?? "").toLowerCase().includes("text/html")
    ) {
      const headers = new Headers(response.headers);
      headers.set("cache-control", AUTH_HTML_CACHE_CONTROL);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return response;
  },
};

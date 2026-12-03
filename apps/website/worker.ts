/**
 * [INPUT]: Every page request to getbottega.app and www.getbottega.app, plus the static export bound as ASSETS
 * [OUTPUT]: A 301 to the canonical https www, trailing-slash URL, or the exported page
 * [POS]: Cloudflare Worker in front of the exported pages; wrangler.jsonc sends files past it, and public/_headers sets their headers
 * [PROTOCOL]: Update this header when making changes.
 */

import { SITE_URL } from "./lib/seo/site";

const CANONICAL_HOST = new URL(SITE_URL).host;

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const lastSegment = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
    // Assets' own trailing-slash redirect is a 307; search engines need a permanent one.
    const needsSlash = lastSegment !== "" && !lastSegment.includes(".");

    if (url.protocol !== "https:" || url.host !== CANONICAL_HOST || needsSlash) {
      url.protocol = "https:";
      url.host = CANONICAL_HOST;
      if (needsSlash) url.pathname += "/";
      return Response.redirect(url.toString(), 301);
    }

    return env.ASSETS.fetch(request);
  },
};

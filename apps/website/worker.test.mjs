/**
 * [INPUT]: Uses node:test/assert, the Cloudflare Worker fetch handler in ./worker.ts, and HTML-to-Markdown negotiation helpers in ./lib/seo/html-to-markdown.ts.
 * [OUTPUT]: Verifies canonical redirects (the checkout's return keeps its query), legacy route redirects, HTML cache-control headers, Accept: text/markdown negotiation, Vary: Accept headers, agent-friendly 404s, /auth/ isolation, and the purchase return routes (never Markdown, Referrer-Policy: no-referrer).
 * [POS]: Unit test suite for the website Cloudflare Worker edge routing and caching rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { htmlToMarkdown, prefersMarkdown } from "./lib/seo/html-to-markdown.ts";
import worker from "./worker.ts";

function createAssetsStub(
  responseInit = { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
  body = "ok",
) {
  const seen = [];
  const seenHeaders = [];
  return {
    seen,
    seenHeaders,
    env: {
      ASSETS: {
        async fetch(request) {
          seen.push(request.url);
          seenHeaders.push(new Headers(request.headers));
          return new Response(body, responseInit);
        },
      },
    },
  };
}

test("renamed pages redirect directly to their localized canonical URLs", async () => {
  const cases = [
    ["https://www.getbottega.app/blog/topic/craft/", "https://www.getbottega.app/design-notes/"],
    [
      "http://getbottega.app/zh-CN/blog/topic/craft?ref=blog",
      "https://www.getbottega.app/zh-CN/design-notes/?ref=blog",
    ],
    [
      "https://www.getbottega.app/features/agents",
      "https://www.getbottega.app/features/why-all-in-one/",
    ],
    [
      "https://www.getbottega.app/features/agents/",
      "https://www.getbottega.app/features/why-all-in-one/",
    ],
    [
      "http://getbottega.app/features/agents?utm_source=blog&ref=nav",
      "https://www.getbottega.app/features/why-all-in-one/?utm_source=blog&ref=nav",
    ],
    [
      "https://www.getbottega.app/zh-CN/features/agents",
      "https://www.getbottega.app/zh-CN/features/why-all-in-one/",
    ],
    [
      "https://www.getbottega.app/zh-CN/features/agents/",
      "https://www.getbottega.app/zh-CN/features/why-all-in-one/",
    ],
    [
      "http://getbottega.app/zh-CN/features/agents/?utm_campaign=launch",
      "https://www.getbottega.app/zh-CN/features/why-all-in-one/?utm_campaign=launch",
    ],
    [
      "https://www.getbottega.app/ja/features/agents",
      "https://www.getbottega.app/ja/features/why-all-in-one/",
    ],
    [
      "https://www.getbottega.app/ja/features/agents/",
      "https://www.getbottega.app/ja/features/why-all-in-one/",
    ],
    [
      "https://www.getbottega.app/fr/features/agents",
      "https://www.getbottega.app/fr/features/why-all-in-one/",
    ],
    [
      "https://www.getbottega.app/fr/features/agents/",
      "https://www.getbottega.app/fr/features/why-all-in-one/",
    ],
    [
      "https://www.getbottega.app/es/features/agents",
      "https://www.getbottega.app/es/features/why-all-in-one/",
    ],
    [
      "https://www.getbottega.app/es/features/agents/",
      "https://www.getbottega.app/es/features/why-all-in-one/",
    ],
  ];

  for (const [input, expectedLocation] of cases) {
    const { seen, env } = createAssetsStub();
    const response = await worker.fetch(new Request(input), env);
    assert.equal(response.status, 301, `${input}: expected 301 redirect`);
    assert.equal(response.headers.get("location"), expectedLocation, `${input}: redirect target`);
    assert.deepEqual(seen, [], `${input}: ASSETS.fetch should not run on redirect`);
  }
});

test("canonical routes pass through and non-matching paths do not redirect to /features/why-all-in-one/", async () => {
  const passthrough = [
    "https://www.getbottega.app/fr/blog/topic/workflow/",
    "https://www.getbottega.app/ja/design-notes/",
    "https://www.getbottega.app/features/why-all-in-one/",
    "https://www.getbottega.app/zh-CN/features/why-all-in-one/",
    "https://www.getbottega.app/features/agents-extra/",
    "https://www.getbottega.app/en/features/agents/",
  ];

  for (const input of passthrough) {
    const { seen, env } = createAssetsStub();
    const response = await worker.fetch(new Request(input), env);
    assert.equal(response.status, 200, `${input}: expected pass-through`);
    assert.deepEqual(seen, [input], `${input}: forwarded to ASSETS`);
  }

  const { seen, env } = createAssetsStub();
  const slashRedirect = await worker.fetch(
    new Request("https://www.getbottega.app/features/why-all-in-one?ref=home"),
    env,
  );
  assert.equal(slashRedirect.status, 301);
  assert.equal(
    slashRedirect.headers.get("location"),
    "https://www.getbottega.app/features/why-all-in-one/?ref=home",
  );
  assert.deepEqual(seen, []);
});

test("the checkout's return keeps its purchase and state through the canonical redirect", async () => {
  const query = "?purchase=q_abcdefghijklmnopqrstuvwx&state=recorded";
  const cases = [
    [`https://getbottega.app/purchase/done${query}`, `/purchase/done/${query}`],
    [`https://www.getbottega.app/zh-CN/purchase/done${query}`, `/zh-CN/purchase/done/${query}`],
  ];
  for (const [input, expected] of cases) {
    const { seen, env } = createAssetsStub();
    const response = await worker.fetch(new Request(input), env);
    assert.equal(response.status, 301, input);
    assert.equal(response.headers.get("location"), `https://www.getbottega.app${expected}`);
    assert.deepEqual(seen, []);
  }

  const canonical = `https://www.getbottega.app/purchase/done/${query}`;
  const { seen, env } = createAssetsStub();
  const response = await worker.fetch(new Request(canonical), env);
  assert.equal(response.status, 200);
  assert.deepEqual(seen, [canonical]);
});

test("the checkout's return is never converted to Markdown and sends no referrer, in every language", async () => {
  const html =
    "<html><head><title>Purchase</title></head><body><main><h1>Hidden until the query is read</h1></main></body></html>";
  const query = "?purchase=q_abcdefghijklmnopqrstuvwx&state=unavailable";
  for (const prefix of ["", "/zh-CN", "/ja", "/fr", "/es"]) {
    const url = `https://www.getbottega.app${prefix}/purchase/done/${query}`;
    for (const accept of ["text/markdown", "text/html"]) {
      const { seenHeaders, env } = createAssetsStub(
        { status: 200, headers: { "content-type": "text/html; charset=utf-8", etag: '"abc"' } },
        html,
      );
      const response = await worker.fetch(
        new Request(url, { headers: { accept, "if-none-match": '"abc"' } }),
        env,
      );
      assert.equal(response.status, 200, url);
      assert.match(response.headers.get("content-type"), /^text\/html/, `${url}: stays HTML`);
      assert.equal(await response.text(), html, `${url}: body is the exported page`);
      assert.equal(response.headers.get("referrer-policy"), "no-referrer", url);
      assert.equal(seenHeaders[0].get("if-none-match"), '"abc"', `${url}: validators pass through`);
    }

    const { env } = createAssetsStub();
    const redirect = await worker.fetch(
      new Request(`https://www.getbottega.app${prefix}/purchase/done${query}`),
      env,
    );
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get("location"), url);
    assert.equal(redirect.headers.get("referrer-policy"), "no-referrer");
  }

  // Another page keeps the site's default referrer policy and its Markdown form.
  const { env } = createAssetsStub(
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
    html,
  );
  const pricing = await worker.fetch(
    new Request("https://www.getbottega.app/pricing/", { headers: { accept: "text/markdown" } }),
    env,
  );
  assert.match(pricing.headers.get("content-type"), /^text\/markdown/);
  assert.equal(pricing.headers.get("referrer-policy"), null);
});

test("app install handoff routes are never converted to Markdown and send no referrer, in every language", async () => {
  const html =
    "<html><head><title>Install in Bottega</title></head><body><main><h1>Open in Bottega</h1></main></body></html>";
  const query = "?version=1.0.0";
  for (const prefix of ["", "/zh-CN", "/ja", "/fr", "/es"]) {
    const url = `https://www.getbottega.app${prefix}/apps/install/x-reader/${query}`;
    for (const accept of ["text/markdown", "text/html"]) {
      const { env } = createAssetsStub(
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        html,
      );
      const response = await worker.fetch(new Request(url, { headers: { accept } }), env);
      assert.equal(response.status, 200, url);
      assert.match(response.headers.get("content-type"), /^text\/html/, `${url}: stays HTML`);
      assert.equal(await response.text(), html, `${url}: body is exported HTML`);
      assert.equal(response.headers.get("referrer-policy"), "no-referrer", url);
    }

    const { env } = createAssetsStub();
    const redirect = await worker.fetch(
      new Request(`https://www.getbottega.app${prefix}/apps/install/x-reader${query}`),
      env,
    );
    assert.equal(redirect.status, 301, `${prefix}: expected canonical trailing-slash redirect`);
    assert.equal(redirect.headers.get("location"), url);
    assert.equal(redirect.headers.get("referrer-policy"), "no-referrer");
  }
});

test("public HTML preserves ASSETS browser revalidation while /auth/desktop/ stays private no-store", async () => {
  const pub = createAssetsStub({
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
  const home = await worker.fetch(new Request("https://www.getbottega.app/"), pub.env);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("cache-control"), "public, max-age=0, must-revalidate");

  const auth = createAssetsStub({
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
  const callback = await worker.fetch(
    new Request("https://www.getbottega.app/auth/desktop/?code=secret"),
    auth.env,
  );
  assert.equal(callback.status, 200);
  assert.equal(callback.headers.get("cache-control"), "private, no-store");

  const authRedirect = await worker.fetch(
    new Request("https://www.getbottega.app/auth/desktop?code=secret"),
    auth.env,
  );
  assert.equal(authRedirect.status, 301);
  assert.equal(
    authRedirect.headers.get("location"),
    "https://www.getbottega.app/auth/desktop/?code=secret",
  );
  assert.equal(authRedirect.headers.get("cache-control"), "private, no-store");

  const notFound = createAssetsStub({
    status: 404,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
  const missing = await worker.fetch(
    new Request("https://www.getbottega.app/missing/"),
    notFound.env,
  );
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(missing.headers.get("vary"), "Accept");
});

test("prefersMarkdown honors Accept quality weights and ignores standard browser headers", () => {
  assert.equal(prefersMarkdown(null), false);
  assert.equal(prefersMarkdown(""), false);
  assert.equal(
    prefersMarkdown("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"),
    false,
  );
  assert.equal(prefersMarkdown("*/*"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0"), false);
  assert.equal(prefersMarkdown("text/html, text/markdown;q=0.5"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0.1, text/*;q=1"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0.5, */*;q=0.8"), false);
  assert.equal(prefersMarkdown("text/markdown, */*;q=0.8"), true);
  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/markdown; charset=utf-8"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html"), true);
});

test("Accept: text/markdown negotiates Markdown for public HTML and 404s while keeping /auth/ isolated", async () => {
  const sampleHtml = `<!doctype html>
    <html lang="en">
      <head>
        <title>Bottega — Local Workspace for AI Agents</title>
        <meta name="description" content="Run Claude Code, Codex, OpenCode, and Kimi Code in one local workspace." />
        <link rel="canonical" href="https://www.getbottega.app/" />
      </head>
      <body>
        <header><nav><a href="/pricing/">Pricing</a></nav></header>
        <main>
          <header>
            <h1>Work with AI Agents in one local workspace</h1>
            <p>Keep code, docs, and data on your machine.</p>
          </header>
          <section>
            <div aria-hidden="true"><div>Decorative mock UI</div></div>
            <div data-markdown-ignore="true"><div>Simulated demo rows</div></div>
            <h2>Why Bottega</h2>
            <ul><li>Zero telemetry</li><li><a href="/pricing/">Transparent pricing</a></li></ul>
            <table><tr><th>Plan</th><th>Price</th></tr><tr><td><a href="/pricing/">Free</a></td><td>$0</td></tr></table>
          </section>
        </main>
        <footer><p>Footer chrome</p></footer>
        <script>window.__ignored = "secret <tag>";</script>
      </body>
    </html>`;

  // HTML request keeps HTML + Vary: Accept and preserves existing Vary tokens
  const htmlStub = createAssetsStub(
    {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
        vary: "Accept-Encoding",
        etag: '"abc"',
      },
    },
    sampleHtml,
  );
  const htmlRes = await worker.fetch(
    new Request("https://www.getbottega.app/", { headers: { accept: "text/html" } }),
    htmlStub.env,
  );
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(htmlRes.headers.get("vary"), "Accept-Encoding, Accept");
  assert.equal(htmlRes.headers.get("etag"), '"abc"');
  assert.ok((await htmlRes.text()).includes("<main>"));

  // Markdown GET returns converted Markdown, Vary: Accept, no stale ETag, strips conditional headers
  const mdStub = createAssetsStub(
    {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
        etag: '"abc"',
      },
    },
    sampleHtml,
  );
  const mdRes = await worker.fetch(
    new Request("https://www.getbottega.app/", {
      headers: { accept: "text/markdown", "if-none-match": '"abc"' },
    }),
    mdStub.env,
  );
  assert.equal(mdRes.status, 200);
  assert.equal(mdRes.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(mdRes.headers.get("vary"), "Accept");
  assert.equal(mdRes.headers.get("etag"), null);
  assert.equal(mdStub.seenHeaders[0].has("if-none-match"), false);
  const mdBody = await mdRes.text();
  assert.ok(mdBody.includes("# Work with AI Agents in one local workspace"));
  assert.ok(mdBody.includes("## Why Bottega"));
  assert.ok(mdBody.includes("[Transparent pricing](https://www.getbottega.app/pricing/)"));
  assert.ok(mdBody.includes("| [Free](https://www.getbottega.app/pricing/) | $0 |"));
  assert.ok(mdBody.includes("https://www.getbottega.app/llms.txt"));
  assert.ok(!mdBody.includes("Decorative mock UI"));
  assert.ok(!mdBody.includes("Simulated demo rows"));
  assert.ok(!mdBody.includes("Footer chrome"));
  assert.ok(!mdBody.includes("__ignored"));

  // Markdown HEAD returns headers without body
  const headStub = createAssetsStub(
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
    sampleHtml,
  );
  const headRes = await worker.fetch(
    new Request("https://www.getbottega.app/", {
      method: "HEAD",
      headers: { accept: "text/markdown" },
    }),
    headStub.env,
  );
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(headRes.headers.get("vary"), "Accept");
  assert.equal(await headRes.text(), "");

  // Markdown 404 keeps HTTP 404 and returns helpful Markdown body with /llms.txt & /sitemap.xml
  const notFoundStub = createAssetsStub(
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } },
    "<html><body><h1>404</h1></body></html>",
  );
  const notFoundRes = await worker.fetch(
    new Request("https://www.getbottega.app/missing-route/", {
      headers: { accept: "text/markdown" },
    }),
    notFoundStub.env,
  );
  assert.equal(notFoundRes.status, 404);
  assert.equal(notFoundRes.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(notFoundRes.headers.get("vary"), "Accept");
  const notFoundBody = await notFoundRes.text();
  assert.ok(notFoundBody.length >= 20);
  assert.ok(notFoundBody.includes("https://www.getbottega.app/llms.txt"));
  assert.ok(notFoundBody.includes("https://www.getbottega.app/sitemap.xml"));

  // /auth/ callbacks must never negotiate Markdown or drop private, no-store
  const authStub = createAssetsStub(
    {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
      },
    },
    "<html><body><main><h1>Signed in</h1></main></body></html>",
  );
  const authRes = await worker.fetch(
    new Request("https://www.getbottega.app/auth/desktop/?code=secret", {
      headers: { accept: "text/markdown" },
    }),
    authStub.env,
  );
  assert.equal(authRes.status, 200);
  assert.equal(authRes.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(authRes.headers.get("cache-control"), "private, no-store");
  assert.equal(authRes.headers.get("vary"), null);

  for (const status of [404, 304]) {
    const authEdgeStub = createAssetsStub(
      {
        status,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=0, must-revalidate",
        },
      },
      status === 304 ? null : "<html><body>Not found</body></html>",
    );
    const authEdgeRes = await worker.fetch(
      new Request("https://www.getbottega.app/auth/desktop/missing/", {
        headers: { accept: "text/markdown" },
      }),
      authEdgeStub.env,
    );
    assert.equal(authEdgeRes.status, status);
    assert.equal(authEdgeRes.headers.get("cache-control"), "private, no-store");
    assert.equal(authEdgeRes.headers.get("vary"), null);
  }

  // Direct converter fallback when <main> is absent
  const fallbackMd = htmlToMarkdown(
    "<html><head><title>Plain</title></head><body><p>Hello &amp; welcome</p></body></html>",
    "https://www.getbottega.app/plain/",
  );
  assert.ok(fallbackMd.includes("# Plain"));
  assert.ok(fallbackMd.includes("Hello & welcome"));
});

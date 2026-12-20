/**
 * [INPUT]: Uses node:test/assert and the Cloudflare Worker fetch handler in ./worker.ts.
 * [OUTPUT]: Verifies canonical host/trailing-slash redirects, 301 redirects from legacy /features/agents/ routes across all locales, and route-specific HTML cache-control headers.
 * [POS]: Unit test suite for the website Cloudflare Worker edge routing and caching rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import worker from "./worker.ts";

function createAssetsStub(
  responseInit = { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
) {
  const seen = [];
  return {
    seen,
    env: {
      ASSETS: {
        async fetch(request) {
          seen.push(request.url);
          return new Response("ok", responseInit);
        },
      },
    },
  };
}

test("legacy /features/agents routes permanently redirect to /features/why-all-in-one/ across all locales", async () => {
  const cases = [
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
});

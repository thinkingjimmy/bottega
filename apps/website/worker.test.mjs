/**
 * [INPUT]: Uses node:test/assert and the Cloudflare Worker fetch handler in ./worker.ts.
 * [OUTPUT]: Verifies canonical host/trailing-slash redirects and 301 redirects from legacy /features/agents/ routes across all locales while preserving query strings.
 * [POS]: Unit test suite for the website Cloudflare Worker edge routing rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import worker from "./worker.ts";

function createAssetsStub() {
  const seen = [];
  return {
    seen,
    env: {
      ASSETS: {
        async fetch(request) {
          seen.push(request.url);
          return new Response("ok", { status: 200 });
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

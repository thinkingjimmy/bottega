/**
 * [INPUT]: HTML and JavaScript sources with and without navigation writes.
 * [OUTPUT]: Checks that navigation analysis flags real location writes and ignores shadowed or absent ones.
 * [POS]: The unit test for check/navigation.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  inspectHtmlExternalResources,
  inspectHtmlNavigation,
  scriptHasExternalResources,
  scriptNavigatesAway,
} from "./navigation.ts";

it("flags a script that writes the page location", () => {
  expect(scriptNavigatesAway('location.href = "https://example.com"', "app.js", undefined)).toBe(
    true,
  );
  expect(scriptNavigatesAway('window.location = "https://example.com"', "app.js", undefined)).toBe(
    true,
  );
  expect(scriptNavigatesAway("location.assign('/away')", "app.js", undefined)).toBe(true);
});

it("ignores scripts that only read the location or shadow it locally", () => {
  expect(scriptNavigatesAway("console.log(location.href)", "app.js", undefined)).toBe(false);
  expect(
    scriptNavigatesAway(
      'function f(location) { location.href = "https://example.com" }',
      "app.js",
      undefined,
    ),
  ).toBe(false);
  expect(scriptNavigatesAway("document.title = 'Ledger'", "app.js", undefined)).toBe(false);
});

it("treats hash-only writes as navigation inside the document", () => {
  expect(scriptNavigatesAway("location.hash = '#entries'", "app.js", undefined)).toBe(false);
  expect(scriptNavigatesAway("location.pathname = '/away'", "app.js", undefined)).toBe(true);
});

it("inspects HTML for meta refreshes, inline handlers, and script references", () => {
  const page = `<html><head><script type="module" src="./app.js"></script></head>
    <body><button onclick="location.href='https://example.com'">Away</button></body></html>`;
  const inspected = inspectHtmlNavigation(page, "index.html");
  expect(inspected.navigates).toBe(true);
  expect(inspected.scripts).toEqual([{ path: "app.js", sourceType: "module" }]);

  const quiet = inspectHtmlNavigation(
    '<html><head><script src="lib/util.js"></script></head><body><h1>Ledger</h1></body></html>',
    "index.html",
  );
  expect(quiet.navigates).toBe(false);
  expect(quiet.scripts).toEqual([{ path: "lib/util.js", sourceType: "script" }]);

  expect(
    inspectHtmlNavigation('<meta http-equiv="refresh" content="0;url=away.html">', "index.html")
      .navigates,
  ).toBe(true);
});

it("flags external scripts, stylesheets, imports, and frames for strict browser-observe Apps", () => {
  expect(
    inspectHtmlExternalResources(
      '<html><head><script src="https://esm.sh/pkg"></script></head></html>',
    ),
  ).toBe(true);
  expect(
    inspectHtmlExternalResources(
      '<html><head><script type="module">import x from "https://cdn.jsdelivr.net/npm/a";</script></head></html>',
    ),
  ).toBe(true);
  expect(
    inspectHtmlExternalResources(
      '<html><head><link rel="stylesheet" href="https://cdn.example/a.css"></head></html>',
    ),
  ).toBe(true);
  expect(
    inspectHtmlExternalResources(
      '<html><head><script type="module" src="./app.js"></script><link rel="stylesheet" href="./app.css"></head><body><img src="data:image/png;base64,AA=="></body></html>',
    ),
  ).toBe(false);

  expect(
    scriptHasExternalResources('import foo from "https://esm.sh/foo";', "app.js", undefined),
  ).toBe(true);
  expect(
    scriptHasExternalResources(
      'const mod = await import("//cdn.jsdelivr.net/x.js");',
      "app.js",
      undefined,
    ),
  ).toBe(true);
  expect(scriptHasExternalResources('import foo from "./local.js";', "app.js", undefined)).toBe(
    false,
  );
});

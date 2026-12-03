/**
 * [INPUT]: HTML and JavaScript sources with and without navigation writes.
 * [OUTPUT]: Checks that navigation analysis flags real location writes and ignores shadowed or absent ones.
 * [POS]: The unit test for check/navigation.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { inspectHtmlNavigation, scriptNavigatesAway } from "./navigation.ts";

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

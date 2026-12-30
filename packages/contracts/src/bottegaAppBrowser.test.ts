/**
 * [INPUT]: AppBrowserManifest schema and path/selector/origin/fingerprint helpers.
 * [OUTPUT]: Unit tests for browser manifest validation, path templates, restricted CSS selectors, and strict sandbox detection.
 * [POS]: Unit tests for packages/contracts/src/bottegaAppBrowser.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";
import {
  APP_BROWSER_MAX_SNAPSHOT_BYTES,
  AppBrowserManifest,
  appBrowserObserveFingerprint,
  isCanonicalBrowserPath,
  isExactHttpsOrigin,
  isSafeRestrictedCssSelector,
  isStrictSandboxAppManifest,
  isValidBrowserPathTemplate,
  matchBrowserPathTemplate,
} from "./bottegaAppBrowser.ts";

const decodeBrowser = Schema.decodeUnknownSync(AppBrowserManifest);

it("validates exact HTTPS origins, canonical paths, and path templates", () => {
  expect(isExactHttpsOrigin("https://reader.example")).toBe(true);
  expect(isExactHttpsOrigin("https://reader.example:8443")).toBe(true);
  expect(isExactHttpsOrigin("http://reader.example")).toBe(false);
  expect(isExactHttpsOrigin("https://*.reader.example")).toBe(false);
  expect(isExactHttpsOrigin("https://reader.example/home")).toBe(false);
  expect(isExactHttpsOrigin("https://user:pass@reader.example")).toBe(false);

  expect(isCanonicalBrowserPath("/")).toBe(true);
  expect(isCanonicalBrowserPath("/feed")).toBe(true);
  expect(isCanonicalBrowserPath("/feed/")).toBe(false);
  expect(isCanonicalBrowserPath("/feed?tab=1")).toBe(false);
  expect(isCanonicalBrowserPath("/feed#top")).toBe(false);
  expect(isCanonicalBrowserPath("/feed/../other")).toBe(false);
  expect(isCanonicalBrowserPath("/feed/*")).toBe(false);

  expect(isValidBrowserPathTemplate("/{handle}/item/{digits}")).toBe(true);
  expect(isValidBrowserPathTemplate("/{handle}/item/*")).toBe(false);
  expect(isValidBrowserPathTemplate("/{handle}/item/{digits}?s=1")).toBe(false);

  expect(matchBrowserPathTemplate("/{handle}/item/{digits}", "/alice/item/12345")).toBe(true);
  expect(matchBrowserPathTemplate("/{handle}/item/{digits}", "/alice/item/12345/")).toBe(true);
  expect(matchBrowserPathTemplate("/{handle}/item/{digits}", "/alice/item/notdigits")).toBe(false);
  expect(matchBrowserPathTemplate("/{handle}/item/{digits}", "/alice/other/12345")).toBe(false);
});

it("accepts only the restricted CSS selector subset", () => {
  expect(isSafeRestrictedCssSelector("main [data-testid=primaryColumn]")).toBe(true);
  expect(isSafeRestrictedCssSelector("article[data-testid=card]")).toBe(true);
  expect(isSafeRestrictedCssSelector("div[role=article][data-href]")).toBe(true);
  expect(isSafeRestrictedCssSelector("main > section.feed > article")).toBe(true);

  expect(isSafeRestrictedCssSelector("a, b")).toBe(false);
  expect(isSafeRestrictedCssSelector("div:has(input)")).toBe(false);
  expect(isSafeRestrictedCssSelector("div + span")).toBe(false);
  expect(isSafeRestrictedCssSelector("div /* comment */")).toBe(false);
  expect(isSafeRestrictedCssSelector("div[style*=url(https://evil.example)]")).toBe(false);
});

it("decodes valid browser manifests, computes stable fingerprints, and flags strict sandboxes", () => {
  const valid = decodeBrowser({
    origin: "https://reader.example",
    startPath: "/feed",
    detailPaths: ["/{handle}/item/{digits}"],
    panelTitle: "Recently viewed",
    observe: {
      paths: ["/feed"],
      scope: "main [data-testid=feed]",
      items: ["article[data-testid=card]", "div[role=article][data-href]"],
      exclude: ["[role=dialog]", "form"],
      allowedLinks: ["/{handle}/item/{digits}"],
      nodeMarkers: [
        { tag: "author", attr: "id", suffix: "-author" },
        { tag: "promoted", attr: "id", suffix: "-promoted" },
      ],
      maxSnapshotBytes: APP_BROWSER_MAX_SNAPSHOT_BYTES,
    },
  });
  expect(isStrictSandboxAppManifest({ browser: valid })).toBe(true);
  expect(
    isStrictSandboxAppManifest({
      browser: { origin: "https://reader.example", startPath: "/feed" },
    }),
  ).toBe(false);
  expect(
    isStrictSandboxAppManifest(
      { browser: { origin: "https://reader.example", startPath: "/feed" } },
      { installed: true },
    ),
  ).toBe(true);

  const fp1 = appBrowserObserveFingerprint(valid);
  const fp2 = appBrowserObserveFingerprint({
    ...valid,
    observe: { ...valid.observe!, paths: ["/feed", "/following"] },
  });
  expect(fp1).not.toBe(fp2);

  const thumbnails = {
    origin: "https://media.example",
    paths: [{ prefix: "/photos", kind: "image" }],
  };
  const withThumbnails = (origin: string) =>
    decodeBrowser({
      ...valid,
      observe: { ...valid.observe, thumbnails: { ...thumbnails, origin } },
    });
  expect(appBrowserObserveFingerprint(withThumbnails(thumbnails.origin))).not.toBe(fp1);
  expect(() => withThumbnails("https://*.example")).toThrow();
  expect(() => withThumbnails("http://media.example")).toThrow();
  const cached = decodeBrowser({
    ...valid,
    observe: { ...valid.observe, thumbnails: { ...thumbnails, cache: true } },
  });
  expect(appBrowserObserveFingerprint(cached)).not.toBe(
    appBrowserObserveFingerprint(withThumbnails(thumbnails.origin)),
  );
  expect(() =>
    decodeBrowser({
      ...valid,
      observe: { ...valid.observe, thumbnails, maxSnapshotBytes: 32_769 },
    }),
  ).toThrow();

  expect(() =>
    decodeBrowser({
      origin: "https://reader.example",
      startPath: "/feed",
      observe: {
        paths: ["/feed"],
        scope: "main",
        items: ["article"],
        allowedLinks: ["/{handle}/item/{digits}"],
        nodeMarkers: [{ tag: "bad", attr: "id" }],
      },
    }),
  ).toThrow();

  expect(() =>
    decodeBrowser({
      origin: "https://reader.example",
      startPath: "/feed",
      observe: {
        paths: ["/feed"],
        scope: "main",
        items: ["article"],
        allowedLinks: ["/{handle}/item/{digits}"],
        maxSnapshotBytes: APP_BROWSER_MAX_SNAPSHOT_BYTES + 1,
      },
    }),
  ).toThrow();
});

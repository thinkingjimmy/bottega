/**
 * [INPUT]: Official website installation links with a version and optional unrelated query values.
 * [OUTPUT]: Verifies the website and desktop agree on a single package and a safe, normalized version.
 * [POS]: Install handoff contract in the website test suite.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCanonicalInstallLink,
  buildWebsiteAppInstallDeepLink,
  isInstallableAppPackageId,
} from "./install-link.ts";

test("the app link and the shareable link carry only an exact version of an official package", () => {
  assert.equal(isInstallableAppPackageId("x-reader"), true);
  assert.equal(isInstallableAppPackageId("../x-reader"), false);
  assert.equal(isInstallableAppPackageId("unknown"), false);
  const cases = [
    ["?version=v1.2.3&source=untrusted&permissions=all", "?version=1.2.3"],
    ["?version=2.0.0-beta.1", "?version=2.0.0-beta.1"],
    ["?version=1.2.3%26source%3Dother", ""],
    ["?version=latest", ""],
    ["?version=1.0", ""],
    ["?source=untrusted", ""],
    ["", ""],
  ];
  for (const [query, suffix] of cases) {
    assert.equal(
      buildWebsiteAppInstallDeepLink("x-reader", query),
      `bottega://apps/install/x-reader${suffix}`,
      query,
    );
    assert.equal(
      buildCanonicalInstallLink("x-reader", query),
      `https://www.getbottega.app/apps/install/x-reader/${suffix}`,
      query,
    );
  }
});

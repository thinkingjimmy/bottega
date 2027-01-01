import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";
import { afterEach, expect, it, vi } from "vite-plus/test";

import appleAppSiteAssociation from "../web/public/.well-known/apple-app-site-association.json";
import assetLinks from "../web/public/.well-known/assetlinks.json";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({ APP_VARIANT: process.env.APP_VARIANT }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined) {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  return (await import("./app.config.ts")).default;
}

it.each(["prod"])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

it.each([
  [undefined, "app.getbottega.mobile"],
  ["production", "app.getbottega.mobile"],
])("keeps the iOS and Android identifiers for APP_VARIANT=%j", async (value, identifier) => {
  const config = await loadConfig(value);
  expect(config.ios?.bundleIdentifier).toBe(identifier);
  // bottega: The shipped manifest must not opt into tracking.
  expect(config.ios?.privacyManifests?.NSPrivacyTracking).toBe(false);
  expect(config.android?.package).toBe(identifier);
  // bottega: Only the development client needs the overlay for its debugging tools.
  expect(config.android?.blockedPermissions).toContain("android.permission.SYSTEM_ALERT_WINDOW");
  const host = new URL(DEFAULT_HOSTED_APP_URL).host;
  expect(config.ios?.associatedDomains).toContain(`applinks:${host}`);
  expect(config.android?.intentFilters?.[0]?.data).toEqual([
    { scheme: "https", host, pathPrefix: "/threads/" },
  ]);
  // bottega: Publish associations for the variants with confirmed signing identities.
  const apple = appleAppSiteAssociation.applinks.details.find((detail) =>
    detail.appIDs.includes(`947MAGH97Q.${identifier}`),
  );
  if (identifier === "app.getbottega.mobile")
    expect(apple?.components).toContainEqual({ "/": "/threads/*" });
  const android = assetLinks.find((association) => association.target.package_name === identifier);
  if (identifier !== "app.getbottega.mobile.preview") {
    expect(android?.relation).toContain("delegate_permission/common.handle_all_urls");
    expect(android?.target.sha256_cert_fingerprints).toEqual([
      expect.stringMatching(/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/),
    ]);
  }
  expect(config.owner).toBe("getbottega");
  expect(config.slug).toBe("bottega-mobile");
});

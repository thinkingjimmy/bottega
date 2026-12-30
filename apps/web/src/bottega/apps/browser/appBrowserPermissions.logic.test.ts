/**
 * [INPUT]: Pure browser permission, pause storage, capability resolution, and one-time interaction gate helpers.
 * [OUTPUT]: Unit tests verifying device/snapshot/profile/fingerprint isolation, persistent pause across upgrades, non-desktop degradation, and single-use detail gating.
 * [POS]: Unit tests for apps/web/src/bottega/apps/browser/appBrowserPermissions.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppBrowserManifest } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import {
  createDetailInteractionGate,
  deriveAppBrowserStatus,
  readStoredBrowserGrant,
  readStoredBrowserPaused,
  resolveAppBrowserCapabilities,
  resolveDetailTargetUrl,
  writeStoredBrowserGrant,
  writeStoredBrowserPaused,
  type StorageLike,
} from "./appBrowserPermissions.logic";

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

const manifest: AppBrowserManifest = {
  origin: "https://reader.example",
  startPath: "/feed",
  detailPaths: ["/{handle}/item/{digits}"],
  panelTitle: "Recently viewed",
  observe: {
    paths: ["/feed"],
    scope: "main",
    items: ["article"],
    allowedLinks: ["/{handle}/item/{digits}"],
    maxSnapshotBytes: 32_768,
  },
};

it("binds grants strictly to snapshot, profile, project, and observe fingerprint while keeping pause across upgrades", () => {
  const storage = makeMemoryStorage();
  const baseScope = {
    environmentId: "env-1",
    projectId: "proj-1",
    appId: "reader",
    snapshotId: "0001-a",
    profileId: "default",
    manifest,
  };

  writeStoredBrowserGrant(storage, baseScope, {
    view: "granted",
    observe: "granted",
    cancelled: false,
  });
  writeStoredBrowserPaused(storage, baseScope, true);

  expect(readStoredBrowserGrant(storage, baseScope)).toEqual({
    view: "granted",
    observe: "granted",
    cancelled: false,
  });

  // Snapshot upgrade invalidates consent grant, while manual pause persists.
  const upgradedScope = { ...baseScope, snapshotId: "0002-b" };
  expect(readStoredBrowserGrant(storage, upgradedScope)).toEqual({
    view: "prompt",
    observe: "prompt",
    cancelled: false,
  });
  expect(readStoredBrowserPaused(storage, upgradedScope)).toBe(true);

  // Switching browser profile or project or changing observe paths requires fresh consent.
  expect(readStoredBrowserGrant(storage, { ...baseScope, profileId: "work" }).view).toBe("prompt");
  expect(readStoredBrowserGrant(storage, { ...baseScope, projectId: "proj-2" }).view).toBe(
    "prompt",
  );
  expect(
    readStoredBrowserGrant(storage, {
      ...baseScope,
      manifest: {
        ...manifest,
        observe: { ...manifest.observe!, paths: ["/feed", "/explore"] },
      },
    }).view,
  ).toBe("prompt");
});

it("degrades safely to unsupported on non-desktop, panel, standalone window, and incognito observe", () => {
  const granted = { view: "granted" as const, observe: "granted" as const, cancelled: false };

  expect(
    resolveAppBrowserCapabilities({
      isDesktop: false,
      hasDesktopAppBrowser: false,
      surface: "page",
      manifest,
      incognito: false,
      grant: granted,
    }),
  ).toEqual({ view: "unsupported", observe: "unsupported", decorate: "unsupported" });

  expect(
    resolveAppBrowserCapabilities({
      isDesktop: true,
      hasDesktopAppBrowser: true,
      surface: "panel",
      manifest,
      incognito: false,
      grant: granted,
    }),
  ).toEqual({ view: "unsupported", observe: "unsupported", decorate: "unsupported" });

  expect(
    resolveAppBrowserCapabilities({
      isDesktop: true,
      hasDesktopAppBrowser: true,
      surface: "page",
      manifest,
      incognito: true,
      grant: granted,
    }),
  ).toEqual({ view: "granted", observe: "unsupported", decorate: "unsupported" });

  expect(
    resolveAppBrowserCapabilities({
      isDesktop: true,
      hasDesktopAppBrowser: true,
      surface: "page",
      manifest,
      incognito: false,
      grant: granted,
    }),
  ).toEqual({ view: "granted", observe: "granted", decorate: "unsupported" });
});

it("derives status accurately and enforces detail path template and one-time user interaction", () => {
  expect(
    deriveAppBrowserStatus({
      supported: true,
      viewOpen: true,
      observeDeclared: true,
      observeGranted: true,
      incognito: false,
      paused: false,
      contentVisible: true,
      hostOnline: true,
      inObserveScope: true,
    }),
  ).toBe("active");
  expect(
    deriveAppBrowserStatus({
      supported: true,
      viewOpen: true,
      observeDeclared: true,
      observeGranted: true,
      incognito: false,
      paused: false,
      contentVisible: false,
      hostOnline: true,
      inObserveScope: true,
    }),
  ).toBe("paused");
  expect(
    deriveAppBrowserStatus({
      supported: true,
      viewOpen: true,
      observeDeclared: true,
      observeGranted: true,
      incognito: false,
      paused: false,
      contentVisible: true,
      hostOnline: true,
      inObserveScope: true,
      windowFocused: false,
    }),
  ).toBe("paused");
  expect(
    deriveAppBrowserStatus({
      supported: true,
      viewOpen: true,
      observeDeclared: true,
      observeGranted: true,
      incognito: false,
      paused: false,
      contentVisible: true,
      hostOnline: false,
      inObserveScope: true,
    }),
  ).toBe("offline");

  expect(resolveDetailTargetUrl(manifest, "/alice/item/42")).toBe(
    "https://reader.example/alice/item/42",
  );
  expect(resolveDetailTargetUrl(manifest, "/messages/42")).toBeNull();

  const gate = createDetailInteractionGate(5_000);
  expect(gate.consume(1_000)).toBe(false);
  gate.recordUserInteraction(1_000);
  expect(gate.consume(3_000)).toBe(true);
  // Single-use: a second call without a new interaction fails.
  expect(gate.consume(3_001)).toBe(false);
  // Expired interaction fails.
  gate.recordUserInteraction(1_000);
  expect(gate.consume(7_000)).toBe(false);
});

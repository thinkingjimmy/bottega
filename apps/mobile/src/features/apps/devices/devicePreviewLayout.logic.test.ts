/**
 * [INPUT]: Mobile adaptive dual-screen layout rules and dual-pair selection helpers.
 * [OUTPUT]: Unit test suite verifying phone vs iPad/foldable dual-screen thresholds and slot cycling.
 * [POS]: Unit tests for apps/mobile/src/features/apps/devices/devicePreviewLayout.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import type { ThreadDevicePreview } from "../../devices/threadDevicePreviews";
import {
  canShowMobileDualPreview,
  MOBILE_DUAL_PREVIEW_MIN_WIDTH,
  nextMobileSecondaryPreviewKey,
  resolveMobileDualPreviews,
} from "./devicePreviewLayout.logic";

function makePreview(id: string, platform: "ios" | "android" = "ios"): ThreadDevicePreview {
  return {
    key: JSON.stringify(["local", id]),
    session: {
      hostId: "local",
      deviceId: id,
      platform,
      threadId: ThreadId.make("thread-1"),
      openedAt: "2026-01-01T00:00:00.000Z",
    },
    name: id,
    description: "This machine",
    serveSimOnly: false,
  };
}

describe("canShowMobileDualPreview", () => {
  it("enables dual preview only in fullscreen wide viewports with 2+ devices", () => {
    expect(
      canShowMobileDualPreview({
        embedded: false,
        windowWidth: MOBILE_DUAL_PREVIEW_MIN_WIDTH,
        previewCount: 2,
      }),
    ).toBe(true);
    expect(
      canShowMobileDualPreview({
        embedded: true,
        windowWidth: 1024,
        previewCount: 2,
      }),
    ).toBe(false);
    expect(
      canShowMobileDualPreview({
        embedded: false,
        windowWidth: 390,
        previewCount: 2,
      }),
    ).toBe(false);
    expect(
      canShowMobileDualPreview({
        embedded: false,
        windowWidth: 1024,
        previewCount: 1,
      }),
    ).toBe(false);
  });
});

describe("resolveMobileDualPreviews & nextMobileSecondaryPreviewKey", () => {
  const a = makePreview("iphone", "ios");
  const b = makePreview("android", "android");
  const c = makePreview("ipad", "ios");

  it("always chooses distinct primary and secondary devices and falls back cleanly", () => {
    expect(resolveMobileDualPreviews([a, b, c], a.key, a.key)).toEqual({
      primary: a,
      secondary: b,
    });
    expect(resolveMobileDualPreviews([a, b, c], b.key, c.key)).toEqual({
      primary: b,
      secondary: c,
    });
    expect(resolveMobileDualPreviews([a], a.key, b.key)).toEqual({
      primary: a,
      secondary: null,
    });
  });

  it("cycles secondary slot across non-primary devices", () => {
    expect(nextMobileSecondaryPreviewKey([a, b, c], a.key, b.key)).toBe(c.key);
    expect(nextMobileSecondaryPreviewKey([a, b, c], a.key, c.key)).toBe(b.key);
  });
});

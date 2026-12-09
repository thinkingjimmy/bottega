/**
 * [INPUT]: Android API levels and native Liquid Glass module capability flags.
 * [OUTPUT]: Unit tests for Android glass tier resolution (API 33+ AGSL / API 31–32 BlurView / <31 translucent).
 * [POS]: Guards Android glass rendering fallbacks used by AndroidLiquidGlass and AndroidFrostedGlassCapsule.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  isAndroidHomePrimaryTab,
  resolveAndroidGlassInnerStyle,
  resolveAndroidGlassTier,
  supportsAndroidHomeDockLiveBlur,
} from "./androidHomeDock.logic";

describe("androidHomeDock.logic", () => {
  it("enables hardware live blur only on Android 12+ (API 31+)", () => {
    expect(supportsAndroidHomeDockLiveBlur(30)).toBe(false);
    expect(supportsAndroidHomeDockLiveBlur(31)).toBe(true);
    expect(supportsAndroidHomeDockLiveBlur(37)).toBe(true);
    expect(supportsAndroidHomeDockLiveBlur(Number.NaN)).toBe(false);
  });

  it("selects AGSL Liquid Glass on API 33+, BlurView on API 31-32, and translucent below API 31", () => {
    expect(resolveAndroidGlassTier(35, true)).toBe("liquid-glass");
    expect(resolveAndroidGlassTier(33, true)).toBe("liquid-glass");
    expect(resolveAndroidGlassTier(33, false)).toBe("blur");
    expect(resolveAndroidGlassTier(32, true)).toBe("blur");
    expect(resolveAndroidGlassTier(31, false)).toBe("blur");
    expect(resolveAndroidGlassTier(30, true)).toBe("translucent");
    expect(resolveAndroidGlassTier(Number.NaN, true)).toBe("translucent");
  });

  it("identifies Android home primary tabs", () => {
    expect(isAndroidHomePrimaryTab("threads")).toBe(true);
    expect(isAndroidHomePrimaryTab("pullRequests")).toBe(true);
    expect(isAndroidHomePrimaryTab("issues")).toBe(true);
    expect(isAndroidHomePrimaryTab("workflows")).toBe(false);
  });

  it("omits flex: 1 on content-sized Android glass capsules so menus do not collapse", () => {
    expect(resolveAndroidGlassInnerStyle(false)).toEqual({ flex: 1 });
    expect(resolveAndroidGlassInnerStyle(true)).toEqual({ flexShrink: 1 });
    expect("flex" in resolveAndroidGlassInnerStyle(true)).toBe(false);
  });
});

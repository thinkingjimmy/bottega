/**
 * [INPUT]: Pure layout, device sorting, and input helpers from FirstEnvironmentLayout.logic.ts.
 * [OUTPUT]: Unit tests covering Portrait, Foldable (hinge), iPad Scheme B geometry and auth/code helpers.
 * [POS]: Unit test suite for mobile onboarding logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  CENTERED_SUBPAGE_MAX_WIDTH,
  deriveOnboardingLayout,
  isLikelyEmailAddress,
  normalizeOtpCode,
  sortOnboardingCloudEnvironments,
  splitVerificationCodeDigits,
} from "./FirstEnvironmentLayout.logic";

describe("deriveOnboardingLayout", () => {
  it("uses portrait-welcome and portrait-subpage on phones", () => {
    const welcome = deriveOnboardingLayout({ width: 390, height: 844, isWelcome: true });
    expect(welcome).toEqual({
      mode: "portrait-welcome",
      isWide: false,
      isFoldable: false,
      leftColumnWidth: null,
      hingeGap: 0,
      contentMaxWidth: null,
    });

    const subpage = deriveOnboardingLayout({ width: 390, height: 844, isWelcome: false });
    expect(subpage).toEqual({
      mode: "portrait-subpage",
      isWide: false,
      isFoldable: false,
      leftColumnWidth: null,
      hingeGap: 0,
      contentMaxWidth: null,
    });
  });

  it("keeps wide welcome actions clear of a foldable hinge and centers subpages over sky", () => {
    const welcome = deriveOnboardingLayout({
      width: 820,
      height: 760,
      androidHinge: { x: 398, width: 24 },
      isWelcome: true,
    });
    expect(welcome).toEqual({
      mode: "welcome-split",
      isWide: true,
      isFoldable: true,
      leftColumnWidth: 398,
      hingeGap: 24,
      contentMaxWidth: null,
    });

    const subpage = deriveOnboardingLayout({
      width: 820,
      height: 760,
      androidHinge: { x: 398, width: 24 },
      isWelcome: false,
    });
    expect(subpage).toEqual({
      mode: "centered-sky",
      isWide: true,
      isFoldable: true,
      leftColumnWidth: null,
      hingeGap: 0,
      contentMaxWidth: CENTERED_SUBPAGE_MAX_WIDTH,
    });
  });

  it("splits iPad welcome proportionally and centers iPad subpages", () => {
    const welcome = deriveOnboardingLayout({ width: 1080, height: 740, isWelcome: true });
    expect(welcome.mode).toBe("welcome-split");
    expect(welcome.isFoldable).toBe(false);
    expect(welcome.hingeGap).toBe(0);
    expect(welcome.leftColumnWidth).toBe(464);

    const subpage = deriveOnboardingLayout({ width: 1080, height: 740, isWelcome: false });
    expect(subpage).toEqual({
      mode: "centered-sky",
      isWide: true,
      isFoldable: false,
      leftColumnWidth: null,
      hingeGap: 0,
      contentMaxWidth: CENTERED_SUBPAGE_MAX_WIDTH,
    });
  });

  it("reads an iOS Duo division region when no Android hinge is reported", () => {
    const welcome = deriveOnboardingLayout({
      width: 820,
      height: 760,
      nativeMetrics: {
        width: 820,
        height: 760,
        horizontalSizeClass: "regular",
        hasHinge: true,
        verticalBarEdge: "none",
        safeArea: { top: 0, bottom: 0, left: 0, right: 0 },
        reservedRegions: [{ kind: "division", x: 400, y: 0, width: 20, height: 760 }],
      },
      isWelcome: true,
    });
    expect(welcome.mode).toBe("welcome-split");
    expect(welcome.isFoldable).toBe(true);
    expect(welcome.leftColumnWidth).toBe(400);
    expect(welcome.hingeGap).toBe(20);
  });
});

describe("onboarding helpers", () => {
  it("sorts online computers before offline ones while preserving relative order", () => {
    const sorted = sortOnboardingCloudEnvironments([
      { id: "offline-a", available: false },
      { id: "online-1", available: true },
      { id: "offline-b", available: false },
      { id: "online-2", available: true },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([
      "online-1",
      "online-2",
      "offline-a",
      "offline-b",
    ]);
  });

  it("normalizes 6-digit OTP input", () => {
    expect(normalizeOtpCode(" 639-204 88 ")).toBe("639204");
    expect(normalizeOtpCode("12ab3")).toBe("123");
  });

  it("validates basic email addresses", () => {
    expect(isLikelyEmailAddress("jimmy@bottega.dev")).toBe(true);
    expect(isLikelyEmailAddress("  user+1@sub.example.com  ")).toBe(true);
    expect(isLikelyEmailAddress("missing-at.com")).toBe(false);
    expect(isLikelyEmailAddress("user@nodot")).toBe(false);
    expect(isLikelyEmailAddress("user@.com")).toBe(false);
  });

  it("splits verification codes into individual characters with a midpoint gap", () => {
    expect(splitVerificationCodeDigits("482 917")).toEqual([
      { id: "slot-0", digit: "4", gapBefore: false },
      { id: "slot-1", digit: "8", gapBefore: false },
      { id: "slot-2", digit: "2", gapBefore: false },
      { id: "slot-3", digit: "9", gapBefore: true },
      { id: "slot-4", digit: "1", gapBefore: false },
      { id: "slot-5", digit: "7", gapBefore: false },
    ]);
    expect(splitVerificationCodeDigits("   ")).toEqual([]);
  });
});

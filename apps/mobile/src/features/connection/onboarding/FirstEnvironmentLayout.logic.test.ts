/**
 * [INPUT]: Pure layout, gate decision, OAuth, device sorting, and input helpers from FirstEnvironmentLayout.logic.ts.
 * [OUTPUT]: Unit tests covering Portrait, Foldable (hinge), iPad Scheme B geometry, account-only gate, and OAuth/code helpers.
 * [POS]: Unit test suite for mobile onboarding logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { connectDeviceVerificationCode } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  CENTERED_SUBPAGE_MAX_WIDTH,
  deriveOnboardingLayout,
  isLikelyEmailAddress,
  normalizeOtpCode,
  resolveAccountOnlyCloudPhase,
  resolveFirstEnvironmentGateDecision,
  resolveOAuthProviderOrder,
  resolveOAuthRedirectUri,
  sortOnboardingCloudEnvironments,
  splitVerificationCodeGroups,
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

  it("splits XXXX-XXXX Connect verification codes into two 4-character groups without a hyphen cell", () => {
    const generated = connectDeviceVerificationCode("abc12345xyz");
    const [firstHalf = "", secondHalf = ""] = generated.split("-");
    const groups = splitVerificationCodeGroups(generated);
    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.cells.map((cell) => cell.character).join(""))).toEqual([
      firstHalf,
      secondHalf,
    ]);
    expect(groups.flatMap((group) => group.cells)).toHaveLength(8);
    expect(groups.flatMap((group) => group.cells).some((cell) => cell.character === "-")).toBe(
      false,
    );
  });

  it("groups 8-character, 6-character, and empty verification codes cleanly", () => {
    expect(splitVerificationCodeGroups("K7M2P9Q4")).toEqual([
      {
        id: "group-0",
        cells: [
          { id: "slot-0-0", character: "K" },
          { id: "slot-0-1", character: "7" },
          { id: "slot-0-2", character: "M" },
          { id: "slot-0-3", character: "2" },
        ],
      },
      {
        id: "group-1",
        cells: [
          { id: "slot-1-0", character: "P" },
          { id: "slot-1-1", character: "9" },
          { id: "slot-1-2", character: "Q" },
          { id: "slot-1-3", character: "4" },
        ],
      },
    ]);
    expect(splitVerificationCodeGroups("482 917")).toEqual([
      {
        id: "group-0",
        cells: [
          { id: "slot-0-0", character: "4" },
          { id: "slot-0-1", character: "8" },
          { id: "slot-0-2", character: "2" },
        ],
      },
      {
        id: "group-1",
        cells: [
          { id: "slot-1-0", character: "9" },
          { id: "slot-1-1", character: "1" },
          { id: "slot-1-2", character: "7" },
        ],
      },
    ]);
    expect(splitVerificationCodeGroups("   ")).toEqual([]);
    expect(splitVerificationCodeGroups(" - - ")).toEqual([]);
  });
});

describe("resolveFirstEnvironmentGateDecision", () => {
  const base = {
    accountOnly: true,
    authLoaded: true,
    isSignedIn: false,
    isLoadingConnections: false,
    isLoadingPreferences: false,
    appearanceReady: true,
    hasConnections: false,
    hasRelayConnections: false,
    hasReadyEnvironment: false,
    hasReadyRelayEnvironment: false,
    pending: false,
  } as const;

  it("holds on loading until auth, connections, preferences, and appearance are ready in account-only mode", () => {
    expect(resolveFirstEnvironmentGateDecision({ ...base, authLoaded: false })).toEqual({
      screen: "loading",
      shouldFinishSetup: false,
    });
    expect(resolveFirstEnvironmentGateDecision({ ...base, isLoadingConnections: true })).toEqual({
      screen: "loading",
      shouldFinishSetup: false,
    });
  });

  it("blocks unauthenticated users in account-only mode even when legacy Wi-Fi connections exist", () => {
    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: false,
        hasConnections: true,
        hasReadyEnvironment: true,
      }),
    ).toEqual({
      screen: "setup",
      shouldFinishSetup: false,
    });
  });

  it("requires a relay-managed connection when signed in under account-only mode", () => {
    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: true,
        hasConnections: true,
        hasReadyEnvironment: true,
        hasRelayConnections: false,
        hasReadyRelayEnvironment: false,
      }),
    ).toEqual({
      screen: "setup",
      shouldFinishSetup: false,
    });

    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: true,
        hasConnections: true,
        hasRelayConnections: true,
        hasReadyRelayEnvironment: false,
        pending: false,
      }),
    ).toEqual({
      screen: "product",
      shouldFinishSetup: false,
    });
  });

  it("completes pending onboarding only when a relay environment becomes ready in account-only mode", () => {
    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: true,
        hasConnections: true,
        hasRelayConnections: true,
        hasReadyEnvironment: true,
        hasReadyRelayEnvironment: false,
        pending: true,
      }),
    ).toEqual({
      screen: "setup",
      shouldFinishSetup: false,
    });

    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: true,
        hasConnections: true,
        hasRelayConnections: true,
        hasReadyEnvironment: true,
        hasReadyRelayEnvironment: true,
        pending: true,
      }),
    ).toEqual({
      screen: "product",
      shouldFinishSetup: true,
    });
  });

  it("preserves direct-connection entry when account-only mode is disabled", () => {
    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        accountOnly: false,
        authLoaded: false,
        isSignedIn: false,
        hasConnections: true,
        hasReadyEnvironment: true,
      }),
    ).toEqual({
      screen: "product",
      shouldFinishSetup: false,
    });
  });
});

describe("OAuth onboarding helpers", () => {
  it("builds a clean native sso-callback redirect URI from the configured app scheme", () => {
    expect(resolveOAuthRedirectUri("bottega-dev")).toBe("bottega-dev://sso-callback");
    expect(resolveOAuthRedirectUri(["bottega", "bottega-alt"])).toBe("bottega://sso-callback");
    expect(resolveOAuthRedirectUri("  ")).toBeUndefined();
    expect(resolveOAuthRedirectUri(undefined)).toBeUndefined();
  });

  it("places Google ahead of Apple on Android and keeps Apple first on iOS", () => {
    expect(resolveOAuthProviderOrder("android")).toEqual(["oauth_google", "oauth_apple"]);
    expect(resolveOAuthProviderOrder("ios")).toEqual(["oauth_apple", "oauth_google"]);
  });
});

describe("resolveAccountOnlyCloudPhase", () => {
  const base = {
    listed: false,
    refreshing: false,
    hasSettledDiscovery: false,
    hasListingError: false,
    hasCheckingEnvironment: false,
    hasAutoConnectableOnlineEnvironment: false,
  } as const;

  it("stays in discovering right after sign-in until initial relay discovery completes", () => {
    expect(resolveAccountOnlyCloudPhase(base)).toBe("discovering");
    expect(resolveAccountOnlyCloudPhase({ ...base, refreshing: true })).toBe("discovering");
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        refreshing: true,
        hasCheckingEnvironment: true,
      }),
    ).toBe("discovering");
  });

  it("switches to connecting whenever an online auto-connectable computer is discovered", () => {
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        hasSettledDiscovery: true,
        hasAutoConnectableOnlineEnvironment: true,
      }),
    ).toBe("connecting");
  });

  it("shows waiting-for-computer after initial discovery settles with no connectable computers and avoids flicker during background polls", () => {
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        refreshing: false,
        hasSettledDiscovery: true,
      }),
    ).toBe("waiting-for-computer");

    // Background polling temporarily resets listed=false and refreshing=true.
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: false,
        refreshing: true,
        hasSettledDiscovery: true,
      }),
    ).toBe("waiting-for-computer");
  });

  it("shows waiting-for-computer immediately when discovery is offline or errored", () => {
    expect(resolveAccountOnlyCloudPhase({ ...base, hasListingError: true })).toBe(
      "waiting-for-computer",
    );
  });
});

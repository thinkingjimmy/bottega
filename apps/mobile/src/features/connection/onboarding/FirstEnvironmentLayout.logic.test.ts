/**
 * [INPUT]: Pure layout, gate decision, OAuth, device sorting, and input helpers from FirstEnvironmentLayout.logic.ts.
 * [OUTPUT]: Unit tests covering Portrait, Foldable (hinge), iPad Scheme B geometry, account-only gate, and OAuth/code helpers.
 * [POS]: Unit test suite for mobile onboarding logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BearerConnectionProfile,
  BearerConnectionTarget,
  RelayConnectionTarget,
  type ConnectionCatalogEntry,
} from "@t3tools/client-runtime/connection";
import { EnvironmentId, connectDeviceVerificationCode } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_MOBILE_CONNECT_AUTO_STATE,
  isAutoConnectBatchActive,
  resolveAccountOnlyAutoConnectStatus,
  selectMobileAutoConnectCandidates,
} from "../../apps/connect/mobileConnectAutoState";
import {
  CENTERED_SUBPAGE_MAX_WIDTH,
  deriveOnboardingLayout,
  hasSyncedEnvironment,
  heldDiscoveredComputers,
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
    expect(isLikelyEmailAddress("alex@example.com")).toBe(true);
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
    firstEnvironmentPending: undefined as boolean | undefined,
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

  it("holds fresh account-only setup until the first relay connection succeeds, while keeping offline Home for completed setup", () => {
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

    // Fresh setup where the computer was just registered but has not connected or been approved yet.
    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: true,
        hasConnections: true,
        hasRelayConnections: true,
        hasReadyRelayEnvironment: false,
        firstEnvironmentPending: undefined,
      }),
    ).toEqual({
      screen: "setup",
      shouldFinishSetup: false,
    });

    // Once the first relay connection succeeds, finish setup and enter Home.
    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: true,
        hasConnections: true,
        hasRelayConnections: true,
        hasReadyRelayEnvironment: true,
        firstEnvironmentPending: undefined,
      }),
    ).toEqual({
      screen: "product",
      shouldFinishSetup: true,
    });

    // Users who already completed setup can enter Home offline while computers are disconnected.
    expect(
      resolveFirstEnvironmentGateDecision({
        ...base,
        isSignedIn: true,
        hasConnections: true,
        hasRelayConnections: true,
        hasReadyRelayEnvironment: false,
        firstEnvironmentPending: false,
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
        firstEnvironmentPending: true,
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
        firstEnvironmentPending: true,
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

describe("hasSyncedEnvironment", () => {
  it("opens Home for one connected and synced computer and does not wait for a slower one", () => {
    const live = {
      environmentId: EnvironmentId.make("env-live"),
      isEnabled: true,
      isRelayManaged: true,
      connectionState: "connected",
    };
    const syncing = {
      environmentId: EnvironmentId.make("env-syncing"),
      isEnabled: true,
      isRelayManaged: true,
      connectionState: "connected",
    };
    const direct = {
      environmentId: EnvironmentId.make("env-direct"),
      isEnabled: true,
      isRelayManaged: false,
      connectionState: "connected",
    };
    const pending = new Set([syncing.environmentId]);
    const isShellPending = (environmentId: EnvironmentId) => pending.has(environmentId);

    expect(hasSyncedEnvironment([live, syncing], isShellPending, true)).toBe(true);
    expect(hasSyncedEnvironment([syncing], isShellPending, true)).toBe(false);
    expect(hasSyncedEnvironment([direct], isShellPending, true)).toBe(false);
    expect(hasSyncedEnvironment([direct], isShellPending, false)).toBe(true);
    expect(
      hasSyncedEnvironment([{ ...live, connectionState: "connecting" }], isShellPending, true),
    ).toBe(false);
    expect(hasSyncedEnvironment([{ ...live, isEnabled: false }], isShellPending, true)).toBe(false);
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
    isAutoConnecting: false,
    hasRetriableOnlineEnvironment: false,
    hasUnreachableComputer: false,
  } as const;

  it("stays in loading right after sign-in until initial relay discovery completes", () => {
    expect(resolveAccountOnlyCloudPhase(base)).toBe("loading");
    expect(resolveAccountOnlyCloudPhase({ ...base, refreshing: true })).toBe("loading");
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        refreshing: true,
        hasCheckingEnvironment: true,
      }),
    ).toBe("loading");
  });

  it("stays in loading while auto-connect is attempting an online computer", () => {
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        hasSettledDiscovery: true,
        isAutoConnecting: true,
      }),
    ).toBe("loading");

    const computerId = EnvironmentId.make("env-1");
    expect(
      resolveAccountOnlyAutoConnectStatus({
        userId: "user-1",
        candidateIds: [],
        autoState: {
          ...EMPTY_MOBILE_CONNECT_AUTO_STATE,
          userId: "user-1",
          attemptedIds: new Set([computerId]),
          connectingIds: new Set([computerId]),
        },
      }),
    ).toEqual({
      isConnecting: true,
      hasRetriable: false,
      hasFailure: false,
      lastError: null,
    });
  });

  it("offers retry instead of spinning forever when registration failed or setup was cancelled while the computer stays online", () => {
    const computerId = EnvironmentId.make("env-1");
    const failedStatus = resolveAccountOnlyAutoConnectStatus({
      userId: "user-1",
      candidateIds: [computerId],
      autoState: {
        ...EMPTY_MOBILE_CONNECT_AUTO_STATE,
        userId: "user-1",
        attemptedIds: new Set([computerId]),
        failedIds: new Set([computerId]),
        lastError: "Relay registration failed",
      },
    });
    expect(failedStatus).toEqual({
      isConnecting: false,
      hasRetriable: true,
      hasFailure: true,
      lastError: "Relay registration failed",
    });
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        hasSettledDiscovery: true,
        isAutoConnecting: failedStatus.isConnecting,
        hasRetriableOnlineEnvironment: failedStatus.hasRetriable,
      }),
    ).toBe("retry");

    // Cancelled setup leaves the computer attempted (not connecting, not failed) while discovery still reports it online.
    const cancelledStatus = resolveAccountOnlyAutoConnectStatus({
      userId: "user-1",
      candidateIds: [computerId],
      autoState: {
        ...EMPTY_MOBILE_CONNECT_AUTO_STATE,
        userId: "user-1",
        attemptedIds: new Set([computerId]),
      },
    });
    expect(cancelledStatus).toEqual({
      isConnecting: false,
      hasRetriable: true,
      hasFailure: false,
      lastError: null,
    });
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        hasSettledDiscovery: true,
        isAutoConnecting: cancelledStatus.isConnecting,
        hasRetriableOnlineEnvironment: cancelledStatus.hasRetriable,
      }),
    ).toBe("retry");

    // After resetting attempts on Try again, the phase returns to loading.
    const retryingStatus = resolveAccountOnlyAutoConnectStatus({
      userId: "user-1",
      candidateIds: [computerId],
      autoState: {
        ...EMPTY_MOBILE_CONNECT_AUTO_STATE,
        userId: "user-1",
        retryNonce: 1,
      },
    });
    expect(retryingStatus.isConnecting).toBe(true);
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        hasSettledDiscovery: true,
        isAutoConnecting: retryingStatus.isConnecting,
        hasRetriableOnlineEnvironment: retryingStatus.hasRetriable,
      }),
    ).toBe("loading");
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

    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        refreshing: true,
        hasSettledDiscovery: true,
        hasCheckingEnvironment: true,
      }),
    ).toBe("waiting-for-computer");
  });

  it("names an unreachable computer instead of asking to sign in, and holds that page during background polls", () => {
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        hasSettledDiscovery: true,
        hasUnreachableComputer: true,
      }),
    ).toBe("computer-unreachable");
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: false,
        refreshing: true,
        hasSettledDiscovery: true,
        hasUnreachableComputer: true,
      }),
    ).toBe("computer-unreachable");
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        refreshing: true,
        hasSettledDiscovery: true,
        hasCheckingEnvironment: true,
        hasUnreachableComputer: true,
      }),
    ).toBe("computer-unreachable");
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: true,
        refreshing: true,
        hasSettledDiscovery: true,
        hasCheckingEnvironment: true,
        hasUnreachableComputer: true,
        isAutoConnecting: true,
      }),
    ).toBe("loading");
  });

  it("keeps the retry page while a background listing empties the discovered list", () => {
    const computerId = EnvironmentId.make("env-1");
    const computer = { environmentId: computerId, label: "MacBook", availability: "online" };
    const held = heldDiscoveredComputers({
      current: [],
      settled: [computer],
      listingInFlight: true,
      hasListingError: false,
    });
    expect(held).toEqual([computer]);
    const status = resolveAccountOnlyAutoConnectStatus({
      userId: "user-1",
      candidateIds: held.map((entry) => entry.environmentId),
      autoState: {
        ...EMPTY_MOBILE_CONNECT_AUTO_STATE,
        userId: "user-1",
        attemptedIds: new Set([computerId]),
        failedIds: new Set([computerId]),
        lastError: "Relay registration failed",
      },
    });
    expect(
      resolveAccountOnlyCloudPhase({
        ...base,
        listed: false,
        refreshing: true,
        hasSettledDiscovery: true,
        isAutoConnecting: status.isConnecting,
        hasRetriableOnlineEnvironment: status.hasRetriable,
      }),
    ).toBe("retry");
    // A settled listing, a failed listing, and the first listing show what discovery holds.
    expect(
      heldDiscoveredComputers({
        current: [],
        settled: [computer],
        listingInFlight: false,
        hasListingError: false,
      }),
    ).toEqual([]);
    expect(
      heldDiscoveredComputers({
        current: [],
        settled: [computer],
        listingInFlight: true,
        hasListingError: true,
      }),
    ).toEqual([]);
    expect(
      heldDiscoveredComputers({
        current: [computer],
        settled: null,
        listingInFlight: true,
        hasListingError: false,
      }),
    ).toEqual([computer]);
  });

  it("shows waiting-for-computer immediately when discovery is offline or errored", () => {
    expect(resolveAccountOnlyCloudPhase({ ...base, hasListingError: true })).toBe(
      "waiting-for-computer",
    );
  });

  it("keeps computers with only a saved direct route eligible for relay auto-connect while skipping already relay-registered entries", () => {
    const directOnlyId = EnvironmentId.make("env-direct");
    const relayRegisteredId = EnvironmentId.make("env-relay");
    const catalogEntries = new Map<EnvironmentId, ConnectionCatalogEntry>([
      [
        directOnlyId,
        {
          target: new BearerConnectionTarget({
            connectionId: "bearer:env-direct",
            environmentId: directOnlyId,
            label: "MacBook",
          }),
          profile: Option.some(
            new BearerConnectionProfile({
              connectionId: "bearer:env-direct",
              environmentId: directOnlyId,
              label: "MacBook",
              httpBaseUrl: "http://192.0.2.10:3773",
              wsBaseUrl: "ws://192.0.2.10:3773",
            }),
          ),
          enabled: true,
        },
      ],
      [
        relayRegisteredId,
        {
          target: new RelayConnectionTarget({
            environmentId: relayRegisteredId,
            label: "Studio",
          }),
          profile: Option.none(),
          enabled: true,
        },
      ],
    ]);

    const candidates = selectMobileAutoConnectCandidates({
      discovered: [
        {
          environmentId: directOnlyId,
          label: "MacBook",
          availability: "online",
          protocolVersion: undefined,
        },
        {
          environmentId: relayRegisteredId,
          label: "Studio",
          availability: "online",
          protocolVersion: undefined,
        },
      ],
      catalogEntries,
      disconnectedEnvironmentIds: new Set(),
    });
    expect(candidates.map((candidate) => candidate.environmentId)).toEqual([directOnlyId]);
  });

  it("invalidates pending auto-connect batches across sign-out, account switch, or retry nonce updates", () => {
    const active = { ...EMPTY_MOBILE_CONNECT_AUTO_STATE, userId: "user-1", retryNonce: 2 };
    expect(isAutoConnectBatchActive(active, "user-1", 2)).toBe(true);
    expect(isAutoConnectBatchActive({ ...active, userId: null, retryNonce: 3 }, "user-1", 2)).toBe(
      false,
    );
    expect(
      isAutoConnectBatchActive({ ...active, userId: "user-2", retryNonce: 3 }, "user-1", 2),
    ).toBe(false);
    expect(isAutoConnectBatchActive({ ...active, retryNonce: 4 }, "user-1", 2)).toBe(false);
  });
});

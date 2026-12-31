/**
 * [INPUT]: Viewport size, safe area, foldable hinge geometry, onboarding auth/gate state, and input values.
 * [OUTPUT]: Pure Scheme B layout resolver, per-environment shell-sync readiness, held discovery listing, account-only gate decision, sign-out Welcome fade guard, OAuth redirect URI, device sorter, and sign-in factor selection.
 * [POS]: Logic module backing the redesigned mobile onboarding screens and their unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import type { VerticalHinge } from "../../../lib/layout";
import type { NativeLayoutMetrics } from "../../../lib/reserved-regions";

const WIDE_MIN_WIDTH = 720;
const WIDE_MIN_HEIGHT = 480;
const MIN_SPLIT_PANE_WIDTH = 300;
const WELCOME_LEFT_FRACTION = 0.43;
const WELCOME_LEFT_MIN_WIDTH = 360;
const WELCOME_LEFT_MAX_WIDTH = 464;
export const CENTERED_SUBPAGE_MAX_WIDTH = 400;
export const OTP_CODE_LENGTH = 6;

export type OnboardingLayoutMode =
  | "portrait-welcome"
  | "portrait-subpage"
  | "welcome-split"
  | "centered-sky";

export interface OnboardingLayout {
  readonly mode: OnboardingLayoutMode;
  readonly isWide: boolean;
  readonly isFoldable: boolean;
  readonly leftColumnWidth: number | null;
  readonly hingeGap: number;
  readonly contentMaxWidth: number | null;
}

function resolveVerticalHinge(input: {
  readonly width: number;
  readonly height: number;
  readonly safeAreaLeft: number;
  readonly safeAreaRight: number;
  readonly androidHinge: VerticalHinge | null;
  readonly nativeMetrics: NativeLayoutMetrics | null;
}): VerticalHinge | null {
  const candidate =
    input.androidHinge ??
    (() => {
      const division = input.nativeMetrics?.reservedRegions.find(
        (region) => region.kind === "division" && region.height >= input.height / 2,
      );
      return division ? { x: division.x, width: division.width } : null;
    })();
  if (!candidate) return null;
  const leftWidth = candidate.x - input.safeAreaLeft;
  const rightWidth = input.width - candidate.x - candidate.width - input.safeAreaRight;
  if (leftWidth < MIN_SPLIT_PANE_WIDTH || rightWidth < MIN_SPLIT_PANE_WIDTH) return null;
  return candidate;
}

/**
 * Scheme B responsive geometry:
 * - Portrait: pure sky welcome (bottom-anchored) and left-aligned subpages.
 * - Foldable / iPad Welcome: left vertically-centered actions clear of the hinge + right PC preview.
 * - Foldable / iPad Subpages: top-left Back + symmetrically centered content over pure sky.
 */
export function deriveOnboardingLayout(input: {
  readonly width: number;
  readonly height: number;
  readonly safeAreaLeft?: number;
  readonly safeAreaRight?: number;
  readonly androidHinge?: VerticalHinge | null;
  readonly nativeMetrics?: NativeLayoutMetrics | null;
  readonly isWelcome: boolean;
}): OnboardingLayout {
  const safeAreaLeft = input.safeAreaLeft ?? input.nativeMetrics?.safeArea.left ?? 0;
  const safeAreaRight = input.safeAreaRight ?? input.nativeMetrics?.safeArea.right ?? 0;
  const usableWidth = Math.max(0, input.width - safeAreaLeft - safeAreaRight);
  const hinge = resolveVerticalHinge({
    width: input.width,
    height: input.height,
    safeAreaLeft,
    safeAreaRight,
    androidHinge: input.androidHinge ?? null,
    nativeMetrics: input.nativeMetrics ?? null,
  });
  const isRegularNative =
    input.nativeMetrics?.horizontalSizeClass === "regular" &&
    usableWidth >= MIN_SPLIT_PANE_WIDTH * 2 &&
    input.height >= 400;
  const isWide =
    hinge !== null ||
    isRegularNative ||
    (input.width >= WIDE_MIN_WIDTH && input.height >= WIDE_MIN_HEIGHT);

  if (!isWide) {
    return {
      mode: input.isWelcome ? "portrait-welcome" : "portrait-subpage",
      isWide: false,
      isFoldable: false,
      leftColumnWidth: null,
      hingeGap: 0,
      contentMaxWidth: null,
    };
  }

  if (input.isWelcome) {
    const leftColumnWidth = hinge
      ? Math.max(MIN_SPLIT_PANE_WIDTH, Math.round(hinge.x - safeAreaLeft))
      : Math.round(
          Math.min(
            WELCOME_LEFT_MAX_WIDTH,
            Math.max(WELCOME_LEFT_MIN_WIDTH, usableWidth * WELCOME_LEFT_FRACTION),
          ),
        );
    return {
      mode: "welcome-split",
      isWide: true,
      isFoldable: hinge !== null || input.nativeMetrics?.hasHinge === true,
      leftColumnWidth,
      hingeGap: hinge ? Math.max(0, Math.round(hinge.width)) : 0,
      contentMaxWidth: null,
    };
  }

  return {
    mode: "centered-sky",
    isWide: true,
    isFoldable: hinge !== null || input.nativeMetrics?.hasHinge === true,
    leftColumnWidth: null,
    hingeGap: 0,
    contentMaxWidth: CENTERED_SUBPAGE_MAX_WIDTH,
  };
}

export type FirstEnvironmentGateDecision =
  | { readonly screen: "loading"; readonly shouldFinishSetup: false }
  | { readonly screen: "setup"; readonly shouldFinishSetup: false }
  | { readonly screen: "product"; readonly shouldFinishSetup: boolean };

export type SignOutWelcomeCoverPhase = "idle" | "covering" | "swapped";

export interface SignOutWelcomeCoverState {
  readonly coverPhase: SignOutWelcomeCoverPhase;
  readonly inSignedInProduct: boolean;
}

export const INITIAL_SIGN_OUT_WELCOME_COVER_STATE: SignOutWelcomeCoverState = {
  coverPhase: "idle",
  inSignedInProduct: false,
};

/**
 * Tracks whether the currently displayed workspace screen has been signed in, and starts the
 * sign-out cover fade only when leaving that workspace directly for Welcome/setup with no usable
 * environments left. Removing the last computer while staying signed in leaves product cleanly so
 * a later sign-out from setup never remounts the workspace.
 */
export function advanceSignOutWelcomeCoverState(
  prev: SignOutWelcomeCoverState,
  input: {
    readonly authLoaded: boolean;
    readonly isSignedIn: boolean;
    readonly decisionScreen: FirstEnvironmentGateDecision["screen"];
  },
): SignOutWelcomeCoverState {
  if (input.decisionScreen === "product") {
    return {
      coverPhase: "idle",
      inSignedInProduct: prev.inSignedInProduct || input.isSignedIn,
    };
  }
  if (
    prev.coverPhase === "idle" &&
    prev.inSignedInProduct &&
    input.authLoaded &&
    !input.isSignedIn &&
    input.decisionScreen === "setup"
  ) {
    return { coverPhase: "covering", inSignedInProduct: false };
  }
  if (prev.coverPhase === "idle") {
    return { coverPhase: "idle", inSignedInProduct: false };
  }
  return prev;
}

/**
 * Decides whether the root gate holds on a splash loader, shows onboarding/sign-in, or enters the product.
 * When accountOnly is enabled, unauthenticated users never enter the product and non-account connections
 * do not satisfy setup. A ready environment is connected and has finished its first shell sync,
 * so Home opens with its rows instead of a loading placeholder.
 */
export function resolveFirstEnvironmentGateDecision(input: {
  readonly accountOnly: boolean;
  readonly authLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly hasCachedAccount?: boolean | undefined;
  readonly isLoadingConnections: boolean;
  readonly isLoadingPreferences: boolean;
  readonly appearanceReady: boolean;
  readonly hasConnections: boolean;
  readonly hasRelayConnections: boolean;
  readonly hasReadyEnvironment: boolean;
  readonly hasReadyRelayEnvironment: boolean;
  readonly firstEnvironmentPending: boolean | undefined;
}): FirstEnvironmentGateDecision {
  const optimisticReturningAccount =
    input.accountOnly &&
    !input.authLoaded &&
    input.hasCachedAccount === true &&
    input.hasRelayConnections &&
    input.firstEnvironmentPending === false;

  if (
    input.isLoadingConnections ||
    input.isLoadingPreferences ||
    !input.appearanceReady ||
    (input.accountOnly && !input.authLoaded && !optimisticReturningAccount)
  ) {
    return { screen: "loading", shouldFinishSetup: false };
  }

  if (input.accountOnly) {
    if (!input.isSignedIn && !optimisticReturningAccount) {
      return { screen: "setup", shouldFinishSetup: false };
    }
    const setupCompleted = input.firstEnvironmentPending === false;
    const justConnected = !setupCompleted && input.hasReadyRelayEnvironment;
    const needsSetup = !input.hasRelayConnections || !setupCompleted;
    if (needsSetup && !justConnected) {
      return { screen: "setup", shouldFinishSetup: false };
    }
    return { screen: "product", shouldFinishSetup: justConnected };
  }

  const pending = input.firstEnvironmentPending === true;
  const justConnected = pending && input.hasReadyEnvironment;
  const needsSetup = !input.hasConnections || pending;
  if (needsSetup && !justConnected) {
    return { screen: "setup", shouldFinishSetup: false };
  }
  return { screen: "product", shouldFinishSetup: justConnected };
}

/**
 * Whether one enabled computer is connected and has finished its first shell sync.
 * A slower computer beside it does not hold Home back.
 */
export function hasSyncedEnvironment(
  environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly isEnabled: boolean;
    readonly isRelayManaged: boolean;
    readonly connectionState: string;
  }>,
  isShellPending: (environmentId: EnvironmentId) => boolean,
  relayOnly: boolean,
): boolean {
  return environments.some(
    (environment) =>
      environment.isEnabled &&
      (!relayOnly || environment.isRelayManaged) &&
      environment.connectionState === "connected" &&
      !isShellPending(environment.environmentId),
  );
}

/**
 * Builds the native `<scheme>://sso-callback` redirect URI so Expo Dev Client builds do not embed
 * Metro's LAN hostUri (e.g. `bottega-dev://192.168.x.x:8081sso-callback`) into Clerk OAuth redirects.
 */
export function resolveOAuthRedirectUri(
  scheme: string | ReadonlyArray<string> | undefined,
): string | undefined {
  const candidate = Array.isArray(scheme) ? scheme[0] : scheme;
  const trimmed = typeof candidate === "string" ? candidate.trim() : "";
  return trimmed.length > 0 ? `${trimmed}://sso-callback` : undefined;
}

export function resolveOAuthProviderOrder(
  platform: string,
): readonly ["oauth_google", "oauth_apple"] | readonly ["oauth_apple", "oauth_google"] {
  return platform === "android"
    ? (["oauth_google", "oauth_apple"] as const)
    : (["oauth_apple", "oauth_google"] as const);
}

/**
 * The computers the account-only pages read. Discovery empties its list when a listing starts,
 * so the pages keep the last settled listing until the new one returns. A failed listing and
 * the first listing show what discovery holds.
 */
export function heldDiscoveredComputers<T>(input: {
  readonly current: ReadonlyArray<T>;
  readonly settled: ReadonlyArray<T> | null;
  readonly listingInFlight: boolean;
  readonly hasListingError: boolean;
}): ReadonlyArray<T> {
  return input.settled !== null && input.listingInFlight && !input.hasListingError
    ? input.settled
    : input.current;
}

/**
 * Picks the best environment to show in first-run onboarding when multiple account computers
 * are registered: prefers a connected or actively connecting computer over an offline one.
 */
export function selectPrimaryOnboardingEnvironment<
  T extends {
    readonly isEnabled: boolean;
    readonly isRelayManaged: boolean;
    readonly connectionState: string;
    readonly connectionError: string | null;
  },
>(environments: ReadonlyArray<T>, accountOnly: boolean): T | undefined {
  const candidates = accountOnly
    ? environments.filter((entry) => entry.isRelayManaged)
    : environments;
  if (candidates.length === 0) return undefined;
  const rank = (entry: T): number => {
    if (entry.isEnabled && entry.connectionState === "connected") return 0;
    if (entry.isEnabled && entry.connectionState === "connecting") return 1;
    if (
      entry.isEnabled &&
      entry.connectionState === "reconnecting" &&
      entry.connectionError === null
    ) {
      return 2;
    }
    if (entry.isEnabled && entry.connectionState === "reconnecting") return 3;
    if (entry.isEnabled) return 4;
    return 5;
  };
  let best = candidates[0]!;
  let bestRank = rank(best);
  for (let index = 1; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    const candidateRank = rank(candidate);
    if (candidateRank < bestRank) {
      best = candidate;
      bestRank = candidateRank;
    }
  }
  return best;
}

export type AccountOnlyCloudPhase =
  | "loading"
  | "retry"
  | "add-account-route"
  | "app-update-required"
  | "computer-update-required"
  | "computer-unreachable"
  | "waiting-for-computer";

/**
 * Keeps sign-in in loading during initial discovery and bounded account-host adoption, offers
 * recovery when adoption fails or hosts are direct-only/removed/outdated, and preserves settled pages.
 */
export function resolveAccountOnlyCloudPhase(input: {
  readonly listed: boolean;
  readonly refreshing: boolean;
  readonly hasSettledDiscovery: boolean;
  readonly hasListingError: boolean;
  readonly hasCheckingEnvironment: boolean;
  readonly hasPendingAdoption: boolean;
  readonly adoptionTimedOut: boolean;
  readonly hasDirectOnlyAccountComputers: boolean;
  readonly hasRemovedComputersOnly: boolean;
  readonly hasClientOutdatedComputersOnly: boolean;
  readonly hasHostOutdatedComputersOnly: boolean;
  readonly hasUnreachableComputer: boolean;
}): AccountOnlyCloudPhase {
  if (input.hasPendingAdoption) {
    return input.adoptionTimedOut ? "retry" : "loading";
  }
  if (input.hasDirectOnlyAccountComputers) return "add-account-route";
  if (input.hasRemovedComputersOnly) return "retry";
  if (
    !input.hasSettledDiscovery &&
    !input.hasListingError &&
    (input.hasCheckingEnvironment || !input.listed || input.refreshing)
  ) {
    return "loading";
  }
  if (input.hasClientOutdatedComputersOnly) return "app-update-required";
  if (input.hasHostOutdatedComputersOnly) return "computer-update-required";
  return input.hasUnreachableComputer ? "computer-unreachable" : "waiting-for-computer";
}

export function sortOnboardingCloudEnvironments<T extends { readonly available: boolean }>(
  items: ReadonlyArray<T>,
): ReadonlyArray<T> {
  const online: T[] = [];
  const offline: T[] = [];
  for (const item of items) {
    if (item.available) online.push(item);
    else offline.push(item);
  }
  return [...online, ...offline];
}

export function resolveEmailSignInFactor(
  platform: string,
  factors: readonly { readonly strategy: string; readonly emailAddressId?: string }[] | null,
) {
  // A regular account can offer both methods. Keep its existing code flow.
  const email = factors?.find(
    (factor) => factor.strategy === "email_code" && factor.emailAddressId,
  );
  if (email?.emailAddressId) {
    return { strategy: "email_code", emailAddressId: email.emailAddressId } as const;
  }
  if (platform === "ios" && factors?.some((factor) => factor.strategy === "password")) {
    return { strategy: "password" } as const;
  }
  return null;
}

export function normalizeOtpCode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, OTP_CODE_LENGTH);
}

export function isLikelyEmailAddress(raw: string): boolean {
  const trimmed = raw.trim();
  const at = trimmed.indexOf("@");
  if (at <= 0 || at !== trimmed.lastIndexOf("@")) return false;
  const domain = trimmed.slice(at + 1);
  return domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

export interface VerificationCodeCell {
  readonly id: string;
  readonly character: string;
}

export interface VerificationCodeGroup {
  readonly id: string;
  readonly cells: ReadonlyArray<VerificationCodeCell>;
}

export function splitVerificationCodeGroups(code: string): ReadonlyArray<VerificationCodeGroup> {
  const parts = code
    .trim()
    .split(/[\s-]+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return [];
  const rawGroups =
    parts.length > 1
      ? parts
      : parts[0]!.length === 8
        ? [parts[0]!.slice(0, 4), parts[0]!.slice(4)]
        : parts[0]!.length === 6
          ? [parts[0]!.slice(0, 3), parts[0]!.slice(3)]
          : parts;
  return rawGroups.map((group, groupIndex) => ({
    id: `group-${groupIndex}`,
    cells: Array.from(group, (character, cellIndex) => ({
      id: `slot-${groupIndex}-${cellIndex}`,
      character,
    })),
  }));
}

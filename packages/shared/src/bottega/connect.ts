/**
 * [INPUT]: Discovered account computers, device roles, remembered disconnects, account profiles, and host settings.
 * [OUTPUT]: Pure rules for Connect auto-connection, pair directions, blocked-peer matching, account identity, device labels, generic device name rules, signed-out/disconnected peer access, view defaults, and copy checks.
 * [POS]: Shared Connect domain logic used by server, web, desktop, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DisconnectedConnectDevice, EnvironmentId } from "@t3tools/contracts";

export type ConnectDeviceRole = "host" | "computer" | "server" | "phone" | "tablet";
export type ConnectDirection = "both" | "outgoing" | "incoming" | "disconnected";
export type ConnectDeviceStatus =
  | "online"
  | "offline"
  | "disconnected"
  | "pending-approval"
  | "host-controller-only";

export interface AutoConnectCandidate {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly online: boolean;
  readonly compatible: boolean;
}

/**
 * Selects account computers that should auto-connect now.
 * Follows "connect all by default, disconnect one by one": every online compatible computer
 * on the account connects automatically unless it is this computer, already registered
 * (including disabled entries), remembered as disconnected, or already attempted.
 */
export function selectAutoConnectRelayEnvironments<T extends AutoConnectCandidate>(input: {
  readonly discovered: ReadonlyArray<T>;
  readonly localEnvironmentId: EnvironmentId | null;
  readonly registeredEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly disconnectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly attemptedEnvironmentIds?: ReadonlySet<EnvironmentId>;
}): ReadonlyArray<T> {
  return input.discovered.filter(
    (entry) =>
      entry.online &&
      entry.compatible &&
      entry.environmentId !== input.localEnvironmentId &&
      !input.registeredEnvironmentIds.has(entry.environmentId) &&
      !input.disconnectedEnvironmentIds.has(entry.environmentId) &&
      !input.attemptedEnvironmentIds?.has(entry.environmentId),
  );
}

/** Valid direction choices shown in the detail card for each device role. */
export function availableDirectionsForRole(
  role: ConnectDeviceRole,
): ReadonlyArray<ConnectDirection> {
  switch (role) {
    case "computer":
      return ["both", "outgoing", "incoming", "disconnected"];
    case "phone":
    case "tablet":
      return ["incoming", "disconnected"];
    case "server":
      return ["outgoing", "disconnected"];
    case "host":
      return [];
  }
}

/** When this computer only controls others, any incoming option is disabled. */
export function isDirectionDisabled(
  direction: ConnectDirection,
  hostControllerOnly: boolean,
): boolean {
  if (!hostControllerOnly) return false;
  return direction === "both" || direction === "incoming";
}

/** Computes the active pair direction from outgoing and incoming states. */
export function resolveConnectDirection(input: {
  readonly role: ConnectDeviceRole;
  readonly outgoingEnabled: boolean;
  readonly incomingAllowed: boolean;
  readonly hostControllerOnly: boolean;
}): ConnectDirection {
  const effectiveIncoming = input.incomingAllowed && !input.hostControllerOnly;
  switch (input.role) {
    case "phone":
    case "tablet":
      return effectiveIncoming ? "incoming" : "disconnected";
    case "server":
      return input.outgoingEnabled ? "outgoing" : "disconnected";
    case "computer":
      if (input.outgoingEnabled && effectiveIncoming) return "both";
      if (input.outgoingEnabled) return "outgoing";
      if (effectiveIncoming) return "incoming";
      return "disconnected";
    case "host":
      return "disconnected";
  }
}

export interface ConnectAccountUserLike {
  readonly fullName?: string | null | undefined;
  readonly firstName?: string | null | undefined;
  readonly lastName?: string | null | undefined;
  readonly username?: string | null | undefined;
  readonly primaryEmailAddress?:
    | { readonly emailAddress?: string | null | undefined }
    | null
    | undefined;
  readonly hasImage?: boolean | null | undefined;
  readonly imageUrl?: string | null | undefined;
}

export interface ConnectAccountIdentity {
  readonly name: string | null;
  readonly email: string | null;
  readonly displayName: string | null;
  readonly initial: string;
  readonly avatarUrl: string | null;
}

function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

/**
 * Resolves user-facing account identity across web, desktop, and mobile:
 * prefers profile name or username over raw email and exposes real OAuth/uploaded avatars.
 */
export function resolveConnectAccountIdentity(
  user: ConnectAccountUserLike | null | undefined,
  fallbackInitial = "B",
): ConnectAccountIdentity {
  const joinedName = trimmedOrNull(
    [trimmedOrNull(user?.firstName), trimmedOrNull(user?.lastName)].filter(Boolean).join(" "),
  );
  const name = trimmedOrNull(user?.fullName) ?? joinedName ?? trimmedOrNull(user?.username);
  const email = trimmedOrNull(user?.primaryEmailAddress?.emailAddress);
  const displayName = name ?? email;
  const firstChar = [...(displayName ?? fallbackInitial)][0] ?? fallbackInitial;
  const avatarUrl = user?.hasImage ? trimmedOrNull(user.imageUrl) : null;
  return {
    name,
    email,
    displayName,
    initial: firstChar.toUpperCase(),
    avatarUrl,
  };
}

/** Splits host display name and suffix so long names truncate without hiding the suffix. */
export function splitHostDisplayName(
  name: string,
  suffix: string,
): { readonly name: string; readonly suffix: string } {
  const trimmed = name.trim();
  const normalizedSuffix = suffix.trim();
  if (normalizedSuffix && trimmed.endsWith(normalizedSuffix)) {
    return {
      name: trimmed.slice(0, trimmed.length - normalizedSuffix.length).trimEnd(),
      suffix: normalizedSuffix,
    };
  }
  return { name: trimmed, suffix: normalizedSuffix };
}

/** Beyond 6 devices, default to the list view while still allowing a manual switch to the map. */
const CONNECT_MAP_MAX_DEFAULT_DEVICES = 6;

export function shouldDefaultToListView(totalDeviceCount: number): boolean {
  return totalDeviceCount > CONNECT_MAP_MAX_DEFAULT_DEVICES;
}

export function addRememberedId<T extends string>(list: ReadonlyArray<T>, id: T): ReadonlyArray<T> {
  return list.includes(id) ? list : [...list, id];
}

export function removeRememberedId<T extends string>(
  list: ReadonlyArray<T>,
  id: T,
): ReadonlyArray<T> {
  return list.filter((entry) => entry !== id);
}

export function upsertDisconnectedDevice(
  list: ReadonlyArray<DisconnectedConnectDevice>,
  device: DisconnectedConnectDevice,
): ReadonlyArray<DisconnectedConnectDevice> {
  const filtered = list.filter(
    (entry) =>
      entry.key !== device.key &&
      (device.environmentId === undefined || entry.environmentId !== device.environmentId),
  );
  return [...filtered, device];
}

export function removeDisconnectedDevice(
  list: ReadonlyArray<DisconnectedConnectDevice>,
  match: { readonly key?: string; readonly environmentId?: EnvironmentId },
): ReadonlyArray<DisconnectedConnectDevice> {
  return list.filter(
    (entry) =>
      (match.key === undefined || entry.key !== match.key) &&
      (match.environmentId === undefined || entry.environmentId !== match.environmentId),
  );
}

/**
 * Checks whether an incoming Connect peer is blocked by either its DPoP proof-key
 * thumbprint or its reported computer environment ID.
 */
export function isConnectPeerBlocked(
  blockedConnectPeers: ReadonlyArray<string>,
  peer: {
    readonly proofKeyThumbprint?: string | null | undefined;
    readonly environmentId?: string | null | undefined;
  },
): boolean {
  if (blockedConnectPeers.length === 0) return false;
  return (
    (peer.proofKeyThumbprint != null && blockedConnectPeers.includes(peer.proofKeyThumbprint)) ||
    (peer.environmentId != null && blockedConnectPeers.includes(peer.environmentId))
  );
}

export type GenericConnectDeviceName =
  | "iphone"
  | "ipad"
  | "android-phone"
  | "android-tablet"
  | "phone"
  | "tablet";

/** A label that names the app, not the device. Older mobile builds send these. */
export function isGenericClientLabel(label: string | null | undefined): boolean {
  const trimmed = label?.trim().toLowerCase();
  if (!trimmed) return true;
  return trimmed === "bottega mobile" || trimmed === "t3 code mobile";
}

/** Names a phone or tablet whose client reported no real device name. */
export function genericConnectDeviceName(
  role: "phone" | "tablet",
  os: string | null | undefined,
): GenericConnectDeviceName {
  const normalized = os?.trim().toLowerCase();
  if (normalized === "ios" || normalized === "ipados") {
    return role === "phone" ? "iphone" : "ipad";
  }
  if (normalized === "android") {
    return role === "phone" ? "android-phone" : "android-tablet";
  }
  return role;
}

export interface ConnectPeerRules {
  readonly blockedConnectPeers: ReadonlyArray<string>;
  readonly disconnectedConnectDevices: ReadonlyArray<{ readonly key: string }>;
  readonly signedOutConnectDevices: ReadonlyArray<{
    readonly key: string;
    readonly signInId?: string | undefined;
  }>;
}

export interface ConnectPeer {
  readonly proofKeyThumbprint?: string | null | undefined;
  readonly environmentId?: string | null | undefined;
  readonly signInId?: string | null | undefined;
}

/** A remembered "Disconnect": stays refused until the user reconnects it on this computer. */
export function isConnectPeerDisconnected(
  rules: Pick<ConnectPeerRules, "blockedConnectPeers" | "disconnectedConnectDevices">,
  peer: ConnectPeer,
): boolean {
  if (peer.environmentId != null && rules.blockedConnectPeers.includes(peer.environmentId)) {
    return true;
  }
  return (
    peer.proofKeyThumbprint != null &&
    rules.blockedConnectPeers.includes(peer.proofKeyThumbprint) &&
    rules.disconnectedConnectDevices.some((entry) => entry.key === peer.proofKeyThumbprint)
  );
}

/**
 * Access decision for an incoming Connect peer. A signed-out device is refused while it
 * presents the sign-in id it was remembered with (or none) and let back in when its
 * sign-in id changed, which means the account signed in on it again. A remembered
 * disconnect is refused regardless of the sign-in id.
 */
export function resolveConnectPeerAccess(
  rules: ConnectPeerRules,
  peer: ConnectPeer,
): "allowed" | "disconnected" | "signed-out" {
  if (isConnectPeerDisconnected(rules, peer)) return "disconnected";
  const key = peer.proofKeyThumbprint;
  if (key == null) return "allowed";
  const recorded = rules.signedOutConnectDevices.find((entry) => entry.key === key);
  // A disconnected key never reaches this: the guard above already returned.
  const legacy = recorded === undefined && rules.blockedConnectPeers.includes(key);
  if (recorded === undefined && !legacy) return "allowed";
  const rememberedSignInId = recorded?.signInId;
  const presented = peer.signInId?.trim();
  // An id-less entry still has to learn which sign-in it signed out: it adopts the
  // first id the device presents (see adoptSignedOutSignInId) and refuses until then.
  if (rememberedSignInId === undefined) return "signed-out";
  if (presented && presented !== rememberedSignInId) return "allowed";
  return "signed-out";
}

/**
 * The signed-out list after an id-less entry adopts the sign-in id the device just
 * presented; null when nothing changes. The computer writes the result back so the
 * sign-in the user signed out stays refused, and only a later, different id is let in.
 */
export function adoptSignedOutSignInId(
  rules: ConnectPeerRules,
  peer: ConnectPeer,
): ReadonlyArray<{ readonly key: string; readonly signInId?: string }> | null {
  if (isConnectPeerDisconnected(rules, peer)) return null;
  const key = peer.proofKeyThumbprint;
  const presented = peer.signInId?.trim();
  if (key == null || !presented) return null;
  const recorded = rules.signedOutConnectDevices.find((entry) => entry.key === key);
  const legacy = recorded === undefined && rules.blockedConnectPeers.includes(key);
  if (recorded === undefined && !legacy) return null;
  if (recorded?.signInId !== undefined) return null;
  return [
    ...rules.signedOutConnectDevices
      .filter((entry) => entry.key !== key)
      .map((entry) =>
        entry.signInId === undefined
          ? { key: entry.key }
          : { key: entry.key, signInId: entry.signInId },
      ),
    { key, signInId: presented },
  ];
}

/**
 * Terms that must not appear in user-visible Connect UI copy (PRD §8.6).
 * Technical terms in explanatory parentheses are stripped before checking.
 */
const PRD_FORBIDDEN_CONNECT_TERMS = [
  "environment",
  "server",
  "host",
  "bottega connect",
  "relay",
  "配对",
  "wi-fi",
  "wi‑fi",
  "tunnel",
  "webhook",
  "load balancing",
] as const;

export function findForbiddenConnectTerms(text: string): ReadonlyArray<string> {
  // PRD §8.6 allows technical terms only inside explanatory parentheses if truly needed.
  const withoutParens = text.replace(/\([^)]*\)|（[^）]*）/gu, " ").toLowerCase();
  const hits: string[] = [];
  for (const term of PRD_FORBIDDEN_CONNECT_TERMS) {
    const pattern = /^[a-z -]+$/u.test(term)
      ? new RegExp(`\\b${term.replace(/[-/\\^$*+?.()|[\]{}]/gu, "\\$&")}\\b`, "i")
      : new RegExp(term.replace(/[-/\\^$*+?.()|[\]{}]/gu, "\\$&"), "i");
    if (pattern.test(withoutParens)) {
      hits.push(term);
    }
  }
  return hits;
}

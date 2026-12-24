/**
 * [INPUT]: Device roles, remembered disconnects, account profiles, and host settings.
 * [OUTPUT]: Pure rules for Connect pair directions, blocked-peer matching, account identity, device labels, generic device name rules, signed-out/disconnected peer access, shared connector line tokens, view defaults, and copy checks.
 * [POS]: Shared Connect domain logic used by server, web, desktop, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ConnectDeviceCustomization,
  DisconnectedConnectDevice,
  SignedOutConnectDevice,
} from "@t3tools/contracts/settings";

export type ConnectDeviceRole = "host" | "computer" | "server" | "phone" | "tablet";
export type ConnectDirection = "both" | "outgoing" | "incoming" | "disconnected";
/** Remote control state of a computer: "unknown" (no relay listing) is treated like "on". */
export type ConnectDeviceRemoteControl = "on" | "off" | "unknown";
export type ConnectDeviceStatus =
  | "online"
  | "connecting"
  | "reconnecting"
  | "offline"
  | "disconnected"
  | "pending-approval"
  | "host-controller-only";

/**
 * Valid direction choices shown in the detail card for each device role.
 * Between computers there are no direction options: use is automatic while the peer's
 * remote control is on. Only phones, tablets, and computers whose remote control is off
 * (they can only use this computer, never be used) keep the phone-style choice.
 */
export function availableDirectionsForRole(
  role: ConnectDeviceRole,
  remoteControl: ConnectDeviceRemoteControl = "unknown",
): ReadonlyArray<ConnectDirection> {
  switch (role) {
    case "computer":
      return remoteControl === "off" ? ["incoming", "disconnected"] : [];
    case "phone":
    case "tablet":
      return ["incoming", "disconnected"];
    case "server":
      return [];
    case "host":
      return [];
  }
}

/**
 * Disables direction options that are unavailable on this computer:
 * - incoming options when this computer only controls others
 * - outgoing options when this computer has no outgoing route to that device
 */
export function isDirectionDisabled(
  direction: ConnectDirection,
  hostControllerOnly: boolean,
  options?: { readonly outgoingAvailable?: boolean | undefined },
): boolean {
  if (hostControllerOnly && (direction === "both" || direction === "incoming")) {
    return true;
  }
  if (options?.outgoingAvailable === false && (direction === "both" || direction === "outgoing")) {
    return true;
  }
  return false;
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

/** Shared SVG connector line style tokens aligned across desktop, web, and mobile Connect maps. */
export const CONNECT_WARNING_LINE_DASH = "3 4";
export const CONNECT_OFFLINE_LINE_DASH = "4 5";
export const CONNECT_DISCONNECTED_LINE_DASH = "2 5";
export const CONNECT_DISCONNECTED_LINE_OPACITY = 0.45;
export const CONNECT_DIMMED_LINE_OPACITY = 0.35;
export const CONNECT_LINE_STROKE_WIDTH = 1.5;
export const CONNECT_SELECTED_LINE_STROKE_WIDTH = 2.1;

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
    readonly environmentId?: EnvironmentId | undefined;
  }>;
}

function cloneSignedOutEntry(entry: {
  readonly key: string;
  readonly signInId?: string | undefined;
  readonly environmentId?: EnvironmentId | undefined;
}): SignedOutConnectDevice {
  return {
    key: entry.key,
    ...(entry.signInId !== undefined ? { signInId: entry.signInId } : {}),
    ...(entry.environmentId !== undefined ? { environmentId: entry.environmentId } : {}),
  };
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
): ReadonlyArray<SignedOutConnectDevice> | null {
  if (isConnectPeerDisconnected(rules, peer)) return null;
  const key = peer.proofKeyThumbprint;
  const presented = peer.signInId?.trim();
  if (key == null || !presented) return null;
  const recorded = rules.signedOutConnectDevices.find((entry) => entry.key === key);
  const legacy = recorded === undefined && rules.blockedConnectPeers.includes(key);
  if (recorded === undefined && !legacy) return null;
  if (recorded?.signInId !== undefined) return null;
  return [
    ...rules.signedOutConnectDevices.filter((entry) => entry.key !== key).map(cloneSignedOutEntry),
    {
      key,
      signInId: presented,
      ...(recorded?.environmentId !== undefined ? { environmentId: recorded.environmentId } : {}),
    },
  ];
}

/**
 * Adopts the presented sign-in id for an id-less or legacy blocked sign-out entry,
 * migrating the legacy key out of `blockedConnectPeers`.
 */
export function adoptSignedOutConnectRules(
  rules: ConnectPeerRules,
  peer: ConnectPeer,
): {
  readonly blockedConnectPeers: ReadonlyArray<string>;
  readonly signedOutConnectDevices: ReadonlyArray<SignedOutConnectDevice>;
} | null {
  const signedOutConnectDevices = adoptSignedOutSignInId(rules, peer);
  if (signedOutConnectDevices === null || peer.proofKeyThumbprint == null) return null;
  return {
    blockedConnectPeers: removeRememberedId(rules.blockedConnectPeers, peer.proofKeyThumbprint),
    signedOutConnectDevices,
  };
}

export interface SupersededSignedOutRule {
  readonly key: string;
  readonly signInId?: string | undefined;
  readonly legacyBlocked?: boolean | undefined;
}

/**
 * Identifies the exact sign-out rule that an allowed Connect peer exchange supersedes,
 * or null when no stale rule applies.
 */
export function findSupersededSignedOutRule(
  rules: ConnectPeerRules,
  peer: ConnectPeer,
): SupersededSignedOutRule | null {
  const key = peer.proofKeyThumbprint;
  if (key == null) return null;
  if (resolveConnectPeerAccess(rules, peer) !== "allowed") return null;
  const recorded = rules.signedOutConnectDevices.find((entry) => entry.key === key);
  if (recorded !== undefined) {
    return recorded.signInId === undefined
      ? { key: recorded.key }
      : { key: recorded.key, signInId: recorded.signInId };
  }
  if (rules.blockedConnectPeers.includes(key)) {
    return { key, legacyBlocked: true };
  }
  return null;
}

/**
 * Clears obsolete sign-out state once the peer is allowed back in with a newer sign-in id.
 * When `expected` is provided, only removes the entry if that exact rule still matches under
 * the settings lock so a newer concurrent sign-out is never erased by an older exchange.
 */
export function clearSignedOutConnectPeer(
  rules: ConnectPeerRules,
  peer: ConnectPeer,
  expected?: SupersededSignedOutRule,
): {
  readonly blockedConnectPeers: ReadonlyArray<string>;
  readonly signedOutConnectDevices: ReadonlyArray<SignedOutConnectDevice>;
} | null {
  const key = peer.proofKeyThumbprint;
  if (key == null) return null;
  if (expected !== undefined && expected.key !== key) return null;
  if (resolveConnectPeerAccess(rules, peer) !== "allowed") return null;
  const recorded = rules.signedOutConnectDevices.find((entry) => entry.key === key);
  const hasLegacyBlock = rules.blockedConnectPeers.includes(key);
  if (recorded === undefined && !hasLegacyBlock) return null;
  if (expected !== undefined) {
    if (expected.legacyBlocked) {
      if (recorded !== undefined || !hasLegacyBlock) return null;
    } else if (recorded === undefined || recorded.signInId !== expected.signInId) {
      return null;
    }
  }
  return {
    blockedConnectPeers: removeRememberedId(rules.blockedConnectPeers, key),
    signedOutConnectDevices: rules.signedOutConnectDevices
      .filter((entry) => entry.key !== key)
      .map(cloneSignedOutEntry),
  };
}

/**
 * Settings patch applied when a user chooses "Sign it out of my account" for a Connect device.
 * Records the device's proof key + last known sign-in id so it stays refused until it signs in
 * again with a fresh session, drops remembered disconnects/blocks and stale customizations.
 */
export function resolveSignOutHostSettingsPatch(
  settings: {
    readonly blockedConnectPeers: ReadonlyArray<string>;
    readonly disconnectedConnectDevices: ReadonlyArray<DisconnectedConnectDevice>;
    readonly signedOutConnectDevices: ReadonlyArray<SignedOutConnectDevice>;
    readonly connectDeviceCustomizations?: Readonly<Record<string, ConnectDeviceCustomization>>;
  },
  device: {
    readonly id?: string | null | undefined;
    readonly key?: string | null | undefined;
    readonly environmentId?: EnvironmentId | null | undefined;
    readonly proofKeyThumbprint?: string | null | undefined;
    readonly signInId?: string | null | undefined;
  },
): {
  readonly blockedConnectPeers: Array<string>;
  readonly disconnectedConnectDevices: Array<DisconnectedConnectDevice>;
  readonly signedOutConnectDevices: Array<SignedOutConnectDevice>;
  readonly connectDeviceCustomizations?: Record<string, null>;
} {
  let nextBlocked = [...settings.blockedConnectPeers];
  let nextDisconnected = [...settings.disconnectedConnectDevices];
  const removalKeys = new Set<string>();
  const deviceKey = device.key?.trim() || device.id?.trim() || null;
  if (deviceKey) removalKeys.add(deviceKey);
  if (device.proofKeyThumbprint) removalKeys.add(device.proofKeyThumbprint);
  if (device.environmentId) removalKeys.add(device.environmentId);

  for (const key of removalKeys) {
    nextBlocked = [...removeRememberedId(nextBlocked, key)];
    nextDisconnected = [...removeDisconnectedDevice(nextDisconnected, { key })];
  }
  if (device.environmentId) {
    nextDisconnected = [
      ...removeDisconnectedDevice(nextDisconnected, { environmentId: device.environmentId }),
    ];
  }

  let nextSignedOut = [...settings.signedOutConnectDevices];
  const proofKey = device.proofKeyThumbprint ?? null;
  if (proofKey) {
    const existing = nextSignedOut.find((entry) => entry.key === proofKey);
    const normalizedSignInId = device.signInId?.trim() || existing?.signInId;
    const resolvedEnvironmentId = device.environmentId ?? existing?.environmentId;
    nextSignedOut = [
      ...nextSignedOut.filter((entry) => entry.key !== proofKey),
      {
        key: proofKey,
        ...(normalizedSignInId ? { signInId: normalizedSignInId } : {}),
        ...(resolvedEnvironmentId ? { environmentId: resolvedEnvironmentId } : {}),
      },
    ];
  }

  const existingCustomizations = settings.connectDeviceCustomizations ?? {};
  const clearedCustomizations: Record<string, null> = {};
  for (const key of removalKeys) {
    if (Object.hasOwn(existingCustomizations, key)) {
      clearedCustomizations[key] = null;
    }
  }

  return {
    blockedConnectPeers: nextBlocked,
    disconnectedConnectDevices: nextDisconnected,
    signedOutConnectDevices: nextSignedOut,
    ...(Object.keys(clearedCustomizations).length > 0
      ? { connectDeviceCustomizations: clearedCustomizations }
      : {}),
  };
}

/**
 * Terms that must not appear in user-visible Connect UI copy (PRD §8.6).
 * Technical terms in explanatory parentheses are stripped before checking.
 * "Bottega Connect" is not one of them: it is the name of what the user buys, the name on
 * the receipt, so the plan line of the account card says it.
 */
const PRD_FORBIDDEN_CONNECT_TERMS = [
  "environment",
  "server",
  "host",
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

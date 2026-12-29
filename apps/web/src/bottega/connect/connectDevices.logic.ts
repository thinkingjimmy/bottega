/**
 * [INPUT]: Local host state, outgoing environments, relay-discovered computers, incoming access devices, and persisted removed environment IDs.
 * [OUTPUT]: Unified Connect stage, the retained account-list reading, deduplicated device list, active peer predicate, sidebar connected-device count, account/outgoing recovery state resolvers, sequenced direction-change runner, map coordinates, role/direction helpers, and the turn-off overlay that reads a computer the listing has not caught up with like one the listing shows as off.
 * [POS]: Pure presentation and orchestration model for the redesigned desktop and web Connect page.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isRelayOnlyConnection,
  resolveEnvironmentIncompatibility,
  type ConnectIncompatibility,
} from "@t3tools/client-runtime/bottega/connect-compatibility";
import {
  hasConnectRelayRoute,
  resolveDiagnosisServerVersion,
} from "@t3tools/client-runtime/bottega/connect-refusal";
import {
  managedRouteIssue,
  type EnvironmentListAvailability,
  resolveEnvironmentAvailability,
} from "@t3tools/client-runtime/bottega/environment-availability";
import { type EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import type { Discovery } from "@t3tools/client-runtime/relay";
import type { AuthAccessSnapshot, AuthPairingLink } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ConnectPeerRefusalReason } from "@t3tools/contracts/bottega";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import {
  resolveEnvironmentDisplayName,
  resolveEnvironmentMachineKind,
} from "@t3tools/contracts/server";
import type { DisconnectedConnectDevice } from "@t3tools/contracts/settings";
import * as Option from "effect/Option";
import type { useGT } from "gt-react";
import {
  addRememberedId,
  genericConnectDeviceName,
  isConnectPeerDisconnected,
  isGenericClientLabel,
  removeDisconnectedDevice,
  removeRememberedId,
  resolveConnectDirection,
  upsertDisconnectedDevice,
  type ConnectDeviceRemoteControl,
  type ConnectDeviceRole,
  type ConnectDeviceStatus,
  type ConnectDirection,
  type GenericConnectDeviceName,
} from "@t3tools/shared/bottega/connect";
import {
  incomingDevices as projectIncomingDevices,
  type IncomingDevice,
  sharingClientMetadata,
} from "~/bottega/access/accessState";
import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import type { EnvironmentPresentation } from "~/state/environments";

export type ConnectStage = "signed-out" | "no-devices" | "connected";

export const CONNECT_PICKABLE_ICONS = [
  "laptop",
  "desktop",
  "server",
  "cloud",
] as const satisfies ReadonlyArray<EnvironmentMachineKind>;

export interface ConnectDeviceItem {
  readonly id: string;
  readonly role: ConnectDeviceRole;
  readonly name: string;
  readonly icon: EnvironmentMachineKind | "phone" | "tablet";
  readonly os: string | null;
  readonly version: string | null;
  readonly updateVersion: string | null;
  readonly status: ConnectDeviceStatus;
  readonly direction: ConnectDirection;
  readonly online: boolean;
  readonly compatible: boolean;
  readonly incompatibility: ConnectIncompatibility | null;
  readonly connectRefusal?: ConnectPeerRefusalReason | null;
  readonly signInId?: string | null;
  readonly lastSeenAt: number | null;
  readonly environmentId: EnvironmentId | null;
  readonly environment: EnvironmentPresentation | null;
  readonly discovered: Discovery.RelayDiscoveredEnvironment | null;
  readonly incoming: IncomingDevice | null;
  readonly pendingRequest: AuthPairingLink | null;
  readonly proofKeyThumbprint: string | null;
  readonly relayManaged: boolean;
  readonly traceId: string | null;
  readonly controllerOnly: boolean;
  /** Remote control of a computer; "unknown" for phones, tablets, pending requests, and unlisted peers. */
  readonly remoteControl: ConnectDeviceRemoteControl;
  /**
   * This computer only: the account's plan paused its remote control. It reads "off" for
   * everything that asks whether a device can reach it, and "paused" for the user.
   */
  readonly remoteControlPaused?: boolean;
  /** Outgoing availability of a peer; the offline-style labels read from it. */
  readonly outgoingAvailability?: EnvironmentListAvailability;
  readonly managedIssue?: ReturnType<typeof managedRouteIssue>;
  /** This host holds a disconnect rule for the device. */
  readonly incomingBlocked: boolean;
}

/**
 * The offline-style status text of a peer in the map, the list, and the detail panel: a computer
 * whose remote control is off, or paused by the account's plan, is not offline; everything else
 * keeps the Offline reading.
 */
export function connectDevicePeerOfflineLabel(
  device: Pick<ConnectDeviceItem, "outgoingAvailability">,
  gt: ReturnType<typeof useGT>,
  /** For a map node, which is too narrow for the full words in some languages. */
  brief = false,
): string {
  switch (device.outgoingAvailability) {
    case "unreachable":
      return gt`Temporarily unavailable`;
    case "restricted":
      return gt`No connection allowed on this network`;
    case "authorization":
      return gt`Waiting for authorization`;
    case "syncing":
      return gt`Updating progress`;
    case "remoteControlOff":
      return gt`Remote control off`;
    // The account's plan has ended: the computer is not offline, and it comes back by itself.
    case "remoteControlPaused":
      return brief ? gt`Paused` : gt`Remote control paused`;
    default:
      return gt`Offline`;
  }
}

/** This computer's remote control line: "paused" when the account's plan paused it, else "off". */
export function connectHostRemoteControlOffLabel(
  host: Pick<ConnectDeviceItem, "remoteControlPaused">,
  gt: ReturnType<typeof useGT>,
): string {
  return host.remoteControlPaused === true ? gt`Remote control paused` : gt`Remote control off`;
}

export function resolveConnectStage(input: {
  readonly signedIn: boolean;
  readonly hostLinked: boolean;
  readonly peerCount: number;
  /**
   * This computer is the viewer's and its remote control does not read on: it is off, it is
   * not linked yet, or its link state has not loaded.
   */
  readonly thisComputerReadsOff: boolean;
  /** The account's list of computers is loaded. */
  readonly accountComputersListed: boolean;
}): ConnectStage {
  if (!input.signedIn && !input.hostLinked) return "signed-out";
  if (input.peerCount > 0) return "connected";
  // bottega: the guide's first step asks a computer that reads off to turn remote control on.
  // That is right only for the account's one computer: a second computer uses the first as it
  // is. Until the list is loaded the two look the same, so the computer keeps its own card.
  return input.thisComputerReadsOff && !input.accountComputersListed ? "connected" : "no-devices";
}

/**
 * A refresh clears the account's list until it answers. The answer that was loaded stays the
 * page's answer meanwhile, so a refresh does not move a computer that reads off from the guide
 * to its own card and back. It stays only for the account it was loaded for.
 */
export function retainAccountComputersListed(
  previous: { readonly accountId: string | null; readonly listed: boolean },
  accountId: string | null,
  discovery: Pick<Discovery.RelayEnvironmentDiscoveryState, "listed" | "refreshing">,
): boolean {
  return (
    discovery.listed ||
    (discovery.refreshing && previous.listed && previous.accountId === accountId)
  );
}

export type ConnectAccountCardNotice =
  | "sign-in-failed"
  | "sign-in-unavailable"
  | "session-signed-out"
  | "account-mismatch"
  | "host-unlinked"
  | "out-of-computers"
  | "host-error"
  | "discovery-error";

export function resolveConnectAccountCardNotice(input: {
  readonly hosted: boolean;
  readonly controllerOnly: boolean;
  readonly signInStatus: "unavailable" | "loading" | "failed" | "ready";
  readonly viewerSignedIn: boolean;
  readonly viewerUserIdKnown: boolean;
  readonly hostLinked: boolean;
  readonly hostActive: boolean;
  readonly hostLoading: boolean;
  readonly viewerMatchesHost: boolean;
  readonly hostDenial: string | null;
  readonly outOfComputers: boolean;
  readonly hostError: string | null;
  readonly discoveryOffline: boolean;
  readonly discoveryError: string | null;
  readonly discoveryRefreshing: boolean;
}): ConnectAccountCardNotice | null {
  if (input.signInStatus === "failed") {
    return "sign-in-failed";
  }
  if (input.signInStatus === "unavailable" && input.hostLinked) {
    return "sign-in-unavailable";
  }
  if (!input.viewerSignedIn && input.hostLinked && input.signInStatus === "ready") {
    return "session-signed-out";
  }
  if (
    input.viewerSignedIn &&
    input.hostLinked &&
    input.viewerUserIdKnown &&
    !input.viewerMatchesHost
  ) {
    return "account-mismatch";
  }
  if (input.outOfComputers) {
    return "out-of-computers";
  }
  if (
    Boolean(input.hostError) ||
    (!input.hosted &&
      !input.hostActive &&
      !input.controllerOnly &&
      !input.hostLoading &&
      Boolean(input.hostDenial))
  ) {
    return "host-error";
  }
  if (
    !input.hosted &&
    !input.controllerOnly &&
    input.viewerSignedIn &&
    !input.hostLoading &&
    // bottega: a linked computer whose remote control is off is a normal state, not a problem.
    !input.hostLinked
  ) {
    return "host-unlinked";
  }
  if (
    input.viewerSignedIn &&
    !input.discoveryRefreshing &&
    (input.discoveryOffline || Boolean(input.discoveryError))
  ) {
    return "discovery-error";
  }
  return null;
}

export type SidebarConnectCardMode =
  | { readonly kind: "loading" }
  | { readonly kind: "notice"; readonly notice: ConnectAccountCardNotice }
  | { readonly kind: "signed-in" }
  | { readonly kind: "signed-out" };

/** Shared status resolver for the settings sidebar Connect card so it matches ConnectAccountCard. */
export function resolveSidebarConnectCardMode(input: {
  readonly hosted: boolean;
  readonly controllerOnly: boolean;
  readonly signInStatus: "unavailable" | "loading" | "failed" | "ready";
  readonly viewerSignedIn: boolean;
  readonly viewerUserIdKnown: boolean;
  readonly hostLinked: boolean;
  readonly hostActive: boolean;
  readonly hostLoading: boolean;
  readonly viewerMatchesHost: boolean;
  readonly hostDenial: string | null;
  readonly hostError: string | null;
  readonly discoveryOffline: boolean;
  readonly discoveryError: string | null;
  readonly discoveryRefreshing: boolean;
}): SidebarConnectCardMode {
  if (input.signInStatus === "loading") {
    return { kind: "loading" };
  }
  const notice = resolveConnectAccountCardNotice({
    ...input,
    outOfComputers: false,
  });
  if (notice !== null) {
    return { kind: "notice", notice };
  }
  return input.viewerSignedIn ? { kind: "signed-in" } : { kind: "signed-out" };
}

// After Connect removal the shared row can still display an independent pairing.
// A direction change must not toggle that pairing or retire its outgoing delegation.
export function hasOutgoingConnectEntry(
  device: ConnectDeviceItem,
  removedEnvironmentIds: ReadonlySet<EnvironmentId>,
): boolean {
  return (
    device.environment !== null && !removedEnvironmentIds.has(device.environment.environmentId)
  );
}

/**
 * True when this computer has a usable outgoing route to reach the device:
 * - independent direct/SSH routes always work regardless of Clerk account session
 * - relay-only catalog entries and discovered account entries require a usable account session
 */
export function canConnectOutgoing(
  device: Pick<ConnectDeviceItem, "role" | "environment" | "discovered" | "relayManaged">,
  options?: { readonly hasAccountSession?: boolean | undefined },
): boolean {
  if (device.role !== "computer" && device.role !== "server") return false;
  if (device.environment !== null) {
    const relayOnly = isRelayOnlyConnection(
      device.environment.entry,
      device.environment.relayManaged ?? device.relayManaged,
    );
    if (!relayOnly) return true;
    return options?.hasAccountSession !== false;
  }
  if (device.discovered !== null) {
    return options?.hasAccountSession !== false;
  }
  return false;
}

export type ConnectOutgoingUnavailableReason =
  | "sign-in-failed"
  | "sign-in-unavailable"
  | "signed-out"
  | "account-mismatch"
  | "discovery-loading"
  | "discovery-error"
  | "peer-unavailable";

export function resolveOutgoingUnavailableReason(input: {
  readonly device: Pick<ConnectDeviceItem, "role" | "environment" | "discovered" | "relayManaged">;
  readonly signInStatus: "unavailable" | "loading" | "failed" | "ready";
  readonly viewerSignedIn: boolean;
  readonly viewerUserIdKnown: boolean;
  readonly hostLinked: boolean;
  readonly viewerMatchesHost: boolean;
  readonly discoveryListed: boolean;
  readonly discoveryRefreshing: boolean;
  readonly discoveryOffline: boolean;
  readonly discoveryError: string | null;
}): ConnectOutgoingUnavailableReason | null {
  if (input.device.role !== "computer" && input.device.role !== "server") {
    return null;
  }
  const hasAccountSession = input.viewerSignedIn && input.signInStatus === "ready";
  if (canConnectOutgoing(input.device, { hasAccountSession })) {
    return null;
  }
  if (input.signInStatus === "failed") {
    return "sign-in-failed";
  }
  if (input.signInStatus === "unavailable") {
    return "sign-in-unavailable";
  }
  if (!input.viewerSignedIn && input.signInStatus === "ready") {
    return "signed-out";
  }
  if (
    input.viewerSignedIn &&
    input.hostLinked &&
    input.viewerUserIdKnown &&
    !input.viewerMatchesHost
  ) {
    return "account-mismatch";
  }
  if (input.discoveryRefreshing || input.signInStatus === "loading") {
    return "discovery-loading";
  }
  if (input.discoveryOffline || Boolean(input.discoveryError) || !input.discoveryListed) {
    return "discovery-error";
  }
  return "peer-unavailable";
}

export type ConnectDirectionStepStatus = "ok" | "failed" | "interrupted";

export interface ConnectDirectionChangeOutcome {
  readonly ok: boolean;
  readonly outgoingUnavailable?: boolean;
  readonly outgoingFailed?: boolean;
  readonly delegationPartialFailure?: boolean;
  readonly incomingSettingsFailed?: boolean;
  readonly incomingRevokeFailed?: boolean;
}

/**
 * Sequences outgoing, host incoming persistence, delegation cleanup, and incoming revocation so:
 * - impossible outgoing switches abort cleanly without revoking incoming access
 * - failed outgoing enable aborts before changing incoming access
 * - host incoming block rules finish persisting BEFORE destructive delegation cleanup and session revocation
 */
export async function executeConnectDirectionChange(input: {
  readonly device: ConnectDeviceItem;
  readonly nextDirection: ConnectDirection;
  readonly hasAccountSession?: boolean;
  readonly canManageHostIncoming: boolean;
  readonly currentBlocked: ReadonlyArray<string>;
  readonly currentDisconnected: ReadonlyArray<DisconnectedConnectDevice>;
  readonly nowMs?: number;
  readonly enableOutgoing: () => Promise<ConnectDirectionStepStatus>;
  readonly runDisconnectCleanup: () => Promise<{
    readonly partialFailure: boolean;
    readonly disableFailed?: boolean;
  }>;
  readonly saveHostAccessPatch: (patch: {
    readonly blockedConnectPeers: Array<string>;
    readonly disconnectedConnectDevices: Array<DisconnectedConnectDevice>;
  }) => Promise<ConnectDirectionStepStatus>;
  readonly revokeIncoming: () => Promise<ConnectDirectionStepStatus>;
}): Promise<ConnectDirectionChangeOutcome> {
  const { device, nextDirection } = input;
  const wantOutgoing = nextDirection === "both" || nextDirection === "outgoing";
  const wantIncoming = nextDirection === "both" || nextDirection === "incoming";
  const isComputerOrServer = device.role === "computer" || device.role === "server";
  const isIncomingCapable =
    device.role === "computer" || device.role === "phone" || device.role === "tablet";

  if (
    wantOutgoing &&
    isComputerOrServer &&
    (!canConnectOutgoing(device, { hasAccountSession: input.hasAccountSession }) ||
      device.environmentId === null)
  ) {
    return { ok: false, outgoingUnavailable: true };
  }

  if (wantOutgoing && isComputerOrServer) {
    const enabled = await input.enableOutgoing();
    if (enabled !== "ok") {
      return { ok: false, ...(enabled === "failed" ? { outgoingFailed: true } : {}) };
    }
  }

  let incomingSettingsFailed = false;
  let incomingRevokeFailed = false;
  let interrupted = false;

  // Persist incoming block rules before destructive delegation/session cleanup so a failed
  // settings write never tears down active incoming peer-link sessions.
  if (!wantIncoming && input.canManageHostIncoming && isIncomingCapable) {
    const peerKey = device.proofKeyThumbprint ?? device.environmentId ?? device.id;
    let nextBlocked = addRememberedId(input.currentBlocked, peerKey);
    if (device.environmentId) {
      nextBlocked = addRememberedId(nextBlocked, device.environmentId);
    }
    const nextDisconnected = upsertDisconnectedDevice(input.currentDisconnected, {
      key: peerKey,
      label: device.name,
      deviceType:
        device.role === "phone" ? "mobile" : device.role === "tablet" ? "tablet" : "desktop",
      ...(device.os ? { os: device.os } : {}),
      ...(device.environmentId ? { environmentId: device.environmentId } : {}),
      ...(device.signInId ? { signInId: device.signInId } : {}),
      disconnectedAt: input.nowMs ?? Date.now(),
    });
    const saved = await input.saveHostAccessPatch({
      blockedConnectPeers: [...nextBlocked],
      disconnectedConnectDevices: [...nextDisconnected],
    });
    if (saved !== "ok") {
      return { ok: false, ...(saved === "failed" ? { incomingSettingsFailed: true } : {}) };
    }
  }

  const cleanup = await input.runDisconnectCleanup();
  const outgoingFailed = !wantOutgoing && cleanup.disableFailed === true;
  const delegationPartialFailure = cleanup.partialFailure;

  if (input.canManageHostIncoming && isIncomingCapable) {
    if (wantIncoming) {
      const peerKey = device.proofKeyThumbprint ?? device.environmentId ?? device.id;
      let nextBlocked = removeRememberedId(input.currentBlocked, peerKey);
      if (device.environmentId) {
        nextBlocked = removeRememberedId(nextBlocked, device.environmentId);
      }
      // An incoming-only device keeps its remembered record when it is allowed again: the
      // block alone decides refusal, and the record keeps the device listed until it returns.
      // A computer the catalog or the relay lists needs no record and loses it as before.
      const incomingOnly = device.environment === null && device.discovered === null;
      const nextDisconnected = incomingOnly
        ? input.currentDisconnected
        : removeDisconnectedDevice(input.currentDisconnected, {
            key: peerKey,
            ...(device.environmentId ? { environmentId: device.environmentId } : {}),
          });
      if (
        nextBlocked.length !== input.currentBlocked.length ||
        nextDisconnected.length !== input.currentDisconnected.length
      ) {
        const saved = await input.saveHostAccessPatch({
          blockedConnectPeers: [...nextBlocked],
          disconnectedConnectDevices: [...nextDisconnected],
        });
        if (saved === "failed") incomingSettingsFailed = true;
        if (saved === "interrupted") interrupted = true;
      }
    } else if (device.incoming) {
      const revoked = await input.revokeIncoming();
      if (revoked === "failed") incomingRevokeFailed = true;
      if (revoked === "interrupted") interrupted = true;
    }
  }

  const ok =
    !outgoingFailed &&
    !delegationPartialFailure &&
    !incomingSettingsFailed &&
    !incomingRevokeFailed &&
    !interrupted;
  return {
    ok,
    ...(outgoingFailed ? { outgoingFailed: true } : {}),
    ...(delegationPartialFailure ? { delegationPartialFailure: true } : {}),
    ...(incomingSettingsFailed ? { incomingSettingsFailed: true } : {}),
    ...(incomingRevokeFailed ? { incomingRevokeFailed: true } : {}),
  };
}

function formatPlatformOs(os: string | undefined | null): string | null {
  if (!os) return null;
  const lower = os.toLowerCase();
  if (lower === "darwin" || lower === "macos") return "macOS";
  if (lower === "win32" || lower === "windows") return "Windows";
  if (lower === "linux") return "Linux";
  if (lower === "ios") return "iOS";
  if (lower === "ipados") return "iPadOS";
  if (lower === "android") return "Android";
  return os;
}

function inferRoleFromIncoming(
  device: IncomingDevice | DisconnectedConnectDevice | AuthPairingLink,
): ConnectDeviceRole {
  const deviceType =
    "deviceType" in device
      ? device.deviceType
      : "scopes" in device
        ? sharingClientMetadata(device.connectDeviceRequest)?.deviceType
        : device.metadata?.deviceType;
  if (deviceType === "mobile") return "phone";
  if (deviceType === "tablet") return "tablet";
  return "computer";
}

function inferRoleFromComputer(
  machine: EnvironmentMachineKind,
  hasIncoming: boolean,
): ConnectDeviceRole {
  if (!hasIncoming && (machine === "server" || machine === "cloud")) {
    return "server";
  }
  return "computer";
}

/**
 * True when a peer reads as remote-control-off: the account listing says off AND this client
 * has no working route of its own to it. A computer reached over its own direct/SSH route keeps
 * its normal Online/Offline reading even when the listing says off.
 */
export function showsRemoteControlOff(device: ConnectDeviceItem): boolean {
  return (
    device.remoteControl === "off" && device.direction !== "outgoing" && device.direction !== "both"
  );
}

export function isConnectPeerActive(
  peer: Pick<ConnectDeviceItem, "compatible" | "status" | "direction" | "connectRefusal">,
): boolean {
  return (
    peer.compatible &&
    peer.status === "online" &&
    peer.direction !== "disconnected" &&
    peer.connectRefusal == null
  );
}

export function buildConnectDeviceList(input: {
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly hostEnvironment: EnvironmentPresentation | null;
  readonly hostConfig: EnvironmentServerConfig | null;
  readonly hostControllerOnly: boolean;
  // bottega: while this computer's remote control is off no peer has an incoming side,
  // mirroring how hostControllerOnly removes it.
  readonly hostRemoteControlOff: boolean;
  /** The account's plan paused this computer; then `hostRemoteControlOff` is true as well. */
  readonly hostRemoteControlPaused?: boolean;
  readonly hostUpdateVersion: string | null;
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
  readonly discoveredEnvironments: ReadonlyMap<string, Discovery.RelayDiscoveredEnvironment>;
  /** When the loaded listing was asked for: a refusal from before it is over. */
  readonly listedAt?: number | undefined;
  readonly incomingDevices: ReadonlyArray<IncomingDevice>;
  readonly pendingRequests: ReadonlyArray<AuthPairingLink>;
  readonly removedEnvironmentIds: ReadonlySet<EnvironmentId>;
  /**
   * Computers this client turned off, or a successful switch replaced, whose turn-off the
   * listing does not show yet. A relay-only one reads exactly like a computer the listing
   * shows as off — direction, status and remote control; one with its own direct route keeps it.
   */
  readonly turnedOffIds?: ReadonlySet<EnvironmentId>;
  readonly updateVersionsById?: ReadonlyMap<EnvironmentId, string>;
  readonly hostFallbackName: string;
  readonly genericDeviceNames: Readonly<Record<GenericConnectDeviceName, string>>;
}): {
  readonly host: ConnectDeviceItem | null;
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly all: ReadonlyArray<ConnectDeviceItem>;
  readonly onlinePeerCount: number;
} {
  const hostSettings = input.hostConfig?.settings;
  const connectPeerRules = {
    blockedConnectPeers: hostSettings?.blockedConnectPeers ?? [],
    disconnectedConnectDevices: hostSettings?.disconnectedConnectDevices ?? [],
  };
  const rememberedDisconnectedIncoming = hostSettings?.disconnectedConnectDevices ?? [];
  const customizations = hostSettings?.connectDeviceCustomizations ?? {};

  // Phones and tablets that report only the app name ("Bottega Mobile") get a
  // role- and OS-aware generic name instead; a real device name is kept as-is.
  const mobileFallbackName = (
    role: "phone" | "tablet",
    label: string | null | undefined,
    os: string | null | undefined,
  ): string =>
    !isGenericClientLabel(label) && label
      ? label
      : input.genericDeviceNames[genericConnectDeviceName(role, os)];

  // 1. Build host node ("This computer")
  const hostListing = input.primaryEnvironmentId
    ? input.discoveredEnvironments.get(input.primaryEnvironmentId)
    : undefined;
  const hostRemoteControl: ConnectDeviceRemoteControl = input.hostRemoteControlOff
    ? "off"
    : hostListing?.environment.endpoint.providerKind === "cloudflare_tunnel"
      ? "on"
      : "unknown";
  const host: ConnectDeviceItem | null =
    input.primaryEnvironmentId !== null || input.hostEnvironment !== null
      ? {
          id: input.primaryEnvironmentId ?? "host",
          role: "host",
          name: resolveEnvironmentDisplayName(
            input.hostConfig,
            input.hostEnvironment?.label ?? input.hostFallbackName,
          ),
          icon: resolveEnvironmentMachineKind(input.hostConfig),
          os: formatPlatformOs(input.hostConfig?.environment.platform.os),
          version: input.hostConfig?.environment.serverVersion ?? null,
          updateVersion: input.hostUpdateVersion,
          status: input.hostControllerOnly ? "host-controller-only" : "online",
          direction: "disconnected",
          online: true,
          compatible: true,
          incompatibility: null,
          connectRefusal: null,
          signInId: null,
          lastSeenAt: null,
          environmentId: input.primaryEnvironmentId,
          environment: input.hostEnvironment,
          discovered: null,
          incoming: null,
          pendingRequest: null,
          proofKeyThumbprint: null,
          relayManaged: true,
          traceId: input.hostEnvironment?.connection.traceId ?? null,
          controllerOnly: input.hostControllerOnly,
          remoteControl: hostRemoteControl,
          ...(input.hostRemoteControlOff && input.hostRemoteControlPaused === true
            ? { remoteControlPaused: true }
            : {}),
          incomingBlocked: false,
        }
      : null;

  // 2. Gather all remote computers (catalog + discovered, excluding primary & desktop-local)
  const computerMap = new Map<
    EnvironmentId,
    {
      environment: EnvironmentPresentation | null;
      discovered: Discovery.RelayDiscoveredEnvironment | null;
    }
  >();

  for (const env of input.environments) {
    if (
      env.environmentId === input.primaryEnvironmentId ||
      isDesktopLocalConnectionTarget(env.entry.target)
    ) {
      continue;
    }
    computerMap.set(env.environmentId, {
      environment: env,
      discovered: input.discoveredEnvironments.get(env.environmentId) ?? null,
    });
  }

  for (const [, discovered] of input.discoveredEnvironments) {
    const envId = discovered.environment.environmentId;
    if (envId === input.primaryEnvironmentId) continue;
    const existing = computerMap.get(envId);
    if (existing) {
      existing.discovered = discovered;
    } else {
      computerMap.set(envId, { environment: null, discovered });
    }
  }

  // 3. Correlate incoming devices & remembered disconnected devices to computers
  const matchedIncomingKeys = new Set<string>();
  const incomingByComputerId = new Map<EnvironmentId, IncomingDevice>();
  const disconnectedByComputerId = new Map<EnvironmentId, DisconnectedConnectDevice>();

  // An opt-out alongside a retained pairing means this computer had a verified
  // Connect route. Keep one row without granting the pairing any account permissions.
  const hasAccountIdentity = (id: EnvironmentId) => {
    const candidate = computerMap.get(id);
    return candidate?.environment
      ? input.removedEnvironmentIds.has(id) ||
          hasConnectRelayRoute(candidate.environment.entry, candidate.environment.relayManaged)
      : candidate?.discovered != null;
  };
  for (const incoming of input.incomingDevices) {
    if (incoming.method !== "connect" || incoming.metadata?.deviceType === "bot") continue;
    const id = incoming.metadata?.environmentId;
    const proof =
      incoming.kind === "account"
        ? incoming.device.proofKeyThumbprint
        : incoming.session.proofKeyThumbprint;
    if (!id || !proof || incomingByComputerId.has(id)) continue;
    if (!hasAccountIdentity(id)) continue;
    incomingByComputerId.set(id, incoming);
    matchedIncomingKeys.add(incoming.key);
  }

  for (const disconnected of rememberedDisconnectedIncoming) {
    if (disconnected.environmentId && hasAccountIdentity(disconnected.environmentId)) {
      disconnectedByComputerId.set(disconnected.environmentId, disconnected);
      matchedIncomingKeys.add(disconnected.key);
    }
  }

  const peers: ConnectDeviceItem[] = [];

  // 4. Project computers
  for (const [envId, entry] of computerMap) {
    const env = entry.environment;
    const disc = entry.discovered;
    const incoming = incomingByComputerId.get(envId) ?? null;
    const discRecord = disconnectedByComputerId.get(envId) ?? null;
    const rememberedProofKey = discRecord && discRecord.key !== envId ? discRecord.key : null;
    const proofKey =
      (incoming?.kind === "account"
        ? incoming.device.proofKeyThumbprint
        : incoming?.kind === "session" && incoming.method === "connect"
          ? incoming.session.proofKeyThumbprint
          : null) ??
      rememberedProofKey ??
      null;
    const custom = customizations[envId] ?? (proofKey ? customizations[proofKey] : undefined);

    const serverConfig = env?.serverConfig ?? null;
    const discDescriptor = disc ? Option.getOrUndefined(disc.status)?.descriptor : undefined;
    const effectiveDiscDescriptor =
      env === null || isRelayOnlyConnection(env.entry, env.relayManaged)
        ? discDescriptor
        : undefined;
    const descriptor = serverConfig?.environment ?? effectiveDiscDescriptor ?? null;
    const machineKind: EnvironmentMachineKind =
      custom?.icon ??
      resolveEnvironmentMachineKind(
        serverConfig ?? (descriptor ? { environment: descriptor } : null),
      );
    const hasIncoming = incoming !== null || discRecord !== null;
    const role = inferRoleFromComputer(machineKind, hasIncoming);

    // bottega: a computer this client turned off reads like one the listing shows as off
    // until the listing confirms it — for a relay-only peer only; a peer with its own
    // direct route keeps it. The route-level flag still decides outgoing/online/direction.
    const relayOnly = env === null || isRelayOnlyConnection(env.entry, env.relayManaged);
    const turnedOff = input.turnedOffIds?.has(envId) === true;
    const relayRouteOff =
      relayOnly &&
      (turnedOff ||
        (disc !== null && disc.environment.endpoint.providerKind !== "cloudflare_tunnel"));

    const outgoingEnabled =
      !relayRouteOff &&
      !input.removedEnvironmentIds.has(envId) &&
      (env !== null ? env.entry.enabled : disc !== null);
    const discRecordBlocked =
      discRecord !== null &&
      (connectPeerRules.blockedConnectPeers.includes(discRecord.key) ||
        (discRecord.environmentId !== undefined &&
          connectPeerRules.blockedConnectPeers.includes(discRecord.environmentId)));
    const incomingBlocked =
      isConnectPeerDisconnected(connectPeerRules, {
        proofKeyThumbprint: proofKey,
        environmentId: envId,
      }) || discRecordBlocked;
    const incomingAllowed = role === "computer" && hasIncoming && !incomingBlocked;

    const direction = resolveConnectDirection({
      role,
      outgoingEnabled,
      incomingAllowed,
      hostControllerOnly: input.hostControllerOnly || input.hostRemoteControlOff,
    });

    const incompatibility = resolveEnvironmentIncompatibility({
      environment: env,
      discoveredDescriptor: discDescriptor,
    });
    const compatible = incompatibility === null;
    // bottega: Presentation only: the availability reading also trusts the tunnel_not_enabled
    // refusal, so a refused computer that stays listed reads "Remote control off". Visibility,
    // direction, and controls above keep the listing-based rule.
    const outgoingAvailability = resolveEnvironmentAvailability({
      connection: env?.connection.lastKnown ?? env?.connection ?? null,
      relayOnly,
      // A turn-off the listing does not show yet reads as the listing's own "off" does:
      // the record it computes with has no tunnel.
      listing: {
        record:
          turnedOff && relayOnly && disc !== null
            ? {
                ...disc.environment,
                endpoint: { ...disc.environment.endpoint, providerKind: "manual" },
              }
            : disc?.environment,
        availability: disc?.availability,
      },
    });
    // bottega: the relay may still reach a computer whose remote control is off, but no route
    // of ours can use it; only its incoming side can make it online here.
    const outgoingOnline =
      !relayRouteOff &&
      (env !== null ? env.connection.phase === "connected" : disc?.availability === "online");
    const outgoingTransitStatus: "connecting" | "reconnecting" | null =
      outgoingEnabled &&
      compatible &&
      !outgoingOnline &&
      (outgoingAvailability === "connecting" ||
        outgoingAvailability === "reconnecting" ||
        outgoingAvailability === "syncing" ||
        outgoingAvailability === "authorization")
        ? outgoingAvailability === "connecting"
          ? "connecting"
          : "reconnecting"
        : null;
    const incomingOnline = incoming?.connected === true;
    // Incoming control does not make a failed outgoing route usable.
    const online = outgoingEnabled ? outgoingOnline : incomingOnline;

    const status: ConnectDeviceStatus =
      direction === "disconnected"
        ? "disconnected"
        : online ||
            (outgoingEnabled &&
              env?.connection.phase === "offline" &&
              outgoingAvailability === "online")
          ? "online"
          : (outgoingTransitStatus ?? "offline");

    const fallbackName = env?.label ?? disc?.environment.label ?? envId;
    const name = custom?.label ?? resolveEnvironmentDisplayName(serverConfig, fallbackName);
    const incomingSignInId =
      (incoming?.kind === "account"
        ? sharingClientMetadata(incoming.device)?.signInId
        : incoming?.kind === "session"
          ? sharingClientMetadata(incoming.session)?.signInId
          : undefined) ??
      discRecord?.signInId ??
      null;

    const version =
      resolveDiagnosisServerVersion({
        cachedServerVersion: serverConfig?.environment.serverVersion,
        discoveredStatus: disc ? Option.getOrNull(disc.status) : null,
        useDiscovered:
          env === null ||
          (env.connection.phase !== "connected" &&
            hasConnectRelayRoute(env.entry, env.relayManaged)),
      }) ?? null;

    peers.push({
      id: envId,
      role,
      name,
      icon: machineKind,
      os: formatPlatformOs(descriptor?.platform.os ?? incoming?.metadata?.os),
      version,
      updateVersion: online ? (input.updateVersionsById?.get(envId) ?? null) : null,
      status,
      direction,
      online,
      compatible,
      incompatibility,
      outgoingAvailability,
      managedIssue: managedRouteIssue({
        relayOnly,
        connection: env?.connection.lastKnown ?? env?.connection,
        listing: { record: disc?.environment, listedAt: input.listedAt },
      }),
      connectRefusal: outgoingEnabled ? (env?.connection.connectRefusal ?? null) : null,
      signInId: incomingSignInId,
      lastSeenAt: incoming?.lastActivity ?? null,
      environmentId: envId,
      environment: env,
      discovered: disc,
      incoming,
      pendingRequest: null,
      proofKeyThumbprint: proofKey,
      relayManaged: env ? env.relayManaged : disc !== null,
      traceId: env?.connection.traceId ?? null,
      controllerOnly: false,
      remoteControl: turnedOff
        ? "off"
        : disc === null
          ? "unknown"
          : disc.environment.endpoint.providerKind === "cloudflare_tunnel"
            ? ("on" as const)
            : ("off" as const),
      incomingBlocked,
    });
  }

  // 5. Project pending approval requests (amber "Waiting for approval" cards)
  for (const request of input.pendingRequests) {
    const clientMeta = sharingClientMetadata(request.connectDeviceRequest);
    const role = inferRoleFromIncoming(request);
    const fallbackName =
      role === "phone" || role === "tablet"
        ? mobileFallbackName(role, clientMeta?.label, clientMeta?.os)
        : (clientMeta?.label ?? "New device");
    peers.push({
      id: `pending:${request.id}`,
      role,
      name: fallbackName,
      icon: role === "phone" ? "phone" : role === "tablet" ? "tablet" : "laptop",
      os: formatPlatformOs(clientMeta?.os),
      version: null,
      updateVersion: null,
      status: "pending-approval",
      direction: "disconnected",
      online: true,
      compatible: true,
      incompatibility: null,
      connectRefusal: null,
      signInId: null,
      lastSeenAt: request.createdAt.epochMilliseconds,
      environmentId: null,
      environment: null,
      discovered: null,
      incoming: null,
      pendingRequest: request,
      proofKeyThumbprint: null,
      relayManaged: true,
      traceId: null,
      controllerOnly: false,
      remoteControl: "unknown",
      incomingBlocked: false,
    });
  }

  // 6. Project remaining incoming-only devices (phones, tablets, other desktop clients)
  for (const incoming of input.incomingDevices) {
    if (matchedIncomingKeys.has(incoming.key)) continue;
    // Skip bots/MCP app tokens from the personal device map; they belong in MCP settings.
    if (incoming.method === "app" || incoming.metadata?.deviceType === "bot") continue;
    const role = inferRoleFromIncoming(incoming);
    const proofKey =
      incoming.kind === "account"
        ? incoming.device.proofKeyThumbprint
        : incoming.method === "connect"
          ? (incoming.session.proofKeyThumbprint ?? null)
          : null;
    const custom = customizations[incoming.key];
    // incoming.key is key-shaped (the trusted proof key or the session key), never an
    // environmentId, so it must not match the environmentId disconnect rule.
    const incomingBlocked =
      isConnectPeerDisconnected(connectPeerRules, { proofKeyThumbprint: proofKey }) ||
      isConnectPeerDisconnected(connectPeerRules, { proofKeyThumbprint: incoming.key });
    const direction = resolveConnectDirection({
      role,
      outgoingEnabled: false,
      incomingAllowed: !incomingBlocked,
      hostControllerOnly: input.hostControllerOnly || input.hostRemoteControlOff,
    });
    const status: ConnectDeviceStatus =
      input.hostControllerOnly && (role === "phone" || role === "tablet")
        ? "host-controller-only"
        : direction === "disconnected"
          ? "disconnected"
          : incoming.connected
            ? "online"
            : "offline";
    const meta =
      incoming.metadata ??
      sharingClientMetadata(incoming.kind === "account" ? incoming.device : incoming.session);
    const fallbackName =
      role === "phone" || role === "tablet"
        ? mobileFallbackName(role, meta?.label, meta?.os)
        : (meta?.label ?? "Computer");

    peers.push({
      id: incoming.key,
      role,
      name: custom?.label ?? fallbackName,
      icon: custom?.icon ?? (role === "phone" ? "phone" : role === "tablet" ? "tablet" : "laptop"),
      os: formatPlatformOs(meta?.os),
      version: null,
      updateVersion: null,
      status,
      direction,
      online: incoming.connected,
      compatible: true,
      incompatibility: null,
      connectRefusal: null,
      signInId: meta?.signInId ?? null,
      lastSeenAt: incoming.lastActivity,
      environmentId: meta?.environmentId ?? null,
      environment: null,
      discovered: null,
      incoming,
      pendingRequest: null,
      proofKeyThumbprint: proofKey,
      relayManaged: incoming.method === "connect",
      traceId: null,
      controllerOnly: false,
      // bottega: an incoming-only computer has no route of its own, so it gets the off
      // computer's two-choice card and never the "Connect again" notice.
      remoteControl: role === "computer" ? ("off" as const) : ("unknown" as const),
      incomingBlocked,
    });
  }

  // 7. Project remembered disconnected incoming devices (e.g. a phone disconnected by the user)
  for (const disconnected of rememberedDisconnectedIncoming) {
    if (matchedIncomingKeys.has(disconnected.key)) continue;
    if (
      peers.some(
        (peer) => peer.id === disconnected.key || peer.proofKeyThumbprint === disconnected.key,
      )
    ) {
      continue;
    }
    const role = inferRoleFromIncoming(disconnected);
    const custom = customizations[disconnected.key];
    const proofKey =
      disconnected.environmentId !== undefined && disconnected.key === disconnected.environmentId
        ? null
        : disconnected.key;
    // The block alone decides refusal: a record the user allowed again is listed as an
    // offline device that may come in, not as a disconnected one.
    const incomingBlocked = isConnectPeerDisconnected(connectPeerRules, {
      proofKeyThumbprint: proofKey ?? disconnected.key,
      environmentId: disconnected.environmentId ?? null,
    });
    const direction = resolveConnectDirection({
      role,
      outgoingEnabled: false,
      incomingAllowed: !incomingBlocked,
      hostControllerOnly: input.hostControllerOnly || input.hostRemoteControlOff,
    });
    // A still-blocked record reads "disconnected" as before; an allowed-again one follows
    // step 6: controller-only first, then the offline reading of a device that may come back.
    const status: ConnectDeviceStatus = incomingBlocked
      ? "disconnected"
      : input.hostControllerOnly && (role === "phone" || role === "tablet")
        ? "host-controller-only"
        : direction === "disconnected"
          ? "disconnected"
          : "offline";
    peers.push({
      id: disconnected.key,
      role,
      name:
        custom?.label ??
        (role === "phone" || role === "tablet"
          ? mobileFallbackName(role, disconnected.label, disconnected.os)
          : disconnected.label),
      icon: custom?.icon ?? (role === "phone" ? "phone" : role === "tablet" ? "tablet" : "laptop"),
      os: formatPlatformOs(disconnected.os),
      version: null,
      updateVersion: null,
      status,
      direction,
      online: false,
      compatible: true,
      incompatibility: null,
      connectRefusal: null,
      signInId: disconnected.signInId ?? null,
      lastSeenAt: disconnected.disconnectedAt ?? null,
      environmentId: disconnected.environmentId ?? null,
      environment: null,
      discovered: null,
      incoming: null,
      pendingRequest: null,
      proofKeyThumbprint: proofKey,
      relayManaged: true,
      traceId: null,
      controllerOnly: false,
      // bottega: the remembered incoming-only computer has no live route either, so it keeps
      // the off computer's two-choice card and never the "Connect again" notice.
      remoteControl: role === "computer" ? ("off" as const) : ("unknown" as const),
      incomingBlocked,
    });
  }

  // Sort: pending first, then online computers, online phones/servers, connecting, offline, incompatible, controller-only, disconnected
  const rank = (item: ConnectDeviceItem): number => {
    if (item.status === "pending-approval") return 0;
    if (item.status === "online" && item.compatible && item.role === "computer") return 1;
    if (item.status === "online" && item.compatible) return 2;
    if (item.status === "connecting") return 3;
    if (item.status === "offline" && item.compatible) return 4;
    if (!item.compatible) return 5;
    if (item.status === "host-controller-only") return 6;
    if (item.status === "disconnected") return 7;
    return 8;
  };
  peers.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  const all = host ? [host, ...peers] : peers;
  const onlinePeerCount = peers.filter(isConnectPeerActive).length;

  return { host, peers, all, onlinePeerCount };
}

const SIDEBAR_GENERIC_DEVICE_NAMES = {
  iphone: "iPhone",
  ipad: "iPad",
  "android-phone": "Android phone",
  "android-tablet": "Android tablet",
  phone: "Phone",
  tablet: "Tablet",
} as const satisfies Readonly<Record<GenericConnectDeviceName, string>>;

export function resolveSidebarConnectedDeviceCount(input: {
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly hostEnvironment: EnvironmentPresentation | null;
  readonly hostControllerOnly: boolean;
  readonly hostRemoteControlOff: boolean;
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
  readonly discoveredEnvironments: ReadonlyMap<string, Discovery.RelayDiscoveredEnvironment>;
  readonly accessSnapshot: AuthAccessSnapshot | null;
  readonly removedEnvironmentIds: ReadonlySet<EnvironmentId>;
}): number {
  return buildConnectDeviceList({
    primaryEnvironmentId: input.primaryEnvironmentId,
    hostEnvironment: input.hostEnvironment,
    hostConfig: input.hostEnvironment?.serverConfig ?? null,
    hostControllerOnly: input.hostControllerOnly,
    hostRemoteControlOff: input.hostRemoteControlOff,
    hostUpdateVersion: null,
    environments: input.environments,
    discoveredEnvironments: input.discoveredEnvironments,
    incomingDevices: projectIncomingDevices(input.accessSnapshot, false),
    pendingRequests: [],
    removedEnvironmentIds: input.removedEnvironmentIds,
    hostFallbackName: "",
    genericDeviceNames: SIDEBAR_GENERIC_DEVICE_NAMES,
  }).onlinePeerCount;
}

/** True when a device belongs to the Connect account and supports account-wide sign-out. */
export function canSignOutConnectDevice(device: ConnectDeviceItem): boolean {
  if (device.role === "host" || device.status === "pending-approval") return false;
  return (
    device.relayManaged ||
    (device.environment === null && device.discovered !== null) ||
    device.incoming?.method === "connect"
  );
}

/**
 * Preserves devices whose account sign-out failed partway through so an incoming-only phone
 * remains selectable for retry and computers keep any peer-resolved proof key / sign-in id.
 */
export function mergeIncompleteSignOutDevices(input: {
  readonly host: ConnectDeviceItem | null;
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly incompleteDevices: ReadonlyArray<ConnectDeviceItem>;
}): {
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly all: ReadonlyArray<ConnectDeviceItem>;
} {
  if (input.incompleteDevices.length === 0) {
    return {
      peers: input.peers,
      all: input.host ? [input.host, ...input.peers] : input.peers,
    };
  }
  const matchedRetained = new Set<ConnectDeviceItem>();
  const matchesPeer = (peer: ConnectDeviceItem, retained: ConnectDeviceItem): boolean =>
    peer.id === retained.id ||
    (peer.environmentId !== null && peer.environmentId === retained.environmentId) ||
    (peer.proofKeyThumbprint !== null && peer.proofKeyThumbprint === retained.proofKeyThumbprint);

  const mergedPeers = input.peers.map((peer) => {
    const retained = input.incompleteDevices.find((item) => matchesPeer(peer, item));
    if (!retained) return peer;
    matchedRetained.add(retained);
    return {
      ...peer,
      proofKeyThumbprint: peer.proofKeyThumbprint ?? retained.proofKeyThumbprint,
      signInId: peer.signInId ?? retained.signInId ?? null,
    };
  });
  for (const retained of input.incompleteDevices) {
    if (!matchedRetained.has(retained)) {
      mergedPeers.push(retained);
    }
  }
  return {
    peers: mergedPeers,
    all: input.host ? [input.host, ...mergedPeers] : mergedPeers,
  };
}

export interface MapNodePosition {
  readonly id: string;
  readonly side: "left" | "right" | "center";
  readonly x: number;
  readonly y: number;
  readonly edgeStartX: number;
  readonly edgeStartY: number;
  readonly edgeEndX: number;
  readonly edgeEndY: number;
  readonly elbowX: number;
}

/**
 * Computes balanced left/right map node coordinates inside a 682px-wide dot-matrix stage.
 * Phones/tablets/servers prefer the left side; peer computers prefer the right side.
 */
export function computeConnectMapLayout(peers: ReadonlyArray<ConnectDeviceItem>): {
  readonly height: number;
  readonly centerY: number;
  readonly positions: ReadonlyMap<string, MapNodePosition>;
} {
  const leftPeers: ConnectDeviceItem[] = [];
  const rightPeers: ConnectDeviceItem[] = [];

  for (const peer of peers) {
    if (peer.role === "computer") {
      rightPeers.push(peer);
    } else {
      leftPeers.push(peer);
    }
  }
  // Rebalance if one side is empty and the other has 2+ nodes
  while (leftPeers.length === 0 && rightPeers.length > 1) {
    leftPeers.push(rightPeers.pop()!);
  }
  while (rightPeers.length === 0 && leftPeers.length > 1) {
    rightPeers.push(leftPeers.pop()!);
  }

  const maxSide = Math.max(leftPeers.length, rightPeers.length, 1);
  const rowPitch = 64;
  const height = Math.max(232, maxSide * rowPitch + 54);
  const centerY = Math.round((height - 20) / 2);

  const positions = new Map<string, MapNodePosition>();
  const placeSide = (items: ReadonlyArray<ConnectDeviceItem>, side: "left" | "right") => {
    const count = items.length;
    if (count === 0) return;
    const span = (count - 1) * rowPitch;
    const topY = centerY - span / 2;
    const dir = side === "right" ? 1 : -1;
    // bottega: wider peer cards ("Remote control off" fits) moved the columns outward.
    const edgeStartX = side === "left" ? 230 : 452;
    const edgeEndX = side === "left" ? 188 : 494;
    const gap = Math.abs(edgeEndX - edgeStartX);
    const midIndex = (count - 1) / 2;
    const maxTier = Math.floor(count / 2) - 1;
    items.forEach((item, index) => {
      const y = Math.round(topY + index * rowPitch);
      const x = side === "left" ? 98 : 584;
      const hostOffset = count === 1 ? 0 : Math.round((index / (count - 1) - 0.5) * 28);
      // Stagger vertical trunks so outer rows bend closer to the host and never cross inner rows.
      const tier = Math.floor(Math.abs(index - midIndex));
      const minLead = 18;
      const maxLead = gap - 18;
      const lead =
        maxTier <= 0
          ? gap / 2
          : Math.round(maxLead - (tier / maxTier) * Math.max(0, maxLead - minLead));
      positions.set(item.id, {
        id: item.id,
        side,
        x,
        y,
        edgeStartX,
        edgeStartY: centerY + hostOffset,
        edgeEndX,
        edgeEndY: y,
        elbowX: edgeStartX + dir * lead,
      });
    });
  };

  placeSide(leftPeers, "left");
  placeSide(rightPeers, "right");

  return { height, centerY, positions };
}

type PeerTurnedOffListing = ReadonlyMap<
  string,
  { readonly environment: { readonly endpoint: { readonly providerKind: string } } }
>;

/**
 * The turn-offs the listing does not confirm yet: an entry that reads off confirms the
 * operation, and anything else — a tunnel the listing still shows, or no entry at all —
 * still needs the overlay that buildConnectDeviceList projects for `turnedOffIds`.
 */
export function turnedOffIdsUnconfirmed(
  turnedOffIds: ReadonlySet<EnvironmentId>,
  discoveredEnvironments: PeerTurnedOffListing,
): ReadonlySet<EnvironmentId> {
  return new Set(
    [...turnedOffIds].filter((id) => {
      const entry = discoveredEnvironments.get(id);
      return entry === undefined || entry.environment.endpoint.providerKind === "cloudflare_tunnel";
    }),
  );
}

/**
 * The replaced computers whose off-overlay still holds. The overlay belongs to the sign-in
 * the switch was made in, and it ends with the first discovery listing requested after the
 * success, whatever that listing says — without the ending, a replaced computer that is
 * turned on again would read off forever.
 */
export function switchReplacedOffActive(
  entries: ReadonlyMap<EnvironmentId, { readonly at: number; readonly session: unknown }>,
  session: unknown,
  listedAt: number | undefined,
): ReadonlySet<EnvironmentId> {
  return new Set(
    [...entries.entries()]
      .filter(
        ([, entry]) =>
          entry.session === session && (listedAt === undefined || listedAt <= entry.at),
      )
      .map(([id]) => id),
  );
}

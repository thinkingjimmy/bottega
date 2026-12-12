/**
 * [INPUT]: Local host state, outgoing environments, relay-discovered computers, incoming access devices, and persisted removed environment IDs.
 * [OUTPUT]: Unified Connect stage, deduplicated device list, map coordinates, and role/direction helpers.
 * [POS]: Pure presentation model for the redesigned desktop and web Connect page.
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
import { resolveEnvironmentListAvailability } from "@t3tools/client-runtime/bottega/environment-availability";
import { type EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import type { Discovery } from "@t3tools/client-runtime/relay";
import {
  resolveEnvironmentDisplayName,
  resolveEnvironmentMachineKind,
  type AuthPairingLink,
  type ConnectPeerRefusalReason,
  type DisconnectedConnectDevice,
  type EnvironmentId,
  type EnvironmentMachineKind,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import {
  genericConnectDeviceName,
  isConnectPeerDisconnected,
  isGenericClientLabel,
  resolveConnectDirection,
  type ConnectDeviceRole,
  type ConnectDeviceStatus,
  type ConnectDirection,
  type GenericConnectDeviceName,
} from "@t3tools/shared/bottega/connect";
import { type IncomingDevice, sharingClientMetadata } from "~/bottega/access/accessState";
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
}

export function resolveConnectStage(input: {
  readonly signedIn: boolean;
  readonly hostLinked: boolean;
  readonly peerCount: number;
}): ConnectStage {
  if (!input.signedIn && !input.hostLinked) return "signed-out";
  return input.peerCount === 0 ? "no-devices" : "connected";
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

function normalizeMatchKey(
  label: string | undefined,
  os: string | undefined | null,
): string | null {
  const cleanLabel = label?.trim().toLowerCase();
  if (!cleanLabel || cleanLabel === "bottega desktop" || cleanLabel === "bottega web") return null;
  const cleanOs = formatPlatformOs(os)?.toLowerCase() ?? "";
  return `${cleanLabel}::${cleanOs}`;
}

export function buildConnectDeviceList(input: {
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly hostEnvironment: EnvironmentPresentation | null;
  readonly hostConfig: EnvironmentServerConfig | null;
  readonly hostControllerOnly: boolean;
  readonly hostUpdateVersion: string | null;
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
  readonly discoveredEnvironments: ReadonlyMap<string, Discovery.RelayDiscoveredEnvironment>;
  readonly incomingDevices: ReadonlyArray<IncomingDevice>;
  readonly pendingRequests: ReadonlyArray<AuthPairingLink>;
  readonly removedEnvironmentIds: ReadonlySet<EnvironmentId>;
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

  // Build unique label+os index for fallback matching against older clients
  const labelCounts = new Map<string, number>();
  const computerByLabelKey = new Map<string, EnvironmentId>();
  for (const [envId, entry] of computerMap) {
    const label = entry.environment?.label ?? entry.discovered?.environment.label;
    const discDescriptor = entry.discovered
      ? Option.getOrUndefined(entry.discovered.status)?.descriptor
      : undefined;
    const os =
      entry.environment?.serverConfig?.environment.platform.os ?? discDescriptor?.platform.os;
    const key = normalizeMatchKey(label, os);
    if (key) {
      labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
      computerByLabelKey.set(key, envId);
    }
  }

  for (const incoming of input.incomingDevices) {
    // Skip bots/MCP app tokens (including incoming peer-link sessions carrying environmentId) so
    // they never overwrite a real Connect device entry.
    if (incoming.method === "app" || incoming.metadata?.deviceType === "bot") continue;
    const directEnvId = incoming.metadata?.environmentId;
    if (directEnvId && computerMap.has(directEnvId)) {
      incomingByComputerId.set(directEnvId, incoming);
      matchedIncomingKeys.add(incoming.key);
      continue;
    }
    if (incoming.metadata?.deviceType === "desktop") {
      const key = normalizeMatchKey(incoming.metadata.label, incoming.metadata.os);
      if (key && labelCounts.get(key) === 1) {
        const matchedId = computerByLabelKey.get(key);
        if (matchedId && !incomingByComputerId.has(matchedId)) {
          incomingByComputerId.set(matchedId, incoming);
          matchedIncomingKeys.add(incoming.key);
        }
      }
    }
  }

  for (const disconnected of rememberedDisconnectedIncoming) {
    if (disconnected.environmentId && computerMap.has(disconnected.environmentId)) {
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

    const outgoingEnabled =
      !input.removedEnvironmentIds.has(envId) && (env !== null ? env.entry.enabled : disc !== null);
    const incomingBlocked =
      isConnectPeerDisconnected(connectPeerRules, {
        proofKeyThumbprint: proofKey,
        environmentId: envId,
      }) || discRecord !== null;
    const incomingAllowed = role === "computer" && !incomingBlocked;

    const direction = resolveConnectDirection({
      role,
      outgoingEnabled,
      incomingAllowed,
      hostControllerOnly: input.hostControllerOnly,
    });

    const incompatibility = resolveEnvironmentIncompatibility({
      environment: env,
      discoveredDescriptor: discDescriptor,
    });
    const compatible = incompatibility === null;
    const outgoingAvailability = resolveEnvironmentListAvailability({
      connection: env?.connection ?? null,
      discoveryAvailability: disc?.availability,
      relayOnly: env === null ? true : isRelayOnlyConnection(env.entry, env.relayManaged),
    });
    const outgoingOnline =
      env !== null ? env.connection.phase === "connected" : disc?.availability === "online";
    const outgoingTransitStatus: "connecting" | "reconnecting" | null =
      outgoingEnabled &&
      compatible &&
      !outgoingOnline &&
      (outgoingAvailability === "connecting" || outgoingAvailability === "reconnecting")
        ? outgoingAvailability
        : null;
    const incomingOnline = incoming?.connected === true;
    const online = outgoingOnline || incomingOnline;

    const status: ConnectDeviceStatus =
      direction === "disconnected"
        ? "disconnected"
        : online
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
      hostControllerOnly: input.hostControllerOnly,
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
      status: "disconnected",
      direction: "disconnected",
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
      proofKeyThumbprint:
        disconnected.environmentId !== undefined && disconnected.key === disconnected.environmentId
          ? null
          : disconnected.key,
      relayManaged: true,
      traceId: null,
      controllerOnly: false,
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
  const onlinePeerCount = peers.filter(
    (peer) => peer.online && peer.status !== "disconnected" && peer.status !== "pending-approval",
  ).length;

  return { host, peers, all, onlinePeerCount };
}

/** True when a device belongs to the Connect account and supports account-wide sign-out. */
export function canSignOutConnectDevice(device: ConnectDeviceItem): boolean {
  if (device.role === "host" || device.status === "pending-approval") return false;
  return device.relayManaged || device.discovered !== null || device.incoming?.method === "connect";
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
 * Computes balanced left/right map node coordinates inside a 650px-wide dot-matrix stage.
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
    const edgeStartX = side === "left" ? 214 : 436;
    const edgeEndX = side === "left" ? 164 : 486;
    const gap = Math.abs(edgeEndX - edgeStartX);
    const midIndex = (count - 1) / 2;
    const maxTier = Math.floor(count / 2) - 1;
    items.forEach((item, index) => {
      const y = Math.round(topY + index * rowPitch);
      const x = side === "left" ? 84 : 566;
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

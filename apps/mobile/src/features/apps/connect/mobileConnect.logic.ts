/**
 * [INPUT]: Mobile saved connections, relay-discovered account computers with the time of their listing, catalog routing permissions, discovery error state, and persisted removed environment IDs.
 * [OUTPUT]: Deduplicated mobile computer list of the account, each with the shared availability answer, the part of it that "My computers" shows (every computer but one whose remote control is off), connector line presentation, code hosting sharing rows, hero card summary, and discovery notice resolution.
 * [POS]: Pure domain model for mobile Connect screens.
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
  environmentListingOf,
  managedRouteIssue,
  isOfflineLikeAvailability,
  resolveEnvironmentAvailability,
  type EnvironmentListAvailability,
} from "@t3tools/client-runtime/bottega/environment-availability";
import {
  type ConnectionAttemptError,
  type ConnectionCatalogEntry,
  type PullRequestRoutingPermission,
  type StoredPullRequestRoutingPermission,
  connectionCatalogDisplayUrl,
  pullRequestRoutingConnectionKey,
  pullRequestRoutingPermissionFor,
} from "@t3tools/client-runtime/connection";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import type { Discovery } from "@t3tools/client-runtime/relay";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ConnectPeerRefusalReason } from "@t3tools/contracts/bottega";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import {
  resolveEnvironmentDisplayName,
  resolveEnvironmentMachineKind,
} from "@t3tools/contracts/server";
import {
  CONNECT_DIMMED_LINE_OPACITY,
  CONNECT_DISCONNECTED_LINE_DASH,
  CONNECT_DISCONNECTED_LINE_OPACITY,
  CONNECT_LINE_STROKE_WIDTH,
  CONNECT_OFFLINE_LINE_DASH,
  CONNECT_SELECTED_LINE_STROKE_WIDTH,
  CONNECT_WARNING_LINE_DASH,
} from "@t3tools/shared/bottega/connect";
import * as Option from "effect/Option";

import type { MessageResolver } from "../../../i18n/messages";
import type { EnvironmentPresentation } from "../../../state/environments";

export type MobileComputerStatus =
  | "online"
  | "connecting"
  | "reconnecting"
  | "unreachable"
  | "authorization"
  | "restricted"
  | "syncing"
  | "offline"
  | "remoteControlOff"
  | "remoteControlPaused"
  | "incompatible"
  | "disconnected";

export interface MobileConnectComputer {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly icon: EnvironmentMachineKind;
  readonly os: string | null;
  readonly version: string | null;
  readonly status: MobileComputerStatus;
  /**
   * The shared answer about the computer. `status` follows it, except for a computer that
   * this phone disconnected or cannot talk to, which says that instead.
   */
  readonly availability: EnvironmentListAvailability;
  readonly managedIssue?: ReturnType<typeof managedRouteIssue>;
  readonly online: boolean;
  readonly compatible: boolean;
  readonly incompatibility: ConnectIncompatibility | null;
  readonly connectRefusal: ConnectPeerRefusalReason | null;
  readonly enabled: boolean;
  readonly relayManaged: boolean;
  readonly environment: EnvironmentPresentation | null;
  readonly discovered: Discovery.RelayDiscoveredEnvironment | null;
}

function formatOsLabel(os: string | undefined | null): string | null {
  if (!os) return null;
  const lower = os.toLowerCase();
  if (lower === "darwin" || lower === "macos") return "macOS";
  if (lower === "win32" || lower === "windows") return "Windows";
  if (lower === "linux") return "Linux";
  return os;
}

/**
 * Merges saved mobile environments and relay-discovered computers into one deduplicated list
 * so every computer on the account appears exactly once.
 */
export function buildMobileComputerList(input: {
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
  readonly discoveredEnvironments: ReadonlyMap<string, Discovery.RelayDiscoveredEnvironment>;
  /** When the listing behind `discoveredEnvironments` was asked for. Undefined: none is loaded. */
  readonly listedAt?: number | undefined;
  readonly removedEnvironmentIds: ReadonlySet<EnvironmentId>;
}): ReadonlyArray<MobileConnectComputer> {
  const byId = new Map<
    EnvironmentId,
    {
      environment: EnvironmentPresentation | null;
      discovered: Discovery.RelayDiscoveredEnvironment | null;
    }
  >();

  for (const env of input.environments) {
    byId.set(env.environmentId, {
      environment: env,
      discovered: input.discoveredEnvironments.get(env.environmentId) ?? null,
    });
  }
  for (const [, disc] of input.discoveredEnvironments) {
    const id = disc.environment.environmentId;
    const existing = byId.get(id);
    if (existing) {
      existing.discovered = disc;
    } else {
      byId.set(id, { environment: null, discovered: disc });
    }
  }

  const list: MobileConnectComputer[] = [];
  for (const [environmentId, entry] of byId) {
    const env = entry.environment;
    const disc = entry.discovered;
    const serverConfig = env?.serverConfig ?? null;
    const discDescriptor = disc ? Option.getOrUndefined(disc.status)?.descriptor : undefined;
    const effectiveDiscDescriptor =
      env === null || isRelayOnlyConnection(env.entry, env.relayManaged)
        ? discDescriptor
        : undefined;
    const descriptor = serverConfig?.environment ?? effectiveDiscDescriptor ?? null;

    const incompatibility = resolveEnvironmentIncompatibility({
      environment: env,
      discoveredDescriptor: discDescriptor,
    });
    const compatible = incompatibility === null;
    const enabled =
      !input.removedEnvironmentIds.has(environmentId) &&
      (env !== null ? env.entry.enabled : disc !== null);
    const reading = {
      connection: env?.connection.lastKnown ?? env?.connection ?? null,
      relayOnly: env === null ? true : isRelayOnlyConnection(env.entry, env.relayManaged),
      listing: environmentListingOf(
        {
          environments: input.discoveredEnvironments,
          listed: input.listedAt !== undefined,
          listedAt: input.listedAt,
        },
        environmentId,
      ),
    };
    const availability = resolveEnvironmentAvailability(reading);
    // For a computer that this phone has not saved, "online" also needs the relay's own check:
    // the answer treats a check that failed as no objection.
    const lastOnline =
      compatible && availability === "online" && (env !== null || disc?.availability === "online");
    const online = lastOnline && env?.connection.phase !== "offline";
    const status: MobileComputerStatus = !compatible
      ? "incompatible"
      : !enabled
        ? "disconnected"
        : lastOnline
          ? "online"
          : availability === "online"
            ? "offline"
            : availability;

    const fallbackName = env?.label ?? disc?.environment.label ?? environmentId;
    const version =
      resolveDiagnosisServerVersion({
        cachedServerVersion: serverConfig?.environment.serverVersion,
        discoveredStatus: disc ? Option.getOrNull(disc.status) : null,
        useDiscovered:
          env === null ||
          (env.connection.phase !== "connected" &&
            hasConnectRelayRoute(env.entry, env.relayManaged)),
      }) ?? null;
    list.push({
      environmentId,
      name: resolveEnvironmentDisplayName(serverConfig, fallbackName),
      icon: resolveEnvironmentMachineKind(
        serverConfig ?? (descriptor ? { environment: descriptor } : null),
      ),
      os: formatOsLabel(descriptor?.platform.os),
      version,
      status,
      availability,
      managedIssue: managedRouteIssue(reading),
      online,
      compatible,
      incompatibility,
      connectRefusal: enabled ? (env?.connection.connectRefusal ?? null) : null,
      enabled,
      relayManaged: env ? env.relayManaged : disc !== null,
      environment: env,
      discovered: disc,
    });
  }

  const rank = (item: MobileConnectComputer) =>
    item.status === "online"
      ? 0
      : item.status === "connecting" ||
          item.status === "reconnecting" ||
          item.status === "authorization" ||
          item.status === "syncing"
        ? 1
        : isOfflineLikeAvailability(item.status)
          ? 2
          : item.status === "incompatible"
            ? 3
            : 4;
  return list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/**
 * The computers "My computers" shows. A computer whose remote control is off cannot be used
 * from the phone, and only the computer itself can turn it on, so the phone does not list it.
 * Its cached conversations stay in the thread list: they come from the saved connection.
 * The answer is the shared one, so a computer with a working connection is always listed.
 */
export function listedMobileComputers(
  computers: ReadonlyArray<MobileConnectComputer>,
): ReadonlyArray<MobileConnectComputer> {
  return computers.filter((computer) => computer.availability !== "remoteControlOff");
}

export function onlineComputerNames(
  computers: ReadonlyArray<MobileConnectComputer>,
): ReadonlyArray<string> {
  return computers
    .filter((computer) => computer.status === "online")
    .map((computer) => computer.name);
}

export type MobileConnectorLineTone = "active" | "warning" | "muted";

export interface MobileConnectorLine {
  readonly key: string;
  readonly tone: MobileConnectorLineTone;
  readonly endX: number;
  readonly strokeWidth: number;
  readonly strokeOpacity: number;
  readonly strokeDasharray: string | undefined;
}

/**
 * Resolves the SVG connector line attributes for a computer row in the mobile Connect tree,
 * matching desktop ConnectDeviceMap's active, warning, offline, disconnected, and dimmed styles.
 * Keys the Path by dash style so iOS Fabric (react-native-svg) remounts the view instead of
 * retaining a stale strokeDasharray when a computer transitions back to online.
 */
export function resolveMobileConnectorLine(input: {
  readonly environmentId: EnvironmentId;
  readonly status: MobileComputerStatus;
  readonly connectRefusal?: ConnectPeerRefusalReason | null;
  readonly selected: boolean;
  readonly dimmed?: boolean;
}): MobileConnectorLine {
  const active = input.status === "online" && input.connectRefusal == null;
  const warning =
    input.status === "connecting" ||
    input.status === "reconnecting" ||
    input.status === "authorization" ||
    input.status === "syncing" ||
    input.status === "incompatible" ||
    input.connectRefusal != null;
  const disconnected = input.status === "disconnected";
  const dashKind = active
    ? "solid"
    : warning
      ? "warning"
      : disconnected
        ? "disconnected"
        : "offline";
  return {
    key: `line-${input.environmentId}-${dashKind}`,
    tone: active ? "active" : warning ? "warning" : "muted",
    endX: active ? 34 : 37,
    strokeWidth:
      active && input.selected ? CONNECT_SELECTED_LINE_STROKE_WIDTH : CONNECT_LINE_STROKE_WIDTH,
    strokeOpacity: input.dimmed
      ? CONNECT_DIMMED_LINE_OPACITY
      : disconnected
        ? CONNECT_DISCONNECTED_LINE_OPACITY
        : 1,
    strokeDasharray: active
      ? undefined
      : warning
        ? CONNECT_WARNING_LINE_DASH
        : disconnected
          ? CONNECT_DISCONNECTED_LINE_DASH
          : CONNECT_OFFLINE_LINE_DASH,
  };
}

export interface MobileDiscoveryNotice {
  readonly detail: string | null;
  readonly traceId: string | null;
}

/**
 * Unwraps the Effect Option on relay discovery state so the reconnect strip only shows on an
 * actual discovery failure or when offline with no computers online.
 */
export function resolveMobileDiscoveryNotice(input: {
  readonly error: Option.Option<ConnectionAttemptError>;
  readonly offline: boolean;
  readonly onlineComputerCount: number;
  readonly resolveMessage?: MessageResolver;
}): MobileDiscoveryNotice | null {
  const rawError = Option.getOrNull(input.error);
  if (rawError === null && (!input.offline || input.onlineComputerCount > 0)) {
    return null;
  }
  const detail = rawError ? errorDisplayMessage(rawError, input.resolveMessage) : null;
  return {
    detail,
    traceId: rawError?.traceId ?? null,
  };
}

export interface MobileCodeHostingSharingRow {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  /** Shown only when multiple computers share the same display name so endpoints stay distinguishable. */
  readonly detail: string | null;
  readonly permission: PullRequestRoutingPermission;
  readonly disabled: boolean;
}

/**
 * Resolves per-computer code hosting sharing rows in the same display order and naming
 * as the Connect computer tree, backed by the connection catalog's routing permissions.
 */
export function buildMobileCodeHostingSharingRows(input: {
  readonly catalogEntries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>;
  readonly catalogReady: boolean;
  readonly permissions: ReadonlyArray<StoredPullRequestRoutingPermission>;
  readonly computers: ReadonlyArray<MobileConnectComputer>;
}): ReadonlyArray<MobileCodeHostingSharingRow> {
  const computerById = new Map<EnvironmentId, { computer: MobileConnectComputer; order: number }>();
  input.computers.forEach((computer, index) => {
    computerById.set(computer.environmentId, { computer, order: index });
  });

  const pending: Array<{
    readonly environmentId: EnvironmentId;
    readonly name: string;
    readonly identifier: string;
    readonly permission: PullRequestRoutingPermission;
    readonly disabled: boolean;
    readonly order: number;
  }> = [];
  const nameCounts = new Map<string, number>();

  for (const entry of input.catalogEntries.values()) {
    const environmentId = entry.target.environmentId;
    const match = computerById.get(environmentId);
    const name = match?.computer.name ?? entry.target.label;
    const targetLabel = entry.target.label.trim();
    const fallbackLabel = targetLabel.length > 0 && targetLabel !== name ? targetLabel : null;
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    pending.push({
      environmentId,
      name,
      identifier: connectionCatalogDisplayUrl(entry) ?? fallbackLabel ?? environmentId,
      permission: pullRequestRoutingPermissionFor(entry, input.permissions),
      disabled: !input.catalogReady || pullRequestRoutingConnectionKey(entry) === null,
      order: match?.order ?? Number.MAX_SAFE_INTEGER,
    });
  }

  return pending
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.name.localeCompare(b.name) ||
        a.identifier.localeCompare(b.identifier),
    )
    .map(({ order: _order, identifier, ...row }) => ({
      ...row,
      detail: (nameCounts.get(row.name) ?? 0) > 1 ? identifier : null,
    }));
}

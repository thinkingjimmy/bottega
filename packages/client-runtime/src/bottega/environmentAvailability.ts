/**
 * [INPUT]: Saved environment catalog/presentations and relay-discovered environment availability.
 * [OUTPUT]: Shared online/connecting/reconnecting/offline classification with the two remote control readings (off: the user's choice; paused: the account's plan has ended), row/filter status helpers, the rule for trying a refused connection again, and a stable availability atom.
 * [POS]: Shared Bottega availability rule consumed by mobile and web thread lists and Connect screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import type {
  EnvironmentConnectionPhase,
  EnvironmentConnectionPresentation,
  EnvironmentPresentation,
} from "../connection/presentation.ts";
import type {
  RelayEnvironmentAvailability,
  RelayEnvironmentDiscoveryState,
} from "../relay/discovery.ts";
import type { EnvironmentCatalogState } from "../state/connections.ts";
import { isRelayOnlyConnection } from "./connectCompatibility.ts";

export type EnvironmentListAvailability =
  | "online"
  | "connecting"
  | "reconnecting"
  | "offline"
  | "remoteControlOff"
  | "remoteControlPaused";
export type EnvironmentListIssue = Exclude<EnvironmentListAvailability, "online">;

/** Offline-like for every behavioural decision; only the visible label tells the three apart. */
export function isOfflineLikeAvailability(
  value: string | undefined,
): value is "offline" | "remoteControlOff" | "remoteControlPaused" {
  return value === "offline" || value === "remoteControlOff" || value === "remoteControlPaused";
}

function sameAvailabilityMap(
  left: ReadonlyMap<EnvironmentId, EnvironmentListIssue>,
  right: ReadonlyMap<EnvironmentId, EnvironmentListIssue>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [key, value] of left) {
    if (right.get(key) !== value) return false;
  }
  return true;
}

/**
 * Classifies a host as online, connecting, reconnecting, or offline so thread rows, filter sheets,
 * and Connect settings agree across initial connects, live drops, and failed backoff retries.
 */
export function resolveEnvironmentListAvailability(input: {
  readonly connection:
    | Pick<EnvironmentConnectionPresentation, "phase" | "error" | "awaitingApproval">
    | null
    | undefined;
  readonly discoveryAvailability?: RelayEnvironmentAvailability | undefined;
  readonly relayOnly?: boolean | undefined;
  readonly remoteControlOff?: boolean | undefined;
  readonly remoteControlPaused?: boolean | undefined;
}): EnvironmentListAvailability {
  const { connection, discoveryAvailability, relayOnly, remoteControlOff } = input;
  if (connection?.phase === "connected") return "online";
  // A computer reached over another working route is online above; when it is not, remote
  // control off reads before the offline/connecting branches so it never mislabels.
  if (remoteControlOff === true) return "remoteControlOff";
  // Off is the user's own choice and wins: a computer that is off is not waiting for a plan.
  if (input.remoteControlPaused === true) return "remoteControlPaused";
  if (connection?.awaitingApproval === true) return "connecting";
  if (connection == null) {
    if (discoveryAvailability === "offline") return "offline";
    if (discoveryAvailability === "checking") return "connecting";
    return "online";
  }
  switch (connection.phase) {
    case "connecting":
      return relayOnly !== false && discoveryAvailability === "offline" ? "offline" : "connecting";
    case "reconnecting":
      return connection.error !== null ? "offline" : "reconnecting";
    case "offline":
    case "available":
    case "error":
    case "unsupported":
      return "offline";
  }
}

/**
 * Normalizes a thread row's active connection status so failed backoff hosts read as offline
 * instead of reconnecting, matching Connect settings and idle rows on the same host.
 */
export function normalizeConnectionRowStatus<T extends string>(
  status: T,
  availability: EnvironmentListAvailability | undefined,
): T | "offline" {
  if (
    isOfflineLikeAvailability(availability) &&
    (status === "connecting" || status === "reconnecting")
  ) {
    return "offline";
  }
  return status;
}

/**
 * Resolves the host availability indicator for a thread row, omitting it when the row's primary
 * status already reports a connection state.
 */
export function resolveRowAvailabilityIndicator(
  status: string,
  availability: EnvironmentListIssue | undefined,
): EnvironmentListIssue | null {
  if (!availability) return null;
  if (status === "offline" || status === "connecting" || status === "reconnecting") {
    return null;
  }
  return availability;
}

/**
 * Normalizes a filter sheet's connection phase so hosts in failed backoff read as Offline instead
 * of Reconnecting, while preserving connecting, reconnecting, error, and unsupported labels.
 */
export function resolveFilterEnvironmentPhase(
  connectionState: EnvironmentConnectionPhase,
  availability: EnvironmentListAvailability | undefined,
): EnvironmentConnectionPhase {
  return normalizeConnectionRowStatus(connectionState, availability);
}

/**
 * True when a relay-only computer's remote control is off: the relay listing no longer offers
 * its tunnel, or the live connection was refused because the endpoint is not managed any more.
 */
export function isRemoteControlOffEnvironment(input: {
  readonly relayOnly: boolean;
  readonly listedProviderKind: string | undefined;
  readonly connectionFailureCause: string | undefined;
}): boolean {
  if (!input.relayOnly) return false;
  // A fresh listing is decisive: when it offers the tunnel again, remote control is back on
  // and any stored tunnel_not_enabled refusal is stale.
  if (input.listedProviderKind !== undefined) {
    return input.listedProviderKind !== "cloudflare_tunnel";
  }
  return input.connectionFailureCause === "tunnel_not_enabled";
}

/**
 * True when a relay-only computer's remote control is paused (the account's plan has ended):
 * the relay listing says so, or the relay refused the live connection for that reason.
 */
export function isRemoteControlPausedEnvironment(input: {
  readonly relayOnly: boolean;
  readonly listedPaused: boolean | undefined;
  readonly connectionFailureCause: string | undefined;
}): boolean {
  if (!input.relayOnly) return false;
  // The refusal keeps the reading after the listing stops saying it: the computer needs
  // minutes to come back, and `remoteControlRefusalLifted` tries the connection again then.
  return input.listedPaused === true || input.connectionFailureCause === "remote_control_paused";
}

/**
 * True when the relay refused a connection because remote control was off or paused, and its
 * listing no longer says so. Such a connection is blocked, not in backoff, so nothing tries
 * it again by itself.
 */
export function remoteControlRefusalLifted(
  connectionFailureCause: string | undefined,
  listed: Pick<RelayClientEnvironmentRecord, "endpoint" | "remoteControlPaused">,
): boolean {
  if (connectionFailureCause === "tunnel_not_enabled") {
    return listed.endpoint.providerKind === "cloudflare_tunnel";
  }
  return connectionFailureCause === "remote_control_paused" && listed.remoteControlPaused !== true;
}

export function createEnvironmentAvailabilityByIdAtom(input: {
  readonly catalogValueAtom: Atom.Atom<EnvironmentCatalogState>;
  readonly presentationAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<EnvironmentPresentation | null>;
  readonly discoveryStateValueAtom: Atom.Atom<RelayEnvironmentDiscoveryState>;
}): Atom.Atom<ReadonlyMap<EnvironmentId, EnvironmentListIssue>> {
  return Atom.make((get): ReadonlyMap<EnvironmentId, EnvironmentListIssue> => {
    const catalog = get(input.catalogValueAtom);
    const discovery = get(input.discoveryStateValueAtom);
    const next = new Map<EnvironmentId, EnvironmentListIssue>();
    for (const environmentId of catalog.entries.keys()) {
      const presentation = get(input.presentationAtom(environmentId));
      const discovered = discovery.environments.get(environmentId);
      const relayOnly = presentation === null ? true : isRelayOnlyConnection(presentation.entry);
      const availability = resolveEnvironmentListAvailability({
        connection: presentation?.connection ?? null,
        discoveryAvailability: discovered?.availability,
        relayOnly,
        remoteControlOff: isRemoteControlOffEnvironment({
          relayOnly,
          listedProviderKind: discovered?.environment.endpoint?.providerKind,
          connectionFailureCause: presentation?.connection.failureCause,
        }),
        remoteControlPaused: isRemoteControlPausedEnvironment({
          relayOnly,
          listedPaused: discovered?.environment.remoteControlPaused,
          connectionFailureCause: presentation?.connection.failureCause,
        }),
      });
      if (availability !== "online") {
        next.set(environmentId, availability);
      }
    }
    const previous = Option.getOrNull(get.self<ReadonlyMap<EnvironmentId, EnvironmentListIssue>>());
    return previous !== null && sameAvailabilityMap(previous, next) ? previous : next;
  }).pipe(Atom.withLabel("bottega-environment-availability-by-id"));
}

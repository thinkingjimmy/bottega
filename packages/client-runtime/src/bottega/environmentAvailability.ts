/**
 * [INPUT]: Saved environment catalog/presentations and relay-discovered environment availability.
 * [OUTPUT]: Shared online/connecting/reconnecting/offline classification, row/filter status helpers, and a stable availability atom.
 * [POS]: Shared Bottega availability rule consumed by mobile and web thread lists and Connect screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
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

export type EnvironmentListAvailability = "online" | "connecting" | "reconnecting" | "offline";
export type EnvironmentListIssue = Exclude<EnvironmentListAvailability, "online">;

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
}): EnvironmentListAvailability {
  const { connection, discoveryAvailability, relayOnly } = input;
  if (connection?.phase === "connected") return "online";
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
  if (availability === "offline" && (status === "connecting" || status === "reconnecting")) {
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
      });
      if (availability !== "online") {
        next.set(environmentId, availability);
      }
    }
    const previous = Option.getOrNull(get.self<ReadonlyMap<EnvironmentId, EnvironmentListIssue>>());
    return previous !== null && sameAvailabilityMap(previous, next) ? previous : next;
  }).pipe(Atom.withLabel("bottega-environment-availability-by-id"));
}

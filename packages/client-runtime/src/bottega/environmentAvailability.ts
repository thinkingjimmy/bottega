/**
 * [INPUT]: A computer's connection state with the time of the relay's last plan refusal, and the account's latest listing with its time.
 * [OUTPUT]: resolveEnvironmentAvailability, the one answer about a computer (online, connecting, reconnecting, offline, remote control off, remote control paused), isPauseLifted for a blocked connection that may be tried again, row/filter status helpers, and a stable availability atom.
 * [POS]: Shared Bottega availability rule consumed by mobile and web thread lists and Connect screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";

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
  | "unreachable"
  | "authorization"
  | "restricted"
  | "syncing"
  | "offline"
  | "remoteControlOff"
  | "remoteControlPaused";
export type EnvironmentListIssue = Exclude<EnvironmentListAvailability, "online">;

/** Offline-like for every behavioural decision; only the visible label tells the three apart. */
export function isOfflineLikeAvailability(
  value: string | undefined,
): value is "offline" | "unreachable" | "restricted" | "remoteControlOff" | "remoteControlPaused" {
  return (
    value === "offline" ||
    value === "unreachable" ||
    value === "restricted" ||
    value === "remoteControlOff" ||
    value === "remoteControlPaused"
  );
}

/**
 * The computer is there but its remote control is not: the user turned it off, or its plan
 * paused it. Surfaces that carry these two states by themselves (the composer bar, the
 * dimmed sidebar row) read them through this predicate, never as offline.
 */
export function isRemoteControlCarriedAvailability(
  value: string | undefined,
): value is "remoteControlOff" | "remoteControlPaused" {
  return value === "remoteControlOff" || value === "remoteControlPaused";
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

/** What the account's latest listing says about one computer. */
export interface EnvironmentListing {
  /** When the request for the loaded listing was sent (epoch ms). Undefined: its time is not known, or none is loaded. */
  readonly listedAt?: number | undefined;
  /** The computer's record in the listing. Undefined: none is loaded, or it does not have the computer. */
  readonly record?:
    | {
        readonly endpoint?: { readonly providerKind: string } | undefined;
        readonly remoteControlPaused?: boolean | undefined;
      }
    | undefined;
  /** The relay's health check of the computer. */
  readonly availability?: RelayEnvironmentAvailability | undefined;
}

export const NO_ENVIRONMENT_LISTING: EnvironmentListing = {};

/** The listing's part for one computer. */
export function environmentListingOf(
  discovery: Pick<RelayEnvironmentDiscoveryState, "environments" | "listed" | "listedAt">,
  environmentId: string,
): EnvironmentListing {
  const discovered = discovery.environments.get(environmentId);
  if (!discovery.listed && discovered === undefined) return NO_ENVIRONMENT_LISTING;
  return {
    listedAt: discovery.listedAt,
    record: discovered?.environment,
    availability: discovered?.availability,
  };
}

/** A separate explanation for the managed part of a mixed-route computer. */
export function managedRouteIssue(input: {
  readonly relayOnly: boolean;
  readonly connection: ConnectionReading | null | undefined;
  readonly listing: EnvironmentListing;
}): "remoteControlOff" | "remoteControlPaused" | undefined {
  if (input.relayOnly) return undefined;
  const { record, listedAt } = input.listing;
  const last = input.connection?.recovery?.results.find(
    (result) =>
      result.managed &&
      (result.cause === "remote_control_paused" || result.cause === "tunnel_not_enabled"),
  );
  if (record?.endpoint && record.endpoint.providerKind !== "cloudflare_tunnel")
    return "remoteControlOff";
  if (record?.remoteControlPaused) return "remoteControlPaused";
  if (!last || (listedAt !== undefined && listedAt > last.checkedAt)) return undefined;
  return last.cause === "remote_control_paused" ? "remoteControlPaused" : "remoteControlOff";
}

type RefusalReading = Pick<EnvironmentConnectionPresentation, "failureCause" | "refusedAt">;
type ConnectionReading = RefusalReading &
  Pick<EnvironmentConnectionPresentation, "phase" | "error" | "awaitingApproval" | "recovery">;

/**
 * True when remote control is paused for a relay-only computer (the account's plan has ended).
 * The newer of the two decides: the listing's mark, or the relay's refusal of a connection.
 * A listing with no known time counts as older than a refusal, and the other way round.
 */
function isPausedByNewest(
  listing: EnvironmentListing,
  connection: RefusalReading | null | undefined,
): boolean {
  const refused = connection?.failureCause === "remote_control_paused";
  const listed = listing.record !== undefined || listing.listedAt !== undefined;
  const listingSaysPaused = listing.record?.remoteControlPaused === true;
  if (!refused) return listingSaysPaused;
  if (!listed) return true;
  const listingIsNewer =
    listing.listedAt !== undefined &&
    (connection.refusedAt === undefined || listing.listedAt > connection.refusedAt);
  return listingIsNewer ? listingSaysPaused : true;
}

/**
 * True when a connection is blocked on the relay's plan refusal and a newer listing no longer
 * marks the computer: the pause is over, and nothing else tries a blocked connection again.
 */
export function isPauseLifted(
  listing: EnvironmentListing,
  connection: RefusalReading | null | undefined,
): boolean {
  return (
    connection?.failureCause === "remote_control_paused" && !isPausedByNewest(listing, connection)
  );
}

/**
 * The one answer about a computer, for every screen: usable (online), on its way (connecting,
 * reconnecting), offline, remote control off (the user's choice), or remote control paused.
 * A working connection wins over everything a listing says.
 */
export function resolveEnvironmentAvailability(input: {
  readonly connection: ConnectionReading | null | undefined;
  /** False for a computer with a route of its own (direct or SSH): the account does not decide for it. */
  readonly relayOnly: boolean;
  readonly listing: EnvironmentListing;
}): EnvironmentListAvailability {
  const { connection, listing, relayOnly } = input;
  if (connection?.phase === "connected") return "online";
  if (relayOnly) {
    // A listing is decisive for "off": when it offers the tunnel again, a stored
    // tunnel_not_enabled refusal is stale. Off is the user's choice and reads before a pause.
    const listedKind = listing.record?.endpoint?.providerKind;
    const off =
      listedKind === undefined
        ? connection?.failureCause === "tunnel_not_enabled"
        : listedKind !== "cloudflare_tunnel";
    if (off) return "remoteControlOff";
    if (isPausedByNewest(listing, connection)) return "remoteControlPaused";
  }
  if (connection?.awaitingApproval === true) return "connecting";
  if (connection == null) {
    if (listing.availability === "offline") return "offline";
    if (listing.availability === "checking") return "connecting";
    return "online";
  }
  switch (connection.phase) {
    case "connecting":
    case "reconnecting":
      return connection.recovery?.issue ?? connection.phase;
    case "offline":
    case "available":
    case "error":
    case "unsupported":
      return "offline";
  }
}

/**
 * A thread mirrors confirmed host unavailability. A failed retry alone is not evidence of it.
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
    const previous = Option.getOrNull(get.self<ReadonlyMap<EnvironmentId, EnvironmentListIssue>>());
    const next = new Map<EnvironmentId, EnvironmentListIssue>();
    for (const environmentId of catalog.entries.keys()) {
      const presentation = get(input.presentationAtom(environmentId));
      if (presentation?.connection.phase === "offline") {
        const last = previous?.get(environmentId);
        if (last) next.set(environmentId, last);
        continue;
      }
      const availability = resolveEnvironmentAvailability({
        connection: presentation?.connection ?? null,
        relayOnly: presentation === null ? true : isRelayOnlyConnection(presentation.entry),
        listing: environmentListingOf(discovery, environmentId),
      });
      if (availability !== "online") {
        next.set(environmentId, availability);
      }
    }
    return previous !== null && sameAvailabilityMap(previous, next) ? previous : next;
  }).pipe(Atom.withLabel("bottega-environment-availability-by-id"));
}

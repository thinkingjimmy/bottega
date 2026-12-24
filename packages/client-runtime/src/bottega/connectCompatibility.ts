/**
 * [INPUT]: Saved environment catalog/presentation state and optional relay-discovered host descriptors.
 * [OUTPUT]: Direction-aware Connect compatibility classification that preserves independently saved direct/SSH routes.
 * [POS]: Shared Bottega Connect compatibility helper consumed by web and mobile Connect views.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ORCHESTRATION_PROTOCOL_VERSION,
  type ExecutionEnvironmentDescriptor,
} from "@t3tools/contracts/environment";

import type { ConnectionCatalogEntry } from "../connection/catalog.ts";
import { orchestrationProtocolCompatibilityError } from "../connection/compatibility.ts";
import type { EnvironmentPresentation } from "../connection/presentation.ts";
import { connectionRoutes, hasRelayRoute, isRelayLearnedRoute } from "../connection/routes.ts";

export type ProtocolIncompatibility = "host-outdated" | "client-outdated";

export type ConnectIncompatibility = ProtocolIncompatibility | "incompatible";

/**
 * Classifies a descriptor's protocol mismatch direction without collapsing newer hosts into
 * older-host update guidance.
 */
export function resolveProtocolIncompatibility(
  descriptor: ExecutionEnvironmentDescriptor | undefined,
): ProtocolIncompatibility | null {
  if (descriptor === undefined) return null;
  if (orchestrationProtocolCompatibilityError(descriptor) === null) return null;
  const serverProtocolVersion = descriptor.orchestrationProtocolVersion ?? 1;
  return serverProtocolVersion > ORCHESTRATION_PROTOCOL_VERSION
    ? "client-outdated"
    : "host-outdated";
}

/**
 * Matches `watchDiscoveredCompatibility` in `connection/layer.ts`: a relay discovery descriptor
 * only describes a saved connection when that entry has a relay route and no independently saved
 * direct/SSH route.
 */
export function isRelayOnlyConnection(
  entry: Partial<ConnectionCatalogEntry> | undefined,
  relayManaged?: boolean,
): boolean {
  if (!entry?.target) {
    return relayManaged === true;
  }
  const catalogEntry = entry as ConnectionCatalogEntry;
  if (!hasRelayRoute(catalogEntry)) return false;
  const independentRoutes = connectionRoutes(catalogEntry).filter(
    (route) => route.profile === undefined || !isRelayLearnedRoute(route),
  );
  return independentRoutes.length === 1;
}

/**
 * Resolves compatibility for a saved environment and/or relay discovery record. Independently
 * saved direct/SSH routes keep their own compatibility even when a relay host shares the same
 * environment ID, and rejection direction distinguishes outdated hosts from outdated clients.
 */
export function resolveEnvironmentIncompatibility(input: {
  readonly environment:
    | (Pick<EnvironmentPresentation, "connection" | "serverConfig"> & {
        readonly entry: Partial<ConnectionCatalogEntry>;
        readonly relayManaged?: boolean;
      })
    | null;
  readonly discoveredDescriptor: ExecutionEnvironmentDescriptor | undefined;
}): ConnectIncompatibility | null {
  const { environment, discoveredDescriptor } = input;
  if (environment !== null) {
    const relayOnly = isRelayOnlyConnection(environment.entry, environment.relayManaged);
    if (environment.entry.serverUpdateRequired === true) {
      return "host-outdated";
    }
    if (environment.connection.phase === "unsupported") {
      const knownDescriptor =
        environment.serverConfig?.environment ?? (relayOnly ? discoveredDescriptor : undefined);
      return resolveProtocolIncompatibility(knownDescriptor) ?? "incompatible";
    }
    if (environment.connection.phase === "connected") {
      return null;
    }
    return relayOnly ? resolveProtocolIncompatibility(discoveredDescriptor) : null;
  }
  return resolveProtocolIncompatibility(discoveredDescriptor);
}

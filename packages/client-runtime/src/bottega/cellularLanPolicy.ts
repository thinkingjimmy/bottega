/**
 * [INPUT]: Candidate ConnectionRoute, PreparedConnection, ConnectionCatalogEntry, NetworkTransport, and optional Connectivity service.
 * [OUTPUT]: Pure transport filters and Effect helpers deciding whether LAN probes, host checks, or fallback dials should be skipped on cellular.
 * [POS]: Isolates Bottega's cellular LAN-skip optimization from inherited ConnectionDriver and EnvironmentSupervisor code.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isLocalLoopbackHost,
  isPrivateNetworkHost,
  isSharedAddressSpaceHost,
  isTailnetHost,
} from "@t3tools/shared/hostClassification";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { ConnectionCatalogEntry, ConnectionRoute } from "../connection/catalog.ts";
import type { Connectivity } from "../connection/connectivity.ts";
import type { NetworkTransport, PreparedConnection } from "../connection/model.ts";
import { connectionRouteKind, usableRoutes } from "../connection/routes.ts";

function isLanHttpBaseUrl(httpBaseUrl: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(httpBaseUrl).hostname;
  } catch {
    return false;
  }
  if (
    isLocalLoopbackHost(hostname) ||
    isTailnetHost(hostname) ||
    isSharedAddressSpaceHost(hostname)
  ) {
    return false;
  }
  return isPrivateNetworkHost(hostname);
}

export function shouldSkipRouteOnTransport(
  route: ConnectionRoute,
  transport: NetworkTransport,
): boolean {
  return transport === "cellular" && connectionRouteKind(route) === "lan";
}

export function shouldSkipPreparedHostOnTransport(
  prepared: Pick<PreparedConnection, "target" | "httpBaseUrl">,
  transport: NetworkTransport,
): boolean {
  if (transport !== "cellular") return false;
  if (
    prepared.target._tag !== "BearerConnectionTarget" &&
    prepared.target._tag !== "PrimaryConnectionTarget"
  ) {
    return false;
  }
  return isLanHttpBaseUrl(prepared.httpBaseUrl);
}

const readTransport = (
  connectivity: Option.Option<Connectivity["Service"]>,
): Effect.Effect<NetworkTransport> => {
  if (Option.isNone(connectivity) || connectivity.value.transport === undefined) {
    return Effect.succeed("unknown");
  }
  return connectivity.value.transport;
};

export const isRouteSkippedByConnectivity = (
  route: ConnectionRoute,
  connectivity: Option.Option<Connectivity["Service"]>,
): Effect.Effect<boolean> =>
  readTransport(connectivity).pipe(
    Effect.map((transport) => shouldSkipRouteOnTransport(route, transport)),
  );

export const isPreparedHostSkippedByConnectivity = (
  prepared: Pick<PreparedConnection, "target" | "httpBaseUrl">,
  connectivity: Option.Option<Connectivity["Service"]>,
): Effect.Effect<boolean> =>
  readTransport(connectivity).pipe(
    Effect.map((transport) => shouldSkipPreparedHostOnTransport(prepared, transport)),
  );

/**
 * Checks live transport right before dialing a route so even a dial started on Wi-Fi skips dead
 * LAN fallback after moving to cellular, while preserving full entry routes for `usableRoutes`.
 */
export const isRouteDialSkippedByConnectivity = (
  entry: ConnectionCatalogEntry,
  route: ConnectionRoute,
  connectivity: Option.Option<Connectivity["Service"]>,
): Effect.Effect<boolean> =>
  readTransport(connectivity).pipe(
    Effect.map(
      (transport) =>
        shouldSkipRouteOnTransport(route, transport) &&
        usableRoutes(entry).some((candidate) => !shouldSkipRouteOnTransport(candidate, transport)),
    ),
  );

/**
 * [INPUT]: Candidate ConnectionRoute, NetworkTransport, and optional Connectivity service.
 * [OUTPUT]: Pure transport filter and Effect helper deciding whether a route probe should be skipped.
 * [POS]: Isolates Bottega's cellular LAN-skip optimization from inherited ConnectionDriver code.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { ConnectionRoute } from "../connection/catalog.ts";
import type { Connectivity } from "../connection/connectivity.ts";
import type { NetworkTransport } from "../connection/model.ts";
import { connectionRouteKind } from "../connection/routes.ts";

export function shouldSkipRouteOnTransport(
  route: ConnectionRoute,
  transport: NetworkTransport,
): boolean {
  return transport === "cellular" && connectionRouteKind(route) === "lan";
}

export const isRouteSkippedByConnectivity = (
  route: ConnectionRoute,
  connectivity: Option.Option<Connectivity["Service"]>,
): Effect.Effect<boolean> => {
  if (Option.isNone(connectivity) || connectivity.value.transport === undefined) {
    return Effect.succeed(false);
  }
  return connectivity.value.transport.pipe(
    Effect.map((transport) => shouldSkipRouteOnTransport(route, transport)),
  );
};

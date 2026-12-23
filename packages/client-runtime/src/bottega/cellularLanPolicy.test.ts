/**
 * [INPUT]: Synthetic ConnectionRoute, PreparedConnection, and ConnectionCatalogEntry fixtures with NetworkTransport values.
 * [OUTPUT]: Unit test coverage for cellular LAN route, host-check, and dial-skip rules.
 * [POS]: Verifies only LAN routes/hosts are skipped on cellular while Wi-Fi/VPN/Relay and LAN-paired public HTTP routes remain eligible.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";

import {
  BearerConnectionProfile,
  type ConnectionCatalogEntry,
  type ConnectionRoute,
} from "../connection/catalog.ts";
import * as Connectivity from "../connection/connectivity.ts";
import {
  BearerConnectionTarget,
  RelayConnectionTarget,
  type NetworkTransport,
} from "../connection/model.ts";
import {
  isRouteDialSkippedByConnectivity,
  shouldSkipPreparedHostOnTransport,
  shouldSkipRouteOnTransport,
} from "./cellularLanPolicy.ts";

const envId = EnvironmentId.make("env-1");

const lanRoute: ConnectionRoute = {
  target: new BearerConnectionTarget({
    environmentId: envId,
    label: "Mac mini",
    connectionId: "lan-1",
  }),
  profile: Option.some(
    new BearerConnectionProfile({
      connectionId: "lan-1",
      environmentId: envId,
      label: "Mac mini",
      httpBaseUrl: "http://192.168.1.10:3773/",
      wsBaseUrl: "ws://192.168.1.10:3773/ws",
    }),
  ),
};

const relayRoute: ConnectionRoute = {
  target: new RelayConnectionTarget({
    environmentId: envId,
    label: "Mac mini",
  }),
  profile: Option.none(),
};

describe("cellularLanPolicy", () => {
  it("skips only LAN routes on cellular and keeps Wi-Fi, VPN, unknown, and Relay routes", () => {
    const transports: ReadonlyArray<NetworkTransport> = [
      "wifi",
      "ethernet",
      "vpn",
      "other",
      "unknown",
    ];
    expect(shouldSkipRouteOnTransport(lanRoute, "cellular")).toBe(true);
    expect(shouldSkipRouteOnTransport(relayRoute, "cellular")).toBe(false);
    for (const transport of transports) {
      expect(shouldSkipRouteOnTransport(lanRoute, transport)).toBe(false);
    }
  });

  it("skips prepared LAN hosts on cellular without skipping relay, loopback, or tailnet hosts", () => {
    expect(
      shouldSkipPreparedHostOnTransport(
        { target: lanRoute.target, httpBaseUrl: "http://192.168.1.10:3773/" },
        "cellular",
      ),
    ).toBe(true);
    expect(
      shouldSkipPreparedHostOnTransport(
        { target: lanRoute.target, httpBaseUrl: "http://192.168.1.10:3773/" },
        "wifi",
      ),
    ).toBe(false);
    expect(
      shouldSkipPreparedHostOnTransport(
        { target: relayRoute.target, httpBaseUrl: "http://192.168.1.10:3773/" },
        "cellular",
      ),
    ).toBe(false);
    expect(
      shouldSkipPreparedHostOnTransport(
        { target: lanRoute.target, httpBaseUrl: "http://127.0.0.1:3773/" },
        "cellular",
      ),
    ).toBe(false);
    expect(
      shouldSkipPreparedHostOnTransport(
        { target: lanRoute.target, httpBaseUrl: "http://100.64.0.10:3773/" },
        "cellular",
      ),
    ).toBe(false);
  });

  it.effect(
    "skips LAN dials on cellular when another usable route exists, including a public HTTP route sharing a LAN-paired token",
    () =>
      Effect.gen(function* () {
        const statusRef = yield* SubscriptionRef.make<"online" | "offline">("online");
        const cellularConnectivity = Option.some(
          Connectivity.Connectivity.of({
            status: SubscriptionRef.get(statusRef),
            changes: SubscriptionRef.changes(statusRef),
            transport: Effect.succeed("cellular"),
          }),
        );
        const publicHttpBorrowedLanToken: ConnectionRoute = {
          target: new BearerConnectionTarget({
            environmentId: envId,
            label: "Mac mini",
            connectionId: "lan-1@http://mac-mini.example.com:3773",
          }),
          profile: Option.some(
            new BearerConnectionProfile({
              connectionId: "lan-1@http://mac-mini.example.com:3773",
              environmentId: envId,
              label: "Mac mini",
              httpBaseUrl: "http://mac-mini.example.com:3773/",
              wsBaseUrl: "ws://mac-mini.example.com:3773/ws",
              learned: true,
            }),
          ),
        };
        const lanAndPublicEntry: ConnectionCatalogEntry = {
          target: lanRoute.target,
          profile: lanRoute.profile,
          enabled: true,
          alternateRoutes: [publicHttpBorrowedLanToken],
        };
        expect(
          yield* isRouteDialSkippedByConnectivity(
            lanAndPublicEntry,
            lanRoute,
            cellularConnectivity,
          ),
        ).toBe(true);
        expect(
          yield* isRouteDialSkippedByConnectivity(
            lanAndPublicEntry,
            publicHttpBorrowedLanToken,
            cellularConnectivity,
          ),
        ).toBe(false);

        const lanOnly: ConnectionCatalogEntry = {
          target: lanRoute.target,
          profile: lanRoute.profile,
          enabled: true,
        };
        expect(
          yield* isRouteDialSkippedByConnectivity(lanOnly, lanRoute, cellularConnectivity),
        ).toBe(false);
      }),
  );
});

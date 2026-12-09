/**
 * [INPUT]: Candidate routes (LAN, tailnet, public, relay) and NetworkTransport / Connectivity fixtures.
 * [OUTPUT]: Unit test coverage for Bottega's cellular LAN-skip policy.
 * [POS]: Verifies only LAN routes are skipped on cellular while Wi-Fi, VPN, and non-LAN routes remain active.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import { BearerConnectionTarget, RelayConnectionTarget } from "../connection/model.ts";
import { BearerConnectionProfile, type ConnectionRoute } from "../connection/catalog.ts";
import { isRouteSkippedByConnectivity, shouldSkipRouteOnTransport } from "./cellularLanPolicy.ts";

const ENV = { environmentId: EnvironmentId.make("env-1"), label: "Mac mini" };

function directRoute(httpBaseUrl: string): ConnectionRoute {
  return {
    target: new BearerConnectionTarget({ ...ENV, connectionId: httpBaseUrl }),
    profile: Option.some(
      new BearerConnectionProfile({
        connectionId: httpBaseUrl,
        environmentId: ENV.environmentId,
        label: ENV.label,
        httpBaseUrl,
        wsBaseUrl: httpBaseUrl.replace(/^http/, "ws"),
      }),
    ),
  };
}

const LAN_ROUTE = directRoute("http://192.168.1.42:3773/");
const TAILNET_ROUTE = directRoute("http://100.64.0.10:3773/");
const PUBLIC_ROUTE = directRoute("https://host.example.com/");
const RELAY_ROUTE: ConnectionRoute = {
  target: new RelayConnectionTarget(ENV),
  profile: Option.none(),
};

describe("cellularLanPolicy", () => {
  it("skips only LAN routes on cellular and keeps Wi-Fi, VPN, and non-LAN routes eligible", () => {
    expect(shouldSkipRouteOnTransport(LAN_ROUTE, "cellular")).toBe(true);
    expect(shouldSkipRouteOnTransport(LAN_ROUTE, "wifi")).toBe(false);
    expect(shouldSkipRouteOnTransport(LAN_ROUTE, "vpn")).toBe(false);
    expect(shouldSkipRouteOnTransport(LAN_ROUTE, "unknown")).toBe(false);
    expect(shouldSkipRouteOnTransport(TAILNET_ROUTE, "cellular")).toBe(false);
    expect(shouldSkipRouteOnTransport(PUBLIC_ROUTE, "cellular")).toBe(false);
    expect(shouldSkipRouteOnTransport(RELAY_ROUTE, "cellular")).toBe(false);
  });

  it.effect("reads optional transport from Connectivity and defaults to not skipping", () =>
    Effect.gen(function* () {
      expect(yield* isRouteSkippedByConnectivity(LAN_ROUTE, Option.none())).toBe(false);
      expect(
        yield* isRouteSkippedByConnectivity(
          LAN_ROUTE,
          Option.some({ status: Effect.succeed("online"), changes: Stream.empty }),
        ),
      ).toBe(false);
      expect(
        yield* isRouteSkippedByConnectivity(
          LAN_ROUTE,
          Option.some({
            status: Effect.succeed("online"),
            changes: Stream.empty,
            transport: Effect.succeed("cellular"),
          }),
        ),
      ).toBe(true);
      expect(
        yield* isRouteSkippedByConnectivity(
          LAN_ROUTE,
          Option.some({
            status: Effect.succeed("online"),
            changes: Stream.empty,
            transport: Effect.succeed("wifi"),
          }),
        ),
      ).toBe(false);
    }),
  );
});

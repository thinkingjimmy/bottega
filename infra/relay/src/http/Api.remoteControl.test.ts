/**
 * [INPUT]: The exported tunnel recovery functions of the relay HTTP API, with stubbed link, allocation and provider services and billing off.
 * [OUTPUT]: The turn-off race coverage a story cannot interleave: the recovery claim fails after the first link read, and the re-read answers remote_control_off.
 * [POS]: Unit coverage beside the RemoteControl story for infra/relay/src/http/Api.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as Billing from "../bottega/billing/Billing.ts";
import * as RelayDb from "../db.ts";
import * as EnvironmentLinks from "../environments/EnvironmentLinks.ts";
import * as ManagedEndpointAllocations from "../environments/ManagedEndpointAllocations.ts";
import * as ManagedEndpointProvider from "../environments/ManagedEndpointProvider.ts";
import * as ManagedTunnelLimits from "../environments/ManagedTunnelLimits.ts";
import { recoverEnvironmentTunnelRecord, registerEnvironmentTunnelRecovery } from "./Api.ts";

const ORIGIN = {
  kind: "loopback",
  host: "127.0.0.1",
  port: 3773,
} as never;

const endpoint = {
  providerKind: "cloudflare_tunnel",
  httpBaseUrl: "https://env.example.test",
  wsBaseUrl: "wss://env.example.test",
};

const linkWith = (providerKind: string) =>
  ({
    environmentPublicKey: "public-key",
    endpoint: { ...endpoint, providerKind },
  }) as never;

const input = {
  userId: "user-1",
  environmentId: "env-1",
  environmentPublicKey: "public-key",
  tunnelId: "tunnel-1",
  origin: ORIGIN,
};

/** The link reads cloudflare_tunnel once, then manual: the turn-off committed between the reads. */
const provideRace = <A, E, R>(effect: Effect.Effect<A, E, R>) => {
  const reads: Array<string> = [];
  const links = {
    getForUser: () =>
      Effect.sync(() => {
        const kind = reads.length === 0 ? "cloudflare_tunnel" : "manual";
        reads.push(kind);
        return linkWith(kind);
      }),
  };
  const allocations = { enableRecovery: () => Effect.succeed(false) };
  const provider = {
    reconcileOrigin: () => Effect.succeed("recovered"),
    provision: () =>
      Effect.succeed({
        endpoint,
        runtime: { tunnelId: "tunnel-1" },
      }),
    prepareDeprovision: () => Effect.succeed(null),
  };
  return effect.pipe(
    Effect.provideService(EnvironmentLinks.EnvironmentLinks, links as never),
    Effect.provideService(
      ManagedEndpointAllocations.ManagedEndpointAllocations,
      allocations as never,
    ),
    Effect.provideService(ManagedEndpointProvider.ManagedEndpointProvider, provider as never),
    // Billing is off: neither recovery asks for the plan, and what the question needs is not used.
    Effect.provideService(Billing.Billing, { enabled: false } as never),
    Effect.provideService(ManagedTunnelLimits.ManagedTunnelLimits, {} as never),
    Effect.provideService(RelayDb.RelayDb, {} as never),
  );
};

describe("tunnel recovery racing a remote control turn-off", () => {
  it.effect("register: a failed claim re-reads the link and answers remote_control_off", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(provideRace(registerEnvironmentTunnelRecovery(input)));
      expect(error).toMatchObject({
        _tag: "RelayRemoteControlOffError",
        code: "remote_control_off",
      });
    }),
  );

  it.effect("recover: a failed claim re-reads the link and answers remote_control_off", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        provideRace(
          recoverEnvironmentTunnelRecord({
            userId: input.userId,
            environmentId: input.environmentId,
            environmentPublicKey: input.environmentPublicKey,
            origin: ORIGIN,
            dnsMissing: false,
          }),
        ),
      );
      expect(error).toMatchObject({
        _tag: "RelayRemoteControlOffError",
        code: "remote_control_off",
      });
    }),
  );
});

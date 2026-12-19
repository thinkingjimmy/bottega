/**
 * [INPUT]: Mocked environment registry and relay discovery states.
 * [OUTPUT]: Proof that relay-adopted environments skip non-managed endpoints.
 * [POS]: Bottega's connection layer adoption test, beside the inherited connection layer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import { describe, expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type { ConnectionRegistration } from "./catalog.ts";
import * as EnvironmentRegistry from "./registry.ts";
import * as RelayEnvironmentDiscovery from "../relay/discovery.ts";
import { adoptDiscoveredEnvironments } from "./layer.ts";

const tunnelEnvironment = {
  environmentId: EnvironmentId.make("environment-tunnel"),
  label: "Tunnel",
  endpoint: {
    httpBaseUrl: "https://tunnel.example.test",
    wsBaseUrl: "wss://tunnel.example.test",
    providerKind: "cloudflare_tunnel",
  },
  linkedAt: "2026-06-01T00:00:00.000Z",
} satisfies RelayClientEnvironmentRecord;

const manualEnvironment = {
  environmentId: EnvironmentId.make("environment-manual"),
  label: "Manual",
  endpoint: {
    httpBaseUrl: "https://manual.example.test",
    wsBaseUrl: "wss://manual.example.test",
    providerKind: "manual",
  },
  linkedAt: "2026-06-01T00:00:00.000Z",
} satisfies RelayClientEnvironmentRecord;

describe("connection layer relay adoption", () => {
  it.effect("registers a discovered cloudflare_tunnel environment but not a manual one", () =>
    Effect.gen(function* () {
      const entries = yield* SubscriptionRef.make(new Map());
      const state = yield* SubscriptionRef.make(
        RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
      );
      const registered = yield* Deferred.make<void>();
      const started = yield* Deferred.make<void>();
      const generationStamped = yield* Deferred.make<void>();
      const calls: Array<string> = [];
      const registry = EnvironmentRegistry.EnvironmentRegistry.of({
        entries,
        relayGeneration: Deferred.complete(generationStamped, Effect.void).pipe(Effect.as(0)),
        register: (registration: ConnectionRegistration) =>
          Effect.gen(function* () {
            calls.push(registration.target.environmentId);
            yield* Deferred.complete(registered, Effect.void);
            return true;
          }),
      } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);
      const discovery = RelayEnvironmentDiscovery.RelayEnvironmentDiscovery.of({
        state,
        refresh: Deferred.complete(started, Effect.void).pipe(Effect.asVoid),
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* adoptDiscoveredEnvironments().pipe(Effect.forkScoped);
          yield* Deferred.await(started);
          yield* SubscriptionRef.set(state, {
            ...RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
            refreshing: true,
          });
          yield* Deferred.await(generationStamped);
          yield* SubscriptionRef.set(state, {
            ...RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
            listed: true,
            environments: new Map([
              // The manual environment comes first, so its skip is decided before the
              // tunnel registration resolves.
              [
                manualEnvironment.environmentId,
                {
                  environment: manualEnvironment,
                  availability: "online" as const,
                  status: Option.none(),
                  error: Option.none(),
                },
              ],
              [
                tunnelEnvironment.environmentId,
                {
                  environment: tunnelEnvironment,
                  availability: "online" as const,
                  status: Option.none(),
                  error: Option.none(),
                },
              ],
            ]),
          });
          yield* Deferred.await(registered);
        }),
      ).pipe(
        Effect.provideService(EnvironmentRegistry.EnvironmentRegistry, registry),
        Effect.provideService(RelayEnvironmentDiscovery.RelayEnvironmentDiscovery, discovery),
      );

      expect(calls).toEqual([tunnelEnvironment.environmentId]);
    }),
  );
});

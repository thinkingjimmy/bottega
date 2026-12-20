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
import { ConnectionBlockedError, RelayConnectionTarget } from "./model.ts";
import { adoptDiscoveredEnvironments, wakeBackedOffDiscoveredEnvironments } from "./layer.ts";

const tunnelEnvironment = {
  environmentId: EnvironmentId.make("environment-tunnel"),
  label: "Tunnel",
  endpoint: {
    httpBaseUrl: "https://tunnel.example.test",
    wsBaseUrl: "wss://tunnel.example.test",
    providerKind: "cloudflare_tunnel" as const,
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

  it.effect(
    "retries a tunnel_not_enabled-blocked relay connection once the listing offers the tunnel again",
    () =>
      Effect.gen(function* () {
        const savedEntry = {
          target: new RelayConnectionTarget({
            environmentId: tunnelEnvironment.environmentId,
            label: tunnelEnvironment.label,
          }),
          profile: Option.none(),
          enabled: true,
        };
        const entries = yield* SubscriptionRef.make(
          new Map([[tunnelEnvironment.environmentId, savedEntry]]),
        );
        const state = yield* SubscriptionRef.make(
          RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
        );
        const retried: Array<string> = [];
        const retriedOnce = yield* Deferred.make<void>();
        const stateQueried = yield* Deferred.make<void>();
        const blockedState = {
          desired: true,
          network: "online" as const,
          phase: "blocked" as const,
          stage: null,
          attempt: 1,
          generation: 1,
          lastFailure: new ConnectionBlockedError({
            reason: "permission",
            detail: "The relay no longer manages this endpoint",
            failureCause: "tunnel_not_enabled",
          }),
          retryAt: null,
          refusedRouteIds: [],
        };
        const registry = EnvironmentRegistry.EnvironmentRegistry.of({
          entries,
          state: () =>
            Effect.gen(function* () {
              yield* Deferred.complete(stateQueried, Effect.void);
              return blockedState;
            }),
          retryNow: (environmentId: string) =>
            Effect.gen(function* () {
              retried.push(environmentId);
              yield* Deferred.complete(retriedOnce, Effect.void);
            }),
        } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);
        const discovery = RelayEnvironmentDiscovery.RelayEnvironmentDiscovery.of({
          state,
          refresh: Effect.void,
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* wakeBackedOffDiscoveredEnvironments().pipe(Effect.forkScoped);
            // A listing that still lacks the tunnel does not retry the blocked connection.
            yield* SubscriptionRef.set(state, {
              ...RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
              environments: new Map([
                [
                  tunnelEnvironment.environmentId,
                  {
                    environment: {
                      ...tunnelEnvironment,
                      endpoint: { ...tunnelEnvironment.endpoint, providerKind: "manual" as const },
                    },
                    availability: "online" as const,
                    status: Option.some({
                      environmentId: tunnelEnvironment.environmentId,
                      endpoint: tunnelEnvironment.endpoint,
                      status: "online" as const,
                      checkedAt: "2026-06-01T00:00:01.000Z",
                    }),
                    error: Option.none(),
                  },
                ],
              ]),
            });
            yield* Deferred.await(stateQueried);
            yield* Effect.yieldNow;
            yield* Effect.yieldNow;
            expect(retried).toEqual([]);
            // When the listing offers the tunnel again, the blocked connection is retried.
            yield* SubscriptionRef.set(state, {
              ...RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
              environments: new Map([
                [
                  tunnelEnvironment.environmentId,
                  {
                    environment: tunnelEnvironment,
                    availability: "online" as const,
                    status: Option.some({
                      environmentId: tunnelEnvironment.environmentId,
                      endpoint: tunnelEnvironment.endpoint,
                      status: "online" as const,
                      checkedAt: "2026-06-01T00:00:02.000Z",
                    }),
                    error: Option.none(),
                  },
                ],
              ]),
            });
            yield* Deferred.await(retriedOnce);
          }),
        ).pipe(
          Effect.provideService(EnvironmentRegistry.EnvironmentRegistry, registry),
          Effect.provideService(RelayEnvironmentDiscovery.RelayEnvironmentDiscovery, discovery),
        );

        expect(retried).toEqual([tunnelEnvironment.environmentId]);
      }),
  );
});

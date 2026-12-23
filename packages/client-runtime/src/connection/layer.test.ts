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

  // bottega: One fixture for the discovery-wake cases. Each round uses its own environment
  // id, so retries attribute to their round whatever the fiber interleaving, and ends with
  // a control environment in backoff whose retry count is the milestone of processed rounds.
  const makeWakeFixture = Effect.gen(function* () {
    const environmentFor = (name: string) => ({
      environmentId: EnvironmentId.make(`environment-${name}`),
      label: name,
      endpoint: {
        httpBaseUrl: `https://${name}.example.test`,
        wsBaseUrl: `wss://${name}.example.test`,
        providerKind: "cloudflare_tunnel" as const,
      },
      linkedAt: "2026-06-01T00:00:00.000Z",
    });
    const controlEnvironment = environmentFor("control");
    const entries = yield* SubscriptionRef.make(
      new Map(
        [controlEnvironment, ...["one", "two", "three", "four", "five"].map(environmentFor)].map(
          (environment) => [
            environment.environmentId,
            {
              target: new RelayConnectionTarget({
                environmentId: environment.environmentId,
                label: environment.label,
              }),
              profile: Option.none(),
              enabled: true,
            } as const,
          ],
        ),
      ),
    );
    const state = yield* SubscriptionRef.make(
      RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
    );
    const retried: Array<string> = [];
    let controlRetries = 0;
    const retryAwaiters: Array<{ readonly count: number; readonly done: Deferred.Deferred<void> }> =
      [];
    const states = new Map<
      string,
      {
        phase: "blocked" | "connecting" | "backoff";
        failure: InstanceType<typeof ConnectionBlockedError> | null;
      }
    >([[controlEnvironment.environmentId, { phase: "backoff", failure: null }]]);
    const registry = EnvironmentRegistry.EnvironmentRegistry.of({
      entries,
      state: (environmentId: string) =>
        Effect.sync(() => {
          const current = states.get(environmentId) ?? {
            phase: "connecting" as const,
            failure: null,
          };
          return {
            desired: true,
            network: "online" as const,
            phase: current.phase,
            stage: null,
            attempt: 1,
            generation: 1,
            lastFailure: current.failure,
            retryAt: null,
            refusedRouteIds: [],
          };
        }),
      retryNow: (environmentId: string) =>
        Effect.gen(function* () {
          retried.push(environmentId);
          if (environmentId === controlEnvironment.environmentId) {
            controlRetries += 1;
            const count = controlRetries;
            for (const awaiter of retryAwaiters.splice(0)) {
              if (awaiter.count <= count) yield* Deferred.complete(awaiter.done, Effect.void);
            }
          }
        }),
    } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);
    const discovery = RelayEnvironmentDiscovery.RelayEnvironmentDiscovery.of({
      state,
      refresh: Effect.void,
    });
    let controlCheck = 0;
    /**
     * Publishes one round: the scenario's environment online with its own fresh check,
     * followed by the control environment. The scenario environment is mutated into
     * `states` before the publish.
     */
    const publishRound = (input: {
      readonly name: "one" | "two" | "three" | "four" | "five";
      readonly phase: "blocked" | "connecting" | "backoff";
      readonly failure: InstanceType<typeof ConnectionBlockedError> | null;
      readonly endpoint?: "manual";
      /** Republish the check the scenario environment already carried: no new retry may follow. */
      readonly checkedAt?: string;
    }) => {
      const environment = environmentFor(input.name);
      states.set(environment.environmentId, { phase: input.phase, failure: input.failure });
      controlCheck += 1;
      const entryFor = (roundEnvironment: ReturnType<typeof environmentFor>, checkedAt: string) =>
        [
          roundEnvironment.environmentId,
          {
            environment:
              input.endpoint === "manual" && roundEnvironment === environment
                ? {
                    ...roundEnvironment,
                    endpoint: { ...roundEnvironment.endpoint, providerKind: "manual" as const },
                  }
                : roundEnvironment,
            availability: "online" as const,
            status: Option.some({
              environmentId: roundEnvironment.environmentId,
              endpoint: roundEnvironment.endpoint,
              status: "online" as const,
              checkedAt,
            }),
            error: Option.none(),
          },
        ] as const;
      return SubscriptionRef.set(state, {
        ...RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
        environments: new Map([
          entryFor(environment, input.checkedAt ?? `2026-06-01T00:00:0${controlCheck}Z`),
          entryFor(controlEnvironment, `2026-06-01T00:01:0${controlCheck}Z`),
        ]),
      });
    };
    /** Resolves once the control retried the given number of times — one per fully processed round. */
    const awaitRetries = (count: number) =>
      Effect.gen(function* () {
        if (controlRetries >= count) return;
        const done = yield* Deferred.make<void>();
        retryAwaiters.push({ count, done });
        yield* Deferred.await(done);
      });
    const retriesOf = (name: string) => retried.filter((id) => id === `environment-${name}`).length;
    return { registry, discovery, retried, publishRound, awaitRetries, retriesOf };
  });

  const disconnected = () =>
    new ConnectionBlockedError({
      reason: "authentication",
      detail: "This device was disconnected on that computer.",
      hop: "server" as const,
      failureCause: "device_disconnected" as const,
    });

  it.effect(
    "retries a tunnel_not_enabled-blocked relay connection once the listing offers the tunnel again",
    () =>
      Effect.gen(function* () {
        const fixture = yield* makeWakeFixture;
        const tunnelNotEnabled = new ConnectionBlockedError({
          reason: "permission",
          detail: "The relay no longer manages this endpoint",
          failureCause: "tunnel_not_enabled",
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* wakeBackedOffDiscoveredEnvironments().pipe(Effect.forkScoped);
            // A listing that still lacks the tunnel does not retry the blocked connection.
            // Rounds pace behind the control's retry: the stream answers the current value
            // when it is ready, so a round published before the previous one is consumed
            // would conflate into it.
            yield* fixture.publishRound({
              name: "one",
              phase: "blocked",
              failure: tunnelNotEnabled,
              endpoint: "manual",
            });
            yield* fixture.awaitRetries(1);
            // When the listing offers the tunnel again, the blocked connection is retried.
            yield* fixture.publishRound({
              name: "two",
              phase: "blocked",
              failure: tunnelNotEnabled,
            });
            yield* fixture.awaitRetries(2);
            expect(fixture.retriesOf("one")).toBe(0);
            expect(fixture.retriesOf("two")).toBe(1);
            expect(fixture.retriesOf("control")).toBe(2);
          }),
        ).pipe(
          Effect.provideService(EnvironmentRegistry.EnvironmentRegistry, fixture.registry),
          Effect.provideService(
            RelayEnvironmentDiscovery.RelayEnvironmentDiscovery,
            fixture.discovery,
          ),
        );
      }),
  );

  it.effect(
    "retries a host-refused blocked connection once per new online check, never a signed-out or a connecting one",
    () =>
      Effect.gen(function* () {
        const fixture = yield* makeWakeFixture;
        const signedOut = new ConnectionBlockedError({
          reason: "authentication",
          detail: "This device was signed out on that computer.",
          hop: "server" as const,
          failureCause: "device_signed_out" as const,
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* wakeBackedOffDiscoveredEnvironments().pipe(Effect.forkScoped);
            // The first online check retries the disconnected refusal once. Rounds pace
            // behind the control's retry, or a listing published before the previous one
            // is consumed conflates into it.
            yield* fixture.publishRound({ name: "one", phase: "blocked", failure: disconnected() });
            yield* fixture.awaitRetries(1);
            expect(fixture.retriesOf("one")).toBe(1);

            // The same check published again is not a fresh one: no second retry.
            yield* fixture.publishRound({
              name: "one",
              phase: "blocked",
              failure: disconnected(),
              checkedAt: "2026-06-01T00:00:01Z",
            });
            yield* fixture.awaitRetries(2);
            expect(fixture.retriesOf("one")).toBe(1);

            // A newer check earns exactly one more.
            yield* fixture.publishRound({ name: "one", phase: "blocked", failure: disconnected() });
            yield* fixture.awaitRetries(3);
            expect(fixture.retriesOf("one")).toBe(2);

            // A signed-out device needs a new sign-in: no check retries it, also not one in
            // backoff, where its own ladder goes on undisturbed.
            yield* fixture.publishRound({ name: "one", phase: "blocked", failure: signedOut });
            yield* fixture.awaitRetries(4);
            yield* fixture.publishRound({ name: "one", phase: "backoff", failure: signedOut });
            yield* fixture.awaitRetries(5);
            expect(fixture.retriesOf("one")).toBe(2);

            // A connecting supervisor may hold the refusal of its last attempt; the retry
            // would interrupt the attempt in progress, so the check leaves it alone.
            yield* fixture.publishRound({
              name: "one",
              phase: "connecting",
              failure: disconnected(),
            });
            yield* fixture.awaitRetries(6);
            expect(fixture.retriesOf("one")).toBe(2);

            // Back blocked, the next check retries again.
            yield* fixture.publishRound({ name: "one", phase: "blocked", failure: disconnected() });
            yield* fixture.awaitRetries(7);
            expect(fixture.retriesOf("one")).toBe(3);
            expect(fixture.retriesOf("control")).toBe(7);
          }),
        ).pipe(
          Effect.provideService(EnvironmentRegistry.EnvironmentRegistry, fixture.registry),
          Effect.provideService(
            RelayEnvironmentDiscovery.RelayEnvironmentDiscovery,
            fixture.discovery,
          ),
        );
      }),
  );
});

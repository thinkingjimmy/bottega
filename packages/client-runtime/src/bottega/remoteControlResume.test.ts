/**
 * [INPUT]: A registry with one saved relay connection whose state the test sets, and a discovery state the test publishes.
 * [OUTPUT]: Proof of when a connection that the relay refused for an ended plan is tried again: after a newer listing without the mark, whichever of the listing and the blocked state arrives last.
 * [POS]: Unit test of remoteControlResume.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import type { ConnectionCatalogEntry, ConnectionRoute } from "../connection/catalog.ts";
import {
  BearerConnectionTarget,
  ConnectionBlockedError,
  RelayConnectionTarget,
  type SupervisorConnectionState,
} from "../connection/model.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import * as RelayEnvironmentDiscovery from "../relay/discovery.ts";
import { retryUnpausedEnvironments } from "./remoteControlResume.ts";

const environmentId = EnvironmentId.make("environment-paused");
// Saved after the paused computer, so reading its state means the paused one was decided.
const lastEnvironmentId = EnvironmentId.make("environment-last");
const savedEntry = (id: EnvironmentId) => ({
  target: new RelayConnectionTarget({ environmentId: id, label: id }),
  profile: Option.none(),
  enabled: true,
});
const record = {
  environmentId,
  label: "Mini",
  endpoint: {
    httpBaseUrl: "https://mini.example.test",
    wsBaseUrl: "wss://mini.example.test",
    providerKind: "cloudflare_tunnel" as const,
  },
  linkedAt: "2026-06-01T00:00:00.000Z",
};

type ConnectionState = Pick<SupervisorConnectionState, "phase" | "lastFailure">;
const blockedAt = (refusedAt: number): ConnectionState => ({
  phase: "blocked",
  lastFailure: new ConnectionBlockedError({
    reason: "permission",
    detail: "Remote control is paused.",
    hop: "relay",
    failureCause: "remote_control_paused",
    refusedAt,
  }),
});
const CONNECTING: ConnectionState = { phase: "connecting", lastFailure: null };

/** The watcher over a registry and a discovery that the test drives. */
const makeHarness = Effect.fnUntraced(function* (
  initial: ConnectionState,
  alternateRoutes: ReadonlyArray<ConnectionRoute> = [],
) {
  const connection = yield* SubscriptionRef.make(initial);
  const discoveryState = yield* SubscriptionRef.make(
    RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
  );
  // How many times the watcher has looked at every saved connection.
  const looks = yield* SubscriptionRef.make(0);
  // The time of the listing at each retry.
  const retries = yield* SubscriptionRef.make<ReadonlyArray<number | undefined>>([]);
  const registry = EnvironmentRegistry.EnvironmentRegistry.of({
    entries: yield* SubscriptionRef.make(
      new Map<EnvironmentId, ConnectionCatalogEntry>([
        [environmentId, { ...savedEntry(environmentId), alternateRoutes }],
        [lastEnvironmentId, savedEntry(lastEnvironmentId)],
      ]),
    ),
    state: (id: string) =>
      id === environmentId
        ? SubscriptionRef.get(connection)
        : SubscriptionRef.update(looks, (count) => count + 1).pipe(
            Effect.as({ phase: "connected" as const, lastFailure: null }),
          ),
    // As the registry does: the stream runs with the connection's supervisor.
    runStream: <A, E>(
      id: string,
      stream: Stream.Stream<A, E, EnvironmentSupervisor.EnvironmentSupervisor>,
    ) =>
      id === environmentId
        ? Stream.provideService(stream, EnvironmentSupervisor.EnvironmentSupervisor, {
            state: connection,
          } as unknown as EnvironmentSupervisor.EnvironmentSupervisor["Service"])
        : Stream.never,
    retryNow: () =>
      SubscriptionRef.get(discoveryState).pipe(
        Effect.flatMap(({ listedAt }) =>
          SubscriptionRef.update(retries, (current) => [...current, listedAt]),
        ),
      ),
  } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);
  const discovery = RelayEnvironmentDiscovery.RelayEnvironmentDiscovery.of({
    state: discoveryState,
    refresh: Effect.void,
  });

  /** Runs the change and waits until the watcher has looked once more. */
  const looked = <A>(change: Effect.Effect<A>) =>
    Effect.gen(function* () {
      const before = yield* SubscriptionRef.get(looks);
      yield* change;
      yield* SubscriptionRef.changes(looks).pipe(
        Stream.filter((count) => count > before),
        Stream.runHead,
      );
    });
  const list = (listedAt: number, remoteControlPaused?: boolean) =>
    SubscriptionRef.set(discoveryState, {
      ...RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
      listed: true,
      listedAt,
      environments: new Map([
        [
          environmentId,
          {
            environment:
              remoteControlPaused === undefined ? record : { ...record, remoteControlPaused },
            // The computer is offline: a retry does not wait for it.
            availability: "offline" as const,
            status: Option.none(),
            error: Option.none(),
          },
        ],
      ]),
    });
  const retriesReach = (count: number) =>
    SubscriptionRef.changes(retries).pipe(
      Stream.filter((current) => current.length >= count),
      Stream.runHead,
      Effect.map(Option.getOrThrow),
    );

  return {
    looked,
    list,
    retriesReach,
    retries: SubscriptionRef.get(retries),
    setConnection: (state: ConnectionState) => SubscriptionRef.set(connection, state),
    run: <A, E>(test: Effect.Effect<A, E>) =>
      Effect.scoped(retryUnpausedEnvironments().pipe(Effect.forkScoped, Effect.andThen(test))).pipe(
        Effect.provideService(EnvironmentRegistry.EnvironmentRegistry, registry),
        Effect.provideService(RelayEnvironmentDiscovery.RelayEnvironmentDiscovery, discovery),
      ),
  };
});

it.effect(
  "tries a paused connection again once after a newer listing without the mark, also for a computer that is offline",
  () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness(blockedAt(20));
      yield* harness.run(
        Effect.gen(function* () {
          // A listing that is older than the refusal, and a newer one that still says paused.
          yield* harness.looked(harness.list(10, false));
          yield* harness.looked(harness.list(30, true));
          expect(yield* harness.retries).toEqual([]);
          // The plan is back.
          yield* harness.list(40, false);
          expect(yield* harness.retriesReach(1)).toEqual([40]);
          // The same listing changes again while its checks run: no second try.
          yield* harness.looked(harness.list(40, false));
          // The try was refused again, after that listing: only a newer listing ends it.
          yield* harness.looked(harness.setConnection(blockedAt(50)));
          yield* harness.looked(harness.list(40, false));
          expect(yield* harness.retries).toEqual([40]);
          yield* harness.list(60);
          expect(yield* harness.retriesReach(2)).toEqual([40, 60]);
        }),
      );
    }),
);

it.effect(
  "tries the connection when it becomes blocked after the listing that ended its pause had arrived",
  () =>
    Effect.gen(function* () {
      // The relay has refused, at 20, and the connection has not yet published that.
      const harness = yield* makeHarness(CONNECTING);
      yield* harness.run(
        Effect.gen(function* () {
          yield* harness.looked(harness.list(30, false));
          expect(yield* harness.retries).toEqual([]);
          // No listing follows: the blocked state itself has to start the look.
          yield* harness.setConnection(blockedAt(20));
          expect(yield* harness.retriesReach(1)).toEqual([30]);
        }),
      );
    }),
);

// On cellular the pairing's LAN address is skipped, so the plan's refusal is the only answer.
it.effect("tries a computer that also has a pairing of its own again", () =>
  Effect.gen(function* () {
    const pairing = {
      target: new BearerConnectionTarget({ environmentId, label: "Mini", connectionId: "lan" }),
      profile: Option.none(),
    };
    const harness = yield* makeHarness(blockedAt(20), [pairing]);
    yield* harness.run(
      Effect.gen(function* () {
        yield* harness.list(30, false);
        expect(yield* harness.retriesReach(1)).toEqual([30]);
      }),
    );
  }),
);

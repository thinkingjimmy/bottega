/**
 * [INPUT]: A registry with one saved relay connection in a state the test sets, and a discovery state the test publishes.
 * [OUTPUT]: Proof of when a connection that the relay refused for an ended plan is tried again.
 * [POS]: Unit test of remoteControlResume.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { ConnectionBlockedError, RelayConnectionTarget } from "../connection/model.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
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

const refusedAt = (time: number) =>
  new ConnectionBlockedError({
    reason: "permission",
    detail: "Remote control is paused.",
    hop: "relay",
    failureCause: "remote_control_paused",
    refusedAt: time,
  });

it.effect(
  "tries a paused connection again once after a newer listing without the mark, also for a computer that is offline",
  () =>
    Effect.gen(function* () {
      const entries = yield* SubscriptionRef.make(
        new Map([
          [environmentId, savedEntry(environmentId)],
          [lastEnvironmentId, savedEntry(lastEnvironmentId)],
        ]),
      );
      const discoveryState = yield* SubscriptionRef.make(
        RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
      );
      const connection = { lastFailure: refusedAt(20) };
      const retried: Array<string> = [];
      let handled = yield* Deferred.make<void>();
      const registry = EnvironmentRegistry.EnvironmentRegistry.of({
        entries,
        state: (id: string) =>
          id === environmentId
            ? Effect.succeed({ phase: "blocked" as const, lastFailure: connection.lastFailure })
            : Deferred.succeed(handled, undefined).pipe(
                Effect.as({ phase: "connected" as const, lastFailure: null }),
              ),
        retryNow: (id: string) => Effect.sync(() => void retried.push(id)),
      } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);
      const discovery = RelayEnvironmentDiscovery.RelayEnvironmentDiscovery.of({
        state: discoveryState,
        refresh: Effect.void,
      });
      // Publishes a listing and waits until the paused computer was decided for it.
      const list = Effect.fnUntraced(function* (listedAt: number, remoteControlPaused?: boolean) {
        handled = yield* Deferred.make<void>();
        yield* SubscriptionRef.set(discoveryState, {
          ...RelayEnvironmentDiscovery.EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
          listed: true,
          listedAt,
          environments: new Map([
            [
              environmentId,
              {
                environment:
                  remoteControlPaused === undefined ? record : { ...record, remoteControlPaused },
                availability: "offline" as const,
                status: Option.none(),
                error: Option.none(),
              },
            ],
          ]),
        });
        yield* Deferred.await(handled);
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* retryUnpausedEnvironments().pipe(Effect.forkScoped);
          // A listing that is older than the refusal, and a newer one that still says paused.
          yield* list(10, false);
          yield* list(30, true);
          expect(retried).toEqual([]);
          // The plan is back. The computer is still offline: the try does not wait for it.
          yield* list(40, false);
          expect(retried).toEqual([environmentId]);
          // The same listing changes again while its checks run: no second try.
          yield* list(40, false);
          expect(retried).toEqual([environmentId]);
          // The try was refused again, after that listing: only a newer listing ends it.
          connection.lastFailure = refusedAt(50);
          yield* list(40, false);
          expect(retried).toEqual([environmentId]);
          yield* list(60);
          expect(retried).toEqual([environmentId, environmentId]);
        }),
      ).pipe(
        Effect.provideService(EnvironmentRegistry.EnvironmentRegistry, registry),
        Effect.provideService(RelayEnvironmentDiscovery.RelayEnvironmentDiscovery, discovery),
      );
    }),
);

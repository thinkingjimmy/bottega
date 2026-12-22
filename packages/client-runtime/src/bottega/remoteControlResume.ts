/**
 * [INPUT]: The environment registry's saved connections and their states, and relay discovery's listing.
 * [OUTPUT]: retryUnpausedEnvironments: tries a connection again once a newer listing no longer marks its computer paused. It looks each time the listing changes and each time a connection becomes blocked.
 * [POS]: Ends a pause in the connection runtime; connection/layer.ts starts it. remoteControlPause.ts begins the pause, and environmentAvailability.ts holds the rule both follow.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import type { ConnectionAttemptError } from "../connection/model.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import * as RelayEnvironmentDiscovery from "../relay/discovery.ts";
import { isRelayOnlyConnection } from "./connectCompatibility.ts";
import { environmentListingOf, isPauseLifted } from "./environmentAvailability.ts";

/**
 * A connection that the relay refused for an ended plan is blocked, so nothing tries it
 * again. When a newer listing no longer marks its computer, this tries it once: the
 * connection then follows its normal course, also for a computer that is asleep.
 */
export const retryUnpausedEnvironments = Effect.fn("bottega.retryUnpausedEnvironments")(
  function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const discovery = yield* RelayEnvironmentDiscovery.RelayEnvironmentDiscovery;
    // One try for each refusal: a listing changes several times while its checks run.
    const tried = new Map<string, ConnectionAttemptError>();

    const retryWhereThePauseIsOver = Effect.fnUntraced(function* () {
      const listing = yield* SubscriptionRef.get(discovery.state);
      if (!listing.listed) return;
      const saved = yield* SubscriptionRef.get(registry.entries);
      for (const [environmentId, entry] of saved) {
        if (!entry.enabled || !isRelayOnlyConnection(entry)) continue;
        const state = yield* registry
          .state(environmentId)
          .pipe(Effect.catchTags({ EnvironmentNotRegisteredError: () => Effect.undefined }));
        const refusal = state?.lastFailure;
        if (
          state?.phase !== "blocked" ||
          refusal?._tag !== "ConnectionBlockedError" ||
          tried.get(environmentId) === refusal ||
          !isPauseLifted(environmentListingOf(listing, environmentId), refusal)
        ) {
          continue;
        }
        tried.set(environmentId, refusal);
        yield* registry.retryNow(environmentId);
      }
    });

    // The relay's refusal gets its time when the relay answers, and the connection is
    // blocked a moment later. A listing that ends the pause can arrive in between: the
    // connection is still connecting then, and no later listing has to follow. So each
    // connection that becomes blocked is looked at too, against the listing of that moment.
    const connectionsBecomeBlocked = SubscriptionRef.changes(registry.entries).pipe(
      Stream.map((saved) => [...saved.keys()]),
      Stream.changesWith(
        (previous, current) =>
          previous.length === current.length &&
          previous.every((id, index) => id === current[index]),
      ),
      Stream.switchMap((environmentIds) =>
        Stream.mergeAll(
          environmentIds.map((environmentId) =>
            registry.stateChanges(environmentId).pipe(
              Stream.filter((state) => state.phase === "blocked"),
              // The connection was removed: the saved connections change next.
              Stream.catch(() => Stream.empty),
            ),
          ),
          { concurrency: "unbounded" },
        ),
      ),
    );

    yield* Stream.merge(SubscriptionRef.changes(discovery.state), connectionsBecomeBlocked).pipe(
      Stream.runForEach(() => retryWhereThePauseIsOver()),
    );
  },
);

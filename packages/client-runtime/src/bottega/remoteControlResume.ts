/**
 * [INPUT]: The environment registry's saved connections and their states, and relay discovery's listing.
 * [OUTPUT]: retryUnpausedEnvironments: tries a connection again once a newer listing no longer marks its computer paused.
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
    yield* SubscriptionRef.changes(discovery.state).pipe(
      Stream.runForEach(
        Effect.fnUntraced(function* (current) {
          if (!current.listed) return;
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
              !isPauseLifted(environmentListingOf(current, environmentId), refusal)
            ) {
              continue;
            }
            tried.set(environmentId, refusal);
            yield* registry.retryNow(environmentId);
          }
        }),
      ),
    );
  },
);

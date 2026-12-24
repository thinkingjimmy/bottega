/**
 * [INPUT]: Client connection AtomRuntime providing EnvironmentRegistry.
 * [OUTPUT]: Reactive removedIdsValueAtom mirroring locally removed environment IDs.
 * [POS]: Bottega state adapter keeping inherited client-runtime catalog factories minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import * as EnvironmentRegistry from "../../connection/registry.ts";

const EMPTY_REMOVED_ENVIRONMENT_IDS: ReadonlySet<EnvironmentId> = new Set();

export function createRemovedEnvironmentIdsValueAtom<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, E>,
) {
  const removedIdsAtom = runtime.atom(
    Stream.unwrap(
      EnvironmentRegistry.EnvironmentRegistry.pipe(
        Effect.map((registry) =>
          registry.removedIds === undefined
            ? Stream.succeed(EMPTY_REMOVED_ENVIRONMENT_IDS)
            : SubscriptionRef.changes(registry.removedIds),
        ),
      ),
    ),
    { initialValue: EMPTY_REMOVED_ENVIRONMENT_IDS },
  );

  return Atom.make((get) =>
    AsyncResult.getOrElse(get(removedIdsAtom), () => EMPTY_REMOVED_ENVIRONMENT_IDS),
  ).pipe(Atom.withLabel("environment-removed-ids-value"));
}

/**
 * [INPUT]: A migrated in-memory Postgres (PGlite) and the real ManagedEndpointAllocations.
 * [OUTPUT]: Proves the updatedAt pin inside claimDeprovision's WHERE: a stale pin finds no claim and leaves the generation unchanged.
 * [POS]: Unit coverage for the remote-control cleanup pin (infra/relay/src/bottega/remoteControlCleanupQueue.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as PGliteRelayDb from "../../testkit/PGliteRelayDb.ts";
import * as ManagedEndpointAllocations from "./ManagedEndpointAllocations.ts";

const reserved = {
  userId: "user-claim-pin",
  environmentId: "env-claim-pin",
  hostname: "claim-pin.example.com",
  tunnelName: "claim-pin-tunnel",
};

describe("ManagedEndpointAllocations claimDeprovision pin", () => {
  it.effect("a stale expectedUpdatedAt finds no claim and leaves the generation unchanged", () =>
    Effect.gen(function* () {
      const pglite = yield* PGliteRelayDb.makePgliteRelayDb;
      const layer = ManagedEndpointAllocations.layer.pipe(Layer.provideMerge(pglite.layer));
      return yield* Effect.gen(function* () {
        const allocations = yield* ManagedEndpointAllocations.ManagedEndpointAllocations;

        const row = yield* allocations.reserve(reserved);
        const generation = row.generation;

        // The pin a turn-on moved behind the consumer's back: no claim, generation untouched.
        const stale = yield* allocations.claimDeprovision({
          userId: reserved.userId,
          environmentId: reserved.environmentId,
          generation,
          expectedUpdatedAt: "1999-01-01T00:00:00.000Z",
        });
        expect(stale).toBeNull();
        const after = yield* allocations.get({
          userId: reserved.userId,
          environmentId: reserved.environmentId,
        });
        expect(after?.generation).toBe(generation);

        // The matching pin claims, and an absent pin keeps the unpinned behavior.
        const pinned = yield* allocations.claimDeprovision({
          userId: reserved.userId,
          environmentId: reserved.environmentId,
          generation,
          expectedUpdatedAt: row.updatedAt,
        });
        expect(pinned).not.toBeNull();
        const unpinned = yield* allocations.claimDeprovision({
          userId: reserved.userId,
          environmentId: reserved.environmentId,
          generation: pinned ?? -1,
        });
        expect(unpinned).not.toBeNull();
      }).pipe(Effect.provide(layer));
    }),
  );
});

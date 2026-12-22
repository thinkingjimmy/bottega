/**
 * [INPUT]: What the tunnel provider's release hands over: the allocation it read, the pin of its caller, and its own delete and disconnect requests.
 * [OUTPUT]: allocationMoved (a release holds only for the allocation its caller pinned) and deleteReleasedTunnel (with forceDisconnect, a tunnel that is connected is disconnected and then deleted).
 * [POS]: Bottega Connect billing: what the cron's plan pass adds to the inherited release of a tunnel. A file without imports of the provider, so the provider calls it.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";

/** The allocation as its caller read it when it chose the tunnel. Every write moves the generation. */
export interface AllocationPin {
  readonly generation: number;
  readonly updatedAt: string;
}

/** True when the allocation is no longer the one the caller pinned: the release removes nothing. */
export const allocationMoved = (allocation: AllocationPin, expected: AllocationPin | undefined) =>
  expected !== undefined &&
  (allocation.generation !== expected.generation || allocation.updatedAt !== expected.updatedAt);

/**
 * The delete of a released tunnel. Cloudflare refuses to delete a tunnel that is connected;
 * with `forceDisconnect` its connectors are dropped and the delete runs once more.
 */
export const deleteReleasedTunnel = <E, R>(input: {
  readonly forceDisconnect: boolean;
  readonly deleteTunnel: Effect.Effect<unknown, E, R>;
  readonly disconnect: Effect.Effect<void, E, R>;
  readonly isInUse: (failure: E) => boolean;
}): Effect.Effect<unknown, E, R> =>
  input.forceDisconnect
    ? Effect.catchIf(input.deleteTunnel, input.isInUse, () =>
        Effect.andThen(input.disconnect, input.deleteTunnel),
      )
    : input.deleteTunnel;

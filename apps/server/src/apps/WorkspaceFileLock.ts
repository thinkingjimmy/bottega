/**
 * [INPUT]: Canonical target names and disk reads.
 * [OUTPUT]: Serialized commits and two shared disk read permits per server.
 * [POS]: Layer memoized across the workspace panel and App registry.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Context from "effect/Context";
import * as Semaphore from "effect/Semaphore";

export const makeWorkspaceFileLock = Effect.gen(function* () {
  const writeLocks = yield* KeyedLock.make<string>();
  // Keep two libuv threads free even when a remote volume stalls.
  const readLanes = yield* Semaphore.make(2);
  return { writeLocks, readLanes };
});
export class WorkspaceFileLock extends Context.Service<
  WorkspaceFileLock,
  Effect.Success<typeof makeWorkspaceFileLock>
>()("bottega/apps/WorkspaceFileLock") {}
export const workspaceFileLockLayer = Layer.effect(WorkspaceFileLock, makeWorkspaceFileLock);

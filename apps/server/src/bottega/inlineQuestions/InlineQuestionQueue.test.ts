/**
 * [INPUT]: `makeInlineQuestionQueue` (`InlineQuestionQueue.ts`) and Effect `Deferred` synchronization gates.
 * [OUTPUT]: Deterministic concurrency tests proving per-thread serial execution (`maxConcurrency = 1`), cross-thread parallelism, queued entry removal, and running fiber interruption on cancel.
 * [POS]: Queue isolation and cancellation tests for Bottega Inline Questions (PR 2).
 * [PROTOCOL]: Update this header when making changes.
 */

import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { InlineQuestionEntryId } from "@t3tools/contracts/bottega";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";

import { makeInlineQuestionQueue } from "./InlineQuestionQueue.ts";

describe("InlineQuestionQueue", () => {
  it.effect(
    "runs entries serially per mainThreadId while allowing independent threads in parallel",
    () =>
      Effect.gen(function* () {
        const threadA = ThreadId.make("thread:queue-a");
        const threadB = ThreadId.make("thread:queue-b");
        const a1 = InlineQuestionEntryId.make("iqe:a1");
        const a2 = InlineQuestionEntryId.make("iqe:a2");
        const b1 = InlineQuestionEntryId.make("iqe:b1");

        const a1Started = yield* Deferred.make<void>();
        const a1Release = yield* Deferred.make<void>();
        const a2Started = yield* Deferred.make<void>();
        const b1Started = yield* Deferred.make<void>();
        const b1Release = yield* Deferred.make<void>();
        const logRef = yield* Ref.make<Array<string>>([]);

        const queue = yield* makeInlineQuestionQueue({
          runEntry: ({ entryId }) =>
            Effect.gen(function* () {
              yield* Ref.update(logRef, (items) => [...items, `start:${entryId}`]);
              if (entryId === a1) {
                yield* Deferred.succeed(a1Started, undefined);
                yield* Deferred.await(a1Release);
              } else if (entryId === a2) {
                yield* Deferred.succeed(a2Started, undefined);
              } else if (entryId === b1) {
                yield* Deferred.succeed(b1Started, undefined);
                yield* Deferred.await(b1Release);
              }
              yield* Ref.update(logRef, (items) => [...items, `end:${entryId}`]);
            }),
        });

        yield* queue.enqueue({ mainThreadId: threadA, entryId: a1 });
        yield* queue.enqueue({ mainThreadId: threadA, entryId: a2 });
        yield* queue.enqueue({ mainThreadId: threadB, entryId: b1 });

        yield* Deferred.await(a1Started);
        // Thread B starts immediately even while Thread A is busy.
        yield* Deferred.await(b1Started);

        const logBeforeRelease = yield* Ref.get(logRef);
        assert.isFalse(
          logBeforeRelease.includes(`start:${a2}`),
          "a2 must stay queued behind a1 on threadA",
        );

        yield* Deferred.succeed(a1Release, undefined);
        yield* Deferred.await(a2Started);
        yield* Deferred.succeed(b1Release, undefined);

        const logAfter = yield* Ref.get(logRef);
        assert.isBelow(logAfter.indexOf(`end:${a1}`), logAfter.indexOf(`start:${a2}`));
      }),
  );

  it.effect(
    "cancels queued items without starting them and interrupts running fibers cleanly",
    () =>
      Effect.gen(function* () {
        const threadA = ThreadId.make("thread:queue-cancel");
        const e1 = InlineQuestionEntryId.make("iqe:cancel-1");
        const e2 = InlineQuestionEntryId.make("iqe:cancel-2");
        const e3 = InlineQuestionEntryId.make("iqe:cancel-3");

        const e1Started = yield* Deferred.make<void>();
        const e1Interrupted = yield* Deferred.make<void>();
        const e3Started = yield* Deferred.make<void>();
        const startedRef = yield* Ref.make<Array<string>>([]);

        const queue = yield* makeInlineQuestionQueue({
          runEntry: ({ entryId }) =>
            Effect.gen(function* () {
              yield* Ref.update(startedRef, (items) => [...items, entryId]);
              if (entryId === e1) {
                return yield* Effect.uninterruptibleMask((restore) =>
                  Effect.gen(function* () {
                    yield* Deferred.succeed(e1Started, undefined);
                    return yield* restore(Effect.never).pipe(
                      Effect.onInterrupt(() =>
                        Deferred.succeed(e1Interrupted, undefined).pipe(Effect.asVoid),
                      ),
                    );
                  }),
                );
              } else if (entryId === e3) {
                yield* Deferred.succeed(e3Started, undefined);
              }
            }),
        });

        yield* queue.enqueue({ mainThreadId: threadA, entryId: e1 });
        yield* queue.enqueue({ mainThreadId: threadA, entryId: e2 });
        yield* queue.enqueue({ mainThreadId: threadA, entryId: e3 });

        yield* Deferred.await(e1Started);

        // Cancel queued e2 first: it must never start.
        const cancelledQueued = yield* queue.cancelEntry({ mainThreadId: threadA, entryId: e2 });
        assert.isTrue(cancelledQueued);

        // Cancel running e1: its fiber interrupts and e3 proceeds automatically.
        const cancelledRunning = yield* queue.cancelEntry({ mainThreadId: threadA, entryId: e1 });
        assert.isTrue(cancelledRunning);
        yield* Deferred.await(e1Interrupted);
        yield* Deferred.await(e3Started);

        const started = yield* Ref.get(startedRef);
        assert.deepEqual(started, [e1, e3]);
      }),
  );

  it.effect(
    "retains a retry enqueued while the previous attempt is still cleaning up and runs it once teardown finishes (F9)",
    () =>
      Effect.gen(function* () {
        const threadA = ThreadId.make("thread:queue-retry-cleanup");
        const entryId = InlineQuestionEntryId.make("iqe:retry-1");

        const firstCleanupEntered = yield* Deferred.make<void>();
        const releaseFirstCleanup = yield* Deferred.make<void>();
        const secondStarted = yield* Deferred.make<void>();
        const runCountRef = yield* Ref.make(0);

        const queue = yield* makeInlineQuestionQueue({
          runEntry: () =>
            Effect.gen(function* () {
              const attempt = yield* Ref.updateAndGet(runCountRef, (n) => n + 1);
              if (attempt === 1) {
                // Simulate failure published before provider unload/detach cleanup completes.
                yield* Deferred.succeed(firstCleanupEntered, undefined);
                yield* Deferred.await(releaseFirstCleanup);
              } else {
                yield* Deferred.succeed(secondStarted, undefined);
              }
            }),
        });

        yield* queue.enqueue({ mainThreadId: threadA, entryId });
        yield* Deferred.await(firstCleanupEntered);

        // Retry arrives while attempt 1 is still active in teardown.
        yield* queue.enqueue({ mainThreadId: threadA, entryId });
        assert.equal(yield* Ref.get(runCountRef), 1);

        // Once teardown finishes, the retained retry runs immediately.
        yield* Deferred.succeed(releaseFirstCleanup, undefined);
        yield* Deferred.await(secondStarted);
        assert.equal(yield* Ref.get(runCountRef), 2);
      }),
  );
});

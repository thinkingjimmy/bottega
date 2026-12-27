/**
 * [INPUT]: Effect Fiber, Ref, Queue, and Scope primitives plus inline question identifiers (`ThreadId`, `InlineQuestionEntryId`).
 * [OUTPUT]: `InlineQuestionQueue` managing per-main-thread isolated serial execution, decoupled from `Orchestrator` main-thread locks, retaining retries enqueued during cleanup, with deterministic single-entry and per-thread cancellation.
 * [POS]: Concurrency coordinator between `InlineQuestionService` and `InlineQuestionRunner`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { InlineQuestionEntryId } from "@t3tools/contracts/bottega";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";

export interface InlineQuestionQueueTask {
  readonly mainThreadId: ThreadId;
  readonly entryId: InlineQuestionEntryId;
}

export interface InlineQuestionQueueOptions {
  readonly runEntry: (task: InlineQuestionQueueTask) => Effect.Effect<void>;
}

interface ThreadQueueSlot {
  readonly pending: Array<InlineQuestionEntryId>;
  readonly activeFibers: Map<InlineQuestionEntryId, Fiber.Fiber<void, never>>;
}

export interface InlineQuestionQueueHandle {
  readonly enqueue: (task: InlineQuestionQueueTask) => Effect.Effect<void>;
  readonly cancelEntry: (task: InlineQuestionQueueTask) => Effect.Effect<boolean>;
  readonly cancelAllForThread: (mainThreadId: ThreadId) => Effect.Effect<void>;
}

/**
 * Creates a scope-bound per-main-thread work queue completely independent of `Orchestrator` locks.
 * Closing the scope interrupts all active inline-question fibers cleanly.
 */
export const makeInlineQuestionQueue = Effect.fn("InlineQuestionQueue.make")(function* (
  options: InlineQuestionQueueOptions,
): Effect.fn.Return<InlineQuestionQueueHandle, never, Scope.Scope> {
  const slotsRef = yield* Ref.make(new Map<ThreadId, ThreadQueueSlot>());
  const closedRef = yield* Ref.make(false);

  const getOrCreateSlot = (
    slots: Map<ThreadId, ThreadQueueSlot>,
    mainThreadId: ThreadId,
  ): ThreadQueueSlot => {
    let slot = slots.get(mainThreadId);
    if (slot === undefined) {
      slot = { pending: [], activeFibers: new Map() };
      slots.set(mainThreadId, slot);
    }
    return slot;
  };

  const cleanupSlotIfEmpty = (slots: Map<ThreadId, ThreadQueueSlot>, mainThreadId: ThreadId) => {
    const slot = slots.get(mainThreadId);
    if (slot !== undefined && slot.pending.length === 0 && slot.activeFibers.size === 0) {
      slots.delete(mainThreadId);
    }
  };

  const pumpThread = Effect.fn("InlineQuestionQueue.pumpThread")(function* (
    mainThreadId: ThreadId,
  ): Effect.fn.Return<void> {
    if (yield* Ref.get(closedRef)) return;

    const toStart = yield* Ref.modify(slotsRef, (slots) => {
      const slot = slots.get(mainThreadId);
      if (slot === undefined) return [[] as ReadonlyArray<InlineQuestionEntryId>, slots] as const;
      if (slot.activeFibers.size > 0 || slot.pending.length === 0) {
        return [[] as ReadonlyArray<InlineQuestionEntryId>, slots] as const;
      }
      const nextEntryId = slot.pending.shift();
      return [
        (nextEntryId === undefined ? [] : [nextEntryId]) as ReadonlyArray<InlineQuestionEntryId>,
        slots,
      ] as const;
    });

    for (const entryId of toStart) {
      const startGate = yield* Deferred.make<void>();
      const runWork = Deferred.await(startGate).pipe(
        Effect.andThen(Effect.interruptible(options.runEntry({ mainThreadId, entryId }))),
        Effect.catchDefect(() => Effect.void),
        Effect.ensuring(
          Effect.gen(function* () {
            yield* Ref.update(slotsRef, (slots) => {
              const slot = slots.get(mainThreadId);
              slot?.activeFibers.delete(entryId);
              cleanupSlotIfEmpty(slots, mainThreadId);
              return slots;
            });
            yield* Effect.forkDetach(pumpThread(mainThreadId));
          }),
        ),
      );

      const fiber = yield* Effect.forkDetach(runWork);
      yield* Ref.update(slotsRef, (slots) => {
        const slot = getOrCreateSlot(slots, mainThreadId);
        slot.activeFibers.set(entryId, fiber);
        return slots;
      });
      yield* Deferred.succeed(startGate, undefined);
    }
  });

  const enqueue: InlineQuestionQueueHandle["enqueue"] = Effect.fn("InlineQuestionQueue.enqueue")(
    function* (task) {
      if (yield* Ref.get(closedRef)) return;
      yield* Ref.update(slotsRef, (slots) => {
        const slot = getOrCreateSlot(slots, task.mainThreadId);
        // Retain retries even while the previous attempt's fiber is still running teardown;
        // pumpThread will start it as soon as the active fiber releases its slot.
        if (!slot.pending.includes(task.entryId)) {
          slot.pending.push(task.entryId);
        }
        return slots;
      });
      yield* pumpThread(task.mainThreadId);
    },
  );

  const cancelEntry: InlineQuestionQueueHandle["cancelEntry"] = Effect.fn(
    "InlineQuestionQueue.cancelEntry",
  )(function* (task) {
    let removedFromPending = false;
    let activeFiber: Fiber.Fiber<void, never> | undefined;

    yield* Ref.update(slotsRef, (slots) => {
      const slot = slots.get(task.mainThreadId);
      if (slot === undefined) return slots;
      const pendingIndex = slot.pending.indexOf(task.entryId);
      if (pendingIndex >= 0) {
        slot.pending.splice(pendingIndex, 1);
        removedFromPending = true;
      }
      activeFiber = slot.activeFibers.get(task.entryId);
      cleanupSlotIfEmpty(slots, task.mainThreadId);
      return slots;
    });

    if (activeFiber !== undefined) {
      yield* Fiber.interrupt(activeFiber);
      return true;
    }
    return removedFromPending;
  });

  const cancelAllForThread: InlineQuestionQueueHandle["cancelAllForThread"] = Effect.fn(
    "InlineQuestionQueue.cancelAllForThread",
  )(function* (mainThreadId) {
    let activeFibers: Array<Fiber.Fiber<void, never>> = [];
    yield* Ref.update(slotsRef, (slots) => {
      const slot = slots.get(mainThreadId);
      if (slot === undefined) return slots;
      slot.pending.length = 0;
      activeFibers = [...slot.activeFibers.values()];
      slot.activeFibers.clear();
      slots.delete(mainThreadId);
      return slots;
    });
    yield* Effect.forEach(activeFibers, (fiber) => Fiber.interrupt(fiber), {
      concurrency: "unbounded",
      discard: true,
    });
  });

  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      yield* Ref.set(closedRef, true);
      const allFibers: Array<Fiber.Fiber<void, never>> = [];
      yield* Ref.update(slotsRef, (slots) => {
        for (const slot of slots.values()) {
          slot.pending.length = 0;
          allFibers.push(...slot.activeFibers.values());
          slot.activeFibers.clear();
        }
        slots.clear();
        return slots;
      });
      yield* Effect.forEach(allFibers, (fiber) => Fiber.interrupt(fiber), {
        concurrency: "unbounded",
        discard: true,
      });
    }),
  );

  return {
    enqueue,
    cancelEntry,
    cancelAllForThread,
  };
});

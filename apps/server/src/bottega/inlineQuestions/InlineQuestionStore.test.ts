/**
 * [INPUT]: `InlineQuestionStore.layer` over in-memory SQLite (`SqlitePersistence.layerMemory`).
 * [OUTPUT]: Unit tests for idempotent creation, strict `visiblePriorEntryIds` follow-up boundaries, retry immutability, rollback invalidation, read/resolved decoupling, and startup recovery.
 * [POS]: Persistence contract tests for Bottega Inline Questions (PR 1).
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import {
  IsoDateTime,
  MessageId,
  NonBlankString,
  NonNegativeInt,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  InlineQuestionEntryId,
  InlineQuestionId,
  type InlineQuestionAnchorInput,
} from "@t3tools/contracts/bottega";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as InlineQuestionStore from "./InlineQuestionStore.ts";

const T0 = IsoDateTime.make("2026-12-26T00:00:00.000Z");
const T1 = IsoDateTime.make("2026-12-26T00:01:00.000Z");
const T2 = IsoDateTime.make("2026-12-26T00:02:00.000Z");
const T3 = IsoDateTime.make("2026-12-26T00:03:00.000Z");

const MAIN_THREAD = ThreadId.make("thread-iq-store-main");
const OTHER_THREAD = ThreadId.make("thread-iq-store-other");
const PROVIDER_INSTANCE = ProviderInstanceId.make("codex");
const MODEL_SELECTION = { instanceId: PROVIDER_INSTANCE, model: "gpt-5.4" };

const makeAnchor = (
  overrides: Partial<InlineQuestionAnchorInput> = {},
): InlineQuestionAnchorInput => ({
  messageId: MessageId.make("msg-1"),
  turnOrdinal: NonNegativeInt.make(1),
  text: NonBlankString.make("8 MiB chunk"),
  start: NonNegativeInt.make(10),
  end: NonNegativeInt.make(21),
  prefix: "uses ",
  suffix: " uploads",
  ...overrides,
});

const makeSnapshot = (
  overrides: Partial<InlineQuestionStore.FrozenEntrySnapshotFields> = {},
): InlineQuestionStore.FrozenEntrySnapshotFields => ({
  snapshotEventLogId: "log-1",
  snapshotEventSequence: 10,
  snapshotMainRunOrdinal: 1,
  snapshotMainRunId: "run-1",
  snapshotNativeForkTurnId: null,
  snapshotMainItemOrdinal: 2,
  snapshotSourceMessageId: MessageId.make("msg-1"),
  snapshotSourceDeltaSeq: null,
  snapshotSourceRawOffset: 64,
  snapshotSourceText: "uses 8 MiB chunk uploads",
  snapshotStreamingItems: null,
  ...overrides,
});

const testLayer = InlineQuestionStore.layer.pipe(Layer.provide(SqlitePersistence.layerMemory));

describe("InlineQuestionStore", () => {
  it.effect(
    "deduplicates first and follow-up creation by (mainThreadId, clientRequestId) and enforces strict visiblePriorEntryIds",
    () =>
      Effect.gen(function* () {
        const store = yield* InlineQuestionStore.InlineQuestionStore;
        const qId = InlineQuestionId.make("iq_1");
        const entryAId = InlineQuestionEntryId.make("iqe_a");
        const entryBId = InlineQuestionEntryId.make("iqe_b");
        const entryCId = InlineQuestionEntryId.make("iqe_c");

        const first = yield* store.createFirstQuestionAndEntry({
          questionId: qId,
          entryId: entryAId,
          mainThreadId: MAIN_THREAD,
          clientRequestId: "req-first",
          anchor: makeAnchor(),
          userText: "Why 8 MiB?",
          providerInstanceId: PROVIDER_INSTANCE,
          modelSelection: MODEL_SELECTION,
          snapshot: makeSnapshot({ snapshotEventSequence: 10 }),
          now: T0,
        });
        expect(first.deduplicated).toBe(false);
        expect(first.entry.queueOrder).toBe(1);
        expect(first.entry.snapshotPriorEntryIds).toEqual([]);

        // Re-submitting the exact same clientRequestId deduplicates without creating another row.
        const firstDup = yield* store.createFirstQuestionAndEntry({
          questionId: InlineQuestionId.make("iq_unused"),
          entryId: InlineQuestionEntryId.make("iqe_unused"),
          mainThreadId: MAIN_THREAD,
          clientRequestId: "req-first",
          anchor: makeAnchor(),
          userText: "Why 8 MiB?",
          providerInstanceId: PROVIDER_INSTANCE,
          modelSelection: MODEL_SELECTION,
          snapshot: makeSnapshot({ snapshotEventSequence: 99 }),
          now: T1,
        });
        expect(firstDup.deduplicated).toBe(true);
        expect(firstDup.question.id).toBe(qId);
        expect(firstDup.entry.id).toBe(entryAId);
        expect(firstDup.entry.snapshotEventSequence).toBe(10);

        // Complete entry A on the server, while a client that has not yet rendered A sends B with visiblePriorEntryIds: [].
        yield* store.updateEntryState({
          entryId: entryAId,
          mainThreadId: MAIN_THREAD,
          status: "completed",
          assistantText: "Balances throughput and retry granularity.",
          markUnreadOnComplete: true,
          now: T1,
        });

        const followUpB = yield* store.createFollowUpEntry({
          entryId: entryBId,
          mainThreadId: MAIN_THREAD,
          questionId: qId,
          clientRequestId: "req-b",
          userText: "Does it resume after disconnect?",
          visiblePriorEntryIds: [],
          snapshot: makeSnapshot({ snapshotEventSequence: 15 }),
          now: T1,
        });
        expect(followUpB.deduplicated).toBe(false);
        expect(followUpB.entry.queueOrder).toBe(2);
        // Must NOT leak already-completed entry A when client declared visiblePriorEntryIds: [].
        expect(followUpB.entry.snapshotPriorEntryIds).toEqual([]);

        // Follow-up C names [entryAId, entryBId (still queued!), "iqe_nonexistent"] -> strictly intersects completed entries on qId.
        const followUpC = yield* store.createFollowUpEntry({
          entryId: entryCId,
          mainThreadId: MAIN_THREAD,
          questionId: qId,
          clientRequestId: "req-c",
          userText: "What about SHA-256?",
          visiblePriorEntryIds: [entryAId, entryBId, InlineQuestionEntryId.make("iqe_nonexistent")],
          snapshot: makeSnapshot({ snapshotEventSequence: 20 }),
          now: T2,
        });
        expect(followUpC.entry.snapshotPriorEntryIds).toEqual([entryAId]);

        // Deduplicated follow-up returns existing entry C with original snapshot fields.
        const followUpCDup = yield* store.createFollowUpEntry({
          entryId: InlineQuestionEntryId.make("iqe_c_dup"),
          mainThreadId: MAIN_THREAD,
          questionId: qId,
          clientRequestId: "req-c",
          userText: "What about SHA-256?",
          visiblePriorEntryIds: [],
          snapshot: makeSnapshot({ snapshotEventSequence: 999 }),
          now: T3,
        });
        expect(followUpCDup.deduplicated).toBe(true);
        expect(followUpCDup.entry.id).toBe(entryCId);
        expect(followUpCDup.entry.snapshotEventSequence).toBe(20);
        expect(followUpCDup.entry.snapshotPriorEntryIds).toEqual([entryAId]);

        // Retrying entry B after A & C complete keeps B's original frozen snapshot & prior entry list.
        yield* store.updateEntryState({
          entryId: entryBId,
          mainThreadId: MAIN_THREAD,
          status: "failed",
          errorCode: "timeout",
          errorMessage: "Timed out",
          now: T2,
        });
        yield* store.updateEntryState({
          entryId: entryCId,
          mainThreadId: MAIN_THREAD,
          status: "completed",
          assistantText: "Per-chunk SHA-256.",
          now: T2,
        });
        const retriedB = yield* store.updateEntryState({
          entryId: entryBId,
          mainThreadId: MAIN_THREAD,
          status: "queued",
          errorCode: null,
          errorMessage: null,
          now: T3,
        });
        expect(retriedB.snapshotEventSequence).toBe(15);
        expect(retriedB.snapshotPriorEntryIds).toEqual([]);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "aggregates summary counts cleanly, decouples markRead from setResolved, and handles soft delete & cascade delete",
    () =>
      Effect.gen(function* () {
        const store = yield* InlineQuestionStore.InlineQuestionStore;
        const q1 = InlineQuestionId.make("iq_sum_1");
        const q2 = InlineQuestionId.make("iq_sum_2");
        const qOther = InlineQuestionId.make("iq_other");
        const e1 = InlineQuestionEntryId.make("iqe_sum_1");
        const e2 = InlineQuestionEntryId.make("iqe_sum_2");

        yield* store.createFirstQuestionAndEntry({
          questionId: q1,
          entryId: e1,
          mainThreadId: MAIN_THREAD,
          clientRequestId: "sum-req-1",
          anchor: makeAnchor({ turnOrdinal: NonNegativeInt.make(1) }),
          userText: "First question",
          providerInstanceId: PROVIDER_INSTANCE,
          modelSelection: MODEL_SELECTION,
          snapshot: makeSnapshot(),
          now: T0,
        });
        yield* store.updateEntryState({
          entryId: e1,
          mainThreadId: MAIN_THREAD,
          status: "completed",
          assistantText: "First answer",
          markUnreadOnComplete: true,
          now: T1,
        });
        yield* store.createFollowUpEntry({
          entryId: e2,
          mainThreadId: MAIN_THREAD,
          questionId: q1,
          clientRequestId: "sum-req-2",
          userText: "Second follow-up",
          visiblePriorEntryIds: [e1],
          snapshot: makeSnapshot({ snapshotEventSequence: 12 }),
          now: T1,
        });
        yield* store.createFirstQuestionAndEntry({
          questionId: q2,
          entryId: InlineQuestionEntryId.make("iqe_sum_3"),
          mainThreadId: MAIN_THREAD,
          clientRequestId: "sum-req-3",
          anchor: makeAnchor({
            messageId: MessageId.make("msg-2"),
            turnOrdinal: NonNegativeInt.make(2),
          }),
          userText: "Turn 2 question",
          providerInstanceId: PROVIDER_INSTANCE,
          modelSelection: MODEL_SELECTION,
          snapshot: makeSnapshot({ snapshotMainRunOrdinal: 2 }),
          now: T1,
        });
        yield* store.createFirstQuestionAndEntry({
          questionId: qOther,
          entryId: InlineQuestionEntryId.make("iqe_other"),
          mainThreadId: OTHER_THREAD,
          clientRequestId: "sum-req-other",
          anchor: makeAnchor(),
          userText: "Other thread",
          providerInstanceId: PROVIDER_INSTANCE,
          modelSelection: MODEL_SELECTION,
          snapshot: makeSnapshot(),
          now: T1,
        });

        const summary = yield* store.listSummaryForThread({
          mainThreadId: MAIN_THREAD,
          streamVersion: "sv-1",
        });
        expect(summary.questions).toHaveLength(2);
        const a1 = summary.questions.find((q) => q.id === q1)!;
        expect(a1.completedCount).toBe(1);
        expect(a1.activeGeneratingCount).toBe(1);
        expect(a1.unreadCount).toBe(1);
        expect(a1.resolvedAt).toBeNull();
        expect(summary.turns).toHaveLength(2);
        expect(summary.turns[0]?.unreadCount).toBe(1);

        // markRead clears unreadCount without resolving.
        const readQ1 = yield* store.markRead({
          mainThreadId: MAIN_THREAD,
          questionId: q1,
          upToEntryId: e1,
          now: T2,
        });
        expect(readQ1.unreadCount).toBe(0);
        expect(readQ1.resolvedAt).toBeNull();

        // setResolved toggles resolvedAt without touching entries.
        const resolvedQ1 = yield* store.setResolved({
          mainThreadId: MAIN_THREAD,
          questionId: q1,
          resolved: true,
          now: T2,
        });
        expect(resolvedQ1.resolvedAt).toBe(T2);

        // Soft delete cancels queued entries and hides question from summary.
        const deleted = yield* store.softDeleteQuestion({
          mainThreadId: MAIN_THREAD,
          questionId: q1,
          now: T3,
        });
        expect(deleted.cancelledEntryIds).toEqual([e2]);
        const afterSoftDelete = yield* store.listSummaryForThread({
          mainThreadId: MAIN_THREAD,
          streamVersion: "sv-2",
        });
        expect(afterSoftDelete.questions.map((q) => q.id)).toEqual([q2]);

        // Cascade deletion for MAIN_THREAD leaves OTHER_THREAD intact.
        yield* store.deleteAllForMainThread(MAIN_THREAD);
        const afterCascade = yield* store.listSummaryForThread({
          mainThreadId: MAIN_THREAD,
          streamVersion: "sv-3",
        });
        expect(afterCascade.questions).toEqual([]);
        const otherSummary = yield* store.listSummaryForThread({
          mainThreadId: OTHER_THREAD,
          streamVersion: "sv-3",
        });
        expect(otherSummary.questions).toHaveLength(1);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "invalidates turns past rollback point and recovers interrupted in-flight entries on startup without losing frozen snapshot fields",
    () =>
      Effect.gen(function* () {
        const store = yield* InlineQuestionStore.InlineQuestionStore;
        const qKeep = InlineQuestionId.make("iq_rb_keep");
        const qDrop = InlineQuestionId.make("iq_rb_drop");
        const eKeep = InlineQuestionEntryId.make("iqe_rb_keep");
        const eDrop = InlineQuestionEntryId.make("iqe_rb_drop");

        yield* store.createFirstQuestionAndEntry({
          questionId: qKeep,
          entryId: eKeep,
          mainThreadId: MAIN_THREAD,
          clientRequestId: "rb-1",
          anchor: makeAnchor({ turnOrdinal: NonNegativeInt.make(1) }),
          userText: "Turn 1",
          providerInstanceId: PROVIDER_INSTANCE,
          modelSelection: MODEL_SELECTION,
          snapshot: makeSnapshot({
            snapshotEventSequence: 11,
            snapshotMainRunOrdinal: 1,
            snapshotSourceRawOffset: 55,
            snapshotStreamingItems: { "item-1": { rawText: "partial", rawTextOffset: 7 } },
          }),
          now: T0,
        });
        yield* store.updateEntryState({
          entryId: eKeep,
          mainThreadId: MAIN_THREAD,
          status: "running",
          now: T1,
        });

        yield* store.createFirstQuestionAndEntry({
          questionId: qDrop,
          entryId: eDrop,
          mainThreadId: MAIN_THREAD,
          clientRequestId: "rb-2",
          anchor: makeAnchor({
            messageId: MessageId.make("msg-3"),
            turnOrdinal: NonNegativeInt.make(3),
          }),
          userText: "Turn 3",
          providerInstanceId: PROVIDER_INSTANCE,
          modelSelection: MODEL_SELECTION,
          snapshot: makeSnapshot({ snapshotEventSequence: 33, snapshotMainRunOrdinal: 3 }),
          now: T1,
        });

        // Startup recovery fails running entry eKeep and preserves its frozen snapshot metadata.
        const recovered = yield* store.recoverInFlightOnStartup(T2);
        expect(recovered.failedEntryIds).toContain(eKeep);
        const recoveredEntry = yield* store.getEntry({ mainThreadId: MAIN_THREAD, entryId: eKeep });
        expect(recoveredEntry.status).toBe("failed");
        expect(recoveredEntry.snapshotEventSequence).toBe(11);
        expect(recoveredEntry.snapshotSourceRawOffset).toBe(55);
        expect(recoveredEntry.snapshotStreamingItems).toEqual({
          "item-1": { rawText: "partial", rawTextOffset: 7 },
        });

        // Rolling back to turn 1 invalidates turn 3 question & entry, leaving turn 1 intact.
        const invalidated = yield* store.markRollbackInvalidated({
          mainThreadId: MAIN_THREAD,
          rolledBackToRunOrdinal: 1,
          now: T3,
        });
        expect(invalidated.invalidatedQuestionIds).toEqual([qDrop]);
        expect(invalidated.invalidatedEntryIds).toEqual([eDrop]);

        const keepRecord = yield* store.getQuestion({
          mainThreadId: MAIN_THREAD,
          questionId: qKeep,
        });
        const dropRecord = yield* store.getQuestion({
          mainThreadId: MAIN_THREAD,
          questionId: qDrop,
        });
        expect(keepRecord.invalidatedByRollbackAt).toBeNull();
        expect(dropRecord.invalidatedByRollbackAt).toBe(T3);
      }).pipe(Effect.provide(testLayer)),
  );
});

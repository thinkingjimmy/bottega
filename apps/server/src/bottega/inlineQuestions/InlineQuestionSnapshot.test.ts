/**
 * [INPUT]: `InlineQuestionSnapshot.layer`, `InlineQuestionStore.layer`, `ProjectionStore.layer`, `OrchestrationEventStore.layer`, and `EventSink.layer` over in-memory SQLite.
 * [OUTPUT]: Integration tests verifying send-time version freezing across Case A / B-1 (pruned log + base snapshot) / C (fail-closed pruned log without base snapshot), Fork parent history preservation, dual-offset raw Markdown streaming isolation, and `queryFrozenHistory` modes.
 * [POS]: Snapshot freeze & history lookup verification for Bottega Inline Questions (PR 1).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import {
  IsoDateTime,
  MessageId,
  NonBlankString,
  NonNegativeInt,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  InlineQuestionEntryId,
  InlineQuestionId,
  type InlineQuestionAnchorInput,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import {
  makeMessage,
  makePersistenceLayers,
  makeRun,
  makeThread,
  makeTurnItem,
  messageUpdatedEvent,
  runEvent,
  TEST_MODEL_SELECTION,
  TEST_PROVIDER_INSTANCE_ID,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../../testkit/PersistenceFixtures.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as OrchestrationEventStore from "../../persistence/OrchestrationEventStore.ts";
import * as InlineQuestionSnapshot from "./InlineQuestionSnapshot.ts";
import * as InlineQuestionStore from "./InlineQuestionStore.ts";

const NOW = DateTime.makeUnsafe("2026-12-26T00:00:00.000Z");
const ISO_NOW = IsoDateTime.make("2026-12-26T00:00:00.000Z");

const makeTestLayer = () => {
  const persistence = makePersistenceLayers();
  const layerRawEventStore = OrchestrationEventStore.layer.pipe(
    Layer.provide(persistence.layerDatabase),
  );
  const layerIqStore = InlineQuestionStore.layer.pipe(Layer.provide(persistence.layerDatabase));
  const layerIqSnapshot = InlineQuestionSnapshot.layer.pipe(
    Layer.provide(Layer.mergeAll(persistence.layerStores, layerRawEventStore, layerIqStore)),
  );
  return Layer.mergeAll(
    persistence.layerAll,
    layerRawEventStore,
    layerIqStore,
    layerIqSnapshot,
  ).pipe(Layer.provide(NodeCrypto.layer));
};

const makeTurnEvents = (input: {
  readonly threadId: ThreadId;
  readonly runOrdinal: number;
  readonly userText: string;
  readonly assistantText: string;
  readonly assistantStreaming?: boolean;
  readonly suffix?: string;
}): ReadonlyArray<OrchestrationV2DomainEvent> => {
  const tag = input.suffix ?? `${input.threadId}:t${input.runOrdinal}`;
  const runId = RunId.make(`run:${tag}`);
  const userMessageId = MessageId.make(`msg:user:${tag}`);
  const assistantMessageId = MessageId.make(`msg:assistant:${tag}`);
  const baseOrdinal = (input.runOrdinal - 1) * 2;
  return [
    runEvent(
      `ev:run:${tag}`,
      "run.created",
      makeRun(input.threadId, runId, NOW, {
        ordinal: input.runOrdinal,
        userMessageId,
        status: input.assistantStreaming ? "running" : "completed",
      }),
    ),
    turnItemUpdatedEvent(
      `ev:user:${tag}`,
      makeTurnItem(input.threadId, TurnItemId.make(`item:user:${tag}`), NOW, {
        type: "user_message",
        createdBy: "user",
        creationSource: "web",
        runId,
        ordinal: baseOrdinal + 1,
        messageId: userMessageId,
        inputIntent: "turn_start",
        text: input.userText,
        attachments: [],
      }),
    ),
    turnItemUpdatedEvent(
      `ev:asst:${tag}`,
      makeTurnItem(input.threadId, TurnItemId.make(`item:asst:${tag}`), NOW, {
        type: "assistant_message",
        runId,
        ordinal: baseOrdinal + 2,
        status: input.assistantStreaming ? "running" : "completed",
        messageId: assistantMessageId,
        text: input.assistantText,
        streaming: input.assistantStreaming === true,
      }),
    ),
  ];
};

const makeAnchor = (
  messageId: MessageId,
  text: string,
  turnOrdinal = 1,
): InlineQuestionAnchorInput => ({
  messageId,
  turnOrdinal: NonNegativeInt.make(turnOrdinal),
  text: NonBlankString.make(text),
  start: NonNegativeInt.make(0),
  end: NonNegativeInt.make(text.length),
  prefix: "",
  suffix: "",
});

describe("InlineQuestionSnapshot", () => {
  it.effect(
    "freezes Case B-1 via base snapshot after event pruning while failing closed on Case C without a base snapshot",
    () =>
      Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const iqSnapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;
        const sql = yield* SqlClient.SqlClient;
        const threadId = ThreadId.make("thread-prune-test");

        // Turn 1: early constraint rule that will be pruned from the event log.
        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:create", makeThread(threadId, NOW)),
            ...makeTurnEvents({
              threadId,
              runOrdinal: 1,
              userText: "Constraint: NEVER use localStorage.",
              assistantText: "Understood: zero localStorage usage.",
            }),
          ],
        });

        // Record base snapshot BEFORE pruning early events.
        yield* iqSnapshot.recordBaseSnapshot(threadId);
        const snapAfterTurn1 = yield* projections.getThreadSnapshot(threadId);

        // Turn 2: appended after base snapshot; client sees Turn 2 at seqAtTurn2.
        yield* eventSink.write({
          events: makeTurnEvents({
            threadId,
            runOrdinal: 2,
            userText: "Describe upload chunking.",
            assistantText: "Uploads use 8 MiB chunks with SHA-256.",
          }),
        });
        const snapAfterTurn2 = yield* projections.getThreadSnapshot(threadId);
        const seqAtTurn2 = snapAfterTurn2.snapshotSequence;

        // Prune early events through snapAfterTurn1 so thread.created + Turn 1 are gone from the raw event log!
        yield* sql`
          DELETE FROM orchestration_v2_events
          WHERE thread_id = ${threadId} AND sequence <= ${snapAfterTurn1.snapshotSequence}
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_metadata (
            projection_name, schema_version, last_sequence, updated_at
          ) VALUES (
            ${OrchestrationEventStore.EVENT_LOG_PRUNED_THROUGH}, 1, ${snapAfterTurn1.snapshotSequence}, ${ISO_NOW}
          )
          ON CONFLICT(projection_name) DO UPDATE SET
            last_sequence = excluded.last_sequence,
            updated_at = excluded.updated_at
        `;

        // Case A: Even after pruning, when no newer events exist (cursor === appliedSequence), single-txn snapshot succeeds!
        const caseA = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId: threadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(seqAtTurn2),
            sourceMessageId: MessageId.make(`msg:assistant:${threadId}:t2`),
            sourceRawTextEndOffset: NonNegativeInt.make(
              "Uploads use 8 MiB chunks with SHA-256.".length,
            ),
          },
        });
        expect(caseA.frozenMessages.map((m) => m.text)).toContain(
          "Constraint: NEVER use localStorage.",
        );

        // Turn 3 arrives in-flight AFTER the user's click at seqAtTurn2.
        yield* eventSink.write({
          events: makeTurnEvents({
            threadId,
            runOrdinal: 3,
            userText: "Secret Turn 3 after click.",
            assistantText: "Turn 3 answer must NOT leak into Turn 2 snapshot.",
          }),
        });

        // Case B-1: Pruned log + in-flight Turn 3, covered by base snapshot -> succeeds, retains Turn 1 constraint, excludes Turn 3!
        const caseB1 = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId: threadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(seqAtTurn2),
            sourceMessageId: MessageId.make(`msg:assistant:${threadId}:t2`),
            sourceRawTextEndOffset: NonNegativeInt.make(
              "Uploads use 8 MiB chunks with SHA-256.".length,
            ),
          },
        });
        expect(caseB1.frozenFields.snapshotEventSequence).toBe(seqAtTurn2);
        const textsB1 = caseB1.frozenMessages.map((m) => m.text);
        expect(textsB1).toContain("Constraint: NEVER use localStorage.");
        expect(textsB1).toContain("Uploads use 8 MiB chunks with SHA-256.");
        expect(textsB1.join("\n")).not.toContain("Secret Turn 3");

        // Case C: A second thread pruned with NO base snapshot recorded and an in-flight Turn 2 -> MUST fail closed!
        const unbackedThread = ThreadId.make("thread-prune-unbacked");
        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:unbacked:create", makeThread(unbackedThread, NOW)),
            ...makeTurnEvents({
              threadId: unbackedThread,
              runOrdinal: 1,
              userText: "Early rule",
              assistantText: "Early answer",
            }),
          ],
        });
        const unbackedSnap1 = yield* projections.getThreadSnapshot(unbackedThread);
        yield* sql`
          DELETE FROM orchestration_v2_events
          WHERE thread_id = ${unbackedThread} AND sequence <= ${unbackedSnap1.snapshotSequence}
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_metadata (
            projection_name, schema_version, last_sequence, updated_at
          ) VALUES (
            ${OrchestrationEventStore.EVENT_LOG_PRUNED_THROUGH}, 1, ${unbackedSnap1.snapshotSequence}, ${ISO_NOW}
          )
          ON CONFLICT(projection_name) DO UPDATE SET
            last_sequence = excluded.last_sequence,
            updated_at = excluded.updated_at
        `;
        yield* eventSink.write({
          events: makeTurnEvents({
            threadId: unbackedThread,
            runOrdinal: 2,
            userText: "In-flight turn 2",
            assistantText: "Must not leak",
          }),
        });

        const caseCFailure = yield* iqSnapshot
          .captureFrozenSnapshot({
            mainThreadId: unbackedThread,
            clientSnapshot: {
              appliedSequence: NonNegativeInt.make(unbackedSnap1.snapshotSequence),
              sourceMessageId: MessageId.make(`msg:assistant:${unbackedThread}:t1`),
              sourceRawTextEndOffset: NonNegativeInt.make("Early answer".length),
            },
          })
          .pipe(Effect.flip);
        expect(caseCFailure._tag).toBe("InlineQuestionSnapshotUnrecoverableError");
        if (caseCFailure._tag === "InlineQuestionSnapshotUnrecoverableError") {
          expect(caseCFailure.reason).toBe("pruned_without_base_snapshot");
        }
      }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect(
    "preserves pre-fork parent history while excluding post-fork parent and post-snapshot child turns",
    () =>
      Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const iqStore = yield* InlineQuestionStore.InlineQuestionStore;
        const iqSnapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;

        const parentId = ThreadId.make("thread-fork-parent");
        const childId = ThreadId.make("thread-fork-child");

        // Parent has turns 1 and 2 before fork.
        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:p:create", makeThread(parentId, NOW)),
            ...makeTurnEvents({
              threadId: parentId,
              runOrdinal: 1,
              userText: "Parent Turn 1 architecture requirement.",
              assistantText: "Parent Turn 1 architecture reply.",
            }),
            ...makeTurnEvents({
              threadId: parentId,
              runOrdinal: 2,
              userText: "Parent Turn 2 fork point.",
              assistantText: "Parent Turn 2 reply.",
            }),
          ],
        });

        // Child forks from Parent run 2, then adds child Turn 1.
        yield* eventSink.write({
          events: [
            threadCreatedEvent(
              "ev:c:create",
              makeThread(childId, NOW, {
                lineage: {
                  rootThreadId: parentId,
                  parentThreadId: parentId,
                  relationshipToParent: "fork",
                },
                forkedFrom: {
                  type: "run",
                  threadId: parentId,
                  runId: RunId.make(`run:${parentId}:t2`),
                },
              }),
            ),
            ...makeTurnEvents({
              threadId: childId,
              runOrdinal: 1,
              userText: "Child Turn 1 question.",
              assistantText: "Child Turn 1 detailed answer about streaming.",
            }),
          ],
        });
        const childSnapAtT1 = yield* projections.getThreadSnapshot(childId);

        // Post-fork mutation on parent + post-snapshot turn on child!
        yield* eventSink.write({
          events: makeTurnEvents({
            threadId: parentId,
            runOrdinal: 3,
            userText: "Parent Turn 3 AFTER fork.",
            assistantText: "POST_FORK_PARENT_SECRET",
          }),
        });
        yield* eventSink.write({
          events: makeTurnEvents({
            threadId: childId,
            runOrdinal: 2,
            userText: "Child Turn 2 AFTER snapshot.",
            assistantText: "POST_SNAPSHOT_CHILD_SECRET",
          }),
        });

        const captured = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId: childId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(childSnapAtT1.snapshotSequence),
            sourceMessageId: MessageId.make(`msg:assistant:${childId}:t1`),
            sourceRawTextEndOffset: NonNegativeInt.make(
              "Child Turn 1 detailed answer about streaming.".length,
            ),
          },
        });

        const inherited = captured.frozenMessages.filter((m) => m.source === "inherited_parent");
        const local = captured.frozenMessages.filter((m) => m.source === "main_thread");
        expect(inherited.map((m) => m.text)).toContain("Parent Turn 1 architecture requirement.");
        expect(inherited.map((m) => m.text)).toContain("Parent Turn 2 reply.");
        expect(local.map((m) => m.text)).toContain("Child Turn 1 detailed answer about streaming.");

        const allText = captured.frozenMessages.map((m) => m.text).join("\n");
        expect(allText).not.toContain("POST_FORK_PARENT_SECRET");
        expect(allText).not.toContain("POST_SNAPSHOT_CHILD_SECRET");

        // Persist entry and verify queryFrozenHistory across search / turns / item modes!
        const entryId = InlineQuestionEntryId.make("iqe_fork_1");
        yield* iqStore.createFirstQuestionAndEntry({
          questionId: InlineQuestionId.make("iq_fork_1"),
          entryId,
          mainThreadId: childId,
          clientRequestId: "req-fork-1",
          anchor: makeAnchor(MessageId.make(`msg:assistant:${childId}:t1`), "streaming"),
          userText: "Explain streaming",
          providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
          modelSelection: TEST_MODEL_SELECTION,
          snapshot: captured.frozenFields,
          now: ISO_NOW,
        });

        const searchResult = yield* iqSnapshot.queryFrozenHistory({
          mainThreadId: childId,
          entryId,
          query: { mode: "search", query: "architecture" },
        });
        expect(searchResult.status).toBe("ok");
        if (searchResult.status === "ok" && searchResult.mode === "search") {
          expect(searchResult.totalMatches).toBeGreaterThanOrEqual(1);
          expect(searchResult.matches[0]?.source).toBe("inherited_parent");
        }

        const leakedSearch = yield* iqSnapshot.queryFrozenHistory({
          mainThreadId: childId,
          entryId,
          query: { mode: "search", query: "POST_SNAPSHOT_CHILD_SECRET" },
        });
        expect(leakedSearch.status).toBe("ok");
        if (leakedSearch.status === "ok" && leakedSearch.mode === "search") {
          expect(leakedSearch.totalMatches).toBe(0);
        }
      }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect(
    "enforces dual-offset raw Markdown cropping during streaming and marks snapshot_unavailable after rollback",
    () =>
      Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const iqStore = yield* InlineQuestionStore.InlineQuestionStore;
        const iqSnapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;

        const threadId = ThreadId.make("thread-dual-offset");
        const rawPrefix = "Uses **8 MiB** chunks for uploads.";
        const rawFull = `${rawPrefix} LATER_STREAMED_TAIL_MUST_NOT_LEAK`;
        const msgId = MessageId.make(`msg:assistant:${threadId}:t1`);

        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:stream:create", makeThread(threadId, NOW)),
            ...makeTurnEvents({
              threadId,
              runOrdinal: 1,
              userText: "How do uploads work?",
              assistantText: rawFull,
              assistantStreaming: true,
            }),
          ],
        });
        const snap = yield* projections.getThreadSnapshot(threadId);

        // Client freezes raw Markdown strictly at rawPrefix.length even though the live stream already appended rawFull.
        const captured = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId: threadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(snap.snapshotSequence),
            sourceMessageId: msgId,
            sourceRawTextEndOffset: NonNegativeInt.make(rawPrefix.length),
          },
        });
        const asst = captured.frozenMessages.find((m) => m.messageId === msgId)!;
        expect(asst.text).toBe(rawPrefix);
        expect(asst.text).not.toContain("LATER_STREAMED_TAIL_MUST_NOT_LEAK");
        // F2: An unfinished send-time run must never unlock native fork eligibility.
        expect(captured.frozenFields.snapshotNativeForkTurnId).toBeNull();

        // Persist and test item pagination + rollback invalidation.
        const questionId = InlineQuestionId.make("iq_stream_1");
        const entryId = InlineQuestionEntryId.make("iqe_stream_1");
        yield* iqStore.createFirstQuestionAndEntry({
          questionId,
          entryId,
          mainThreadId: threadId,
          clientRequestId: "req-stream-1",
          anchor: makeAnchor(msgId, "8 MiB"),
          userText: "Why 8 MiB?",
          providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
          modelSelection: TEST_MODEL_SELECTION,
          snapshot: captured.frozenFields,
          now: ISO_NOW,
        });

        const page1 = yield* iqSnapshot.queryFrozenHistory({
          mainThreadId: threadId,
          entryId,
          query: { mode: "item", itemId: msgId, textOffset: NonNegativeInt.make(0), maxChars: 14 },
        });
        expect(page1.status).toBe("ok");
        if (page1.status === "ok" && page1.mode === "item") {
          expect(page1.text).toBe(rawPrefix.slice(0, 14));
          expect(page1.hasMore).toBe(true);
          expect(page1.totalChars).toBe(rawPrefix.length);
        }

        // Rollback invalidates the question -> queryFrozenHistory returns snapshot_unavailable.
        yield* iqStore.markRollbackInvalidated({
          mainThreadId: threadId,
          rolledBackToRunOrdinal: 0,
          now: IsoDateTime.make("2026-12-26T00:05:00.000Z"),
        });
        const afterRollback = yield* iqSnapshot.queryFrozenHistory({
          mainThreadId: threadId,
          entryId,
          query: { mode: "turns", fromTurn: NonNegativeInt.make(1) },
        });
        expect(afterRollback.status).toBe("snapshot_unavailable");
      }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect(
    "excludes later turn records when both message.updated and turn-item.updated events arrive after freeze (F1)",
    () =>
      Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const iqStore = yield* InlineQuestionStore.InlineQuestionStore;
        const iqSnapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;

        const threadId = ThreadId.make("thread-f1-message-fallback");
        const msgU1 = MessageId.make(`msg:user:${threadId}:t1`);
        const msgA1 = MessageId.make(`msg:assistant:${threadId}:t1`);
        const msgU2 = MessageId.make(`msg:user:${threadId}:t2`);
        const msgA2 = MessageId.make(`msg:assistant:${threadId}:t2`);
        const run1 = RunId.make(`run:${threadId}:t1`);
        const run2 = RunId.make(`run:${threadId}:t2`);

        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:f1:create", makeThread(threadId, NOW)),
            ...makeTurnEvents({
              threadId,
              runOrdinal: 1,
              userText: "Turn 1 user question",
              assistantText: "Turn 1 assistant answer.",
            }),
            messageUpdatedEvent(
              "ev:f1:m-u1",
              makeMessage(threadId, msgU1, NOW, {
                runId: run1,
                role: "user",
                text: "Turn 1 user question",
              }),
            ),
            messageUpdatedEvent(
              "ev:f1:m-a1",
              makeMessage(threadId, msgA1, NOW, {
                runId: run1,
                role: "assistant",
                text: "Turn 1 assistant answer.",
              }),
            ),
          ],
        });
        const snapAtTurn1 = yield* projections.getThreadSnapshot(threadId);

        // Turn 1 frozen snapshot captured before Turn 2 arrives.
        const captured = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId: threadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(snapAtTurn1.snapshotSequence),
            sourceMessageId: msgA1,
            sourceRawTextEndOffset: NonNegativeInt.make("Turn 1 assistant answer.".length),
          },
        });

        const entryId = InlineQuestionEntryId.make("iqe_f1_1");
        yield* iqStore.createFirstQuestionAndEntry({
          questionId: InlineQuestionId.make("iq_f1_1"),
          entryId,
          mainThreadId: threadId,
          clientRequestId: "req-f1-1",
          anchor: makeAnchor(msgA1, "Turn 1"),
          userText: "Explain turn 1",
          providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
          modelSelection: TEST_MODEL_SELECTION,
          snapshot: captured.frozenFields,
          now: ISO_NOW,
        });

        // Turn 2 arrives later with BOTH turn-item.updated AND message.updated events.
        yield* eventSink.write({
          events: [
            ...makeTurnEvents({
              threadId,
              runOrdinal: 2,
              userText: "TURN_2_SECRET_USER_TEXT",
              assistantText: "TURN_2_SECRET_ASSISTANT_TEXT",
            }),
            messageUpdatedEvent(
              "ev:f1:m-u2",
              makeMessage(threadId, msgU2, NOW, {
                runId: run2,
                role: "user",
                text: "TURN_2_SECRET_USER_TEXT",
              }),
            ),
            messageUpdatedEvent(
              "ev:f1:m-a2",
              makeMessage(threadId, msgA2, NOW, {
                runId: run2,
                role: "assistant",
                text: "TURN_2_SECRET_ASSISTANT_TEXT",
              }),
            ),
          ],
        });

        const reconstructed = yield* iqSnapshot.reconstructFrozenMessages({
          mainThreadId: threadId,
          entryId,
        });
        expect(reconstructed.status).toBe("ok");
        if (reconstructed.status === "ok") {
          const combined = reconstructed.messages.map((m) => m.text).join("\n");
          expect(combined).toContain("Turn 1 assistant answer.");
          expect(combined).not.toContain("TURN_2_SECRET_USER_TEXT");
          expect(combined).not.toContain("TURN_2_SECRET_ASSISTANT_TEXT");
        }

        const searchResult = yield* iqSnapshot.queryFrozenHistory({
          mainThreadId: threadId,
          entryId,
          query: { mode: "search", query: "TURN_2_SECRET" },
        });
        expect(searchResult.status).toBe("ok");
        if (searchResult.status === "ok" && searchResult.mode === "search") {
          expect(searchResult.totalMatches).toBe(0);
        }

        // F1 legacy messages-only thread (zero turn items): Turn 2 assistant message must still be excluded!
        const legacyThreadId = ThreadId.make("thread-f1-legacy-messages-only");
        const legRun1 = RunId.make(`run:${legacyThreadId}:t1`);
        const legRun2 = RunId.make(`run:${legacyThreadId}:t2`);
        const legMsgU1 = MessageId.make(`msg:u1:${legacyThreadId}`);
        const legMsgA1 = MessageId.make(`msg:a1:${legacyThreadId}`);
        const legMsgU2 = MessageId.make(`msg:u2:${legacyThreadId}`);
        const legMsgA2 = MessageId.make(`msg:a2:${legacyThreadId}`);

        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:f1-leg:create", makeThread(legacyThreadId, NOW)),
            runEvent(
              "ev:f1-leg:r1",
              "run.created",
              makeRun(legacyThreadId, legRun1, NOW, {
                ordinal: 1,
                userMessageId: legMsgU1,
                status: "completed",
              }),
            ),
            messageUpdatedEvent(
              "ev:f1-leg:mu1",
              makeMessage(legacyThreadId, legMsgU1, NOW, {
                runId: legRun1,
                role: "user",
                text: "Legacy Turn 1 prompt",
              }),
            ),
            messageUpdatedEvent(
              "ev:f1-leg:ma1",
              makeMessage(legacyThreadId, legMsgA1, NOW, {
                runId: legRun1,
                role: "assistant",
                text: "Legacy Turn 1 answer.",
              }),
            ),
          ],
        });
        const legSnap1 = yield* projections.getThreadSnapshot(legacyThreadId);
        const legCaptured = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId: legacyThreadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(legSnap1.snapshotSequence),
            sourceMessageId: legMsgA1,
            sourceRawTextEndOffset: NonNegativeInt.make("Legacy Turn 1 answer.".length),
          },
        });
        const legEntryId = InlineQuestionEntryId.make("iqe_f1_leg_1");
        yield* iqStore.createFirstQuestionAndEntry({
          questionId: InlineQuestionId.make("iq_f1_leg_1"),
          entryId: legEntryId,
          mainThreadId: legacyThreadId,
          clientRequestId: "req-f1-leg-1",
          anchor: makeAnchor(legMsgA1, "Legacy Turn 1"),
          userText: "Clarify turn 1",
          providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
          modelSelection: TEST_MODEL_SELECTION,
          snapshot: legCaptured.frozenFields,
          now: ISO_NOW,
        });

        yield* eventSink.write({
          events: [
            runEvent(
              "ev:f1-leg:r2",
              "run.created",
              makeRun(legacyThreadId, legRun2, NOW, {
                ordinal: 2,
                userMessageId: legMsgU2,
                status: "completed",
              }),
            ),
            messageUpdatedEvent(
              "ev:f1-leg:mu2",
              makeMessage(legacyThreadId, legMsgU2, NOW, {
                runId: legRun2,
                role: "user",
                text: "LEGACY_TURN_2_USER_SECRET",
              }),
            ),
            messageUpdatedEvent(
              "ev:f1-leg:ma2",
              makeMessage(legacyThreadId, legMsgA2, NOW, {
                runId: legRun2,
                role: "assistant",
                text: "LEGACY_TURN_2_ASSISTANT_SECRET",
              }),
            ),
            // Same-run post-freeze legacy message AND unattached (`runId: null`) post-freeze message!
            messageUpdatedEvent(
              "ev:f1-leg:same-run-late",
              makeMessage(
                legacyThreadId,
                MessageId.make(`msg:same-run-late:${legacyThreadId}`),
                NOW,
                {
                  runId: legRun1,
                  role: "assistant",
                  text: "LEGACY_SAME_RUN_POST_FREEZE_SECRET",
                },
              ),
            ),
            messageUpdatedEvent(
              "ev:f1-leg:unattached-late",
              makeMessage(
                legacyThreadId,
                MessageId.make(`msg:unattached-late:${legacyThreadId}`),
                NOW,
                {
                  runId: null,
                  role: "assistant",
                  text: "LEGACY_UNATTACHED_POST_FREEZE_SECRET",
                },
              ),
            ),
          ],
        });

        const legReconstructed = yield* iqSnapshot.reconstructFrozenMessages({
          mainThreadId: legacyThreadId,
          entryId: legEntryId,
        });
        expect(legReconstructed.status).toBe("ok");
        if (legReconstructed.status === "ok") {
          const legCombined = legReconstructed.messages.map((m) => m.text).join("\n");
          expect(legCombined).toContain("Legacy Turn 1 answer.");
          expect(legCombined).not.toContain("LEGACY_TURN_2_USER_SECRET");
          expect(legCombined).not.toContain("LEGACY_TURN_2_ASSISTANT_SECRET");
          expect(legCombined).not.toContain("LEGACY_SAME_RUN_POST_FREEZE_SECRET");
          expect(legCombined).not.toContain("LEGACY_UNATTACHED_POST_FREEZE_SECRET");
        }
      }).pipe(Effect.provide(makeTestLayer())),
  );

  it.effect(
    "selects the replay base before caching the current projection so a full 3-entry ring never evicts its only usable base (F23)",
    () =>
      Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const iqSnapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;
        const sql = yield* SqlClient.SqlClient;
        const threadId = ThreadId.make("thread-f23-ring-eviction");

        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:f23:create", makeThread(threadId, NOW)),
            ...makeTurnEvents({
              threadId,
              runOrdinal: 1,
              userText: "Base 1 rule",
              assistantText: "Base 1 answer",
            }),
          ],
        });
        yield* iqSnapshot.recordBaseSnapshot(threadId);
        const snap1 = yield* projections.getThreadSnapshot(threadId);

        yield* eventSink.write({
          events: makeTurnEvents({
            threadId,
            runOrdinal: 2,
            userText: "Base 2 prompt",
            assistantText: "Base 2 answer",
          }),
        });
        yield* iqSnapshot.recordBaseSnapshot(threadId);

        yield* eventSink.write({
          events: makeTurnEvents({
            threadId,
            runOrdinal: 3,
            userText: "Base 3 prompt",
            assistantText: "Base 3 answer",
          }),
        });
        yield* iqSnapshot.recordBaseSnapshot(threadId);

        // Prune early events through snap1, then append Turn 4 in-flight (ring currently has [snap1, snap2, snap3]).
        yield* sql`
          DELETE FROM orchestration_v2_events
          WHERE thread_id = ${threadId} AND sequence <= ${snap1.snapshotSequence}
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_metadata (
            projection_name, schema_version, last_sequence, updated_at
          ) VALUES (
            ${OrchestrationEventStore.EVENT_LOG_PRUNED_THROUGH}, 1, ${snap1.snapshotSequence}, ${ISO_NOW}
          )
          ON CONFLICT(projection_name) DO UPDATE SET
            last_sequence = excluded.last_sequence,
            updated_at = excluded.updated_at
        `;
        yield* eventSink.write({
          events: makeTurnEvents({
            threadId,
            runOrdinal: 4,
            userText: "In-flight turn 4",
            assistantText: "Turn 4 must not leak",
          }),
        });

        // Client freezes at snap1 (the oldest entry in the 3-entry ring!): caching snap4 beforehand
        // would evict snap1 and cause Case C failure; selecting the replay base first succeeds!
        const captured = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId: threadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(snap1.snapshotSequence),
            sourceMessageId: MessageId.make(`msg:assistant:${threadId}:t1`),
            sourceRawTextEndOffset: NonNegativeInt.make("Base 1 answer".length),
          },
        });
        const combined = captured.frozenMessages.map((m) => m.text).join("\n");
        expect(combined).toContain("Base 1 answer");
        expect(combined).not.toContain("Turn 4 must not leak");
      }).pipe(Effect.provide(makeTestLayer())),
  );
});

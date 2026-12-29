/**
 * [INPUT]: Pure Web inline-question state reducers and send-time snapshot extractor (`inlineQuestionStore.logic.ts`).
 * [OUTPUT]: Unit tests covering `textOffset` idempotent delta merging and gap detection, `streamVersion` mismatch & `resync_required`, `question.updated` multi-client sync, strict `selectVisiblePriorEntryIds`, exact-span deduplication, and dual-offset raw Markdown snapshot extraction.
 * [POS]: Web logic unit test suite for Bottega Inline Questions (PR 2).
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  IsoDateTime,
  MessageId,
  NodeId,
  NonBlankString,
  NonNegativeInt,
  PositiveInt,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  type InlineQuestionAnchorSummary,
  InlineQuestionEntryId,
  type InlineQuestionEntryView,
  InlineQuestionId,
  type InlineQuestionTurnSummary,
} from "@t3tools/contracts/bottega";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import {
  applyAskResponse,
  applyDetailSnapshot,
  applyInlineQuestionStreamEvent,
  applySummarySnapshot,
  captureClientSnapshotFromThreadState,
  EMPTY_THREAD_INLINE_QUESTION_STATE,
  findExactMatchingQuestion,
  type InlineQuestionClientThreadSnapshotSource,
  mergeIdempotentTextDelta,
  selectVisiblePriorEntryIds,
} from "./inlineQuestionStore.logic";

const NOW = DateTime.makeUnsafe("2026-12-26T22:30:00.000Z");
const NOW_ISO = IsoDateTime.make("2026-12-26T22:30:00.000Z");
const THREAD_ID = ThreadId.make("thread:web-iq");
const MSG_ID = MessageId.make("msg:web-a1");
const Q1_ID = InlineQuestionId.make("iq:1");
const E1_ID = InlineQuestionEntryId.make("iqe:1");
const E2_ID = InlineQuestionEntryId.make("iqe:2");

function makeAnchor(overrides?: Partial<InlineQuestionAnchorSummary>): InlineQuestionAnchorSummary {
  return {
    id: Q1_ID,
    messageId: MSG_ID,
    turnOrdinal: NonNegativeInt.make(1),
    anchorText: NonBlankString.make("export "),
    anchorStart: NonNegativeInt.make(5),
    anchorEnd: NonNegativeInt.make(12),
    anchorPrefix: "Free ",
    anchorSuffix: "works.",
    anchorState: "anchored",
    totalCount: NonNegativeInt.make(1),
    completedCount: NonNegativeInt.make(0),
    unreadCount: NonNegativeInt.make(0),
    activeGeneratingCount: NonNegativeInt.make(1),
    resolvedAt: null,
    ...overrides,
  };
}

function makeTurn(overrides?: Partial<InlineQuestionTurnSummary>): InlineQuestionTurnSummary {
  return {
    turnOrdinal: NonNegativeInt.make(1),
    messageId: MSG_ID,
    totalCount: NonNegativeInt.make(1),
    completedCount: NonNegativeInt.make(0),
    unreadCount: NonNegativeInt.make(0),
    activeGeneratingCount: NonNegativeInt.make(1),
    openCount: NonNegativeInt.make(1),
    latestUnreadQuestionId: null,
    latestQuestionPreview: "Why?",
    ...overrides,
  };
}

function makeEntry(overrides?: Partial<InlineQuestionEntryView>): InlineQuestionEntryView {
  return {
    id: E1_ID,
    questionId: Q1_ID,
    queueOrder: NonNegativeInt.make(1),
    userText: "Why?",
    assistantText: "",
    status: "streaming",
    executionPath: "portable_context",
    snapshotEventSequence: NonNegativeInt.make(10),
    snapshotMainRunOrdinal: NonNegativeInt.make(1),
    snapshotPriorEntryIds: [],
    snapshotInvalidatedAt: null,
    omittedContextNotice: null,
    errorCode: null,
    errorMessage: null,
    readAt: null,
    createdAt: NOW_ISO,
    startedAt: NOW_ISO,
    completedAt: null,
    ...overrides,
  };
}

describe("inlineQuestionStore.logic", () => {
  it("merges textOffset deltas idempotently and flags gaps for detail calibration", () => {
    expect(mergeIdempotentTextDelta("Hello", 5, " world")).toEqual({
      text: "Hello world",
      gap: false,
    });
    // Replay of overlapping offset overwrites idempotently without duplicating text.
    expect(mergeIdempotentTextDelta("Hello world", 6, "world!")).toEqual({
      text: "Hello world!",
      gap: false,
    });
    // Gap beyond current length triggers calibration.
    expect(mergeIdempotentTextDelta("Hello", 8, "oops")).toEqual({
      text: "Hello",
      gap: true,
    });
  });

  it("clears partial output and stale errors when a retry starts at offset zero", () => {
    const streamVersion = TrimmedNonEmptyString.make("stream-v1");
    const failed = makeEntry({
      status: "failed",
      assistantText: "A long partial answer",
      errorCode: "timeout",
      errorMessage: "Timed out",
      completedAt: NOW_ISO,
    });
    const state = applyDetailSnapshot(
      {
        ...EMPTY_THREAD_INLINE_QUESTION_STATE,
        streamVersion,
        questionsById: { [Q1_ID]: makeAnchor() },
      },
      {
        streamVersion,
        summarySeq: NonNegativeInt.make(0),
        question: makeAnchor(),
        entries: [failed],
      },
    );
    const event = { threadId: THREAD_ID, questionId: Q1_ID, entryId: E1_ID, streamVersion };
    const retry = applyInlineQuestionStreamEvent(state, {
      ...event,
      type: "entry.status",
      status: "queued",
      seq: NonNegativeInt.make(1),
    });
    expect(retry.detailsById[Q1_ID]?.entries[0]).toMatchObject({
      status: "queued",
      assistantText: "",
      errorCode: null,
      errorMessage: null,
      completedAt: null,
    });
    const reply = applyInlineQuestionStreamEvent(retry, {
      ...event,
      type: "entry.delta",
      seq: NonNegativeInt.make(2),
      textOffset: NonNegativeInt.make(0),
      delta: "New",
    });
    expect(reply.detailsById[Q1_ID]?.entries[0]?.assistantText).toBe("New");
  });

  it("handles streamVersion changes, seq deduplication, question.updated sync, and streaming deltas", () => {
    const v1 = TrimmedNonEmptyString.make("stream-v1");
    const v2 = TrimmedNonEmptyString.make("stream-v2");
    let state = applySummarySnapshot(EMPTY_THREAD_INLINE_QUESTION_STATE, {
      threadId: THREAD_ID,
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(5),
      turns: [makeTurn()],
      questions: [makeAnchor()],
    });
    state = applyDetailSnapshot(state, {
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(5),
      question: makeAnchor(),
      entries: [makeEntry()],
    });

    // Stale seq <= 5 is ignored.
    const afterStale = applyInlineQuestionStreamEvent(state, {
      type: "entry.delta",
      threadId: THREAD_ID,
      questionId: Q1_ID,
      entryId: E1_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(5),
      textOffset: NonNegativeInt.make(0),
      delta: "ignored",
    });
    expect(afterStale.detailsById[Q1_ID]?.entries[0]?.assistantText).toBe("");

    // Monotonic delta applies cleanly.
    state = applyInlineQuestionStreamEvent(state, {
      type: "entry.delta",
      threadId: THREAD_ID,
      questionId: Q1_ID,
      entryId: E1_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(6),
      textOffset: NonNegativeInt.make(0),
      delta: "Because WAL.",
    });
    expect(state.detailsById[Q1_ID]?.entries[0]?.assistantText).toBe("Because WAL.");

    // Cross-client question.updated synchronizes resolvedAt and unreadCount.
    state = applyInlineQuestionStreamEvent(state, {
      type: "question.updated",
      threadId: THREAD_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(7),
      question: makeAnchor({
        completedCount: NonNegativeInt.make(1),
        unreadCount: NonNegativeInt.make(1),
        activeGeneratingCount: NonNegativeInt.make(0),
        resolvedAt: NOW_ISO,
      }),
      turn: makeTurn({
        completedCount: NonNegativeInt.make(1),
        unreadCount: NonNegativeInt.make(1),
        activeGeneratingCount: NonNegativeInt.make(0),
      }),
    });
    expect(state.questionsById[Q1_ID]?.resolvedAt).toBe(NOW_ISO);
    expect(state.questionsById[Q1_ID]?.unreadCount).toBe(1);

    // Server restart emits different streamVersion -> marks needsResync.
    state = applyInlineQuestionStreamEvent(state, {
      type: "resync_required",
      threadId: THREAD_ID,
      streamVersion: v2,
      headSeq: NonNegativeInt.make(2),
    });
    expect(state.needsResync).toBe(true);
    expect(state.streamVersion).toBe(v2);

    // Resync summary with LOWER seq (headSeq=2 < old seq=7) resets lastAppliedSeq cleanly,
    // and detail snapshot replaces in-memory streaming buffer with persisted `server_restarted` state.
    state = applySummarySnapshot(state, {
      threadId: THREAD_ID,
      streamVersion: v2,
      summarySeq: NonNegativeInt.make(2),
      turns: [makeTurn()],
      questions: [makeAnchor()],
    });
    expect(state.needsResync).toBe(false);
    expect(state.lastAppliedSeq).toBe(2);

    state = applyDetailSnapshot(state, {
      streamVersion: v2,
      summarySeq: NonNegativeInt.make(2),
      question: makeAnchor(),
      entries: [
        makeEntry({
          status: "failed",
          errorCode: "server_restarted",
          assistantText: "Persisted prefix",
        }),
      ],
    });
    expect(state.detailsById[Q1_ID]?.entries[0]?.assistantText).toBe("Persisted prefix");
    expect(state.detailsById[Q1_ID]?.entries[0]?.errorCode).toBe("server_restarted");

    // Subsequent seq=3 on stream v2 is NOT swallowed by dead v1's higher seq=7.
    state = applyInlineQuestionStreamEvent(state, {
      type: "question.updated",
      threadId: THREAD_ID,
      streamVersion: v2,
      seq: NonNegativeInt.make(3),
      question: makeAnchor({ totalCount: NonNegativeInt.make(2) }),
      turn: makeTurn({ totalCount: NonNegativeInt.make(2) }),
    });
    expect(state.lastAppliedSeq).toBe(3);
    // Open detail had 1 entry while question.updated reports totalCount=2 -> triggers detail calibration.
    expect(state.streamingGapQuestionIds).toContain(Q1_ID);

    // F6: Fetching detail for Q1 at seq=11 must NOT advance thread-level `lastAppliedSeq` past 10,
    // so Q2's update at seq=11 is still applied rather than dropped as stale.
    const q2Id = InlineQuestionId.make("iq:2");
    let f6State = applySummarySnapshot(EMPTY_THREAD_INLINE_QUESTION_STATE, {
      threadId: THREAD_ID,
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(10),
      turns: [makeTurn()],
      questions: [makeAnchor()],
    });
    f6State = applyDetailSnapshot(f6State, {
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(11),
      question: makeAnchor(),
      entries: [makeEntry()],
    });
    expect(f6State.lastAppliedSeq).toBe(10);

    f6State = applyInlineQuestionStreamEvent(f6State, {
      type: "question.updated",
      threadId: THREAD_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(11),
      question: makeAnchor({
        id: q2Id,
        anchorStart: NonNegativeInt.make(20),
        anchorEnd: NonNegativeInt.make(25),
      }),
      turn: makeTurn({ totalCount: NonNegativeInt.make(2) }),
    });
    expect(f6State.questionsById[q2Id]?.id).toBe(q2Id);
    expect(f6State.lastAppliedSeq).toBe(11);

    // Stale detail response for Q1 (summarySeq=9 < existing question seq=11) must be rejected.
    const staleDetailApplied = applyDetailSnapshot(f6State, {
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(9),
      question: makeAnchor({ totalCount: NonNegativeInt.make(99) }),
      entries: [makeEntry({ assistantText: "STALE_OVERWRITE" })],
    });
    expect(staleDetailApplied.detailsById[Q1_ID]?.entries[0]?.assistantText).toBe("");
    expect(staleDetailApplied.questionsById[Q1_ID]?.totalCount).toBe(1);

    // F6 part B: Older stream delta (seq=12 > thread lastAppliedSeq=11, but <= Q1 detail seq=14)
    // must NOT overwrite Q1's newer detail text while still advancing thread lastAppliedSeq.
    let f6NewerDetail = applyDetailSnapshot(f6State, {
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(14),
      question: makeAnchor(),
      entries: [makeEntry({ assistantText: "Fresh text at seq 14" })],
    });
    expect(f6NewerDetail.lastAppliedSeq).toBe(11);
    f6NewerDetail = applyInlineQuestionStreamEvent(f6NewerDetail, {
      type: "entry.delta",
      threadId: THREAD_ID,
      questionId: Q1_ID,
      entryId: E1_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(12),
      textOffset: NonNegativeInt.make(0),
      delta: "OLD_DELTA_AT_SEQ_12",
    });
    expect(f6NewerDetail.lastAppliedSeq).toBe(12);
    expect(f6NewerDetail.detailsById[Q1_ID]?.entries[0]?.assistantText).toBe(
      "Fresh text at seq 14",
    );

    // F6 part A: Deleting Q1 at seq=15 prevents an in-flight delayed detail response (seq=14)
    // from resurrecting the deleted question — EVEN AFTER an empty summary refresh at seq=15!
    const afterDeleteQ1 = applyInlineQuestionStreamEvent(f6NewerDetail, {
      type: "question.deleted",
      threadId: THREAD_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(15),
      questionId: Q1_ID,
      turn: makeTurn({ totalCount: NonNegativeInt.make(1) }),
    });
    expect(afterDeleteQ1.questionsById[Q1_ID]).toBeUndefined();
    const afterEmptySummary = applySummarySnapshot(afterDeleteQ1, {
      threadId: THREAD_ID,
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(15),
      turns: [],
      questions: [],
    });
    const afterDelayedDetail = applyDetailSnapshot(afterEmptySummary, {
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(14),
      question: makeAnchor(),
      entries: [makeEntry({ assistantText: "RESURRECTED" })],
    });
    expect(afterDelayedDetail.questionsById[Q1_ID]).toBeUndefined();
    expect(afterDelayedDetail.detailsById[Q1_ID]).toBeUndefined();

    // F24: A delta arriving during an uncached question's first detail fetch advances
    // `questionSeqById`, so rejecting the stale detail response schedules a fresh replacement fetch.
    let f24State = applySummarySnapshot(EMPTY_THREAD_INLINE_QUESTION_STATE, {
      threadId: THREAD_ID,
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(10),
      turns: [makeTurn()],
      questions: [makeAnchor()],
    });
    expect(f24State.detailsById[Q1_ID]).toBeUndefined();
    f24State = applyInlineQuestionStreamEvent(f24State, {
      type: "entry.delta",
      threadId: THREAD_ID,
      questionId: Q1_ID,
      entryId: E1_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(11),
      textOffset: NonNegativeInt.make(0),
      delta: "Live chunk while first getDetail is in flight",
    });
    const f24Rejected = applyDetailSnapshot(f24State, {
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(10),
      question: makeAnchor(),
      entries: [makeEntry({ assistantText: "" })],
    });
    expect(f24Rejected.detailsById[Q1_ID]).toBeUndefined();
    expect(f24Rejected.streamingGapQuestionIds).toContain(Q1_ID);
    expect(f24Rejected.streamingGapQuestionIds).not.toBe(f24State.streamingGapQuestionIds);

    // PR review P2: Reconciling `ask` RPC response when fast stream updates already arrived.
    // Case 1: Detail WAS cached and stream already applied delta + completed at seq=12 before ask (seq=10) returned.
    let askRaceCached = applySummarySnapshot(EMPTY_THREAD_INLINE_QUESTION_STATE, {
      threadId: THREAD_ID,
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(9),
      turns: [],
      questions: [],
    });
    askRaceCached = applyDetailSnapshot(askRaceCached, {
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(11),
      question: makeAnchor({
        completedCount: NonNegativeInt.make(1),
        activeGeneratingCount: NonNegativeInt.make(0),
      }),
      entries: [makeEntry({ status: "completed", assistantText: "Fast answer already streamed." })],
    });
    const afterLateAskOnCached = applyAskResponse(askRaceCached, {
      streamVersion: v1,
      seq: NonNegativeInt.make(10),
      question: makeAnchor({
        completedCount: NonNegativeInt.make(0),
        activeGeneratingCount: NonNegativeInt.make(1),
      }),
      entry: makeEntry({ status: "queued", assistantText: "" }),
    });
    expect(afterLateAskOnCached.detailsById[Q1_ID]?.entries[0]?.status).toBe("completed");
    expect(afterLateAskOnCached.detailsById[Q1_ID]?.entries[0]?.assistantText).toBe(
      "Fast answer already streamed.",
    );

    // Case 2: Detail was NOT cached when stream completion arrived at seq=12 before ask (seq=10) returned.
    let askRaceUncached = applySummarySnapshot(EMPTY_THREAD_INLINE_QUESTION_STATE, {
      threadId: THREAD_ID,
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(9),
      turns: [],
      questions: [],
    });
    askRaceUncached = applyInlineQuestionStreamEvent(askRaceUncached, {
      type: "entry.status",
      threadId: THREAD_ID,
      questionId: Q1_ID,
      entryId: E1_ID,
      streamVersion: v1,
      seq: NonNegativeInt.make(12),
      status: "completed",
    });
    const afterLateAskOnUncached = applyAskResponse(askRaceUncached, {
      streamVersion: v1,
      seq: NonNegativeInt.make(10),
      question: makeAnchor(),
      entry: makeEntry({ status: "queued", assistantText: "" }),
    });
    expect(afterLateAskOnUncached.streamingGapQuestionIds).toContain(Q1_ID);

    // Case 3: Normal ask response (seq=10 >= existingQuestionSeq=9) installs entry without advancing thread lastAppliedSeq.
    const normalAskBase = applySummarySnapshot(EMPTY_THREAD_INLINE_QUESTION_STATE, {
      threadId: THREAD_ID,
      streamVersion: v1,
      summarySeq: NonNegativeInt.make(9),
      turns: [],
      questions: [],
    });
    const afterNormalAsk = applyAskResponse(normalAskBase, {
      streamVersion: v1,
      seq: NonNegativeInt.make(10),
      question: makeAnchor(),
      entry: makeEntry({ status: "queued", assistantText: "" }),
    });
    expect(afterNormalAsk.detailsById[Q1_ID]?.entries[0]?.id).toBe(E1_ID);
    expect(afterNormalAsk.lastAppliedSeq).toBe(9);
    expect(afterNormalAsk.questionSeqById[Q1_ID]).toBe(10);

    // Deleting the last question prunes the stale turn even if questionsById was already optimistically cleared.
    const optimisticallyCleared = {
      ...state,
      questionsById: {},
      detailsById: {},
    };
    const afterDelete = applyInlineQuestionStreamEvent(optimisticallyCleared, {
      type: "question.deleted",
      threadId: THREAD_ID,
      streamVersion: v2,
      seq: NonNegativeInt.make(4),
      questionId: Q1_ID,
      turn: null,
    });
    expect(afterDelete.turns).toEqual([]);
  });

  it("selects strictly completed prior entries and matches exact unresolved anchors", () => {
    const visible = selectVisiblePriorEntryIds([
      makeEntry({
        id: E2_ID,
        status: "streaming",
        createdAt: IsoDateTime.make("2026-12-26T22:31:00.000Z"),
      }),
      makeEntry({
        id: E1_ID,
        status: "completed",
        createdAt: IsoDateTime.make("2026-12-26T22:30:00.000Z"),
      }),
    ]);
    expect(visible).toEqual([E1_ID]);

    const exact = findExactMatchingQuestion(
      { [Q1_ID]: makeAnchor() },
      { messageId: MSG_ID, start: 5, end: 12 },
    );
    expect(exact?.id).toBe(Q1_ID);

    // F11: Exact match on a resolved (underline-hidden) question still reopens it when no unresolved
    // question owns that exact span, while preferring an unresolved match if both exist.
    const resolvedOnly = findExactMatchingQuestion(
      { [Q1_ID]: makeAnchor({ resolvedAt: NOW_ISO }) },
      { messageId: MSG_ID, start: 5, end: 12 },
    );
    expect(resolvedOnly?.id).toBe(Q1_ID);

    const q2Id = InlineQuestionId.make("iq:2");
    const preferUnresolved = findExactMatchingQuestion(
      {
        [Q1_ID]: makeAnchor({ resolvedAt: NOW_ISO }),
        [q2Id]: makeAnchor({ id: q2Id, resolvedAt: null }),
      },
      { messageId: MSG_ID, start: 5, end: 12 },
    );
    expect(preferUnresolved?.id).toBe(q2Id);
  });

  it("captures raw Markdown length, eventLogId, appliedSequence, and activeStream separately from rendered offsets", () => {
    const rawMarkdown = "**Free** `export` works.";
    const streamingTail = "Generating turn 2...";
    const threadState: InlineQuestionClientThreadSnapshotSource = {
      sequence: 42,
      eventLogId: "log-abc",
      data: Option.some({
        runs: [
          {
            id: RunId.make("run:1"),
            threadId: THREAD_ID,
            ordinal: PositiveInt.make(1),
            status: "completed",
            userMessageId: MessageId.make("msg:u1"),
            providerInstanceId: ProviderInstanceId.make("codex"),
            modelSelection: {
              instanceId: ProviderInstanceId.make("codex"),
              model: "gpt-5.4",
            },
            providerThreadId: null,
            rootNodeId: null,
            activeAttemptId: null,
            queuePosition: null,
            requestedAt: NOW,
            startedAt: NOW,
            completedAt: NOW,
            checkpointId: null,
            contextHandoffId: null,
          },
        ],
        messages: [],
        turnItems: [
          {
            id: TurnItemId.make("item:a1"),
            threadId: THREAD_ID,
            runId: RunId.make("run:1"),
            nodeId: NodeId.make("node:1"),
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal: PositiveInt.make(2),
            type: "assistant_message",
            messageId: MSG_ID,
            text: rawMarkdown,
            streaming: false,
            status: "completed",
            title: null,
            startedAt: NOW,
            completedAt: NOW,
            updatedAt: NOW,
          },
          {
            id: TurnItemId.make("item:a2-streaming"),
            threadId: THREAD_ID,
            runId: RunId.make("run:2"),
            nodeId: NodeId.make("node:2"),
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal: PositiveInt.make(4),
            type: "assistant_message",
            messageId: MessageId.make("msg:a2"),
            text: streamingTail,
            streaming: true,
            status: "running",
            title: null,
            startedAt: NOW,
            completedAt: null,
            updatedAt: NOW,
          },
        ],
      }),
    };

    const captured = captureClientSnapshotFromThreadState({
      threadState,
      sourceMessageId: MSG_ID,
    });
    expect(captured).not.toBeNull();
    expect(captured?.turnOrdinal).toBe(1);
    expect(captured?.clientSnapshot).toEqual({
      eventLogId: "log-abc",
      appliedSequence: 42,
      sourceMessageId: MSG_ID,
      sourceRawTextEndOffset: rawMarkdown.length,
      activeStream: {
        itemId: TurnItemId.make("item:a2-streaming"),
        rawTextEndOffset: streamingTail.length,
      },
    });

    // F10: Selecting an inherited parent reply in a fork (present only in `visibleTurnItems`)
    // preserves the parent reply's full raw Markdown boundary instead of zero.
    const inheritedMsgId = MessageId.make("msg:parent-a1");
    const inheritedRawMarkdown = "Parent **inherited** architecture note.";
    const forkThreadState: InlineQuestionClientThreadSnapshotSource = {
      sequence: 50,
      eventLogId: "log-abc",
      data: Option.some({
        runs: [],
        messages: [],
        turnItems: [],
        visibleTurnItems: [
          {
            position: 0,
            visibility: "inherited",
            sourceThreadId: ThreadId.make("thread:parent"),
            sourceItemId: TurnItemId.make("item:parent-a1"),
            item: {
              id: TurnItemId.make("item:parent-a1"),
              threadId: ThreadId.make("thread:parent"),
              runId: RunId.make("run:parent-1"),
              nodeId: NodeId.make("node:parent-1"),
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: PositiveInt.make(2),
              type: "assistant_message",
              messageId: inheritedMsgId,
              text: inheritedRawMarkdown,
              streaming: false,
              status: "completed",
              title: null,
              startedAt: NOW,
              completedAt: NOW,
              updatedAt: NOW,
            },
          },
        ],
      }),
    };
    const capturedInherited = captureClientSnapshotFromThreadState({
      threadState: forkThreadState,
      sourceMessageId: inheritedMsgId,
    });
    expect(capturedInherited).not.toBeNull();
    expect(capturedInherited?.clientSnapshot.sourceMessageId).toBe(inheritedMsgId);
    expect(capturedInherited?.clientSnapshot.sourceRawTextEndOffset).toBe(
      inheritedRawMarkdown.length,
    );
  });
});

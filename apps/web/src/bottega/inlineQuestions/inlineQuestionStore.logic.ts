/**
 * [INPUT]: Inline question contracts, `EnvironmentThreadState`, and stream events (`question.updated`, `summary.updated`, `entry.status`, `entry.delta`, `question.deleted`, `resync_required`).
 * [OUTPUT]: Pure thread-level state reducers (with `streamVersion` validation, `textOffset`-idempotent delta merging, gap detection, and strict `visiblePriorEntryIds` selection) plus send-time client snapshot extraction (`captureClientSnapshotFromThreadState`).
 * [POS]: Framework-independent state logic backing `useInlineQuestions.ts` and `inlineQuestionStore.logic.test.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  type MessageId,
  NonNegativeInt,
  TrimmedNonEmptyString,
} from "@t3tools/contracts/baseSchemas";
import {
  type InlineQuestionAnchorSummary,
  type InlineQuestionAskResult,
  type InlineQuestionClientSnapshot,
  type InlineQuestionDriverReadiness,
  type InlineQuestionEntryId,
  type InlineQuestionEntryView,
  type InlineQuestionGetDetailResult,
  type InlineQuestionId,
  type InlineQuestionListSummaryResult,
  type InlineQuestionStreamEvent,
  type InlineQuestionTurnSummary,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as Option from "effect/Option";

export interface InlineQuestionClientThreadSnapshotSource {
  readonly data: Option.Option<
    Pick<OrchestrationV2ThreadProjection, "runs" | "messages" | "turnItems"> & {
      readonly visibleTurnItems?: OrchestrationV2ThreadProjection["visibleTurnItems"] | undefined;
    }
  >;
  readonly sequence: number;
  readonly eventLogId?: string | undefined;
}

export interface InlineQuestionDetailCacheEntry {
  readonly question: InlineQuestionAnchorSummary;
  readonly entries: ReadonlyArray<InlineQuestionEntryView>;
}

export interface ThreadInlineQuestionState {
  readonly readiness: InlineQuestionDriverReadiness | null;
  readonly streamVersion: string | null;
  readonly lastAppliedSeq: number;
  readonly needsResync: boolean;
  readonly turns: ReadonlyArray<InlineQuestionTurnSummary>;
  readonly questionsById: Readonly<Record<string, InlineQuestionAnchorSummary>>;
  readonly detailsById: Readonly<Record<string, InlineQuestionDetailCacheEntry>>;
  /** Per-question highest observed event/detail sequence used to reject stale detail responses (F6). */
  readonly questionSeqById: Readonly<Record<string, number>>;
  /** Highest observed deletion sequence per deleted question so delayed detail responses never resurrect it (F6). */
  readonly deletedQuestionSeqById: Readonly<Record<string, number>>;
  readonly streamingGapQuestionIds: ReadonlyArray<InlineQuestionId>;
}

export const EMPTY_THREAD_INLINE_QUESTION_STATE: ThreadInlineQuestionState = {
  readiness: null,
  streamVersion: null,
  lastAppliedSeq: 0,
  needsResync: false,
  turns: [],
  questionsById: {},
  detailsById: {},
  questionSeqById: {},
  deletedQuestionSeqById: {},
  streamingGapQuestionIds: [],
};

export function applySummarySnapshot(
  state: ThreadInlineQuestionState,
  summary: InlineQuestionListSummaryResult,
): ThreadInlineQuestionState {
  const questionsById: Record<string, InlineQuestionAnchorSummary> = {};
  for (const question of summary.questions) {
    questionsById[question.id] = question;
  }

  // Drop cached details for questions that no longer exist in the active summary.
  const detailsById: Record<string, InlineQuestionDetailCacheEntry> = {};
  for (const [id, detail] of Object.entries(state.detailsById)) {
    const latestQuestion = questionsById[id];
    if (latestQuestion !== undefined) {
      detailsById[id] = {
        ...detail,
        question: latestQuestion,
      };
    }
  }

  const preservePerQuestionSeq =
    !state.needsResync && state.streamVersion === summary.streamVersion;
  const questionSeqById: Record<string, number> = {};
  for (const question of summary.questions) {
    questionSeqById[question.id] = preservePerQuestionSeq
      ? Math.max(state.questionSeqById[question.id] ?? 0, summary.summarySeq)
      : summary.summarySeq;
  }
  // F6: Preserve deletion tombstones across same-stream summary refreshes so an in-flight detail
  // response for a deleted question cannot resurrect it after a fresh empty summary arrives.
  const deletedQuestionSeqById: Record<string, number> = {};
  if (preservePerQuestionSeq) {
    for (const [id, deletedSeq] of Object.entries(state.deletedQuestionSeqById)) {
      if (questionsById[id] === undefined) {
        deletedQuestionSeqById[id] = deletedSeq;
      }
    }
  }

  return {
    ...state,
    streamVersion: summary.streamVersion,
    lastAppliedSeq: summary.summarySeq,
    needsResync: false,
    turns: summary.turns,
    questionsById,
    detailsById,
    questionSeqById,
    deletedQuestionSeqById,
    streamingGapQuestionIds: [],
  };
}

export function applyDetailSnapshot(
  state: ThreadInlineQuestionState,
  detail: InlineQuestionGetDetailResult,
): ThreadInlineQuestionState {
  // F6: Never advance the thread-level `lastAppliedSeq` from a single-question detail fetch,
  // reject mismatched-stream or deleted-question responses, and reject stale detail responses.
  if (state.streamVersion !== null && state.streamVersion !== detail.streamVersion) {
    return {
      ...state,
      needsResync: true,
    };
  }
  const deletedSeq = state.deletedQuestionSeqById[detail.question.id];
  if (deletedSeq !== undefined && detail.summarySeq <= deletedSeq) {
    return state;
  }
  if (
    state.streamVersion !== null &&
    state.questionsById[detail.question.id] === undefined &&
    detail.summarySeq <= state.lastAppliedSeq
  ) {
    return state;
  }
  const existingQuestionSeq = state.questionSeqById[detail.question.id] ?? 0;
  if (detail.summarySeq < existingQuestionSeq) {
    // F24: When a live delta advanced `questionSeqById` during an initial (uncached) or
    // calibrating detail fetch, schedule a fresh replacement fetch so the open question never
    // stays stuck without entries.
    const needsReplacementFetch =
      state.detailsById[detail.question.id] === undefined ||
      state.streamingGapQuestionIds.includes(detail.question.id);
    if (!needsReplacementFetch) {
      return state;
    }
    return {
      ...state,
      // Fresh array reference guarantees React re-runs the calibration effect on repeated stale rejections.
      streamingGapQuestionIds: state.streamingGapQuestionIds.includes(detail.question.id)
        ? [...state.streamingGapQuestionIds]
        : [...state.streamingGapQuestionIds, detail.question.id],
    };
  }
  return {
    ...state,
    streamVersion: state.streamVersion ?? detail.streamVersion,
    questionsById: {
      ...state.questionsById,
      [detail.question.id]: detail.question,
    },
    detailsById: {
      ...state.detailsById,
      [detail.question.id]: {
        question: detail.question,
        entries: detail.entries,
      },
    },
    questionSeqById: {
      ...state.questionSeqById,
      [detail.question.id]: Math.max(existingQuestionSeq, detail.summarySeq),
    },
    streamingGapQuestionIds: state.streamingGapQuestionIds.filter(
      (id) => id !== detail.question.id,
    ),
  };
}

/**
 * Reconciles an `inlineQuestion.ask` RPC response against stream events that may have arrived
 * before the RPC promise resolved. Preserves newer stream state when `askResult.seq` is older
 * than `questionSeqById`, and schedules authoritative `getDetail` calibration whenever intervening
 * stream events arrived while the entry was not yet cached.
 */
export function applyAskResponse(
  state: ThreadInlineQuestionState,
  askResult: InlineQuestionAskResult,
): ThreadInlineQuestionState {
  if (state.streamVersion !== null && state.streamVersion !== askResult.streamVersion) {
    return {
      ...state,
      needsResync: true,
    };
  }
  const questionId = askResult.question.id;
  const deletedSeq = state.deletedQuestionSeqById[questionId];
  if (deletedSeq !== undefined && askResult.seq <= deletedSeq) {
    return state;
  }

  const existingQuestionSeq = state.questionSeqById[questionId] ?? 0;
  const existingDetail = state.detailsById[questionId];
  const existingEntries = existingDetail?.entries ?? [];
  const existingEntryIdx = existingEntries.findIndex((item) => item.id === askResult.entry.id);

  if (askResult.seq < existingQuestionSeq) {
    if (existingDetail !== undefined && existingEntryIdx >= 0) {
      // Intervening stream events already updated this cached entry; keep the newer state intact.
      return state;
    }
    // Intervening stream events arrived while this entry was uncached (so deltas/status were
    // skipped). Seed a placeholder if absent and schedule authoritative `getDetail` calibration.
    const latestQuestion = state.questionsById[questionId] ?? askResult.question;
    const nextEntries =
      existingEntryIdx >= 0 ? existingEntries : [...existingEntries, askResult.entry];
    return {
      ...state,
      streamVersion: state.streamVersion ?? askResult.streamVersion,
      questionsById: {
        ...state.questionsById,
        [questionId]: latestQuestion,
      },
      detailsById: {
        ...state.detailsById,
        [questionId]: {
          question: latestQuestion,
          entries: nextEntries,
        },
      },
      streamingGapQuestionIds: state.streamingGapQuestionIds.includes(questionId)
        ? [...state.streamingGapQuestionIds]
        : [...state.streamingGapQuestionIds, questionId],
    };
  }

  const nextEntries =
    existingEntryIdx >= 0
      ? existingEntries.map((item, idx) => (idx === existingEntryIdx ? askResult.entry : item))
      : [...existingEntries, askResult.entry];

  return {
    ...state,
    streamVersion: state.streamVersion ?? askResult.streamVersion,
    questionsById: {
      ...state.questionsById,
      [questionId]: askResult.question,
    },
    detailsById: {
      ...state.detailsById,
      [questionId]: {
        question: askResult.question,
        entries: nextEntries,
      },
    },
    questionSeqById: {
      ...state.questionSeqById,
      [questionId]: Math.max(existingQuestionSeq, askResult.seq),
    },
  };
}

function upsertTurn(
  turns: ReadonlyArray<InlineQuestionTurnSummary>,
  nextTurn: InlineQuestionTurnSummary,
): ReadonlyArray<InlineQuestionTurnSummary> {
  // F13: Match composite `(turnOrdinal, messageId)` identity so multiple assistant messages in one run stay distinct.
  const idx = turns.findIndex(
    (turn) => turn.turnOrdinal === nextTurn.turnOrdinal && turn.messageId === nextTurn.messageId,
  );
  if (idx < 0) {
    return [...turns, nextTurn].toSorted(
      (a, b) => a.turnOrdinal - b.turnOrdinal || a.messageId.localeCompare(b.messageId),
    );
  }
  return turns.map((turn, i) => (i === idx ? nextTurn : turn));
}

/**
 * Merges a UTF-16 `textOffset` delta idempotently into `currentText`.
 * Returns `gap: true` when `textOffset > currentText.length`, signaling the caller to calibrate
 * via `inlineQuestion.getDetail`.
 */
export function mergeIdempotentTextDelta(
  currentText: string,
  textOffset: number,
  delta: string,
): { readonly text: string; readonly gap: boolean } {
  if (textOffset > currentText.length) {
    return { text: currentText, gap: true };
  }
  if (textOffset === currentText.length) {
    return { text: currentText + delta, gap: false };
  }
  return { text: currentText.slice(0, textOffset) + delta, gap: false };
}

export function applyInlineQuestionStreamEvent(
  state: ThreadInlineQuestionState,
  event: InlineQuestionStreamEvent,
): ThreadInlineQuestionState {
  if (event.type === "resync_required") {
    return {
      ...state,
      streamVersion: event.streamVersion,
      lastAppliedSeq: event.headSeq,
      questionSeqById: {},
      deletedQuestionSeqById: {},
      needsResync: true,
    };
  }

  if (state.streamVersion !== null && event.streamVersion !== state.streamVersion) {
    return {
      ...state,
      streamVersion: event.streamVersion,
      questionSeqById: {},
      deletedQuestionSeqById: {},
      needsResync: true,
    };
  }

  if (event.seq <= state.lastAppliedSeq) {
    return state;
  }

  const base: ThreadInlineQuestionState = {
    ...state,
    streamVersion: event.streamVersion,
    lastAppliedSeq: event.seq,
  };

  switch (event.type) {
    case "question.updated": {
      // F6: Never let an older stream event overwrite a question already refreshed by a newer detail snapshot.
      const existingQuestionSeq = base.questionSeqById[event.question.id] ?? 0;
      if (event.seq <= existingQuestionSeq) {
        return {
          ...base,
          turns: upsertTurn(base.turns, event.turn),
        };
      }
      const existingDetail = base.detailsById[event.question.id];
      const detailMissingEntries =
        existingDetail !== undefined && event.question.totalCount !== existingDetail.entries.length;
      return {
        ...base,
        turns: upsertTurn(base.turns, event.turn),
        questionsById: {
          ...base.questionsById,
          [event.question.id]: event.question,
        },
        questionSeqById: {
          ...base.questionSeqById,
          [event.question.id]: event.seq,
        },
        detailsById:
          existingDetail === undefined
            ? base.detailsById
            : {
                ...base.detailsById,
                [event.question.id]: {
                  ...existingDetail,
                  question: event.question,
                },
              },
        streamingGapQuestionIds:
          detailMissingEntries && !base.streamingGapQuestionIds.includes(event.question.id)
            ? [...base.streamingGapQuestionIds, event.question.id]
            : base.streamingGapQuestionIds,
      };
    }

    case "summary.updated": {
      return {
        ...base,
        turns: upsertTurn(base.turns, event.turn),
      };
    }

    case "entry.status": {
      // F6: Skip stale per-question stream events already superseded by a newer detail snapshot.
      const existingQuestionSeq = base.questionSeqById[event.questionId] ?? 0;
      if (event.seq <= existingQuestionSeq) {
        return base;
      }
      const nextQuestionSeqById = {
        ...base.questionSeqById,
        [event.questionId]: event.seq,
      };
      const existingDetail = base.detailsById[event.questionId];
      if (existingDetail === undefined) {
        return {
          ...base,
          questionSeqById: nextQuestionSeqById,
        };
      }
      const hasEntry = existingDetail.entries.some((entry) => entry.id === event.entryId);
      if (!hasEntry) {
        return {
          ...base,
          questionSeqById: nextQuestionSeqById,
          streamingGapQuestionIds: base.streamingGapQuestionIds.includes(event.questionId)
            ? base.streamingGapQuestionIds
            : [...base.streamingGapQuestionIds, event.questionId],
        };
      }
      return {
        ...base,
        questionSeqById: nextQuestionSeqById,
        detailsById: {
          ...base.detailsById,
          [event.questionId]: {
            ...existingDetail,
            entries: existingDetail.entries.map((entry) =>
              entry.id !== event.entryId
                ? entry
                : {
                    ...entry,
                    status: event.status,
                    // A retry reuses the entry ID and starts its text stream at offset zero.
                    ...(event.status === "queued"
                      ? {
                          assistantText: "",
                          startedAt: null,
                          completedAt: null,
                          errorCode: null,
                          errorMessage: null,
                          omittedContextNotice: null,
                        }
                      : {}),
                    ...(event.errorCode === undefined ? {} : { errorCode: event.errorCode }),
                    ...(event.errorMessage === undefined
                      ? {}
                      : { errorMessage: event.errorMessage }),
                    ...(event.omittedContextNotice === undefined
                      ? {}
                      : { omittedContextNotice: event.omittedContextNotice }),
                  },
            ),
          },
        },
      };
    }

    case "entry.delta": {
      // F6: Skip stale deltas already superseded by a newer detail snapshot.
      const existingQuestionSeq = base.questionSeqById[event.questionId] ?? 0;
      if (event.seq <= existingQuestionSeq) {
        return base;
      }
      const nextQuestionSeqById = {
        ...base.questionSeqById,
        [event.questionId]: event.seq,
      };
      const existingDetail = base.detailsById[event.questionId];
      if (existingDetail === undefined) {
        return {
          ...base,
          questionSeqById: nextQuestionSeqById,
        };
      }
      const targetEntry = existingDetail.entries.find((entry) => entry.id === event.entryId);
      if (targetEntry === undefined) {
        return {
          ...base,
          questionSeqById: nextQuestionSeqById,
          streamingGapQuestionIds: base.streamingGapQuestionIds.includes(event.questionId)
            ? base.streamingGapQuestionIds
            : [...base.streamingGapQuestionIds, event.questionId],
        };
      }
      const merged = mergeIdempotentTextDelta(
        targetEntry.assistantText,
        event.textOffset,
        event.delta,
      );
      if (merged.gap) {
        return {
          ...base,
          questionSeqById: nextQuestionSeqById,
          streamingGapQuestionIds: base.streamingGapQuestionIds.includes(event.questionId)
            ? base.streamingGapQuestionIds
            : [...base.streamingGapQuestionIds, event.questionId],
        };
      }
      return {
        ...base,
        questionSeqById: nextQuestionSeqById,
        detailsById: {
          ...base.detailsById,
          [event.questionId]: {
            ...existingDetail,
            entries: existingDetail.entries.map((entry) =>
              entry.id !== event.entryId
                ? entry
                : {
                    ...entry,
                    status:
                      entry.status === "queued" || entry.status === "running"
                        ? "streaming"
                        : entry.status,
                    assistantText: merged.text,
                  },
            ),
          },
        },
      };
    }

    case "question.deleted": {
      const deletedQuestion = base.questionsById[event.questionId];
      const nextQuestionsById = { ...base.questionsById };
      delete nextQuestionsById[event.questionId];
      const nextDetailsById = { ...base.detailsById };
      delete nextDetailsById[event.questionId];
      // F6: Preserve the deletion sequence so an in-flight detail response cannot resurrect this question.
      const nextQuestionSeqById = {
        ...base.questionSeqById,
        [event.questionId]: Math.max(base.questionSeqById[event.questionId] ?? 0, event.seq),
      };
      const nextDeletedQuestionSeqById = {
        ...base.deletedQuestionSeqById,
        [event.questionId]: Math.max(base.deletedQuestionSeqById[event.questionId] ?? 0, event.seq),
      };

      let nextTurns = base.turns;
      if (event.turn !== null) {
        nextTurns = upsertTurn(base.turns, event.turn);
      } else {
        const remainingQuestions = Object.values(nextQuestionsById);
        nextTurns = base.turns.filter(
          (turn) =>
            (deletedQuestion === undefined ||
              !(
                turn.turnOrdinal === deletedQuestion.turnOrdinal &&
                turn.messageId === deletedQuestion.messageId
              )) &&
            remainingQuestions.some(
              (question) =>
                question.turnOrdinal === turn.turnOrdinal && question.messageId === turn.messageId,
            ),
        );
      }

      return {
        ...base,
        turns: nextTurns,
        questionsById: nextQuestionsById,
        detailsById: nextDetailsById,
        questionSeqById: nextQuestionSeqById,
        deletedQuestionSeqById: nextDeletedQuestionSeqById,
        streamingGapQuestionIds: base.streamingGapQuestionIds.filter(
          (id) => id !== event.questionId,
        ),
      };
    }
  }
}

/**
 * Returns strictly the completed prior entry IDs currently visible to the user on an anchor.
 * Queued, running, streaming, failed, and cancelled entries are excluded so concurrent completions
 * cannot leak into an in-flight follow-up.
 */
export function selectVisiblePriorEntryIds(
  entries: ReadonlyArray<Pick<InlineQuestionEntryView, "id" | "status" | "createdAt">>,
): ReadonlyArray<InlineQuestionEntryId> {
  return entries
    .filter((entry) => entry.status === "completed")
    .toSorted((left, right) => left.createdAt.localeCompare(right.createdAt))
    .map((entry) => entry.id);
}

/**
 * Finds an anchor whose `(messageId, start, end)` matches the user's new selection verbatim so
 * re-asking the exact same span opens the existing thread (preferring visible anchors, while
 * still allowing hidden/resolved anchors to be reopened and restored — F11).
 */
export function findExactMatchingQuestion(
  questionsById: Readonly<Record<string, InlineQuestionAnchorSummary>>,
  selection: {
    readonly messageId: MessageId;
    readonly start: number;
    readonly end: number;
  },
): InlineQuestionAnchorSummary | null {
  let resolvedFallback: InlineQuestionAnchorSummary | null = null;
  for (const question of Object.values(questionsById)) {
    if (
      question.messageId === selection.messageId &&
      question.anchorStart === selection.start &&
      question.anchorEnd === selection.end
    ) {
      if (question.resolvedAt === null) {
        return question;
      }
      resolvedFallback ??= question;
    }
  }
  return resolvedFallback;
}

/**
 * Extracts send-time main-thread cursor + raw Markdown lengths (strictly separate from rendered
 * anchor selection offsets) from the live `EnvironmentThreadState`, including inherited parent
 * replies exposed via `visibleTurnItems` on fork threads (F10).
 */
export function captureClientSnapshotFromThreadState(input: {
  readonly threadState: InlineQuestionClientThreadSnapshotSource | null;
  readonly sourceMessageId: MessageId;
}): {
  readonly clientSnapshot: InlineQuestionClientSnapshot;
  readonly turnOrdinal: typeof NonNegativeInt.Type;
} | null {
  const { threadState, sourceMessageId } = input;
  if (threadState === null || Option.isNone(threadState.data)) return null;
  const projection = threadState.data.value;

  const sourceTurnItem = projection.turnItems.find(
    (item) =>
      item.type === "assistant_message" &&
      (item.messageId === sourceMessageId || item.id === (sourceMessageId as string)),
  );
  const sourceVisibleProjected =
    sourceTurnItem === undefined
      ? projection.visibleTurnItems?.find(
          (projected) =>
            projected.item.type === "assistant_message" &&
            (projected.item.messageId === sourceMessageId ||
              projected.item.id === (sourceMessageId as string)),
        )
      : undefined;
  const sourceMessage = projection.messages.find((msg) => msg.id === sourceMessageId);

  const rawSourceText =
    sourceTurnItem?.type === "assistant_message"
      ? sourceTurnItem.text
      : sourceVisibleProjected?.item.type === "assistant_message"
        ? sourceVisibleProjected.item.text
        : (sourceMessage?.text ?? "");

  // Resolve the turn ordinal of the anchored reply.
  let turnOrdinal = 1;
  const sourceRunId = sourceTurnItem?.runId ?? null;
  if (sourceRunId !== null) {
    const matchedRun = projection.runs.find((run) => run.id === sourceRunId);
    if (matchedRun !== undefined) {
      turnOrdinal = Math.max(1, matchedRun.ordinal);
    }
  } else if (sourceVisibleProjected?.visibility === "inherited") {
    turnOrdinal = 1;
  } else {
    const latestRun = projection.runs
      .filter((run) => run.status !== "rolled_back")
      .toSorted((left, right) => right.ordinal - left.ordinal)[0];
    if (latestRun !== undefined) {
      turnOrdinal = Math.max(1, latestRun.ordinal);
    }
  }

  // Detect any other streaming assistant message at the tail of the main thread.
  const activeStreamingTail = projection.turnItems
    .filter(
      (item): item is Extract<typeof item, { readonly type: "assistant_message" }> =>
        item.type === "assistant_message" && item.streaming && item.messageId !== sourceMessageId,
    )
    .at(-1);

  const clientSnapshot: InlineQuestionClientSnapshot = {
    ...(threadState.eventLogId !== undefined && threadState.eventLogId.trim().length > 0
      ? { eventLogId: TrimmedNonEmptyString.make(threadState.eventLogId) }
      : {}),
    appliedSequence: NonNegativeInt.make(Math.max(0, threadState.sequence)),
    sourceMessageId,
    sourceRawTextEndOffset: NonNegativeInt.make(rawSourceText.length),
    ...(activeStreamingTail === undefined
      ? {}
      : {
          activeStream: {
            itemId: activeStreamingTail.id,
            rawTextEndOffset: NonNegativeInt.make(activeStreamingTail.text.length),
          },
        }),
  };

  return {
    clientSnapshot,
    turnOrdinal: NonNegativeInt.make(turnOrdinal),
  };
}

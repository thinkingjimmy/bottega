/**
 * [INPUT]: Effect Schema and shared identifiers (`baseSchemas.ts`).
 * [OUTPUT]: Shared wire, persistence, and MCP contracts for Bottega Inline Questions (anchor selectors preserving edge whitespace, dual-offset client snapshots, discriminated first/follow-up inputs, stream events, and read-only frozen history queries).
 * [POS]: Bottega Inline Questions contracts exported through `packages/contracts/src/bottega.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import {
  CommandId,
  IsoDateTime,
  MessageId,
  NonBlankString,
  NonNegativeInt,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "./baseSchemas.ts";
import { ProviderDriverKind } from "./providerInstance.ts";

/** Built-in MCP tool name exposed exclusively to read-only inline question runs. */
export const BOTTEGA_INLINE_QUESTION_TOOLS = {
  history: "bottega_inline_question_history",
} as const;

export const InlineQuestionId = TrimmedNonEmptyString.pipe(Schema.brand("InlineQuestionId"));
export type InlineQuestionId = typeof InlineQuestionId.Type;

export const InlineQuestionEntryId = TrimmedNonEmptyString.pipe(
  Schema.brand("InlineQuestionEntryId"),
);
export type InlineQuestionEntryId = typeof InlineQuestionEntryId.Type;

export const InlineQuestionDriverReadiness = Schema.Struct({
  supported: Schema.Boolean,
  tier: Schema.Literals(["read_only_tools", "no_tools", "unsupported"]),
  reason: Schema.optional(Schema.String),
});
export type InlineQuestionDriverReadiness = typeof InlineQuestionDriverReadiness.Type;

export const InlineQuestionAnchorState = Schema.Literals(["anchored", "orphaned"]);
export type InlineQuestionAnchorState = typeof InlineQuestionAnchorState.Type;

export const InlineQuestionEntryStatus = Schema.Literals([
  "queued",
  "running",
  "streaming",
  "completed",
  "failed",
  "cancelled",
]);
export type InlineQuestionEntryStatus = typeof InlineQuestionEntryStatus.Type;

export const InlineQuestionExecutionPath = Schema.Literals([
  "native_fork",
  "portable_context",
  "first_turn_direct",
]);
export type InlineQuestionExecutionPath = typeof InlineQuestionExecutionPath.Type;

/**
 * Selection anchor in normalized rendered-text UTF-16 offsets (see `docs/internals/assistant-citations.md`).
 * Uses `NonBlankString` so leading/trailing whitespace (e.g. `"export "`) is preserved verbatim.
 */
export const InlineQuestionAnchorInput = Schema.Struct({
  messageId: MessageId,
  turnOrdinal: NonNegativeInt,
  text: NonBlankString.check(Schema.isMaxLength(8_000)),
  start: NonNegativeInt,
  end: NonNegativeInt,
  prefix: Schema.String.check(Schema.isMaxLength(256)),
  suffix: Schema.String.check(Schema.isMaxLength(256)),
});
export type InlineQuestionAnchorInput = typeof InlineQuestionAnchorInput.Type;

/** Raw Markdown cursor for another main-thread message still streaming at send time. */
export const InlineQuestionActiveStreamCursor = Schema.Struct({
  itemId: TurnItemId,
  deltaSeq: Schema.optional(NonNegativeInt),
  rawTextEndOffset: NonNegativeInt,
});
export type InlineQuestionActiveStreamCursor = typeof InlineQuestionActiveStreamCursor.Type;

/**
 * Client-observed main-thread state at send time.
 * Separates the main thread event cursor from raw Markdown streaming offsets.
 */
export const InlineQuestionClientSnapshot = Schema.Struct({
  eventLogId: Schema.optional(TrimmedNonEmptyString),
  appliedSequence: NonNegativeInt,
  sourceMessageId: MessageId,
  sourceDeltaSeq: Schema.optional(NonNegativeInt),
  sourceRawTextEndOffset: NonNegativeInt,
  activeStream: Schema.optional(InlineQuestionActiveStreamCursor),
});
export type InlineQuestionClientSnapshot = typeof InlineQuestionClientSnapshot.Type;

/**
 * Discriminated ask input: follow-ups require `visiblePriorEntryIds` (empty array when none are
 * completed yet) so concurrent completions cannot silently leak into an in-flight follow-up.
 */
export const InlineQuestionAskInput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("first"),
    threadId: ThreadId,
    clientRequestId: TrimmedNonEmptyString,
    anchor: InlineQuestionAnchorInput,
    text: TrimmedNonEmptyString.check(Schema.isMaxLength(16_000)),
    clientSnapshot: InlineQuestionClientSnapshot,
  }),
  Schema.Struct({
    kind: Schema.Literal("follow_up"),
    threadId: ThreadId,
    clientRequestId: TrimmedNonEmptyString,
    questionId: InlineQuestionId,
    visiblePriorEntryIds: Schema.Array(InlineQuestionEntryId),
    text: TrimmedNonEmptyString.check(Schema.isMaxLength(16_000)),
    clientSnapshot: InlineQuestionClientSnapshot,
  }),
]);
export type InlineQuestionAskInput = typeof InlineQuestionAskInput.Type;

/** Per-anchor summary shared by `listSummary.questions` and cross-client `question.updated` events. */
export const InlineQuestionAnchorSummary = Schema.Struct({
  id: InlineQuestionId,
  messageId: MessageId,
  turnOrdinal: NonNegativeInt,
  anchorText: NonBlankString,
  anchorStart: NonNegativeInt,
  anchorEnd: NonNegativeInt,
  anchorPrefix: Schema.String,
  anchorSuffix: Schema.String,
  anchorState: InlineQuestionAnchorState,
  totalCount: NonNegativeInt,
  completedCount: NonNegativeInt,
  unreadCount: NonNegativeInt,
  activeGeneratingCount: NonNegativeInt,
  resolvedAt: Schema.NullOr(IsoDateTime),
});
export type InlineQuestionAnchorSummary = typeof InlineQuestionAnchorSummary.Type;

/** Per-turn summary driving the single-column Timeline Minimap independent of bounded history paging. */
export const InlineQuestionTurnSummary = Schema.Struct({
  turnOrdinal: NonNegativeInt,
  messageId: MessageId,
  totalCount: NonNegativeInt,
  completedCount: NonNegativeInt,
  unreadCount: NonNegativeInt,
  activeGeneratingCount: NonNegativeInt,
  openCount: NonNegativeInt,
  latestUnreadQuestionId: Schema.NullOr(InlineQuestionId),
  latestQuestionPreview: Schema.NullOr(Schema.String),
});
export type InlineQuestionTurnSummary = typeof InlineQuestionTurnSummary.Type;

export const InlineQuestionListSummaryResult = Schema.Struct({
  threadId: ThreadId,
  streamVersion: TrimmedNonEmptyString,
  summarySeq: NonNegativeInt,
  turns: Schema.Array(InlineQuestionTurnSummary),
  questions: Schema.Array(InlineQuestionAnchorSummary),
});
export type InlineQuestionListSummaryResult = typeof InlineQuestionListSummaryResult.Type;

export const InlineQuestionSubscribeInput = Schema.Struct({
  threadId: ThreadId,
  streamVersion: Schema.optional(TrimmedNonEmptyString),
  afterSeq: Schema.optional(NonNegativeInt),
});
export type InlineQuestionSubscribeInput = typeof InlineQuestionSubscribeInput.Type;

export const InlineQuestionStreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("resync_required"),
    threadId: ThreadId,
    streamVersion: TrimmedNonEmptyString,
    headSeq: NonNegativeInt,
  }),
  Schema.Struct({
    type: Schema.Literal("question.updated"),
    threadId: ThreadId,
    streamVersion: TrimmedNonEmptyString,
    seq: NonNegativeInt,
    question: InlineQuestionAnchorSummary,
    turn: InlineQuestionTurnSummary,
  }),
  Schema.Struct({
    type: Schema.Literal("summary.updated"),
    threadId: ThreadId,
    streamVersion: TrimmedNonEmptyString,
    seq: NonNegativeInt,
    turn: InlineQuestionTurnSummary,
  }),
  Schema.Struct({
    type: Schema.Literal("entry.status"),
    threadId: ThreadId,
    questionId: InlineQuestionId,
    entryId: InlineQuestionEntryId,
    streamVersion: TrimmedNonEmptyString,
    seq: NonNegativeInt,
    status: InlineQuestionEntryStatus,
    errorCode: Schema.optional(Schema.String),
    errorMessage: Schema.optional(Schema.String),
    omittedContextNotice: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("entry.delta"),
    threadId: ThreadId,
    questionId: InlineQuestionId,
    entryId: InlineQuestionEntryId,
    streamVersion: TrimmedNonEmptyString,
    seq: NonNegativeInt,
    textOffset: NonNegativeInt,
    delta: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("question.deleted"),
    threadId: ThreadId,
    questionId: InlineQuestionId,
    streamVersion: TrimmedNonEmptyString,
    seq: NonNegativeInt,
    turn: Schema.NullOr(InlineQuestionTurnSummary),
  }),
]);
export type InlineQuestionStreamEvent = typeof InlineQuestionStreamEvent.Type;

/**
 * Input for the read-only `bottega_inline_question_history` MCP tool.
 * The server binds `(mainThreadId, entryId)` from the caller's MCP credential; no threadId is accepted.
 */
export const InlineQuestionHistoryInput = Schema.Union([
  Schema.Struct({
    mode: Schema.Literal("search"),
    query: Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(200)),
    limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
    cursor: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    mode: Schema.Literal("turns"),
    fromTurn: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    toTurn: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
    limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
    cursor: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    mode: Schema.Literal("item"),
    itemId: Schema.String.check(Schema.isNonEmpty()),
    textOffset: Schema.optional(NonNegativeInt),
    maxChars: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 200, maximum: 8_000 }))),
  }),
]);
export type InlineQuestionHistoryInput = typeof InlineQuestionHistoryInput.Type;

export const InlineQuestionHistorySnippet = Schema.Struct({
  itemId: Schema.String,
  turnOrdinal: NonNegativeInt,
  role: Schema.Literals(["user", "assistant"]),
  source: Schema.Literals(["inherited_parent", "main_thread"]),
  excerpt: Schema.String,
  totalChars: NonNegativeInt,
  truncated: Schema.Boolean,
});
export type InlineQuestionHistorySnippet = typeof InlineQuestionHistorySnippet.Type;

export const InlineQuestionHistoryResult = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("ok"),
    mode: Schema.Literal("search"),
    matches: Schema.Array(InlineQuestionHistorySnippet),
    nextCursor: Schema.NullOr(Schema.String),
    totalMatches: NonNegativeInt,
  }),
  Schema.Struct({
    status: Schema.Literal("ok"),
    mode: Schema.Literal("turns"),
    items: Schema.Array(InlineQuestionHistorySnippet),
    nextCursor: Schema.NullOr(Schema.String),
    totalTurns: NonNegativeInt,
  }),
  Schema.Struct({
    status: Schema.Literal("ok"),
    mode: Schema.Literal("item"),
    itemId: Schema.String,
    turnOrdinal: NonNegativeInt,
    role: Schema.Literals(["user", "assistant"]),
    source: Schema.Literals(["inherited_parent", "main_thread"]),
    textOffset: NonNegativeInt,
    text: Schema.String,
    totalChars: NonNegativeInt,
    hasMore: Schema.Boolean,
  }),
  Schema.Struct({
    status: Schema.Literal("snapshot_unavailable"),
    missingDescription: Schema.String,
  }),
]);
export type InlineQuestionHistoryResult = typeof InlineQuestionHistoryResult.Type;

export const InlineQuestionRpcErrorCode = Schema.Literals([
  "snapshot_unrecoverable",
  "snapshot_unavailable",
  "driver_unsupported",
  "question_not_found",
  "entry_not_found",
  "thread_not_found",
  "invalid_input",
  "side_chat_failed",
  "internal_error",
]);
export type InlineQuestionRpcErrorCode = typeof InlineQuestionRpcErrorCode.Type;

export class InlineQuestionRpcError extends Schema.TaggedError<InlineQuestionRpcError>()(
  "InlineQuestionRpcError",
  {
    code: InlineQuestionRpcErrorCode,
    message: Schema.String,
    missingDescription: Schema.optional(Schema.String),
  },
) {}

export const InlineQuestionEntryView = Schema.Struct({
  id: InlineQuestionEntryId,
  questionId: InlineQuestionId,
  queueOrder: NonNegativeInt,
  userText: Schema.String,
  assistantText: Schema.String,
  status: InlineQuestionEntryStatus,
  executionPath: Schema.NullOr(InlineQuestionExecutionPath),
  snapshotEventSequence: NonNegativeInt,
  snapshotMainRunOrdinal: NonNegativeInt,
  snapshotPriorEntryIds: Schema.Array(InlineQuestionEntryId),
  snapshotInvalidatedAt: Schema.NullOr(IsoDateTime),
  omittedContextNotice: Schema.NullOr(Schema.String),
  errorCode: Schema.NullOr(Schema.String),
  errorMessage: Schema.NullOr(Schema.String),
  readAt: Schema.NullOr(IsoDateTime),
  createdAt: IsoDateTime,
  startedAt: Schema.NullOr(IsoDateTime),
  completedAt: Schema.NullOr(IsoDateTime),
});
export type InlineQuestionEntryView = typeof InlineQuestionEntryView.Type;

export const InlineQuestionGetDriverReadinessInput = Schema.Struct({
  threadId: ThreadId,
});
export type InlineQuestionGetDriverReadinessInput =
  typeof InlineQuestionGetDriverReadinessInput.Type;

export const InlineQuestionGetDriverReadinessResult = Schema.Struct({
  driver: Schema.NullOr(ProviderDriverKind),
  readiness: InlineQuestionDriverReadiness,
});
export type InlineQuestionGetDriverReadinessResult =
  typeof InlineQuestionGetDriverReadinessResult.Type;

export const InlineQuestionListSummaryInput = Schema.Struct({
  threadId: ThreadId,
});
export type InlineQuestionListSummaryInput = typeof InlineQuestionListSummaryInput.Type;

export const InlineQuestionGetDetailInput = Schema.Struct({
  threadId: ThreadId,
  questionId: InlineQuestionId,
});
export type InlineQuestionGetDetailInput = typeof InlineQuestionGetDetailInput.Type;

export const InlineQuestionGetDetailResult = Schema.Struct({
  streamVersion: TrimmedNonEmptyString,
  summarySeq: NonNegativeInt,
  question: InlineQuestionAnchorSummary,
  entries: Schema.Array(InlineQuestionEntryView),
});
export type InlineQuestionGetDetailResult = typeof InlineQuestionGetDetailResult.Type;

export const InlineQuestionAskResult = Schema.Struct({
  streamVersion: TrimmedNonEmptyString,
  seq: NonNegativeInt,
  question: InlineQuestionAnchorSummary,
  entry: InlineQuestionEntryView,
});
export type InlineQuestionAskResult = typeof InlineQuestionAskResult.Type;

export const InlineQuestionCancelInput = Schema.Struct({
  threadId: ThreadId,
  entryId: InlineQuestionEntryId,
});
export type InlineQuestionCancelInput = typeof InlineQuestionCancelInput.Type;

export const InlineQuestionCancelResult = Schema.Struct({
  streamVersion: TrimmedNonEmptyString,
  seq: NonNegativeInt,
  entry: InlineQuestionEntryView,
});
export type InlineQuestionCancelResult = typeof InlineQuestionCancelResult.Type;

export const InlineQuestionRetryInput = Schema.Struct({
  threadId: ThreadId,
  entryId: InlineQuestionEntryId,
  clientRequestId: TrimmedNonEmptyString,
});
export type InlineQuestionRetryInput = typeof InlineQuestionRetryInput.Type;

export const InlineQuestionRetryResult = Schema.Struct({
  streamVersion: TrimmedNonEmptyString,
  seq: NonNegativeInt,
  entry: InlineQuestionEntryView,
});
export type InlineQuestionRetryResult = typeof InlineQuestionRetryResult.Type;

export const InlineQuestionMarkReadInput = Schema.Struct({
  threadId: ThreadId,
  questionId: InlineQuestionId,
  upToEntryId: InlineQuestionEntryId,
});
export type InlineQuestionMarkReadInput = typeof InlineQuestionMarkReadInput.Type;

export const InlineQuestionMarkReadResult = Schema.Struct({
  questionId: InlineQuestionId,
  unreadCount: NonNegativeInt,
  streamVersion: TrimmedNonEmptyString,
  seq: NonNegativeInt,
});
export type InlineQuestionMarkReadResult = typeof InlineQuestionMarkReadResult.Type;

export const InlineQuestionSetResolvedInput = Schema.Struct({
  threadId: ThreadId,
  questionId: InlineQuestionId,
  resolved: Schema.Boolean,
});
export type InlineQuestionSetResolvedInput = typeof InlineQuestionSetResolvedInput.Type;

export const InlineQuestionSetResolvedResult = Schema.Struct({
  questionId: InlineQuestionId,
  resolvedAt: Schema.NullOr(IsoDateTime),
  streamVersion: TrimmedNonEmptyString,
  seq: NonNegativeInt,
});
export type InlineQuestionSetResolvedResult = typeof InlineQuestionSetResolvedResult.Type;

export const InlineQuestionDeleteInput = Schema.Struct({
  threadId: ThreadId,
  questionId: InlineQuestionId,
});
export type InlineQuestionDeleteInput = typeof InlineQuestionDeleteInput.Type;

export const InlineQuestionDeleteResult = Schema.Struct({
  questionId: InlineQuestionId,
  deletedAt: IsoDateTime,
  streamVersion: TrimmedNonEmptyString,
  seq: NonNegativeInt,
});
export type InlineQuestionDeleteResult = typeof InlineQuestionDeleteResult.Type;

export const InlineQuestionPromoteToSideChatInput = Schema.Struct({
  threadId: ThreadId,
  questionId: InlineQuestionId,
  targetThreadId: ThreadId,
  commandId: CommandId,
});
export type InlineQuestionPromoteToSideChatInput = typeof InlineQuestionPromoteToSideChatInput.Type;

export const InlineQuestionPromoteToSideChatResult = Schema.Struct({
  sideChatThreadId: ThreadId,
  seedDraft: Schema.optional(Schema.String),
});
export type InlineQuestionPromoteToSideChatResult =
  typeof InlineQuestionPromoteToSideChatResult.Type;

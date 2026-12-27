/**
 * [INPUT]: Host SQLite `SqlClient`, Bottega inline question contracts (`bottegaInlineQuestions.ts`), and `ModelSelection`.
 * [OUTPUT]: Effect service `InlineQuestionStore` managing transactional persistence, idempotent first/follow-up creation with strict `visiblePriorEntryIds` boundaries, summary aggregation, rollback invalidation, cascade deletion, and restart recovery.
 * [POS]: Persistence layer for Bottega Inline Questions (`bottega_inline_questions`, `bottega_inline_question_entries`, `bottega_inline_question_thread_cursors`).
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  IsoDateTime,
  MessageId,
  NonBlankString,
  NonNegativeInt,
  ProviderTurnId,
  ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts/baseSchemas";
import {
  type InlineQuestionAnchorInput,
  type InlineQuestionAnchorState,
  type InlineQuestionAnchorSummary,
  InlineQuestionEntryId,
  type InlineQuestionEntryStatus,
  type InlineQuestionExecutionPath,
  InlineQuestionId,
  type InlineQuestionListSummaryResult,
  type InlineQuestionTurnSummary,
} from "@t3tools/contracts/bottega";
import { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

export class InlineQuestionStoreError extends Schema.TaggedError<InlineQuestionStoreError>()(
  "InlineQuestionStoreError",
  {
    operation: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Inline question persistence failed during ${this.operation}.`;
  }
}

export class InlineQuestionNotFoundError extends Schema.TaggedError<InlineQuestionNotFoundError>()(
  "InlineQuestionNotFoundError",
  {
    mainThreadId: ThreadId,
    questionId: InlineQuestionId,
  },
) {
  override get message(): string {
    return `Inline question ${this.questionId} was not found on thread ${this.mainThreadId}.`;
  }
}

export class InlineQuestionEntryNotFoundError extends Schema.TaggedError<InlineQuestionEntryNotFoundError>()(
  "InlineQuestionEntryNotFoundError",
  {
    mainThreadId: Schema.optional(ThreadId),
    entryId: InlineQuestionEntryId,
  },
) {
  override get message(): string {
    return `Inline question entry ${this.entryId} was not found.`;
  }
}

export interface InlineQuestionStreamingItemSnapshot {
  readonly rawText: string;
  readonly rawTextOffset: number;
}

export interface InlineQuestionRecord {
  readonly id: InlineQuestionId;
  readonly mainThreadId: ThreadId;
  readonly messageId: MessageId;
  readonly turnOrdinal: number;
  readonly anchorVersion: number;
  readonly anchorText: string;
  readonly anchorStart: number;
  readonly anchorEnd: number;
  readonly anchorPrefix: string;
  readonly anchorSuffix: string;
  readonly anchorState: InlineQuestionAnchorState;
  readonly providerInstanceId: ProviderInstanceId;
  readonly modelSelection: ModelSelection;
  readonly unreadCount: number;
  readonly resolvedAt: IsoDateTime | null;
  readonly invalidatedByRollbackAt: IsoDateTime | null;
  readonly deletedAt: IsoDateTime | null;
  readonly createdAt: IsoDateTime;
  readonly updatedAt: IsoDateTime;
}

export interface InlineQuestionEntryRecord {
  readonly id: InlineQuestionEntryId;
  readonly questionId: InlineQuestionId;
  readonly mainThreadId: ThreadId;
  readonly clientRequestId: string;
  readonly queueOrder: number;
  readonly userText: string;
  readonly assistantText: string;
  readonly status: InlineQuestionEntryStatus;
  readonly executionPath: InlineQuestionExecutionPath | null;
  readonly snapshotEventLogId: string | null;
  readonly snapshotEventSequence: number;
  readonly snapshotMainRunOrdinal: number;
  readonly snapshotMainRunId: string | null;
  readonly snapshotNativeForkTurnId: ProviderTurnId | null;
  readonly snapshotMainItemOrdinal: number;
  readonly snapshotSourceMessageId: MessageId;
  readonly snapshotSourceDeltaSeq: number | null;
  readonly snapshotSourceRawOffset: number;
  readonly snapshotSourceText: string | null;
  readonly snapshotStreamingItems: Readonly<
    Record<string, InlineQuestionStreamingItemSnapshot>
  > | null;
  readonly snapshotLegacyMessageIds: ReadonlyArray<MessageId> | null;
  readonly snapshotPriorEntryIds: ReadonlyArray<InlineQuestionEntryId>;
  readonly snapshotInvalidatedAt: IsoDateTime | null;
  readonly omittedContextNotice: string | null;
  readonly ephemeralThreadId: ThreadId | null;
  readonly providerRunId: string | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly readAt: IsoDateTime | null;
  readonly createdAt: IsoDateTime;
  readonly startedAt: IsoDateTime | null;
  readonly completedAt: IsoDateTime | null;
}

export interface FrozenEntrySnapshotFields {
  readonly snapshotEventLogId: string | null;
  readonly snapshotEventSequence: number;
  readonly snapshotMainRunOrdinal: number;
  readonly snapshotMainRunId: string | null;
  readonly snapshotNativeForkTurnId: ProviderTurnId | null;
  readonly snapshotMainItemOrdinal: number;
  readonly snapshotSourceMessageId: MessageId;
  readonly snapshotSourceDeltaSeq: number | null;
  readonly snapshotSourceRawOffset: number;
  readonly snapshotSourceText: string | null;
  readonly snapshotStreamingItems: Readonly<
    Record<string, InlineQuestionStreamingItemSnapshot>
  > | null;
  readonly snapshotLegacyMessageIds?: ReadonlyArray<MessageId> | null;
}

interface QuestionRow {
  readonly id: string;
  readonly main_thread_id: string;
  readonly message_id: string;
  readonly turn_ordinal: number;
  readonly anchor_version: number;
  readonly anchor_text: string;
  readonly anchor_start: number;
  readonly anchor_end: number;
  readonly anchor_prefix: string;
  readonly anchor_suffix: string;
  readonly anchor_state: InlineQuestionAnchorState;
  readonly provider_instance_id: string;
  readonly model_selection_json: string;
  readonly unread_count: number;
  readonly resolved_at: string | null;
  readonly invalidated_by_rollback_at: string | null;
  readonly deleted_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface EntryRow {
  readonly id: string;
  readonly question_id: string;
  readonly main_thread_id: string;
  readonly client_request_id: string;
  readonly queue_order: number;
  readonly user_text: string;
  readonly assistant_text: string;
  readonly status: InlineQuestionEntryStatus;
  readonly execution_path: InlineQuestionExecutionPath | null;
  readonly snapshot_event_log_id: string | null;
  readonly snapshot_event_sequence: number;
  readonly snapshot_main_run_ordinal: number;
  readonly snapshot_main_run_id: string | null;
  readonly snapshot_native_fork_turn_id: string | null;
  readonly snapshot_main_item_ordinal: number;
  readonly snapshot_source_message_id: string;
  readonly snapshot_source_delta_seq: number | null;
  readonly snapshot_source_raw_offset: number;
  readonly snapshot_source_text: string | null;
  readonly snapshot_streaming_items_json: string | null;
  readonly snapshot_legacy_message_ids_json: string | null;
  readonly snapshot_prior_entry_ids_json: string;
  readonly snapshot_invalidated_at: string | null;
  readonly omitted_context_notice: string | null;
  readonly ephemeral_thread_id: string | null;
  readonly provider_run_id: string | null;
  readonly error_code: string | null;
  readonly error_message: string | null;
  readonly read_at: string | null;
  readonly created_at: string;
  readonly started_at: string | null;
  readonly completed_at: string | null;
}

const StreamingItemsMapSchema = Schema.Record(
  Schema.String,
  Schema.Struct({
    rawText: Schema.String,
    rawTextOffset: NonNegativeInt,
  }),
);
const decodeModelSelection = Schema.decodeUnknownSync(Schema.fromJsonString(ModelSelection));
const encodeModelSelection = Schema.encodeSync(Schema.fromJsonString(ModelSelection));
const decodeStreamingItems = Schema.decodeUnknownSync(
  Schema.fromJsonString(StreamingItemsMapSchema),
);
const encodeStreamingItems = Schema.encodeSync(Schema.fromJsonString(StreamingItemsMapSchema));
const decodePriorEntryIds = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Array(InlineQuestionEntryId)),
);
const encodePriorEntryIds = Schema.encodeSync(
  Schema.fromJsonString(Schema.Array(InlineQuestionEntryId)),
);
const decodeLegacyMessageIds = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Array(MessageId)),
);
const encodeLegacyMessageIds = Schema.encodeSync(Schema.fromJsonString(Schema.Array(MessageId)));

const mapQuestionRow = (row: QuestionRow): InlineQuestionRecord => ({
  id: InlineQuestionId.make(row.id),
  mainThreadId: ThreadId.make(row.main_thread_id),
  messageId: MessageId.make(row.message_id),
  turnOrdinal: row.turn_ordinal,
  anchorVersion: row.anchor_version,
  anchorText: row.anchor_text,
  anchorStart: row.anchor_start,
  anchorEnd: row.anchor_end,
  anchorPrefix: row.anchor_prefix,
  anchorSuffix: row.anchor_suffix,
  anchorState: row.anchor_state,
  providerInstanceId: ProviderInstanceId.make(row.provider_instance_id),
  modelSelection: decodeModelSelection(row.model_selection_json),
  unreadCount: row.unread_count,
  resolvedAt: row.resolved_at === null ? null : IsoDateTime.make(row.resolved_at),
  invalidatedByRollbackAt:
    row.invalidated_by_rollback_at === null
      ? null
      : IsoDateTime.make(row.invalidated_by_rollback_at),
  deletedAt: row.deleted_at === null ? null : IsoDateTime.make(row.deleted_at),
  createdAt: IsoDateTime.make(row.created_at),
  updatedAt: IsoDateTime.make(row.updated_at),
});

const mapEntryRow = (row: EntryRow): InlineQuestionEntryRecord => ({
  id: InlineQuestionEntryId.make(row.id),
  questionId: InlineQuestionId.make(row.question_id),
  mainThreadId: ThreadId.make(row.main_thread_id),
  clientRequestId: row.client_request_id,
  queueOrder: row.queue_order,
  userText: row.user_text,
  assistantText: row.assistant_text,
  status: row.status,
  executionPath: row.execution_path,
  snapshotEventLogId: row.snapshot_event_log_id,
  snapshotEventSequence: row.snapshot_event_sequence,
  snapshotMainRunOrdinal: row.snapshot_main_run_ordinal,
  snapshotMainRunId: row.snapshot_main_run_id,
  snapshotNativeForkTurnId:
    row.snapshot_native_fork_turn_id === null
      ? null
      : ProviderTurnId.make(row.snapshot_native_fork_turn_id),
  snapshotMainItemOrdinal: row.snapshot_main_item_ordinal,
  snapshotSourceMessageId: MessageId.make(row.snapshot_source_message_id),
  snapshotSourceDeltaSeq: row.snapshot_source_delta_seq,
  snapshotSourceRawOffset: row.snapshot_source_raw_offset,
  snapshotSourceText: row.snapshot_source_text,
  snapshotStreamingItems:
    row.snapshot_streaming_items_json === null
      ? null
      : decodeStreamingItems(row.snapshot_streaming_items_json),
  snapshotLegacyMessageIds:
    row.snapshot_legacy_message_ids_json === null
      ? null
      : decodeLegacyMessageIds(row.snapshot_legacy_message_ids_json),
  snapshotPriorEntryIds: decodePriorEntryIds(row.snapshot_prior_entry_ids_json),
  snapshotInvalidatedAt:
    row.snapshot_invalidated_at === null ? null : IsoDateTime.make(row.snapshot_invalidated_at),
  omittedContextNotice: row.omitted_context_notice,
  ephemeralThreadId:
    row.ephemeral_thread_id === null ? null : ThreadId.make(row.ephemeral_thread_id),
  providerRunId: row.provider_run_id,
  errorCode: row.error_code,
  errorMessage: row.error_message,
  readAt: row.read_at === null ? null : IsoDateTime.make(row.read_at),
  createdAt: IsoDateTime.make(row.created_at),
  startedAt: row.started_at === null ? null : IsoDateTime.make(row.started_at),
  completedAt: row.completed_at === null ? null : IsoDateTime.make(row.completed_at),
});

const ACTIVE_GENERATING_STATUSES = new Set<InlineQuestionEntryStatus>([
  "queued",
  "running",
  "streaming",
]);

export class InlineQuestionStore extends Context.Service<
  InlineQuestionStore,
  {
    readonly createFirstQuestionAndEntry: (input: {
      readonly questionId: InlineQuestionId;
      readonly entryId: InlineQuestionEntryId;
      readonly mainThreadId: ThreadId;
      readonly clientRequestId: string;
      readonly anchor: InlineQuestionAnchorInput;
      readonly userText: string;
      readonly providerInstanceId: ProviderInstanceId;
      readonly modelSelection: ModelSelection;
      readonly snapshot: FrozenEntrySnapshotFields;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      {
        readonly question: InlineQuestionRecord;
        readonly entry: InlineQuestionEntryRecord;
        readonly deduplicated: boolean;
      },
      InlineQuestionStoreError
    >;

    readonly createFollowUpEntry: (input: {
      readonly entryId: InlineQuestionEntryId;
      readonly mainThreadId: ThreadId;
      readonly questionId: InlineQuestionId;
      readonly clientRequestId: string;
      readonly userText: string;
      /** Mandatory client-declared completed entry IDs visible at send time. */
      readonly visiblePriorEntryIds: ReadonlyArray<InlineQuestionEntryId>;
      readonly snapshot: FrozenEntrySnapshotFields;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      {
        readonly question: InlineQuestionRecord;
        readonly entry: InlineQuestionEntryRecord;
        readonly deduplicated: boolean;
      },
      InlineQuestionNotFoundError | InlineQuestionStoreError
    >;

    readonly getQuestion: (input: {
      readonly mainThreadId: ThreadId;
      readonly questionId: InlineQuestionId;
    }) => Effect.Effect<
      InlineQuestionRecord,
      InlineQuestionNotFoundError | InlineQuestionStoreError
    >;

    readonly getEntry: (input: {
      readonly mainThreadId: ThreadId;
      readonly entryId: InlineQuestionEntryId;
    }) => Effect.Effect<
      InlineQuestionEntryRecord,
      InlineQuestionEntryNotFoundError | InlineQuestionStoreError
    >;

    readonly listEntriesForQuestion: (input: {
      readonly mainThreadId: ThreadId;
      readonly questionId: InlineQuestionId;
      readonly onlyEntryIds?: ReadonlyArray<InlineQuestionEntryId>;
    }) => Effect.Effect<ReadonlyArray<InlineQuestionEntryRecord>, InlineQuestionStoreError>;

    readonly listSummaryForThread: (input: {
      readonly mainThreadId: ThreadId;
      readonly streamVersion: string;
    }) => Effect.Effect<InlineQuestionListSummaryResult, InlineQuestionStoreError>;

    readonly updateEntryState: (input: {
      readonly entryId: InlineQuestionEntryId;
      readonly mainThreadId: ThreadId;
      readonly status: InlineQuestionEntryStatus;
      readonly executionPath?: InlineQuestionExecutionPath | null;
      readonly assistantText?: string;
      readonly omittedContextNotice?: string | null;
      readonly ephemeralThreadId?: ThreadId | null;
      readonly providerRunId?: string | null;
      readonly errorCode?: string | null;
      readonly errorMessage?: string | null;
      readonly markUnreadOnComplete?: boolean;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      InlineQuestionEntryRecord,
      InlineQuestionEntryNotFoundError | InlineQuestionStoreError
    >;

    readonly markRead: (input: {
      readonly mainThreadId: ThreadId;
      readonly questionId: InlineQuestionId;
      readonly upToEntryId: InlineQuestionEntryId;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      InlineQuestionRecord,
      InlineQuestionNotFoundError | InlineQuestionStoreError
    >;

    readonly setResolved: (input: {
      readonly mainThreadId: ThreadId;
      readonly questionId: InlineQuestionId;
      readonly resolved: boolean;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      InlineQuestionRecord,
      InlineQuestionNotFoundError | InlineQuestionStoreError
    >;

    readonly softDeleteQuestion: (input: {
      readonly mainThreadId: ThreadId;
      readonly questionId: InlineQuestionId;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      {
        readonly question: InlineQuestionRecord;
        readonly cancelledEntryIds: ReadonlyArray<InlineQuestionEntryId>;
      },
      InlineQuestionNotFoundError | InlineQuestionStoreError
    >;

    readonly cancelActiveEntriesForThread: (input: {
      readonly mainThreadId: ThreadId;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      {
        readonly cancelledEntries: ReadonlyArray<{
          readonly entryId: InlineQuestionEntryId;
          readonly questionId: InlineQuestionId;
        }>;
      },
      InlineQuestionStoreError
    >;

    /** Atomically cancels an entry only if it is still active and has not been invalidated by rollback (F8). */
    readonly cancelEntryIfActive: (input: {
      readonly mainThreadId: ThreadId;
      readonly entryId: InlineQuestionEntryId;
      readonly assistantText: string;
      readonly now: IsoDateTime;
    }) => Effect.Effect<boolean, InlineQuestionStoreError>;

    readonly markRollbackInvalidated: (input: {
      readonly mainThreadId: ThreadId;
      readonly rolledBackToRunOrdinal: number;
      readonly now: IsoDateTime;
    }) => Effect.Effect<
      {
        readonly invalidatedQuestionIds: ReadonlyArray<InlineQuestionId>;
        readonly invalidatedEntryIds: ReadonlyArray<InlineQuestionEntryId>;
      },
      InlineQuestionStoreError
    >;

    readonly deleteAllForMainThread: (
      mainThreadId: ThreadId,
    ) => Effect.Effect<void, InlineQuestionStoreError>;

    readonly recoverInFlightOnStartup: (now: IsoDateTime) => Effect.Effect<
      {
        readonly failedEntryIds: ReadonlyArray<InlineQuestionEntryId>;
        readonly requeuedEntryIds: ReadonlyArray<InlineQuestionEntryId>;
        readonly requeuedEntries: ReadonlyArray<{
          readonly mainThreadId: ThreadId;
          readonly entryId: InlineQuestionEntryId;
        }>;
      },
      InlineQuestionStoreError
    >;

    readonly advanceThreadEventSeq: (input: {
      readonly mainThreadId: ThreadId;
      readonly now: IsoDateTime;
    }) => Effect.Effect<number, InlineQuestionStoreError>;
  }
>()("bottega/bottega/inlineQuestions/InlineQuestionStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const isNotFound = Schema.is(InlineQuestionNotFoundError);
  const isEntryNotFound = Schema.is(InlineQuestionEntryNotFoundError);
  const isStoreError = Schema.is(InlineQuestionStoreError);

  const mapSqlError = (operation: string) => (cause: unknown) =>
    isNotFound(cause) || isEntryNotFound(cause) || isStoreError(cause)
      ? cause
      : new InlineQuestionStoreError({ operation, cause });

  const selectQuestionRow = (mainThreadId: ThreadId, questionId: InlineQuestionId) =>
    sql<QuestionRow>`
      SELECT * FROM bottega_inline_questions
      WHERE id = ${questionId} AND main_thread_id = ${mainThreadId}
      LIMIT 1
    `.pipe(Effect.map((rows) => rows[0]));

  const selectEntryRow = (mainThreadId: ThreadId, entryId: InlineQuestionEntryId) =>
    sql<EntryRow>`
      SELECT * FROM bottega_inline_question_entries
      WHERE id = ${entryId} AND main_thread_id = ${mainThreadId}
      LIMIT 1
    `.pipe(Effect.map((rows) => rows[0]));

  const selectByClientRequestId = (mainThreadId: ThreadId, clientRequestId: string) =>
    sql<EntryRow>`
      SELECT * FROM bottega_inline_question_entries
      WHERE main_thread_id = ${mainThreadId} AND client_request_id = ${clientRequestId}
      LIMIT 1
    `.pipe(Effect.map((rows) => rows[0]));

  const nextQueueOrder = (mainThreadId: ThreadId) =>
    sql<{ readonly next_order: number }>`
      SELECT COALESCE(MAX(queue_order), 0) + 1 AS next_order
      FROM bottega_inline_question_entries
      WHERE main_thread_id = ${mainThreadId}
    `.pipe(Effect.map((rows) => rows[0]?.next_order ?? 1));

  const createFirstQuestionAndEntry: InlineQuestionStore["Service"]["createFirstQuestionAndEntry"] =
    Effect.fn("InlineQuestionStore.createFirstQuestionAndEntry")(function* (input) {
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const existingEntry = yield* selectByClientRequestId(
              input.mainThreadId,
              input.clientRequestId,
            );
            if (existingEntry !== undefined) {
              const existingQuestion = yield* selectQuestionRow(
                input.mainThreadId,
                InlineQuestionId.make(existingEntry.question_id),
              );
              if (existingQuestion === undefined) {
                return yield* new InlineQuestionStoreError({
                  operation: "createFirstQuestionAndEntry.idempotentLookup",
                  cause: "Entry exists without parent inline question row.",
                });
              }
              return {
                question: mapQuestionRow(existingQuestion),
                entry: mapEntryRow(existingEntry),
                deduplicated: true,
              };
            }

            const queueOrder = yield* nextQueueOrder(input.mainThreadId);
            const modelSelectionJson = encodeModelSelection(input.modelSelection);
            const streamingItemsJson =
              input.snapshot.snapshotStreamingItems === null
                ? null
                : encodeStreamingItems(input.snapshot.snapshotStreamingItems);

            yield* sql`
              INSERT INTO bottega_inline_questions (
                id, main_thread_id, message_id, turn_ordinal, anchor_version,
                anchor_text, anchor_start, anchor_end, anchor_prefix, anchor_suffix,
                anchor_state, provider_instance_id, model_selection_json,
                unread_count, resolved_at, invalidated_by_rollback_at, deleted_at,
                created_at, updated_at
              ) VALUES (
                ${input.questionId}, ${input.mainThreadId}, ${input.anchor.messageId},
                ${input.anchor.turnOrdinal}, 1,
                ${input.anchor.text}, ${input.anchor.start}, ${input.anchor.end},
                ${input.anchor.prefix}, ${input.anchor.suffix},
                'anchored', ${input.providerInstanceId}, ${modelSelectionJson},
                0, NULL, NULL, NULL,
                ${input.now}, ${input.now}
              )
            `;

            const legacyMessageIdsJson =
              input.snapshot.snapshotLegacyMessageIds === undefined ||
              input.snapshot.snapshotLegacyMessageIds === null
                ? null
                : encodeLegacyMessageIds(input.snapshot.snapshotLegacyMessageIds);

            yield* sql`
              INSERT INTO bottega_inline_question_entries (
                id, question_id, main_thread_id, client_request_id, queue_order,
                user_text, assistant_text, status, execution_path,
                snapshot_event_log_id, snapshot_event_sequence,
                snapshot_main_run_ordinal, snapshot_main_run_id,
                snapshot_native_fork_turn_id, snapshot_main_item_ordinal,
                snapshot_source_message_id, snapshot_source_delta_seq,
                snapshot_source_raw_offset, snapshot_source_text,
                snapshot_streaming_items_json, snapshot_legacy_message_ids_json,
                snapshot_prior_entry_ids_json,
                snapshot_invalidated_at, omitted_context_notice,
                ephemeral_thread_id, provider_run_id, error_code, error_message,
                read_at, created_at, started_at, completed_at
              ) VALUES (
                ${input.entryId}, ${input.questionId}, ${input.mainThreadId},
                ${input.clientRequestId}, ${queueOrder},
                ${input.userText}, '', 'queued', NULL,
                ${input.snapshot.snapshotEventLogId}, ${input.snapshot.snapshotEventSequence},
                ${input.snapshot.snapshotMainRunOrdinal}, ${input.snapshot.snapshotMainRunId},
                ${input.snapshot.snapshotNativeForkTurnId ?? null},
                ${input.snapshot.snapshotMainItemOrdinal},
                ${input.snapshot.snapshotSourceMessageId}, ${input.snapshot.snapshotSourceDeltaSeq},
                ${input.snapshot.snapshotSourceRawOffset}, ${input.snapshot.snapshotSourceText},
                ${streamingItemsJson}, ${legacyMessageIdsJson}, '[]',
                NULL, NULL,
                NULL, NULL, NULL, NULL,
                NULL, ${input.now}, NULL, NULL
              )
            `;

            const questionRow = yield* selectQuestionRow(input.mainThreadId, input.questionId);
            const entryRow = yield* selectEntryRow(input.mainThreadId, input.entryId);
            if (questionRow === undefined || entryRow === undefined) {
              return yield* new InlineQuestionStoreError({
                operation: "createFirstQuestionAndEntry.readBack",
                cause: "Inserted inline question or entry could not be read back.",
              });
            }
            return {
              question: mapQuestionRow(questionRow),
              entry: mapEntryRow(entryRow),
              deduplicated: false,
            };
          }),
        )
        .pipe(
          Effect.mapError(
            mapSqlError("createFirstQuestionAndEntry") as (
              cause: unknown,
            ) => InlineQuestionStoreError,
          ),
        );
    });

  const createFollowUpEntry: InlineQuestionStore["Service"]["createFollowUpEntry"] = Effect.fn(
    "InlineQuestionStore.createFollowUpEntry",
  )(function* (input) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const existingEntry = yield* selectByClientRequestId(
            input.mainThreadId,
            input.clientRequestId,
          );
          if (existingEntry !== undefined) {
            const existingQuestion = yield* selectQuestionRow(
              input.mainThreadId,
              InlineQuestionId.make(existingEntry.question_id),
            );
            if (existingQuestion === undefined) {
              return yield* new InlineQuestionNotFoundError({
                mainThreadId: input.mainThreadId,
                questionId: input.questionId,
              });
            }
            return {
              question: mapQuestionRow(existingQuestion),
              entry: mapEntryRow(existingEntry),
              deduplicated: true,
            };
          }

          const questionRow = yield* selectQuestionRow(input.mainThreadId, input.questionId);
          if (
            questionRow === undefined ||
            questionRow.deleted_at !== null ||
            questionRow.invalidated_by_rollback_at !== null
          ) {
            return yield* new InlineQuestionNotFoundError({
              mainThreadId: input.mainThreadId,
              questionId: input.questionId,
            });
          }

          // Strict intersection: only completed entries on this question that the client explicitly
          // observed at send time are frozen into `snapshot_prior_entry_ids_json`.
          const allowedSet = new Set<string>(input.visiblePriorEntryIds);
          const completedRows =
            allowedSet.size === 0
              ? []
              : yield* sql<{ readonly id: string }>`
                  SELECT id FROM bottega_inline_question_entries
                  WHERE question_id = ${input.questionId}
                    AND main_thread_id = ${input.mainThreadId}
                    AND status = 'completed'
                  ORDER BY created_at ASC, queue_order ASC
                `;
          const frozenPriorIds = completedRows
            .filter((row) => allowedSet.has(row.id))
            .map((row) => InlineQuestionEntryId.make(row.id));

          const queueOrder = yield* nextQueueOrder(input.mainThreadId);
          const streamingItemsJson =
            input.snapshot.snapshotStreamingItems === null
              ? null
              : encodeStreamingItems(input.snapshot.snapshotStreamingItems);
          const legacyMessageIdsJson =
            input.snapshot.snapshotLegacyMessageIds === undefined ||
            input.snapshot.snapshotLegacyMessageIds === null
              ? null
              : encodeLegacyMessageIds(input.snapshot.snapshotLegacyMessageIds);

          yield* sql`
            INSERT INTO bottega_inline_question_entries (
              id, question_id, main_thread_id, client_request_id, queue_order,
              user_text, assistant_text, status, execution_path,
              snapshot_event_log_id, snapshot_event_sequence,
              snapshot_main_run_ordinal, snapshot_main_run_id,
              snapshot_native_fork_turn_id, snapshot_main_item_ordinal,
              snapshot_source_message_id, snapshot_source_delta_seq,
              snapshot_source_raw_offset, snapshot_source_text,
              snapshot_streaming_items_json, snapshot_legacy_message_ids_json,
              snapshot_prior_entry_ids_json,
              snapshot_invalidated_at, omitted_context_notice,
              ephemeral_thread_id, provider_run_id, error_code, error_message,
              read_at, created_at, started_at, completed_at
            ) VALUES (
              ${input.entryId}, ${input.questionId}, ${input.mainThreadId},
              ${input.clientRequestId}, ${queueOrder},
              ${input.userText}, '', 'queued', NULL,
              ${input.snapshot.snapshotEventLogId}, ${input.snapshot.snapshotEventSequence},
              ${input.snapshot.snapshotMainRunOrdinal}, ${input.snapshot.snapshotMainRunId},
              ${input.snapshot.snapshotNativeForkTurnId ?? null},
              ${input.snapshot.snapshotMainItemOrdinal},
              ${input.snapshot.snapshotSourceMessageId}, ${input.snapshot.snapshotSourceDeltaSeq},
              ${input.snapshot.snapshotSourceRawOffset}, ${input.snapshot.snapshotSourceText},
              ${streamingItemsJson}, ${legacyMessageIdsJson}, ${encodePriorEntryIds(frozenPriorIds)},
              NULL, NULL,
              NULL, NULL, NULL, NULL,
              NULL, ${input.now}, NULL, NULL
            )
          `;

          yield* sql`
            UPDATE bottega_inline_questions
            SET updated_at = ${input.now}
            WHERE id = ${input.questionId} AND main_thread_id = ${input.mainThreadId}
          `;

          const updatedQuestion = yield* selectQuestionRow(input.mainThreadId, input.questionId);
          const entryRow = yield* selectEntryRow(input.mainThreadId, input.entryId);
          if (updatedQuestion === undefined || entryRow === undefined) {
            return yield* new InlineQuestionStoreError({
              operation: "createFollowUpEntry.readBack",
              cause: "Inserted follow-up entry could not be read back.",
            });
          }
          return {
            question: mapQuestionRow(updatedQuestion),
            entry: mapEntryRow(entryRow),
            deduplicated: false,
          };
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isNotFound(cause)
            ? cause
            : isStoreError(cause)
              ? cause
              : new InlineQuestionStoreError({ operation: "createFollowUpEntry", cause }),
        ),
      );
  });

  const getQuestion: InlineQuestionStore["Service"]["getQuestion"] = Effect.fn(
    "InlineQuestionStore.getQuestion",
  )(function* ({ mainThreadId, questionId }) {
    const row = yield* selectQuestionRow(mainThreadId, questionId).pipe(
      Effect.mapError((cause) => new InlineQuestionStoreError({ operation: "getQuestion", cause })),
    );
    if (row === undefined || row.deleted_at !== null) {
      return yield* new InlineQuestionNotFoundError({ mainThreadId, questionId });
    }
    return mapQuestionRow(row);
  });

  const getEntry: InlineQuestionStore["Service"]["getEntry"] = Effect.fn(
    "InlineQuestionStore.getEntry",
  )(function* ({ mainThreadId, entryId }) {
    const row = yield* selectEntryRow(mainThreadId, entryId).pipe(
      Effect.mapError((cause) => new InlineQuestionStoreError({ operation: "getEntry", cause })),
    );
    if (row === undefined) {
      return yield* new InlineQuestionEntryNotFoundError({ mainThreadId, entryId });
    }
    return mapEntryRow(row);
  });

  const listEntriesForQuestion: InlineQuestionStore["Service"]["listEntriesForQuestion"] =
    Effect.fn("InlineQuestionStore.listEntriesForQuestion")(function* ({
      mainThreadId,
      questionId,
      onlyEntryIds,
    }) {
      if (onlyEntryIds !== undefined && onlyEntryIds.length === 0) {
        return [];
      }
      const rows = yield* sql<EntryRow>`
        SELECT * FROM bottega_inline_question_entries
        WHERE main_thread_id = ${mainThreadId}
          AND question_id = ${questionId}
          ${onlyEntryIds === undefined ? sql`` : sql`AND id IN ${sql.in(onlyEntryIds)}`}
        ORDER BY created_at ASC, queue_order ASC
      `.pipe(
        Effect.mapError(
          (cause) => new InlineQuestionStoreError({ operation: "listEntriesForQuestion", cause }),
        ),
      );
      return rows.map(mapEntryRow);
    });

  const listSummaryForThread: InlineQuestionStore["Service"]["listSummaryForThread"] = Effect.fn(
    "InlineQuestionStore.listSummaryForThread",
  )(function* ({ mainThreadId, streamVersion }) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const cursorRows = yield* sql<{ readonly last_event_seq: number }>`
            SELECT last_event_seq FROM bottega_inline_question_thread_cursors
            WHERE main_thread_id = ${mainThreadId}
            LIMIT 1
          `;
          const summarySeq = NonNegativeInt.make(cursorRows[0]?.last_event_seq ?? 0);

          const questionRows = yield* sql<QuestionRow>`
            SELECT * FROM bottega_inline_questions
            WHERE main_thread_id = ${mainThreadId}
              AND deleted_at IS NULL
              AND invalidated_by_rollback_at IS NULL
            ORDER BY turn_ordinal ASC, created_at ASC
          `;
          if (questionRows.length === 0) {
            return {
              threadId: mainThreadId,
              streamVersion: TrimmedNonEmptyString.make(streamVersion),
              summarySeq,
              turns: [],
              questions: [],
            };
          }

          const questionIds = questionRows.map((row) => row.id);
          const entryRows = yield* sql<EntryRow>`
            SELECT * FROM bottega_inline_question_entries
            WHERE main_thread_id = ${mainThreadId}
              AND question_id IN ${sql.in(questionIds)}
            ORDER BY created_at ASC, queue_order ASC
          `;

          const entriesByQuestion = new Map<string, EntryRow[]>();
          for (const entry of entryRows) {
            const list = entriesByQuestion.get(entry.question_id);
            if (list) list.push(entry);
            else entriesByQuestion.set(entry.question_id, [entry]);
          }

          const questions: InlineQuestionAnchorSummary[] = [];
          const turnsByKey = new Map<
            string,
            {
              turnOrdinal: number;
              messageId: MessageId;
              totalCount: number;
              completedCount: number;
              unreadCount: number;
              activeGeneratingCount: number;
              openCount: number;
              latestUnreadQuestionId: InlineQuestionId | null;
              latestUnreadAt: string | null;
              latestQuestionPreview: string | null;
              latestQuestionAt: string | null;
            }
          >();

          for (const qRow of questionRows) {
            const qEntries = entriesByQuestion.get(qRow.id) ?? [];
            const completedCount = qEntries.filter((e) => e.status === "completed").length;
            const activeGeneratingCount = qEntries.filter((e) =>
              ACTIVE_GENERATING_STATUSES.has(e.status),
            ).length;
            const unreadCount = Math.max(0, qRow.unread_count);
            const qId = InlineQuestionId.make(qRow.id);
            const msgId = MessageId.make(qRow.message_id);

            questions.push({
              id: qId,
              messageId: msgId,
              turnOrdinal: NonNegativeInt.make(qRow.turn_ordinal),
              anchorText: NonBlankString.make(qRow.anchor_text),
              anchorStart: NonNegativeInt.make(qRow.anchor_start),
              anchorEnd: NonNegativeInt.make(qRow.anchor_end),
              anchorPrefix: qRow.anchor_prefix,
              anchorSuffix: qRow.anchor_suffix,
              anchorState: qRow.anchor_state,
              totalCount: NonNegativeInt.make(qEntries.length),
              completedCount: NonNegativeInt.make(completedCount),
              unreadCount: NonNegativeInt.make(unreadCount),
              activeGeneratingCount: NonNegativeInt.make(activeGeneratingCount),
              resolvedAt: qRow.resolved_at === null ? null : IsoDateTime.make(qRow.resolved_at),
            });

            const turnKey = `${qRow.turn_ordinal}:${qRow.message_id}`;
            let turn = turnsByKey.get(turnKey);
            if (turn === undefined) {
              turn = {
                turnOrdinal: qRow.turn_ordinal,
                messageId: msgId,
                totalCount: 0,
                completedCount: 0,
                unreadCount: 0,
                activeGeneratingCount: 0,
                openCount: 0,
                latestUnreadQuestionId: null,
                latestUnreadAt: null,
                latestQuestionPreview: null,
                latestQuestionAt: null,
              };
              turnsByKey.set(turnKey, turn);
            }
            turn.totalCount += 1;
            turn.completedCount += completedCount;
            turn.unreadCount += unreadCount;
            turn.activeGeneratingCount += activeGeneratingCount;
            if (qRow.resolved_at === null) turn.openCount += 1;

            const lastEntry = qEntries[qEntries.length - 1];
            const preview = lastEntry?.user_text ?? qRow.anchor_text;
            const latestAt = lastEntry?.created_at ?? qRow.updated_at;
            if (turn.latestQuestionAt === null || latestAt >= turn.latestQuestionAt) {
              turn.latestQuestionAt = latestAt;
              turn.latestQuestionPreview = preview.slice(0, 140);
            }
            if (
              unreadCount > 0 &&
              (turn.latestUnreadAt === null || qRow.updated_at >= turn.latestUnreadAt)
            ) {
              turn.latestUnreadAt = qRow.updated_at;
              turn.latestUnreadQuestionId = qId;
            }
          }

          const turns: InlineQuestionTurnSummary[] = Array.from(turnsByKey.values())
            .toSorted((left, right) => left.turnOrdinal - right.turnOrdinal)
            .map((turn) => ({
              turnOrdinal: NonNegativeInt.make(turn.turnOrdinal),
              messageId: turn.messageId,
              totalCount: NonNegativeInt.make(turn.totalCount),
              completedCount: NonNegativeInt.make(turn.completedCount),
              unreadCount: NonNegativeInt.make(turn.unreadCount),
              activeGeneratingCount: NonNegativeInt.make(turn.activeGeneratingCount),
              openCount: NonNegativeInt.make(turn.openCount),
              latestUnreadQuestionId: turn.latestUnreadQuestionId,
              latestQuestionPreview: turn.latestQuestionPreview,
            }));

          return {
            threadId: mainThreadId,
            streamVersion: TrimmedNonEmptyString.make(streamVersion),
            summarySeq,
            turns,
            questions,
          };
        }),
      )
      .pipe(
        Effect.mapError(
          (cause) => new InlineQuestionStoreError({ operation: "listSummaryForThread", cause }),
        ),
      );
  });

  const updateEntryState: InlineQuestionStore["Service"]["updateEntryState"] = Effect.fn(
    "InlineQuestionStore.updateEntryState",
  )(function* (input) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const existing = yield* selectEntryRow(input.mainThreadId, input.entryId);
          if (existing === undefined) {
            return yield* new InlineQuestionEntryNotFoundError({
              mainThreadId: input.mainThreadId,
              entryId: input.entryId,
            });
          }

          const nextAssistantText = input.assistantText ?? existing.assistant_text;
          const nextExecutionPath =
            input.executionPath === undefined ? existing.execution_path : input.executionPath;
          const nextOmittedNotice =
            input.omittedContextNotice === undefined
              ? existing.omitted_context_notice
              : input.omittedContextNotice;
          const nextEphemeralThreadId =
            input.ephemeralThreadId === undefined
              ? existing.ephemeral_thread_id
              : input.ephemeralThreadId;
          const nextProviderRunId =
            input.providerRunId === undefined ? existing.provider_run_id : input.providerRunId;
          const nextErrorCode =
            input.errorCode === undefined ? existing.error_code : input.errorCode;
          const nextErrorMessage =
            input.errorMessage === undefined ? existing.error_message : input.errorMessage;
          const nextStartedAt =
            existing.started_at ??
            (input.status === "running" || input.status === "streaming" ? input.now : null);
          const nextCompletedAt =
            input.status === "completed" ||
            input.status === "failed" ||
            input.status === "cancelled"
              ? input.now
              : existing.completed_at;
          const nextReadAt =
            input.status === "completed" && input.markUnreadOnComplete === false
              ? input.now
              : existing.read_at;

          yield* sql`
            UPDATE bottega_inline_question_entries
            SET
              status = ${input.status},
              execution_path = ${nextExecutionPath},
              assistant_text = ${nextAssistantText},
              omitted_context_notice = ${nextOmittedNotice},
              ephemeral_thread_id = ${nextEphemeralThreadId},
              provider_run_id = ${nextProviderRunId},
              error_code = ${nextErrorCode},
              error_message = ${nextErrorMessage},
              read_at = ${nextReadAt},
              started_at = ${nextStartedAt},
              completed_at = ${nextCompletedAt}
            WHERE id = ${input.entryId} AND main_thread_id = ${input.mainThreadId}
          `;

          if (
            input.status === "completed" &&
            existing.status !== "completed" &&
            input.markUnreadOnComplete !== false
          ) {
            yield* sql`
              UPDATE bottega_inline_questions
              SET unread_count = unread_count + 1, updated_at = ${input.now}
              WHERE id = ${existing.question_id} AND main_thread_id = ${input.mainThreadId}
            `;
          }

          const updated = yield* selectEntryRow(input.mainThreadId, input.entryId);
          if (updated === undefined) {
            return yield* new InlineQuestionEntryNotFoundError({
              mainThreadId: input.mainThreadId,
              entryId: input.entryId,
            });
          }
          return mapEntryRow(updated);
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isEntryNotFound(cause)
            ? cause
            : new InlineQuestionStoreError({ operation: "updateEntryState", cause }),
        ),
      );
  });

  const markRead: InlineQuestionStore["Service"]["markRead"] = Effect.fn(
    "InlineQuestionStore.markRead",
  )(function* ({ mainThreadId, questionId, upToEntryId, now }) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const questionRow = yield* selectQuestionRow(mainThreadId, questionId);
          if (questionRow === undefined || questionRow.deleted_at !== null) {
            return yield* new InlineQuestionNotFoundError({ mainThreadId, questionId });
          }
          const targetRow = yield* selectEntryRow(mainThreadId, upToEntryId);
          if (targetRow !== undefined && targetRow.question_id === questionId) {
            yield* sql`
              UPDATE bottega_inline_question_entries
              SET read_at = ${now}
              WHERE question_id = ${questionId}
                AND main_thread_id = ${mainThreadId}
                AND status = 'completed'
                AND read_at IS NULL
                AND queue_order <= ${targetRow.queue_order}
            `;
          }
          const remainingRows = yield* sql<{ readonly cnt: number }>`
            SELECT COUNT(*) AS cnt
            FROM bottega_inline_question_entries
            WHERE question_id = ${questionId}
              AND main_thread_id = ${mainThreadId}
              AND status = 'completed'
              AND read_at IS NULL
          `;
          const remainingUnread = remainingRows[0]?.cnt ?? 0;
          yield* sql`
            UPDATE bottega_inline_questions
            SET unread_count = ${remainingUnread}, updated_at = ${now}
            WHERE id = ${questionId} AND main_thread_id = ${mainThreadId}
          `;
          const updated = yield* selectQuestionRow(mainThreadId, questionId);
          if (updated === undefined) {
            return yield* new InlineQuestionNotFoundError({ mainThreadId, questionId });
          }
          return mapQuestionRow(updated);
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isNotFound(cause)
            ? cause
            : new InlineQuestionStoreError({ operation: "markRead", cause }),
        ),
      );
  });

  const setResolved: InlineQuestionStore["Service"]["setResolved"] = Effect.fn(
    "InlineQuestionStore.setResolved",
  )(function* ({ mainThreadId, questionId, resolved, now }) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const questionRow = yield* selectQuestionRow(mainThreadId, questionId);
          if (questionRow === undefined || questionRow.deleted_at !== null) {
            return yield* new InlineQuestionNotFoundError({ mainThreadId, questionId });
          }
          // Decoupled from unread_count: resolving only hides/restores the inline underline.
          yield* sql`
            UPDATE bottega_inline_questions
            SET resolved_at = ${resolved ? now : null}, updated_at = ${now}
            WHERE id = ${questionId} AND main_thread_id = ${mainThreadId}
          `;
          const updated = yield* selectQuestionRow(mainThreadId, questionId);
          if (updated === undefined) {
            return yield* new InlineQuestionNotFoundError({ mainThreadId, questionId });
          }
          return mapQuestionRow(updated);
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isNotFound(cause)
            ? cause
            : new InlineQuestionStoreError({ operation: "setResolved", cause }),
        ),
      );
  });

  const softDeleteQuestion: InlineQuestionStore["Service"]["softDeleteQuestion"] = Effect.fn(
    "InlineQuestionStore.softDeleteQuestion",
  )(function* ({ mainThreadId, questionId, now }) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const questionRow = yield* selectQuestionRow(mainThreadId, questionId);
          if (questionRow === undefined || questionRow.deleted_at !== null) {
            return yield* new InlineQuestionNotFoundError({ mainThreadId, questionId });
          }
          const activeRows = yield* sql<{ readonly id: string }>`
            SELECT id FROM bottega_inline_question_entries
            WHERE question_id = ${questionId}
              AND main_thread_id = ${mainThreadId}
              AND status IN ('queued', 'running', 'streaming')
          `;
          const cancelledEntryIds = activeRows.map((row) => InlineQuestionEntryId.make(row.id));
          if (cancelledEntryIds.length > 0) {
            yield* sql`
              UPDATE bottega_inline_question_entries
              SET status = 'cancelled', completed_at = ${now}
              WHERE id IN ${sql.in(cancelledEntryIds)}
            `;
          }
          yield* sql`
            UPDATE bottega_inline_questions
            SET deleted_at = ${now}, unread_count = 0, updated_at = ${now}
            WHERE id = ${questionId} AND main_thread_id = ${mainThreadId}
          `;
          const updated = yield* selectQuestionRow(mainThreadId, questionId);
          if (updated === undefined) {
            return yield* new InlineQuestionNotFoundError({ mainThreadId, questionId });
          }
          return { question: mapQuestionRow(updated), cancelledEntryIds };
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isNotFound(cause)
            ? cause
            : new InlineQuestionStoreError({ operation: "softDeleteQuestion", cause }),
        ),
      );
  });

  const cancelActiveEntriesForThread: InlineQuestionStore["Service"]["cancelActiveEntriesForThread"] =
    Effect.fn("InlineQuestionStore.cancelActiveEntriesForThread")(function* ({
      mainThreadId,
      now,
    }) {
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const activeRows = yield* sql<{ readonly id: string; readonly question_id: string }>`
              SELECT id, question_id FROM bottega_inline_question_entries
              WHERE main_thread_id = ${mainThreadId}
                AND status IN ('queued', 'running', 'streaming')
            `;
            const cancelledEntries = activeRows.map((row) => ({
              entryId: InlineQuestionEntryId.make(row.id),
              questionId: InlineQuestionId.make(row.question_id),
            }));
            if (cancelledEntries.length > 0) {
              const ids = cancelledEntries.map((entry) => entry.entryId);
              yield* sql`
                UPDATE bottega_inline_question_entries
                SET status = 'cancelled', completed_at = ${now}
                WHERE id IN ${sql.in(ids)}
              `;
            }
            return { cancelledEntries };
          }),
        )
        .pipe(
          Effect.mapError(
            (cause) =>
              new InlineQuestionStoreError({ operation: "cancelActiveEntriesForThread", cause }),
          ),
        );
    });

  const cancelEntryIfActive: InlineQuestionStore["Service"]["cancelEntryIfActive"] = Effect.fn(
    "InlineQuestionStore.cancelEntryIfActive",
  )(function* ({ mainThreadId, entryId, assistantText, now }) {
    const rows = yield* sql<{ readonly id: string }>`
      UPDATE bottega_inline_question_entries
      SET status = 'cancelled',
          assistant_text = ${assistantText},
          completed_at = COALESCE(completed_at, ${now})
      WHERE id = ${entryId}
        AND main_thread_id = ${mainThreadId}
        AND status IN ('queued', 'running', 'streaming')
        AND snapshot_invalidated_at IS NULL
      RETURNING id
    `.pipe(
      Effect.mapError(
        (cause) => new InlineQuestionStoreError({ operation: "cancelEntryIfActive", cause }),
      ),
    );
    return rows.length > 0;
  });

  const markRollbackInvalidated: InlineQuestionStore["Service"]["markRollbackInvalidated"] =
    Effect.fn("InlineQuestionStore.markRollbackInvalidated")(function* ({
      mainThreadId,
      rolledBackToRunOrdinal,
      now,
    }) {
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const qRows = yield* sql<{ readonly id: string }>`
              SELECT id FROM bottega_inline_questions
              WHERE main_thread_id = ${mainThreadId}
                AND deleted_at IS NULL
                AND invalidated_by_rollback_at IS NULL
                AND turn_ordinal > ${rolledBackToRunOrdinal}
            `;
            const invalidatedQuestionIds = qRows.map((row) => InlineQuestionId.make(row.id));
            if (invalidatedQuestionIds.length > 0) {
              yield* sql`
                UPDATE bottega_inline_questions
                SET invalidated_by_rollback_at = ${now}, unread_count = 0, updated_at = ${now}
                WHERE id IN ${sql.in(invalidatedQuestionIds)}
              `;
            }

            const eRows = yield* sql<{ readonly id: string }>`
              SELECT id FROM bottega_inline_question_entries
              WHERE main_thread_id = ${mainThreadId}
                AND snapshot_invalidated_at IS NULL
                AND snapshot_main_run_ordinal > ${rolledBackToRunOrdinal}
            `;
            const invalidatedEntryIds = eRows.map((row) => InlineQuestionEntryId.make(row.id));
            if (invalidatedEntryIds.length > 0) {
              yield* sql`
                UPDATE bottega_inline_question_entries
                SET
                  snapshot_invalidated_at = ${now},
                  status = CASE
                    WHEN status IN ('queued', 'running', 'streaming') THEN 'failed'
                    ELSE status
                  END,
                  error_code = CASE
                    WHEN status IN ('queued', 'running', 'streaming') THEN 'snapshot_unavailable'
                    ELSE error_code
                  END,
                  error_message = CASE
                    WHEN status IN ('queued', 'running', 'streaming') THEN 'Main conversation rolled back before this inline question completed.'
                    ELSE error_message
                  END,
                  completed_at = CASE
                    WHEN status IN ('queued', 'running', 'streaming') THEN ${now}
                    ELSE completed_at
                  END
                WHERE id IN ${sql.in(invalidatedEntryIds)}
              `;
            }

            return { invalidatedQuestionIds, invalidatedEntryIds };
          }),
        )
        .pipe(
          Effect.mapError(
            (cause) =>
              new InlineQuestionStoreError({ operation: "markRollbackInvalidated", cause }),
          ),
        );
    });

  const deleteAllForMainThread: InlineQuestionStore["Service"]["deleteAllForMainThread"] =
    Effect.fn("InlineQuestionStore.deleteAllForMainThread")(function* (mainThreadId) {
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              DELETE FROM bottega_inline_question_entries
              WHERE main_thread_id = ${mainThreadId}
            `;
            yield* sql`
              DELETE FROM bottega_inline_questions
              WHERE main_thread_id = ${mainThreadId}
            `;
            yield* sql`
              DELETE FROM bottega_inline_question_thread_cursors
              WHERE main_thread_id = ${mainThreadId}
            `;
          }),
        )
        .pipe(
          Effect.mapError(
            (cause) => new InlineQuestionStoreError({ operation: "deleteAllForMainThread", cause }),
          ),
        );
    });

  const recoverInFlightOnStartup: InlineQuestionStore["Service"]["recoverInFlightOnStartup"] =
    Effect.fn("InlineQuestionStore.recoverInFlightOnStartup")(function* (now) {
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const inFlight = yield* sql<{ readonly id: string }>`
              SELECT id FROM bottega_inline_question_entries
              WHERE status IN ('running', 'streaming')
              ORDER BY queue_order ASC
            `;
            const failedEntryIds = inFlight.map((row) => InlineQuestionEntryId.make(row.id));
            if (failedEntryIds.length > 0) {
              yield* sql`
                UPDATE bottega_inline_question_entries
                SET
                  status = 'failed',
                  error_code = 'server_restarted',
                  error_message = 'Server restarted before the inline question completed.',
                  completed_at = ${now}
                WHERE id IN ${sql.in(failedEntryIds)}
              `;
            }

            const queued = yield* sql<{ readonly id: string; readonly main_thread_id: string }>`
              SELECT id, main_thread_id FROM bottega_inline_question_entries
              WHERE status = 'queued'
                AND snapshot_invalidated_at IS NULL
              ORDER BY queue_order ASC
            `;
            const requeuedEntries = queued.map((row) => ({
              mainThreadId: ThreadId.make(row.main_thread_id),
              entryId: InlineQuestionEntryId.make(row.id),
            }));
            return {
              failedEntryIds,
              requeuedEntryIds: requeuedEntries.map((entry) => entry.entryId),
              requeuedEntries,
            };
          }),
        )
        .pipe(
          Effect.mapError(
            (cause) =>
              new InlineQuestionStoreError({ operation: "recoverInFlightOnStartup", cause }),
          ),
        );
    });

  const advanceThreadEventSeq: InlineQuestionStore["Service"]["advanceThreadEventSeq"] = Effect.fn(
    "InlineQuestionStore.advanceThreadEventSeq",
  )(function* ({ mainThreadId, now }) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`
            INSERT INTO bottega_inline_question_thread_cursors (main_thread_id, last_event_seq, updated_at)
            VALUES (${mainThreadId}, 1, ${now})
            ON CONFLICT(main_thread_id) DO UPDATE SET
              last_event_seq = last_event_seq + 1,
              updated_at = excluded.updated_at
          `;
          const rows = yield* sql<{ readonly last_event_seq: number }>`
            SELECT last_event_seq FROM bottega_inline_question_thread_cursors
            WHERE main_thread_id = ${mainThreadId}
            LIMIT 1
          `;
          return rows[0]?.last_event_seq ?? 1;
        }),
      )
      .pipe(
        Effect.mapError(
          (cause) => new InlineQuestionStoreError({ operation: "advanceThreadEventSeq", cause }),
        ),
      );
  });

  return InlineQuestionStore.of({
    createFirstQuestionAndEntry,
    createFollowUpEntry,
    getQuestion,
    getEntry,
    listEntriesForQuestion,
    listSummaryForThread,
    updateEntryState,
    markRead,
    setResolved,
    softDeleteQuestion,
    cancelActiveEntriesForThread,
    cancelEntryIfActive,
    markRollbackInvalidated,
    deleteAllForMainThread,
    recoverInFlightOnStartup,
    advanceThreadEventSeq,
  });
});

export const layer: Layer.Layer<InlineQuestionStore, never, SqlClient.SqlClient> = Layer.effect(
  InlineQuestionStore,
  make,
);

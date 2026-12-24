/**
 * [INPUT]: Host SqlClient (`bottega_actions`, `bottega_action_executions`, `orchestration_v2_projection_provider_threads`, `orchestration_v2_command_receipts`, `orchestration_v2_projection_runs`) and Bottega action card contracts.
 * [OUTPUT]: Durable persistence operations for idempotent action registration, scoped queries, digest-conditioned atomic execution claims/releases, receipt reconciliation, completion/failure persistence, targeted lookup queries, projection transaction invalidation statements, and deleted-thread purging.
 * [POS]: SQLite persistence layer beneath `ActionService`, `ProjectionStore`, and `ProjectionMaintenance`.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Generates opaque act_ and exe_ identifiers synchronously inside SQLite transactions.
import * as NodeCrypto from "node:crypto";
import type {
  BottegaActionContextUsage,
  BottegaActionExecutionIntent,
  BottegaActionKind,
  BottegaActionSideEffect,
  BottegaActionStatus,
  BottegaActionSurface,
} from "@t3tools/contracts/bottega";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";
import type * as Statement from "effect/sql/Statement";

export interface BottegaActionRow {
  readonly id: string;
  readonly source_thread_id: string;
  readonly source_run_id: string;
  readonly source_project_id: string;
  readonly artifact_id: string | null;
  readonly declared_key: string;
  readonly kind: BottegaActionKind;
  readonly label: string;
  readonly payload_json: string;
  readonly payload_digest: string;
  readonly declared_side_fx: BottegaActionSideEffect;
  readonly expires_at: string | null;
  readonly status: BottegaActionStatus;
  readonly result_json: string | null;
  readonly error_message: string | null;
  readonly invalidated_at: string | null;
  readonly executed_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface BottegaActionExecutionRow {
  readonly id: string;
  readonly action_id: string;
  readonly client_request_id: string;
  readonly caller_session_id: string;
  readonly surface: BottegaActionSurface;
  readonly execution_intent: BottegaActionExecutionIntent;
  readonly status: "executing" | "done" | "failed";
  readonly edited_title: string | null;
  readonly edited_text: string | null;
  readonly result_json: string | null;
  readonly error_message: string | null;
  readonly created_at: string;
  readonly completed_at: string | null;
}

export interface UpsertActionRowInput {
  readonly sourceThreadId: string;
  readonly sourceRunId: string;
  readonly sourceProjectId: string;
  readonly artifactId: string | null;
  readonly declaredKey: string;
  readonly kind: BottegaActionKind;
  readonly label: string;
  readonly payloadJson: string;
  readonly payloadDigest: string;
  readonly declaredSideFx: BottegaActionSideEffect;
  readonly expiresAt: string | null;
  readonly now: string;
}

export interface CommandReceiptLookup {
  readonly command_id: string;
  readonly thread_id: string;
  readonly command_type: string;
  readonly status: string;
  readonly error: string | null;
}

export type ClaimExecutionOutcome =
  | {
      readonly kind: "claimed";
      readonly executionId: string;
      readonly previousStatus: BottegaActionStatus;
      readonly row: BottegaActionRow;
    }
  | {
      readonly kind: "idempotent_done";
      readonly execution: BottegaActionExecutionRow;
      readonly row: BottegaActionRow;
    }
  | {
      readonly kind: "digest_mismatch";
      readonly row: BottegaActionRow;
    }
  | {
      readonly kind: "already_executing";
      readonly row: BottegaActionRow;
    }
  | {
      readonly kind: "already_done";
      readonly row: BottegaActionRow;
    }
  | {
      readonly kind: "not_found";
    };

const ACTION_ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

function generatePrefixedId(prefix: "act" | "exe", length = 16): string {
  const bytes = NodeCrypto.randomBytes(length);
  let out = `${prefix}_`;
  for (let i = 0; i < length; i++) {
    out += ACTION_ID_ALPHABET[bytes[i]! % ACTION_ID_ALPHABET.length];
  }
  return out;
}

export type UpsertActionOutcome =
  | {
      readonly kind: "upserted";
      readonly row: BottegaActionRow;
      readonly previousArtifactId: string | null;
    }
  | {
      readonly kind: "source_invalidated";
      readonly reason: "thread_deleted" | "run_rolled_back" | "action_invalidated";
    };

export interface ActionStoreShape {
  readonly upsertAction: (
    input: UpsertActionRowInput,
  ) => Effect.Effect<UpsertActionOutcome, SqlError.SqlError>;
  readonly getById: (actionId: string) => Effect.Effect<BottegaActionRow | null, SqlError.SqlError>;
  readonly listForScope: (scope: {
    readonly threadId?: string | undefined;
    readonly artifactId?: string | undefined;
  }) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
  readonly listActiveReferencingThread: (
    threadId: string,
  ) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
  readonly listActiveReferencingProject: (
    projectId: string,
  ) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
  readonly listInvalidatedByThread: (
    threadId: string,
  ) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
  readonly listInvalidatedByRun: (
    threadId: string,
    runId: string,
  ) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
  readonly listExecutingActions: () => Effect.Effect<
    ReadonlyArray<BottegaActionRow>,
    SqlError.SqlError
  >;
  readonly findExecutingExecution: (
    actionId: string,
  ) => Effect.Effect<BottegaActionExecutionRow | null, SqlError.SqlError>;
  readonly claimExecution: (input: {
    readonly actionId: string;
    readonly expectedPayloadDigest: string;
    readonly clientRequestId: string;
    readonly callerSessionId: string;
    readonly surface: BottegaActionSurface;
    readonly executionIntent: BottegaActionExecutionIntent;
    readonly editedTitle: string | null;
    readonly editedText: string | null;
    readonly allowRepeatWhenDone: boolean;
    readonly now: string;
  }) => Effect.Effect<ClaimExecutionOutcome, SqlError.SqlError>;
  readonly releaseClaim: (input: {
    readonly executionId: string;
    readonly actionId: string;
    readonly restoreStatus: BottegaActionStatus;
    readonly now: string;
  }) => Effect.Effect<BottegaActionRow | null, SqlError.SqlError>;
  readonly completeExecution: (input: {
    readonly executionId: string;
    readonly actionId: string;
    readonly resultJson: string;
    readonly keepIdle: boolean;
    readonly now: string;
  }) => Effect.Effect<BottegaActionRow | null, SqlError.SqlError>;
  readonly failExecution: (input: {
    readonly executionId: string;
    readonly actionId: string;
    readonly errorMessage: string;
    readonly now: string;
  }) => Effect.Effect<BottegaActionRow | null, SqlError.SqlError>;
  readonly findCommandReceipt: (
    commandId: string,
  ) => Effect.Effect<CommandReceiptLookup | null, SqlError.SqlError>;
  readonly findRunByUserMessageId: (
    threadId: string,
    messageId: string,
  ) => Effect.Effect<string | null, SqlError.SqlError>;
  readonly readProviderThreadContextUsage: (
    threadId: string,
    activeProviderThreadId: string | null,
  ) => Effect.Effect<BottegaActionContextUsage | null, SqlError.SqlError>;
}

const SELECT_ACTION_COLUMNS = `
  id,
  source_thread_id,
  source_run_id,
  source_project_id,
  artifact_id,
  declared_key,
  kind,
  label,
  payload_json,
  payload_digest,
  declared_side_fx,
  expires_at,
  status,
  result_json,
  error_message,
  invalidated_at,
  executed_at,
  created_at,
  updated_at
`;

export function makeActionStore(sql: SqlClient.SqlClient): ActionStoreShape {
  const columns = sql.unsafe(SELECT_ACTION_COLUMNS);

  const getById: ActionStoreShape["getById"] = (actionId) =>
    sql<BottegaActionRow>`
      SELECT ${columns}
      FROM bottega_actions
      WHERE id = ${actionId}
      LIMIT 1
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows[0] ?? null),
    );

  const upsertAction: ActionStoreShape["upsertAction"] = (input) =>
    sql.withTransaction(
      Effect.gen(function* () {
        // Validate source thread/run inside the registration transaction so an in-flight
        // registration cannot insert or revive an action after deletion or rollback commits.
        const [deletedThread] = yield* sql<{ readonly deleted: number }>`
          SELECT 1 AS deleted
          FROM orchestration_v2_projection_threads
          WHERE thread_id = ${input.sourceThreadId}
            AND deleted_at IS NOT NULL
          LIMIT 1
        `;
        if (deletedThread) {
          return { kind: "source_invalidated", reason: "thread_deleted" } as const;
        }
        const [rolledBackRun] = yield* sql<{ readonly rolled_back: number }>`
          SELECT 1 AS rolled_back
          FROM orchestration_v2_projection_runs
          WHERE thread_id = ${input.sourceThreadId}
            AND run_id = ${input.sourceRunId}
            AND status = 'rolled_back'
          LIMIT 1
        `;
        if (rolledBackRun) {
          return { kind: "source_invalidated", reason: "run_rolled_back" } as const;
        }

        const [existingRow] = yield* sql<{
          readonly artifact_id: string | null;
          readonly invalidated_at: string | null;
        }>`
          SELECT artifact_id, invalidated_at
          FROM bottega_actions
          WHERE source_thread_id = ${input.sourceThreadId}
            AND source_run_id = ${input.sourceRunId}
            AND declared_key = ${input.declaredKey}
          LIMIT 1
        `;
        if (existingRow && existingRow.invalidated_at !== null) {
          return { kind: "source_invalidated", reason: "action_invalidated" } as const;
        }
        const previousArtifactId = existingRow?.artifact_id ?? null;

        const candidateId = generatePrefixedId("act");
        // Idempotent upsert keyed by (source_thread_id, source_run_id, declared_key).
        // Keeps the existing stable actionId and never overwrites an executing/done/invalidated row.
        yield* sql`
          INSERT INTO bottega_actions (
            id,
            source_thread_id,
            source_run_id,
            source_project_id,
            artifact_id,
            declared_key,
            kind,
            label,
            payload_json,
            payload_digest,
            declared_side_fx,
            expires_at,
            status,
            result_json,
            error_message,
            invalidated_at,
            executed_at,
            created_at,
            updated_at
          ) VALUES (
            ${candidateId},
            ${input.sourceThreadId},
            ${input.sourceRunId},
            ${input.sourceProjectId},
            ${input.artifactId},
            ${input.declaredKey},
            ${input.kind},
            ${input.label},
            ${input.payloadJson},
            ${input.payloadDigest},
            ${input.declaredSideFx},
            ${input.expiresAt},
            'idle',
            NULL,
            NULL,
            NULL,
            NULL,
            ${input.now},
            ${input.now}
          )
          ON CONFLICT(source_thread_id, source_run_id, declared_key) DO UPDATE SET
            source_project_id = excluded.source_project_id,
            artifact_id = excluded.artifact_id,
            kind = excluded.kind,
            label = excluded.label,
            payload_json = excluded.payload_json,
            payload_digest = excluded.payload_digest,
            declared_side_fx = excluded.declared_side_fx,
            expires_at = excluded.expires_at,
            result_json = NULL,
            error_message = NULL,
            executed_at = NULL,
            updated_at = excluded.updated_at
          WHERE bottega_actions.invalidated_at IS NULL
            AND bottega_actions.status IN ('idle', 'failed')
        `;

        const [row] = yield* sql<BottegaActionRow>`
          SELECT ${columns}
          FROM bottega_actions
          WHERE source_thread_id = ${input.sourceThreadId}
            AND source_run_id = ${input.sourceRunId}
            AND declared_key = ${input.declaredKey}
          LIMIT 1
        `;
        return { kind: "upserted", row: row!, previousArtifactId } as const;
      }),
    );

  const listForScope: ActionStoreShape["listForScope"] = (scope) => {
    if (scope.threadId !== undefined && scope.artifactId !== undefined) {
      return sql<BottegaActionRow>`
        SELECT ${columns}
        FROM bottega_actions
        WHERE invalidated_at IS NULL
          AND (source_thread_id = ${scope.threadId} OR artifact_id = ${scope.artifactId})
        ORDER BY created_at DESC, id ASC
      `.pipe(NodeSqliteClient.readOnly);
    }
    if (scope.threadId !== undefined) {
      return sql<BottegaActionRow>`
        SELECT ${columns}
        FROM bottega_actions
        WHERE invalidated_at IS NULL
          AND source_thread_id = ${scope.threadId}
        ORDER BY created_at DESC, id ASC
      `.pipe(NodeSqliteClient.readOnly);
    }
    if (scope.artifactId !== undefined) {
      return sql<BottegaActionRow>`
        SELECT ${columns}
        FROM bottega_actions
        WHERE invalidated_at IS NULL
          AND artifact_id = ${scope.artifactId}
        ORDER BY created_at DESC, id ASC
      `.pipe(NodeSqliteClient.readOnly);
    }
    return Effect.succeed([]);
  };

  const listActiveReferencingThread: ActionStoreShape["listActiveReferencingThread"] = (threadId) =>
    sql<BottegaActionRow>`
      SELECT ${columns}
      FROM bottega_actions
      WHERE invalidated_at IS NULL
        AND (
          source_thread_id = ${threadId}
          OR json_extract(payload_json, '$.spec.threadId') = ${threadId}
          OR json_extract(payload_json, '$.spec.target.threadId') = ${threadId}
        )
      ORDER BY created_at DESC, id ASC
    `.pipe(NodeSqliteClient.readOnly);

  const listActiveReferencingProject: ActionStoreShape["listActiveReferencingProject"] = (
    projectId,
  ) =>
    sql<BottegaActionRow>`
      SELECT ${columns}
      FROM bottega_actions
      WHERE invalidated_at IS NULL
        AND (
          source_project_id = ${projectId}
          OR json_extract(payload_json, '$.spec.projectId') = ${projectId}
          OR json_extract(payload_json, '$.spec.target.projectId') = ${projectId}
          OR json_extract(payload_json, '$.fallbackTargetProjectId') = ${projectId}
          OR json_extract(payload_json, '$.targetProjectId') = ${projectId}
          OR EXISTS (
            SELECT 1 FROM orchestration_v2_projection_threads AS t
            WHERE t.thread_id = json_extract(bottega_actions.payload_json, '$.spec.target.threadId')
              AND t.project_id = ${projectId}
          )
        )
      ORDER BY created_at DESC, id ASC
    `.pipe(NodeSqliteClient.readOnly);

  const listInvalidatedByThread: ActionStoreShape["listInvalidatedByThread"] = (threadId) =>
    sql<BottegaActionRow>`
      SELECT ${columns}
      FROM bottega_actions
      WHERE source_thread_id = ${threadId}
        AND invalidated_at IS NOT NULL
    `.pipe(NodeSqliteClient.readOnly);

  const listInvalidatedByRun: ActionStoreShape["listInvalidatedByRun"] = (threadId, runId) =>
    sql<BottegaActionRow>`
      SELECT ${columns}
      FROM bottega_actions
      WHERE source_thread_id = ${threadId}
        AND source_run_id = ${runId}
        AND invalidated_at IS NOT NULL
    `.pipe(NodeSqliteClient.readOnly);

  const listExecutingActions: ActionStoreShape["listExecutingActions"] = () =>
    sql<BottegaActionRow>`
      SELECT ${columns}
      FROM bottega_actions
      WHERE status = 'executing'
        AND invalidated_at IS NULL
      ORDER BY updated_at ASC, id ASC
    `.pipe(NodeSqliteClient.readOnly);

  const findExecutingExecution: ActionStoreShape["findExecutingExecution"] = (actionId) =>
    sql<BottegaActionExecutionRow>`
      SELECT
        id,
        action_id,
        client_request_id,
        caller_session_id,
        surface,
        execution_intent,
        status,
        edited_title,
        edited_text,
        result_json,
        error_message,
        created_at,
        completed_at
      FROM bottega_action_executions
      WHERE action_id = ${actionId}
        AND status = 'executing'
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows[0] ?? null),
    );

  const claimExecution: ActionStoreShape["claimExecution"] = (input) =>
    sql.withTransaction(
      Effect.gen(function* () {
        const [action] = yield* sql<BottegaActionRow>`
          SELECT ${columns}
          FROM bottega_actions
          WHERE id = ${input.actionId}
            AND invalidated_at IS NULL
          LIMIT 1
        `;
        if (!action) {
          return { kind: "not_found" } as const;
        }

        const [existingExec] = yield* sql<BottegaActionExecutionRow>`
          SELECT
            id,
            action_id,
            client_request_id,
            caller_session_id,
            surface,
            execution_intent,
            status,
            edited_title,
            edited_text,
            result_json,
            error_message,
            created_at,
            completed_at
          FROM bottega_action_executions
          WHERE action_id = ${input.actionId}
            AND client_request_id = ${input.clientRequestId}
          LIMIT 1
        `;
        if (existingExec) {
          if (existingExec.status === "done") {
            return { kind: "idempotent_done", execution: existingExec, row: action } as const;
          }
          if (existingExec.status === "executing") {
            return { kind: "already_executing", row: action } as const;
          }
        }

        // Enforce expected payload digest atomically before claiming for BOTH direct & preview_confirmed.
        if (action.payload_digest !== input.expectedPayloadDigest) {
          return { kind: "digest_mismatch", row: action } as const;
        }

        if (action.status === "executing") {
          return { kind: "already_executing", row: action } as const;
        }
        if (action.status === "done" && !input.allowRepeatWhenDone) {
          return { kind: "already_done", row: action } as const;
        }

        const previousStatus = action.status;
        const updatedRows = yield* sql<BottegaActionRow>`
          UPDATE bottega_actions
          SET
            status = 'executing',
            error_message = NULL,
            updated_at = ${input.now}
          WHERE id = ${input.actionId}
            AND invalidated_at IS NULL
            AND payload_digest = ${input.expectedPayloadDigest}
            AND (
              status IN ('idle', 'failed')
              OR (${input.allowRepeatWhenDone ? 1 : 0} = 1 AND status = 'done')
            )
          RETURNING ${columns}
        `;
        const claimedRow = updatedRows[0];
        if (!claimedRow) {
          const [latest] = yield* sql<BottegaActionRow>`
            SELECT ${columns}
            FROM bottega_actions
            WHERE id = ${input.actionId}
            LIMIT 1
          `;
          if (!latest || latest.invalidated_at !== null) {
            return { kind: "not_found" } as const;
          }
          if (latest.payload_digest !== input.expectedPayloadDigest) {
            return { kind: "digest_mismatch", row: latest } as const;
          }
          return { kind: "already_executing", row: latest } as const;
        }

        const executionId = existingExec?.id ?? generatePrefixedId("exe");
        if (existingExec) {
          yield* sql`
            UPDATE bottega_action_executions
            SET
              caller_session_id = ${input.callerSessionId},
              surface = ${input.surface},
              execution_intent = ${input.executionIntent},
              status = 'executing',
              edited_title = ${input.editedTitle},
              edited_text = ${input.editedText},
              result_json = NULL,
              error_message = NULL,
              completed_at = NULL
            WHERE id = ${executionId}
          `;
        } else {
          yield* sql`
            INSERT INTO bottega_action_executions (
              id,
              action_id,
              client_request_id,
              caller_session_id,
              surface,
              execution_intent,
              status,
              edited_title,
              edited_text,
              result_json,
              error_message,
              created_at,
              completed_at
            ) VALUES (
              ${executionId},
              ${input.actionId},
              ${input.clientRequestId},
              ${input.callerSessionId},
              ${input.surface},
              ${input.executionIntent},
              'executing',
              ${input.editedTitle},
              ${input.editedText},
              NULL,
              NULL,
              ${input.now},
              NULL
            )
          `;
        }

        return { kind: "claimed", executionId, previousStatus, row: claimedRow } as const;
      }),
    );

  const releaseClaim: ActionStoreShape["releaseClaim"] = (input) =>
    sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`
          DELETE FROM bottega_action_executions
          WHERE id = ${input.executionId}
            AND status = 'executing'
        `;
        const rows = yield* sql<BottegaActionRow>`
          UPDATE bottega_actions
          SET
            status = ${input.restoreStatus},
            updated_at = ${input.now}
          WHERE id = ${input.actionId}
            AND status = 'executing'
            AND invalidated_at IS NULL
          RETURNING ${columns}
        `;
        return rows[0] ?? null;
      }),
    );

  const completeExecution: ActionStoreShape["completeExecution"] = (input) =>
    sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`
          UPDATE bottega_action_executions
          SET
            status = 'done',
            result_json = ${input.resultJson},
            error_message = NULL,
            completed_at = ${input.now}
          WHERE id = ${input.executionId}
        `;
        const nextStatus: BottegaActionStatus = input.keepIdle ? "idle" : "done";
        const rows = yield* sql<BottegaActionRow>`
          UPDATE bottega_actions
          SET
            status = ${nextStatus},
            result_json = ${input.resultJson},
            error_message = NULL,
            executed_at = ${input.now},
            updated_at = ${input.now}
          WHERE id = ${input.actionId}
            AND invalidated_at IS NULL
          RETURNING ${columns}
        `;
        return rows[0] ?? null;
      }),
    );

  const failExecution: ActionStoreShape["failExecution"] = (input) =>
    sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`
          UPDATE bottega_action_executions
          SET
            status = 'failed',
            error_message = ${input.errorMessage},
            completed_at = ${input.now}
          WHERE id = ${input.executionId}
        `;
        const rows = yield* sql<BottegaActionRow>`
          UPDATE bottega_actions
          SET
            status = 'failed',
            error_message = ${input.errorMessage},
            updated_at = ${input.now}
          WHERE id = ${input.actionId}
            AND invalidated_at IS NULL
          RETURNING ${columns}
        `;
        return rows[0] ?? null;
      }),
    );

  const findCommandReceipt: ActionStoreShape["findCommandReceipt"] = (commandId) =>
    sql<CommandReceiptLookup>`
      SELECT command_id, thread_id, command_type, status, error
      FROM orchestration_v2_command_receipts
      WHERE command_id = ${commandId}
      LIMIT 1
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows[0] ?? null),
    );

  const findRunByUserMessageId: ActionStoreShape["findRunByUserMessageId"] = Effect.fn(
    "ActionStore.findRunByUserMessageId",
  )(function* (threadId, messageId) {
    // Check projection messages first so accepted steers (which append to an existing run)
    // resolve their run_id accurately instead of only matching initial run userMessageIds.
    const msgRows = yield* sql<{ readonly run_id: string | null }>`
      SELECT run_id
      FROM orchestration_v2_projection_messages
      WHERE message_id = ${messageId}
        AND thread_id = ${threadId}
        AND run_id IS NOT NULL
      LIMIT 1
    `.pipe(NodeSqliteClient.readOnly);
    if (msgRows[0]?.run_id) {
      return msgRows[0].run_id;
    }
    const runRows = yield* sql<{ readonly run_id: string }>`
      SELECT run_id
      FROM orchestration_v2_projection_runs
      WHERE thread_id = ${threadId}
        AND json_extract(payload_json, '$.userMessageId') = ${messageId}
      ORDER BY ordinal DESC
      LIMIT 1
    `.pipe(NodeSqliteClient.readOnly);
    return runRows[0]?.run_id ?? null;
  });

  const readProviderThreadContextUsage: ActionStoreShape["readProviderThreadContextUsage"] = (
    threadId,
    activeProviderThreadId,
  ) =>
    (activeProviderThreadId !== null
      ? sql<{ readonly payload_json: string }>`
          SELECT payload_json
          FROM orchestration_v2_projection_provider_threads
          WHERE thread_id = ${threadId}
            AND provider_thread_id = ${activeProviderThreadId}
          LIMIT 1
        `
      : sql<{ readonly payload_json: string }>`
          SELECT payload_json
          FROM orchestration_v2_projection_provider_threads
          WHERE thread_id = ${threadId}
          ORDER BY last_run_ordinal DESC, updated_at DESC
          LIMIT 1
        `
    ).pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => {
        const raw = rows[0]?.payload_json;
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw) as {
            readonly contextUsage?: {
              readonly usedTokens?: number;
              readonly maxTokens?: number;
            } | null;
          };
          const usage = parsed.contextUsage;
          if (
            !usage ||
            typeof usage.usedTokens !== "number" ||
            typeof usage.maxTokens !== "number" ||
            usage.maxTokens <= 0
          ) {
            return null;
          }
          const percent = Math.max(
            0,
            Math.min(100, Math.round((usage.usedTokens / usage.maxTokens) * 100)),
          );
          return {
            usedTokens: usage.usedTokens,
            maxTokens: usage.maxTokens,
            percent,
          } satisfies BottegaActionContextUsage;
        } catch {
          return null;
        }
      }),
    );

  return {
    upsertAction,
    getById,
    listForScope,
    listActiveReferencingThread,
    listActiveReferencingProject,
    listInvalidatedByThread,
    listInvalidatedByRun,
    listExecutingActions,
    findExecutingExecution,
    claimExecution,
    releaseClaim,
    completeExecution,
    failExecution,
    findCommandReceipt,
    findRunByUserMessageId,
    readProviderThreadContextUsage,
  };
}

/**
 * Projection-transaction SQL statement invalidating actions emitted by a deleted source thread.
 */
export const invalidateBottegaActionsForThreadWrite = (
  sql: SqlClient.SqlClient,
  threadId: string,
  now: string,
) =>
  sql`
    UPDATE bottega_actions
    SET invalidated_at = COALESCE(invalidated_at, ${now}),
        updated_at = ${now}
    WHERE source_thread_id = ${threadId}
      AND invalidated_at IS NULL
  `;

/**
 * Projection-transaction SQL statement invalidating actions emitted by a rolled-back run
 * (covering both explicit checkpoint rollback and provider-native rewinds).
 */
export const invalidateBottegaActionsForRunWrite = (
  sql: SqlClient.SqlClient,
  threadId: string,
  runId: string,
  now: string,
) =>
  sql`
    UPDATE bottega_actions
    SET invalidated_at = COALESCE(invalidated_at, ${now}),
        updated_at = ${now}
    WHERE source_thread_id = ${threadId}
      AND source_run_id = ${runId}
      AND invalidated_at IS NULL
  `;

/**
 * Physically deletes both `bottega_action_executions` and `bottega_actions` for a deleted thread
 * during `ProjectionMaintenance` sweeps, honoring `stillDeletedGuard` for online re-import safety.
 */
export const purgeBottegaActionsForThread = Effect.fn("ActionStore.purgeBottegaActionsForThread")(
  function* (
    sql: SqlClient.SqlClient,
    threadId: string,
    stillDeletedGuard?: Statement.Fragment,
  ): Effect.fn.Return<number, SqlError.SqlError> {
    const execDeleted = stillDeletedGuard
      ? yield* sql<{ readonly purged: number }>`
          DELETE FROM bottega_action_executions
          WHERE action_id IN (
            SELECT id FROM bottega_actions WHERE source_thread_id = ${threadId}
          )
            AND ${stillDeletedGuard}
          RETURNING 1 AS purged
        `
      : yield* sql<{ readonly purged: number }>`
          DELETE FROM bottega_action_executions
          WHERE action_id IN (
            SELECT id FROM bottega_actions WHERE source_thread_id = ${threadId}
          )
          RETURNING 1 AS purged
        `;

    const actionDeleted = stillDeletedGuard
      ? yield* sql<{ readonly purged: number }>`
          DELETE FROM bottega_actions
          WHERE source_thread_id = ${threadId}
            AND ${stillDeletedGuard}
          RETURNING 1 AS purged
        `
      : yield* sql<{ readonly purged: number }>`
          DELETE FROM bottega_actions
          WHERE source_thread_id = ${threadId}
          RETURNING 1 AS purged
        `;

    return execDeleted.length + actionDeleted.length;
  },
);

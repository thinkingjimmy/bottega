/**
 * [INPUT]: Host SqlClient (`bottega_actions`, `bottega_action_executions`) and Bottega action card contracts.
 * [OUTPUT]: Durable persistence operations for idempotent action registration, scoped queries, atomic execution claims/idempotency, completion/failure persistence, and thread/run cascade invalidation.
 * [POS]: SQLite persistence layer beneath `ActionService`.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Generates opaque act_ and exe_ identifiers synchronously inside SQLite transactions.
import * as NodeCrypto from "node:crypto";
import type {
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

export type ClaimExecutionOutcome =
  | {
      readonly kind: "claimed";
      readonly executionId: string;
      readonly row: BottegaActionRow;
    }
  | {
      readonly kind: "idempotent_done";
      readonly execution: BottegaActionExecutionRow;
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

export interface ActionStoreShape {
  readonly upsertAction: (
    input: UpsertActionRowInput,
  ) => Effect.Effect<BottegaActionRow, SqlError.SqlError>;
  readonly getById: (actionId: string) => Effect.Effect<BottegaActionRow | null, SqlError.SqlError>;
  readonly listForScope: (scope: {
    readonly threadId?: string | undefined;
    readonly artifactId?: string | undefined;
  }) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
  readonly claimExecution: (input: {
    readonly actionId: string;
    readonly clientRequestId: string;
    readonly callerSessionId: string;
    readonly surface: BottegaActionSurface;
    readonly executionIntent: BottegaActionExecutionIntent;
    readonly editedTitle: string | null;
    readonly editedText: string | null;
    readonly allowRepeatWhenDone: boolean;
    readonly now: string;
  }) => Effect.Effect<ClaimExecutionOutcome, SqlError.SqlError>;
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
  readonly invalidateByThread: (
    threadId: string,
    now: string,
  ) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
  readonly invalidateByRuns: (
    threadId: string,
    runIds: ReadonlyArray<string>,
    now: string,
  ) => Effect.Effect<ReadonlyArray<BottegaActionRow>, SqlError.SqlError>;
}

export function makeActionStore(sql: SqlClient.SqlClient): ActionStoreShape {
  const getById: ActionStoreShape["getById"] = (actionId) =>
    sql<BottegaActionRow>`
      SELECT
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
        const candidateId = generatePrefixedId("act");
        // Idempotent upsert keyed by (source_thread_id, source_run_id, declared_key).
        // Keeps the existing stable actionId and never overwrites an executing/done action.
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
            invalidated_at = NULL,
            error_message = NULL,
            updated_at = excluded.updated_at
          WHERE bottega_actions.status IN ('idle', 'failed')
             OR bottega_actions.invalidated_at IS NOT NULL
        `;

        const [row] = yield* sql<BottegaActionRow>`
          SELECT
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
          FROM bottega_actions
          WHERE source_thread_id = ${input.sourceThreadId}
            AND source_run_id = ${input.sourceRunId}
            AND declared_key = ${input.declaredKey}
          LIMIT 1
        `;
        return row!;
      }),
    );

  const listForScope: ActionStoreShape["listForScope"] = (scope) => {
    if (scope.threadId !== undefined && scope.artifactId !== undefined) {
      return sql<BottegaActionRow>`
        SELECT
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
        FROM bottega_actions
        WHERE invalidated_at IS NULL
          AND (source_thread_id = ${scope.threadId} OR artifact_id = ${scope.artifactId})
        ORDER BY created_at DESC, id ASC
      `.pipe(NodeSqliteClient.readOnly);
    }
    if (scope.threadId !== undefined) {
      return sql<BottegaActionRow>`
        SELECT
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
        FROM bottega_actions
        WHERE invalidated_at IS NULL
          AND source_thread_id = ${scope.threadId}
        ORDER BY created_at DESC, id ASC
      `.pipe(NodeSqliteClient.readOnly);
    }
    if (scope.artifactId !== undefined) {
      return sql<BottegaActionRow>`
        SELECT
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
        FROM bottega_actions
        WHERE invalidated_at IS NULL
          AND artifact_id = ${scope.artifactId}
        ORDER BY created_at DESC, id ASC
      `.pipe(NodeSqliteClient.readOnly);
    }
    return Effect.succeed([]);
  };

  const claimExecution: ActionStoreShape["claimExecution"] = (input) =>
    sql.withTransaction(
      Effect.gen(function* () {
        const [action] = yield* sql<BottegaActionRow>`
          SELECT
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
          // Previous attempt with the same clientRequestId failed; update it on retry if claimable.
        }

        if (action.status === "executing") {
          return { kind: "already_executing", row: action } as const;
        }
        if (action.status === "done" && !input.allowRepeatWhenDone) {
          return { kind: "already_done", row: action } as const;
        }

        const updatedRows = yield* sql<BottegaActionRow>`
          UPDATE bottega_actions
          SET
            status = 'executing',
            error_message = NULL,
            updated_at = ${input.now}
          WHERE id = ${input.actionId}
            AND invalidated_at IS NULL
            AND (
              status IN ('idle', 'failed')
              OR (${input.allowRepeatWhenDone ? 1 : 0} = 1 AND status = 'done')
            )
          RETURNING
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
        const claimedRow = updatedRows[0];
        if (!claimedRow) {
          return { kind: "already_executing", row: action } as const;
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

        return { kind: "claimed", executionId, row: claimedRow } as const;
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
          RETURNING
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
          RETURNING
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
        return rows[0] ?? null;
      }),
    );

  const invalidateByThread: ActionStoreShape["invalidateByThread"] = (threadId, now) =>
    sql<BottegaActionRow>`
      UPDATE bottega_actions
      SET invalidated_at = ${now}, updated_at = ${now}
      WHERE source_thread_id = ${threadId}
        AND invalidated_at IS NULL
      RETURNING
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

  const invalidateByRuns: ActionStoreShape["invalidateByRuns"] = (threadId, runIds, now) => {
    if (runIds.length === 0) return Effect.succeed([]);
    return sql<BottegaActionRow>`
      UPDATE bottega_actions
      SET invalidated_at = ${now}, updated_at = ${now}
      WHERE source_thread_id = ${threadId}
        AND source_run_id IN ${sql.in(runIds)}
        AND invalidated_at IS NULL
      RETURNING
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
  };

  return {
    upsertAction,
    getById,
    listForScope,
    claimExecution,
    completeExecution,
    failExecution,
    invalidateByThread,
    invalidateByRuns,
  };
}

/**
 * Lightweight thread-deletion cascade hook usable from orchestration lifecycle layers below
 * `ActionService` without introducing a circular service dependency.
 */
export const invalidateBottegaActionsForThread = (
  sql: SqlClient.SqlClient,
  threadId: string,
  now: string,
): Effect.Effect<void> =>
  sql`
    UPDATE bottega_actions
    SET invalidated_at = ${now}, updated_at = ${now}
    WHERE source_thread_id = ${threadId}
      AND invalidated_at IS NULL
  `.pipe(Effect.asVoid, Effect.ignore);

/**
 * Lightweight checkpoint-rollback cascade hook usable from `CheckpointRollbackService` without
 * introducing a circular dependency on `ActionService`.
 */
export const invalidateBottegaActionsForRuns = (
  sql: SqlClient.SqlClient,
  threadId: string,
  runIds: ReadonlyArray<string>,
  now: string,
): Effect.Effect<void> =>
  runIds.length === 0
    ? Effect.void
    : sql`
        UPDATE bottega_actions
        SET invalidated_at = ${now}, updated_at = ${now}
        WHERE source_thread_id = ${threadId}
          AND source_run_id IN ${sql.in(runIds)}
          AND invalidated_at IS NULL
      `.pipe(Effect.asVoid, Effect.ignore);

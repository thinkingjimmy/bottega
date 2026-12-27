/**
 * [INPUT]: The Bottega migration runner of the host state database and `recreateMessageSearchTriggers`.
 * [OUTPUT]: Host persistence tables and indexes for Bottega Inline Questions (`bottega_inline_questions`, `bottega_inline_question_entries`, `bottega_inline_question_thread_cursors`) and refreshed FTS5 triggers excluding `$.lineage.inlineQuestion` hidden branches.
 * [POS]: Migration 014 in Bottega's independent host migration ledger (`bottega_host_migrations`).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { recreateMessageSearchTriggers } from "../../orchestration-v2/messageSearchIndex.ts";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_inline_questions (
      id TEXT PRIMARY KEY,
      main_thread_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      turn_ordinal INTEGER NOT NULL,
      anchor_version INTEGER NOT NULL DEFAULT 1,
      anchor_text TEXT NOT NULL,
      anchor_start INTEGER NOT NULL,
      anchor_end INTEGER NOT NULL,
      anchor_prefix TEXT NOT NULL,
      anchor_suffix TEXT NOT NULL,
      anchor_state TEXT NOT NULL CHECK (anchor_state IN ('anchored', 'orphaned')),
      provider_instance_id TEXT NOT NULL,
      model_selection_json TEXT NOT NULL,
      unread_count INTEGER NOT NULL DEFAULT 0,
      resolved_at TEXT,
      invalidated_by_rollback_at TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_inline_questions_main_active
      ON bottega_inline_questions (main_thread_id, deleted_at, invalidated_by_rollback_at, turn_ordinal)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_inline_questions_message
      ON bottega_inline_questions (main_thread_id, message_id)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_inline_question_entries (
      id TEXT PRIMARY KEY,
      question_id TEXT NOT NULL REFERENCES bottega_inline_questions(id) ON DELETE CASCADE,
      main_thread_id TEXT NOT NULL,
      client_request_id TEXT NOT NULL,
      queue_order INTEGER NOT NULL,
      user_text TEXT NOT NULL,
      assistant_text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'streaming', 'completed', 'failed', 'cancelled')),
      execution_path TEXT CHECK (execution_path IN ('native_fork', 'portable_context', 'first_turn_direct')),
      snapshot_event_log_id TEXT,
      snapshot_event_sequence INTEGER NOT NULL,
      snapshot_main_run_ordinal INTEGER NOT NULL,
      snapshot_main_run_id TEXT,
      snapshot_native_fork_turn_id TEXT,
      snapshot_main_item_ordinal INTEGER NOT NULL,
      snapshot_source_message_id TEXT NOT NULL,
      snapshot_source_delta_seq INTEGER,
      snapshot_source_raw_offset INTEGER NOT NULL,
      snapshot_source_text TEXT,
      snapshot_streaming_items_json TEXT,
      snapshot_legacy_message_ids_json TEXT,
      snapshot_prior_entry_ids_json TEXT NOT NULL DEFAULT '[]',
      snapshot_invalidated_at TEXT,
      omitted_context_notice TEXT,
      ephemeral_thread_id TEXT,
      provider_run_id TEXT,
      error_code TEXT,
      error_message TEXT,
      read_at TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT
    )
  `;

  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inline_question_entries_idempotency
      ON bottega_inline_question_entries (main_thread_id, client_request_id)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_inline_question_entries_queue
      ON bottega_inline_question_entries (main_thread_id, status, queue_order)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_inline_question_entries_question
      ON bottega_inline_question_entries (question_id, created_at)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_inline_question_thread_cursors (
      main_thread_id TEXT PRIMARY KEY,
      last_event_seq INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `;

  // Rebuild active shell and project settled covering indexes with $.lineage.inlineQuestion so
  // listActiveShellIndex, listActiveThreadPage, and awareness reads exclude hidden inline question
  // branches without parsing thread payloads.
  yield* sql`DROP INDEX IF EXISTS orchestration_v2_projection_threads_active_shell_idx`;
  yield* sql`
    CREATE INDEX orchestration_v2_projection_threads_active_shell_idx
    ON orchestration_v2_projection_threads(
      updated_at,
      thread_id,
      project_id,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.relationshipToParent') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.parentThreadId') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.rootThreadId') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.sideChat') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.workflowStep') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.inlineQuestion') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.delegatedFrom.environmentId') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.delegatedFrom.threadId') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.delegatedFrom.title') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.settledOverride') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.settledAt') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.pinnedAt') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.pinOrderKey') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.snoozedUntil') END,
      CASE WHEN json_valid(payload_json) THEN json_type(payload_json, '$.pullRequests[0]') END
    )
    WHERE deleted_at IS NULL AND archived_at IS NULL
  `;
  yield* sql`DROP INDEX IF EXISTS orchestration_v2_projection_threads_project_settled_idx`;
  yield* sql`
    CREATE INDEX orchestration_v2_projection_threads_project_settled_idx
    ON orchestration_v2_projection_threads(
      project_id,
      deleted_at,
      archived_at,
      thread_id,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.relationshipToParent') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.rootThreadId') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.sideChat') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.workflowStep') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.lineage.inlineQuestion') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.delegatedFrom.environmentId') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.delegatedFrom.threadId') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.settledOverride') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.settledAt') END
    )
  `;

  // Rebuild FTS5 triggers so existing databases immediately exclude `$.lineage.inlineQuestion` threads.
  yield* recreateMessageSearchTriggers(sql);
});

/**
 * [INPUT]: The Bottega migration runner of the host state database.
 * [OUTPUT]: Host persistence tables and indexes for the unified In-Place Action Cards registry and execution audit/idempotency log.
 * [POS]: Migration 008 in Bottega's independent host migration ledger (`bottega_host_migrations`).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_actions (
      id                 TEXT PRIMARY KEY,
      source_thread_id   TEXT NOT NULL,
      source_run_id      TEXT NOT NULL,
      source_project_id  TEXT NOT NULL,
      artifact_id        TEXT,
      declared_key       TEXT NOT NULL,
      kind               TEXT NOT NULL,
      label              TEXT NOT NULL,
      payload_json       TEXT NOT NULL,
      payload_digest     TEXT NOT NULL,
      declared_side_fx   TEXT NOT NULL DEFAULT 'none',
      expires_at         TEXT,
      status             TEXT NOT NULL DEFAULT 'idle',
      result_json        TEXT,
      error_message      TEXT,
      invalidated_at     TEXT,
      executed_at        TEXT,
      created_at         TEXT NOT NULL,
      updated_at         TEXT NOT NULL,
      UNIQUE(source_thread_id, source_run_id, declared_key)
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_bottega_actions_thread
      ON bottega_actions (source_thread_id, created_at DESC)
      WHERE invalidated_at IS NULL
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_bottega_actions_artifact
      ON bottega_actions (artifact_id, created_at DESC)
      WHERE artifact_id IS NOT NULL AND invalidated_at IS NULL
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_action_executions (
      id                 TEXT PRIMARY KEY,
      action_id          TEXT NOT NULL REFERENCES bottega_actions(id) ON DELETE CASCADE,
      client_request_id  TEXT NOT NULL,
      caller_session_id  TEXT NOT NULL,
      surface            TEXT NOT NULL,
      execution_intent   TEXT NOT NULL,
      status             TEXT NOT NULL,
      edited_title       TEXT,
      edited_text        TEXT,
      result_json        TEXT,
      error_message      TEXT,
      created_at         TEXT NOT NULL,
      completed_at       TEXT,
      UNIQUE(action_id, client_request_id)
    )
  `;
});

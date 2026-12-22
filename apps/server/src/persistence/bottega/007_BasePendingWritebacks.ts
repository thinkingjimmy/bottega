/**
 * [INPUT]: The Bottega migration runner of the host state database.
 * [OUTPUT]: Host persistence table and partial unique indexes for armed, bound, and crash-recoverable Base attachment writebacks.
 * [POS]: Migration 007 in Bottega's independent host migration ledger (`bottega_host_migrations`).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_base_pending_writebacks (
      id                   TEXT PRIMARY KEY,
      thread_id            TEXT NOT NULL,
      run_id               TEXT NOT NULL,
      project_id           TEXT NOT NULL,
      table_name           TEXT NOT NULL,
      table_id             TEXT NOT NULL,
      row_key_json         TEXT NOT NULL,
      record_revision      TEXT NOT NULL,
      column_name          TEXT NOT NULL,
      position             TEXT NOT NULL,
      operation_id         TEXT NOT NULL UNIQUE,
      request_hash         TEXT NOT NULL,
      display_name         TEXT,
      request_id           TEXT,
      source_item_id       TEXT,
      thread_attachment_id TEXT,
      project_file_id      TEXT,
      project_file_type    TEXT,
      project_file_size    INTEGER,
      committed_at         TEXT,
      state                TEXT NOT NULL,
      retry_count          INTEGER NOT NULL DEFAULT 0,
      last_error           TEXT,
      created_at           TEXT NOT NULL,
      updated_at           TEXT NOT NULL
    ) WITHOUT ROWID
  `;
  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_base_pending_item
      ON bottega_base_pending_writebacks (thread_id, run_id, source_item_id)
      WHERE source_item_id IS NOT NULL
  `;
  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_base_pending_req
      ON bottega_base_pending_writebacks (thread_id, run_id, request_id)
      WHERE request_id IS NOT NULL
  `;
  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_base_pending_unbound
      ON bottega_base_pending_writebacks (thread_id, run_id)
      WHERE state = 'armed' AND request_id IS NULL AND source_item_id IS NULL
  `;
});

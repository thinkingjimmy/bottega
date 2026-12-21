/**
 * [INPUT]: The Bottega migration runner of the host state database.
 * [OUTPUT]: Host persistence tables and indexes for project move leases, moved-out archives, incoming transfers, and origin mappings.
 * [POS]: Migration 005 in Bottega's independent host migration ledger (`bottega_host_migrations`).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // 1. Source-side active move lease: project_id primary key guarantees one active move per project.
  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_project_move_outgoing (
      project_id                  TEXT PRIMARY KEY,
      move_id                     TEXT NOT NULL UNIQUE,
      target_environment_id       TEXT NOT NULL,
      target_label                TEXT NOT NULL,
      phase                       TEXT NOT NULL,
      cancel_requested            INTEGER NOT NULL DEFAULT 0,
      strip_git                   INTEGER NOT NULL DEFAULT 0,
      saved_enabled_task_ids_json TEXT NOT NULL,
      saved_auto_pull             INTEGER NOT NULL DEFAULT 0,
      staging_dir                 TEXT,
      manifest_sha256             TEXT,
      total_bytes                 INTEGER NOT NULL DEFAULT 0,
      chunk_size                  INTEGER NOT NULL DEFAULT 8388608,
      uploaded_chunks             INTEGER NOT NULL DEFAULT 0,
      total_chunks                INTEGER NOT NULL DEFAULT 0,
      target_project_id           TEXT,
      last_error                  TEXT,
      created_at                  TEXT NOT NULL,
      updated_at                  TEXT NOT NULL
    ) WITHOUT ROWID
  `;
  // 2. Source-side read-only archive record (avoids ProjectService.delete cascading threads).
  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_project_move_moved_out (
      project_id            TEXT PRIMARY KEY,
      workspace_root        TEXT NOT NULL,
      move_id               TEXT NOT NULL UNIQUE,
      target_environment_id TEXT NOT NULL,
      target_label          TEXT NOT NULL,
      target_project_id     TEXT NOT NULL,
      moved_at              TEXT NOT NULL
    ) WITHOUT ROWID
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_bottega_project_move_moved_out_root
      ON bottega_project_move_moved_out (workspace_root)
  `;
  // 3. Target-side receive log, idempotency ledger, and abort tombstones.
  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_project_move_incoming (
      move_id               TEXT PRIMARY KEY,
      source_environment_id TEXT NOT NULL,
      source_label          TEXT NOT NULL,
      source_project_id     TEXT NOT NULL,
      source_title          TEXT NOT NULL,
      state                 TEXT NOT NULL,
      staging_dir           TEXT,
      final_dir             TEXT,
      target_project_id     TEXT,
      manifest_json         TEXT NOT NULL,
      total_bytes           INTEGER NOT NULL,
      chunk_size            INTEGER NOT NULL,
      total_chunks          INTEGER NOT NULL,
      received_chunks_json  TEXT NOT NULL,
      error_code            TEXT,
      error_message         TEXT,
      created_at            TEXT NOT NULL,
      updated_at            TEXT NOT NULL
    ) WITHOUT ROWID
  `;
  // 4. Target-side bidirectional origin mapping for offline clients and mobile recovery.
  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_project_move_origin (
      project_id            TEXT PRIMARY KEY,
      move_id               TEXT NOT NULL UNIQUE,
      source_environment_id TEXT NOT NULL,
      source_label          TEXT NOT NULL,
      source_project_id     TEXT NOT NULL,
      moved_at              TEXT NOT NULL,
      UNIQUE (source_environment_id, source_project_id)
    ) WITHOUT ROWID
  `;
});

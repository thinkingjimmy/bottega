/**
 * [INPUT]: SqlClient for the Bottega host persistence database.
 * [OUTPUT]: Durable registry of isolated App datasets (with permanent deletion tombstones) and per-project table-level read-only grants.
 * [POS]: Host migration 014. Keeps deleted dataIds permanently tombstoned so reinstalls or other devices cannot silently hijack deleted data.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_app_data (
    data_id      TEXT PRIMARY KEY,
    app_id       TEXT NOT NULL,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    time_zone    TEXT NOT NULL DEFAULT 'UTC',
    quota_bytes  INTEGER NOT NULL DEFAULT 268435456,
    status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    deleted_at   TEXT
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS idx_bottega_app_data_status_app
    ON bottega_app_data (status, app_id, updated_at DESC)`;

  yield* sql`CREATE TABLE IF NOT EXISTS bottega_app_data_grants (
    data_id             TEXT NOT NULL,
    project_id          TEXT NOT NULL,
    allowed_tables_json TEXT NOT NULL,
    granted_at          TEXT NOT NULL,
    revoked_at          TEXT,
    PRIMARY KEY (data_id, project_id)
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS idx_bottega_app_data_grants_project
    ON bottega_app_data_grants (project_id, revoked_at)`;
});

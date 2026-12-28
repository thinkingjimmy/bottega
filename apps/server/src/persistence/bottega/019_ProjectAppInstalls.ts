/**
 * [INPUT]: Bottega host SQLite registry.
 * [OUTPUT]: Project installation, immutable snapshots, and per-root project approvals.
 * [POS]: Host migration 019. Space installs retain the original NOT NULL data_id constraint.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_project_installs (
    installation_id TEXT PRIMARY KEY, package_id TEXT UNIQUE NOT NULL, owner_source TEXT UNIQUE NOT NULL,
    snapshot_id TEXT NOT NULL, activation_id TEXT NOT NULL, installed_at TEXT NOT NULL
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_project_snapshots (
    installation_id TEXT NOT NULL REFERENCES bottega_project_installs ON DELETE CASCADE,
    snapshot_id TEXT NOT NULL, version TEXT NOT NULL, sha256 TEXT NOT NULL,
    schema_version INTEGER NOT NULL, manifest_json TEXT NOT NULL, installed_at TEXT NOT NULL,
    PRIMARY KEY (installation_id, snapshot_id)
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_project_bindings (
    installation_id TEXT NOT NULL REFERENCES bottega_project_installs ON DELETE CASCADE,
    binding_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, root_identity TEXT NOT NULL,
    activation_id TEXT NOT NULL, grant_revision INTEGER NOT NULL,
    read_json TEXT NOT NULL, write_json TEXT NOT NULL,
    denied_reads TEXT NOT NULL, denied_writes TEXT NOT NULL,
    view_only INTEGER NOT NULL CHECK(view_only IN (0,1)),
    UNIQUE (installation_id, project_id)
  )`;
});

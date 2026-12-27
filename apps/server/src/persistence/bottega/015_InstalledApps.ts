/**
 * [INPUT]: SqlClient for the Bottega host persistence database.
 * [OUTPUT]: Durable registry of installed external App packages and their verified local version snapshots.
 * [POS]: Host migration 015. Keeps installed App lifecycle cleanly separated from project workspaces and from isolated `bottega_app_data` datasets so uninstalling an App preserves user data.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_installed_apps (
    installation_id      TEXT PRIMARY KEY,
    package_id           TEXT NOT NULL UNIQUE,
    name                 TEXT NOT NULL,
    description          TEXT NOT NULL DEFAULT '',
    icon                 TEXT NOT NULL DEFAULT 'app-window',
    publisher            TEXT NOT NULL,
    repo                 TEXT NOT NULL,
    repo_id              INTEGER NOT NULL,
    active_snapshot_id   TEXT NOT NULL,
    active_version       TEXT NOT NULL,
    active_release_tag   TEXT NOT NULL,
    active_sha256        TEXT NOT NULL,
    data_id              TEXT NOT NULL,
    pinned               INTEGER NOT NULL DEFAULT 0,
    browser_origin       TEXT,
    observe_fingerprint  TEXT,
    manifest_json        TEXT NOT NULL,
    installed_at         TEXT NOT NULL,
    updated_at           TEXT NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS idx_bottega_installed_apps_data
    ON bottega_installed_apps (data_id)`;

  yield* sql`CREATE TABLE IF NOT EXISTS bottega_installed_app_snapshots (
    installation_id      TEXT NOT NULL,
    snapshot_id          TEXT NOT NULL,
    version              TEXT NOT NULL,
    release_tag          TEXT NOT NULL,
    sha256               TEXT NOT NULL,
    schema_version       INTEGER NOT NULL DEFAULT 1,
    observe_fingerprint  TEXT,
    release_notes        TEXT NOT NULL DEFAULT '',
    manifest_json        TEXT NOT NULL,
    installed_at         TEXT NOT NULL,
    PRIMARY KEY (installation_id, snapshot_id),
    FOREIGN KEY (installation_id) REFERENCES bottega_installed_apps(installation_id) ON DELETE CASCADE
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS idx_bottega_installed_app_snapshots_installed_at
    ON bottega_installed_app_snapshots (installation_id, installed_at DESC)`;
});

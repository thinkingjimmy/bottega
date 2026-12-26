/**
 * [INPUT]: The host database with session and pairing tables.
 * [OUTPUT]: Login provenance, durable Connect denial records and the last complete check.
 * [POS]: Keeps a host enrolled across restarts, including after a rollout pauses.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(auth_sessions)`;
  if (!columns.some((column) => column.name === "client_sign_in_id")) {
    yield* sql`ALTER TABLE auth_sessions ADD COLUMN client_sign_in_id TEXT`;
  }
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_connect_mints (
    id TEXT PRIMARY KEY REFERENCES auth_pairing_links(id) ON DELETE CASCADE,
    account TEXT NOT NULL, binding TEXT NOT NULL, login TEXT, expires INTEGER NOT NULL
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_connect_denials (
    account TEXT NOT NULL, device TEXT NOT NULL, login TEXT NOT NULL,
    applied_version INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(account, device, login)
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_connect_check (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    account TEXT, environment TEXT, binding TEXT, version INTEGER, checked_at TEXT,
    observed_at INTEGER, latest_wall INTEGER, elapsed INTEGER, pending INTEGER
  )`;
});

/**
 * [INPUT]: The source host's Base grants and verified page boundaries and database file stamps.
 * [OUTPUT]: Short-lived, content-free page receipts and per-question byte accounting and continuity across reopens.
 * [POS]: Host migration 026. No records, field values or user queries are stored here.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_files (
    path_hash TEXT PRIMARY KEY, owner TEXT NOT NULL, generation TEXT NOT NULL, stamp TEXT
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_pages (
    page_id TEXT PRIMARY KEY, mini TEXT NOT NULL, task_id TEXT NOT NULL,
    next_page TEXT UNIQUE, bytes INTEGER NOT NULL, expires INTEGER NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_pages_by_question ON bottega_base_pages(mini,task_id)`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_pages_expiry ON bottega_base_pages(expires)`;
});

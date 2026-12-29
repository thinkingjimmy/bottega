/**
 * [INPUT]: Host database and opaque references attached to a conversation.
 * [OUTPUT]: Reference-to-selection bindings independent of message labels.
 * [POS]: Keeps search clauses, records and unapproved source identities on the owning computer.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_references(
    ref TEXT PRIMARY KEY,thread_id TEXT NOT NULL,selection_id TEXT NOT NULL,binding_id TEXT,expires INTEGER NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_ref_expiry ON bottega_base_references(expires)`;
  const tasks = yield* sql<{ name: string }>`PRAGMA table_info(bottega_base_tasks)`;
  if (!tasks.some((c) => c.name === "selection_binding"))
    yield* sql`ALTER TABLE bottega_base_tasks ADD COLUMN selection_binding TEXT`;
  const requests = yield* sql<{ name: string }>`PRAGMA table_info(bottega_base_requests)`;
  if (!requests.some((c) => c.name === "locator"))
    yield* sql`ALTER TABLE bottega_base_requests ADD COLUMN locator TEXT`;
});

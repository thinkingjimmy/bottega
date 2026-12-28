/**
 * [INPUT]: Existing App AI history and the project binding ledger.
 * [OUTPUT]: Per-source history and a durable cleanup queue for detached bindings.
 * [POS]: Host migration 021. Settings are a separate store, so cleanup survives restarts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ name: string }>`PRAGMA table_info(bottega_app_ai_calls)`;
  if (!columns.some((c) => c.name === "source_kind")) {
    yield* sql`ALTER TABLE bottega_app_ai_calls ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'project'`;
    yield* sql`ALTER TABLE bottega_app_ai_calls ADD COLUMN owner_source TEXT`;
    yield* sql`ALTER TABLE bottega_app_ai_calls ADD COLUMN installation_id TEXT`;
    yield* sql`ALTER TABLE bottega_app_ai_calls ADD COLUMN binding_id TEXT`;
    yield* sql`ALTER TABLE bottega_app_ai_calls ADD COLUMN reason TEXT`;
    yield* sql`ALTER TABLE bottega_app_ai_calls ADD COLUMN source_key TEXT NOT NULL DEFAULT ''`;
    yield* sql`UPDATE bottega_app_ai_calls SET source_key=json_array('v2','project',project_id,app_id)`;
  }
  yield* sql`CREATE INDEX IF NOT EXISTS bottega_app_ai_source ON bottega_app_ai_calls(source_key,id DESC)`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_app_ai_cleanup(binding_id TEXT PRIMARY KEY)`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS bottega_app_ai_unbound AFTER DELETE ON bottega_project_bindings BEGIN
   DELETE FROM bottega_app_ai_calls WHERE binding_id=OLD.binding_id;
   INSERT OR IGNORE INTO bottega_app_ai_cleanup VALUES(OLD.binding_id);
 END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS bottega_app_ai_rebound AFTER UPDATE OF binding_id ON bottega_project_bindings
 WHEN OLD.binding_id<>NEW.binding_id BEGIN
   DELETE FROM bottega_app_ai_calls WHERE binding_id=OLD.binding_id;
   INSERT OR IGNORE INTO bottega_app_ai_cleanup VALUES(OLD.binding_id);
 END`;
});

/**
 * [INPUT]: SqlClient for the Bottega host persistence database.
 * [OUTPUT]: Adds a persistent schema_version compatibility floor column to bottega_app_data so older package versions cannot downgrade a retained dataset after uninstall.
 * [POS]: Host migration 016. Enforces dataset-level schema compatibility floor across App uninstall/reinstall cycles.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info('bottega_app_data')`;
  if (!columns.some((col) => col.name === "schema_version")) {
    yield* sql`ALTER TABLE bottega_app_data ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 0`;
  }
});

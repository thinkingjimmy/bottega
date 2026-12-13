/**
 * [INPUT]: The host state database with the auth_sessions table.
 * [OUTPUT]: Idempotent migration adding client_environment_id to auth_sessions.
 * [POS]: Persists the linking computer's environmentId on auth sessions so Connect disconnect and remote sign-out can revoke incoming peer links even while the peer is offline.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(auth_sessions)`;
  if (!columns.some((column) => column.name === "client_environment_id")) {
    yield* sql`ALTER TABLE auth_sessions ADD COLUMN client_environment_id TEXT`;
  }
});

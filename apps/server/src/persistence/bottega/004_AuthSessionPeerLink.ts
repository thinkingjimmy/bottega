/**
 * [INPUT]: The host state database with the auth_sessions table.
 * [OUTPUT]: Idempotent migration adding client_peer_link to auth_sessions.
 * [POS]: Persists the peer-link identity of a session so Connect revocation ends every incoming peer link, attributed or not.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(auth_sessions)`;
  if (!columns.some((column) => column.name === "client_peer_link")) {
    yield* sql`ALTER TABLE auth_sessions ADD COLUMN client_peer_link INTEGER NOT NULL DEFAULT 0`;
  }
});

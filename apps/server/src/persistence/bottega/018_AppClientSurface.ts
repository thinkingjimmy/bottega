/**
 * [INPUT]: Host auth_sessions, including databases with a divergent upstream migration 41.
 * [OUTPUT]: Nullable client surface for host-enforced App availability.
 * [POS]: Bottega host migration 018. Never infer a UI from a device label.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ name: string }>`PRAGMA table_info(auth_sessions)`;
  if (!columns.some(({ name }) => name === "client_surface")) {
    yield* sql`ALTER TABLE auth_sessions ADD COLUMN client_surface TEXT`;
  }
  yield* sql`UPDATE auth_sessions SET client_surface = CASE
     WHEN method = 'browser-session-cookie' THEN 'web'
     WHEN method = 'bearer-access-token' AND subject = 'desktop-bootstrap' THEN 'desktop'
     END
    WHERE client_surface IS NULL AND (method = 'browser-session-cookie'
      OR (method = 'bearer-access-token' AND subject = 'desktop-bootstrap'))`;
});

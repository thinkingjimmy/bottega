/**
 * [INPUT]: The host's outgoing peer links and the public session id issued by each receiver.
 * [OUTPUT]: Outstanding revocations by receiver and old session, without credentials or addresses.
 * [POS]: Host migration 012. A row replacement or deletion and its pending receipt commit together.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(peer_environment_links)`;
  if (!columns.some((column) => column.name === "peer_session_id")) {
    yield* sql`ALTER TABLE peer_environment_links ADD COLUMN peer_session_id TEXT`;
  }
  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_pending_peer_revocations (
      environment_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      PRIMARY KEY (environment_id, session_id)
    )
  `;
  // A warning from migration 011 belongs to a retired grant, never to the current link.
  yield* sql`
    INSERT INTO bottega_pending_peer_revocations (environment_id, session_id)
    SELECT environment_id, 'unverified:' || lower(hex(randomblob(16)))
    FROM peer_environment_links AS links
    WHERE revocation_error IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM bottega_pending_peer_revocations WHERE environment_id = links.environment_id
    )
  `;
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS bottega_peer_link_deleted
    AFTER DELETE ON peer_environment_links WHEN OLD.peer_session_id IS NOT NULL
    BEGIN
      INSERT OR IGNORE INTO bottega_pending_peer_revocations (environment_id, session_id)
      VALUES (OLD.environment_id, OLD.peer_session_id);
    END
  `;
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS bottega_peer_link_replaced
    AFTER UPDATE OF peer_session_id ON peer_environment_links
    WHEN OLD.peer_session_id IS NOT NULL AND OLD.peer_session_id IS NOT NEW.peer_session_id
    BEGIN
      INSERT OR IGNORE INTO bottega_pending_peer_revocations (environment_id, session_id)
      VALUES (OLD.environment_id, OLD.peer_session_id);
    END
  `;
});

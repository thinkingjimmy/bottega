/**
 * [INPUT]: Existing outgoing links and their last call errors.
 * [OUTPUT]: Separate route candidates, authorization failures and unresolved revocations.
 * [POS]: Bottega host migration for directional peer recovery.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Save the intent before a remote launch. Remove the payload once the local task exists.
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_peer_launches (
    command_id TEXT PRIMARY KEY, environment_id TEXT NOT NULL, parent_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL, pending_json TEXT, task_id TEXT,
    CHECK ((pending_json IS NULL) != (task_id IS NULL))
  )`;
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(peer_environment_links)`;
  const has = (name: string) => columns.some((column) => column.name === name);
  if (!has("candidate_urls_json"))
    yield* sql`ALTER TABLE peer_environment_links ADD COLUMN candidate_urls_json TEXT NOT NULL DEFAULT '[]'`;
  if (!has("route_revision"))
    yield* sql`ALTER TABLE peer_environment_links ADD COLUMN route_revision TEXT NOT NULL DEFAULT ''`;
  if (!has("managed_routes"))
    yield* sql`ALTER TABLE peer_environment_links ADD COLUMN managed_routes INTEGER NOT NULL DEFAULT 0`;
  if (!has("blocked_reason"))
    yield* sql`ALTER TABLE peer_environment_links ADD COLUMN blocked_reason TEXT`;
  if (!has("revocation_error"))
    yield* sql`ALTER TABLE peer_environment_links ADD COLUMN revocation_error TEXT`;
  yield* sql`UPDATE peer_environment_links SET route_revision = lower(hex(randomblob(16))) WHERE route_revision = ''`;
  yield* sql`
    UPDATE peer_environment_links SET revocation_error = last_error, last_error = NULL
    WHERE last_error LIKE 'Previous access session could not be revoked on %'
  `;
});

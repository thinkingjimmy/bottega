/**
 * [INPUT]: The host state database.
 * [OUTPUT]: Saved composer prompts and IDs of consumed entries.
 * [POS]: Installs the durable stash used by connected computers.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Keep the winning request ID so a client can recover a take whose reply was lost.
  yield* sql`CREATE TABLE bottega_prompt_stash (
    id TEXT PRIMARY KEY NOT NULL,
    entry TEXT,
    taken_by TEXT,
    CHECK ((entry IS NULL) = (taken_by IS NOT NULL))
  )`;
  yield* sql`CREATE INDEX bottega_prompt_stash_live ON bottega_prompt_stash(id) WHERE entry IS NOT NULL`;
});

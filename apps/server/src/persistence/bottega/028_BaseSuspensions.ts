/**
 * [INPUT]: Client suspensions received before the source's signed activation receipt.
 * [OUTPUT]: Durable pauses scoped to a source, grant version and recipient profile.
 * [POS]: Prevents a delayed activation from waking a stopped read on the recipient.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_suspensions (
    pro TEXT NOT NULL, grant_id TEXT NOT NULL, version INTEGER NOT NULL, profile TEXT NOT NULL,
    PRIMARY KEY(pro, grant_id, version, profile)
  ) WITHOUT ROWID`;
});

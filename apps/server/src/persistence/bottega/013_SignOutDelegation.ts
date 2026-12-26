/**
 * [INPUT]: A local sign-out and the peer session retired by it.
 * [OUTPUT]: A revocation-only reference to the existing credential in the local secret store.
 * [POS]: Host migration 013. No secret value goes in the receipt or back to Connect.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_sign_out_delegations (
    account TEXT NOT NULL, version INTEGER NOT NULL,
    environment_id TEXT NOT NULL, session_id TEXT NOT NULL,
    secret_name TEXT NOT NULL, urls_json TEXT NOT NULL,
    PRIMARY KEY (account, version),
    UNIQUE (environment_id, session_id)
  )`;
});

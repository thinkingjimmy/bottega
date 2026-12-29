/**
 * [INPUT]: Authenticated host profiles and client public key fingerprints.
 * [OUTPUT]: Durable evidence of explicit or transport-verified Base enrollment.
 * [POS]: Session renewal still requires the active session and the enrolled signing key.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_enrollments (
    fingerprint TEXT NOT NULL, profile TEXT NOT NULL, PRIMARY KEY(fingerprint, profile)
  ) WITHOUT ROWID`;
});

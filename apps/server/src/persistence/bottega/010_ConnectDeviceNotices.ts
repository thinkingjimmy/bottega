/**
 * [INPUT]: The host trust registry in auth_connect_devices.
 * [OUTPUT]: A current event per trusted key and short-lived invalidations for retired events.
 * [POS]: Notice metadata has no role in granting or renewing access.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bottega_connect_notices (
      event_id TEXT PRIMARY KEY,
      proof_key_thumbprint TEXT NOT NULL,
      user_id TEXT,
      sign_in_id TEXT,
      occurred_at INTEGER NOT NULL,
      approved INTEGER NOT NULL,
      reauthorized INTEGER NOT NULL,
      retired INTEGER NOT NULL DEFAULT 0
    )
  `;
  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS bottega_connect_notices_active
    ON bottega_connect_notices(proof_key_thumbprint) WHERE retired = 0
  `;
  // Every path that drops trust, including bulk revocation, retires the event atomically.
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS bottega_connect_notice_revoked
    AFTER DELETE ON auth_connect_devices BEGIN
      UPDATE bottega_connect_notices SET retired = 1
      WHERE proof_key_thumbprint = OLD.proof_key_thumbprint AND retired = 0;
    END
  `;
});

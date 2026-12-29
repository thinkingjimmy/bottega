/**
 * [INPUT]: Local suspensions, expired approvals and the original task triggers.
 * [OUTPUT]: Immediate loss of channel privileges and a single continuation per notification.
 * [POS]: Keeps receipts usable while an interrupted answer or revocation is being reconciled.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_suspend_channel AFTER UPDATE OF suspended ON bottega_base_bindings
  WHEN NEW.suspended=1 AND OLD.suspended=0 BEGIN
    UPDATE bottega_base_channels SET state='receipt' WHERE channel_id=NEW.channel_id AND direction='out' AND peer_id=NEW.pro AND state='active';
  END`;
  yield* sql`UPDATE bottega_base_channels SET state='receipt' WHERE direction='out' AND state='active'
   AND channel_id IN (SELECT channel_id FROM bottega_base_bindings WHERE suspended=1)`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_forget_attempt AFTER UPDATE OF attempt_id ON bottega_base_requests
  WHEN NEW.attempt_id IS NULL AND OLD.attempt_id IS NOT NULL BEGIN
    UPDATE bottega_base_channels SET state='retired' WHERE channel_id=OLD.attempt_id AND direction='out' AND state='prepared';
  END`;
});

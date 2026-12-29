/**
 * [INPUT]: Login denials, removed devices, the host task ledger and source grants.
 * [OUTPUT]: Durable retirement and delivery records in the original transaction.
 * [POS]: Keeps Connect and direct Base access independent across session changes and restarts.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_on_connect_sign_out AFTER INSERT ON bottega_connect_denials
    BEGIN
      UPDATE bottega_base_channels SET state='retired'
        WHERE json_extract(trust,'$.kind')='connect' AND json_extract(trust,'$.login')=NEW.login
          AND json_extract(trust,'$.account')=NEW.account AND json_extract(trust,'$.device')=NEW.device;
    END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_on_remove_device AFTER DELETE ON auth_connect_devices
    BEGIN
      UPDATE bottega_base_channels SET state='retired' WHERE json_extract(trust,'$.kind')='direct'
        AND json_extract(trust,'$.device')=OLD.proof_key_thumbprint;
    END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_on_channel_retired AFTER UPDATE OF state ON bottega_base_channels
    WHEN NEW.state='retired' AND OLD.state<>'retired' BEGIN
      UPDATE bottega_base_bindings SET suspended=1 WHERE channel_id=NEW.channel_id AND pro=NEW.peer_id;
      UPDATE bottega_base_grants SET revoked=unixepoch()*1000,version=version+1
        WHERE channel_id=NEW.channel_id AND mini=NEW.peer_id AND revoked IS NULL;
      UPDATE bottega_base_decisions SET state='aborted' WHERE attempt_id=NEW.channel_id AND mini=NEW.peer_id AND state='prepared';
    END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_on_grant_revoked AFTER UPDATE OF revoked ON bottega_base_grants
    WHEN OLD.revoked IS NULL AND NEW.revoked IS NOT NULL BEGIN
      DELETE FROM bottega_base_read_records WHERE grant_id=NEW.grant_id;
      UPDATE bottega_base_channels SET state='receipt' WHERE direction='in' AND channel_id=NEW.channel_id AND state='active';
      INSERT OR IGNORE INTO bottega_base_outbox(event_id,kind,ref)
        VALUES('revoke:'||NEW.grant_id||':'||OLD.version,'revoke',NEW.grant_id);
    END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_on_question_end AFTER UPDATE OF state ON bottega_base_tasks
    WHEN NEW.state='ended' AND OLD.state<>'ended' BEGIN
      INSERT OR IGNORE INTO bottega_base_outbox(event_id,kind,ref)
        SELECT 'close:'||binding_id,'close',binding_id FROM bottega_base_bindings WHERE task_id=NEW.task_id;
      UPDATE bottega_base_bindings SET suspended=1 WHERE task_id=NEW.task_id;
    END`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_outbox_pending ON bottega_base_outbox(kind,ref) WHERE delivered IS NULL`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_request_status ON bottega_base_requests(state,updated)`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_agent_tasks ON bottega_base_tasks(state,asked)`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_grant_status ON bottega_base_grants(channel_id,revoked)`;
});

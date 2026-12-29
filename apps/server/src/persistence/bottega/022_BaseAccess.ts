/**
 * [INPUT]: Host SQLite, including the table-name-only App grants and verified installation registry.
 * [OUTPUT]: Source identities, task epochs, decisions, grants, channel pins, replay guards and delivery outbox.
 * [POS]: Host migration 022. No source database is opened while migrating the host.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_projects (
    project_id TEXT PRIMARY KEY, root TEXT NOT NULL, generation TEXT NOT NULL UNIQUE
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_sources (
    source_id TEXT PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL, instance TEXT NOT NULL,
    generation INTEGER NOT NULL, retired INTEGER NOT NULL DEFAULT 0, UNIQUE(kind,target,generation)
  )`;
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS base_live_source ON bottega_base_sources(kind,target) WHERE retired=0`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_selections (
    selection_id TEXT PRIMARY KEY, source_id TEXT NOT NULL, session_id TEXT NOT NULL,
    scope TEXT NOT NULL, expires INTEGER NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_selection_expiry ON bottega_base_selections(expires)`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_tasks (
    task_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, message_id TEXT NOT NULL, project_id TEXT NOT NULL,
    generation TEXT NOT NULL, origin TEXT NOT NULL, asked INTEGER NOT NULL, scratch INTEGER NOT NULL,
    session_id TEXT, provider TEXT, run_id TEXT, epoch INTEGER NOT NULL, task_ref TEXT UNIQUE,
    state TEXT NOT NULL, selection_id TEXT, UNIQUE(thread_id,message_id)
  )`;
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS base_live_task ON bottega_base_tasks(thread_id) WHERE state <> 'ended'`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_requests (
    request_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, intent TEXT NOT NULL, digest TEXT NOT NULL,
    state TEXT NOT NULL, version INTEGER NOT NULL, expires INTEGER NOT NULL, attempt_id TEXT UNIQUE,
    attempt TEXT, binding_id TEXT, updated INTEGER NOT NULL, UNIQUE(task_id,digest)
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_decisions (
    mini TEXT NOT NULL, request_id TEXT NOT NULL, attempt_id TEXT NOT NULL, state TEXT NOT NULL,
    digest TEXT NOT NULL, prepared TEXT, session_id TEXT, expires INTEGER NOT NULL, grant_id TEXT,
    PRIMARY KEY(mini,request_id,attempt_id)
  )`;
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS base_decided_once ON bottega_base_decisions(mini,request_id) WHERE state='committed'`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_grants (
    grant_id TEXT PRIMARY KEY, source_id TEXT NOT NULL, table_id TEXT NOT NULL, mini TEXT NOT NULL,
    project_id TEXT NOT NULL, generation TEXT NOT NULL, task_id TEXT, scope TEXT NOT NULL, scheduled INTEGER NOT NULL,
    version INTEGER NOT NULL, expires INTEGER, revoked INTEGER, created INTEGER NOT NULL, channel_id TEXT NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_grants_by_source ON bottega_base_grants(source_id,mini,project_id)`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_bindings (
    binding_id TEXT PRIMARY KEY, pro TEXT NOT NULL, grant_id TEXT NOT NULL, project_id TEXT NOT NULL,
    generation TEXT NOT NULL, task_id TEXT, scheduled INTEGER NOT NULL, version INTEGER NOT NULL,
    summary TEXT NOT NULL, suspended INTEGER NOT NULL DEFAULT 0, expires INTEGER, channel_id TEXT NOT NULL,
    UNIQUE(pro,grant_id)
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_project_bindings ON bottega_base_bindings(project_id,generation,suspended)`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_channels (
    peer_id TEXT NOT NULL, channel_id TEXT NOT NULL, direction TEXT NOT NULL, identity TEXT NOT NULL,
    trust TEXT NOT NULL, routes TEXT NOT NULL, state TEXT NOT NULL, PRIMARY KEY(peer_id,channel_id,direction)
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_nonces (
    sender TEXT NOT NULL, nonce TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(sender,nonce)
  ) WITHOUT ROWID`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_nonce_expiry ON bottega_base_nonces(expires)`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_outbox (
    event_id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, delivered INTEGER
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_previews (
    operation_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, source_id TEXT NOT NULL, session_id TEXT NOT NULL,
    digest TEXT NOT NULL, preview TEXT NOT NULL, expires INTEGER NOT NULL, state TEXT NOT NULL
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_read_records (
    token TEXT PRIMARY KEY, grant_id TEXT NOT NULL, request_id TEXT NOT NULL, task_id TEXT NOT NULL,
    record TEXT NOT NULL, scope TEXT NOT NULL, expires INTEGER NOT NULL
  )`;
  yield* sql`CREATE INDEX IF NOT EXISTS base_read_expiry ON bottega_base_read_records(expires)`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_clients (
    session_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, registered INTEGER NOT NULL
  )`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_app_origins (
    data_id TEXT PRIMARY KEY, package_id TEXT NOT NULL, repo TEXT NOT NULL, release TEXT NOT NULL
  )`;
  yield* sql`INSERT OR IGNORE INTO bottega_base_app_origins SELECT data_id, package_id, repo, active_release_tag
    FROM bottega_installed_apps`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_remember_app AFTER INSERT ON bottega_installed_apps
    BEGIN INSERT OR IGNORE INTO bottega_base_app_origins VALUES(NEW.data_id, NEW.package_id, NEW.repo, NEW.active_release_tag); END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_remember_update AFTER UPDATE ON bottega_installed_apps
    BEGIN INSERT OR REPLACE INTO bottega_base_app_origins VALUES(NEW.data_id, NEW.package_id, NEW.repo, NEW.active_release_tag); END`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_base_legacy_grants AS
    SELECT data_id,project_id,allowed_tables_json,granted_at FROM bottega_app_data_grants WHERE revoked_at IS NULL`;
  yield* sql`UPDATE bottega_app_data_grants SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE revoked_at IS NULL`;

  yield* sql`CREATE TRIGGER IF NOT EXISTS base_close_previous_question AFTER INSERT ON orchestration_v2_projection_messages
    WHEN NEW.role='user' AND NOT EXISTS (SELECT 1 FROM bottega_base_outbox WHERE event_id=NEW.message_id AND kind IN ('resume','resumed'))
    BEGIN
      UPDATE bottega_base_tasks SET state='ended',task_ref=NULL,epoch=epoch+1
      WHERE thread_id=NEW.thread_id AND message_id<>NEW.message_id AND state<>'ended';
    END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_close_provider_epoch AFTER UPDATE OF status ON orchestration_v2_projection_runs
    WHEN OLD.status<>NEW.status AND NEW.status IN ('completed','interrupted','cancelled','failed','rolled_back')
    BEGIN
      UPDATE bottega_base_tasks SET task_ref=NULL,epoch=epoch+1,
        state=CASE WHEN NEW.status='completed' AND
          (EXISTS (SELECT 1 FROM bottega_base_requests r WHERE r.task_id=bottega_base_tasks.task_id
            AND r.state IN ('pending','preparing','confirming','partial','retry','writing','unsupported','update_x'))
           OR EXISTS (SELECT 1 FROM bottega_base_outbox o WHERE o.kind='resume' AND o.ref=bottega_base_tasks.task_id AND o.delivered IS NULL))
          THEN 'waiting' ELSE 'ended' END
      WHERE thread_id=NEW.thread_id AND run_id=NEW.run_id AND state<>'ended';
    END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_retire_dataset AFTER UPDATE OF status ON bottega_app_data
    WHEN NEW.status='deleted' BEGIN
      UPDATE bottega_base_sources SET retired=1 WHERE kind='appData' AND target=NEW.data_id;
      DELETE FROM bottega_base_app_origins WHERE data_id=NEW.data_id;
    END`;
  yield* sql`CREATE TRIGGER IF NOT EXISTS base_retire_permissions AFTER UPDATE OF retired ON bottega_base_sources
    WHEN NEW.retired=1 BEGIN
      UPDATE bottega_base_grants SET revoked=unixepoch()*1000,version=version+1 WHERE source_id=NEW.source_id AND revoked IS NULL;
      DELETE FROM bottega_base_selections WHERE source_id=NEW.source_id;
      UPDATE bottega_base_previews SET state='cancelled' WHERE source_id=NEW.source_id AND state='preview';
    END`;
});

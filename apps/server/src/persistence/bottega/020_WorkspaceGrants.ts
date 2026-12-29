/**
 * [INPUT]: Bottega host SQLite and the published App identity.
 * [OUTPUT]: Durable activation and consent records, invalidated when their project leaves.
 * [POS]: Host migration 020. These records never travel with a project or an install bundle.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_app_file_activations(
    project_id TEXT NOT NULL, app_id TEXT NOT NULL, root_identity TEXT NOT NULL,
    snapshot_id TEXT NOT NULL, activation_id TEXT NOT NULL, pointer TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('switching','ready')), PRIMARY KEY(project_id,app_id))`;
  yield* sql`CREATE TABLE IF NOT EXISTS bottega_app_file_grants(
    project_id TEXT NOT NULL, app_id TEXT NOT NULL, grant_revision INTEGER NOT NULL,
    write_json TEXT NOT NULL, denied_writes TEXT NOT NULL, view_only INTEGER NOT NULL,
    decided_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(project_id,app_id),
    FOREIGN KEY(project_id,app_id) REFERENCES bottega_app_file_activations ON DELETE CASCADE)`;
  const columns = yield* sql<{ name: string }>`PRAGMA table_info(bottega_project_bindings)`;
  if (!columns.some((c) => c.name === "policy_json")) {
    yield* sql`ALTER TABLE bottega_project_bindings ADD COLUMN policy_json TEXT NOT NULL DEFAULT '[]'`;

    // A legacy binding did not record the operations the user actually saw.
    yield* sql`UPDATE bottega_project_bindings SET write_json='[]',grant_revision=grant_revision+1`;
  }
  if (!columns.some((c) => c.name === "decided_at"))
    yield* sql`ALTER TABLE bottega_project_bindings ADD COLUMN decided_at TEXT`;
  for (const [key, condition, id] of [
    [
      "root",
      "AFTER UPDATE OF workspace_root, deleted_at ON projection_projects WHEN OLD.workspace_root IS NOT NEW.workspace_root OR NEW.deleted_at IS NOT NULL",
      "OLD",
    ],
    ["delete", "AFTER DELETE ON projection_projects", "OLD"],
    ["move", "AFTER INSERT ON bottega_project_move_moved_out", "NEW"],
  ]) {
    const table = key === "move" ? "bottega_project_move_moved_out" : "projection_projects";
    if (!(yield* sql`SELECT 1 FROM sqlite_master WHERE type='table' AND name=${table}`).length)
      continue;
    yield* sql.unsafe(`CREATE TRIGGER IF NOT EXISTS bottega_forget_app_files_${key} ${condition} BEGIN
      DELETE FROM bottega_app_file_grants WHERE project_id=${id}.project_id;
      DELETE FROM bottega_app_file_activations WHERE project_id=${id}.project_id;
      DELETE FROM bottega_project_bindings WHERE project_id=${id}.project_id;
    END`);
  }
});

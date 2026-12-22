/**
 * [INPUT]: The host state database.
 * [OUTPUT]: Project-scoped Space folders and typed item membership tables with indexes.
 * [POS]: Installs persistent storage for Space Folders & optional folder Default Design Systems in Bottega's host migration ledger.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE bottega_space_folders (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT,
      name TEXT NOT NULL,
      description TEXT,
      parent_id TEXT REFERENCES bottega_space_folders(id) ON DELETE SET NULL,
      default_design_system_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX idx_bottega_space_folders_project_parent
    ON bottega_space_folders(project_id, parent_id)
  `;
  yield* sql`
    CREATE TABLE bottega_space_folder_items (
      item_kind TEXT NOT NULL CHECK (item_kind IN ('artifact', 'base')),
      item_key TEXT NOT NULL,
      folder_id TEXT NOT NULL REFERENCES bottega_space_folders(id) ON DELETE CASCADE,
      moved_at TEXT NOT NULL,
      PRIMARY KEY (item_kind, item_key)
    )
  `;
  yield* sql`
    CREATE INDEX idx_bottega_space_folder_items_folder_id
    ON bottega_space_folder_items(folder_id)
  `;
});

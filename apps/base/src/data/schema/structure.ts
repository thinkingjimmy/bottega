/**
 * [INPUT]: A table name, purpose, allowed schema change, and the sandbox SDK.
 * [OUTPUT]: Base table creation, atomic board grouping setup, and quoted schema migrations.
 * [POS]: Shared by Base's schema and CSV editors.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RowWriteError, type SelectOption } from "../../core/model/base-values";
import { ensureMetadata } from "../mutations";
import { sdk } from "../sdk";
import { quote } from "../sql";

export const tableNameValid = (value: string) => {
  const name = value.trim();
  return (
    name.length > 0 &&
    name.length <= 512 &&
    !name.includes("\0") &&
    !/^(?:sqlite_|_bottega_|_base_)/i.test(name)
  );
};

export const textLiteral = (value: string) => "'" + value.replaceAll("'", "''") + "'";

export async function addBoardGroupColumn(
  table: string,
  viewId: string,
  name: string,
  options: SelectOption[],
) {
  await ensureMetadata();
  const field = textLiteral(name);
  const board = `id = ${textLiteral(viewId)} AND table_name = ${textLiteral(table)} AND kind = 'kanban'`;
  // The metadata insert rolls the migration back if the board was deleted while the editor was open.
  await sdk.db.migrate({
    name: "base_add_board_group",
    sql: `ALTER TABLE ${quote(table)} ADD COLUMN ${quote(name)} TEXT;
      INSERT INTO _base_fields (table_name,column_name,kind,options)
      VALUES ((SELECT table_name FROM _base_views WHERE ${board}), ${field}, 'select', ${textLiteral(JSON.stringify(options))});
      UPDATE _base_views SET config = json_set(config, '$.groupBy', ${field}) WHERE ${board};`,
  });
}

export async function createTable(name: string, description: string) {
  if (!tableNameValid(name) || !description.trim()) throw new RowWriteError("invalidValue");
  await ensureMetadata();
  const literal = textLiteral(name);
  await sdk.db.migrate({
    name: "base_create_table",
    sql: `CREATE TABLE ${quote(name)} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      status TEXT,
      image TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    INSERT INTO _base_fields (table_name, column_name, kind, position)
    VALUES (${literal}, 'status', 'text', 1), (${literal}, 'image', 'attachment', 2),
      (${literal}, 'created_at', 'date', 3);`,
    tables: [{ name, description }],
  });
}

export type StructureAction = "renameTable" | "deleteTable" | "renameColumn" | "deleteColumn";

export async function changeStructure(
  action: StructureAction,
  table: string,
  column: string,
  name: string,
) {
  const target = quote(table);
  const selected = quote(column);
  const next = quote(name);
  const sql = {
    renameTable: `ALTER TABLE ${target} RENAME TO ${next}`,
    deleteTable: `DROP TABLE ${target}`,
    renameColumn: `ALTER TABLE ${target} RENAME COLUMN ${selected} TO ${next}`,
    deleteColumn: `ALTER TABLE ${target} DROP COLUMN ${selected}`,
  }[action];
  await sdk.db.migrate({ name: "base_change_structure", sql });
}

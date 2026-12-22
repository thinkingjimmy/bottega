/**
 * [INPUT]: Base column and view settings, typed row snapshots, and the writable SDK.
 * [OUTPUT]: Typed row writes, guarded inserts and deletes, saved views with independent column width updates, select-option patches, and schema migrations.
 * [POS]: Persists Base changes in the project database.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isBinaryCell,
  RowWriteError,
  type BaseColumn,
  type BaseRow,
  type ColumnKind,
  type SelectOption,
  type SqlRow,
  type SqlStorage,
  type SqlValue,
} from "../core/model/base-values";
import { normalizeColumnLabel } from "../core/model/column-labels";
import type { View } from "../core/model/views";
import { saveRowChanges, type SaveRowChangesResult, type UpdateFieldKinds } from "./attachments";
import { defaultKind, fieldsTable, viewsTable, type BaseTable } from "./catalog";
import { sdk } from "./sdk";
import { bindCell, quote, rowIdentity, rowSnapshot } from "./sql";

let metadataSetup: Promise<unknown> | undefined;
export async function ensureMetadata() {
  metadataSetup ??= (async () => {
    const tables = new Set((await sdk.db.tables()).map(({ name }) => name));
    if (tables.has(fieldsTable) && tables.has(viewsTable)) return;
    await sdk.db.migrate({
      name: "base_metadata",
      sql: `CREATE TABLE IF NOT EXISTS _base_fields (
        table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,
        options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,
        label TEXT,
        PRIMARY KEY (table_name, column_name)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS _base_views (
        id TEXT PRIMARY KEY, table_name TEXT NOT NULL, name TEXT NOT NULL,
        kind TEXT NOT NULL, config TEXT NOT NULL, position INTEGER NOT NULL
      );`,
      tables: [
        {
          name: fieldsTable,
          description: "How Base displays each column, including field types and choices.",
        },
        {
          name: viewsTable,
          description: "Saved Base views and their JSON configuration for each table.",
        },
      ].filter(({ name }) => !tables.has(name)),
    });
  })().catch((cause: unknown) => {
    metadataSetup = undefined;
    throw cause;
  });
  await metadataSetup;
}

function inputFields(
  table: BaseTable,
  values: SqlRow,
  row?: BaseRow,
  storage?: Record<string, SqlStorage>,
) {
  return table.columns.flatMap((column) => {
    if (column.generated || !Object.hasOwn(values, column.id)) return [];
    const value = values[column.id] ?? null;
    const original = row?.snapshot.find((part) => part.column === column.id)?.storage;
    const type = storage?.[column.id] ?? (isBinaryCell(column, original) ? "blob" : undefined);
    return [
      {
        column,
        value,
        binding: type ? bindCell({ storage: type, value }) : { sql: "?", value },
      },
    ];
  });
}

const missingKey = (value: SqlValue | undefined) => value == null || value === "";

async function hasRow(table: BaseTable, match: ReturnType<typeof rowIdentity>) {
  const { rows } = await sdk.db.query(
    `SELECT 1 FROM ${quote(table.name)} WHERE ${match.text}`,
    match.params,
    { limit: 1 },
  );
  return rows.length > 0;
}

async function rejectUnmatchedWrite(table: BaseTable, row: BaseRow): Promise<never> {
  if (!(await hasRow(table, rowIdentity(table, row)))) throw new RowWriteError("recordDeleted");
  if (!(await hasRow(table, rowSnapshot(table, row)))) throw new RowWriteError("recordChanged");
  throw new RowWriteError("changeFailed");
}

export async function updateRow(
  table: BaseTable,
  row: BaseRow,
  values: SqlRow,
  storage?: Record<string, SqlStorage>,
  fieldKinds?: UpdateFieldKinds,
): Promise<SaveRowChangesResult> {
  return saveRowChanges({ table, row, values, storage, fieldKinds });
}

export async function insertRow(
  table: BaseTable,
  values: SqlRow,
  storage?: Record<string, SqlStorage>,
  fieldKinds?: UpdateFieldKinds,
) {
  if (fieldKinds) {
    for (const column of table.columns) {
      if (!Object.hasOwn(fieldKinds, column.id)) continue;
      const liveKind = column.type === "attachment" ? "attachment" : "non_attachment";
      if (fieldKinds[column.id] !== liveKind) {
        throw new RowWriteError("fieldTypeChanged", column.name);
      }
    }
  }
  const fields = inputFields(table, values, undefined, storage).filter(
    ({ column, value }) => !column.primaryKey || !missingKey(value),
  );
  const keys = table.columns.filter(({ primaryKey }) => primaryKey);
  for (const column of keys) {
    if (
      !column.rowIdAlias &&
      column.notNull &&
      !column.hasDefault &&
      missingKey(values[column.id])
    ) {
      throw new RowWriteError("primaryKeyRequired", column.name);
    }
  }
  const into = `INSERT INTO ${quote(table.name)}`;
  const columns = fields.map(({ column }) => quote(column.id)).join(", ");
  const placeholders = fields.map(({ binding }) => binding.sql).join(", ");
  const sql = fields.length
    ? `${into} (${columns}) VALUES (${placeholders})`
    : `${into} DEFAULT VALUES`;
  const { changes, rejected } = await sdk.db.exec(
    sql,
    fields.map(({ binding }) => binding.value),
    { guard: { kind: "insert", table: table.name } },
  );
  if (changes === 0) {
    if (rejected === "missing_primary_key") {
      throw new RowWriteError("primaryKeyRequired", keys.map(({ name }) => name).join(", "));
    }
    throw new RowWriteError("changeFailed");
  }
}

export async function deleteRow(table: BaseTable, row: BaseRow) {
  if (!row.tableVersion) throw new RowWriteError("tableChanged");
  const original = rowSnapshot(table, row);
  const { changes, rejected } = await sdk.db.exec(
    `DELETE FROM ${quote(table.name)} WHERE ${original.text}`,
    original.params,
    { guard: { kind: "delete", table: table.name, version: row.tableVersion } },
  );
  if (rejected === "table_changed") throw new RowWriteError("tableChanged");
  if (changes === 0) await rejectUnmatchedWrite(table, row);
}

export async function deleteRows(table: BaseTable, rows: readonly BaseRow[]) {
  const version = rows[0]?.tableVersion;
  if (!version || rows.some((row) => row.tableVersion !== version))
    throw new RowWriteError("tableChanged");
  const matches = rows.map((row) => rowIdentity(table, row));
  const { changes, rejected } = await sdk.db.exec(
    `DELETE FROM ${quote(table.name)} WHERE ${matches.map(({ text }) => `(${text})`).join(" OR ")}`,
    matches.flatMap(({ params }) => params),
    { guard: { kind: "delete", table: table.name, version }, expectedChanges: rows.length },
  );
  if (rejected || changes !== rows.length) throw new RowWriteError("tableChanged");
}

export async function addColumn(
  table: BaseTable,
  name: string,
  type: ColumnKind,
  options: SelectOption[],
) {
  const sqlType =
    type === "number"
      ? table.strict
        ? "REAL"
        : "NUMERIC"
      : type === "checkbox"
        ? "INTEGER"
        : "TEXT";
  await sdk.db.migrate({
    name: "base_add_column",
    sql: `ALTER TABLE ${quote(table.name)} ADD COLUMN ${quote(name)} ${sqlType}`,
  });
  if (defaultKind({ name, type: sqlType }) !== type || options.length > 0) {
    await saveField(table, { id: name, hidden: false, type, options });
  }
}

export async function saveField(
  table: BaseTable,
  field: Pick<BaseColumn, "id" | "hidden" | "type"> & {
    options: readonly SelectOption[];
    label?: string | null;
  },
) {
  await ensureMetadata();
  const hasLabel = "label" in field && field.label !== undefined;
  if (hasLabel) {
    await sdk.db.exec(
      `INSERT INTO _base_fields (table_name, column_name, kind, options, hidden, label)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (table_name, column_name)
      DO UPDATE SET kind = excluded.kind, options = excluded.options, hidden = excluded.hidden, label = excluded.label`,
      [
        table.name,
        field.id,
        field.type,
        JSON.stringify(field.options),
        field.hidden,
        normalizeColumnLabel(field.label) ?? null,
      ],
    );
    return;
  }
  await sdk.db.exec(
    `INSERT INTO _base_fields (table_name, column_name, kind, options, hidden)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT (table_name, column_name)
    DO UPDATE SET kind = excluded.kind, options = excluded.options, hidden = excluded.hidden`,
    [table.name, field.id, field.type, JSON.stringify(field.options), field.hidden],
  );
}

export async function updateSelectOption(
  table: BaseTable,
  column: string,
  option: string,
  patch: { label: string } | { color: string | null },
) {
  // Merge only the changed property so another editor's label, color, or option order survives.
  const { changes } = await sdk.db.exec(
    `WITH choice AS MATERIALIZED (
      SELECT f.table_name, f.column_name, '$[' || item.key || ']' AS path, item.value AS original
      FROM _base_fields AS f, json_each(f.options) AS item
      WHERE f.table_name = ? AND f.column_name = ? AND f.kind = 'select' AND json_extract(item.value, '$.value') = ?
      LIMIT 1
    )
    UPDATE _base_fields AS f SET options = json_set(f.options, choice.path, json_patch(choice.original, ?))
    FROM choice WHERE f.table_name = choice.table_name AND f.column_name = choice.column_name`,
    [table.name, column, option, JSON.stringify(patch)],
  );
  if (changes !== 1) throw new RowWriteError("recordChanged");
}

const newViewId = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
    n.toString(16).padStart(8, "0"),
  ).join("");

export async function saveView(
  table: BaseTable,
  view: View,
  resized?: { column: string; width: number },
) {
  const patchWidth = async (id: string, column: string, width: number) => {
    await sdk.db.exec(
      `UPDATE _base_views SET config = json_patch(config, json_object('columnWidths', json_object(?, ?)))
       WHERE id = ? AND table_name = ? AND kind = 'table'`,
      [column, width, id, table.name],
      { expectedChanges: 1 },
    );
    return id;
  };
  if (resized && view.id) return patchWidth(view.id, resized.column, resized.width);
  if (!table.views.length) await ensureMetadata();
  const id = view.id || newViewId();
  const params: SqlValue[] = [
    id,
    table.name,
    view.name,
    view.kind,
    JSON.stringify(view.config),
    table.name,
  ];
  const insert = "INSERT INTO _base_views (id, table_name, name, kind, config, position)";
  const values =
    "?, ?, ?, ?, ?, (SELECT coalesce(max(position), -1)+1 FROM _base_views WHERE table_name = ?)";
  if (resized) {
    // Two clients can resize the same implicit table view before either has received its saved ID.
    const firstTable =
      "SELECT id FROM _base_views WHERE table_name = ? AND kind = 'table' ORDER BY position, id LIMIT 1";
    const { changes } = await sdk.db.exec(
      `${insert} SELECT ${values} WHERE NOT EXISTS (${firstTable})`,
      [...params, table.name],
    );
    if (changes === 1) return id;
    const { rows } = await sdk.db.query<{ id: string }>(firstTable, [table.name]);
    if (!rows[0]) throw new RowWriteError("recordChanged");
    return patchWidth(rows[0].id, resized.column, resized.width);
  }
  await sdk.db.exec(
    `${insert} VALUES (${values})
    ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind,
      config = CASE WHEN excluded.kind = 'table' AND _base_views.kind = 'table'
        AND json_type(_base_views.config, '$.columnWidths') = 'object'
        THEN json_set(excluded.config, '$.columnWidths', json_extract(_base_views.config, '$.columnWidths'))
        ELSE excluded.config END
    WHERE _base_views.table_name = excluded.table_name`,
    params,
  );
  return id;
}

export async function deleteView(table: BaseTable, view: View) {
  await sdk.db.exec("DELETE FROM _base_views WHERE id = ? AND table_name = ?", [
    view.id,
    table.name,
  ]);
}

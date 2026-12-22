/**
 * [INPUT]: ProjectDb's table catalog, _base_fields, and _base_views through the SDK.
 * [OUTPUT]: Base tables, columns, views with resolved board defaults, and the editors' primary-key check.
 * [POS]: Translates SQLite and optional metadata into the migrated Base model.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  columnKind,
  parseJson,
  selectOptions,
  type BaseColumn,
  type ColumnKind,
  type SqlRow,
} from "../core/model/base-values";
import {
  defaultColumnKind,
  normalizeColumnLabel,
  resolveColumnLabel,
} from "../core/model/column-labels";
import { readView, type View } from "../core/model/views";
import { translateBase } from "../ui/i18n/translate";
import { sdk, type ColumnInfo, type TableSchema } from "./sdk";

export const fieldsTable = "_base_fields";
export const viewsTable = "_base_views";
const internalTables = new Set([fieldsTable, viewsTable]);

export type BaseTable = Omit<TableSchema, "columns"> & { columns: BaseColumn[]; views: View[] };

export const tableHasPrimaryKey = (table: BaseTable) =>
  table.columns.some(({ primaryKey }) => primaryKey);

export function defaultKind(info: Pick<ColumnInfo, "name" | "type">): ColumnKind {
  return defaultColumnKind(info);
}

async function readMetadata(name: string, order: string) {
  const rows: SqlRow[] = [];
  for (;;) {
    const page = await sdk.db.query(`SELECT * FROM "${name}" ORDER BY ${order}`, [], {
      limit: 500,
      offset: rows.length,
    });
    rows.push(...page.rows);
    if (!page.hasMore) return rows;
  }
}

export async function readCatalog(previous: BaseTable[] | undefined, refreshMetadata: boolean) {
  const tables = await sdk.db.tables();
  if (previous && !refreshMetadata) {
    const info = new Map(tables.map((table) => [table.name, table]));
    return previous.flatMap((table) => {
      const current = info.get(table.name);
      if (!current) return [];
      return [
        {
          ...table,
          rowCount: current.rowCount,
          ...(current.tableId !== undefined ? { tableId: current.tableId } : {}),
        },
      ];
    });
  }
  const names = new Set(tables.map((table) => table.name));
  const [fields, views] = await Promise.all([
    names.has(fieldsTable) ? readMetadata(fieldsTable, "position, column_name") : [],
    names.has(viewsTable) ? readMetadata(viewsTable, "position, id") : [],
  ]);
  return tables
    .filter(({ name }) => !internalTables.has(name))
    .map((table): BaseTable => {
      const metadata = new Map(
        fields
          .filter((field) => field.table_name === table.name)
          .map((field) => [field.column_name, field]),
      );
      const columns = table.columns.map((info): BaseColumn => {
        const field = metadata.get(info.name);
        const label = normalizeColumnLabel(field?.label);
        return {
          id: info.name,
          name: resolveColumnLabel(info.name, label, translateBase),
          ...(label !== undefined ? { label } : {}),
          type: columnKind.safeParse(field?.kind).data ?? defaultKind(info),
          sqlType: info.type,
          primaryKey: info.primaryKey,
          notNull: info.notNull,
          ...(info.rowIdAlias && { rowIdAlias: true }),
          ...(info.hasDefault && { hasDefault: true }),
          ...(info.generated && { generated: true }),
          hidden: field?.hidden === 1,
          options: selectOptions.safeParse(parseJson(field?.options)).data ?? [],
        };
      });
      const position = (id: string) =>
        Number(metadata.get(id)?.position ?? Number.POSITIVE_INFINITY);
      columns.sort((a, b) => position(a.id) - position(b.id));
      return {
        ...table,
        columns,
        views: views.flatMap((entry) => {
          if (entry.table_name !== table.name) return [];
          const view = readView({
            id: entry.id,
            name: entry.name,
            kind: entry.kind,
            config: parseJson(entry.config),
          });
          if (!view) return [];
          if (view.kind === "kanban") {
            if (!columns.some((column) => column.id === view.config.groupBy)) {
              view.config.groupBy = columns.find((column) => column.type === "select")?.id ?? "";
            }
            if (!columns.some((column) => !column.hidden && column.id === view.config.cardTitle)) {
              view.config.cardTitle =
                columns.find((column) => !column.hidden && column.type === "text")?.id ?? "";
            }
          }
          return [view];
        }),
      };
    });
}

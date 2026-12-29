/**
 * [INPUT]: Known SQLite column names, view filters, and stable row identity.
 * [OUTPUT]: Bound SQL predicates, exact record identities, and typed snapshots for conditional writes.
 * [POS]: Shared by the query and mutation adapters.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  RowWriteError,
  type BaseRow,
  type SqlCell,
  type SqlField,
  type SqlRow,
  type SqlStorage,
  type SqlValue,
} from "../core/model/base-values";
import type { Filter, Sort } from "../core/model/views";
import type { BaseTable } from "./catalog";
import type { RecordIdentity } from "./sdk";

export const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
export const hasColumn = (table: BaseTable, name: string) =>
  table.columns.some(({ id }) => id === name);
const keyColumns = (table: BaseTable) => table.columns.filter((column) => column.primaryKey);

export function keySignature(parts: readonly Pick<SqlField, "column" | "storage" | "value">[]) {
  return JSON.stringify(
    [...parts]
      .sort((a, b) => (a.column < b.column ? -1 : a.column > b.column ? 1 : 0))
      .map(({ column, storage, value }) => [column, storage, value]),
  );
}
const storageByInitial: Readonly<Record<string, SqlStorage>> = {
  b: "blob",
  i: "integer",
  n: "null",
  r: "real",
  t: "text",
};

export function combineSql(terms: string[], operator: "AND" | "OR" | "||"): string {
  if (terms.length <= 1) return terms[0] ?? "";
  // Keep wide-table expressions within SQLite's expression depth limit.
  const middle = Math.floor(terms.length / 2);
  return `(${combineSql(terms.slice(0, middle), operator)} ${operator} ${combineSql(terms.slice(middle), operator)})`;
}

export function rowProjection(table: BaseTable) {
  const fields = keyColumns(table).length ? table.columns : [];
  const occupied = new Set(table.columns.map(({ id }) => id.toLowerCase()));
  let alias = "__base_storage";
  while (occupied.has(alias)) alias += "_";
  const types = combineSql(
    fields.map(({ id }) => `substr(typeof(${quote(id)}), 1, 1)`),
    "||",
  );
  return {
    columns: types ? `*, ${types} AS ${quote(alias)}` : "*",
    rows(
      values: readonly SqlRow[],
      offset: number,
      tableVersion?: string,
      recordIdentity?: RecordIdentity,
    ): BaseRow[] {
      const hasAlignedRevisions =
        recordIdentity !== undefined && recordIdentity.rowRevisions.length === values.length;
      const tableId = recordIdentity?.tableId ?? table.tableId;
      return values.map((record, index) => {
        const cells = { ...record };
        const storage = String(cells[alias] ?? "");
        delete cells[alias];
        const parts: SqlField[] = [];
        const snapshot = fields.map(({ id, primaryKey }, fieldIndex) => {
          const part = {
            column: id,
            storage: storageByInitial[storage.charAt(fieldIndex)]!,
            value: cells[id] ?? null,
          };
          if (primaryKey) parts.push(part);
          return part;
        });
        const key = parts.length && parts.every(({ value }) => value !== null) ? parts : null;
        const recordRevision =
          key !== null && hasAlignedRevisions ? recordIdentity.rowRevisions[index] : undefined;
        const baseRecord =
          recordRevision && recordIdentity?.records?.length === values.length
            ? recordIdentity.records[index]
            : undefined;
        return {
          ...(baseRecord ? { baseRecord } : {}),
          id: key === null ? `row:${offset + index}` : JSON.stringify(key),
          values: cells,
          key,
          snapshot,
          ...(tableVersion === undefined ? {} : { tableVersion }),
          ...(tableId === undefined ? {} : { tableId }),
          ...(recordRevision === undefined ? {} : { recordRevision }),
        };
      });
    },
  };
}

export function bindCell({ storage, value }: SqlCell): { sql: string; value: SqlValue } {
  if (storage === "blob" && typeof value === "string") {
    let bytes: string;
    try {
      bytes = atob(value);
    } catch {
      throw new RowWriteError("invalidValue");
    }
    const hex = Array.from(bytes, (byte) => byte.charCodeAt(0).toString(16).padStart(2, "0")).join(
      "",
    );
    return { sql: "unhex(?)", value: hex };
  }
  // Unary plus strips CAST affinity so comparisons preserve distinct text and numeric groups.
  if (storage === "integer") {
    return { sql: "+CAST(? AS INTEGER)", value };
  }
  if (storage === "real" && typeof value === "string") {
    return { sql: "+CAST(? AS REAL)", value: value === "Infinity" ? "1e999" : "-1e999" };
  }
  return { sql: "?", value };
}

export function rowIdentity(table: BaseTable, row: Pick<BaseRow, "key">) {
  const keys = keyColumns(table);
  const parts = row.key;
  if (parts === null) {
    throw new RowWriteError("primaryKeyRequired", keys.map(({ name }) => name).join(", "));
  }
  if (
    parts.length !== keys.length ||
    keys.some(({ id }) => !parts.some(({ column }) => column === id))
  ) {
    throw new RowWriteError("recordChanged");
  }
  return matchFields(parts);
}

export function rowSnapshot(table: BaseTable, row: BaseRow) {
  const key = rowIdentity(table, row);
  const keys = new Set(row.key?.map(({ column }) => column));
  const fields = row.snapshot.filter(({ column }) => !keys.has(column));
  const snapshot = matchFields(fields);
  return {
    text: fields.length ? `${key.text} AND ${snapshot.text}` : key.text,
    params: [...key.params, ...snapshot.params],
  };
}

function matchFields(fields: readonly SqlField[]) {
  const params: SqlValue[] = [];
  const terms = fields.map((field) => {
    const { sql, value } = bindCell(field);
    const column = quote(field.column);
    params.push(field.storage, value);
    return `typeof(${column}) = ? AND ${column} COLLATE BINARY IS ${sql}`;
  });
  return { text: combineSql(terms, "AND"), params };
}

export function where(
  table: BaseTable,
  filters: Filter[] = [],
  predicates: { text: string; params?: SqlValue[] }[] = [],
) {
  const clauses = [...predicates];
  for (const filter of filters) {
    if (!hasColumn(table, filter.column)) continue;
    const column = quote(filter.column);
    const value = filter.value ?? null;
    switch (filter.op) {
      case "eq":
        clauses.push({ text: `${column} IS ?`, params: [value] });
        break;
      case "neq":
        clauses.push({ text: `${column} IS NOT ?`, params: [value] });
        break;
      case "gt":
        clauses.push({ text: `${column} > ?`, params: [value] });
        break;
      case "lt":
        clauses.push({ text: `${column} < ?`, params: [value] });
        break;
      case "contains":
        clauses.push({
          text: `instr(lower(CAST(${column} AS TEXT)), lower(?)) > 0`,
          params: [value],
        });
        break;
      case "empty":
        clauses.push({ text: `(${column} IS NULL OR ${column} = '')` });
        break;
      case "not_empty":
        clauses.push({ text: `(${column} IS NOT NULL AND ${column} <> '')` });
        break;
    }
  }
  return {
    text: clauses.length ? ` WHERE ${clauses.map(({ text }) => text).join(" AND ")}` : "",
    params: clauses.flatMap(({ params }) => params ?? []),
  };
}

export function orderBy(table: BaseTable, sort: Sort[] = [], qualifier?: string) {
  const order = new Map<string, Sort["dir"]>();
  for (const item of sort) {
    if (hasColumn(table, item.column)) {
      order.set(item.column, item.dir);
    }
  }
  const keys = keyColumns(table);
  for (const { id } of keys.length ? keys : table.columns) {
    if (!order.has(id)) order.set(id, "asc");
  }
  const prefix = qualifier ? quote(qualifier) + "." : "";
  return order.size
    ? ` ORDER BY ${Array.from(order, ([id, dir]) => `${prefix}${quote(id)} ${dir === "desc" ? "DESC" : "ASC"}`).join(", ")}`
    : "";
}

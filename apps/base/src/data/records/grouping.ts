/**
 * [INPUT]: A grouping column, typed SQLite values, and the active view's filters and sort.
 * [OUTPUT]: Group membership predicates and ordered pages with full filtered group counts.
 * [POS]: Shares SQLite's grouping rules between table rows, subtotals, and Kanban lanes.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  BaseColumn,
  SelectOption,
  SqlCell,
  SqlStorage,
  SqlValue,
} from "../../core/model/base-values";
import type { Filter, Sort } from "../../core/model/views";
import { tableHasPrimaryKey, type BaseTable } from "../catalog";
import { sdk } from "../sdk";
import { bindCell, orderBy, quote, rowProjection, where } from "../sql";
import { hydratePageRows, runWithConsistentIdentity } from "./identity";

export function assignedGroup(value: string, options: readonly SelectOption[]) {
  return options.length
    ? {
        text: `EXISTS (SELECT 1 FROM json_each(?) AS opt WHERE ${value} IS opt.value AND opt.value <> '')`,
        params: [JSON.stringify(options.map((option) => option.value))],
      }
    : { text: `(${value} IS NOT NULL AND ${value} IS NOT '')`, params: [] };
}

export function groupPredicate(table: BaseTable, cell: SqlCell & { column: string }) {
  const field = table.columns.find(({ id }) => id === cell.column);
  const column = `main.${quote(table.name)}.${quote(cell.column)}`;
  if (field?.type === "select" && cell.storage === "null") {
    const assigned = assignedGroup(column, field.options);
    return { text: `NOT ${assigned.text}`, params: assigned.params };
  }
  const { sql, value } = bindCell(cell);
  return { text: `${column} IS ${sql}`, params: [value] };
}

export async function groupedPage(
  table: BaseTable,
  field: BaseColumn,
  options: { filter?: Filter[] | undefined; sort?: Sort[] | undefined },
  limit: number,
  offset: number,
) {
  const used = new Set(table.columns.map(({ id }) => id.toLowerCase()));
  let group = "__base_group";
  while ([group, group + "_type", group + "_count"].some((name) => used.has(name))) group += "_";
  const storage = group + "_type";
  const total = group + "_count";
  const column = `main.${quote(table.name)}.${quote(field.id)}`;
  const declared = field.type === "select" && field.options.length > 0;
  // SQLite chooses one representative for values equal under the column's collation or affinity.
  const canonical = `first_value(${column}) OVER (PARTITION BY ${column})`;
  const declaredOptions = declared
    ? field.options.flatMap((option, index) =>
        option.value !== "" ? [{ index, value: option.value }] : [],
      )
    : [];
  // Keep declared-option bucketing out of SELECT-list subqueries so Connection.query preserves recordIdentity.
  const bucket = declared
    ? declaredOptions.length > 0
      ? `CASE ${declaredOptions.map(({ index }) => `WHEN ${column} IS ? THEN ${index}`).join(" ")} ELSE -1 END`
      : "-1"
    : field.type === "select"
      ? `nullif(${canonical}, '')`
      : canonical;
  const projection = rowProjection(table);
  const filter = where(table, options.filter);
  const order = orderBy(table, options.sort, "members").replace(" ORDER BY ", ", ");
  const hasPrimaryKey = tableHasPrimaryKey(table);
  const sql = `WITH members AS (SELECT ${projection.columns}, ${bucket} AS ${group}
       FROM main.${quote(table.name)}${filter.text})
     SELECT *, typeof(${group}) AS ${storage}, count(*) OVER (PARTITION BY ${group}) AS ${total}
     FROM members ORDER BY ${group}${order}`;
  const params = [...declaredOptions.map(({ value }) => value), ...filter.params];
  return runWithConsistentIdentity(async () => {
    const result = await sdk.db.query(sql, params, {
      limit,
      offset,
      ...(hasPrimaryKey ? { withTableVersion: table.name, withRecordIdentity: table.name } : {}),
    });
    const groups = result.rows.map((record) => {
      const value = record[group] as SqlValue;
      const option = declared ? field.options[Number(value)] : undefined;
      const cell: SqlCell = declared
        ? option
          ? { storage: "text", value: option.value }
          : { storage: "null", value: null }
        : { storage: record[storage] as SqlStorage, value };
      const count = Number(record[total]);
      delete record[group];
      delete record[storage];
      delete record[total];
      return { ...cell, count, ...(option ? { option } : {}) };
    });
    const hydrated = await hydratePageRows(
      table,
      result.rows,
      offset,
      result.tableVersion,
      result.recordIdentity,
    );
    if (!hydrated) return null;
    return {
      rows: hydrated.rows.map((row, i) => ({ ...row, group: groups[i]! })),
      more: result.hasMore,
    };
  });
}

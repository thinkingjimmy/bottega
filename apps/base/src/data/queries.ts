/**
 * [INPUT]: Validated Base view settings and the project database SDK.
 * [OUTPUT]: Filtered and searchable record pages, grouped rows and counts, chart values, and bounded map rows.
 * [POS]: Implements one database query plan per Base view.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  type RecordGroup,
  type SqlCell,
  type SqlValue,
  type SqlStorage,
} from "../core/model/base-values";
import type { Filter, Sort, View } from "../core/model/views";
import { tableHasPrimaryKey, type BaseTable } from "./catalog";
import { sdk } from "./sdk";
import { hydratePageRows, runWithConsistentIdentity } from "./records/identity";
import { recordSearchPredicate } from "./records/search";
import { assignedGroup, groupedPage, groupPredicate } from "./records/grouping";
import { hasColumn, orderBy, quote, rowProjection, where } from "./sql";

export type PageOptions = {
  filter?: Filter[] | undefined;
  sort?: Sort[] | undefined;
  groupBy?: string | undefined;
  search?: string;
};
export type Lane = RecordGroup;
export const lanesPerPage = 50;
const count = (value: SqlValue | undefined) => Number(value ?? 0);

export async function pageRows(
  table: BaseTable,
  options: PageOptions,
  limit: number,
  offset: number,
  lane?: SqlCell & { column: string },
) {
  const group = options.groupBy && table.columns.find(({ id }) => id === options.groupBy);
  if (group && !lane) return groupedPage(table, group, options, limit, offset);
  const predicates = lane ? [groupPredicate(table, lane)] : [];
  if (options.search) predicates.push(recordSearchPredicate(table, options.search));
  const filter = where(table, options.filter, predicates);
  const projection = rowProjection(table);
  const hasPrimaryKey = tableHasPrimaryKey(table);
  const sql = `SELECT ${projection.columns} FROM ${quote(table.name)}${filter.text}${orderBy(table, options.sort)}`;
  return runWithConsistentIdentity(async () => {
    const result = await sdk.db.query(sql, filter.params, {
      limit,
      offset,
      ...(hasPrimaryKey ? { withTableVersion: table.name, withRecordIdentity: table.name } : {}),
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
      rows: hydrated.rows,
      more: result.hasMore,
    };
  });
}

export async function rowCount(table: BaseTable, filters: Filter[] | undefined) {
  if (!filters?.length) return table.rowCount;
  const filter = where(table, filters);
  const { rows } = await sdk.db.query(
    `SELECT count(*) AS total FROM ${quote(table.name)}${filter.text}`,
    filter.params,
  );
  return count(rows[0]?.total);
}

export async function laneGroups(
  table: BaseTable,
  config: Extract<View, { kind: "kanban" }>["config"],
  page: number,
): Promise<{ lanes: Lane[]; page: number; pages: number }> {
  const field = table.columns.find(({ id }) => id === config.groupBy);
  if (!field) return { lanes: [], page: 1, pages: 1 };
  const filter = where(table, config.filter);
  const column = quote(field.id);
  const assigned =
    field.type === "select" ? assignedGroup("observed.value", field.options) : undefined;
  const buckets = assigned
    ? `SELECT value, records, NULL AS position FROM observed WHERE ${assigned.text}
    UNION ALL SELECT NULL, coalesce(sum(records), 0), -1 FROM observed WHERE NOT ${assigned.text}
    HAVING count(*) > 0 OR ${field.notNull || field.primaryKey ? 0 : 1}`
    : "SELECT value, records, NULL AS position FROM observed";
  const { rows } = await sdk.db.query<{
    value: SqlValue;
    storage: SqlStorage;
    total: number | null;
    position: number | null;
    group_count: number;
  }>(
    `WITH observed AS (
      SELECT ${column} AS value, count(*) AS records
      FROM main.${quote(table.name)}${filter.text} GROUP BY ${column}
    ), candidates AS (
      ${buckets}
      UNION ALL
      SELECT coalesce(
        (SELECT observed.value FROM observed WHERE observed.value IS option.value LIMIT 1),
        option.value
      ), 0, option.key FROM json_each(?) AS option
    ), groups AS (
      SELECT value, sum(records) AS total, min(position) AS position
      FROM candidates GROUP BY value
    ), selected AS (
      SELECT value, total, position, typeof(value) AS storage FROM groups
      ORDER BY position IS NULL, position, value LIMIT ? OFFSET ?
    )
    SELECT value, total, storage, position, (SELECT count(*) FROM groups) AS group_count
    FROM (SELECT 1) LEFT JOIN selected ON true ORDER BY position IS NULL, position, value`,
    [
      ...filter.params,
      ...(assigned ? [...assigned.params, ...assigned.params] : []),
      JSON.stringify(field.options.map(({ value }) => value)),
      lanesPerPage,
      (page - 1) * lanesPerPage,
    ],
    { limit: lanesPerPage },
  );
  const pages = Math.max(1, Math.ceil(count(rows[0]?.group_count) / lanesPerPage));
  if (page > pages) return laneGroups(table, config, pages);
  return {
    lanes: rows.flatMap(({ value, storage, total, position }) => {
      if (total === null) return [];
      const option = position === null ? undefined : field.options[position];
      return [{ value, storage, count: total, ...(option ? { option } : {}) }];
    }),
    page,
    pages,
  };
}

export async function chartValues(
  table: BaseTable,
  config: Extract<View, { kind: "chart" }>["config"],
) {
  if (!hasColumn(table, config.x) || !hasColumn(table, config.y.column)) return [];
  const filter = where(table, config.filter);
  const x = quote(config.x);
  const y = quote(config.y.column);
  const { rows } = await sdk.db.query<{ label: SqlValue; value: SqlValue }>(
    `SELECT ${x} AS label, ${config.y.aggregate}(${y}) AS value FROM ${quote(table.name)}${filter.text} GROUP BY ${x} ORDER BY ${x}`,
    filter.params,
    { limit: 500 },
  );
  return rows;
}

export async function mapRows(table: BaseTable, config: Extract<View, { kind: "map" }>["config"]) {
  if (!hasColumn(table, config.location)) return { rows: [], more: false };
  const column = quote(config.location);
  const filter = where(table, config.filter, [
    {
      text: `CASE WHEN json_valid(${column}) THEN json_type(${column}) = 'object'
      AND json_type(${column}, '$.lat') IN ('real','integer')
      AND json_type(${column}, '$.lng') IN ('real','integer')
      AND json_extract(${column}, '$.lat') BETWEEN -90 AND 90
      AND json_extract(${column}, '$.lng') BETWEEN -180 AND 180 ELSE 0 END`,
    },
  ]);
  const projection = rowProjection(table);
  const sql = `SELECT ${projection.columns} FROM ${quote(table.name)}${filter.text}${orderBy(table)}`;
  const hasPrimaryKey = tableHasPrimaryKey(table);
  const pageOptions = hasPrimaryKey
    ? { withTableVersion: table.name, withRecordIdentity: table.name }
    : {};
  return runWithConsistentIdentity(async () => {
    const first = await sdk.db.query(sql, filter.params, { limit: 500, ...pageOptions });
    const firstHydrated = await hydratePageRows(
      table,
      first.rows,
      0,
      first.tableVersion,
      first.recordIdentity,
    );
    if (!firstHydrated) return null;
    if (!first.hasMore) {
      return {
        rows: firstHydrated.rows,
        more: false,
      };
    }
    const last = await sdk.db.query(sql, filter.params, {
      limit: 500,
      offset: 500,
      ...pageOptions,
    });
    const lastHydrated = await hydratePageRows(
      table,
      last.rows,
      first.rows.length,
      last.tableVersion,
      last.recordIdentity,
    );
    if (!lastHydrated) return null;
    const mismatched =
      hasPrimaryKey &&
      (first.tableVersion !== last.tableVersion ||
        (firstHydrated.identity !== undefined &&
          lastHydrated.identity !== undefined &&
          (firstHydrated.identity.tableId !== lastHydrated.identity.tableId ||
            firstHydrated.identity.tableEpoch !== lastHydrated.identity.tableEpoch)));
    if (mismatched) return null;
    return {
      rows: [...firstHydrated.rows, ...lastHydrated.rows],
      more: last.hasMore,
    };
  });
}

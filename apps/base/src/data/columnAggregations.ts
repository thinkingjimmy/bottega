/**
 * [INPUT]: Visible column calculations, table metadata, view filters, and optional group membership.
 * [OUTPUT]: SQLite summaries over all matching rows, including numeric, date, checkbox, percent, and mode metrics.
 * [POS]: Supplies group subtotals, the table footer, its previews, and column statistics.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ColumnKind, SqlCell, SqlValue } from "../core/model/base-values";
import type { Filter, TableCalculation } from "../core/model/views";
import { groupPredicate } from "./records/grouping";
import type { BaseTable } from "./catalog";
import { sdk } from "./sdk";
import { quote, where } from "./sql";

export type ColumnAggregation = { column: string; aggregate: TableCalculation };
export type SummaryValue = number | bigint | string | null;
const limb = 4_294_967_296;

function numericColumn(column: string) {
  // SQLite applies numeric affinity only when the entire text value is a number.
  const value = `CAST(${column} AS NUMERIC)`;
  return `CASE WHEN typeof(${column}) = 'integer' THEN ${column}
    WHEN typeof(${column}) IN ('real', 'text')
    AND ${value} = +${column} AND ${value} BETWEEN -1.7976931348623157e308 AND 1.7976931348623157e308
    THEN ${value} END`;
}

function dateColumn(column: string) {
  // Match parseBaseDate's YYYY-MM-DD[T| ...] rule and let SQLite reject invalid calendar days.
  const day = `substr(${column}, 1, 10)`;
  return `CASE WHEN typeof(${column}) = 'text'
    AND (length(${column}) = 10 OR substr(${column}, 11, 1) IN ('T', ' '))
    AND ${day} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND date(${day}) = ${day}
    THEN ${day} END`;
}

function presentExpression(field: string, columnType: ColumnKind | undefined) {
  if (columnType === "multiselect" || columnType === "attachment") {
    return `CASE WHEN ${field} IS NULL OR ${field} COLLATE BINARY = ''
      OR (typeof(${field}) = 'text' AND json_valid(${field}) AND json_type(${field}) = 'array' AND json_array_length(${field}) = 0)
      THEN NULL ELSE ${field} END`;
  }
  return `nullif(${field} COLLATE BINARY, '')`;
}

function checkedPredicate(field: string) {
  return `((typeof(${field}) IN ('integer', 'real') AND ${field} = 1)
    OR (typeof(${field}) = 'text' AND ${field} COLLATE BINARY IN ('1', 'true')))`;
}

function expression(
  aggregate: TableCalculation,
  field: string,
  columnType: ColumnKind | undefined,
) {
  const present = presentExpression(field, columnType);
  const checked = checkedPredicate(field);
  switch (aggregate) {
    case "filled":
      return `count(${present})`;
    case "empty":
      return `count(*) - count(${present})`;
    case "percentFilled":
      return `CASE WHEN count(*) = 0 THEN NULL ELSE count(${present}) * 100.0 / count(*) END`;
    case "percentEmpty":
      return `CASE WHEN count(*) = 0 THEN NULL ELSE (count(*) - count(${present})) * 100.0 / count(*) END`;
    case "unique":
      return `count(DISTINCT ${present} COLLATE BINARY)`;
    case "mostCommon":
      return `(SELECT v FROM (
        SELECT ${present} AS v FROM matched
        WHERE ${present} IS NOT NULL AND typeof(${field}) <> 'blob'
      ) GROUP BY v COLLATE BINARY ORDER BY count(*) DESC, v COLLATE BINARY ASC LIMIT 1)`;
    case "checked":
      return `count(*) FILTER (WHERE ${checked})`;
    case "unchecked":
      return `count(*) FILTER (WHERE NOT ${checked})`;
    case "percentChecked":
      return `CASE WHEN count(*) = 0 THEN NULL ELSE count(*) FILTER (WHERE ${checked}) * 100.0 / count(*) END`;
    case "percentUnchecked":
      return `CASE WHEN count(*) = 0 THEN NULL ELSE count(*) FILTER (WHERE NOT ${checked}) * 100.0 / count(*) END`;
    case "earliest":
      return `min(${field})`;
    case "latest":
      return `max(${field})`;
    case "dateRange":
      return `CAST(round(julianday(max(${field})) - julianday(min(${field}))) AS INTEGER)`;
    case "avg":
    case "min":
    case "max":
      return `${aggregate}(${field})`;
    case "range":
      return `max(${field}) - min(${field})`;
    case "sum":
      // Splitting integers prevents SQLite SUM overflow and preserves digits across the JSON bridge.
      return `CASE WHEN count(*) FILTER (WHERE typeof(${field}) = 'real') > 0 THEN total(${field})
        ELSE printf('%lld:%lld', sum(${field} / ${limb}) FILTER (WHERE typeof(${field}) = 'integer'),
          sum(${field} % ${limb}) FILTER (WHERE typeof(${field}) = 'integer')) END`;
    case "median":
      return `(SELECT CASE WHEN min(v) = max(v) THEN min(v) ELSE avg(v) END FROM
        (SELECT ${field} AS v, row_number() OVER (ORDER BY ${field}) AS position, count(*) OVER () AS size
         FROM matched WHERE ${field} IS NOT NULL)
        WHERE position BETWEEN (size + 1) / 2 AND (size + 2) / 2)`;
    case "stddev":
      // Center around the minimum first so close 64-bit integers keep their differences.
      return `(SELECT avg((delta - mean) * (delta - mean)) FROM
        (SELECT delta, avg(delta) OVER () AS mean FROM
          (SELECT ${field} - min(${field}) OVER () AS delta FROM matched WHERE ${field} IS NOT NULL)))`;
  }
}

function sourceExpression(quotedColumn: string, aggregate: TableCalculation) {
  switch (aggregate) {
    case "sum":
    case "avg":
    case "median":
    case "min":
    case "max":
    case "range":
    case "stddev":
      return numericColumn(quotedColumn);
    case "earliest":
    case "latest":
    case "dateRange":
      return dateColumn(quotedColumn);
    default:
      return quotedColumn;
  }
}

function summaryValue(value: SqlValue | undefined, aggregate: TableCalculation): SummaryValue {
  if (value === undefined || value === null) return null;
  if (aggregate === "earliest" || aggregate === "latest") {
    return typeof value === "string" ? value : null;
  }
  if (aggregate === "mostCommon") {
    if (typeof value === "string") return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "boolean") return String(value);
    return null;
  }
  if (typeof value === "string") {
    if (aggregate === "sum" && value.includes(":")) {
      const [high, low] = value.split(":");
      return BigInt(high!) * BigInt(limb) + BigInt(low!);
    }
    return /^-?\d+$/.test(value) ? BigInt(value) : null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return aggregate === "stddev" ? Math.sqrt(value) : value;
}

export async function columnAggregations(
  table: BaseTable,
  filters: Filter[] | undefined,
  requests: ColumnAggregation[],
  group?: SqlCell & { column: string },
) {
  if (!requests.length) return [];
  const columnTypes = new Map(table.columns.map(({ id, type }) => [id, type]));
  const filter = where(table, filters, group ? [groupPredicate(table, group)] : []);
  const fields = new Map<string, string>();
  const expressions = requests.map(({ column, aggregate }, index) => {
    const source = sourceExpression(quote(column), aggregate);
    const name = fields.get(source) ?? `v${fields.size}`;
    fields.set(source, name);
    return `${expression(aggregate, name, columnTypes.get(column))} AS r${index}`;
  });
  const projection = [...fields].map(([source, name]) => `${source} AS ${name}`);
  const { rows } = await sdk.db.query(
    `WITH matched AS NOT MATERIALIZED (SELECT ${projection.join(", ")} FROM main.${quote(table.name)}${filter.text})
     SELECT count(*) AS matched_count, ${expressions.join(", ")} FROM matched`,
    filter.params,
  );
  return requests.map(({ aggregate }, index) => summaryValue(rows[0]?.[`r${index}`], aggregate));
}

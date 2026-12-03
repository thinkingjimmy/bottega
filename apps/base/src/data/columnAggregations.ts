/**
 * [INPUT]: Visible column calculations, table metadata, view filters, and optional group membership.
 * [OUTPUT]: SQLite summaries over all matching rows, including exact integer sums.
 * [POS]: Supplies group subtotals, the table footer, its previews, and column statistics.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SqlCell, SqlValue } from "../core/model/base-values";
import type { Filter, TableCalculation } from "../core/model/views";
import { groupPredicate } from "./records/grouping";
import type { BaseTable } from "./catalog";
import { sdk } from "./sdk";
import { quote, where } from "./sql";

type Aggregate = TableCalculation | "count";
export type ColumnAggregation = { column: string; aggregate: Aggregate };
export type SummaryValue = number | bigint | null;
const limb = 4_294_967_296;

function numericColumn(column: string) {
  // SQLite applies numeric affinity only when the entire text value is a number.
  const value = `CAST(${column} AS NUMERIC)`;
  return `CASE WHEN typeof(${column}) = 'integer' THEN ${column}
    WHEN typeof(${column}) IN ('real', 'text')
    AND ${value} = +${column} AND ${value} BETWEEN -1.7976931348623157e308 AND 1.7976931348623157e308
    THEN ${value} END`;
}

function expression(aggregate: Aggregate, field: string) {
  const present = `nullif(${field} COLLATE BINARY, '')`;
  switch (aggregate) {
    case "count":
      return `count(${field})`;
    case "filled":
      return `count(${present})`;
    case "empty":
      return `count(*) - count(${present})`;
    case "unique":
      return `count(DISTINCT ${present})`;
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

const usesRawValue = (aggregate: Aggregate) =>
  aggregate === "count" ||
  aggregate === "filled" ||
  aggregate === "empty" ||
  aggregate === "unique";

function summaryValue(value: SqlValue | undefined, aggregate: Aggregate): SummaryValue {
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
  const filter = where(table, filters, group ? [groupPredicate(table, group)] : []);
  const fields = new Map<string, string>();
  const expressions = requests.map(({ column, aggregate }, index) => {
    const source = usesRawValue(aggregate) ? quote(column) : numericColumn(quote(column));
    const name = fields.get(source) ?? `v${fields.size}`;
    fields.set(source, name);
    return `${expression(aggregate, name)} AS r${index}`;
  });
  const projection = [...fields].map(([source, name]) => `${source} AS ${name}`);
  const { rows } = await sdk.db.query(
    `WITH matched AS NOT MATERIALIZED (SELECT ${projection.join(", ")} FROM main.${quote(table.name)}${filter.text})
     SELECT count(*) AS matched_count, ${expressions.join(", ")} FROM matched`,
    filter.params,
  );
  return requests.map(({ aggregate }, index) => summaryValue(rows[0]?.[`r${index}`], aggregate));
}

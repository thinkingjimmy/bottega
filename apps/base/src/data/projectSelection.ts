/**
 * [INPUT]: A project table, its current view and the rows checked in the grid.
 * [OUTPUT]: A bounded selection for the host, or no selection if the view cannot be represented.
 * [POS]: Maps project filters and measures to the same query the user will review before granting access.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { BaseQuery, ProjectBaseSelection } from "@t3tools/contracts/bottega";
import type { BaseRow } from "../core/model/base-values";
import type { View } from "../core/model/views";
import type { BaseTable } from "./catalog";

export function projectSelection(
  table: BaseTable,
  view: View,
  rows: readonly BaseRow[],
): ProjectBaseSelection | undefined {
  const { tableId } = table;
  if (!tableId || view.config.missingColumns?.length) return;
  const filters: BaseQuery["filters"] = view.config.filter?.map(({ column, op, value }) => ({
    field: column,
    op: op === "neq" ? "ne" : op === "not_empty" ? "notEmpty" : op,
    value: value ?? null,
  }));
  const filtered = filters?.length ? { filters } : {};
  if (view.kind === "chart") {
    if (rows.length) return;
    const { x, y } = view.config;
    return {
      tableId,
      query: { ...filtered, aggregate: { group: x, fn: y.aggregate, field: y.column } },
    };
  }
  if (view.kind !== "table") return;
  const fields = table.columns
    .filter((c) => !c.hidden && !view.config.hiddenColumns?.includes(c.id))
    .map((c) => c.id);
  if (!fields.length) return;
  if (rows.length) {
    const records = [];
    for (const row of rows) {
      // An unavailable record must never turn a selected-row question into a whole-table question.
      if (row.tableId !== tableId || !row.baseRecord) return;
      records.push(row.baseRecord);
    }
    return { tableId, query: { fields }, records };
  }
  const sort = view.config.sort?.map(({ column, dir }) => ({
    field: column,
    desc: dir === "desc",
  }));
  return { tableId, query: { fields, ...filtered, ...(sort?.length ? { sort } : {}) } };
}

/**
 * [INPUT]: The table catalog, the user's search text, and a record route with a typed primary key.
 * [OUTPUT]: A literal field search predicate and an exact single-record read with its write guard.
 * [POS]: Resolves records independently of the pages loaded by the current view.
 * [PROTOCOL]: Update this header when making changes.
 */
import { parseBaseRecordToken } from "@t3tools/contracts/baseRoutes";
import type { BaseTable } from "../catalog";
import { sdk } from "../sdk";
import { combineSql, quote, rowIdentity, rowProjection } from "../sql";

export function recordSearchPredicate(table: BaseTable, text: string) {
  const columns = table.columns.filter(
    (column) =>
      column.primaryKey ||
      (!column.hidden && ["text", "number", "date", "url", "file", "select"].includes(column.type)),
  );
  const terms = columns.map(({ id }) => {
    const c = quote(id);
    return `(typeof(${c}) <> 'blob' AND instr(lower(CAST(${c} AS TEXT)), lower(?)) > 0)`;
  });
  return { text: combineSql(terms, "OR") || "0", params: columns.map(() => text) };
}

export async function findRecord(table: BaseTable, token: string) {
  const key = parseBaseRecordToken(token);
  const fields = table.columns.filter(({ primaryKey }) => primaryKey);
  if (
    !key ||
    key.length !== fields.length ||
    fields.some(({ id }) => !key.some(({ column }) => column === id))
  )
    return null;
  const match = rowIdentity(table, { key });
  const projection = rowProjection(table);
  const result = await sdk.db.query(
    `SELECT ${projection.columns} FROM main.${quote(table.name)} WHERE ${match.text}`,
    match.params,
    { limit: 1, withTableVersion: table.name, withRecordIdentity: table.name },
  );
  return projection.rows(result.rows, 0, result.tableVersion, result.recordIdentity)[0] ?? null;
}

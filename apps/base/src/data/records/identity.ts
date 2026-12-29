/**
 * [INPUT]: A Base table, raw query rows, and the page's tableVersion and optional recordIdentity.
 * [OUTPUT]: Keyed rows with verified tableId/recordRevision, recovering identity when a page contains null primary keys.
 * [POS]: Shared across Base's table, list, gallery, kanban, grouped, and map queries.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RowWriteError, type BaseRow, type SqlRow } from "../../core/model/base-values";
import { tableHasPrimaryKey, type BaseTable } from "../catalog";
import { sdk, type RecordIdentity } from "../sdk";
import { combineSql, keySignature, quote, rowIdentity, rowProjection } from "../sql";

const hydrationBatchSize = 100;

export type PageIdentity = {
  readonly tableId: string;
  readonly tableEpoch: number;
};

export type HydratedPage = {
  readonly rows: BaseRow[];
  readonly identity?: PageIdentity | undefined;
  readonly tableVersion?: string | undefined;
};

// Hydrates keyed rows when a NULL primary key suppresses page-level recordIdentity; returns null on snapshot drift.
export async function hydratePageRows(
  table: BaseTable,
  rawRows: readonly SqlRow[],
  offset: number,
  tableVersion: string | undefined,
  recordIdentity: RecordIdentity | undefined,
): Promise<HydratedPage | null> {
  const projection = rowProjection(table);
  if (!tableHasPrimaryKey(table) || recordIdentity) {
    return {
      rows: projection.rows(rawRows, offset, tableVersion, recordIdentity),
      ...(recordIdentity
        ? { identity: { tableId: recordIdentity.tableId, tableEpoch: recordIdentity.tableEpoch } }
        : {}),
      ...(tableVersion === undefined ? {} : { tableVersion }),
    };
  }

  const projected = projection.rows(rawRows, offset, tableVersion);
  const keyed = projected.filter((row) => row.key !== null);
  // Only pages mixing NULL and non-NULL primary keys can recover suppressed recordIdentity.
  if (keyed.length === 0 || keyed.length === projected.length) {
    return {
      rows: projected,
      ...(tableVersion === undefined ? {} : { tableVersion }),
    };
  }

  const revisionsByKey = new Map<string, Pick<BaseRow, "recordRevision" | "baseRecord">>();
  let identity: PageIdentity | undefined;

  for (let start = 0; start < keyed.length; start += hydrationBatchSize) {
    const batch = keyed.slice(start, start + hydrationBatchSize);
    const matches = batch.map((row) => rowIdentity(table, row));
    const whereClause = combineSql(
      matches.map(({ text }) => `(${text})`),
      "OR",
    );
    const params = matches.flatMap(({ params: matchParams }) => matchParams);
    const result = await sdk.db.query(
      `SELECT ${projection.columns} FROM main.${quote(table.name)} WHERE ${whereClause}`,
      params,
      {
        limit: batch.length,
        withTableVersion: table.name,
        withRecordIdentity: table.name,
      },
    );
    if (tableVersion !== undefined && result.tableVersion !== tableVersion) {
      return null;
    }
    if (!result.recordIdentity) {
      return {
        rows: projected,
        ...(tableVersion === undefined ? {} : { tableVersion }),
      };
    }
    if (!identity) {
      identity = {
        tableId: result.recordIdentity.tableId,
        tableEpoch: result.recordIdentity.tableEpoch,
      };
    } else if (
      identity.tableId !== result.recordIdentity.tableId ||
      identity.tableEpoch !== result.recordIdentity.tableEpoch
    ) {
      return null;
    }
    const hydratedBatch = projection.rows(
      result.rows,
      0,
      result.tableVersion,
      result.recordIdentity,
    );
    for (const row of hydratedBatch) {
      if (row.key && row.recordRevision !== undefined) {
        revisionsByKey.set(keySignature(row.key), {
          recordRevision: row.recordRevision,
          ...(row.baseRecord ? { baseRecord: row.baseRecord } : {}),
        });
      }
    }
  }

  if (!identity) return null;
  const rows = projected.map((row) => {
    if (!row.key) return row;
    const revision = revisionsByKey.get(keySignature(row.key));
    if (!revision) return row;
    return { ...row, tableId: identity.tableId, ...revision };
  });
  if (rows.some((row) => row.key !== null && row.recordRevision === undefined)) {
    return null;
  }
  return {
    rows,
    identity,
    ...(tableVersion === undefined ? {} : { tableVersion }),
  };
}

export async function runWithConsistentIdentity<T>(
  attemptRead: () => Promise<T | null>,
  maxAttempts = 3,
): Promise<T> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const result = await attemptRead();
    if (result !== null) return result;
  }
  throw new RowWriteError("tableChanged");
}

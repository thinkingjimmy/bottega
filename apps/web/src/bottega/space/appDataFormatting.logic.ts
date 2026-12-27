/**
 * [INPUT]: Raw byte counts, SQL identifiers, ISO-8601 timestamps, cell URLs, and ProjectDb table schemas.
 * [OUTPUT]: Pure formatting, safe URL parsing, and primary-key row-deletion SQL helpers for Space App Data views.
 * [POS]: Unit-tested pure logic shared by SpaceAppDataPage, AppDataDeleteDialog, and AppDataRetentionDialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectDbTablesResult } from "@t3tools/contracts/bottega";

const ISO_UTC_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export const SYNTHETIC_ROWID_COLUMN = "__bottega_rowid";

export function formatAppDataBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function quoteSqlIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function isIsoUtcTimestamp(value: unknown): value is string {
  return typeof value === "string" && ISO_UTC_TIMESTAMP_RE.test(value);
}

export function formatAppDataTimestamp(iso: string, timeZone: string, locale: string): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(timestamp));
  } catch {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(timestamp));
  }
}

export function parseSafeExternalUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export type AppDataTableSchema = ProjectDbTablesResult[number];

const SHADOWED_ROWID_NAMES = new Set(["rowid", "_rowid_", "oid", SYNTHETIC_ROWID_COLUMN]);

function hasShadowedRowIdColumn(table: AppDataTableSchema): boolean {
  return table.columns.some((column) => SHADOWED_ROWID_NAMES.has(column.name.toLowerCase()));
}

export function buildAppDataSelectSql(
  table: AppDataTableSchema,
  preferredOrderColumn?: string | null,
): string {
  const pkColumns = table.columns.filter((column) => column.primaryKey);
  const canUseImplicitRowId = pkColumns.length === 0 && !hasShadowedRowIdColumn(table);
  const selectExpr = canUseImplicitRowId
    ? `rowid AS ${quoteSqlIdent(SYNTHETIC_ROWID_COLUMN)}, *`
    : "*";
  const hasPreferred =
    typeof preferredOrderColumn === "string" &&
    table.columns.some((column) => column.name === preferredOrderColumn);
  const orderClause = hasPreferred
    ? ` ORDER BY ${quoteSqlIdent(preferredOrderColumn)} DESC`
    : pkColumns.length > 0
      ? ` ORDER BY ${quoteSqlIdent(pkColumns[0]!.name)} DESC`
      : canUseImplicitRowId
        ? " ORDER BY rowid DESC"
        : "";
  return `SELECT ${selectExpr} FROM ${quoteSqlIdent(table.name)}${orderClause}`;
}

export function buildRowDeleteStatement(
  table: AppDataTableSchema,
  row: Readonly<Record<string, unknown>>,
): {
  readonly sql: string;
  readonly params: ReadonlyArray<string | number | boolean | null>;
} | null {
  const pkColumns = table.columns.filter((column) => column.primaryKey);
  if (pkColumns.length > 0) {
    const conditions: string[] = [];
    const params: Array<string | number | boolean | null> = [];
    for (const column of pkColumns) {
      if (!Object.hasOwn(row, column.name)) return null;
      const value = row[column.name];
      // SQLite allows duplicate NULL values in ordinary PRIMARY KEY columns; require non-null keys for unambiguous single-row deletes.
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        conditions.push(`${quoteSqlIdent(column.name)} = ?`);
        params.push(value);
      } else {
        return null;
      }
    }
    return {
      sql: `DELETE FROM ${quoteSqlIdent(table.name)} WHERE ${conditions.join(" AND ")}`,
      params,
    };
  }

  if (hasShadowedRowIdColumn(table)) return null;
  const rowid = row[SYNTHETIC_ROWID_COLUMN];
  if (typeof rowid === "number" || typeof rowid === "string") {
    return {
      sql: `DELETE FROM ${quoteSqlIdent(table.name)} WHERE rowid = ?`,
      params: [rowid],
    };
  }
  return null;
}

export function buildClearTableStatement(tableName: string): string {
  return `DELETE FROM ${quoteSqlIdent(tableName)}`;
}

export function parsePositiveIntInput(raw: string): {
  readonly ok: boolean;
  readonly value: number | null;
} {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false, value: null };
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return { ok: false, value: null };
  return { ok: true, value: parsed };
}

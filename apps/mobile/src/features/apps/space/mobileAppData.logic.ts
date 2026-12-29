/**
 * [INPUT]: Isolated App dataset summaries, installed App summaries across connected environments, and ProjectDb table schemas.
 * [OUTPUT]: Pure mobile catalog builders, safe URL parsing, timestamp/byte formatting, visible-table filtering, and SQL query/delete helpers for the native Space dataset viewer.
 * [POS]: Decouples native mobile appData and installed-App fallback logic from React Native components; never executes external package scripts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataId,
  AppDataSummary,
  AppDataTableSummary,
  BaseViewScope,
  InstalledAppSummary,
  ProjectDbTablesResult,
} from "@t3tools/contracts/bottega";

const ISO_UTC_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export const MOBILE_SYNTHETIC_ROWID_COLUMN = "__bottega_rowid";

export type SpaceAppDataRouteParams = (
  | { dataId: AppDataId; projectId?: never }
  | { projectId: ProjectId; dataId?: never }
) & {
  readonly environmentId: EnvironmentId;
  readonly initialPermissions?: boolean;
  readonly tableId?: string | undefined;
  readonly result?: BaseViewScope;
  readonly title?: string | undefined;
  readonly installedAppName?: string | undefined;
  readonly dataUnavailable?: boolean | undefined;
};

export interface MobileSpaceAppDataItem {
  readonly tableId?: string | undefined;
  readonly datasetName?: string;
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly dataId: AppDataId;
  readonly appId: string;
  readonly name: string;
  readonly description: string;
  readonly timeZone: string;
  readonly sizeBytes: number;
  readonly quotaBytes: number;
  readonly updatedAt: number;
  readonly visibleTableCount: number;
  readonly visibleRowCount: number;
  readonly authorizedProjectCount: number;
  readonly visibleTables: ReadonlyArray<AppDataTableSummary>;
}

export interface MobileInstalledAppItem {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly app: InstalledAppSummary;
}

export interface MobileAppDataRouteTarget {
  readonly environmentId: EnvironmentId;
  readonly dataId: AppDataId;
  readonly title: string;
  readonly installedAppName?: string | undefined;
  readonly dataUnavailable?: boolean | undefined;
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mapSpaceAppDataSummary(
  environmentId: EnvironmentId,
  summary: AppDataSummary,
): MobileSpaceAppDataItem {
  const visibleTables = summary.tables.filter((table) => !table.hidden);
  const visibleRowCount = visibleTables.reduce((sum, table) => sum + table.rowCount, 0);
  return {
    key: `appData:${environmentId}:${summary.dataId}`,
    environmentId,
    dataId: summary.dataId,
    appId: summary.appId,
    name: summary.name,
    description: summary.description,
    timeZone: summary.timeZone,
    sizeBytes: summary.sizeBytes,
    quotaBytes: summary.quotaBytes,
    updatedAt: parseTimestampMs(summary.updatedAt) || parseTimestampMs(summary.createdAt),
    visibleTableCount: visibleTables.length,
    visibleRowCount,
    authorizedProjectCount: summary.authorizedProjectCount,
    visibleTables,
  };
}

export function mobileAppTables(
  environmentId: EnvironmentId,
  summary: AppDataSummary,
): MobileSpaceAppDataItem[] {
  const dataset = mapSpaceAppDataSummary(environmentId, summary);
  if (!dataset.visibleTables.length) return [dataset];
  return dataset.visibleTables.map((table) => ({
    ...dataset,
    key: dataset.key + ":" + (table.tableId ?? table.name),
    tableId: table.tableId,
    name: table.name,
    datasetName: summary.name,
    visibleTableCount: 1,
    visibleTables: [table],
    visibleRowCount: table.rowCount,
  }));
}

export function sortSpaceAppDataItems(
  items: ReadonlyArray<MobileSpaceAppDataItem>,
): readonly MobileSpaceAppDataItem[] {
  return [...items].sort(
    (left, right) =>
      right.updatedAt - left.updatedAt ||
      left.name.localeCompare(right.name) ||
      left.key.localeCompare(right.key),
  );
}

export function sortMobileInstalledApps(
  items: ReadonlyArray<MobileInstalledAppItem>,
): readonly MobileInstalledAppItem[] {
  return [...items].sort(
    (left, right) =>
      Number(right.app.pinned) - Number(left.app.pinned) ||
      left.app.name.localeCompare(right.app.name) ||
      left.key.localeCompare(right.key),
  );
}

/** Build navigation parameters to inspect an installed App's isolated dataset on Mobile without executing external code. */
export function resolveInstalledAppDatasetRoute(
  entry: MobileInstalledAppItem,
): MobileAppDataRouteTarget {
  return {
    environmentId: entry.environmentId,
    dataId: entry.app.dataId,
    title: entry.app.name,
    installedAppName: entry.app.name,
    ...(entry.app.dataUnavailable ? { dataUnavailable: true } : {}),
  };
}

export function formatMobileAppDataBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function quoteMobileSqlIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function isMobileIsoUtcTimestamp(value: unknown): value is string {
  return typeof value === "string" && ISO_UTC_TIMESTAMP_RE.test(value);
}

export function formatMobileAppDataTimestamp(
  iso: string,
  timeZone: string,
  locale = "en-US",
): string {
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

export function parseSafeMobileExternalUrl(value: unknown): string | null {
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

export type MobileAppDataTableSchema = ProjectDbTablesResult[number];

const SHADOWED_ROWID_NAMES = new Set(["rowid", "_rowid_", "oid", MOBILE_SYNTHETIC_ROWID_COLUMN]);

function hasShadowedMobileRowIdColumn(table: MobileAppDataTableSchema): boolean {
  return table.columns.some((column) => SHADOWED_ROWID_NAMES.has(column.name.toLowerCase()));
}

export function selectVisibleAppDataTables(
  tables: ProjectDbTablesResult,
  tableId?: string,
): readonly MobileAppDataTableSchema[] {
  return tables.filter((table) => !table.hidden && (!tableId || table.tableId === tableId));
}

export function buildMobileAppDataSelectSql(
  table: MobileAppDataTableSchema,
  preferredOrderColumn?: string | null,
): string {
  const pkColumns = table.columns.filter((column) => column.primaryKey);
  const canUseImplicitRowId = pkColumns.length === 0 && !hasShadowedMobileRowIdColumn(table);
  const selectExpr = canUseImplicitRowId
    ? `rowid AS ${quoteMobileSqlIdent(MOBILE_SYNTHETIC_ROWID_COLUMN)}, *`
    : "*";
  const hasPreferred =
    typeof preferredOrderColumn === "string" &&
    table.columns.some((column) => column.name === preferredOrderColumn);
  const orderClause = hasPreferred
    ? ` ORDER BY ${quoteMobileSqlIdent(preferredOrderColumn)} DESC`
    : pkColumns.length > 0
      ? ` ORDER BY ${quoteMobileSqlIdent(pkColumns[0]!.name)} DESC`
      : canUseImplicitRowId
        ? " ORDER BY rowid DESC"
        : "";
  return `SELECT ${selectExpr} FROM ${quoteMobileSqlIdent(table.name)}${orderClause}`;
}

export function buildMobileRowDeleteStatement(
  table: MobileAppDataTableSchema,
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
      // SQLite permits duplicate NULL values in ordinary PRIMARY KEY columns; require non-null keys to guarantee single-row deletion.
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        conditions.push(`${quoteMobileSqlIdent(column.name)} = ?`);
        params.push(value);
      } else {
        return null;
      }
    }
    return {
      sql: `DELETE FROM ${quoteMobileSqlIdent(table.name)} WHERE ${conditions.join(" AND ")}`,
      params,
    };
  }
  if (hasShadowedMobileRowIdColumn(table)) return null;
  const rowid = row[MOBILE_SYNTHETIC_ROWID_COLUMN];
  if (typeof rowid === "number" || typeof rowid === "string") {
    return {
      sql: `DELETE FROM ${quoteMobileSqlIdent(table.name)} WHERE rowid = ?`,
      params: [rowid],
    };
  }
  return null;
}

export function filterMobileAppDataRows(
  rows: ReadonlyArray<Readonly<Record<string, unknown>>>,
  columns: ReadonlyArray<string>,
  rawQuery: string,
): ReadonlyArray<Readonly<Record<string, unknown>>> {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return rows;
  return rows.filter((row) =>
    columns.some((col) => {
      const value = row[col];
      return value !== null && value !== undefined && String(value).toLowerCase().includes(query);
    }),
  );
}

export function totalVisibleRows(
  tables: readonly { hidden?: boolean | undefined; rowCount: number }[],
) {
  return tables.reduce((count, table) => (table.hidden ? count : count + table.rowCount), 0);
}

export function retentionLimit(raw: string) {
  const text = raw.trim();
  if (!text) return null;
  const n = Number(text);
  return /^\d+$/u.test(text) && Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

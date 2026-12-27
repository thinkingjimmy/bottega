/**
 * [INPUT]: Effect Schema, shared base schemas, and Bottega isolated appData & ProjectDb retention/transaction specifications.
 * [OUTPUT]: Shared contracts, DST-safe calendar-day UTC boundary helpers, and error/RPC schemas for isolated appData containers, conditional transactions, atomic retention policies, and DB-persisted table visibility/timezone metadata.
 * [POS]: Shared contract imported by ProjectDb worker/service, AppDataService, WS RPCs, client-runtime appBridge, and Space UI.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/global-date -- Pure calendar-boundary math formats UTC instants via Intl.DateTimeFormat and Date.UTC.
import * as Schema from "effect/Schema";
import {
  IsoDateTime,
  NonBlankString,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";

export const APP_DATA_DEFAULT_QUOTA_BYTES = 256 * 1024 * 1024;
const APP_DATA_MIN_QUOTA_BYTES = 128 * 1024;
const APP_DATA_MAX_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
const PROJECT_DB_MAX_TRANSACTION_STEPS = 64;

export const AppDataId = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{3,63}$/));
export type AppDataId = typeof AppDataId.Type;

const CALENDAR_DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Verify an IANA time zone identifier (for example `America/New_York` or `UTC`). */
export function isValidIanaTimeZone(timeZone: string): boolean {
  if (timeZone.length === 0 || timeZone.length > 64 || /\s/.test(timeZone)) return false;
  try {
    return Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone.length > 0;
  } catch {
    return false;
  }
}

export const IanaTimeZone = TrimmedNonEmptyString.check(
  Schema.isMaxLength(64),
  Schema.makeFilter(isValidIanaTimeZone, { expected: "a valid IANA time zone" }),
);
export type IanaTimeZone = typeof IanaTimeZone.Type;

export const CalendarDayKey = Schema.String.check(Schema.isPattern(CALENDAR_DAY_KEY_RE));
export type CalendarDayKey = typeof CalendarDayKey.Type;

interface LocalDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function dateTimeFormatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    if (formatterCache.size > 64) formatterCache.clear();
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function localPartsForInstant(utcMs: number, timeZone: string): LocalDateParts {
  const parts = dateTimeFormatterFor(timeZone).formatToParts(new Date(utcMs));
  let year = 0;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    const value = Number(part.value);
    switch (part.type) {
      case "year":
        year = value;
        break;
      case "month":
        month = value;
        break;
      case "day":
        day = value;
        break;
      case "hour":
        hour = value === 24 ? 0 : value;
        break;
      case "minute":
        minute = value;
        break;
      case "second":
        second = value;
        break;
    }
  }
  return { year, month, day, hour, minute, second };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad4(n: number): string {
  return String(n).padStart(4, "0");
}

/** Return the `YYYY-MM-DD` calendar day key in `timeZone` for an epoch-ms instant. */
export function calendarDayKeyForInstant(nowMs: number, timeZone: string): string {
  const parts = localPartsForInstant(nowMs, timeZone);
  return `${pad4(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/** Shift a `YYYY-MM-DD` calendar day key by `deltaDays` using pure Gregorian UTC calendar math. */
function shiftCalendarDayKey(dayKey: string, deltaDays: number): string {
  const match = CALENDAR_DAY_KEY_RE.exec(dayKey);
  if (!match) {
    throw new RangeError(`Invalid calendar day key: ${dayKey}`);
  }
  const shifted = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays),
  );
  return `${pad4(shifted.getUTCFullYear())}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/**
 * Resolve local midnight (`00:00:00.000`) of `dayKey` in `timeZone` to an exact UTC epoch-ms timestamp.
 * Handles DST spring-forward (23h days) and fall-back (25h days), including zones where midnight itself shifts.
 */
function localMidnightUtcMs(dayKey: string, timeZone: string): number {
  const match = CALENDAR_DAY_KEY_RE.exec(dayKey);
  if (!match) {
    throw new RangeError(`Invalid calendar day key: ${dayKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const targetLocalAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0, 0);

  // Fixed-point offset convergence handles standard, half-hour, and DST transitions cleanly.
  let guess = targetLocalAsUtc;
  for (let i = 0; i < 4; i++) {
    const observed = localPartsForInstant(guess, timeZone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
      0,
    );
    const diff = targetLocalAsUtc - observedAsUtc;
    if (diff === 0) break;
    guess += diff;
  }

  // If the first wall-clock instant on `dayKey` falls inside a spring-forward gap (e.g. 00:00 -> 01:00),
  // step forward in minute increments to the earliest instant that renders as `dayKey`.
  let rendered = calendarDayKeyForInstant(guess, timeZone);
  if (rendered < dayKey) {
    let probe = guess;
    for (let step = 0; step < 180 && rendered < dayKey; step++) {
      probe += 60_000;
      rendered = calendarDayKeyForInstant(probe, timeZone);
    }
    guess = probe;
  }
  // On a fall-back repeated midnight, pick the earliest UTC instant that renders as `dayKey`.
  const earlierCandidate = guess - 3_600_000;
  if (
    calendarDayKeyForInstant(earlierCandidate, timeZone) === dayKey &&
    localPartsForInstant(earlierCandidate, timeZone).hour === 0 &&
    localPartsForInstant(earlierCandidate, timeZone).minute === 0
  ) {
    guess = earlierCandidate;
  }
  return guess;
}

/** Return the half-open `[startUtc, endUtc)` ISO-8601 UTC bounds for `dayKey` in `timeZone`. */
export function calendarDayRangeUtc(
  dayKey: string,
  timeZone: string,
): { readonly startUtc: string; readonly endUtc: string } {
  const nextDayKey = shiftCalendarDayKey(dayKey, 1);
  return {
    startUtc: new Date(localMidnightUtcMs(dayKey, timeZone)).toISOString(),
    endUtc: new Date(localMidnightUtcMs(nextDayKey, timeZone)).toISOString(),
  };
}

/**
 * Compute the retention cutoff ISO-8601 UTC timestamp for "keep last `keepDays` calendar days"
 * (keeping today plus `keepDays - 1` preceding calendar days in `timeZone`).
 */
export function retentionCutoffUtc(nowMs: number, timeZone: string, keepDays: number): string {
  const safeDays = Math.max(1, Math.floor(keepDays));
  const todayKey = calendarDayKeyForInstant(nowMs, timeZone);
  const oldestKeptDayKey = shiftCalendarDayKey(todayKey, -(safeDays - 1));
  return new Date(localMidnightUtcMs(oldestKeptDayKey, timeZone)).toISOString();
}

/** Return today's day key along with half-open UTC boundaries for today and yesterday in `timeZone`. */
export function todayAndYesterdayRangesUtc(
  nowMs: number,
  timeZone: string,
): {
  readonly dayKey: string;
  readonly todayRangeUtc: { readonly startUtc: string; readonly endUtc: string };
  readonly yesterdayRangeUtc: { readonly startUtc: string; readonly endUtc: string };
} {
  const dayKey = calendarDayKeyForInstant(nowMs, timeZone);
  const yesterdayKey = shiftCalendarDayKey(dayKey, -1);
  return {
    dayKey,
    todayRangeUtc: calendarDayRangeUtc(dayKey, timeZone),
    yesterdayRangeUtc: calendarDayRangeUtc(yesterdayKey, timeZone),
  };
}

export const AppDataSqlValue = Schema.Union([
  Schema.String,
  Schema.Finite,
  Schema.Null,
  Schema.Boolean,
]);

export const ProjectDbTransactionStep = Schema.Struct({
  sql: Schema.String,
  params: Schema.optionalKey(Schema.Array(AppDataSqlValue)),
  readOnly: Schema.optionalKey(Schema.Boolean),
  onZeroChanges: Schema.optionalKey(Schema.Literals(["continue", "stop", "rollback"])),
});
export type ProjectDbTransactionStep = typeof ProjectDbTransactionStep.Type;

export const ProjectDbTransactionOptions = Schema.Struct({
  steps: Schema.Array(ProjectDbTransactionStep).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(PROJECT_DB_MAX_TRANSACTION_STEPS),
  ),
  readOnly: Schema.optionalKey(Schema.Boolean),
});
export type ProjectDbTransactionOptions = typeof ProjectDbTransactionOptions.Type;

export const ProjectDbTransactionStepResult = Schema.Struct({
  rows: Schema.Array(Schema.Record(Schema.String, AppDataSqlValue)),
  changes: NonNegativeInt,
  lastInsertRowid: Schema.optionalKey(
    Schema.Union([Schema.Int, Schema.String.check(Schema.isPattern(/^-?[1-9][0-9]{15,18}$/))]),
  ),
});
export type ProjectDbTransactionStepResult = typeof ProjectDbTransactionStepResult.Type;

export const ProjectDbTransactionResult = Schema.Struct({
  results: Schema.Array(ProjectDbTransactionStepResult),
  stoppedAt: Schema.NullOr(NonNegativeInt),
  dataVersion: NonNegativeInt,
});
export type ProjectDbTransactionResult = typeof ProjectDbTransactionResult.Type;

export const ProjectDbTableVisibilityOptions = Schema.Struct({
  table: NonBlankString.check(Schema.isMaxLength(120)),
  hidden: Schema.Boolean,
});
export type ProjectDbTableVisibilityOptions = typeof ProjectDbTableVisibilityOptions.Type;

export const ProjectDbTableVisibilityResult = Schema.Struct({
  table: Schema.String,
  hidden: Schema.Boolean,
  dataVersion: NonNegativeInt,
});
export type ProjectDbTableVisibilityResult = typeof ProjectDbTableVisibilityResult.Type;

export const ProjectDbRetentionSummaryColumns = Schema.Struct({
  firstSeenColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  lastSeenColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  countColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
});
export type ProjectDbRetentionSummaryColumns = typeof ProjectDbRetentionSummaryColumns.Type;

export const ProjectDbRetentionCutoffSync = Schema.Struct({
  stateTable: NonBlankString.check(Schema.isMaxLength(120)),
  stateIdColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  stateIdValue: Schema.optionalKey(Schema.Union([Schema.String, Schema.Int])),
  keepDaysColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  maxRowsColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  cutoffColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  deletedTable: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  deletedEpochColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  deletedAtColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  minAcceptedEpochColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  deleteEpochColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  tombstoneRetentionHours: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 720 })),
  ),
});
export type ProjectDbRetentionCutoffSync = typeof ProjectDbRetentionCutoffSync.Type;

export const ProjectDbRetentionPolicy = Schema.Struct({
  table: NonBlankString.check(Schema.isMaxLength(120)),
  keyColumn: NonBlankString.check(Schema.isMaxLength(120)),
  timeColumn: NonBlankString.check(Schema.isMaxLength(120)),
  eventsTable: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  eventsKeyColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  eventsTimeColumn: Schema.optionalKey(NonBlankString.check(Schema.isMaxLength(120))),
  summaryColumns: Schema.optionalKey(ProjectDbRetentionSummaryColumns),
  timeZone: IanaTimeZone,
  keepDays: Schema.NullOr(PositiveInt),
  maxRows: Schema.NullOr(PositiveInt),
  cutoffSync: Schema.optionalKey(ProjectDbRetentionCutoffSync),
});
export type ProjectDbRetentionPolicy = typeof ProjectDbRetentionPolicy.Type;

export const ProjectDbPreviewRetentionOptions = Schema.Struct({
  policy: ProjectDbRetentionPolicy,
});
export type ProjectDbPreviewRetentionOptions = typeof ProjectDbPreviewRetentionOptions.Type;

export const ProjectDbPreviewRetentionResult = Schema.Struct({
  rowsToDelete: NonNegativeInt,
  eventRowsToDelete: NonNegativeInt,
  dataVersion: NonNegativeInt,
  dayKey: CalendarDayKey,
  cutoffUtc: Schema.NullOr(IsoDateTime),
});
export type ProjectDbPreviewRetentionResult = typeof ProjectDbPreviewRetentionResult.Type;

export const ProjectDbApplyRetentionOptions = Schema.Struct({
  expectedDataVersion: NonNegativeInt,
  expectedDayKey: CalendarDayKey,
  policy: ProjectDbRetentionPolicy,
});
export type ProjectDbApplyRetentionOptions = typeof ProjectDbApplyRetentionOptions.Type;

export const ProjectDbApplyRetentionResult = Schema.Struct({
  status: Schema.Literals(["applied", "conflict", "day_changed"]),
  rowsDeleted: NonNegativeInt,
  eventRowsDeleted: NonNegativeInt,
  dataVersion: NonNegativeInt,
  dayKey: CalendarDayKey,
  cutoffUtc: Schema.NullOr(IsoDateTime),
});
export type ProjectDbApplyRetentionResult = typeof ProjectDbApplyRetentionResult.Type;

export const ProjectDbMetadataResult = Schema.Struct({
  dataVersion: NonNegativeInt,
  timeZone: Schema.String,
  hiddenTables: Schema.Array(Schema.String),
  retentionPolicy: Schema.NullOr(ProjectDbRetentionPolicy),
  sizeBytes: NonNegativeInt,
  quotaBytes: Schema.NullOr(NonNegativeInt),
});
export type ProjectDbMetadataResult = typeof ProjectDbMetadataResult.Type;

export const AppDataTableSummary = Schema.Struct({
  name: Schema.String,
  tableId: Schema.optionalKey(Schema.String),
  description: Schema.String,
  hidden: Schema.Boolean,
  rowCount: NonNegativeInt,
});
export type AppDataTableSummary = typeof AppDataTableSummary.Type;

export const AppDataSummary = Schema.Struct({
  dataId: AppDataId,
  appId: Schema.String,
  name: Schema.String,
  description: Schema.String,
  timeZone: Schema.String,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  quotaBytes: NonNegativeInt,
  sizeBytes: NonNegativeInt,
  dataVersion: NonNegativeInt,
  schemaVersion: NonNegativeInt,
  retentionPolicy: Schema.NullOr(ProjectDbRetentionPolicy),
  tables: Schema.Array(AppDataTableSummary),
  authorizedProjectCount: NonNegativeInt,
});
export type AppDataSummary = typeof AppDataSummary.Type;

export const BOTTEGA_APP_DATA_TOOLS = {
  appData: "bottega_app_data",
} as const;

export const AppDataGrantSummary = Schema.Struct({
  dataId: AppDataId,
  projectId: ProjectId,
  allowedTables: Schema.Array(Schema.String),
  grantedAt: IsoDateTime,
});
export type AppDataGrantSummary = typeof AppDataGrantSummary.Type;

export const AppDataListGrantsInput = Schema.Struct({
  dataId: AppDataId,
});
export type AppDataListGrantsInput = typeof AppDataListGrantsInput.Type;

export const AppDataListGrantsResult = Schema.Struct({
  grants: Schema.Array(AppDataGrantSummary),
});
export type AppDataListGrantsResult = typeof AppDataListGrantsResult.Type;

export const AppDataGrantProjectInput = Schema.Struct({
  dataId: AppDataId,
  projectId: ProjectId,
  allowedTables: Schema.Array(NonBlankString.check(Schema.isMaxLength(120))).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(64),
  ),
});
export type AppDataGrantProjectInput = typeof AppDataGrantProjectInput.Type;

export const AppDataRevokeProjectInput = Schema.Struct({
  dataId: AppDataId,
  projectId: ProjectId,
});
export type AppDataRevokeProjectInput = typeof AppDataRevokeProjectInput.Type;

export const AppDataRevokeProjectResult = Schema.Struct({
  revoked: Schema.Boolean,
  dataId: AppDataId,
  projectId: ProjectId,
});
export type AppDataRevokeProjectResult = typeof AppDataRevokeProjectResult.Type;

export const AppDataListInput = Schema.Struct({
  appId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
});
export type AppDataListInput = typeof AppDataListInput.Type;

export const AppDataListResult = Schema.Struct({
  datasets: Schema.Array(AppDataSummary),
});
export type AppDataListResult = typeof AppDataListResult.Type;

export const AppDataCreateInput = Schema.Struct({
  dataId: Schema.optionalKey(AppDataId),
  appId: Schema.String.check(Schema.isPattern(/^(?:bottega\.)?[a-z][a-z0-9-]{1,39}$/)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(80)),
  description: Schema.optionalKey(TrimmedString.check(Schema.isMaxLength(200))),
  timeZone: Schema.optionalKey(IanaTimeZone),
  quotaBytes: Schema.optionalKey(
    Schema.Int.check(
      Schema.isBetween({ minimum: APP_DATA_MIN_QUOTA_BYTES, maximum: APP_DATA_MAX_QUOTA_BYTES }),
    ),
  ),
});
export type AppDataCreateInput = typeof AppDataCreateInput.Type;

export const AppDataGetInput = Schema.Struct({
  dataId: AppDataId,
});
export type AppDataGetInput = typeof AppDataGetInput.Type;

export const AppDataDeleteInput = Schema.Struct({
  dataId: AppDataId,
});
export type AppDataDeleteInput = typeof AppDataDeleteInput.Type;

export const AppDataDeleteResult = Schema.Struct({
  deleted: Schema.Literal(true),
  dataId: AppDataId,
  revokedGrantCount: NonNegativeInt,
});
export type AppDataDeleteResult = typeof AppDataDeleteResult.Type;

export const AppDataLibraryChanged = Schema.Struct({
  reason: Schema.Literals(["created", "updated", "deleted"]),
  dataId: AppDataId,
  revision: Schema.optionalKey(NonNegativeInt),
  at: IsoDateTime,
});
export type AppDataLibraryChanged = typeof AppDataLibraryChanged.Type;

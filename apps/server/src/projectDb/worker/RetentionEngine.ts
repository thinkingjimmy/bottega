/**
 * [INPUT]: node:sqlite, SqlPolicy, Failures, and generic retention/visibility/metadata inputs.
 * [OUTPUT]: makeRetentionEngine: monotonic dataVersion tracking, DB-persisted table visibility and timezone metadata, DST-safe calendar retention preview/apply, and tombstone watermark maintenance.
 * [POS]: Serialized into the projectDb ConnectionWorker subprocess beside Connection and Migrator. Zero external runtime imports.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/global-date -- Runs inside the isolated SQLite subprocess without an Effect clock.
import type * as NodeSqlite from "node:sqlite";
import type {
  ProjectDbApplyRetentionOptions,
  ProjectDbApplyRetentionResult,
  ProjectDbMetadataResult,
  ProjectDbPreviewRetentionResult,
  ProjectDbRetentionPolicy,
  ProjectDbTableVisibilityOptions,
  ProjectDbTableVisibilityResult,
} from "@t3tools/contracts/bottega";
import type { Failures } from "./Host.ts";
import type { SqlPolicy } from "./SqlPolicy.ts";

interface RetentionEngineParts {
  readonly policy: SqlPolicy;
  readonly failures: Failures;
}

export interface ApplyRetentionWorkerResult extends ProjectDbApplyRetentionResult {
  readonly tables: ReadonlyArray<string>;
}

export interface EnforceRetentionWorkerResult {
  readonly applied: boolean;
  readonly rowsDeleted: number;
  readonly eventRowsDeleted: number;
  readonly dataVersion: number;
  readonly dayKey: string;
  readonly timeZone: string;
  readonly tables: ReadonlyArray<string>;
}

// Host.ts sends this function to the worker as source text. Use only its parameters and globals.
export function makeRetentionEngine({ policy, failures: { fail } }: RetentionEngineParts) {
  const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const formatterCache = new Map<string, Intl.DateTimeFormat>();

  function getFormatter(timeZone: string): Intl.DateTimeFormat {
    let fmt = formatterCache.get(timeZone);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });
      if (formatterCache.size > 32) formatterCache.clear();
      formatterCache.set(timeZone, fmt);
    }
    return fmt;
  }

  function isValidTimeZone(timeZone: string): boolean {
    if (!timeZone || timeZone.length > 64 || /\s/.test(timeZone)) return false;
    try {
      getFormatter(timeZone);
      return true;
    } catch {
      return false;
    }
  }

  function localParts(utcMs: number, timeZone: string) {
    const parts = getFormatter(timeZone).formatToParts(new Date(utcMs));
    let year = 0;
    let month = 1;
    let day = 1;
    let hour = 0;
    let minute = 0;
    let second = 0;
    for (const part of parts) {
      const n = Number(part.value);
      if (part.type === "year") year = n;
      else if (part.type === "month") month = n;
      else if (part.type === "day") day = n;
      else if (part.type === "hour") hour = n === 24 ? 0 : n;
      else if (part.type === "minute") minute = n;
      else if (part.type === "second") second = n;
    }
    return { year, month, day, hour, minute, second };
  }

  function dayKeyForInstant(nowMs: number, timeZone: string): string {
    const p = localParts(nowMs, timeZone);
    return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  }

  function shiftDayKey(dayKey: string, deltaDays: number): string {
    const m = DAY_KEY_RE.exec(dayKey);
    if (!m) throw fail("invalid_request", `Invalid calendar day key "${dayKey}".`);
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
    return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }

  function localMidnightMs(dayKey: string, timeZone: string): number {
    const m = DAY_KEY_RE.exec(dayKey);
    if (!m) throw fail("invalid_request", `Invalid calendar day key "${dayKey}".`);
    const targetAsUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    let guess = targetAsUtc;
    for (let i = 0; i < 4; i++) {
      const obs = localParts(guess, timeZone);
      const obsAsUtc = Date.UTC(obs.year, obs.month - 1, obs.day, obs.hour, obs.minute, obs.second);
      const diff = targetAsUtc - obsAsUtc;
      if (diff === 0) break;
      guess += diff;
    }
    let rendered = dayKeyForInstant(guess, timeZone);
    if (rendered < dayKey) {
      let probe = guess;
      for (let step = 0; step < 180 && rendered < dayKey; step++) {
        probe += 60_000;
        rendered = dayKeyForInstant(probe, timeZone);
      }
      guess = probe;
    }
    const earlier = guess - 3_600_000;
    if (
      dayKeyForInstant(earlier, timeZone) === dayKey &&
      localParts(earlier, timeZone).hour === 0 &&
      localParts(earlier, timeZone).minute === 0
    ) {
      guess = earlier;
    }
    return guess;
  }

  function computeCutoffUtc(nowMs: number, timeZone: string, keepDays: number): string {
    const safeDays = Math.max(1, Math.floor(keepDays));
    const today = dayKeyForInstant(nowMs, timeZone);
    const oldestKept = shiftDayKey(today, -(safeDays - 1));
    return new Date(localMidnightMs(oldestKept, timeZone)).toISOString();
  }

  function readDataVersion(db: NodeSqlite.DatabaseSync): number {
    const row = db.prepare("SELECT data_version FROM _bottega_db_meta WHERE id = 1").get() as
      | { data_version?: number | bigint }
      | undefined;
    return Number(row?.data_version ?? 1);
  }

  function bumpDataVersion(db: NodeSqlite.DatabaseSync, nowIso: string): number {
    const row = db
      .prepare(
        "UPDATE _bottega_db_meta SET data_version = data_version + 1, updated_at = ? WHERE id = 1 RETURNING data_version",
      )
      .get(nowIso) as { data_version?: number | bigint } | undefined;
    if (row?.data_version !== undefined) return Number(row.data_version);
    db.prepare(
      "INSERT OR IGNORE INTO _bottega_db_meta (id, data_version, time_zone, updated_at) VALUES (1, 1, 'UTC', ?)",
    ).run(nowIso);
    const retry = db
      .prepare(
        "UPDATE _bottega_db_meta SET data_version = data_version + 1, updated_at = ? WHERE id = 1 RETURNING data_version",
      )
      .get(nowIso) as { data_version?: number | bigint } | undefined;
    return Number(retry?.data_version ?? 2);
  }

  function readDatabaseSizeBytes(db: NodeSqlite.DatabaseSync): number {
    const pageCount = Number(
      (db.prepare("PRAGMA page_count").get() as { page_count?: number } | undefined)?.page_count ??
        0,
    );
    const pageSize = Number(
      (db.prepare("PRAGMA page_size").get() as { page_size?: number } | undefined)?.page_size ?? 0,
    );
    return Math.max(0, pageCount * pageSize);
  }

  function readPersistedPolicy(db: NodeSqlite.DatabaseSync): ProjectDbRetentionPolicy | null {
    const row = db
      .prepare("SELECT policy_json FROM _bottega_retention_policies WHERE id = 1")
      .get() as { policy_json?: string } | undefined;
    if (!row?.policy_json) return null;
    try {
      return JSON.parse(row.policy_json) as ProjectDbRetentionPolicy;
    } catch {
      return null;
    }
  }

  function readMetadata(
    db: NodeSqlite.DatabaseSync,
    quotaBytes: number | null,
  ): ProjectDbMetadataResult {
    const meta = db
      .prepare("SELECT data_version, time_zone FROM _bottega_db_meta WHERE id = 1")
      .get() as { data_version?: number | bigint; time_zone?: string } | undefined;
    const hiddenRows = db
      .prepare("SELECT table_name FROM _bottega_table_visibility WHERE hidden = 1 ORDER BY 1")
      .all() as Array<{ table_name: string }>;
    return {
      dataVersion: Number(meta?.data_version ?? 1),
      timeZone: typeof meta?.time_zone === "string" && meta.time_zone ? meta.time_zone : "UTC",
      hiddenTables: hiddenRows.map((row) => String(row.table_name)),
      retentionPolicy: readPersistedPolicy(db),
      sizeBytes: readDatabaseSizeBytes(db),
      quotaBytes,
    };
  }

  function resolveUserTable(db: NodeSqlite.DatabaseSync, tableName: string): string {
    const trimmed = tableName.trim();
    if (
      !trimmed ||
      policy.ownedName(trimmed) ||
      policy.isReserved(trimmed) ||
      policy.isInternal(trimmed)
    ) {
      throw fail("reserved_table", `Table "${tableName}" cannot be targeted.`);
    }
    const row = db
      .prepare(
        "SELECT name FROM main.sqlite_schema WHERE type = 'table' AND name = ? COLLATE NOCASE",
      )
      .get(trimmed) as { name?: string } | undefined;
    if (!row?.name) {
      throw fail("invalid_request", `Table "${tableName}" does not exist.`);
    }
    return String(row.name);
  }

  function resolveColumn(
    db: NodeSqlite.DatabaseSync,
    tableName: string,
    columnName: string,
  ): string {
    const cols = db.prepare("SELECT name FROM pragma_table_info(?)").all(tableName) as Array<{
      name: string;
    }>;
    const key = policy.nameKey(columnName);
    const match = cols.find((col) => policy.nameKey(String(col.name)) === key);
    if (!match) {
      throw fail("invalid_request", `Column "${columnName}" does not exist on "${tableName}".`);
    }
    return String(match.name);
  }

  interface ResolvedPolicy {
    readonly table: string;
    readonly keyColumn: string;
    readonly timeColumn: string;
    readonly events?: {
      readonly table: string;
      readonly keyColumn: string;
      readonly timeColumn: string;
      readonly firstSeenColumn?: string;
      readonly lastSeenColumn?: string;
      readonly countColumn?: string;
    };
    readonly timeZone: string;
    readonly keepDays: number | null;
    readonly maxRows: number | null;
    readonly cutoffSync?: {
      readonly stateTable: string;
      readonly stateIdColumn: string;
      readonly stateIdValue: string | number;
      readonly keepDaysColumn?: string;
      readonly maxRowsColumn?: string;
      readonly cutoffColumn?: string;
      readonly deletedTable?: string;
      readonly deletedEpochColumn?: string;
      readonly deletedAtColumn?: string;
      readonly minAcceptedEpochColumn?: string;
      readonly tombstoneRetentionHours: number;
    };
  }

  function resolvePolicy(
    db: NodeSqlite.DatabaseSync,
    raw: ProjectDbRetentionPolicy,
  ): ResolvedPolicy {
    if (!isValidTimeZone(raw.timeZone)) {
      throw fail("invalid_request", `Invalid IANA time zone "${raw.timeZone}".`);
    }
    if (raw.keepDays !== null && (!Number.isSafeInteger(raw.keepDays) || raw.keepDays < 1)) {
      throw fail("invalid_request", "keepDays must be null or a positive integer.");
    }
    if (raw.maxRows !== null && (!Number.isSafeInteger(raw.maxRows) || raw.maxRows < 1)) {
      throw fail("invalid_request", "maxRows must be null or a positive integer.");
    }
    const table = resolveUserTable(db, raw.table);
    const keyColumn = resolveColumn(db, table, raw.keyColumn);
    const timeColumn = resolveColumn(db, table, raw.timeColumn);

    let events: ResolvedPolicy["events"];
    if (raw.eventsTable) {
      if (!raw.eventsKeyColumn || !raw.eventsTimeColumn) {
        throw fail(
          "invalid_request",
          "eventsKeyColumn and eventsTimeColumn are required when eventsTable is set.",
        );
      }
      const eventsTable = resolveUserTable(db, raw.eventsTable);
      const eventsKeyColumn = resolveColumn(db, eventsTable, raw.eventsKeyColumn);
      const eventsTimeColumn = resolveColumn(db, eventsTable, raw.eventsTimeColumn);
      const firstSeenColumn = raw.summaryColumns?.firstSeenColumn
        ? resolveColumn(db, table, raw.summaryColumns.firstSeenColumn)
        : undefined;
      const lastSeenColumn = raw.summaryColumns?.lastSeenColumn
        ? resolveColumn(db, table, raw.summaryColumns.lastSeenColumn)
        : undefined;
      const countColumn = raw.summaryColumns?.countColumn
        ? resolveColumn(db, table, raw.summaryColumns.countColumn)
        : undefined;
      events = {
        table: eventsTable,
        keyColumn: eventsKeyColumn,
        timeColumn: eventsTimeColumn,
        ...(firstSeenColumn ? { firstSeenColumn } : {}),
        ...(lastSeenColumn ? { lastSeenColumn } : {}),
        ...(countColumn ? { countColumn } : {}),
      };
    }

    let cutoffSync: ResolvedPolicy["cutoffSync"];
    if (raw.cutoffSync) {
      const stateTable = resolveUserTable(db, raw.cutoffSync.stateTable);
      const stateIdColumn = resolveColumn(db, stateTable, raw.cutoffSync.stateIdColumn ?? "id");
      const stateIdValue = raw.cutoffSync.stateIdValue ?? 1;
      const keepDaysColumn = raw.cutoffSync.keepDaysColumn
        ? resolveColumn(db, stateTable, raw.cutoffSync.keepDaysColumn)
        : undefined;
      const maxRowsColumn = raw.cutoffSync.maxRowsColumn
        ? resolveColumn(db, stateTable, raw.cutoffSync.maxRowsColumn)
        : undefined;
      const cutoffColumn = raw.cutoffSync.cutoffColumn
        ? resolveColumn(db, stateTable, raw.cutoffSync.cutoffColumn)
        : undefined;
      let deletedTable: string | undefined;
      let deletedEpochColumn: string | undefined;
      let deletedAtColumn: string | undefined;
      let minAcceptedEpochColumn: string | undefined;
      if (raw.cutoffSync.deletedTable) {
        deletedTable = resolveUserTable(db, raw.cutoffSync.deletedTable);
        deletedEpochColumn = resolveColumn(
          db,
          deletedTable,
          raw.cutoffSync.deletedEpochColumn ?? "deleted_epoch",
        );
        deletedAtColumn = resolveColumn(
          db,
          deletedTable,
          raw.cutoffSync.deletedAtColumn ?? "deleted_at",
        );
        if (raw.cutoffSync.minAcceptedEpochColumn) {
          minAcceptedEpochColumn = resolveColumn(
            db,
            stateTable,
            raw.cutoffSync.minAcceptedEpochColumn,
          );
        }
      }
      cutoffSync = {
        stateTable,
        stateIdColumn,
        stateIdValue,
        ...(keepDaysColumn ? { keepDaysColumn } : {}),
        ...(maxRowsColumn ? { maxRowsColumn } : {}),
        ...(cutoffColumn ? { cutoffColumn } : {}),
        ...(deletedTable ? { deletedTable } : {}),
        ...(deletedEpochColumn ? { deletedEpochColumn } : {}),
        ...(deletedAtColumn ? { deletedAtColumn } : {}),
        ...(minAcceptedEpochColumn ? { minAcceptedEpochColumn } : {}),
        tombstoneRetentionHours: raw.cutoffSync.tombstoneRetentionHours ?? 24,
      };
    }

    return {
      table,
      keyColumn,
      timeColumn,
      ...(events ? { events } : {}),
      timeZone: raw.timeZone,
      keepDays: raw.keepDays,
      maxRows: raw.maxRows,
      ...(cutoffSync ? { cutoffSync } : {}),
    };
  }

  function previewRetention(
    db: NodeSqlite.DatabaseSync,
    rawPolicy: ProjectDbRetentionPolicy,
    nowMs: number,
  ): ProjectDbPreviewRetentionResult {
    db.exec("BEGIN");
    try {
      const resolved = resolvePolicy(db, rawPolicy);
      const dataVersion = readDataVersion(db);
      const dayKey = dayKeyForInstant(nowMs, resolved.timeZone);
      const cutoffUtc =
        resolved.keepDays !== null
          ? computeCutoffUtc(nowMs, resolved.timeZone, resolved.keepDays)
          : null;

      const qTable = policy.quoteIdentifier(resolved.table);
      const qKey = policy.quoteIdentifier(resolved.keyColumn);
      const qTime = policy.quoteIdentifier(resolved.timeColumn);

      if (!resolved.events) {
        const expiredCount =
          cutoffUtc !== null
            ? Number(
                (
                  db
                    .prepare(`SELECT COUNT(*) AS c FROM main.${qTable} WHERE ${qTime} < ?`)
                    .get(cutoffUtc) as { c?: number } | undefined
                )?.c ?? 0,
              )
            : 0;
        let overflowCount = 0;
        if (resolved.maxRows !== null) {
          const remainingWhere =
            cutoffUtc !== null ? `WHERE ${qTime} IS NULL OR NOT (${qTime} < ?)` : "";
          const remainingParams: NodeSqlite.SQLInputValue[] = cutoffUtc !== null ? [cutoffUtc] : [];
          overflowCount = Number(
            (
              db
                .prepare(
                  `WITH __bottega_ret_remaining AS (
                     SELECT ${qKey} AS k, ${qTime} AS t
                     FROM main.${qTable}
                     ${remainingWhere}
                   )
                   SELECT COUNT(*) AS c
                   FROM __bottega_ret_remaining
                   WHERE k NOT IN (
                     SELECT k FROM __bottega_ret_remaining
                     ORDER BY t DESC, k ASC
                     LIMIT ?
                   )`,
                )
                .get(...remainingParams, resolved.maxRows) as { c?: number } | undefined
            )?.c ?? 0,
          );
        }
        return {
          rowsToDelete: expiredCount + overflowCount,
          eventRowsToDelete: 0,
          dataVersion,
          dayKey,
          cutoffUtc,
        };
      }

      const qEvTable = policy.quoteIdentifier(resolved.events.table);
      const qEvKey = policy.quoteIdentifier(resolved.events.keyColumn);
      const qEvTime = policy.quoteIdentifier(resolved.events.timeColumn);

      const expiredEventCount =
        cutoffUtc !== null
          ? Number(
              (
                db
                  .prepare(`SELECT COUNT(*) AS c FROM main.${qEvTable} WHERE ${qEvTime} < ?`)
                  .get(cutoffUtc) as { c?: number } | undefined
              )?.c ?? 0,
            )
          : 0;

      // Mirror executeCleanupInTx using SQLite's native column affinity and ordering so preview and apply always match.
      // executeCleanupInTx only overwrites timeColumn when evDeleted > 0 AND lastSeenColumn is the same column as timeColumn.
      const evStatsWhere = cutoffUtc !== null ? `WHERE ${qEvTime} >= ?` : "";
      const updatesTimeColumn =
        cutoffUtc !== null &&
        expiredEventCount > 0 &&
        resolved.events.lastSeenColumn !== undefined &&
        policy.nameKey(resolved.events.lastSeenColumn) === policy.nameKey(resolved.timeColumn);
      const effectiveTimeExpr = updatesTimeColumn ? `COALESCE(s.max_t, p.${qTime})` : `p.${qTime}`;
      const ctePrefix = `
        WITH __bottega_ret_ev_stats AS (
          SELECT ${qEvKey} AS k, COUNT(*) AS cnt, MAX(${qEvTime}) AS max_t
          FROM main.${qEvTable}
          ${evStatsWhere}
          GROUP BY ${qEvKey}
        ),
        __bottega_ret_surviving AS (
          SELECT p.${qKey} AS k,
                 ${effectiveTimeExpr} AS eff_t,
                 COALESCE(s.cnt, 0) AS ev_cnt
          FROM main.${qTable} p
          LEFT JOIN __bottega_ret_ev_stats s ON s.k = p.${qKey}
          ${cutoffUtc !== null ? "WHERE COALESCE(s.cnt, 0) > 0" : ""}
        )
      `;
      const cteParams: NodeSqlite.SQLInputValue[] = cutoffUtc !== null ? [cutoffUtc] : [];

      const expiredParentCount =
        cutoffUtc !== null
          ? Number(
              (
                db
                  .prepare(
                    `${ctePrefix}
                     SELECT COUNT(*) AS c
                     FROM main.${qTable} p
                     LEFT JOIN __bottega_ret_ev_stats s ON s.k = p.${qKey}
                     WHERE COALESCE(s.cnt, 0) = 0`,
                  )
                  .get(...cteParams) as { c?: number } | undefined
              )?.c ?? 0,
            )
          : 0;

      let overflowParents = 0;
      let overflowEvents = 0;
      if (resolved.maxRows !== null) {
        const overflow = db
          .prepare(
            `${ctePrefix}
             SELECT COUNT(*) AS p_cnt, COALESCE(SUM(ev_cnt), 0) AS ev_cnt
             FROM (
               SELECT ev_cnt
               FROM __bottega_ret_surviving
               ORDER BY eff_t DESC, k ASC
               LIMIT -1 OFFSET ?
             )`,
          )
          .get(...cteParams, resolved.maxRows) as { p_cnt?: number; ev_cnt?: number } | undefined;
        overflowParents = Number(overflow?.p_cnt ?? 0);
        overflowEvents = Number(overflow?.ev_cnt ?? 0);
      }

      return {
        rowsToDelete: expiredParentCount + overflowParents,
        eventRowsToDelete: expiredEventCount + overflowEvents,
        dataVersion,
        dayKey,
        cutoffUtc,
      };
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
    }
  }

  function executeCleanupInTx(
    db: NodeSqlite.DatabaseSync,
    resolved: ResolvedPolicy,
    cutoffUtc: string | null,
    nowMs: number,
  ): { rowsDeleted: number; eventRowsDeleted: number; tables: string[] } {
    const touched = new Set<string>();
    const qTable = policy.quoteIdentifier(resolved.table);
    const qKey = policy.quoteIdentifier(resolved.keyColumn);
    const qTime = policy.quoteIdentifier(resolved.timeColumn);
    let rowsDeleted = 0;
    let eventRowsDeleted = 0;

    // 1. Sync state columns inside the same atomic transaction (keep_days, max_posts, retention_cutoff_at).
    if (resolved.cutoffSync) {
      const cs = resolved.cutoffSync;
      const updates: string[] = [];
      const values: NodeSqlite.SQLInputValue[] = [];
      if (cs.keepDaysColumn) {
        updates.push(`${policy.quoteIdentifier(cs.keepDaysColumn)} = ?`);
        values.push(resolved.keepDays);
      }
      if (cs.maxRowsColumn) {
        updates.push(`${policy.quoteIdentifier(cs.maxRowsColumn)} = ?`);
        values.push(resolved.maxRows);
      }
      if (cs.cutoffColumn) {
        updates.push(`${policy.quoteIdentifier(cs.cutoffColumn)} = ?`);
        values.push(cutoffUtc);
      }
      if (updates.length > 0) {
        const res = db
          .prepare(
            `UPDATE ${policy.quoteIdentifier(cs.stateTable)} SET ${updates.join(", ")} WHERE ${policy.quoteIdentifier(cs.stateIdColumn)} = ?`,
          )
          .run(...values, cs.stateIdValue);
        if (Number(res.changes) > 0) touched.add(cs.stateTable);
      }
    }

    // 2. Apply keepDays cutoff first.
    if (cutoffUtc !== null) {
      if (resolved.events) {
        const qEvTable = policy.quoteIdentifier(resolved.events.table);
        const qEvKey = policy.quoteIdentifier(resolved.events.keyColumn);
        const qEvTime = policy.quoteIdentifier(resolved.events.timeColumn);
        const evDel = db.prepare(`DELETE FROM ${qEvTable} WHERE ${qEvTime} < ?`).run(cutoffUtc);
        const evDeleted = Number(evDel.changes);
        if (evDeleted > 0) {
          eventRowsDeleted += evDeleted;
          touched.add(resolved.events.table);
        }
        const parentDel = db
          .prepare(
            `DELETE FROM ${qTable}
             WHERE NOT EXISTS (SELECT 1 FROM ${qEvTable} e WHERE e.${qEvKey} = ${qTable}.${qKey})`,
          )
          .run();
        const pDeleted = Number(parentDel.changes);
        if (pDeleted > 0) {
          rowsDeleted += pDeleted;
          touched.add(resolved.table);
        }
        // Recompute parent summary columns (first_seen_at, last_seen_at, view_count) from remaining events.
        if (evDeleted > 0) {
          const summarySets: string[] = [];
          if (resolved.events.firstSeenColumn) {
            summarySets.push(
              `${policy.quoteIdentifier(resolved.events.firstSeenColumn)} = (SELECT MIN(e.${qEvTime}) FROM ${qEvTable} e WHERE e.${qEvKey} = ${qTable}.${qKey})`,
            );
          }
          if (resolved.events.lastSeenColumn) {
            summarySets.push(
              `${policy.quoteIdentifier(resolved.events.lastSeenColumn)} = (SELECT MAX(e.${qEvTime}) FROM ${qEvTable} e WHERE e.${qEvKey} = ${qTable}.${qKey})`,
            );
          }
          if (resolved.events.countColumn) {
            summarySets.push(
              `${policy.quoteIdentifier(resolved.events.countColumn)} = (SELECT COUNT(*) FROM ${qEvTable} e WHERE e.${qEvKey} = ${qTable}.${qKey})`,
            );
          }
          if (summarySets.length > 0) {
            const upd = db
              .prepare(
                `UPDATE ${qTable} SET ${summarySets.join(", ")}
                 WHERE EXISTS (SELECT 1 FROM ${qEvTable} e WHERE e.${qEvKey} = ${qTable}.${qKey})`,
              )
              .run();
            if (Number(upd.changes) > 0) touched.add(resolved.table);
          }
        }
      } else {
        const pDel = db.prepare(`DELETE FROM ${qTable} WHERE ${qTime} < ?`).run(cutoffUtc);
        const pDeleted = Number(pDel.changes);
        if (pDeleted > 0) {
          rowsDeleted += pDeleted;
          touched.add(resolved.table);
        }
      }
    }

    // 3. Apply maxRows trim (keeps top maxRows by timeColumn DESC, keyColumn ASC).
    if (resolved.maxRows !== null) {
      let evBeforeTrim = 0;
      if (resolved.events) {
        evBeforeTrim = Number(
          (
            db
              .prepare(`SELECT COUNT(*) AS c FROM ${policy.quoteIdentifier(resolved.events.table)}`)
              .get() as { c?: number } | undefined
          )?.c ?? 0,
        );
      }
      const trimRes = db
        .prepare(
          `DELETE FROM ${qTable}
           WHERE ${qKey} NOT IN (
             SELECT ${qKey} FROM ${qTable}
             ORDER BY ${qTime} DESC, ${qKey} ASC
             LIMIT ?
           )`,
        )
        .run(resolved.maxRows);
      const trimmed = Number(trimRes.changes);
      if (trimmed > 0) {
        rowsDeleted += trimmed;
        touched.add(resolved.table);
        if (resolved.events) {
          const qEvTable = policy.quoteIdentifier(resolved.events.table);
          const qEvKey = policy.quoteIdentifier(resolved.events.keyColumn);
          // Delete any orphaned events if the schema didn't declare ON DELETE CASCADE.
          db.prepare(
            `DELETE FROM ${qEvTable}
             WHERE NOT EXISTS (SELECT 1 FROM ${qTable} p WHERE p.${qKey} = ${qEvTable}.${qEvKey})`,
          ).run();
          const evAfterTrim = Number(
            (
              db.prepare(`SELECT COUNT(*) AS c FROM ${qEvTable}`).get() as
                | { c?: number }
                | undefined
            )?.c ?? 0,
          );
          if (evBeforeTrim > evAfterTrim) {
            eventRowsDeleted += evBeforeTrim - evAfterTrim;
            touched.add(resolved.events.table);
          }
        }
      }
    }

    // 4. Advance min_accepted_delete_epoch watermark and safely GC expired tombstones in the same transaction.
    const gcCs = resolved.cutoffSync;
    if (
      gcCs?.deletedTable &&
      gcCs.deletedEpochColumn &&
      gcCs.deletedAtColumn &&
      gcCs.minAcceptedEpochColumn
    ) {
      const deletedTable = gcCs.deletedTable;
      const deletedEpochColumn = gcCs.deletedEpochColumn;
      const deletedAtColumn = gcCs.deletedAtColumn;
      const minAcceptedEpochColumn = gcCs.minAcceptedEpochColumn;
      const gcCutoffIso = new Date(nowMs - gcCs.tombstoneRetentionHours * 3_600_000).toISOString();
      const qDelTable = policy.quoteIdentifier(deletedTable);
      const qDelEpoch = policy.quoteIdentifier(deletedEpochColumn);
      const qDelAt = policy.quoteIdentifier(deletedAtColumn);
      const qStateTable = policy.quoteIdentifier(gcCs.stateTable);
      const qStateIdCol = policy.quoteIdentifier(gcCs.stateIdColumn);
      const qMinEpoch = policy.quoteIdentifier(minAcceptedEpochColumn);

      const oldMax = db
        .prepare(`SELECT MAX(${qDelEpoch}) AS max_e FROM ${qDelTable} WHERE ${qDelAt} < ?`)
        .get(gcCutoffIso) as { max_e?: number | bigint | null } | undefined;
      if (oldMax?.max_e !== null && oldMax?.max_e !== undefined) {
        const nextWatermark = Number(oldMax.max_e) + 1;
        db.prepare(
          `UPDATE ${qStateTable}
           SET ${qMinEpoch} = CASE WHEN ${qMinEpoch} < ? THEN ? ELSE ${qMinEpoch} END
           WHERE ${qStateIdCol} = ?`,
        ).run(nextWatermark, nextWatermark, gcCs.stateIdValue);
        const delGc = db
          .prepare(
            `DELETE FROM ${qDelTable}
             WHERE ${qDelEpoch} < (SELECT ${qMinEpoch} FROM ${qStateTable} WHERE ${qStateIdCol} = ?)`,
          )
          .run(gcCs.stateIdValue);
        if (Number(delGc.changes) > 0) {
          touched.add(gcCs.stateTable);
          touched.add(deletedTable);
        }
      }
    }

    return { rowsDeleted, eventRowsDeleted, tables: [...touched].sort() };
  }

  async function applyRetention(
    db: NodeSqlite.DatabaseSync,
    input: ProjectDbApplyRetentionOptions,
    nowMs: number,
    onLockAcquired: () => number,
    onCommitted: (schemaVersion: number) => void,
  ): Promise<ApplyRetentionWorkerResult> {
    const nowIso = new Date(nowMs).toISOString();
    const outcome = await policy.inTransaction(db, true, () => {
      const txSchemaVersion = onLockAcquired();
      const resolved = resolvePolicy(db, input.policy);
      const currentVersion = readDataVersion(db);
      const liveDayKey = dayKeyForInstant(nowMs, resolved.timeZone);
      if (currentVersion !== input.expectedDataVersion) {
        return {
          txSchemaVersion,
          committed: false,
          result: {
            status: "conflict" as const,
            rowsDeleted: 0,
            eventRowsDeleted: 0,
            dataVersion: currentVersion,
            dayKey: liveDayKey,
            cutoffUtc: null,
            tables: [] as string[],
          },
        };
      }
      if (liveDayKey !== input.expectedDayKey) {
        return {
          txSchemaVersion,
          committed: false,
          result: {
            status: "day_changed" as const,
            rowsDeleted: 0,
            eventRowsDeleted: 0,
            dataVersion: currentVersion,
            dayKey: liveDayKey,
            cutoffUtc: null,
            tables: [] as string[],
          },
        };
      }

      const cutoffUtc =
        resolved.keepDays !== null
          ? computeCutoffUtc(nowMs, resolved.timeZone, resolved.keepDays)
          : null;

      db.prepare(
        "INSERT OR REPLACE INTO _bottega_retention_policies (id, policy_json, updated_at) VALUES (1, ?, ?)",
      ).run(JSON.stringify(input.policy), nowIso);
      db.prepare("UPDATE _bottega_db_meta SET time_zone = ?, updated_at = ? WHERE id = 1").run(
        resolved.timeZone,
        nowIso,
      );

      const cleaned = executeCleanupInTx(db, resolved, cutoffUtc, nowMs);
      const nextVersion = bumpDataVersion(db, nowIso);
      return {
        txSchemaVersion,
        committed: true,
        result: {
          status: "applied" as const,
          rowsDeleted: cleaned.rowsDeleted,
          eventRowsDeleted: cleaned.eventRowsDeleted,
          dataVersion: nextVersion,
          dayKey: liveDayKey,
          cutoffUtc,
          tables: cleaned.tables,
        },
      };
    });
    if (outcome.committed) onCommitted(outcome.txSchemaVersion);
    return outcome.result;
  }

  async function enforceDueRetention(
    db: NodeSqlite.DatabaseSync,
    nowMs: number,
    onLockAcquired: () => number,
    onCommitted: (schemaVersion: number) => void,
  ): Promise<EnforceRetentionWorkerResult> {
    const stored = readPersistedPolicy(db);
    if (!stored) {
      const meta = readMetadata(db, null);
      return {
        applied: false,
        rowsDeleted: 0,
        eventRowsDeleted: 0,
        dataVersion: meta.dataVersion,
        dayKey: dayKeyForInstant(nowMs, meta.timeZone),
        timeZone: meta.timeZone,
        tables: [],
      };
    }

    // Fast read-only probe: avoid acquiring a write lock when no cleanup, cutoff sync, or tombstone GC is needed.
    let needsWrite = false;
    let resolved: ResolvedPolicy;
    try {
      resolved = resolvePolicy(db, stored);
    } catch {
      const meta = readMetadata(db, null);
      return {
        applied: false,
        rowsDeleted: 0,
        eventRowsDeleted: 0,
        dataVersion: meta.dataVersion,
        dayKey: dayKeyForInstant(nowMs, meta.timeZone),
        timeZone: meta.timeZone,
        tables: [],
      };
    }
    const dayKey = dayKeyForInstant(nowMs, resolved.timeZone);
    const cutoffUtc =
      resolved.keepDays !== null
        ? computeCutoffUtc(nowMs, resolved.timeZone, resolved.keepDays)
        : null;

    const preview = previewRetention(db, stored, nowMs);
    if (preview.rowsToDelete > 0 || preview.eventRowsToDelete > 0) {
      needsWrite = true;
    }
    const probeCs = resolved.cutoffSync;
    if (!needsWrite && probeCs?.cutoffColumn) {
      const cutoffColumn = probeCs.cutoffColumn;
      const row = db
        .prepare(
          `SELECT ${policy.quoteIdentifier(cutoffColumn)} AS c FROM ${policy.quoteIdentifier(probeCs.stateTable)} WHERE ${policy.quoteIdentifier(probeCs.stateIdColumn)} = ?`,
        )
        .get(probeCs.stateIdValue) as { c?: string | null } | undefined;
      if ((row?.c ?? null) !== cutoffUtc) needsWrite = true;
    }
    if (
      !needsWrite &&
      probeCs?.deletedTable &&
      probeCs.deletedAtColumn &&
      probeCs.minAcceptedEpochColumn
    ) {
      const deletedTable = probeCs.deletedTable;
      const deletedAtColumn = probeCs.deletedAtColumn;
      const gcCutoffIso = new Date(
        nowMs - probeCs.tombstoneRetentionHours * 3_600_000,
      ).toISOString();
      const old = db
        .prepare(
          `SELECT 1 FROM ${policy.quoteIdentifier(deletedTable)} WHERE ${policy.quoteIdentifier(deletedAtColumn)} < ? LIMIT 1`,
        )
        .get(gcCutoffIso);
      if (old !== undefined) needsWrite = true;
    }

    if (!needsWrite) {
      return {
        applied: false,
        rowsDeleted: 0,
        eventRowsDeleted: 0,
        dataVersion: preview.dataVersion,
        dayKey,
        timeZone: resolved.timeZone,
        tables: [],
      };
    }

    const nowIso = new Date(nowMs).toISOString();
    const outcome = await policy.inTransaction(db, true, () => {
      const txSchemaVersion = onLockAcquired();
      const liveResolved = resolvePolicy(db, stored);
      const liveCutoff =
        liveResolved.keepDays !== null
          ? computeCutoffUtc(nowMs, liveResolved.timeZone, liveResolved.keepDays)
          : null;
      const cleaned = executeCleanupInTx(db, liveResolved, liveCutoff, nowMs);
      const nextVersion =
        cleaned.rowsDeleted > 0 || cleaned.eventRowsDeleted > 0 || cleaned.tables.length > 0
          ? bumpDataVersion(db, nowIso)
          : readDataVersion(db);
      return { txSchemaVersion, cleaned, nextVersion };
    });
    onCommitted(outcome.txSchemaVersion);
    return {
      applied: true,
      rowsDeleted: outcome.cleaned.rowsDeleted,
      eventRowsDeleted: outcome.cleaned.eventRowsDeleted,
      dataVersion: outcome.nextVersion,
      dayKey,
      timeZone: resolved.timeZone,
      tables: outcome.cleaned.tables,
    };
  }

  async function setTableVisibility(
    db: NodeSqlite.DatabaseSync,
    input: ProjectDbTableVisibilityOptions,
    nowMs: number,
    onLockAcquired: () => number,
    onCommitted: (schemaVersion: number) => void,
  ): Promise<ProjectDbTableVisibilityResult> {
    const nowIso = new Date(nowMs).toISOString();
    const outcome = await policy.inTransaction(db, true, () => {
      const txSchemaVersion = onLockAcquired();
      const table = resolveUserTable(db, input.table);
      db.prepare(
        "INSERT OR REPLACE INTO _bottega_table_visibility (table_name, hidden, updated_at) VALUES (?, ?, ?)",
      ).run(table, input.hidden ? 1 : 0, nowIso);
      const dataVersion = bumpDataVersion(db, nowIso);
      return { txSchemaVersion, table, dataVersion };
    });
    onCommitted(outcome.txSchemaVersion);
    return {
      table: outcome.table,
      hidden: input.hidden,
      dataVersion: outcome.dataVersion,
    };
  }

  return {
    isValidTimeZone,
    dayKeyForInstant,
    readDataVersion,
    bumpDataVersion,
    readDatabaseSizeBytes,
    readMetadata,
    previewRetention,
    applyRetention,
    enforceDueRetention,
    setTableVisibility,
  };
}

export type RetentionEngine = ReturnType<typeof makeRetentionEngine>;

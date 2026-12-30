/**
 * [INPUT]: Host SqlClient (migration 014), ServerConfig stateDir, ConnectionWorker subprocesses, and optional test clock.
 * [OUTPUT]: AppDataService managing isolated projectless App SQLite containers, per-DB quotas, permanent deletion tombstones, grant revocation, pre-read & periodic host retention enforcement, and live change streams.
 * [POS]: Owns isolated `appData` lifecycle for installable Apps, Space, and cross-project read-only queries without fabricating a ProjectId.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date, effecttsgo/global-date-in-effect -- Manages isolated per-dataset SQLite directories under stateDir/app-data and accepts an injectable millisecond test clock.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  APP_DATA_DEFAULT_QUOTA_BYTES,
  AppDataId,
  ProjectDbError,
  calendarDayKeyForInstant,
  isValidIanaTimeZone,
  type AppDataApplyRetentionInput,
  type AppDataChanged,
  type AppDataCreateInput,
  type AppDataDeleteInput,
  type AppDataDeleteResult,
  type AppDataExecInput,
  type AppDataGetInput,
  type AppDataGetMetadataInput,
  type AppDataLibraryChanged,
  type AppDataListInput,
  type AppDataListResult,
  type AppDataMigrateInput,
  type AppDataPreviewRetentionInput,
  type AppDataQueryInput,
  type AppDataSetTableVisibilityInput,
  type AppDataSubscribeInput,
  type AppDataSummary,
  type AppDataTablesInput,
  type AppDataTransactionInput,
  type AppDataUpdateRowInput,
  type ProjectDbApplyRetentionResult,
  type ProjectDbExecResult,
  type ProjectDbMetadataResult,
  type ProjectDbMigrateResult,
  type ProjectDbPreviewRetentionResult,
  type ProjectDbQueryResult,
  type ProjectDbTableVisibilityResult,
  type ProjectDbTablesResult,
  type ProjectDbTransactionResult,
  type ProjectDbUpdateRowResult,
} from "@t3tools/contracts/bottega";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import { makeBaseFileTracker } from "../../projectDb/BaseFileIdentity.ts";
import { ServerConfig } from "../../config.ts";
import {
  defaultTimeLimits,
  makeConnectionWorkers,
  type ConnectionWorker,
  type TimeLimits,
} from "../../projectDb/ConnectionWorker.ts";
import { nameKey } from "../../projectDb/worker/SqlPolicy.ts";

interface AppDataRow {
  readonly data_id: string;
  readonly app_id: string;
  readonly name: string;
  readonly description: string;
  readonly time_zone: string;
  readonly quota_bytes: number;
  readonly schema_version?: number | null;
  readonly status: "active" | "deleted";
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface AppDataServiceOptions {
  readonly rootDir?: string | undefined;
  readonly timeLimits?: Partial<TimeLimits> | undefined;
  readonly idleLimit?: number | undefined;
  readonly retentionIntervalMs?: number | undefined;
  readonly nowMs?: (() => number) | undefined;
  readonly workers?: ReturnType<typeof makeConnectionWorkers> | undefined;
}

const installedManifest = Schema.decodeUnknownOption(Schema.fromJsonString(AppManifest));
const isDbError = Schema.is(ProjectDbError);
const statementLimit = 40 * 1024 * 1024;
const DEFAULT_RETENTION_SWEEP_MS = 15 * 60_000;

function dbError(cause: unknown): ProjectDbError {
  if (isDbError(cause)) return cause;
  return new ProjectDbError({
    code: "db_error",
    message:
      cause instanceof Error && cause.message
        ? cause.message.slice(0, 500)
        : "The isolated app database could not be accessed.",
  });
}

function checkSize(sql: string, params: ReadonlyArray<unknown> = []) {
  let size = sql.length;
  for (const value of params) {
    if (typeof value === "string") size += value.length;
  }
  return size > statementLimit
    ? Effect.fail(
        new ProjectDbError({
          code: "invalid_request",
          message: "The SQL statement and its parameters are larger than 40 MB.",
        }),
      )
    : Effect.void;
}

function detectHostTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && isValidIanaTimeZone(tz)) return tz;
  } catch {}
  return "UTC";
}

import type { SourceInput, SourceResult } from "../../projectDb/worker/BaseSource.ts";
import { AppManifest } from "@t3tools/contracts/bottega";
import * as Option from "effect/Option";
import { X_APP_SOURCE } from "@t3tools/shared/bottega/appInstallLinks";

const postFields = ["post_id", "url", "handle", "body"];
const savedFields = [...postFields, "account", "saved_at", "source"];
const xPublicFields = {
  x_history: [
    ...postFields,
    "author_name",
    "quote_handle",
    "quote_body",
    "quote_url",
    "repost_context",
    "is_partial",
    "posted_at",
    "first_seen_at",
    "last_seen_at",
    "view_count",
  ],
  x_opened: [...postFields, "account", "first_opened_at", "last_opened_at", "open_count"],
  x_bookmarks: savedFields,
  x_likes: savedFields,
};

export class AppDataService extends Context.Service<
  AppDataService,
  {
    readonly accessBase: (
      dataId: AppDataId,
      input: SourceInput,
    ) => Effect.Effect<SourceResult, ProjectDbError>;
    readonly create: (input: AppDataCreateInput) => Effect.Effect<AppDataSummary, ProjectDbError>;
    readonly list: (input?: AppDataListInput) => Effect.Effect<AppDataListResult, ProjectDbError>;
    readonly get: (input: AppDataGetInput) => Effect.Effect<AppDataSummary, ProjectDbError>;
    readonly delete: (
      input: AppDataDeleteInput,
    ) => Effect.Effect<AppDataDeleteResult, ProjectDbError>;
    readonly query: (
      input: AppDataQueryInput & { readonly allowedTables?: ReadonlyArray<string> | undefined },
    ) => Effect.Effect<ProjectDbQueryResult, ProjectDbError>;
    readonly exec: (input: AppDataExecInput) => Effect.Effect<ProjectDbExecResult, ProjectDbError>;
    readonly transaction: (
      input: AppDataTransactionInput,
    ) => Effect.Effect<ProjectDbTransactionResult, ProjectDbError>;
    readonly updateRow: (
      input: AppDataUpdateRowInput,
    ) => Effect.Effect<ProjectDbUpdateRowResult, ProjectDbError>;
    readonly migrate: (
      input: AppDataMigrateInput,
    ) => Effect.Effect<ProjectDbMigrateResult, ProjectDbError>;
    readonly tables: (
      input: AppDataTablesInput,
    ) => Effect.Effect<ProjectDbTablesResult, ProjectDbError>;
    readonly setTableVisibility: (
      input: AppDataSetTableVisibilityInput,
    ) => Effect.Effect<ProjectDbTableVisibilityResult, ProjectDbError>;
    readonly getMetadata: (
      input: AppDataGetMetadataInput,
    ) => Effect.Effect<ProjectDbMetadataResult, ProjectDbError>;
    readonly previewRetentionPolicy: (
      input: AppDataPreviewRetentionInput,
    ) => Effect.Effect<ProjectDbPreviewRetentionResult, ProjectDbError>;
    readonly applyRetentionPolicy: (
      input: AppDataApplyRetentionInput,
    ) => Effect.Effect<ProjectDbApplyRetentionResult, ProjectDbError>;
    readonly enforceRetentionSweep: () => Effect.Effect<number, ProjectDbError>;
    readonly subscribe: (
      input: AppDataSubscribeInput,
    ) => Stream.Stream<AppDataChanged, ProjectDbError>;
    readonly subscribeLibrary: () => Stream.Stream<AppDataLibraryChanged, ProjectDbError>;
  }
>()("bottega/bottega/appData/AppDataService") {}

export const make = Effect.fn("AppDataService.make")(function* (
  options: AppDataServiceOptions = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const config = yield* Effect.serviceOption(ServerConfig);
  const rootDir =
    options.rootDir ??
    (config._tag === "Some"
      ? NodePath.join(config.value.stateDir, "app-data")
      : NodePath.join(process.cwd(), ".bottega-app-data"));
  const limits = { ...defaultTimeLimits, ...options.timeLimits };
  const idleLimit = options.idleLimit ?? 5 * 60_000;
  const nowMs = options.nowMs ?? (() => Date.now());
  const workers = options.workers ?? makeConnectionWorkers();
  const trackFile = makeBaseFileTracker(sql);
  const lock = yield* KeyedLock.make<string>();
  const scope = yield* Effect.scope;

  const connections = new Map<string, ConnectionWorker>();
  const idleCloses = new Map<string, Fiber.Fiber<void>>();
  const watchers = new Map<string, number>();
  const lastEnforcedDay = new Map<string, string>();

  const dataChanges = yield* PubSub.unbounded<AppDataChanged>();
  const libraryChanges = yield* PubSub.unbounded<AppDataLibraryChanged>();
  let dataChangeRevision = 0;
  let libraryChangeRevision = 0;

  yield* Effect.addFinalizer(() => Effect.promise(() => workers.closeAll()));

  const dataDirectory = (dataId: string) => NodePath.join(rootDir, dataId);

  const isWatched = (dataId: string) => (watchers.get(dataId) ?? 0) > 0;

  const cancelIdleClose = (dataId: string) =>
    Effect.suspend(() => {
      const pending = idleCloses.get(dataId);
      idleCloses.delete(dataId);
      return pending === undefined ? Effect.void : Fiber.interrupt(pending);
    });

  const scheduleIdleClose = (dataId: string) =>
    Effect.suspend(() => {
      if (!connections.has(dataId)) return Effect.void;
      return Effect.sleep(idleLimit).pipe(
        Effect.andThen(
          lock.withLock(
            dataId,
            Effect.suspend(() => {
              const idle = connections.get(dataId);
              idleCloses.delete(dataId);
              if (idle === undefined || isWatched(dataId)) return Effect.void;
              connections.delete(dataId);
              return Effect.promise(() => idle.close());
            }).pipe(Effect.uninterruptible),
          ),
        ),
        Effect.forkIn(scope),
        Effect.map((fiber) => void idleCloses.set(dataId, fiber)),
      );
    });

  const readRegistryRow = Effect.fn("AppDataService.readRegistryRow")(function* (dataId: string) {
    const rows = yield* sql<AppDataRow>`
      SELECT data_id, app_id, name, description, time_zone, quota_bytes, schema_version, status, created_at, updated_at, deleted_at
      FROM bottega_app_data
      WHERE data_id = ${dataId}
      LIMIT 1
    `.pipe(Effect.mapError(dbError));
    return rows[0];
  });

  const requireActiveRow = Effect.fn("AppDataService.requireActiveRow")(function* (dataId: string) {
    const row = yield* readRegistryRow(dataId);
    if (!row) {
      return yield* new ProjectDbError({
        code: "invalid_request",
        message: "App dataset not found.",
      });
    }
    if (row.status === "deleted") {
      return yield* new ProjectDbError({
        code: "data_deleted",
        message: "This App dataset was permanently deleted and cannot be accessed or recreated.",
      });
    }
    return row;
  });

  const countActiveGrants = Effect.fn("AppDataService.countActiveGrants")(function* (
    dataId: string,
  ) {
    const rows = yield* sql<{ readonly count: number }>`
      SELECT COUNT(DISTINCT json_array(g.mini,g.project_id,g.generation)) AS count
      FROM bottega_base_grants g JOIN bottega_base_sources s USING(source_id)
      WHERE s.kind='appData' AND s.target=${dataId} AND s.retired=0 AND g.revoked IS NULL AND g.task_id IS NULL
    `.pipe(Effect.mapError(dbError));
    return Number(rows[0]?.count ?? 0);
  });

  const touchUpdatedAt = Effect.fn("AppDataService.touchUpdatedAt")(function* (
    dataId: string,
    timeZone?: string,
  ) {
    const nowIso = new Date(nowMs()).toISOString();
    if (timeZone) {
      yield* sql`
        UPDATE bottega_app_data
        SET updated_at = ${nowIso}, time_zone = ${timeZone}
        WHERE data_id = ${dataId} AND status = 'active'
      `;
    } else {
      yield* sql`
        UPDATE bottega_app_data
        SET updated_at = ${nowIso}
        WHERE data_id = ${dataId} AND status = 'active'
      `;
    }
  }, Effect.mapError(dbError));

  const publishDataChange = (input: Omit<AppDataChanged, "at" | "revision">) =>
    PubSub.publish(dataChanges, {
      ...input,
      revision: ++dataChangeRevision,
      at: new Date(nowMs()).toISOString(),
    }).pipe(Effect.asVoid);

  const publishLibraryChange = (reason: AppDataLibraryChanged["reason"], dataId: AppDataId) =>
    PubSub.publish(libraryChanges, {
      reason,
      dataId,
      revision: ++libraryChangeRevision,
      at: new Date(nowMs()).toISOString(),
    }).pipe(Effect.asVoid);

  const openLockedConnection = Effect.fn("AppDataService.openLockedConnection")(function* (
    row: AppDataRow,
  ) {
    let cached = connections.get(row.data_id);
    if (!cached || cached.isDiscarded()) {
      if (cached) {
        const prior = cached;
        connections.delete(row.data_id);
        yield* Effect.promise(() => prior.close());
      }
      const dir = dataDirectory(row.data_id);
      yield* Effect.tryPromise({
        try: () => NodeFSP.mkdir(dir, { recursive: true, mode: 0o700 }),
        catch: dbError,
      });
      cached = yield* Effect.tryPromise({
        try: () =>
          workers.open(
            { directory: dir, timeZone: row.time_zone, maxBytes: row.quota_bytes },
            limits.migrate,
            trackFile,
          ),
        catch: dbError,
      });
      connections.set(row.data_id, cached);
    }
    return cached;
  });

  const enforceDueRetentionLocked = Effect.fn("AppDataService.enforceDueRetentionLocked")(
    function* (row: AppDataRow, connection: ConnectionWorker, force = false) {
      const currentMs = nowMs();
      const tz = isValidIanaTimeZone(row.time_zone) ? row.time_zone : "UTC";
      const currentDayKey = calendarDayKeyForInstant(currentMs, tz);
      if (!force && lastEnforcedDay.get(row.data_id) === currentDayKey) {
        return false;
      }
      const result = yield* Effect.tryPromise({
        try: () => connection.call("enforceDueRetention", { nowMs: currentMs }, limits.migrate),
        catch: dbError,
      });
      lastEnforcedDay.set(row.data_id, result.dayKey);
      if (result.applied && result.tables.length > 0) {
        yield* touchUpdatedAt(row.data_id);
        yield* publishDataChange({
          dataId: AppDataId.make(row.data_id),
          tables: [...result.tables],
          schemaChanged: false,
          source: "user",
        });
        yield* publishLibraryChange("updated", AppDataId.make(row.data_id));
      }
      return result.applied;
    },
  );

  const withDataset = Effect.fn("AppDataService.withDataset")(function* <A>(
    dataId: AppDataId,
    optionsForCall: { readonly enforceBeforeRead?: boolean },
    use: (connection: ConnectionWorker, row: AppDataRow) => Effect.Effect<A, ProjectDbError>,
  ) {
    return yield* lock.withLock(
      dataId,
      Effect.gen(function* () {
        yield* cancelIdleClose(dataId);
        const row = yield* requireActiveRow(dataId);
        const connection = yield* openLockedConnection(row);
        if (optionsForCall.enforceBeforeRead) {
          yield* enforceDueRetentionLocked(row, connection, false);
        }
        return yield* use(connection, row);
      }).pipe(Effect.ensuring(scheduleIdleClose(dataId)), Effect.uninterruptible),
    );
  });

  const isInternalTable = (appId: string, name: string) =>
    /^(_base_|_bottega_|sqlite_)/iu.test(name) ||
    (appId === X_APP_SOURCE.packageId && !Object.hasOwn(xPublicFields, name));

  const buildSummaryLocked = Effect.fn("AppDataService.buildSummaryLocked")(function* (
    row: AppDataRow,
    connection: ConnectionWorker,
  ): Effect.fn.Return<AppDataSummary, ProjectDbError> {
    const [tables, metadata, authorizedProjectCount] = yield* Effect.all([
      Effect.tryPromise({
        try: () => connection.call("tables", null, limits.tables),
        catch: dbError,
      }),
      Effect.tryPromise({
        try: () => connection.call("getMetadata", null, limits.tables),
        catch: dbError,
      }),
      countActiveGrants(row.data_id),
    ]);
    return {
      dataId: AppDataId.make(row.data_id),
      appId: row.app_id,
      name: row.name,
      description: row.description,
      timeZone: metadata.timeZone || row.time_zone,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      quotaBytes: row.quota_bytes,
      sizeBytes: metadata.sizeBytes,
      dataVersion: metadata.dataVersion,
      schemaVersion: Number(row.schema_version ?? 0),
      retentionPolicy: metadata.retentionPolicy,
      tables: tables.map((table) => ({
        name: table.name,
        ...(table.tableId ? { tableId: table.tableId } : {}),
        description: table.description,
        hidden: table.hidden === true || isInternalTable(row.app_id, table.name),
        rowCount: table.rowCount,
      })),
      authorizedProjectCount,
    };
  });

  const enforceRetentionSweep = Effect.fn("AppDataService.enforceRetentionSweep")(function* () {
    const activeRows = yield* sql<AppDataRow>`
      SELECT data_id, app_id, name, description, time_zone, quota_bytes, schema_version, status, created_at, updated_at, deleted_at
      FROM bottega_app_data
      WHERE status = 'active'
    `.pipe(Effect.mapError(dbError));
    let enforced = 0;
    for (const row of activeRows) {
      const didApply = yield* lock
        .withLock(
          row.data_id,
          Effect.gen(function* () {
            yield* cancelIdleClose(row.data_id);
            const live = yield* readRegistryRow(row.data_id);
            if (!live || live.status !== "active") return false;
            const connection = yield* openLockedConnection(live);
            return yield* enforceDueRetentionLocked(live, connection, true);
          }).pipe(Effect.ensuring(scheduleIdleClose(row.data_id)), Effect.uninterruptible),
        )
        .pipe(Effect.orElseSucceed(() => false));
      if (didApply) enforced += 1;
    }
    return enforced;
  });

  // Periodic host-side retention sweep catches midnight boundaries and host sleep/wake cycles even when Apps are uninstalled.
  const sweepIntervalMs = options.retentionIntervalMs ?? DEFAULT_RETENTION_SWEEP_MS;
  if (sweepIntervalMs > 0) {
    yield* enforceRetentionSweep().pipe(
      Effect.ignoreCause,
      Effect.repeat(Schedule.spaced(Duration.millis(sweepIntervalMs))),
      Effect.forkIn(scope),
    );
  }

  return AppDataService.of({
    accessBase: Effect.fn("AppDataService.accessBase")(function* (dataId, input) {
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection, row) =>
        Effect.gen(function* () {
          const x = row.app_id === X_APP_SOURCE.packageId;
          if (x) {
            const origins =
              yield* sql`SELECT 1 FROM bottega_base_app_origins WHERE data_id=${dataId} AND package_id=${X_APP_SOURCE.packageId} AND repo=${X_APP_SOURCE.repo}`.pipe(
                Effect.mapError(dbError),
              );
            if (!origins.length)
              return yield* new ProjectDbError({
                code: "invalid_request",
                message: "Verify this X installation before viewing its data.",
              });
          }
          // Read from the active, verified installation on every access. Uninstall removes the write ceiling.
          const [installation] = x
            ? []
            : yield* sql<{ manifest_json: string }>`SELECT manifest_json FROM bottega_installed_apps
           WHERE data_id=${dataId} AND package_id=${row.app_id}`.pipe(Effect.mapError(dbError));
          const manifest = installation
            ? Option.getOrUndefined(installedManifest(installation.manifest_json))
            : undefined;
          const permissions =
            manifest && manifest.id === row.app_id ? (manifest.baseWrites ?? []) : [];
          return yield* Effect.tryPromise({
            try: () =>
              connection.call(
                "accessBase",
                { ...input, x, app: true, permissions, xPublicFields },
                limits.query,
              ),
            catch: dbError,
          });
        }),
      );
    }),
    create: Effect.fn("AppDataService.create")(function* (input: AppDataCreateInput) {
      const dataId =
        input.dataId ?? AppDataId.make(`appdata_${NodeCrypto.randomBytes(12).toString("hex")}`);
      const timeZone = input.timeZone ?? detectHostTimeZone();
      const quotaBytes = input.quotaBytes ?? APP_DATA_DEFAULT_QUOTA_BYTES;
      const description = input.description ?? "";
      return yield* lock.withLock(
        dataId,
        Effect.gen(function* () {
          yield* cancelIdleClose(dataId);
          const existing = yield* readRegistryRow(dataId);
          if (existing) {
            return yield* new ProjectDbError({
              code: existing.status === "deleted" ? "data_deleted" : "conflict",
              message:
                existing.status === "deleted"
                  ? "This dataset ID was permanently deleted and cannot be reused."
                  : "A dataset with this ID already exists.",
            });
          }
          const nowIso = new Date(nowMs()).toISOString();
          yield* sql`
            INSERT INTO bottega_app_data
              (data_id, app_id, name, description, time_zone, quota_bytes, status, created_at, updated_at, deleted_at)
            VALUES
              (${dataId}, ${input.appId}, ${input.name}, ${description}, ${timeZone}, ${quotaBytes}, 'active', ${nowIso}, ${nowIso}, NULL)
          `.pipe(Effect.mapError(dbError));

          const row = yield* requireActiveRow(dataId);
          const connection = yield* openLockedConnection(row);
          const summary = yield* buildSummaryLocked(row, connection);
          yield* publishLibraryChange("created", dataId);
          return summary;
        }).pipe(Effect.ensuring(scheduleIdleClose(dataId)), Effect.uninterruptible),
      );
    }),

    list: Effect.fn("AppDataService.list")(function* (input: AppDataListInput = {}) {
      const rows = input.appId
        ? yield* sql<AppDataRow>`
            SELECT data_id, app_id, name, description, time_zone, quota_bytes, schema_version, status, created_at, updated_at, deleted_at
            FROM bottega_app_data
            WHERE status = 'active' AND app_id = ${input.appId}
            ORDER BY updated_at DESC, data_id ASC
          `.pipe(Effect.mapError(dbError))
        : yield* sql<AppDataRow>`
            SELECT data_id, app_id, name, description, time_zone, quota_bytes, schema_version, status, created_at, updated_at, deleted_at
            FROM bottega_app_data
            WHERE status = 'active'
            ORDER BY updated_at DESC, data_id ASC
          `.pipe(Effect.mapError(dbError));

      const datasets: AppDataSummary[] = [];
      for (const row of rows) {
        const summary = yield* withDataset(
          AppDataId.make(row.data_id),
          { enforceBeforeRead: true },
          (connection, activeRow) => buildSummaryLocked(activeRow, connection),
        ).pipe(
          Effect.catchIf(
            (error) => error.code === "data_deleted",
            () => Effect.succeed(null),
          ),
        );
        if (summary !== null) datasets.push(summary);
      }
      return { datasets };
    }),

    get: Effect.fn("AppDataService.get")(function* ({ dataId }: AppDataGetInput) {
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection, row) =>
        buildSummaryLocked(row, connection),
      );
    }),

    delete: Effect.fn("AppDataService.delete")(function* ({ dataId }: AppDataDeleteInput) {
      return yield* lock.withLock(
        dataId,
        Effect.gen(function* () {
          yield* cancelIdleClose(dataId);
          yield* requireActiveRow(dataId);

          // Close the SQLite worker before marking tombstone and deleting files on disk.
          const cached = connections.get(dataId);
          if (cached) {
            connections.delete(dataId);
            yield* Effect.promise(() => cached.close());
          }
          lastEnforcedDay.delete(dataId);

          const nowIso = new Date(nowMs()).toISOString();
          const revokedGrantCount = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                const activeGrants = yield* sql<{ readonly count: number }>`
                SELECT COUNT(*) AS count
                FROM bottega_base_grants g JOIN bottega_base_sources s USING(source_id)
                WHERE s.kind='appData' AND s.target=${dataId} AND g.revoked IS NULL
                  AND (g.expires IS NULL OR g.expires>${nowMs()})
              `;
                yield* sql`
                UPDATE bottega_app_data
                SET status = 'deleted', deleted_at = ${nowIso}, updated_at = ${nowIso}
                WHERE data_id = ${dataId}
              `;
                return Number(activeGrants[0]?.count ?? 0);
              }),
            )
            .pipe(Effect.mapError(dbError));

          yield* Effect.tryPromise({
            try: () => NodeFSP.rm(dataDirectory(dataId), { recursive: true, force: true }),
            catch: dbError,
          });

          yield* publishDataChange({
            dataId,
            tables: [],
            schemaChanged: true,
            deleted: true,
            source: "user",
          });
          yield* publishLibraryChange("deleted", dataId);

          return {
            deleted: true as const,
            dataId,
            revokedGrantCount,
          };
        }).pipe(Effect.uninterruptible),
      );
    }),

    query: Effect.fn("AppDataService.query")(function* ({ dataId, ...request }) {
      yield* checkSize(request.sql, request.params);
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection) =>
        Effect.tryPromise({
          try: () => connection.call("query", request, limits.query),
          catch: dbError,
        }),
      );
    }),

    exec: Effect.fn("AppDataService.exec")(function* ({ dataId, source, ...write }) {
      yield* checkSize(write.sql, write.params);
      return yield* withDataset(dataId, { enforceBeforeRead: false }, (connection) =>
        Effect.gen(function* () {
          const { tables, ...result } = yield* Effect.tryPromise({
            try: () => connection.call("exec", write, limits.exec),
            catch: dbError,
          });
          if (!result.rejected && tables.length > 0) {
            lastEnforcedDay.delete(dataId);
            yield* touchUpdatedAt(dataId);
            yield* publishDataChange({
              dataId,
              tables,
              schemaChanged: false,
              source,
            });
            yield* publishLibraryChange("updated", dataId);
          }
          return result;
        }),
      );
    }),

    transaction: Effect.fn("AppDataService.transaction")(function* ({
      dataId,
      source,
      steps,
      readOnly,
    }) {
      for (const step of steps) {
        yield* checkSize(step.sql, step.params);
      }
      // Enforce due retention before any transaction because DML steps such as INSERT ... SELECT can read rows.
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection) =>
        Effect.gen(function* () {
          const { tables, ...result } = yield* Effect.tryPromise({
            try: () =>
              connection.call(
                "transaction",
                { steps, ...(readOnly !== undefined ? { readOnly } : {}) },
                limits.exec,
              ),
            catch: dbError,
          });
          if (tables.length > 0) {
            lastEnforcedDay.delete(dataId);
            yield* touchUpdatedAt(dataId);
            yield* publishDataChange({
              dataId,
              tables,
              schemaChanged: false,
              source,
            });
            yield* publishLibraryChange("updated", dataId);
          }
          return result;
        }),
      );
    }),

    updateRow: Effect.fn("AppDataService.updateRow")(function* ({ dataId, source, ...write }) {
      yield* checkSize(
        write.table,
        write.columns.flatMap((c) => [c.column, c.expected.value, c.next.value]),
      );
      return yield* withDataset(dataId, { enforceBeforeRead: false }, (connection) =>
        Effect.gen(function* () {
          const { tables, ...result } = yield* Effect.tryPromise({
            try: () => connection.call("updateRow", write, limits.exec),
            catch: dbError,
          });
          if (result.status === "updated" && tables.length > 0) {
            lastEnforcedDay.delete(dataId);
            yield* touchUpdatedAt(dataId);
            yield* publishDataChange({
              dataId,
              tables,
              schemaChanged: false,
              source,
            });
            yield* publishLibraryChange("updated", dataId);
          }
          return result;
        }),
      );
    }),

    migrate: Effect.fn("AppDataService.migrate")(function* ({ dataId, ...migration }) {
      yield* checkSize(migration.sql);
      return yield* withDataset(dataId, { enforceBeforeRead: false }, (connection) =>
        Effect.gen(function* () {
          const committed = yield* Effect.tryPromise({
            try: () => connection.call("migrate", { migration }, limits.migrate),
            catch: dbError,
          });
          lastEnforcedDay.delete(dataId);
          yield* touchUpdatedAt(dataId);
          yield* publishDataChange({
            dataId,
            tables: [...committed.tables],
            schemaChanged: true,
            source:
              migration.source === "user" ? "user" : migration.source === "agent" ? "agent" : "app",
          });
          yield* publishLibraryChange("updated", dataId);
          return { id: committed.id };
        }),
      );
    }),

    tables: Effect.fn("AppDataService.tables")(function* ({ dataId }: AppDataTablesInput) {
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection, row) =>
        Effect.tryPromise({
          try: () => connection.call("tables", null, limits.tables),
          catch: dbError,
        }).pipe(
          Effect.map((tables) =>
            tables.map((t) => (isInternalTable(row.app_id, t.name) ? { ...t, hidden: true } : t)),
          ),
        ),
      );
    }),

    setTableVisibility: Effect.fn("AppDataService.setTableVisibility")(function* ({
      dataId,
      table,
      hidden,
    }) {
      return yield* withDataset(dataId, { enforceBeforeRead: false }, (connection) =>
        Effect.gen(function* () {
          const result = yield* Effect.tryPromise({
            try: () => connection.call("setTableVisibility", { table, hidden }, limits.exec),
            catch: dbError,
          });
          yield* touchUpdatedAt(dataId);
          yield* publishDataChange({
            dataId,
            tables: [result.table],
            schemaChanged: true,
            source: "app",
          });
          yield* publishLibraryChange("updated", dataId);
          return result;
        }),
      );
    }),

    getMetadata: Effect.fn("AppDataService.getMetadata")(function* ({
      dataId,
    }: AppDataGetMetadataInput) {
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection) =>
        Effect.tryPromise({
          try: () => connection.call("getMetadata", null, limits.tables),
          catch: dbError,
        }),
      );
    }),

    previewRetentionPolicy: Effect.fn("AppDataService.previewRetentionPolicy")(function* ({
      dataId,
      policy,
    }) {
      return yield* withDataset(dataId, { enforceBeforeRead: false }, (connection) =>
        Effect.tryPromise({
          try: () =>
            connection.call("previewRetentionPolicy", { policy, nowMs: nowMs() }, limits.query),
          catch: dbError,
        }),
      );
    }),

    applyRetentionPolicy: Effect.fn("AppDataService.applyRetentionPolicy")(function* ({
      dataId,
      source,
      expectedDataVersion,
      expectedDayKey,
      policy,
    }) {
      return yield* withDataset(dataId, { enforceBeforeRead: false }, (connection) =>
        Effect.gen(function* () {
          const { tables, ...result } = yield* Effect.tryPromise({
            try: () =>
              connection.call(
                "applyRetentionPolicy",
                {
                  options: { expectedDataVersion, expectedDayKey, policy },
                  nowMs: nowMs(),
                },
                limits.migrate,
              ),
            catch: dbError,
          });
          if (result.status === "applied") {
            lastEnforcedDay.set(dataId, result.dayKey);
            yield* touchUpdatedAt(dataId, policy.timeZone);
            if (tables.length > 0) {
              yield* publishDataChange({
                dataId,
                tables,
                schemaChanged: false,
                source,
              });
            }
            yield* publishLibraryChange("updated", dataId);
          }
          return result;
        }),
      );
    }),

    enforceRetentionSweep,
    subscribe: (input: AppDataSubscribeInput) => {
      const tableKeys = new Set(input.tables.map(nameKey));
      return Stream.unwrap(
        Effect.gen(function* () {
          yield* withDataset(input.dataId, { enforceBeforeRead: false }, (connection) =>
            Effect.tryPromise({
              try: () => connection.call("check", null, limits.tables),
              catch: dbError,
            }),
          );
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              watchers.set(input.dataId, (watchers.get(input.dataId) ?? 0) + 1);
            }),
            () =>
              Effect.sync(() => {
                const next = (watchers.get(input.dataId) ?? 1) - 1;
                if (next <= 0) watchers.delete(input.dataId);
                else watchers.set(input.dataId, next);
              }).pipe(
                Effect.andThen(
                  lock.withLock(
                    input.dataId,
                    cancelIdleClose(input.dataId).pipe(
                      Effect.andThen(scheduleIdleClose(input.dataId)),
                    ),
                  ),
                ),
                Effect.forkIn(scope),
                Effect.asVoid,
              ),
          );
          return Stream.fromPubSub(dataChanges).pipe(
            Stream.filter((event) => {
              if (event.dataId !== input.dataId) return false;
              if (event.deleted || event.schemaChanged || tableKeys.size === 0) return true;
              return event.tables.some((table) => tableKeys.has(nameKey(table)));
            }),
          );
        }),
      );
    },

    subscribeLibrary: () => Stream.fromPubSub(libraryChanges),
  });
});

export const layer = Layer.effect(AppDataService, make());

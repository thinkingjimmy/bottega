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
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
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
  type AppDataGrantProjectInput,
  type AppDataGrantSummary,
  type AppDataLibraryChanged,
  type AppDataListGrantsInput,
  type AppDataListGrantsResult,
  type AppDataListInput,
  type AppDataListResult,
  type AppDataMigrateInput,
  type AppDataPreviewRetentionInput,
  type AppDataQueryInput,
  type AppDataRevokeProjectInput,
  type AppDataRevokeProjectResult,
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

interface AppDataGrantRow {
  readonly data_id: string;
  readonly project_id: string;
  readonly allowed_tables_json: string;
  readonly granted_at: string;
  readonly revoked_at: string | null;
}

export interface ProjectGrantedDatasetSummary {
  readonly dataId: AppDataId;
  readonly appId: string;
  readonly name: string;
  readonly description: string;
  readonly timeZone: string;
  readonly allowedTables: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
    readonly rowCount: number;
  }>;
  readonly grantedAt: string;
}

const AllowedTablesJsonSchema = Schema.fromJsonString(Schema.Array(Schema.String));
const decodeAllowedTablesOption = Schema.decodeOption(AllowedTablesJsonSchema);
const encodeAllowedTables = Schema.encodeSync(AllowedTablesJsonSchema);
const decodeAllowedTables = (raw: string): ReadonlyArray<string> => {
  const decoded = decodeAllowedTablesOption(raw);
  return decoded._tag === "Some" ? decoded.value : [];
};

export interface AppDataServiceOptions {
  readonly rootDir?: string | undefined;
  readonly timeLimits?: Partial<TimeLimits> | undefined;
  readonly idleLimit?: number | undefined;
  readonly retentionIntervalMs?: number | undefined;
  readonly nowMs?: (() => number) | undefined;
  readonly workers?: ReturnType<typeof makeConnectionWorkers> | undefined;
}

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

export class AppDataService extends Context.Service<
  AppDataService,
  {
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
    readonly listGrants: (
      input: AppDataListGrantsInput,
    ) => Effect.Effect<AppDataListGrantsResult, ProjectDbError>;
    readonly grantProject: (
      input: AppDataGrantProjectInput,
    ) => Effect.Effect<AppDataGrantSummary, ProjectDbError>;
    readonly revokeProject: (
      input: AppDataRevokeProjectInput,
    ) => Effect.Effect<AppDataRevokeProjectResult, ProjectDbError>;
    readonly listGrantedForProject: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<ProjectGrantedDatasetSummary>, ProjectDbError>;
    readonly queryForProject: (
      input: AppDataQueryInput & { readonly projectId: ProjectId },
    ) => Effect.Effect<ProjectDbQueryResult, ProjectDbError>;
    readonly recordSchemaVersion: (
      dataId: AppDataId,
      schemaVersion: number,
    ) => Effect.Effect<number, ProjectDbError>;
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
  const lock = yield* KeyedLock.make<string>();
  const scope = yield* Effect.scope;

  const connections = new Map<string, ConnectionWorker>();
  const idleCloses = new Map<string, Fiber.Fiber<void>>();
  const watchers = new Map<string, number>();
  const lastEnforcedDay = new Map<string, string>();

  const dataChanges = yield* PubSub.unbounded<AppDataChanged>();
  const libraryChanges = yield* PubSub.unbounded<AppDataLibraryChanged>();
  let dataChangeRevision = 0;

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
      SELECT COUNT(*) AS count
      FROM bottega_app_data_grants
      WHERE data_id = ${dataId} AND revoked_at IS NULL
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
        hidden: table.hidden === true,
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
                FROM bottega_app_data_grants
                WHERE data_id = ${dataId} AND revoked_at IS NULL
              `;
                yield* sql`
                UPDATE bottega_app_data_grants
                SET revoked_at = ${nowIso}
                WHERE data_id = ${dataId} AND revoked_at IS NULL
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
      const readsData =
        readOnly === true ||
        steps.some(
          (step) =>
            step.readOnly === true || /^\s*(?:SELECT|WITH|EXPLAIN|VALUES)\b/i.test(step.sql),
        );
      return yield* withDataset(dataId, { enforceBeforeRead: readsData }, (connection) =>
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
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection) =>
        Effect.tryPromise({
          try: () => connection.call("tables", null, limits.tables),
          catch: dbError,
        }),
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

    listGrants: Effect.fn("AppDataService.listGrants")(function* ({
      dataId,
    }: AppDataListGrantsInput) {
      yield* requireActiveRow(dataId);
      const rows = yield* sql<AppDataGrantRow>`
        SELECT data_id, project_id, allowed_tables_json, granted_at, revoked_at
        FROM bottega_app_data_grants
        WHERE data_id = ${dataId} AND revoked_at IS NULL
        ORDER BY granted_at DESC, project_id ASC
      `.pipe(Effect.mapError(dbError));
      return {
        grants: rows.map((row) => ({
          dataId: AppDataId.make(row.data_id),
          projectId: row.project_id as ProjectId,
          allowedTables: [...decodeAllowedTables(row.allowed_tables_json)],
          grantedAt: row.granted_at,
        })),
      };
    }),

    grantProject: Effect.fn("AppDataService.grantProject")(function* (
      input: AppDataGrantProjectInput,
    ) {
      return yield* withDataset(input.dataId, { enforceBeforeRead: false }, (connection) =>
        Effect.gen(function* () {
          const allTables = yield* Effect.tryPromise({
            try: () => connection.call("tables", null, limits.tables),
            catch: dbError,
          });
          const byKey = new Map(allTables.map((t) => [nameKey(t.name), t]));
          const canonicalTables: string[] = [];
          const seen = new Set<string>();
          for (const requested of input.allowedTables) {
            const key = nameKey(requested);
            if (seen.has(key)) continue;
            const table = byKey.get(key);
            if (!table || table.hidden === true) {
              return yield* new ProjectDbError({
                code: "invalid_request",
                message: `Table "${requested}" is not a visible table in this dataset.`,
              });
            }
            seen.add(key);
            canonicalTables.push(table.name);
          }
          if (canonicalTables.length === 0) {
            return yield* new ProjectDbError({
              code: "invalid_request",
              message: "Select at least one visible table to grant read-only access.",
            });
          }
          const nowIso = new Date(nowMs()).toISOString();
          const encoded = encodeAllowedTables(canonicalTables);
          yield* sql`
            INSERT INTO bottega_app_data_grants (data_id, project_id, allowed_tables_json, granted_at, revoked_at)
            VALUES (${input.dataId}, ${input.projectId}, ${encoded}, ${nowIso}, NULL)
            ON CONFLICT (data_id, project_id) DO UPDATE SET
              allowed_tables_json = excluded.allowed_tables_json,
              granted_at = excluded.granted_at,
              revoked_at = NULL
          `.pipe(Effect.mapError(dbError));
          yield* touchUpdatedAt(input.dataId);
          yield* publishLibraryChange("updated", input.dataId);
          return {
            dataId: input.dataId,
            projectId: input.projectId,
            allowedTables: canonicalTables,
            grantedAt: nowIso,
          } satisfies AppDataGrantSummary;
        }),
      );
    }),

    revokeProject: Effect.fn("AppDataService.revokeProject")(function* (
      input: AppDataRevokeProjectInput,
    ) {
      return yield* lock.withLock(
        input.dataId,
        Effect.gen(function* () {
          yield* requireActiveRow(input.dataId);
          const nowIso = new Date(nowMs()).toISOString();
          const existing = yield* sql<{ readonly count: number }>`
            SELECT COUNT(*) AS count
            FROM bottega_app_data_grants
            WHERE data_id = ${input.dataId} AND project_id = ${input.projectId} AND revoked_at IS NULL
          `.pipe(Effect.mapError(dbError));
          const hadGrant = Number(existing[0]?.count ?? 0) > 0;
          if (hadGrant) {
            yield* sql`
              UPDATE bottega_app_data_grants
              SET revoked_at = ${nowIso}
              WHERE data_id = ${input.dataId} AND project_id = ${input.projectId} AND revoked_at IS NULL
            `.pipe(Effect.mapError(dbError));
            yield* touchUpdatedAt(input.dataId);
            yield* publishLibraryChange("updated", input.dataId);
          }
          return {
            revoked: hadGrant,
            dataId: input.dataId,
            projectId: input.projectId,
          } satisfies AppDataRevokeProjectResult;
        }),
      );
    }),

    listGrantedForProject: Effect.fn("AppDataService.listGrantedForProject")(function* (
      projectId: ProjectId,
    ) {
      const rows = yield* sql<AppDataGrantRow & AppDataRow>`
        SELECT g.data_id, g.project_id, g.allowed_tables_json, g.granted_at, g.revoked_at,
               d.app_id, d.name, d.description, d.time_zone, d.quota_bytes, d.schema_version,
               d.status, d.created_at, d.updated_at, d.deleted_at
        FROM bottega_app_data_grants g
        JOIN bottega_app_data d ON d.data_id = g.data_id
        WHERE g.project_id = ${projectId} AND g.revoked_at IS NULL AND d.status = 'active'
        ORDER BY d.updated_at DESC, d.data_id ASC
      `.pipe(Effect.mapError(dbError));
      const results: ProjectGrantedDatasetSummary[] = [];
      for (const row of rows) {
        const grantedKeys = new Set(decodeAllowedTables(row.allowed_tables_json).map(nameKey));
        if (grantedKeys.size === 0) continue;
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
        if (!summary) continue;
        const allowedTables = summary.tables
          .filter((table) => !table.hidden && grantedKeys.has(nameKey(table.name)))
          .map((table) => ({
            name: table.name,
            description: table.description,
            rowCount: table.rowCount,
          }));
        if (allowedTables.length === 0) continue;
        results.push({
          dataId: summary.dataId,
          appId: summary.appId,
          name: summary.name,
          description: summary.description,
          timeZone: summary.timeZone,
          allowedTables,
          grantedAt: row.granted_at,
        });
      }
      return results;
    }),

    queryForProject: Effect.fn("AppDataService.queryForProject")(function* ({
      dataId,
      projectId,
      ...request
    }) {
      yield* checkSize(request.sql, request.params);
      return yield* withDataset(dataId, { enforceBeforeRead: true }, (connection) =>
        Effect.gen(function* () {
          const grantRows = yield* sql<AppDataGrantRow>`
            SELECT data_id, project_id, allowed_tables_json, granted_at, revoked_at
            FROM bottega_app_data_grants
            WHERE data_id = ${dataId} AND project_id = ${projectId} AND revoked_at IS NULL
            LIMIT 1
          `.pipe(Effect.mapError(dbError));
          const grant = grantRows[0];
          if (!grant) {
            return yield* new ProjectDbError({
              code: "reserved_table",
              message: "This project does not have read-only access to that Space dataset.",
            });
          }
          const grantedKeys = new Set(decodeAllowedTables(grant.allowed_tables_json).map(nameKey));
          const allTables = yield* Effect.tryPromise({
            try: () => connection.call("tables", null, limits.tables),
            catch: dbError,
          });
          const effectiveAllowed = allTables
            .filter((table) => table.hidden !== true && grantedKeys.has(nameKey(table.name)))
            .map((table) => table.name);
          if (effectiveAllowed.length === 0) {
            return yield* new ProjectDbError({
              code: "reserved_table",
              message: "No visible tables are currently granted to this project for that dataset.",
            });
          }
          return yield* Effect.tryPromise({
            try: () =>
              connection.call(
                "query",
                { ...request, allowedTables: effectiveAllowed },
                limits.query,
              ),
            catch: dbError,
          });
        }),
      );
    }),

    recordSchemaVersion: Effect.fn("AppDataService.recordSchemaVersion")(function* (
      dataId: AppDataId,
      schemaVersion: number,
    ) {
      return yield* lock.withLock(
        dataId,
        Effect.gen(function* () {
          const row = yield* requireActiveRow(dataId);
          const nextFloor = Math.max(Number(row.schema_version ?? 0), schemaVersion);
          if (nextFloor > Number(row.schema_version ?? 0)) {
            const nowIso = new Date(nowMs()).toISOString();
            yield* sql`
              UPDATE bottega_app_data
              SET schema_version = ${nextFloor}, updated_at = ${nowIso}
              WHERE data_id = ${dataId} AND status = 'active'
            `.pipe(Effect.mapError(dbError));
          }
          return nextFloor;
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

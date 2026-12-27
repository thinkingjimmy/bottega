/**
 * [INPUT]: ProjectStore, project folders, SQLite workers, change subscriptions, SpaceFolderService (optional), and the Base card writer.
 * [OUTPUT]: ProjectDb serves SQL, table pins, lock-protected VACUUM INTO snapshots, subscriptions, and Space folder Base catalog lookup, and records tables created by agents.
 * [POS]: Owns the project database service, its per-project lock, the idle close of each unwatched project's subprocess, and change publishing. RPC and MCP use the same service. SQL runs in ConnectionWorker subprocesses.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- vacuumSnapshot stages and removes a sibling temporary file after subprocess exit.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ProjectDbError,
  SpaceFolderError,
  baseTableRoute,
  calendarDayKeyForInstant,
  isValidIanaTimeZone,
  type ProjectDbApplyRetentionInput,
  type ProjectDbApplyRetentionResult,
  type ProjectDbChanged,
  type ProjectDbCreateBlankTableInput,
  type ProjectDbCreateBlankTableResult,
  type ProjectDbExecInput,
  type ProjectDbExecResult,
  type ProjectDbGetMetadataInput,
  type ProjectDbMetadataResult,
  type ProjectDbMigrateInput,
  type ProjectDbMigrateResult,
  type ProjectDbPreviewRetentionInput,
  type ProjectDbPreviewRetentionResult,
  type ProjectDbQueryInput,
  type ProjectDbQueryResult,
  type ProjectDbRenameTableInput,
  type ProjectDbRenameTableResult,
  type ProjectDbRestoreTableInput,
  type ProjectDbRestoreTableResult,
  type ProjectDbSetTableVisibilityInput,
  type ProjectDbSubscribeInput,
  type ProjectDbTableInfo,
  type ProjectDbTableVisibilityResult,
  type ProjectDbTablesInput,
  type ProjectDbTablesResult,
  type ProjectDbTransactionInput,
  type ProjectDbTransactionResult,
  type ProjectDbTrashTableInput,
  type ProjectDbTrashTableResult,
  type ProjectDbUpdateAttachmentsInput,
  type ProjectDbUpdateAttachmentsResult,
  type ProjectDbUpdateRowInput,
  type ProjectDbUpdateRowResult,
  type ProjectDbVerifyAttachmentTargetInput,
  type ProjectDbVerifyAttachmentTargetResult,
} from "@t3tools/contracts/bottega";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { inspectAttachment } from "../apps/AppFiles.ts";
// bottega: Block ProjectDb writes while a project move is active or completed while keeping reads available.
import { ProjectMoveFence } from "../bottega/projectMove/ProjectMoveFence.ts";
import { SpaceFolderService } from "../bottega/spaceFolders/SpaceFolderService.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { ProjectCloneTracker } from "../project/ProjectCloneTracker.ts";
import * as Changes from "./Changes.ts";
import {
  defaultTimeLimits,
  makeConnectionWorkers,
  type ConnectionWorker,
  type TimeLimits,
} from "./ConnectionWorker.ts";
import { ensureProjectFolder, projectDataDirectory } from "./ProjectFolder.ts";
import { makeRecordBaseTableCards, type RecordBaseTableCards } from "./ThreadBaseTables.ts";
import {
  isBaseTablePinned,
  refreshBaseIndex,
  setBaseTablePinned,
  touchBaseIndexTables,
} from "./tableIndex/BaseTableIndex.ts";
import { nameKey } from "./worker/SqlPolicy.ts";
import type { CommittedMigration } from "./worker/Migrator.ts";

interface ProjectLocation {
  readonly title: string;
  readonly workspaceRoot: string;
  readonly createdAt: string;
}

type MigrationOrigin = { readonly threadId?: ThreadId; readonly runId?: RunId | null | undefined };
type MigrationInput = ProjectDbMigrateInput & MigrationOrigin;
type CreateTableInput = ProjectDbTableInfo & {
  readonly projectId: ProjectId;
  readonly sql: string;
} & MigrationOrigin;

interface ProjectDbOptions {
  readonly timeLimits?: Partial<TimeLimits> | undefined;
  readonly idleLimit?: number | undefined;
  readonly nowMs?: (() => number) | undefined;
  readonly retentionIntervalMs?: number | undefined;
  readonly listProjects?:
    | (() => Effect.Effect<
        ReadonlyArray<{ readonly id: ProjectId; readonly workspaceRoot: string }>,
        ProjectDbError
      >)
    | undefined;
  readonly workers?: ReturnType<typeof makeConnectionWorkers>;
  readonly recordBaseTableCards?: RecordBaseTableCards;
  readonly spaceFolders?: SpaceFolderService["Service"] | undefined;
  readonly projectMoveFence?: ProjectMoveFence["Service"] | undefined;
}

export class ProjectDb extends Context.Service<
  ProjectDb,
  {
    readonly query: (
      input: ProjectDbQueryInput,
    ) => Effect.Effect<ProjectDbQueryResult, ProjectDbError>;
    readonly exec: (
      input: ProjectDbExecInput,
    ) => Effect.Effect<ProjectDbExecResult, ProjectDbError>;
    readonly transaction: (
      input: ProjectDbTransactionInput,
    ) => Effect.Effect<ProjectDbTransactionResult, ProjectDbError>;
    readonly setTableVisibility: (
      input: ProjectDbSetTableVisibilityInput,
    ) => Effect.Effect<ProjectDbTableVisibilityResult, ProjectDbError>;
    readonly getMetadata: (
      input: ProjectDbGetMetadataInput,
    ) => Effect.Effect<ProjectDbMetadataResult, ProjectDbError>;
    readonly previewRetentionPolicy: (
      input: ProjectDbPreviewRetentionInput,
    ) => Effect.Effect<ProjectDbPreviewRetentionResult, ProjectDbError>;
    readonly applyRetentionPolicy: (
      input: ProjectDbApplyRetentionInput,
    ) => Effect.Effect<ProjectDbApplyRetentionResult, ProjectDbError>;
    readonly updateRow: (
      input: ProjectDbUpdateRowInput,
    ) => Effect.Effect<ProjectDbUpdateRowResult, ProjectDbError>;
    readonly updateAttachments: (
      input: ProjectDbUpdateAttachmentsInput,
    ) => Effect.Effect<ProjectDbUpdateAttachmentsResult, ProjectDbError>;
    readonly verifyAttachmentTarget: (
      input: ProjectDbVerifyAttachmentTargetInput,
    ) => Effect.Effect<ProjectDbVerifyAttachmentTargetResult, ProjectDbError>;
    readonly createTable: (
      input: CreateTableInput,
    ) => Effect.Effect<ProjectDbMigrateResult, ProjectDbError>;
    readonly migrate: (
      input: MigrationInput,
    ) => Effect.Effect<
      ProjectDbMigrateResult & Pick<CommittedMigration, "destructive">,
      ProjectDbError
    >;
    readonly tables: (
      input: ProjectDbTablesInput,
    ) => Effect.Effect<ProjectDbTablesResult, ProjectDbError>;
    readonly createBlankTable: (
      input: ProjectDbCreateBlankTableInput,
    ) => Effect.Effect<ProjectDbCreateBlankTableResult, ProjectDbError>;
    readonly renameTable: (
      input: ProjectDbRenameTableInput,
    ) => Effect.Effect<ProjectDbRenameTableResult, ProjectDbError>;
    readonly trashTable: (
      input: ProjectDbTrashTableInput,
    ) => Effect.Effect<ProjectDbTrashTableResult, ProjectDbError>;
    readonly restoreTable: (
      input: ProjectDbRestoreTableInput,
    ) => Effect.Effect<ProjectDbRestoreTableResult, ProjectDbError>;
    readonly pinTable: (
      projectId: ProjectId,
      table: string,
      pinned: boolean,
    ) => Effect.Effect<void, ProjectDbError>;
    readonly vacuumSnapshot: (input: {
      readonly projectId: ProjectId;
      readonly destinationPath: string;
    }) => Effect.Effect<{ readonly sizeBytes: number }, ProjectDbError>;
    readonly subscribe: (
      input: ProjectDbSubscribeInput,
    ) => Stream.Stream<ProjectDbChanged, ProjectDbError>;
  }
>()("bottega/projectDb/ProjectDb") {}

const isDbError = Schema.is(ProjectDbError);

const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

function validateUserTableName(raw: string): Effect.Effect<string, ProjectDbError> {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 120 || trimmed.includes("\0")) {
    return Effect.fail(
      new ProjectDbError({
        code: "invalid_request",
        message: "Give a valid table name.",
      }),
    );
  }
  const key = nameKey(trimmed);
  if (key.startsWith("_bottega_") || key.startsWith("_base_") || key.startsWith("sqlite_")) {
    return Effect.fail(
      new ProjectDbError({
        code: "reserved_table",
        message: "That table name is reserved.",
      }),
    );
  }
  return Effect.succeed(trimmed);
}

function migrationSlug(prefix: string, name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${prefix}_${slug || "table"}`.slice(0, 40);
}

// A request reaches the server in one WebSocket message of at most 100 MiB, and a migration keeps
// its SQL in a file. Base's largest CSV import needs 33 MiB.
const statementLimit = 40 * 1024 * 1024;
function checkSize(sql: string, params: ReadonlyArray<unknown> = []) {
  let size = sql.length;
  for (const value of params) {
    if (typeof value === "string") {
      size += value.length;
    }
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

function dbError(cause: unknown): ProjectDbError {
  if (isDbError(cause)) return cause;
  return new ProjectDbError({
    code: "db_error",
    message:
      cause instanceof Error && "errcode" in cause && typeof cause.errcode === "number"
        ? cause.message.slice(0, 500)
        : "The project database files could not be accessed.",
  });
}

export const make = Effect.fn("ProjectDb.make")(function* (
  findProject: (id: ProjectId) => Effect.Effect<Option.Option<ProjectLocation>, ProjectDbError>,
  {
    timeLimits = {},
    idleLimit = 5 * 60_000,
    nowMs: customNowMs,
    retentionIntervalMs = 15 * 60_000,
    listProjects,
    workers = makeConnectionWorkers(),
    recordBaseTableCards,
    spaceFolders: explicitSpaceFolders,
    projectMoveFence: explicitProjectMoveFence,
  }: ProjectDbOptions = {},
) {
  const spaceFolders =
    explicitSpaceFolders ?? Option.getOrUndefined(yield* Effect.serviceOption(SpaceFolderService));
  const projectMoveFence =
    explicitProjectMoveFence ??
    Option.getOrUndefined(yield* Effect.serviceOption(ProjectMoveFence));
  const guardWrite = <A>(
    projectId: ProjectId,
    effect: Effect.Effect<A, ProjectDbError>,
  ): Effect.Effect<A, ProjectDbError> =>
    projectMoveFence === undefined
      ? effect
      : projectMoveFence
          .trackWrite(projectId, effect)
          .pipe(
            Effect.mapError((error) =>
              isDbError(error)
                ? error
                : new ProjectDbError({ code: "invalid_request", message: error.message }),
            ),
          );
  const limits = { ...defaultTimeLimits, ...timeLimits };
  const lock = yield* KeyedLock.make<string>();
  const connections = new Map<string, { projectId: ProjectId; connection: ConnectionWorker }>();
  const idleCloses = new Map<string, Fiber.Fiber<void>>();
  const lastEnforcedRetention = new Map<
    string,
    { readonly dayKey: string; readonly timeZone: string }
  >();
  const knownRetentionProjects = new Map<string, ProjectId>();
  const scope = yield* Effect.scope;
  const currentTimeMs = customNowMs ? Effect.sync(customNowMs) : Clock.currentTimeMillis;
  const projectNotFound = () =>
    new ProjectDbError({ code: "invalid_request", message: "Project not found." });
  yield* Effect.addFinalizer(() => Effect.promise(() => workers.closeAll()));

  // Each call cancels the pending close under the project lock and starts a new one when it ends,
  // so the close only runs after a full idle limit with no call holding or waiting for the lock.
  // A watched project stays open, because a new connection invalidates the table versions that its
  // subscribers hold. Its countdown starts again when the last subscriber leaves.
  const cancelIdleClose = (root: string) =>
    Effect.suspend(() => {
      const pending = idleCloses.get(root);
      idleCloses.delete(root);
      return pending === undefined ? Effect.void : Fiber.interrupt(pending);
    });
  const scheduleIdleClose = (root: string) =>
    Effect.suspend(() => {
      if (!connections.has(root)) return Effect.void;
      return Effect.sleep(idleLimit).pipe(
        Effect.andThen(
          lock.withLock(
            root,
            Effect.suspend(() => {
              const idle = connections.get(root);
              idleCloses.delete(root);
              if (idle === undefined || changes.isWatched(idle.projectId)) return Effect.void;
              connections.delete(root);
              return Effect.promise(() => idle.connection.close());
            }).pipe(Effect.uninterruptible),
          ),
        ),
        Effect.forkIn(scope),
        Effect.map((fiber) => void idleCloses.set(root, fiber)),
      );
    });
  // The subscriber that leaves must not wait for a call that holds the project lock.
  const changes = yield* Changes.make((projectId) =>
    Effect.forEach(
      [...connections].filter(([, open]) => open.projectId === projectId),
      ([root]) =>
        lock.withLock(root, cancelIdleClose(root).pipe(Effect.andThen(scheduleIdleClose(root)))),
      { discard: true },
    ).pipe(Effect.forkIn(scope), Effect.asVoid),
  );

  const refreshIndex = (
    root: string,
    connection: ConnectionWorker,
    touchedTables?: ReadonlyArray<string>,
  ) =>
    Effect.tryPromise({
      try: () =>
        refreshBaseIndex(
          root,
          (afterMigration) => connection.call("catalog", afterMigration, limits.tables),
          touchedTables && touchedTables.length > 0 ? { touchedTables } : undefined,
        ),
      catch: dbError,
    }).pipe(Effect.ignoreCause({ log: true }));

  const withProject = Effect.fn("ProjectDb.withProject")(function* <A>(
    projectId: ProjectId,
    use: (connection: ConnectionWorker, root: string) => Effect.Effect<A, ProjectDbError>,
  ) {
    const project = yield* findProject(projectId);
    if (Option.isNone(project)) return yield* projectNotFound();
    const root = project.value.workspaceRoot;
    return yield* lock.withLock(
      root,
      Effect.gen(function* () {
        yield* cancelIdleClose(root);
        let cached = connections.get(root);
        if (cached?.projectId !== projectId || cached.connection.isDiscarded()) {
          const current = yield* findProject(projectId);
          if (Option.isNone(current) || current.value.workspaceRoot !== root) {
            return yield* projectNotFound();
          }
          if (cached !== undefined) {
            const previous = cached.connection;
            connections.delete(root);
            yield* Effect.promise(() => previous.close());
          }
          const connection = yield* Effect.tryPromise({
            // Opening applies pending migrations, so it has the time limit of a migration.
            try: async () => workers.open(await ensureProjectFolder(current.value), limits.migrate),
            catch: dbError,
          });
          cached = { projectId, connection };
          connections.set(root, cached);
          if (projectMoveFence?.isFenced(projectId) !== true) {
            yield* refreshIndex(root, connection, connection.recoveredTables);
          }
        }
        return yield* use(cached.connection, root);
      }).pipe(Effect.ensuring(scheduleIdleClose(root)), Effect.uninterruptible),
    );
  });

  const notifyTableWrite = Effect.fn("ProjectDb.notifyTableWrite")(function* (
    projectId: ProjectId,
    root: string,
    tables: ReadonlyArray<string>,
    source: ProjectDbExecInput["source"],
  ) {
    lastEnforcedRetention.delete(root);
    if (tables.length > 0) {
      yield* Effect.tryPromise({
        try: () => touchBaseIndexTables(root, tables),
        catch: dbError,
      }).pipe(Effect.ignoreCause({ log: true }));
    }
    yield* changes.publish({
      projectId,
      tables,
      schemaChanged: false,
      source,
    });
  });

  const enforceDueRetentionLocked = Effect.fn("ProjectDb.enforceDueRetentionLocked")(function* (
    projectId: ProjectId,
    root: string,
    connection: ConnectionWorker,
    force = false,
  ) {
    if (projectMoveFence?.isFenced(projectId) === true) return;
    const now = yield* currentTimeMs;
    const cached = lastEnforcedRetention.get(root);
    if (
      !force &&
      cached &&
      calendarDayKeyForInstant(
        now,
        isValidIanaTimeZone(cached.timeZone) ? cached.timeZone : "UTC",
      ) === cached.dayKey
    ) {
      return;
    }
    const result = yield* Effect.tryPromise({
      try: () => connection.call("enforceDueRetention", { nowMs: now }, limits.migrate),
      catch: dbError,
    });
    lastEnforcedRetention.set(root, { dayKey: result.dayKey, timeZone: result.timeZone });
    if (result.applied && result.tables.length > 0) {
      yield* Effect.tryPromise({
        try: () => touchBaseIndexTables(root, result.tables),
        catch: dbError,
      }).pipe(Effect.ignoreCause({ log: true }));
      yield* changes.publish({
        projectId,
        tables: result.tables,
        schemaChanged: false,
        source: "user",
      });
    }
  });

  if (retentionIntervalMs > 0) {
    yield* Effect.suspend(() =>
      Effect.gen(function* () {
        const targets = new Map<string, ProjectId>();
        for (const [root, projectId] of knownRetentionProjects.entries()) {
          targets.set(root, projectId);
        }
        for (const [root, entry] of connections.entries()) {
          targets.set(root, entry.projectId);
        }
        // Prefer the current project catalog mapping so re-added projects at the same root replace stale IDs (F7).
        if (listProjects) {
          const listed = yield* listProjects().pipe(Effect.orElseSucceed(() => []));
          for (const project of listed) {
            targets.set(project.workspaceRoot, project.id);
            if (knownRetentionProjects.has(project.workspaceRoot)) {
              knownRetentionProjects.set(project.workspaceRoot, project.id);
            }
          }
        }
        yield* Effect.forEach(
          [...targets.entries()],
          ([root, projectId]) =>
            // Wrap the entire sweep (including stat and worker acquisition) in guardWrite so a concurrent move cannot race (F33).
            guardWrite(
              projectId,
              Effect.gen(function* () {
                const live = connections.get(root);
                if (live && live.projectId === projectId && !live.connection.isDiscarded()) {
                  yield* lock.withLock(
                    root,
                    Effect.gen(function* () {
                      const current = connections.get(root);
                      if (
                        !current ||
                        current.projectId !== projectId ||
                        current.connection.isDiscarded()
                      ) {
                        return;
                      }
                      yield* enforceDueRetentionLocked(projectId, root, current.connection, true);
                    }),
                  );
                  return;
                }
                // Only sweep closed projects whose SQLite database file already exists on disk.
                const dbFile = NodePath.join(projectDataDirectory(root), "data.db");
                const hasDb = yield* Effect.promise(() =>
                  NodeFSP.stat(dbFile).then(
                    (stat) => stat.isFile(),
                    () => false,
                  ),
                );
                if (!hasDb) return;
                yield* withProject(projectId, (connection, activeRoot) =>
                  enforceDueRetentionLocked(projectId, activeRoot, connection, true),
                );
              }),
            ).pipe(Effect.ignore),
          { discard: true },
        );
      }),
    ).pipe(
      Effect.repeat(Schedule.spaced(Duration.millis(retentionIntervalMs))),
      Effect.forkIn(scope),
    );
  }

  const transaction = Effect.fn("ProjectDb.transaction")(function* (
    input: ProjectDbTransactionInput,
  ) {
    // Guard even readOnly transactions while a project move is fenced so cold fenced projects never open a writable worker or recover migrations.
    return yield* guardWrite(
      input.projectId,
      Effect.gen(function* () {
        for (const step of input.steps) {
          yield* checkSize(step.sql, step.params);
        }
        return yield* withProject(input.projectId, (connection, root) =>
          Effect.gen(function* () {
            // Enforce due retention before any transaction because DML steps such as INSERT ... SELECT can read rows.
            yield* enforceDueRetentionLocked(input.projectId, root, connection);
            const { projectId, source, steps, readOnly } = input;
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
              yield* notifyTableWrite(projectId, root, tables, source);
            }
            return result;
          }),
        );
      }),
    );
  });

  const setTableVisibility = Effect.fn("ProjectDb.setTableVisibility")(function* (
    input: ProjectDbSetTableVisibilityInput,
  ) {
    return yield* guardWrite(
      input.projectId,
      withProject(input.projectId, (connection, root) =>
        Effect.gen(function* () {
          const result = yield* Effect.tryPromise({
            try: () =>
              connection.call(
                "setTableVisibility",
                { table: input.table, hidden: input.hidden },
                limits.exec,
              ),
            catch: dbError,
          });
          yield* refreshIndex(root, connection, [result.table]);
          yield* changes.publish({
            projectId: input.projectId,
            tables: [result.table],
            schemaChanged: true,
            source: "app",
          });
          return result;
        }),
      ),
    );
  });

  const getMetadata = Effect.fn("ProjectDb.getMetadata")(
    ({ projectId }: ProjectDbGetMetadataInput) =>
      guardWrite(
        projectId,
        withProject(projectId, (connection, root) =>
          Effect.gen(function* () {
            yield* enforceDueRetentionLocked(projectId, root, connection);
            return yield* Effect.tryPromise({
              try: () => connection.call("getMetadata", null, limits.tables),
              catch: dbError,
            });
          }),
        ),
      ),
  );

  const previewRetentionPolicy = Effect.fn("ProjectDb.previewRetentionPolicy")(
    ({ projectId, policy }: ProjectDbPreviewRetentionInput) =>
      guardWrite(
        projectId,
        withProject(projectId, (connection) =>
          Effect.gen(function* () {
            const now = yield* currentTimeMs;
            return yield* Effect.tryPromise({
              try: () =>
                connection.call("previewRetentionPolicy", { policy, nowMs: now }, limits.query),
              catch: dbError,
            });
          }),
        ),
      ),
  );

  const applyRetentionPolicy = Effect.fn("ProjectDb.applyRetentionPolicy")(function* (
    input: ProjectDbApplyRetentionInput,
  ) {
    return yield* guardWrite(
      input.projectId,
      withProject(input.projectId, (connection, root) =>
        Effect.gen(function* () {
          const now = yield* currentTimeMs;
          const { tables, ...result } = yield* Effect.tryPromise({
            try: () =>
              connection.call(
                "applyRetentionPolicy",
                {
                  options: {
                    expectedDataVersion: input.expectedDataVersion,
                    expectedDayKey: input.expectedDayKey,
                    policy: input.policy,
                  },
                  nowMs: now,
                },
                limits.migrate,
              ),
            catch: dbError,
          });
          if (result.status === "applied") {
            knownRetentionProjects.set(root, input.projectId);
            lastEnforcedRetention.set(root, {
              dayKey: result.dayKey,
              timeZone: input.policy.timeZone,
            });
            if (tables.length > 0) {
              yield* Effect.tryPromise({
                try: () => touchBaseIndexTables(root, tables),
                catch: dbError,
              }).pipe(Effect.ignoreCause({ log: true }));
              yield* changes.publish({
                projectId: input.projectId,
                tables,
                schemaChanged: false,
                source: input.source,
              });
            }
          }
          return result;
        }),
      ),
    );
  });

  const exec = Effect.fn("ProjectDb.exec")(function* (input: ProjectDbExecInput) {
    return yield* guardWrite(
      input.projectId,
      Effect.gen(function* () {
        yield* checkSize(input.sql, input.params);
        return yield* withProject(input.projectId, (connection, root) =>
          Effect.gen(function* () {
            const { projectId, source, ...write } = input;
            const { tables, ...result } = yield* Effect.tryPromise({
              try: () => connection.call("exec", write, limits.exec),
              catch: dbError,
            });
            if (result.rejected) return result;
            yield* notifyTableWrite(projectId, root, tables, source);
            return result;
          }),
        );
      }),
    );
  });

  const updateRow = Effect.fn("ProjectDb.updateRow")(function* (input: ProjectDbUpdateRowInput) {
    return yield* guardWrite(
      input.projectId,
      Effect.gen(function* () {
        yield* checkSize(
          input.table,
          input.columns.flatMap((column) => [
            column.column,
            column.expected.value,
            column.next.value,
          ]),
        );
        return yield* withProject(input.projectId, (connection, root) =>
          Effect.gen(function* () {
            const { projectId, source, ...write } = input;
            const { tables, ...result } = yield* Effect.tryPromise({
              try: () => connection.call("updateRow", write, limits.exec),
              catch: dbError,
            });
            if (result.status !== "updated" || tables.length === 0) return result;
            yield* notifyTableWrite(projectId, root, tables, source);
            return result;
          }),
        );
      }),
    );
  });

  const updateAttachments = Effect.fn("ProjectDb.updateAttachments")(function* (
    input: ProjectDbUpdateAttachmentsInput,
  ) {
    return yield* guardWrite(
      input.projectId,
      Effect.gen(function* () {
        yield* checkSize(input.table, [
          input.column,
          input.operationId,
          ...(input.add ?? []).flatMap((item) => [item.id, item.name, item.type]),
          ...(input.remove ?? []),
        ]);
        return yield* withProject(input.projectId, (connection, root) =>
          Effect.gen(function* () {
            const { projectId, source, ...write } = input;
            const verifiedFiles: Record<string, { readonly type: string; readonly size: number }> =
              {};
            for (const item of write.add ?? []) {
              if (Object.hasOwn(verifiedFiles, item.id)) continue;
              const inspected = yield* Effect.tryPromise({
                try: () => inspectAttachment(root, item.id),
                catch: dbError,
              });
              if (inspected !== undefined) {
                verifiedFiles[item.id] = inspected;
              }
            }
            const { tables, ...result } = yield* Effect.tryPromise({
              try: () =>
                connection.call("updateAttachments", { ...write, verifiedFiles }, limits.exec),
              catch: dbError,
            });
            if (result.status !== "updated" || tables.length === 0) return result;
            yield* notifyTableWrite(projectId, root, tables, source);
            return result;
          }),
        );
      }),
    );
  });

  const publishMigration = (projectId: ProjectId, { tables, source }: CommittedMigration) =>
    changes.publish({
      projectId,
      tables,
      schemaChanged: true,
      source: source.startsWith("app:") ? "app" : source === "agent" ? "agent" : "user",
    });

  const applyMigration = Effect.fn("ProjectDb.applyMigration")(function* (
    connection: ConnectionWorker,
    root: string,
    { projectId, runId, ...migration }: MigrationInput,
    limit: number,
    expectedTable?: string,
  ) {
    yield* checkSize(
      migration.sql,
      migration.tables?.flatMap((entry) => [
        entry.name,
        entry.description,
        ...(entry.groupLabel ? [entry.groupLabel] : []),
        ...(entry.fields?.flatMap((field) => [
          field.column,
          ...(field.label ? [field.label] : []),
          ...(field.options?.flatMap((option) => [
            option.value,
            option.label,
            ...(option.color ? [option.color] : []),
          ]) ?? []),
        ]) ?? []),
      ]),
    );
    const recovered: CommittedMigration[] = [];
    const committed = yield* Effect.tryPromise({
      try: () =>
        connection.call(
          "migrate",
          { migration, ...(expectedTable === undefined ? {} : { expectedTable }) },
          limit,
          (item) => recovered.push(item),
        ),
      catch: dbError,
    }).pipe(
      Effect.onExit((exit) =>
        Effect.gen(function* () {
          const migrations = exit._tag === "Success" ? [...recovered, exit.value] : recovered;
          if (!migrations.length) return;
          lastEnforcedRetention.delete(root);
          const touchedTables = migrations.flatMap((item) => item.tables);
          yield* refreshIndex(root, connection, touchedTables);
          yield* Effect.forEach(migrations, (item) => publishMigration(projectId, item), {
            discard: true,
          });
        }),
      ),
    );
    if (
      recordBaseTableCards &&
      migration.source === "agent" &&
      migration.threadId !== undefined &&
      committed.createdTables.length > 0
    ) {
      yield* recordBaseTableCards({
        projectId,
        threadId: migration.threadId,
        runId: runId ?? null,
        tableNames: committed.createdTables,
      });
    }
    return {
      id: committed.id,
      ...(committed.destructive ? { destructive: committed.destructive } : {}),
    };
  });

  const withReadOnlyWhenFenced = Effect.fn("ProjectDb.withReadOnlyWhenFenced")(function* <A>(
    projectId: ProjectId,
    useOpen: (connection: ConnectionWorker, root: string) => Effect.Effect<A, ProjectDbError>,
    useColdReadOnly: (dataDirectory: string) => Effect.Effect<A, ProjectDbError>,
  ) {
    if (projectMoveFence?.isFenced(projectId) !== true) {
      return yield* withProject(projectId, useOpen);
    }
    const project = yield* findProject(projectId);
    if (Option.isNone(project)) return yield* projectNotFound();
    const root = project.value.workspaceRoot;
    return yield* lock.withLock(
      root,
      Effect.gen(function* () {
        yield* cancelIdleClose(root);
        const current = yield* findProject(projectId);
        if (Option.isNone(current) || current.value.workspaceRoot !== root) {
          return yield* projectNotFound();
        }
        const cached = connections.get(root);
        if (
          cached !== undefined &&
          cached.projectId === projectId &&
          !cached.connection.isDiscarded()
        ) {
          return yield* useOpen(cached.connection, root);
        }
        if (cached !== undefined && cached.connection.isDiscarded()) {
          connections.delete(root);
        }
        return yield* useColdReadOnly(projectDataDirectory(root));
      }).pipe(Effect.ensuring(scheduleIdleClose(root))),
    );
  });

  const tables = Effect.fn("ProjectDb.tables")(({ projectId }: ProjectDbTablesInput) =>
    withReadOnlyWhenFenced(
      projectId,
      (connection, root) =>
        enforceDueRetentionLocked(projectId, root, connection).pipe(
          Effect.andThen(
            Effect.tryPromise({
              try: () => connection.call("tables", null, limits.tables),
              catch: dbError,
            }),
          ),
          Effect.tap(() =>
            projectMoveFence?.isFenced(projectId) === true
              ? Effect.void
              : refreshIndex(root, connection),
          ),
        ),
      (dataDirectory) =>
        Effect.tryPromise({
          try: () => workers.tablesReadOnly(dataDirectory, limits.tables),
          catch: dbError,
        }),
    ),
  );

  if (spaceFolders !== undefined) {
    yield* spaceFolders.registerBaseTableCatalogLookup((projectId) =>
      tables({ projectId }).pipe(
        Effect.map((entries) =>
          entries.flatMap((entry) =>
            entry.tableId ? [{ tableId: entry.tableId, name: entry.name }] : [],
          ),
        ),
        Effect.mapError(
          (error) =>
            new SpaceFolderError({
              code: error.code === "invalid_request" ? "invalid_request" : "unavailable",
              message: error.message,
            }),
        ),
      ),
    );
    yield* Effect.addFinalizer(() => spaceFolders.registerBaseTableCatalogLookup(null));
  }

  return ProjectDb.of({
    query: Effect.fn("ProjectDb.query")(({ projectId, ...input }: ProjectDbQueryInput) =>
      checkSize(input.sql, input.params).pipe(
        Effect.andThen(
          withReadOnlyWhenFenced(
            projectId,
            (connection, root) =>
              enforceDueRetentionLocked(projectId, root, connection).pipe(
                Effect.andThen(
                  Effect.tryPromise({
                    try: () => connection.call("query", input, limits.query),
                    catch: dbError,
                  }),
                ),
              ),
            (dataDirectory) =>
              Effect.tryPromise({
                try: () => workers.queryReadOnly(dataDirectory, input, limits.query),
                catch: dbError,
              }),
          ),
        ),
      ),
    ),
    exec,
    transaction,
    setTableVisibility,
    getMetadata,
    previewRetentionPolicy,
    applyRetentionPolicy,
    updateRow,
    updateAttachments,
    verifyAttachmentTarget: Effect.fn("ProjectDb.verifyAttachmentTarget")(function* ({
      projectId,
      ...input
    }: ProjectDbVerifyAttachmentTargetInput) {
      yield* checkSize(input.table, [input.column, input.tableId, input.recordRevision]);
      const project = yield* findProject(projectId);
      if (Option.isNone(project)) return yield* projectNotFound();
      const root = project.value.workspaceRoot;
      return yield* lock.withLock(
        root,
        Effect.gen(function* () {
          yield* cancelIdleClose(root);
          const current = yield* findProject(projectId);
          if (Option.isNone(current) || current.value.workspaceRoot !== root) {
            return yield* projectNotFound();
          }
          const cached = connections.get(root);
          if (
            cached !== undefined &&
            cached.projectId === projectId &&
            !cached.connection.isDiscarded()
          ) {
            return yield* Effect.tryPromise({
              try: () => cached.connection.call("verifyAttachmentTarget", input, limits.query),
              catch: dbError,
            });
          }
          if (cached !== undefined && cached.connection.isDiscarded()) {
            connections.delete(root);
          }
          return yield* Effect.tryPromise({
            try: () =>
              workers.verifyAttachmentTargetReadOnly(
                projectDataDirectory(root),
                input,
                limits.query,
              ),
            catch: dbError,
          });
        }).pipe(Effect.ensuring(scheduleIdleClose(root))),
      );
    }),
    createTable: Effect.fn("ProjectDb.createTable")(
      ({ projectId, threadId, runId, sql, ...table }: CreateTableInput) =>
        guardWrite(
          projectId,
          withProject(projectId, (connection, root) =>
            Effect.gen(function* () {
              const name = table.name
                .toLowerCase()
                .replace(/[^a-z0-9_]+/g, "_")
                .slice(0, 40);
              return yield* applyMigration(
                connection,
                root,
                {
                  projectId,
                  name: name || "create_table",
                  sql,
                  tables: [table],
                  source: "agent",
                  runId,
                  ...(threadId === undefined ? {} : { threadId }),
                },
                limits.createTable,
                table.name,
              );
            }),
          ),
        ),
    ),
    migrate: Effect.fn("ProjectDb.migrate")((input: MigrationInput) =>
      guardWrite(
        input.projectId,
        withProject(input.projectId, (connection, root) =>
          applyMigration(connection, root, input, limits.migrate),
        ),
      ),
    ),
    tables,
    createBlankTable: Effect.fn("ProjectDb.createBlankTable")(function* ({
      projectId,
      name: rawName,
      description,
      pinToSidebar = false,
    }: ProjectDbCreateBlankTableInput) {
      return yield* guardWrite(
        projectId,
        Effect.gen(function* () {
          const tableName = yield* validateUserTableName(rawName);
          const tableDescription = description?.trim() || tableName;
          return yield* withProject(projectId, (connection, root) =>
            Effect.gen(function* () {
              const sql = `CREATE TABLE ${quoteIdentifier(tableName)} (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name TEXT NOT NULL DEFAULT ''\n);`;
              yield* applyMigration(
                connection,
                root,
                {
                  projectId,
                  name: migrationSlug("create", tableName),
                  sql,
                  tables: [{ name: tableName, description: tableDescription }],
                  source: "user",
                },
                limits.createTable,
                tableName,
              );
              if (pinToSidebar) {
                yield* Effect.tryPromise({
                  try: () => setBaseTablePinned(root, tableName, true),
                  catch: dbError,
                });
              }
              return {
                name: tableName,
                route: baseTableRoute(tableName),
                pinned: pinToSidebar,
              };
            }),
          );
        }),
      );
    }),
    renameTable: Effect.fn("ProjectDb.renameTable")(function* ({
      projectId,
      from: rawFrom,
      to: rawTo,
    }: ProjectDbRenameTableInput) {
      return yield* guardWrite(
        projectId,
        Effect.gen(function* () {
          const from = yield* validateUserTableName(rawFrom);
          const to = yield* validateUserTableName(rawTo);
          if (from === to) {
            return { name: to, route: baseTableRoute(to) };
          }
          return yield* withProject(projectId, (connection, root) =>
            Effect.gen(function* () {
              const sql = `ALTER TABLE ${quoteIdentifier(from)} RENAME TO ${quoteIdentifier(to)};`;
              yield* applyMigration(
                connection,
                root,
                {
                  projectId,
                  name: migrationSlug("rename", to),
                  sql,
                  source: "user",
                },
                limits.migrate,
              );
              return { name: to, route: baseTableRoute(to) };
            }),
          );
        }),
      );
    }),
    trashTable: Effect.fn("ProjectDb.trashTable")(function* ({
      projectId,
      name: rawName,
    }: ProjectDbTrashTableInput) {
      return yield* guardWrite(
        projectId,
        Effect.gen(function* () {
          const tableName = yield* validateUserTableName(rawName);
          return yield* withProject(projectId, (connection, root) =>
            Effect.gen(function* () {
              const wasPinned = yield* Effect.tryPromise({
                try: () => isBaseTablePinned(root, tableName),
                catch: dbError,
              });
              const result = yield* Effect.tryPromise({
                try: () =>
                  connection.call("trashTable", { name: tableName, wasPinned }, limits.migrate),
                catch: dbError,
              });
              yield* refreshIndex(root, connection);
              yield* changes.publish({
                projectId,
                tables: [result.name],
                schemaChanged: true,
                source: "user",
              });
              return result;
            }),
          );
        }),
      );
    }),
    restoreTable: Effect.fn("ProjectDb.restoreTable")(function* ({
      projectId,
      trashId,
    }: ProjectDbRestoreTableInput) {
      return yield* guardWrite(
        projectId,
        withProject(projectId, (connection, root) =>
          Effect.gen(function* () {
            const result = yield* Effect.tryPromise({
              try: () => connection.call("restoreTable", { trashId }, limits.migrate),
              catch: dbError,
            });
            yield* refreshIndex(root, connection, [result.name]);
            if (result.wasPinned) {
              yield* Effect.tryPromise({
                try: () => setBaseTablePinned(root, result.name, true),
                catch: dbError,
              });
            }
            yield* changes.publish({
              projectId,
              tables: [result.name],
              schemaChanged: true,
              source: "user",
            });
            return {
              name: result.name,
              route: baseTableRoute(result.name),
              pinned: result.wasPinned,
            };
          }),
        ),
      );
    }),
    pinTable: Effect.fn("ProjectDb.pinTable")(function* (
      projectId: ProjectId,
      table: string,
      pinned: boolean,
    ) {
      yield* guardWrite(
        projectId,
        Effect.gen(function* () {
          const project = yield* findProject(projectId);
          if (Option.isNone(project)) return yield* projectNotFound();
          const root = project.value.workspaceRoot;
          yield* lock.withLock(
            root,
            Effect.tryPromise({
              try: () => setBaseTablePinned(root, table, pinned),
              catch: dbError,
            }).pipe(Effect.uninterruptible),
          );
        }),
      );
    }),
    vacuumSnapshot: Effect.fn("ProjectDb.vacuumSnapshot")(function* ({
      projectId,
      destinationPath,
    }: {
      readonly projectId: ProjectId;
      readonly destinationPath: string;
    }) {
      if (
        !destinationPath ||
        destinationPath.includes("\0") ||
        !NodePath.isAbsolute(destinationPath)
      ) {
        return yield* new ProjectDbError({
          code: "invalid_request",
          message: "Snapshot destination must be an absolute path.",
        });
      }
      const project = yield* findProject(projectId);
      if (Option.isNone(project)) return yield* projectNotFound();
      const root = project.value.workspaceRoot;
      return yield* lock.withLock(
        root,
        Effect.gen(function* () {
          yield* cancelIdleClose(root);
          const current = yield* findProject(projectId);
          if (Option.isNone(current) || current.value.workspaceRoot !== root) {
            return yield* projectNotFound();
          }
          const destinationDir = NodePath.dirname(destinationPath);
          const errorCodeOf = (cause: unknown) =>
            typeof cause === "object" && cause !== null && "code" in cause
              ? (cause as { readonly code?: unknown }).code
              : undefined;
          const dirStat = yield* Effect.tryPromise({
            try: async () => {
              try {
                return await NodeFSP.stat(destinationDir);
              } catch (cause) {
                const code = errorCodeOf(cause);
                if (code === "ENOENT" || code === "ENOTDIR") return undefined;
                throw cause;
              }
            },
            catch: dbError,
          });
          if (!dirStat?.isDirectory()) {
            return yield* new ProjectDbError({
              code: "invalid_request",
              message: "Snapshot destination directory does not exist.",
            });
          }
          const destinationExists = yield* Effect.tryPromise({
            try: async () => {
              try {
                await NodeFSP.lstat(destinationPath);
                return true;
              } catch (cause) {
                if (errorCodeOf(cause) === "ENOENT") return false;
                throw cause;
              }
            },
            catch: dbError,
          });
          if (destinationExists) {
            return yield* new ProjectDbError({
              code: "invalid_request",
              message: "Snapshot destination already exists.",
            });
          }
          const tempPath = NodePath.join(destinationDir, `.vacuum-${NodeCrypto.randomUUID()}.tmp`);
          const cached = connections.get(root);
          const runSnapshot =
            cached !== undefined &&
            cached.projectId === projectId &&
            !cached.connection.isDiscarded()
              ? Effect.tryPromise({
                  try: () =>
                    cached.connection.call("vacuumSnapshot", { tempPath }, limits.vacuumSnapshot),
                  catch: dbError,
                })
              : Effect.suspend(() => {
                  if (cached !== undefined && cached.connection.isDiscarded()) {
                    connections.delete(root);
                  }
                  return Effect.tryPromise({
                    try: () =>
                      workers.vacuumSnapshotReadOnly(
                        projectDataDirectory(root),
                        tempPath,
                        limits.vacuumSnapshot,
                      ),
                    catch: dbError,
                  });
                });
          return yield* Effect.gen(function* () {
            const result = yield* runSnapshot;
            yield* Effect.tryPromise({
              try: () => NodeFSP.link(tempPath, destinationPath),
              catch: (cause) =>
                errorCodeOf(cause) === "EEXIST"
                  ? new ProjectDbError({
                      code: "invalid_request",
                      message: "Snapshot destination already exists.",
                    })
                  : dbError(cause),
            });
            return result;
          }).pipe(
            Effect.ensuring(
              Effect.promise(() =>
                Promise.all([
                  NodeFSP.rm(tempPath, { force: true }).catch(() => undefined),
                  NodeFSP.rm(`${tempPath}-journal`, { force: true }).catch(() => undefined),
                  NodeFSP.rm(`${tempPath}-wal`, { force: true }).catch(() => undefined),
                  NodeFSP.rm(`${tempPath}-shm`, { force: true }).catch(() => undefined),
                ]),
              ),
            ),
          );
        }).pipe(Effect.ensuring(scheduleIdleClose(root)), Effect.uninterruptible),
      );
    }),
    subscribe: (input) =>
      Stream.unwrap(
        // bottega: Keep cold fenced subscriptions strictly read-only so they never create data.db or WAL sidecars.
        withReadOnlyWhenFenced(
          input.projectId,
          (connection) =>
            Effect.tryPromise({
              try: () => connection.call("check", null, limits.tables),
              catch: dbError,
            }).pipe(Effect.as(changes.subscribe(input))),
          (dataDirectory) =>
            Effect.tryPromise({
              try: () => workers.tablesReadOnly(dataDirectory, limits.tables),
              catch: dbError,
            }).pipe(Effect.as(changes.subscribe(input))),
        ),
      ),
  });
});

export const layer = Layer.effect(
  ProjectDb,
  Effect.gen(function* () {
    const projects = yield* ProjectStore.ProjectStoreV2;
    const clones = yield* ProjectCloneTracker;
    const recordBaseTableCards = yield* makeRecordBaseTableCards();
    return yield* make(
      (id) =>
        clones.get(id).pipe(
          Effect.flatMap((clone) =>
            clone !== null && clone.phase !== "done"
              ? Effect.fail(
                  new ProjectDbError({
                    code: "invalid_request",
                    message: "Finish cloning the project before using its database.",
                  }),
                )
              : projects.get(id).pipe(Effect.mapError(dbError)),
          ),
        ),
      {
        recordBaseTableCards,
        listProjects: () =>
          projects.listShells().pipe(
            Effect.map((shells) =>
              shells.map((shell) => ({ id: shell.id, workspaceRoot: shell.workspaceRoot })),
            ),
            Effect.mapError(dbError),
          ),
      },
    );
  }),
).pipe(Layer.provide(ProjectStore.layer));

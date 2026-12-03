/**
 * [INPUT]: ProjectStore, project folders, SQLite workers, change subscriptions, and the Base card writer.
 * [OUTPUT]: ProjectDb serves SQL, table pins, and subscriptions, and records tables created by agents.
 * [POS]: Owns the project database service, its per-project lock, the idle close of each unwatched project's subprocess, and change publishing. RPC and MCP use the same service. SQL runs in ConnectionWorker subprocesses.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ProjectDbError,
  type ProjectDbChanged,
  type ProjectDbExecInput,
  type ProjectDbExecResult,
  type ProjectDbMigrateInput,
  type ProjectDbMigrateResult,
  type ProjectDbQueryInput,
  type ProjectDbQueryResult,
  type ProjectDbSubscribeInput,
  type ProjectDbTableInfo,
  type ProjectDbTablesInput,
  type ProjectDbTablesResult,
  type ProjectId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { ProjectCloneTracker } from "../project/ProjectCloneTracker.ts";
import * as Changes from "./Changes.ts";
import {
  defaultTimeLimits,
  makeConnectionWorkers,
  type ConnectionWorker,
  type TimeLimits,
} from "./ConnectionWorker.ts";
import { ensureProjectFolder } from "./ProjectFolder.ts";
import { makeRecordBaseTableCards, type RecordBaseTableCards } from "./ThreadBaseTables.ts";
import { refreshBaseIndex, setBaseTablePinned } from "./tableIndex/BaseTableIndex.ts";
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
  readonly workers?: ReturnType<typeof makeConnectionWorkers>;
  readonly recordBaseTableCards?: RecordBaseTableCards;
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
    readonly pinTable: (
      projectId: ProjectId,
      table: string,
      pinned: boolean,
    ) => Effect.Effect<void, ProjectDbError>;
    readonly subscribe: (
      input: ProjectDbSubscribeInput,
    ) => Stream.Stream<ProjectDbChanged, ProjectDbError>;
  }
>()("bottega/projectDb/ProjectDb") {}

const isDbError = Schema.is(ProjectDbError);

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
    workers = makeConnectionWorkers(),
    recordBaseTableCards,
  }: ProjectDbOptions = {},
) {
  const limits = { ...defaultTimeLimits, ...timeLimits };
  const lock = yield* KeyedLock.make<string>();
  const connections = new Map<string, { projectId: ProjectId; connection: ConnectionWorker }>();
  const idleCloses = new Map<string, Fiber.Fiber<void>>();
  const scope = yield* Effect.scope;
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

  const refreshIndex = (root: string, connection: ConnectionWorker) =>
    Effect.tryPromise({
      try: () =>
        refreshBaseIndex(root, (afterMigration) =>
          connection.call("catalog", afterMigration, limits.tables),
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
          yield* refreshIndex(root, connection);
        }
        return yield* use(cached.connection, root);
      }).pipe(Effect.ensuring(scheduleIdleClose(root)), Effect.uninterruptible),
    );
  });

  const exec = Effect.fn("ProjectDb.exec")(function* (input: ProjectDbExecInput) {
    yield* checkSize(input.sql, input.params);
    return yield* withProject(input.projectId, (connection) =>
      Effect.gen(function* () {
        const { projectId, source, ...write } = input;
        const { tables, ...result } = yield* Effect.tryPromise({
          try: () => connection.call("exec", write, limits.exec),
          catch: dbError,
        });
        if (result.rejected) return result;
        yield* changes.publish({
          projectId,
          tables,
          schemaChanged: false,
          source,
        });
        return result;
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
    yield* checkSize(migration.sql);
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
          yield* refreshIndex(root, connection);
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

  return ProjectDb.of({
    query: Effect.fn("ProjectDb.query")(({ projectId, ...input }: ProjectDbQueryInput) =>
      checkSize(input.sql, input.params).pipe(
        Effect.andThen(
          withProject(projectId, (connection) =>
            Effect.tryPromise({
              try: () => connection.call("query", input, limits.query),
              catch: dbError,
            }),
          ),
        ),
      ),
    ),
    exec,
    createTable: Effect.fn("ProjectDb.createTable")(
      ({ projectId, threadId, runId, sql, ...table }: CreateTableInput) =>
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
    migrate: Effect.fn("ProjectDb.migrate")((input: MigrationInput) =>
      withProject(input.projectId, (connection, root) =>
        applyMigration(connection, root, input, limits.migrate),
      ),
    ),
    tables: Effect.fn("ProjectDb.tables")(({ projectId }: ProjectDbTablesInput) =>
      withProject(projectId, (connection, root) =>
        Effect.tryPromise({
          try: () => connection.call("tables", null, limits.tables),
          catch: dbError,
        }).pipe(Effect.tap(() => refreshIndex(root, connection))),
      ),
    ),
    pinTable: Effect.fn("ProjectDb.pinTable")(function* (
      projectId: ProjectId,
      table: string,
      pinned: boolean,
    ) {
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
    subscribe: (input) =>
      Stream.unwrap(
        withProject(input.projectId, (connection) =>
          Effect.tryPromise({
            try: () => connection.call("check", null, limits.tables),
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
      { recordBaseTableCards },
    );
  }),
).pipe(Layer.provide(ProjectStore.layer));

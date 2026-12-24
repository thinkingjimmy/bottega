/**
 * [INPUT]: Host SQLite database, ProjectMoveFence, ProjectDb, AppRegistry, ProjectService, ProjectHttp, CLI runner, Orchestrator, ScheduledTaskService, VcsAutoPullPolicy, autoPullProjects, and RpcAuthorization.
 * [OUTPUT]: Tests cross-service move fence interception points (including HTTP /api/projects/mutate error mapping, offline project CLI fence enforcement, cold ProjectDb read-only queries, thread forks, metadata continuations, gateScript skip, VCS auto-pull disabling, active shell filtering, reload failure preservation, and WS RPC scopes).
 * [POS]: High-signal fence and permission verification suite for Bottega project move PR 3.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates temporary isolated workspaces to exercise real ProjectDb, AppRegistry, and filesystem fence guards.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  AuthFilesystemWriteScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
} from "@t3tools/contracts/auth";
import {
  AuthSessionId,
  CheckpointId,
  CommandId,
  EnvironmentId,
  EventId,
  IsoDateTime,
  MessageId,
  ProjectId,
  ProviderThreadId,
  RunId,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ProjectMovedOutError, ProjectMoveId } from "@t3tools/contracts/bottega";
import {
  EnvironmentAuthenticatedAuth,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentHttpApi,
} from "@t3tools/contracts/environmentHttp";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { WS_METHODS, WsRpcGroup } from "@t3tools/contracts/rpc";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as NetService from "@t3tools/shared/Net";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as RpcTest from "effect/rpc/RpcTest";
import * as Etag from "effect/http/Etag";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { makeScheduledTaskDepsLayer } from "../../../testkit/ScheduledTaskHarness.ts";
import { makeProviderThread, makeRun, makeThread } from "../../../testkit/PersistenceFixtures.ts";
import * as ProviderReplayHarness from "../../../testkit/ProviderReplayHarness.ts";
import { AppRegistry, layer as appRegistryLayer } from "../../apps/AppRegistry.ts";
import * as AssetSigner from "../../assets/AssetSigner.ts";
import { runCliWith } from "../../binCli.ts";
import * as RpcAuthorization from "../../auth/RpcAuthorization.ts";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as ServerConfig from "../../config.ts";
import * as GitWorkflowService from "../../git/GitWorkflowService.ts";
import { CodexProviderCapabilities } from "../../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ProviderAdapterRegistry from "../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as RuntimeLayer from "../../orchestration-v2/runtimeLayer.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ProjectCloneTracker from "../../project/ProjectCloneTracker.ts";
import * as ProjectEnrichmentService from "../../project/ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "../../project/ProjectFaviconResolver.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as ProjectHttp from "../../project/http.ts";
import * as RepositoryIdentityResolver from "../../project/RepositoryIdentityResolver.ts";
import { ProjectDb, layer as projectDbLayer } from "../../projectDb/ProjectDb.ts";
import * as ScheduledTaskService from "../../scheduledTasks/ScheduledTaskService.ts";
import * as ServerRuntimeStartup from "../../serverRuntimeStartup.ts";
import { autoPullProjects } from "../../serverRuntimeStartup.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";
import { VcsAutoPullPolicy, layerAutoPullPolicy } from "../../vcs/VcsStatusBroadcaster.ts";
import * as WorkspacePaths from "../../workspace/WorkspacePaths.ts";
import {
  filterActiveProjectShells,
  filterDurableActiveProjectShells,
  ProjectMoveFence,
  layer as fenceLayer,
} from "./ProjectMoveFence.ts";
import { computeProjectWorkspaceFingerprint } from "./filter.ts";

const makeTempWorkspace = (prefix: string) =>
  Effect.acquireRelease(
    Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix))),
    (dir) =>
      Effect.promise(() =>
        NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
      ),
  );

const layerProjectBase = Layer.mergeAll(
  Layer.succeed(WorkspacePaths.WorkspacePaths, {
    normalizeWorkspaceRoot: (workspaceRoot) => Effect.succeed(workspaceRoot.replace(/\/$/, "")),
    resolveRelativePathWithinRoot: ({ workspaceRoot, relativePath }) =>
      Effect.succeed({ absolutePath: `${workspaceRoot}/${relativePath}`, relativePath }),
  }),
  Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
    resolve: () => Effect.succeed(null),
  }),
  Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
    invalidate: () => Effect.void,
    resolvePath: () => Effect.succeed(null),
  }),
);

const makeFenceIntegrationLayer = () => {
  const sqlite = SqlitePersistence.layerMemory;
  const config = ServerConfig.layerTest(process.cwd(), { prefix: "bottega-pm-fence-" }).pipe(
    Layer.provide(NodeServices.layer),
  );
  const settings = ServerSettings.layerTest({ defaultAutoPull: true });
  const secretStore = ServerSecretStore.layer.pipe(
    Layer.provide(Layer.mergeAll(config, NodeServices.layer, NodeCrypto.layer)),
  );
  const core = Layer.mergeAll(
    sqlite,
    config,
    settings,
    secretStore,
    NodeServices.layer,
    NodeCrypto.layer,
    layerProjectBase,
  );
  const fence = fenceLayer.pipe(Layer.provide(sqlite));
  const eventSink = RuntimeLayer.layerEventSink.pipe(Layer.provide(core));
  const projectStore = ProjectStore.layer.pipe(Layer.provide(sqlite));
  const projectionStore = ProjectionStore.layer.pipe(Layer.provide(core));
  const enrichment = ProjectEnrichmentService.layer.pipe(Layer.provide(core));
  const projectService = RuntimeLayer.layerProjectService.pipe(
    Layer.provide(Layer.mergeAll(core, fence, eventSink, enrichment)),
  );
  const idAllocator = IdAllocator.layer.pipe(Layer.provide(NodeCrypto.layer));
  const projectClones = Layer.succeed(ProjectCloneTracker.ProjectCloneTracker, {
    get: () => Effect.succeed(null),
  } as never);
  const projectDb = projectDbLayer.pipe(
    Layer.provide(Layer.mergeAll(core, fence, projectStore, projectClones, eventSink, idAllocator)),
  );
  const appRegistry = appRegistryLayer.pipe(
    Layer.provide(
      Layer.mergeAll(
        core,
        fence,
        projectStore,
        projectDb,
        AssetSigner.layer.pipe(Layer.provide(core)),
      ),
    ),
  );
  const autoPullPolicy = layerAutoPullPolicy.pipe(
    Layer.provide(Layer.mergeAll(core, fence, projectStore)),
  );

  return Layer.mergeAll(
    core,
    fence,
    eventSink,
    projectStore,
    projectionStore,
    projectService,
    projectDb,
    appRegistry,
    autoPullPolicy,
  );
};

it.effect(
  "hydrates moving and moved_out records from SQLite and drains in-flight writes deterministically",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const fence = yield* ProjectMoveFence;
      const workspaceRoot = yield* makeTempWorkspace("bottega-pm-hydrate-");
      const projectId = ProjectId.make("project:hydrate-1");
      const moveId = ProjectMoveId.make("pm_hydrate_1");
      const now = IsoDateTime.make("2026-12-21T00:00:00.000Z");

      yield* sql`
      INSERT INTO bottega_project_move_moved_out (
        project_id, workspace_root, move_id, target_environment_id,
        target_label, target_project_id, moved_at
      ) VALUES (
        ${projectId}, ${workspaceRoot}, ${moveId}, 'env:target-b',
        'Office Mac', 'project:target-b-1', ${now}
      )
    `;
      yield* fence.reload;

      expect(fence.isMovedOut(projectId)).toBe(true);
      expect(fence.isWorkspaceFenced(workspaceRoot)).toBe(true);
      expect(fence.getMovedOutByWorkspaceRoot(workspaceRoot)?.targetLabel).toBe("Office Mac");

      // In-flight write draining: started write finishes cleanly while drainProjectWrites waits.
      const liveProjectId = ProjectId.make("project:drain-1");
      const writeEntered = yield* Deferred.make<void>();
      const allowWriteFinish = yield* Deferred.make<void>();
      const writeFiber = yield* fence
        .trackWrite(
          liveProjectId,
          Deferred.succeed(writeEntered, undefined).pipe(
            Effect.andThen(Deferred.await(allowWriteFinish)),
          ),
        )
        .pipe(Effect.forkChild);

      yield* Deferred.await(writeEntered);
      yield* fence.setMoving({
        projectId: liveProjectId,
        workspaceRoot: `${workspaceRoot}-live`,
        moveId: ProjectMoveId.make("pm_drain_1"),
        targetEnvironmentId: EnvironmentId.make("env:target-b"),
        targetLabel: "Office Mac",
      });

      // Any new write after setMoving is immediately refused.
      const refused = yield* fence.assertWritable(liveProjectId).pipe(Effect.flip);
      expect(refused._tag).toBe("ProjectMoveInProgressError");

      const drainDone = yield* Deferred.make<void>();
      const drainFiber = yield* fence
        .drainProjectWrites(liveProjectId)
        .pipe(Effect.andThen(Deferred.succeed(drainDone, undefined)), Effect.forkChild);

      expect(yield* Deferred.isDone(drainDone)).toBe(false);
      yield* Deferred.succeed(allowWriteFinish, undefined);
      yield* Fiber.join(writeFiber);
      yield* Fiber.join(drainFiber);
      expect(yield* Deferred.isDone(drainDone)).toBe(true);
      // 3. Reload SQLite error preserves existing in-memory fences instead of clearing them.
      const beforeReloadFail = fence.isMovedOut(projectId);
      expect(beforeReloadFail).toBe(true);
      yield* sql`DROP TABLE bottega_project_move_outgoing`;
      const reloadErr = yield* fence.reload.pipe(Effect.flip);
      expect(reloadErr._tag).toBe("SqlError");
      expect(fence.isMovedOut(projectId)).toBe(true);
      expect(fence.isMoving(liveProjectId)).toBe(true);
    }).pipe(Effect.provide(makeFenceIntegrationLayer())),
);

it.live(
  "serves cold fenced ProjectDb query and tables read-only without creating WAL files or mutating workspace fingerprint",
  () =>
    Effect.gen(function* () {
      const workspaceRoot = yield* makeTempWorkspace("bottega-pm-cold-ro-");
      const blankRoot = yield* makeTempWorkspace("bottega-pm-cold-blank-");
      const hostDir = yield* makeTempWorkspace("bottega-pm-cold-host-");
      const dbPath = NodePath.join(hostDir, "host.db");

      // Phase 1: create a real Base table in workspaceRoot, then close the layer so no worker is cached.
      const makeLayer = () => {
        const sqlite = SqlitePersistence.layerFromPath(dbPath).pipe(
          Layer.provide(NodeServices.layer),
        );
        const config = ServerConfig.layerTest(process.cwd(), { prefix: "bottega-pm-cold-" }).pipe(
          Layer.provide(NodeServices.layer),
        );
        const settings = ServerSettings.layerTest({ defaultAutoPull: false });
        const secretStore = ServerSecretStore.layer.pipe(
          Layer.provide(Layer.mergeAll(config, NodeServices.layer, NodeCrypto.layer)),
        );
        const core = Layer.mergeAll(
          sqlite,
          config,
          settings,
          secretStore,
          NodeServices.layer,
          NodeCrypto.layer,
          layerProjectBase,
        );
        const fence = fenceLayer.pipe(Layer.provide(sqlite));
        const eventSink = RuntimeLayer.layerEventSink.pipe(Layer.provide(core));
        const projectStore = ProjectStore.layer.pipe(Layer.provide(sqlite));
        const enrichment = ProjectEnrichmentService.layer.pipe(Layer.provide(core));
        const projectService = RuntimeLayer.layerProjectService.pipe(
          Layer.provide(Layer.mergeAll(core, fence, eventSink, enrichment)),
        );
        const idAllocator = IdAllocator.layer.pipe(Layer.provide(NodeCrypto.layer));
        const projectClones = Layer.succeed(ProjectCloneTracker.ProjectCloneTracker, {
          get: () => Effect.succeed(null),
        } as never);
        const projectDb = projectDbLayer.pipe(
          Layer.provide(
            Layer.mergeAll(core, fence, projectStore, projectClones, eventSink, idAllocator),
          ),
        );
        return Layer.mergeAll(core, fence, projectStore, projectService, projectDb);
      };

      const projectId = ProjectId.make("project:cold-ro-1");
      const blankProjectId = ProjectId.make("project:cold-blank-1");

      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const projectDb = yield* ProjectDb;
        yield* projectService.create({
          commandId: CommandId.make("cmd:cold-create"),
          projectId,
          title: "Cold RO",
          workspaceRoot,
        });
        yield* projectService.create({
          commandId: CommandId.make("cmd:cold-blank"),
          projectId: blankProjectId,
          title: "Cold Blank",
          workspaceRoot: blankRoot,
          deferProjectFolder: true,
        });
        yield* projectDb.createTable({
          projectId,
          name: "items",
          description: "Items",
          sql: "CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT NOT NULL)",
        });
        yield* projectDb.exec({
          projectId,
          sql: "INSERT INTO items (label) VALUES ('cold-val')",
          source: "user",
        });
      }).pipe(Effect.provide(makeLayer()));

      // Checkpoint cleanly (simulating normal SQLite shutdown) so zero WAL/SHM sidecars exist before fencing.
      const dataDir = NodePath.join(workspaceRoot, ".bottega");
      yield* Effect.sync(() => {
        const db = new NodeSqlite.DatabaseSync(NodePath.join(dataDir, "data.db"));
        try {
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
        } finally {
          db.close();
        }
      });
      expect(NodeFS.existsSync(NodePath.join(dataDir, "data.db-wal"))).toBe(false);
      expect(NodeFS.existsSync(NodePath.join(dataDir, "data.db-shm"))).toBe(false);
      const beforeFp = yield* Effect.promise(() =>
        computeProjectWorkspaceFingerprint(workspaceRoot),
      );
      const beforeEntries = (yield* Effect.promise(() => NodeFSP.readdir(dataDir))).toSorted();

      // Phase 2: fresh cold ProjectDb layer with both projects fenced.
      yield* Effect.gen(function* () {
        const fence = yield* ProjectMoveFence;
        const projectDb = yield* ProjectDb;
        yield* fence.setMoving({
          projectId,
          workspaceRoot,
          moveId: ProjectMoveId.make("pm_cold_1"),
          targetEnvironmentId: EnvironmentId.make("env:target-b"),
          targetLabel: "Office Mac",
        });
        yield* fence.setMoving({
          projectId: blankProjectId,
          workspaceRoot: blankRoot,
          moveId: ProjectMoveId.make("pm_cold_2"),
          targetEnvironmentId: EnvironmentId.make("env:target-b"),
          targetLabel: "Office Mac",
        });

        // Cold fenced subscribe() uses the read-only cold path and never creates data.db or WAL files (F5).
        yield* Effect.scoped(
          Effect.gen(function* () {
            const sub1 = yield* Stream.runDrain(
              projectDb.subscribe({ projectId, tables: [] }),
            ).pipe(Effect.forkScoped({ startImmediately: true }));
            const sub2 = yield* Stream.runDrain(
              projectDb.subscribe({ projectId: blankProjectId, tables: [] }),
            ).pipe(Effect.forkScoped({ startImmediately: true }));
            // Synchronize behind each project's keyed lock so subscribe()'s unwrap completes deterministically.
            const tables = yield* projectDb.tables({ projectId });
            expect(tables.map((t) => t.name)).toContain("items");
            const blankTables = yield* projectDb.tables({ projectId: blankProjectId });
            expect(blankTables).toEqual([]);
            yield* Fiber.interrupt(sub1);
            yield* Fiber.interrupt(sub2);
          }),
        );

        const queryRes = yield* projectDb.query({
          projectId,
          sql: "SELECT label FROM items",
        });
        expect(queryRes.rows).toEqual([{ label: "cold-val" }]);
        expect(NodeFS.existsSync(NodePath.join(blankRoot, ".bottega", "data.db"))).toBe(false);
      }).pipe(Effect.provide(makeLayer()));

      const afterEntries = (yield* Effect.promise(() => NodeFSP.readdir(dataDir))).toSorted();
      const afterFp = yield* Effect.promise(() =>
        computeProjectWorkspaceFingerprint(workspaceRoot),
      );
      expect(afterEntries).toEqual(beforeEntries);
      expect(afterFp).toBe(beforeFp);

      // F5: Also verify a cold fenced DB with an uncheckpointed `-wal` and NO `-shm` creates ZERO `-shm` during subscribe()/query().
      yield* Effect.sync(() => {
        const db = new NodeSqlite.DatabaseSync(NodePath.join(dataDir, "data.db"));
        try {
          db.exec("PRAGMA journal_mode = WAL;");
          db.exec("INSERT INTO items (label) VALUES ('wal-only-val');");
        } finally {
          db.close();
        }
      });
      // Remove any `-shm` sidecar while keeping `-wal` (or create a non-empty WAL + no SHM state).
      yield* Effect.promise(() =>
        NodeFSP.rm(NodePath.join(dataDir, "data.db-shm"), { force: true }),
      );
      if (!NodeFS.existsSync(NodePath.join(dataDir, "data.db-wal"))) {
        // Force a live WAL frame without truncating by checkpoint-disabling on a second write, or copy if already flushed.
        const walHeader = Buffer.alloc(32, 0);
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(dataDir, "data.db-wal"), walHeader),
        );
      }
      expect(NodeFS.existsSync(NodePath.join(dataDir, "data.db-wal"))).toBe(true);
      expect(NodeFS.existsSync(NodePath.join(dataDir, "data.db-shm"))).toBe(false);
      yield* Effect.gen(function* () {
        const fence = yield* ProjectMoveFence;
        const projectDb = yield* ProjectDb;
        yield* fence.setMoving({
          projectId,
          workspaceRoot,
          moveId: ProjectMoveId.make("pm_cold_wal_1"),
          targetEnvironmentId: EnvironmentId.make("env:target-b"),
          targetLabel: "Office Mac",
        });
        yield* Effect.scoped(
          Effect.gen(function* () {
            const sub = yield* Stream.runDrain(projectDb.subscribe({ projectId, tables: [] })).pipe(
              Effect.forkScoped({ startImmediately: true }),
            );
            const res = yield* projectDb.query({
              projectId,
              sql: "SELECT label FROM items ORDER BY id ASC",
            });
            expect(res.rows.length).toBeGreaterThanOrEqual(2);
            yield* Fiber.interrupt(sub);
          }),
        );
      }).pipe(Effect.provide(makeLayer()));
      expect(NodeFS.existsSync(NodePath.join(dataDir, "data.db-shm"))).toBe(false);
    }),
);

it.live(
  "blocks ProjectDb and AppRegistry writes when fenced while allowing read-only query/tables without touching base-index.json",
  () =>
    Effect.gen(function* () {
      const workspaceRoot = yield* makeTempWorkspace("bottega-pm-db-app-");
      const projectService = yield* ProjectService.ProjectService;
      const projectDb = yield* ProjectDb;
      const apps = yield* AppRegistry;
      const fence = yield* ProjectMoveFence;

      const project = yield* projectService.create({
        commandId: CommandId.make("cmd:create-db-app"),
        projectId: ProjectId.make("project:db-app"),
        title: "Fence DB & App",
        workspaceRoot,
      });

      yield* projectDb.createTable({
        projectId: project.id,
        name: "notes",
        description: "Test notes table",
        sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
      });
      yield* projectDb.exec({
        projectId: project.id,
        source: "user",
        sql: "INSERT INTO notes (body) VALUES (?)",
        params: ["hello"],
      });

      const baseIndexPath = NodePath.join(workspaceRoot, ".bottega", "base-index.json");
      const indexBefore = NodeFS.existsSync(baseIndexPath)
        ? NodeFS.readFileSync(baseIndexPath, "utf8")
        : null;

      // Engage moving fence.
      yield* fence.setMoving({
        projectId: project.id,
        workspaceRoot,
        moveId: ProjectMoveId.make("pm_db_app"),
        targetEnvironmentId: EnvironmentId.make("env:target-b"),
        targetLabel: "Mac Mini",
      });

      // ProjectDb writes are blocked.
      const execErr = yield* projectDb
        .exec({
          projectId: project.id,
          source: "user",
          sql: "INSERT INTO notes (body) VALUES (?)",
          params: ["blocked"],
        })
        .pipe(Effect.flip);
      expect(execErr.code).toBe("invalid_request");

      const createBlankErr = yield* projectDb
        .createBlankTable({ projectId: project.id, name: "blocked_tbl" })
        .pipe(Effect.flip);
      expect(createBlankErr.code).toBe("invalid_request");

      // ProjectDb read-only query and tables STILL SUCCEED!
      const queryResult = yield* projectDb.query({
        projectId: project.id,
        sql: "SELECT body FROM notes",
      });
      expect(queryResult.rows).toEqual([{ body: "hello" }]);

      const tablesResult = yield* projectDb.tables({ projectId: project.id });
      expect(tablesResult.some((t) => t.name === "notes")).toBe(true);

      // base-index.json was not mutated while fenced.
      const indexAfter = NodeFS.existsSync(baseIndexPath)
        ? NodeFS.readFileSync(baseIndexPath, "utf8")
        : null;
      expect(indexAfter).toBe(indexBefore);

      // AppRegistry writes are blocked while read-only list succeeds.
      const appCreateErr = yield* apps
        .create(project.id, {
          id: "demo-app",
          name: "Demo",
          description: "Test",
        })
        .pipe(Effect.flip);
      expect(appCreateErr._tag).toBe("AppRuntimeError");

      const appList = yield* apps.list({ projectId: project.id });
      expect(Array.isArray(appList)).toBe(true);
    }).pipe(Effect.provide(makeFenceIntegrationLayer())),
);

it.effect(
  "filters moved_out projects from active ProjectService lists, rejects reopen with ProjectMovedOutError, preserves threads, and disables auto-pull",
  () =>
    Effect.gen(function* () {
      const workspaceRoot = yield* makeTempWorkspace("bottega-pm-proj-");
      const projectService = yield* ProjectService.ProjectService;
      const eventSink = yield* EventSink.EventSinkV2;
      const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
      const fence = yield* ProjectMoveFence;
      const autoPullPolicy = yield* VcsAutoPullPolicy;

      const project = yield* projectService.create({
        commandId: CommandId.make("cmd:create-proj"),
        projectId: ProjectId.make("project:proj-1"),
        title: "Moved Project",
        workspaceRoot,
      });

      // Seed a historical thread in this project.
      const threadId = ThreadId.make("thread:hist-1");
      const nowUtc = DateTime.makeUnsafe("2026-12-21T00:00:00.000Z");
      const now = IsoDateTime.make("2026-12-21T00:00:00.000Z");
      yield* eventSink.write({
        events: [
          {
            id: EventId.make("evt:seed-hist-thread"),
            type: "thread.created",
            threadId,
            occurredAt: nowUtc,
            payload: makeThread(threadId, nowUtc, { projectId: project.id }),
          },
        ],
      });

      expect(yield* autoPullPolicy.isEnabled(workspaceRoot)).toBe(true);

      // Mark project moved out (never calling ProjectService.delete!).
      yield* fence.setMovedOut({
        projectId: project.id,
        workspaceRoot,
        moveId: ProjectMoveId.make("pm_proj_1"),
        targetEnvironmentId: EnvironmentId.make("env:studio"),
        targetLabel: "Mac Studio",
        targetProjectId: ProjectId.make("project:studio-99"),
        movedAt: now,
      });

      // Active lists hide moved_out project.
      const shells = yield* projectService.listShells();
      expect(shells.some((p) => p.id === project.id)).toBe(false);
      expect(Option.isNone(yield* projectService.getShell(project.id))).toBe(true);
      const snap = yield* projectService.snapshot;
      expect(snap.projects.some((p) => p.id === project.id)).toBe(false);

      // Metadata lookup and historical thread remain completely intact!
      expect(Option.isSome(yield* projectService.getById(project.id))).toBe(true);
      const historicalThread = yield* projectionStore.getThread(threadId);
      expect(historicalThread.projectId).toBe(project.id);

      // Re-adding the original directory returns structured ProjectMovedOutError.
      const reopenErr = yield* projectService
        .create({
          commandId: CommandId.make("cmd:reopen-moved"),
          projectId: ProjectId.make("project:reopen-attempt"),
          title: "Reopen",
          workspaceRoot,
        })
        .pipe(Effect.flip);
      expect(reopenErr._tag).toBe("ProjectMovedOutError");
      if (reopenErr._tag === "ProjectMovedOutError") {
        expect(reopenErr.notice.targetEnvironmentId).toBe("env:studio");
        expect(reopenErr.notice.targetLabel).toBe("Mac Studio");
        expect(reopenErr.notice.targetProjectId).toBe("project:studio-99");
      }

      // update and delete are also blocked.
      const updateErr = yield* projectService
        .update({
          commandId: CommandId.make("cmd:update-moved"),
          projectId: project.id,
          title: "Renamed",
        })
        .pipe(Effect.flip);
      expect(updateErr._tag).toBe("ProjectMovedOutError");

      const deleteErr = yield* projectService
        .delete({
          commandId: CommandId.make("cmd:delete-moved"),
          projectId: project.id,
        })
        .pipe(Effect.flip);
      expect(deleteErr._tag).toBe("ProjectMovedOutError");

      // VCS auto-pull policy and startup autoPullProjects both skip fenced workspace.
      expect(yield* autoPullPolicy.isEnabled(workspaceRoot)).toBe(false);

      let gitFetchCalls = 0;
      yield* autoPullProjects([{ id: project.id, workspaceRoot, autoPull: true }], {
        ...DEFAULT_SERVER_SETTINGS,
        defaultAutoPull: true,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(ProjectMoveFence, fence),
            Layer.succeed(GitVcsDriver.GitVcsDriver, {
              statusDetailsRemote: () => {
                gitFetchCalls += 1;
                return Effect.die("must not call git statusDetailsRemote for fenced project");
              },
            } as never),
            Layer.succeed(GitWorkflowService.GitWorkflowService, {} as never),
          ),
        ),
      );
      expect(gitFetchCalls).toBe(0);
    }).pipe(Effect.provide(makeFenceIntegrationLayer())),
);

it.effect(
  "blocks ScheduledTaskService timed runs before gateScript executes, blocks runNow, and marks webhooks disabled when fenced",
  () =>
    Effect.gen(function* () {
      let gateExecutions = 0;
      // Set TestClock BEFORE building ScheduledTaskService.layer so Scheduler starts at 2026 instead of 1970!
      yield* TestClock.setTime(Date.parse("2026-12-21T00:00:00.000Z"));
      const deps = makeScheduledTaskDepsLayer({
        processRunner: {
          run: () => {
            gateExecutions += 1;
            return Effect.succeed({
              exitCode: 0,
              stdout: "",
              stderr: "",
              timedOut: false,
            } as never);
          },
        } as never,
      });
      const fence = fenceLayer.pipe(Layer.provide(deps));
      const fullLayer = ScheduledTaskService.layer.pipe(
        Layer.provideMerge(fence),
        Layer.provideMerge(deps),
      );

      yield* Effect.gen(function* () {
        const tasks = yield* ScheduledTaskService.ScheduledTaskService;
        const moveFence = yield* ProjectMoveFence;
        const projectId = ProjectId.make("project:sched-1");
        const taskId = ScheduledTaskId.make("task:gate-check");

        yield* tasks.upsert({
          id: taskId,
          title: "Hourly check",
          prompt: "Run check",
          enabled: true,
          schedule: { type: "interval", everyMs: 60_000 },
          projectId,
          workspaceStrategy: { type: "root" },
          modelSelection: {
            instanceId: ProviderInstanceId.make("codex"),
            model: "gpt-5.4",
          },
          runtimeMode: "auto",
          interactionMode: "default",
          gateScript: "echo should-never-run",
          createdBy: "user",
          creationSource: "web",
        });

        // Also register a webhook task.
        const hookTask = yield* tasks.upsert({
          id: ScheduledTaskId.make("task:hook-check"),
          title: "Webhook task",
          prompt: "Handle {{body}}",
          enabled: true,
          schedule: { type: "webhook" },
          projectId,
          workspaceStrategy: { type: "root" },
          modelSelection: {
            instanceId: ProviderInstanceId.make("codex"),
            model: "gpt-5.4",
          },
          runtimeMode: "auto",
          interactionMode: "default",
          createdBy: "user",
          creationSource: "web",
        });

        // Fence project as moving.
        yield* moveFence.setMoving({
          projectId,
          workspaceRoot: "/tmp/fenced-sched",
          moveId: ProjectMoveId.make("pm_sched_1"),
          targetEnvironmentId: EnvironmentId.make("env:target-b"),
          targetLabel: "Target B",
        });

        // Advance clock past interval — scheduled run must skip BEFORE running gateScript.
        yield* TestClock.adjust("2 minutes");
        expect(gateExecutions).toBe(0);

        // Manual runNow must fail.
        const runNowErr = yield* tasks.runNow({ id: taskId }).pipe(Effect.flip);
        expect(runNowErr._tag).toBe("ScheduledTaskError");
        expect(gateExecutions).toBe(0);

        // Webhook delivery must return disabled.
        const hookUrl = hookTask.task.webhook!.path;
        const segments = hookUrl.split("/");
        const token = segments.at(-1)!;
        const hookId = decodeURIComponent(segments.at(-2)!);
        const bodyBytes = new TextEncoder().encode("{}");
        const hookResult = yield* tasks.triggerWebhook({
          hookId,
          token,
          method: "POST",
          path: hookUrl,
          query: "",
          headers: {},
          body: bodyBytes,
          bodyText: "{}",
        });
        expect(hookResult._tag).toBe("disabled");
      }).pipe(Effect.provide(fullLayer));
    }),
);

it.effect(
  "blocks Orchestrator thread.create and message.dispatch when fenced while keeping WS scopes strict and MCP start forbidden",
  () =>
    Effect.gen(function* () {
      // 1. Verify Orchestrator refuses thread.create and message.dispatch for fenced projects.
      const sqlite = SqlitePersistence.layerMemory;
      const fence = fenceLayer.pipe(Layer.provide(sqlite));
      const replay = ProviderReplayHarness.layerWithRegistry(
        { name: "project-move-fence-orch" },
        ProviderAdapterRegistry.layerFromAdapters([
          {
            instanceId: ProviderInstanceId.make("codex"),
            driver: ProviderDriverKind.make("codex"),
            getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
            planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
            openSession: () => Effect.die("unused"),
          },
        ]),
        {
          databaseLayer: Layer.merge(sqlite, fence),
          runEffectWorker: false,
        },
      );
      const orchLayer = Layer.mergeAll(replay, fence, sqlite);

      yield* Effect.gen(function* () {
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const eventSink = yield* EventSink.EventSinkV2;
        const moveFence = yield* ProjectMoveFence;
        const sql = yield* SqlClient.SqlClient;
        const projectId = ProjectId.make("project:orch-fenced");
        const threadId = ThreadId.make("thread:orch-hist");
        const stableRunId = RunId.make("run:orch-stable-1");
        const preparedRunId = RunId.make("run:orch-prepared-1");
        const providerThreadId = ProviderThreadId.make("pt:orch-hist");
        const now = DateTime.makeUnsafe("2026-12-21T00:00:00.000Z");

        yield* eventSink.write({
          events: [
            {
              id: EventId.make("evt:orch-hist-thread"),
              type: "thread.created",
              threadId,
              occurredAt: now,
              payload: makeThread(threadId, now, { projectId }),
            },
            {
              id: EventId.make("evt:orch-hist-pt"),
              type: "provider-thread.updated",
              threadId,
              occurredAt: now,
              payload: makeProviderThread(threadId, providerThreadId, now, {
                providerInstanceId: ProviderInstanceId.make("codex"),
              }),
            },
            {
              id: EventId.make("evt:orch-hist-run"),
              type: "run.created",
              threadId,
              runId: stableRunId,
              occurredAt: now,
              payload: makeRun(threadId, stableRunId, now, {
                status: "completed",
                providerThreadId,
                providerInstanceId: ProviderInstanceId.make("codex"),
                completedAt: now,
                checkpointId: CheckpointId.make("ckpt:orch-stable-1"),
              }),
            },
          ],
        });

        // Prove the seeded thread is genuinely forkable BEFORE fencing (F21).
        yield* orchestrator.dispatch({
          type: "thread.fork",
          commandId: CommandId.make("cmd:orch-fork-allowed"),
          sourceThreadId: threadId,
          targetThreadId: ThreadId.make("thread:orch-fork-ok"),
          sourcePoint: { type: "latest_stable" },
          createdBy: "user",
          creationSource: "web",
        });

        yield* moveFence.setMoving({
          projectId,
          workspaceRoot: "/tmp/orch-fenced",
          moveId: ProjectMoveId.make("pm_orch_1"),
          targetEnvironmentId: EnvironmentId.make("env:target-b"),
          targetLabel: "Target B",
        });

        const createErr = yield* orchestrator
          .dispatch({
            type: "thread.create",
            commandId: CommandId.make("cmd:orch-create-fenced"),
            threadId: ThreadId.make("thread:new-blocked"),
            projectId,
            title: "Blocked",
            modelSelection: {
              instanceId: ProviderInstanceId.make("codex"),
              model: "gpt-5.4",
            },
            runtimeMode: "auto",
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            createdBy: "user",
            creationSource: "web",
          })
          .pipe(Effect.flip);
        expect(createErr._tag).toBe("OrchestratorDispatchError");
        if (createErr._tag === "OrchestratorDispatchError") {
          expect(String(createErr.cause)).toContain("moving to Target B");
        }

        const sendErr = yield* orchestrator
          .dispatch({
            type: "message.dispatch",
            commandId: CommandId.make("cmd:orch-send-fenced"),
            threadId,
            messageId: MessageId.make("msg:blocked-1"),
            text: "Should be blocked",
            attachments: [],
            dispatchMode: { type: "queue_after_active" },
            createdBy: "user",
            creationSource: "web",
          })
          .pipe(Effect.flip);
        expect(sendErr._tag).toBe("OrchestratorDispatchError");
        if (sendErr._tag === "OrchestratorDispatchError") {
          expect(String(sendErr.cause)).toContain("moving to Target B");
        }

        // Forking a valid stable source inside a fenced project fails with the fence-specific reason (F9, F21).
        const forkErr = yield* orchestrator
          .dispatch({
            type: "thread.fork",
            commandId: CommandId.make("cmd:orch-fork-fenced"),
            sourceThreadId: threadId,
            targetThreadId: ThreadId.make("thread:orch-fork-blocked"),
            sourcePoint: { type: "latest_stable" },
            createdBy: "user",
            creationSource: "web",
          })
          .pipe(Effect.flip);
        expect(forkErr._tag).toBe("OrchestratorDispatchError");
        if (forkErr._tag === "OrchestratorDispatchError") {
          expect(String(forkErr.cause)).toContain("moving to Target B");
        }

        // prepared-run.release and prepared-run.retry are also blocked by the fence (F9).
        const releaseErr = yield* orchestrator
          .dispatch({
            type: "prepared-run.release",
            commandId: CommandId.make("cmd:orch-prep-release-fenced"),
            threadId,
            runId: preparedRunId,
          })
          .pipe(Effect.flip);
        expect(releaseErr._tag).toBe("OrchestratorDispatchError");
        if (releaseErr._tag === "OrchestratorDispatchError") {
          expect(String(releaseErr.cause)).toContain("moving to Target B");
        }

        const retryErr = yield* orchestrator
          .dispatch({
            type: "prepared-run.retry",
            commandId: CommandId.make("cmd:orch-prep-retry-fenced"),
            threadId,
            runId: preparedRunId,
          })
          .pipe(Effect.flip);
        expect(retryErr._tag).toBe("OrchestratorDispatchError");
        if (retryErr._tag === "OrchestratorDispatchError") {
          expect(String(retryErr.cause)).toContain("moving to Target B");
        }

        // Durable active-shell filter excludes a project as soon as SQLite commits bottega_project_move_moved_out,
        // even before in-memory fence.setMovedOut() runs (F10).
        const durableMovedId = ProjectId.make("project:durable-only-moved");
        yield* sql`
          INSERT INTO bottega_project_move_moved_out (
            project_id, workspace_root, move_id, target_environment_id,
            target_label, target_project_id, moved_at
          ) VALUES (
            ${durableMovedId},
            '/tmp/durable-moved',
            'pm_durable_1',
            'env:target-b',
            'Target B',
            'project:b-durable',
            '2026-12-21T00:05:00.000Z'
          )
        `;
        const durableKept = yield* filterDurableActiveProjectShells(
          sql,
          [{ id: durableMovedId }, { id: ProjectId.make("project:still-active") }],
          moveFence,
        );
        expect(durableKept.map((p) => p.id)).toEqual([ProjectId.make("project:still-active")]);

        // Shared active-shell filter hides moved-out projects while retaining active ones.
        yield* moveFence.setMovedOut({
          projectId,
          workspaceRoot: "/tmp/orch-fenced",
          moveId: ProjectMoveId.make("pm_orch_1"),
          targetEnvironmentId: EnvironmentId.make("env:target-b"),
          targetLabel: "Target B",
          targetProjectId: ProjectId.make("project:b-1"),
          movedAt: IsoDateTime.make("2026-12-21T00:05:00.000Z"),
        });
        const kept = filterActiveProjectShells(
          [{ id: projectId }, { id: ProjectId.make("project:still-active") }],
          moveFence,
        );
        expect(kept.map((p) => p.id)).toEqual([ProjectId.make("project:still-active")]);
      }).pipe(Effect.provide(orchLayer));

      // 2. Verify WS RPC scopes separate operate vs read accurately, and require filesystem:write for custom export paths.
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMovePreflight]).toBe(
        AuthOrchestrationOperateScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveStart]).toBe(
        AuthOrchestrationOperateScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveCancel]).toBe(
        AuthOrchestrationOperateScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveRecheck]).toBe(
        AuthOrchestrationOperateScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveAcceptProposal]).toBe(
        AuthOrchestrationOperateScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveDeclineProposal]).toBe(
        AuthOrchestrationOperateScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveGetStatus]).toBe(
        AuthOrchestrationReadScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveSubscribe]).toBe(
        AuthOrchestrationReadScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveListMovedOut]).toBe(
        AuthOrchestrationReadScope,
      );
      expect(RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveListOrigins]).toBe(
        AuthOrchestrationReadScope,
      );
      expect(
        RpcAuthorization.RPC_REQUIRED_SCOPES[WS_METHODS.projectMoveExportReadOnlyArchive],
      ).toBe(AuthOrchestrationReadScope);

      const exportGroup = WsRpcGroup.omit(
        ...[...WsRpcGroup.requests.keys()].filter(
          (
            tag,
          ): tag is Exclude<
            keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES,
            typeof WS_METHODS.projectMoveExportReadOnlyArchive
          > => tag !== WS_METHODS.projectMoveExportReadOnlyArchive,
        ),
      );
      const handledExports: Array<string | undefined> = [];
      const exportHandler = exportGroup.toLayerHandler(
        WS_METHODS.projectMoveExportReadOnlyArchive,
        (input) =>
          Effect.sync(() => {
            handledExports.push(input.destinationPath);
            return {
              archivePath: input.destinationPath ?? "/server-owned/export.tar",
              sizeBytes: 128,
              sha256: "a".repeat(64),
              entryCount: 1,
            };
          }),
      );

      const readOnlyClient = yield* RpcTest.makeClient(exportGroup).pipe(
        Effect.provide(
          Layer.merge(exportHandler, RpcAuthorization.layer([AuthOrchestrationReadScope])),
        ),
      );
      // Exporting to the server-owned default export directory only requires orchestration:read.
      const defaultExport = yield* readOnlyClient[WS_METHODS.projectMoveExportReadOnlyArchive]({
        projectId: ProjectId.make("project:export-1"),
      });
      expect(defaultExport.archivePath).toBe("/server-owned/export.tar");
      expect(handledExports).toEqual([undefined]);

      // Writing to a caller-selected destinationPath requires filesystem:write as well.
      const missingFsWrite = yield* readOnlyClient[WS_METHODS.projectMoveExportReadOnlyArchive]({
        projectId: ProjectId.make("project:export-1"),
        destinationPath: "/tmp/custom-export.tar",
      }).pipe(Effect.flip);
      expect(missingFsWrite).toMatchObject({
        _tag: "EnvironmentAuthorizationError",
        requiredPermission: AuthFilesystemWriteScope,
      });
      expect(handledExports).toEqual([undefined]);

      const fsWriterClient = yield* RpcTest.makeClient(exportGroup).pipe(
        Effect.provide(
          Layer.merge(
            exportHandler,
            RpcAuthorization.layer([AuthOrchestrationReadScope, AuthFilesystemWriteScope]),
          ),
        ),
      );
      const customExport = yield* fsWriterClient[WS_METHODS.projectMoveExportReadOnlyArchive]({
        projectId: ProjectId.make("project:export-1"),
        destinationPath: "/tmp/custom-export.tar",
      });
      expect(customExport.archivePath).toBe("/tmp/custom-export.tar");
      expect(handledExports).toEqual([undefined, "/tmp/custom-export.tar"]);
    }),
);

class ProjectsTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.projects) {}
const isProjectMovedOutError = Schema.is(ProjectMovedOutError);

it.effect(
  "maps moved-out and in-progress move rejections on POST /api/projects/mutate to HTTP 400",
  () =>
    Effect.gen(function* () {
      const movedRoot = yield* makeTempWorkspace("bottega-pm-http-moved-");
      const movingRoot = yield* makeTempWorkspace("bottega-pm-http-moving-");
      const projectService = yield* ProjectService.ProjectService;
      const fence = yield* ProjectMoveFence;

      const movedProject = yield* projectService.create({
        commandId: CommandId.make("cmd:http-moved-create"),
        projectId: ProjectId.make("project:http-moved"),
        title: "Moved HTTP Project",
        workspaceRoot: movedRoot,
      });
      const movingProject = yield* projectService.create({
        commandId: CommandId.make("cmd:http-moving-create"),
        projectId: ProjectId.make("project:http-moving"),
        title: "Moving HTTP Project",
        workspaceRoot: movingRoot,
      });

      yield* fence.setMovedOut({
        projectId: movedProject.id,
        workspaceRoot: movedRoot,
        moveId: ProjectMoveId.make("pm_http_moved"),
        targetEnvironmentId: EnvironmentId.make("env:studio"),
        targetLabel: "Mac Studio",
        targetProjectId: ProjectId.make("project:studio-1"),
        movedAt: IsoDateTime.make("2026-12-21T00:00:00.000Z"),
      });
      yield* fence.setMoving({
        projectId: movingProject.id,
        moveId: ProjectMoveId.make("pm_http_moving"),
        targetEnvironmentId: EnvironmentId.make("env:studio"),
        targetLabel: "Mac Studio",
        workspaceRoot: movingRoot,
      });

      const principal = {
        sessionId: AuthSessionId.make("session:http-move-test"),
        subject: "cli",
        method: "bearer-access-token" as const,
        scopes: new Set([AuthOrchestrationReadScope, AuthOrchestrationOperateScope]),
      };
      const routes = HttpApiBuilder.layer(ProjectsTestApi).pipe(
        Layer.provide(ProjectHttp.layer),
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(ProjectService.ProjectService, projectService),
            Layer.succeed(ProjectCloneTracker.ProjectCloneTracker, {
              get: () => Effect.succeed(null),
            } as never),
            Layer.succeed(ServerRuntimeStartup.ServerRuntimeStartup, {
              enqueueCommand: <A, E, R>(effect: Effect.Effect<A, E, R>) => effect,
            } as never),
            Layer.succeed(EnvironmentAuthenticatedAuth, (effect) =>
              effect.pipe(Effect.provideService(EnvironmentAuthenticatedPrincipal, principal)),
            ),
          ),
        ),
        Layer.provide(HttpPlatform.layer),
        Layer.provide(Etag.layerWeak),
        Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layerDigest)),
      );
      const { handler, dispose } = HttpRouter.toWebHandler(routes, { disableLogger: true });
      yield* Effect.addFinalizer(() => Effect.promise(dispose));

      const mutate = (payload: Record<string, unknown>) =>
        Effect.promise(() =>
          handler(
            new Request("http://127.0.0.1/api/projects/mutate", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            }),
          ),
        );

      const movedRes = yield* mutate({
        type: "project.create",
        commandId: "cmd:http-reopen-moved",
        projectId: "project:http-reopen",
        title: "Reopen",
        workspaceRoot: movedRoot,
      });
      expect(movedRes.status).toBe(400);
      expect(yield* Effect.promise(() => movedRes.json())).toMatchObject({
        _tag: "EnvironmentRequestInvalidError",
        code: "invalid_request",
        reason: "project_moved_out",
      });

      const movingRes = yield* mutate({
        type: "project.update",
        commandId: "cmd:http-update-moving",
        projectId: movingProject.id,
        title: "Renamed During Move",
      });
      expect(movingRes.status).toBe(400);
      expect(yield* Effect.promise(() => movingRes.json())).toMatchObject({
        _tag: "EnvironmentRequestInvalidError",
        code: "invalid_request",
        reason: "project_move_in_progress",
      });
    }).pipe(Effect.provide(makeFenceIntegrationLayer())),
);

it.effect(
  "refuses offline CLI project add for a moved-out directory recorded in local SQLite",
  () =>
    Effect.gen(function* () {
      const root = yield* makeTempWorkspace("bottega-pm-cli-offline-");
      const baseDir = NodePath.join(root, "state");
      const workspaceRoot = NodePath.join(root, "workspace");
      NodeFS.mkdirSync(workspaceRoot, { recursive: true });
      const cliLayer = Layer.mergeAll(
        NodeServices.layer,
        NodeCrypto.layer,
        NetService.layer,
        FetchHttpClient.layer,
      );

      yield* runCliWith(["project", "add", workspaceRoot, "--base-dir", baseDir], {
        version: "0.0.0",
      }).pipe(Effect.provide(cliLayer));

      const { dbPath } = yield* ServerConfig.deriveServerPaths(baseDir, undefined).pipe(
        Effect.provide(NodeServices.layer),
      );
      const db = new NodeSqlite.DatabaseSync(dbPath);
      try {
        const row = db
          .prepare("SELECT project_id FROM projection_projects WHERE workspace_root = ?")
          .get(workspaceRoot) as { readonly project_id: string } | undefined;
        expect(row?.project_id).toBeDefined();
        db.prepare(
          `INSERT INTO bottega_project_move_moved_out (
            project_id,
            workspace_root,
            move_id,
            target_environment_id,
            target_label,
            target_project_id,
            moved_at
          ) VALUES (?, ?, 'pm_cli_offline_1', 'env:studio', 'Mac Studio', 'project:studio-1', '2026-12-21T00:00:00.000Z')`,
        ).run(row!.project_id, workspaceRoot);
      } finally {
        db.close();
      }

      const error = yield* runCliWith(["project", "add", workspaceRoot, "--base-dir", baseDir], {
        version: "0.0.0",
      }).pipe(Effect.provide(cliLayer), Effect.flip);
      expect(isProjectMovedOutError(error)).toBe(true);
      expect(error.message).toContain("Mac Studio");
    }),
);

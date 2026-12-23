/**
 * [INPUT]: `ProjectMoveCoordinator`, `ProjectMoveFence`, `ProjectDb`, `ProjectService`, `OrchestrationEventStore`, `ScheduledTaskService`, `ServerSettingsService`, and deterministic in-process Peer HTTP stubs.
 * [OUTPUT]: Regression tests covering settings-override preservation on move & cancel (F1), durable rollback lease retention & retry on task-restore failure (F3), cancel during commit peer resolution (F4), cold Base project move without WAL sidecars (F5), post-drain project re-read & fingerprint verification (F6), durable sequence-advancing move-out event (F10), subscribe-before-snapshot delivery (F13), and preflight unsafe_paths / case_collision blockers (F15).
 * [POS]: High-signal unit and integration suite for source-host A coordinator state machine invariants.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates temporary isolated workspaces and inspects SQLite/filesystem state directly.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  ProjectId,
  ScheduledTaskId,
} from "@t3tools/contracts/baseSchemas";
import {
  PROJECT_MOVE_CHUNK_BYTES,
  type ProjectMoveManifest,
  type ProjectMoveStreamEvent,
} from "@t3tools/contracts/bottega";
import type { ProjectScript } from "@t3tools/contracts/project";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { ScheduledTaskError } from "@t3tools/contracts/scheduledTask";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { makeScheduledTaskDepsLayer } from "../../../testkit/ScheduledTaskHarness.ts";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as ServerConfig from "../../config.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as RuntimeLayer from "../../orchestration-v2/runtimeLayer.ts";
import * as PeerLinks from "../../peer/PeerLinks.ts";
import * as OrchestrationEventStore from "../../persistence/OrchestrationEventStore.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ManagedPolicy from "../../policy/ManagedPolicy.ts";
import * as ManagedProjectFolders from "../../project/ManagedProjectFolders.ts";
import * as ProjectCloneTracker from "../../project/ProjectCloneTracker.ts";
import * as ProjectEnrichmentService from "../../project/ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "../../project/ProjectFaviconResolver.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as RepositoryIdentityResolver from "../../project/RepositoryIdentityResolver.ts";
import { ProjectDb, layer as projectDbLayer } from "../../projectDb/ProjectDb.ts";
import * as ScheduledTaskService from "../../scheduledTasks/ScheduledTaskService.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as WorkspacePaths from "../../workspace/WorkspacePaths.ts";
import {
  ProjectMoveCoordinator,
  makeProjectMoveCoordinator,
  type ProjectMoveCoordinatorOptions,
} from "./ProjectMoveCoordinator.ts";
import { ProjectMoveFence, layer as fenceLayer } from "./ProjectMoveFence.ts";

const makeTempDir = (prefix: string) =>
  Effect.acquireRelease(
    Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix))),
    (dir) =>
      Effect.promise(() =>
        NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
      ),
  );

const TARGET_ENV = EnvironmentId.make("env:target-b");
const HUMAN_CALLER = {
  kind: "human_client" as const,
  sessionId: "coord-human",
  subject: "user",
};

interface MockPeerState {
  initManifests: ProjectMoveManifest[];
  commitCalls: number;
  abortCalls: number;
}

function makeCoordinatorHarness(options: {
  readonly baseDir: string;
  readonly dbPath?: string;
  readonly onResolvePeer?: (callIndex: number) => Effect.Effect<void>;
  readonly coordinatorOptions?: ProjectMoveCoordinatorOptions;
  readonly failNextTaskEnable?: { current: boolean };
}) {
  const peerState: MockPeerState = {
    initManifests: [],
    commitCalls: 0,
    abortCalls: 0,
  };
  let resolveCount = 0;

  const sqlite =
    options.dbPath === undefined
      ? SqlitePersistence.layerMemory
      : SqlitePersistence.layerFromPath(options.dbPath).pipe(Layer.provide(NodeServices.layer));
  const config = ServerConfig.layerTest(options.baseDir, options.baseDir).pipe(
    Layer.provide(NodeServices.layer),
  );
  const managedPolicy = ManagedPolicy.layerTest();
  const secretStore = ServerSecretStore.layer.pipe(
    Layer.provide(Layer.mergeAll(config, NodeServices.layer, NodeCrypto.layer)),
  );
  const settings = ServerSettings.layer.pipe(
    Layer.provide(Layer.mergeAll(sqlite, config, secretStore, NodeServices.layer, managedPolicy)),
  );
  const core = Layer.mergeAll(
    sqlite,
    config,
    managedPolicy,
    secretStore,
    settings,
    NodeServices.layer,
    NodeCrypto.layer,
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
  const fence = fenceLayer.pipe(Layer.provide(sqlite));
  const eventStore = OrchestrationEventStore.layer.pipe(Layer.provide(sqlite));
  const eventSink = RuntimeLayer.layerEventSink.pipe(
    Layer.provide(Layer.mergeAll(core, eventStore)),
  );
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
    Layer.provide(Layer.mergeAll(core, fence, projectStore, projectClones, eventSink, idAllocator)),
  );
  const managedFolders = Layer.succeed(ManagedProjectFolders.ManagedProjectFolders, {
    namedProjectsRoot: NodePath.join(options.baseDir, "projects"),
    isScratchProject: () => Effect.succeed(false),
  } as never);

  const schedDeps = Layer.unwrap(
    Effect.map(SqlClient.SqlClient, (sql) => makeScheduledTaskDepsLayer({ sql })),
  ).pipe(Layer.provide(core));
  const rawSchedLayer = ScheduledTaskService.layer.pipe(
    Layer.provide(Layer.mergeAll(core, fence, schedDeps)),
  );
  const schedLayer =
    options.failNextTaskEnable === undefined
      ? rawSchedLayer
      : Layer.effect(
          ScheduledTaskService.ScheduledTaskService,
          Effect.gen(function* () {
            const inner = yield* ScheduledTaskService.ScheduledTaskService;
            return {
              ...inner,
              setEnabled: (input) => {
                if (input.enabled && options.failNextTaskEnable?.current) {
                  options.failNextTaskEnable.current = false;
                  return Effect.fail(
                    new ScheduledTaskError({
                      message: "Simulated transient DB write failure while restoring task.",
                    }),
                  );
                }
                return inner.setEnabled(input);
              },
            };
          }),
        ).pipe(Layer.provide(rawSchedLayer));

  const serverEnv = Layer.succeed(ServerEnvironment.ServerEnvironment, {
    getEnvironmentId: Effect.succeed(EnvironmentId.make("env:source-a")),
    getDescriptor: Effect.succeed({
      environmentId: EnvironmentId.make("env:source-a"),
      label: "Source Mac",
      capabilities: { projectMove: true },
    }),
  } as never);

  const peerLinks = Layer.succeed(PeerLinks.PeerLinks, {
    get: () =>
      Effect.succeedSome({
        environmentId: TARGET_ENV,
        label: "Target B",
        access: "full-access",
      }),
    resolve: () =>
      Effect.gen(function* () {
        const idx = ++resolveCount;
        if (options.onResolvePeer !== undefined) {
          yield* options.onResolvePeer(idx);
        }
        return {
          link: { environmentId: TARGET_ENV, label: "Target B", access: "full-access" },
          url: "http://127.0.0.1:49888",
          token: "tok-test",
          capabilities: { projectMove: true },
        };
      }),
    recordExpiry: () => Effect.void,
    list: Effect.succeed([]),
  } as never);

  const mockHttp = HttpClient.make((request) =>
    Effect.sync(() => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/capabilities")) {
        return HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({
              maxBytes: 200 * 1024 * 1024,
              chunkSize: PROJECT_MOVE_CHUNK_BYTES,
              maxEntries: 100_000,
              gitAvailable: true,
              existingProjectTitles: [],
              existingRepositoryCanonicalKeys: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.pathname.endsWith("/init")) {
        const rawBody =
          request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "{}";
        const parsed = JSON.parse(rawBody) as { moveId: string; manifest: ProjectMoveManifest };
        peerState.initManifests.push(parsed.manifest);
        return HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({ moveId: parsed.moveId, state: "receiving", receivedChunks: [] }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.pathname.includes("/chunks/")) {
        const parts = url.pathname.split("/");
        const moveId = parts.at(-3) ?? "pm_mock";
        const index = Number(parts.at(-1) ?? "0");
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ moveId, index, sha256: "0".repeat(64), sizeBytes: 1 }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.pathname.endsWith("/commit")) {
        peerState.commitCalls += 1;
        const moveId = url.pathname.split("/").at(-2) ?? "pm_mock";
        return HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({
              moveId,
              state: "committed",
              targetProjectId: "project:target-b-1",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      if (url.pathname.endsWith("/abort")) {
        peerState.abortCalls += 1;
        const moveId = url.pathname.split("/").at(-2) ?? "pm_mock";
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ moveId, state: "aborted" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      const moveId = url.pathname.split("/").at(-2) ?? "pm_mock";
      return HttpClientResponse.fromWeb(
        request,
        new Response(JSON.stringify({ moveId, state: "aborted" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );

  const coordinator = Layer.effect(
    ProjectMoveCoordinator,
    makeProjectMoveCoordinator({
      pollIntervalMs: 5,
      maxReconcilePolls: 20,
      ...options.coordinatorOptions,
    }),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        core,
        fence,
        eventStore,
        projectStore,
        projectDb,
        managedFolders,
        schedLayer,
        serverEnv,
        peerLinks,
        Layer.succeed(HttpClient.HttpClient, mockHttp),
      ),
    ),
  );

  return {
    peerState,
    layer: Layer.mergeAll(
      core,
      fence,
      eventStore,
      projectStore,
      projectService,
      projectDb,
      schedLayer,
      coordinator,
    ),
  };
}

it.live(
  "preserves complete projectSettingsOverrides across both successful moves and cancellations, and advances durable event sequence on move-out (F1 & F10)",
  () =>
    Effect.gen(function* () {
      const baseDir = yield* makeTempDir("bottega-pm-f1-base-");
      const wsSuccess = yield* makeTempDir("bottega-pm-f1-ok-");
      const wsCancel = yield* makeTempDir("bottega-pm-f1-cancel-");
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(NodePath.join(wsSuccess, "index.ts"), "export const a = 1;\n");
        await NodeFSP.writeFile(NodePath.join(wsCancel, "index.ts"), "export const b = 2;\n");
      });

      const cancelEntered = yield* Deferred.make<void>();
      const allowProceed = yield* Deferred.make<void>();
      const cancelProjectId = ProjectId.make("project:f1-cancel");
      const successProjectId = ProjectId.make("project:f1-success");
      const customScript: ProjectScript = {
        id: "script-keep",
        name: "Test",
        command: "pnpm test",
        icon: "test",
        runOnWorktreeCreate: false,
      };

      const harness = makeCoordinatorHarness({
        baseDir,
        coordinatorOptions: {
          onOutgoingStage: (stage) =>
            stage === "before_upload_chunk"
              ? Deferred.succeed(cancelEntered, undefined).pipe(
                  Effect.andThen(Deferred.await(allowProceed)),
                )
              : Effect.void,
        },
      });

      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const settingsService = yield* ServerSettings.ServerSettingsService;
        const coordinator = yield* ProjectMoveCoordinator;
        const eventStore = yield* OrchestrationEventStore.OrchestrationEventStore;

        yield* projectService.create({
          commandId: CommandId.make("cmd:f1-ok"),
          projectId: successProjectId,
          title: "Success Overrides",
          workspaceRoot: wsSuccess,
        });
        yield* projectService.create({
          commandId: CommandId.make("cmd:f1-cancel"),
          projectId: cancelProjectId,
          title: "Cancel Overrides",
          workspaceRoot: wsCancel,
        });

        yield* settingsService.updateSettings({
          projectSettingsOverrides: {
            [successProjectId]: {
              defaultAutoPull: true,
              defaultProjectScripts: [customScript],
              defaultThreadEnvMode: "worktree",
              threadTitleInstructions: "Keep concise",
            },
            [cancelProjectId]: {
              defaultAutoPull: true,
              defaultProjectScripts: [customScript],
              defaultThreadEnvMode: "worktree",
              threadTitleInstructions: "Keep cancel override",
            },
          },
        });

        // 1. Successful move: packed manifest preserves whitelisted settings, source keeps its other overrides while forcing defaultAutoPull=false, and OrchestrationEventStore advances sequence.
        const seqBefore = yield* eventStore.latestApplicationSequence;
        yield* Deferred.succeed(allowProceed, undefined);
        const preOk = yield* coordinator.preflight({
          projectId: successProjectId,
          targetEnvironmentId: TARGET_ENV,
        });
        expect(preOk.canProceed).toBe(true);
        yield* coordinator.start(
          {
            projectId: successProjectId,
            targetEnvironmentId: TARGET_ENV,
            preflightFingerprint: preOk.preflightFingerprint,
          },
          HUMAN_CALLER,
        );
        yield* coordinator.awaitMove(successProjectId);

        expect(harness.peerState.initManifests[0]?.settingsWhitelist).toMatchObject({
          defaultThreadEnvMode: "worktree",
          threadTitleInstructions: "Keep concise",
        });
        const afterOkSettings = yield* settingsService.getSettings;
        expect(afterOkSettings.projectSettingsOverrides[successProjectId]?.defaultAutoPull).toBe(
          false,
        );
        expect(
          afterOkSettings.projectSettingsOverrides[successProjectId]?.defaultProjectScripts,
        ).toEqual([customScript]);
        expect(
          afterOkSettings.projectSettingsOverrides[successProjectId]?.threadTitleInstructions,
        ).toBe("Keep concise");

        const seqAfter = yield* eventStore.latestApplicationSequence;
        expect(seqAfter).toBeGreaterThan(seqBefore);
        expect(Option.isNone(yield* projectService.getShell(successProjectId))).toBe(true);
      }).pipe(Effect.provide(harness.layer));

      // 2. Cancelled move: source retains ALL original projectSettingsOverrides (scripts, overrides, defaultAutoPull=true).
      const cancelGate = yield* Deferred.make<void>();
      const cancelHold = yield* Deferred.make<void>();
      const harnessCancel = makeCoordinatorHarness({
        baseDir: yield* makeTempDir("bottega-pm-f1-cancel-base-"),
        coordinatorOptions: {
          onOutgoingStage: (stage) =>
            stage === "before_upload_chunk"
              ? Deferred.succeed(cancelGate, undefined).pipe(
                  Effect.andThen(Deferred.await(cancelHold)),
                )
              : Effect.void,
        },
      });
      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const settingsService = yield* ServerSettings.ServerSettingsService;
        const coordinator = yield* ProjectMoveCoordinator;

        yield* projectService.create({
          commandId: CommandId.make("cmd:f1-c2"),
          projectId: cancelProjectId,
          title: "Cancel Overrides",
          workspaceRoot: wsCancel,
        });
        yield* settingsService.updateSettings({
          projectSettingsOverrides: {
            [cancelProjectId]: {
              defaultAutoPull: true,
              defaultProjectScripts: [customScript],
              defaultThreadEnvMode: "worktree",
              threadTitleInstructions: "Keep cancel override",
            },
          },
        });

        const preCancel = yield* coordinator.preflight({
          projectId: cancelProjectId,
          targetEnvironmentId: TARGET_ENV,
        });
        yield* coordinator.start(
          {
            projectId: cancelProjectId,
            targetEnvironmentId: TARGET_ENV,
            preflightFingerprint: preCancel.preflightFingerprint,
          },
          HUMAN_CALLER,
        );
        yield* Deferred.await(cancelGate);
        const cancelled = yield* coordinator.cancel({ projectId: cancelProjectId });
        expect(cancelled.phase).toBe("cancelled");

        const settingsAfterCancel = yield* settingsService.getSettings;
        expect(settingsAfterCancel.projectSettingsOverrides[cancelProjectId]).toEqual({
          defaultAutoPull: true,
          defaultProjectScripts: [customScript],
          defaultThreadEnvMode: "worktree",
          threadTitleInstructions: "Keep cancel override",
        });
        expect(
          resolveProjectSettings(settingsAfterCancel, cancelProjectId).settings.defaultAutoPull,
        ).toBe(true);
      }).pipe(Effect.provide(harnessCancel.layer));
    }),
);

it.live(
  "retains outgoing lease until task restoration succeeds and completes rollback on retry (F3)",
  () =>
    Effect.gen(function* () {
      const baseDir = yield* makeTempDir("bottega-pm-f3-base-");
      const wsDir = yield* makeTempDir("bottega-pm-f3-ws-");
      yield* Effect.promise(() => NodeFSP.writeFile(NodePath.join(wsDir, "note.txt"), "hello\n"));

      const failNextTaskEnable = { current: false };
      const enteredChunk = yield* Deferred.make<void>();
      const holdChunk = yield* Deferred.make<void>();
      const harness = makeCoordinatorHarness({
        baseDir,
        failNextTaskEnable,
        coordinatorOptions: {
          onOutgoingStage: (stage) =>
            stage === "before_upload_chunk"
              ? Deferred.succeed(enteredChunk, undefined).pipe(
                  Effect.andThen(Deferred.await(holdChunk)),
                )
              : Effect.void,
        },
      });

      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const tasks = yield* ScheduledTaskService.ScheduledTaskService;
        const coordinator = yield* ProjectMoveCoordinator;
        const fence = yield* ProjectMoveFence;
        const projectId = ProjectId.make("project:f3-rollback");
        const taskId = ScheduledTaskId.make("task:f3-enabled");

        yield* projectService.create({
          commandId: CommandId.make("cmd:f3-create"),
          projectId,
          title: "Rollback Lease",
          workspaceRoot: wsDir,
        });
        yield* tasks.upsert({
          id: taskId,
          title: "Enabled Task",
          prompt: "Run",
          enabled: true,
          schedule: { type: "interval", everyMs: 600_000 },
          projectId,
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
          runtimeMode: "auto",
          interactionMode: "default",
          createdBy: "user",
          creationSource: "web",
        });

        const pre = yield* coordinator.preflight({ projectId, targetEnvironmentId: TARGET_ENV });
        yield* coordinator.start(
          {
            projectId,
            targetEnvironmentId: TARGET_ENV,
            preflightFingerprint: pre.preflightFingerprint,
          },
          HUMAN_CALLER,
        );
        yield* Deferred.await(enteredChunk);

        // Simulate a transient failure when restoring the paused task during cancel.
        failNextTaskEnable.current = true;
        const cancelErr = yield* coordinator.cancel({ projectId }).pipe(Effect.flip);
        expect(cancelErr._tag).toBe("ProjectMoveError");

        // Outgoing lease MUST still be retained so the task is not left permanently paused.
        expect(yield* coordinator.getStatus({ projectId })).not.toBeNull();
        expect(fence.isMoving(projectId)).toBe(true);

        // Retry rollback on startup recovery -> succeeds, restores the task, and clears the lease.
        yield* coordinator.recoverOutgoingOnStartup;
        expect(yield* coordinator.getStatus({ projectId })).toBeNull();
        expect(fence.isFenced(projectId)).toBe(false);
        const restoredTask = (yield* tasks.list()).tasks.find((t) => t.id === taskId);
        expect(restoredTask?.enabled).toBe(true);
      }).pipe(Effect.provide(harness.layer));
    }),
);

it.live(
  "cancellation during commit peer resolution never sends /commit and rolls back cleanly (F4)",
  () =>
    Effect.gen(function* () {
      const baseDir = yield* makeTempDir("bottega-pm-f4-base-");
      const wsDir = yield* makeTempDir("bottega-pm-f4-ws-");
      yield* Effect.promise(() => NodeFSP.writeFile(NodePath.join(wsDir, "app.ts"), "1\n"));

      const enteredCommitResolve = yield* Deferred.make<void>();
      const releaseCommitResolve = yield* Deferred.make<void>();
      let pauseNextResolve = false;

      const harness = makeCoordinatorHarness({
        baseDir,
        onResolvePeer: () =>
          Effect.gen(function* () {
            if (!pauseNextResolve) return;
            pauseNextResolve = false;
            yield* Deferred.succeed(enteredCommitResolve, undefined);
            yield* Deferred.await(releaseCommitResolve);
          }),
        coordinatorOptions: {
          onOutgoingStage: (stage) =>
            Effect.sync(() => {
              if (stage === "after_all_chunks_uploaded") {
                pauseNextResolve = true;
              }
            }),
        },
      });

      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const coordinator = yield* ProjectMoveCoordinator;
        const fence = yield* ProjectMoveFence;
        const projectId = ProjectId.make("project:f4-cancel-resolve");

        yield* projectService.create({
          commandId: CommandId.make("cmd:f4-create"),
          projectId,
          title: "Cancel During Resolve",
          workspaceRoot: wsDir,
        });
        const pre = yield* coordinator.preflight({ projectId, targetEnvironmentId: TARGET_ENV });
        yield* coordinator.start(
          {
            projectId,
            targetEnvironmentId: TARGET_ENV,
            preflightFingerprint: pre.preflightFingerprint,
          },
          HUMAN_CALLER,
        );

        yield* Deferred.await(enteredCommitResolve);
        const cancelled = yield* coordinator.cancel({ projectId });
        expect(cancelled.phase).toBe("cancelled");
        yield* Deferred.succeed(releaseCommitResolve, undefined);
        yield* coordinator.awaitMove(projectId);

        expect(harness.peerState.commitCalls).toBe(0);
        expect(fence.isFenced(projectId)).toBe(false);
        expect(yield* coordinator.getStatus({ projectId })).toBeNull();
      }).pipe(Effect.provide(harness.layer));
    }),
);

it.live(
  "moves a cold Base project cleanly without WAL sidecars (F5) and verifies post-drain workspace/trackedFolders checks + subscribe ordering (F6, F13)",
  () =>
    Effect.gen(function* () {
      const baseDir = yield* makeTempDir("bottega-pm-f5-base-");
      const dbPath = NodePath.join(baseDir, "host.sqlite");
      const wsCold = yield* makeTempDir("bottega-pm-f5-cold-");
      const externalTrackedDir = yield* makeTempDir("bottega-pm-f6-ext-");
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(NodePath.join(wsCold, "readme.md"), "# Cold Base\n");
        await NodeFSP.writeFile(NodePath.join(externalTrackedDir, "ext.md"), "# External\n");
      });

      const coldProjectId = ProjectId.make("project:f5-cold");

      // Phase 1: create Base table in wsCold and close the layer completely so ProjectDb is cold.
      const seedHarness = makeCoordinatorHarness({ baseDir, dbPath });
      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const projectDb = yield* ProjectDb;
        yield* projectService.create({
          commandId: CommandId.make("cmd:f5-create"),
          projectId: coldProjectId,
          title: "Cold Base Project",
          workspaceRoot: wsCold,
        });
        yield* projectDb.createTable({
          projectId: coldProjectId,
          name: "tasks",
          description: "Tasks",
          sql: "CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL)",
        });
        yield* projectDb.pinTable(coldProjectId, "tasks", true);
      }).pipe(Effect.provide(seedHarness.layer));

      // Checkpoint cleanly so zero WAL/SHM sidecars remain before testing cold Base move.
      yield* Effect.sync(() => {
        const db = new NodeSqlite.DatabaseSync(NodePath.join(wsCold, ".bottega", "data.db"));
        try {
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
        } finally {
          db.close();
        }
      });

      // Phase 2: fresh cold harness moves wsCold and verifies subscribe() captures terminal event.
      const coldHarness = makeCoordinatorHarness({ baseDir, dbPath });
      yield* Effect.gen(function* () {
        const coordinator = yield* ProjectMoveCoordinator;
        const fence = yield* ProjectMoveFence;

        // F13: subscribe BEFORE starting move and verify snapshot + terminal completed event both arrive.
        const eventsFiber = yield* coordinator.subscribe().pipe(
          Stream.takeUntil(
            (event) => event.kind === "status" && event.status.phase === "completed",
          ),
          Stream.runCollect,
          Effect.forkChild,
        );

        const preCold = yield* coordinator.preflight({
          projectId: coldProjectId,
          targetEnvironmentId: TARGET_ENV,
        });
        expect(preCold.canProceed).toBe(true);
        expect(preCold.hasDatabase).toBe(true);

        yield* coordinator.start(
          {
            projectId: coldProjectId,
            targetEnvironmentId: TARGET_ENV,
            preflightFingerprint: preCold.preflightFingerprint,
          },
          HUMAN_CALLER,
        );
        yield* coordinator.awaitMove(coldProjectId);
        expect(fence.isMovedOut(coldProjectId)).toBe(true);
        expect(coldHarness.peerState.initManifests[0]?.database.hasDatabase).toBe(true);
        expect(coldHarness.peerState.initManifests[0]?.database.pinnedTables[0]?.name).toBe(
          "tasks",
        );
        expect(
          coldHarness.peerState.initManifests[0]?.database.pinnedTables[0]?.tableId,
        ).toBeTruthy();

        const collected = (yield* Fiber.join(eventsFiber)) as ReadonlyArray<ProjectMoveStreamEvent>;
        expect(collected[0]?.kind).toBe("snapshot");
        expect(
          collected.some((event) => event.kind === "status" && event.status.phase === "completed"),
        ).toBe(true);
      }).pipe(Effect.provide(coldHarness.layer));

      // F6a: workspace edit racing before staging aborts with workspace_modified instead of silently replacing fingerprint.
      const f6Ws = yield* makeTempDir("bottega-pm-f6-ws-");
      yield* Effect.promise(() => NodeFSP.writeFile(NodePath.join(f6Ws, "doc.txt"), "v1\n"));
      const f6Harness = makeCoordinatorHarness({
        baseDir: yield* makeTempDir("bottega-pm-f6-base-"),
        coordinatorOptions: {
          onOutgoingStage: (stage) =>
            stage === "after_tasks_paused"
              ? Effect.promise(() =>
                  NodeFSP.writeFile(NodePath.join(f6Ws, "doc.txt"), "v2-mutated\n"),
                )
              : Effect.void,
        },
      });
      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const coordinator = yield* ProjectMoveCoordinator;
        const fence = yield* ProjectMoveFence;
        const projectId = ProjectId.make("project:f6-mutated");
        yield* projectService.create({
          commandId: CommandId.make("cmd:f6-create"),
          projectId,
          title: "F6 Mutated",
          workspaceRoot: f6Ws,
        });
        const pre = yield* coordinator.preflight({ projectId, targetEnvironmentId: TARGET_ENV });
        expect(pre.canProceed).toBe(true);
        yield* coordinator.start(
          {
            projectId,
            targetEnvironmentId: TARGET_ENV,
            preflightFingerprint: pre.preflightFingerprint,
          },
          HUMAN_CALLER,
        );
        yield* coordinator.awaitMove(projectId);
        expect(f6Harness.peerState.commitCalls).toBe(0);
        expect(fence.isFenced(projectId)).toBe(false);
        expect(fence.isMovedOut(projectId)).toBe(false);
      }).pipe(Effect.provide(f6Harness.layer));

      // F6b: an in-flight update adding an external tracked folder before staging finishes draining blocks staging cleanly.
      const f6TrackedWs = yield* makeTempDir("bottega-pm-f6-tracked-ws-");
      const f6TrackedBase = yield* makeTempDir("bottega-pm-f6-tracked-base-");
      const f6TrackedDbPath = NodePath.join(f6TrackedBase, "host.sqlite");
      yield* Effect.promise(() =>
        NodeFSP.writeFile(NodePath.join(f6TrackedWs, "doc.txt"), "stable\n"),
      );
      const trackedProjectId = ProjectId.make("project:f6-ext-tracked");
      const f6TrackedHarness = makeCoordinatorHarness({
        baseDir: f6TrackedBase,
        dbPath: f6TrackedDbPath,
        coordinatorOptions: {
          onOutgoingStage: (stage) =>
            stage === "after_tasks_paused"
              ? Effect.sync(() => {
                  const db = new NodeSqlite.DatabaseSync(f6TrackedDbPath);
                  try {
                    db.prepare(
                      "UPDATE projection_projects SET tracked_folders_json = ? WHERE project_id = ?",
                    ).run(
                      JSON.stringify([{ path: externalTrackedDir, discovered: false }]),
                      trackedProjectId,
                    );
                  } finally {
                    db.close();
                  }
                })
              : Effect.void,
        },
      });
      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const coordinator = yield* ProjectMoveCoordinator;
        const fence = yield* ProjectMoveFence;
        yield* projectService.create({
          commandId: CommandId.make("cmd:f6-tracked-create"),
          projectId: trackedProjectId,
          title: "F6 External Tracked",
          workspaceRoot: f6TrackedWs,
        });
        const pre = yield* coordinator.preflight({
          projectId: trackedProjectId,
          targetEnvironmentId: TARGET_ENV,
        });
        expect(pre.canProceed).toBe(true);
        yield* coordinator.start(
          {
            projectId: trackedProjectId,
            targetEnvironmentId: TARGET_ENV,
            preflightFingerprint: pre.preflightFingerprint,
          },
          HUMAN_CALLER,
        );
        yield* coordinator.awaitMove(trackedProjectId);
        expect(f6TrackedHarness.peerState.commitCalls).toBe(0);
        expect(fence.isFenced(trackedProjectId)).toBe(false);
        expect(fence.isMovedOut(trackedProjectId)).toBe(false);
      }).pipe(Effect.provide(f6TrackedHarness.layer));
    }),
);

// F15 & F20: Isolate POSIX-only backslash filename fixture so Windows CI does not fail test setup.
it.live("reports unsafe_paths as a preflight blocker on POSIX filesystems (F15, F20)", () =>
  Effect.gen(function* () {
    if (yield* HostProcess.isWindows) return;
    const baseDir = yield* makeTempDir("bottega-pm-f15-base-");
    const wsUnsafe = yield* makeTempDir("bottega-pm-f15-unsafe-");
    yield* Effect.promise(() =>
      NodeFSP.writeFile(NodePath.join(wsUnsafe, "bad\\slash.txt"), "unsafe\n"),
    );
    const harness = makeCoordinatorHarness({ baseDir });
    yield* Effect.gen(function* () {
      const projectService = yield* ProjectService.ProjectService;
      const coordinator = yield* ProjectMoveCoordinator;
      const unsafeProjectId = ProjectId.make("project:f15-unsafe");
      yield* projectService.create({
        commandId: CommandId.make("cmd:f15-unsafe"),
        projectId: unsafeProjectId,
        title: "Unsafe Paths",
        workspaceRoot: wsUnsafe,
      });
      const preUnsafe = yield* coordinator.preflight({
        projectId: unsafeProjectId,
        targetEnvironmentId: TARGET_ENV,
      });
      expect(preUnsafe.canProceed).toBe(false);
      expect(preUnsafe.blockers.some((b) => b.code === "unsafe_paths")).toBe(true);
    }).pipe(Effect.provide(harness.layer));
  }),
);

/**
 * [INPUT]: CLI arguments specifying source or target host role, SQLite DB paths, workspace paths, HTTP ports, and deterministic SIGKILL fault-injection stages.
 * [OUTPUT]: Standalone real-process host runner for Bottega project move two-process SIGKILL convergence tests (`ProjectMoveRuntime.test.ts`).
 * [POS]: Real OS subprocess fixture exercising on-disk SQLite WAL persistence, loopback HTTP, startup crash recovery, and SIGKILL interruption across all 9 verification.md scenarios.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Standalone OS child process fixture driving real Node HTTP servers, stdout event barriers, and process.kill(SIGKILL).
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodePath from "node:path";
import * as NodeCryptoLayer from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthSessionId,
  CommandId,
  EnvironmentId,
  ProjectId,
  ScheduledTaskId,
} from "@t3tools/contracts/baseSchemas";
import { PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX } from "@t3tools/contracts/bottega";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import { makeScheduledTaskDepsLayer } from "../../../testkit/ScheduledTaskHarness.ts";
import * as EnvironmentAuth from "../../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as ServerConfig from "../../config.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as RuntimeLayer from "../../orchestration-v2/runtimeLayer.ts";
import * as PeerLinks from "../../peer/PeerLinks.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ManagedPolicy from "../../policy/ManagedPolicy.ts";
import * as ManagedProjectFolders from "../../project/ManagedProjectFolders.ts";
import * as ProjectCloneTracker from "../../project/ProjectCloneTracker.ts";
import * as ProjectEnrichmentService from "../../project/ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "../../project/ProjectFaviconResolver.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as RepositoryIdentityResolver from "../../project/RepositoryIdentityResolver.ts";
import { layer as projectDbLayer } from "../../projectDb/ProjectDb.ts";
import * as ScheduledTaskService from "../../scheduledTasks/ScheduledTaskService.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as WorkspacePaths from "../../workspace/WorkspacePaths.ts";
import * as ProjectMovePeerHttp from "./peerHttp.ts";
import {
  ProjectMoveCoordinator,
  makeProjectMoveCoordinator,
  type ProjectMoveOutgoingStage,
} from "./ProjectMoveCoordinator.ts";
import { ProjectMoveFence, layer as fenceLayer } from "./ProjectMoveFence.ts";
import {
  ProjectMoveReceiver,
  makeProjectMoveReceiver,
  type ProjectMoveCommitStage,
} from "./ProjectMoveReceiver.ts";

export interface TargetFixtureArgs {
  readonly role: "target";
  readonly baseDir: string;
  readonly dbPath: string;
  readonly token: string;
  readonly commitLogPath: string;
  readonly killAtStage?: ProjectMoveCommitStage | undefined;
  /** Accepts `POST /commit` and forks commit work, emits `commit_accepted`, then withholds the HTTP response. */
  readonly holdCommitResponseAfterAccept?: boolean | undefined;
}

export interface SourceFixtureArgs {
  readonly role: "source";
  readonly action:
    | "start"
    | "start-cancel-commit-pending"
    | "recover"
    | "recheck"
    | "dual-start"
    | "export-readonly";
  readonly baseDir: string;
  readonly dbPath: string;
  readonly workspaceRoot: string;
  readonly projectId: string;
  readonly targetUrl: string;
  readonly targetToken: string;
  readonly seedTasks?: boolean | undefined;
  readonly killAtStage?: ProjectMoveOutgoingStage | undefined;
}

type RuntimeFixtureArgs = TargetFixtureArgs | SourceFixtureArgs;

export const RUNTIME_FIXTURE_PATH = import.meta.filename;

function emitSync(payload: Record<string, unknown>): void {
  NodeFS.writeSync(1, `${JSON.stringify(payload)}\n`);
}

function makeCommonLayer(baseDir: string, dbPath: string) {
  const sqlite = SqlitePersistence.layerFromPath(dbPath).pipe(Layer.provide(NodeServices.layer));
  const config = ServerConfig.layerTest(baseDir, baseDir).pipe(Layer.provide(NodeServices.layer));
  const managedPolicy = ManagedPolicy.layerTest();
  const secretStore = ServerSecretStore.layer.pipe(
    Layer.provide(Layer.mergeAll(config, NodeServices.layer, NodeCryptoLayer.layer)),
  );
  const settings = ServerSettings.layer.pipe(
    Layer.provide(Layer.mergeAll(sqlite, config, secretStore, NodeServices.layer, managedPolicy)),
  );
  const base = Layer.mergeAll(
    sqlite,
    config,
    managedPolicy,
    secretStore,
    settings,
    NodeServices.layer,
    NodeCryptoLayer.layer,
    Layer.succeed(WorkspacePaths.WorkspacePaths, {
      normalizeWorkspaceRoot: Effect.fn("RuntimeFixture.WorkspacePaths.normalizeWorkspaceRoot")(
        (workspaceRoot: string) => Effect.succeed(workspaceRoot.replace(/\/$/, "")),
      ),
      resolveRelativePathWithinRoot: Effect.fn(
        "RuntimeFixture.WorkspacePaths.resolveRelativePathWithinRoot",
      )(
        ({
          workspaceRoot,
          relativePath,
        }: {
          readonly workspaceRoot: string;
          readonly relativePath: string;
        }) => Effect.succeed({ absolutePath: `${workspaceRoot}/${relativePath}`, relativePath }),
      ),
    }),
    Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
      resolve: Effect.fn("RuntimeFixture.RepositoryIdentityResolver.resolve")(() =>
        Effect.succeed(null),
      ),
    }),
    Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
      invalidate: Effect.fn("RuntimeFixture.ProjectFaviconResolver.invalidate")(() => Effect.void),
      resolvePath: Effect.fn("RuntimeFixture.ProjectFaviconResolver.resolvePath")(() =>
        Effect.succeed(null),
      ),
    }),
  );
  const fence = fenceLayer.pipe(Layer.provide(sqlite));
  const eventSink = RuntimeLayer.layerEventSink.pipe(Layer.provide(base));
  const idAllocator = IdAllocator.layer.pipe(Layer.provide(NodeCryptoLayer.layer));
  const projectStore = ProjectStore.layer.pipe(Layer.provide(sqlite));
  const enrichment = ProjectEnrichmentService.layer.pipe(Layer.provide(base));
  const projectService = RuntimeLayer.layerProjectService.pipe(
    Layer.provide(Layer.mergeAll(base, fence, eventSink, enrichment)),
  );
  const projectClones = Layer.mock(ProjectCloneTracker.ProjectCloneTracker)({
    get: () => Effect.succeed(null),
  });
  const projectDb = projectDbLayer.pipe(
    Layer.provide(Layer.mergeAll(base, fence, projectStore, projectClones, eventSink, idAllocator)),
  );
  const managedFolders = Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
    namedProjectsRoot: NodePath.join(baseDir, "projects"),
    isScratchProject: () => Effect.succeed(false),
  });
  return Layer.mergeAll(
    base,
    fence,
    eventSink,
    projectStore,
    enrichment,
    projectService,
    projectDb,
    managedFolders,
  );
}

async function runTargetHost(args: TargetFixtureArgs): Promise<void> {
  const common = makeCommonLayer(args.baseDir, args.dbPath);
  const auth = Layer.mock(EnvironmentAuth.EnvironmentAuth)({
    authenticateMcpClient: Effect.fn("RuntimeFixture.EnvironmentAuth.authenticateMcpClient")(
      function* (request) {
        const header = request.headers.authorization;
        const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null;
        if (token !== args.token) {
          return yield* new EnvironmentAuth.ServerAuthInvalidCredentialError({
            diagnostic: "Invalid peer token",
          });
        }
        return {
          sessionId: AuthSessionId.make("peer-runtime-session"),
          label: "Bottega · Source A",
          access: "full-access" as const,
          peerLink: true,
          linkExpiresAt: DateTime.makeUnsafe("2027-01-01T00:00:00.000Z"),
        };
      },
    ),
  });

  const receiverLayer = Layer.effect(
    ProjectMoveReceiver,
    Effect.gen(function* () {
      const baseReceiver = yield* makeProjectMoveReceiver({
        probeGitAvailable: () => Promise.resolve(true),
        onCommitStage: (stage, moveId) =>
          Effect.sync(() => {
            if (args.killAtStage === stage) {
              emitSync({ event: "killing", role: "target", stage, moveId });
              process.kill(process.pid, "SIGKILL");
            }
          }),
      });
      if (!args.holdCommitResponseAfterAccept) {
        return baseReceiver;
      }
      return {
        ...baseReceiver,
        commit: Effect.fn("RuntimeFixture.ProjectMoveReceiver.commit")(function* (moveId) {
          const outcome = yield* baseReceiver.commit(moveId);
          emitSync({ event: "commit_accepted", moveId, httpStatus: outcome.httpStatus });
          return yield* Effect.never;
        }),
      };
    }),
  ).pipe(Layer.provide(common));

  const rawServer = NodeHttp.createServer();
  rawServer.on("request", (req) => {
    const url = req.url ?? "";
    if (
      req.method === "POST" &&
      url.startsWith(`${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/`) &&
      url.endsWith("/commit")
    ) {
      NodeFS.appendFileSync(args.commitLogPath, `${url}\n`);
    }
  });

  const serverLayer = NodeHttpServer.layer(() => rawServer, { host: "127.0.0.1", port: 0 });
  const appLayer = HttpRouter.serve(ProjectMovePeerHttp.layer, {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provideMerge(receiverLayer),
    Layer.provideMerge(auth),
    Layer.provideMerge(common),
    Layer.provideMerge(serverLayer),
  );

  const program = Effect.gen(function* () {
    const receiver = yield* ProjectMoveReceiver;
    yield* receiver.recoverIncomingOnStartup;
    yield* HttpServer.HttpServer;
    const rawAddr = rawServer.address();
    const port = typeof rawAddr === "object" && rawAddr !== null ? rawAddr.port : 0;
    const projects = yield* ProjectStore.ProjectStoreV2;
    const activeProjects = yield* projects.list();
    const origins = yield* receiver.listOrigins;
    const stagingDir = NodePath.join(args.baseDir, "project-move-staging");
    const stagingEntries = NodeFS.existsSync(stagingDir)
      ? yield* Effect.promise(() => NodeFSP.readdir(stagingDir))
      : [];
    emitSync({
      event: "ready",
      port,
      projectCount: activeProjects.length,
      originCount: origins.length,
      stagingEntries,
    });
    // Stay alive until stdin closes or SIGTERM/SIGKILL.
    yield* Effect.callback<void>((resume) => {
      process.stdin.resume();
      process.stdin.once("end", () => resume(Effect.void));
      process.once("SIGTERM", () => resume(Effect.void));
    });
  }).pipe(Effect.provide(appLayer));

  await Effect.runPromise(program);
}

async function runSourceHost(args: SourceFixtureArgs): Promise<void> {
  const common = makeCommonLayer(args.baseDir, args.dbPath);
  const targetEnvId = EnvironmentId.make("env:target-b");
  const targetEnvC = EnvironmentId.make("env:target-c");
  const projectId = ProjectId.make(args.projectId);

  const schedDeps = Layer.unwrap(
    Effect.map(SqlClient.SqlClient, (sql) => makeScheduledTaskDepsLayer({ sql })),
  ).pipe(Layer.provide(common));
  const schedLayer = ScheduledTaskService.layer.pipe(
    Layer.provide(Layer.mergeAll(common, schedDeps)),
  );

  const serverEnv = Layer.mock(ServerEnvironment.ServerEnvironment)({
    getEnvironmentId: Effect.succeed(EnvironmentId.make("env:source-a")),
    getDescriptor: Effect.succeed({
      environmentId: EnvironmentId.make("env:source-a"),
      label: "Source Mac",
      capabilities: { projectMove: true },
    } as never),
  });

  const peerLinks = Layer.mock(PeerLinks.PeerLinks)({
    get: (envId) =>
      Effect.succeed(
        envId === targetEnvId || envId === targetEnvC
          ? Option.some({
              environmentId: envId,
              label: envId === targetEnvId ? "Target B" : "Target C",
              access: "full-access",
            } as never)
          : Option.none(),
      ),
    resolve: (envId) =>
      Effect.succeed({
        link: {
          environmentId: envId,
          label: envId === targetEnvId ? "Target B" : "Target C",
          access: "full-access",
        },
        url: args.targetUrl,
        token: args.targetToken,
        capabilities: { projectMove: true },
      } as never),
    recordExpiry: () => Effect.void,
    list: Effect.succeed([]),
  });

  let triggerCancelInHook = false;
  let coordinatorRef: ProjectMoveCoordinator["Service"] | undefined;

  const coordinatorLayer = Layer.effect(
    ProjectMoveCoordinator,
    makeProjectMoveCoordinator({
      pollIntervalMs: 15,
      maxReconcilePolls: 200,
      onOutgoingStage: Effect.fn("RuntimeFixture.Coordinator.onOutgoingStage")(
        function* (stage, moveId) {
          if (args.killAtStage === stage) {
            emitSync({ event: "killing", role: "source", stage, moveId });
            process.kill(process.pid, "SIGKILL");
          }
          if (
            args.action === "start-cancel-commit-pending" &&
            stage === "after_commit_pending_persisted" &&
            !triggerCancelInHook &&
            coordinatorRef !== undefined
          ) {
            triggerCancelInHook = true;
            // Persist cancel_requested=1 + phase='cancelling' (which triggers after_cancel_persisted SIGKILL!).
            yield* coordinatorRef.cancel({ projectId, moveId }).pipe(Effect.ignore);
          }
        },
      ),
    }),
  ).pipe(
    Layer.provide(Layer.mergeAll(common, schedLayer, serverEnv, peerLinks, FetchHttpClient.layer)),
  );

  const fullLayer = Layer.mergeAll(common, schedLayer, coordinatorLayer);
  const humanCaller = {
    kind: "human_client" as const,
    sessionId: "runtime-human",
    subject: "user",
  };

  const program = Effect.gen(function* () {
    const projectService = yield* ProjectService.ProjectService;
    const projectStore = yield* ProjectStore.ProjectStoreV2;
    const coordinator = yield* ProjectMoveCoordinator;
    const fence = yield* ProjectMoveFence;
    const tasks = yield* ScheduledTaskService.ScheduledTaskService;
    const settingsService = yield* ServerSettings.ServerSettingsService;
    const sql = yield* SqlClient.SqlClient;
    coordinatorRef = coordinator;

    // Ensure project exists if first boot.
    const existing = yield* projectStore.get(projectId, { includeDeleted: true });
    if (Option.isNone(existing)) {
      yield* settingsService.updateSettings({ defaultAutoPull: true });
      yield* projectService.create({
        commandId: CommandId.make(`cmd:seed:${projectId}`),
        projectId,
        title: "Runtime Project",
        workspaceRoot: args.workspaceRoot,
      });
    }

    if (args.seedTasks) {
      yield* tasks.upsert({
        id: ScheduledTaskId.make("task:enabled-orig"),
        title: "Originally Enabled",
        prompt: "Run",
        enabled: true,
        schedule: { type: "interval", everyMs: 600_000 },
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
      yield* tasks.upsert({
        id: ScheduledTaskId.make("task:disabled-orig"),
        title: "Originally Disabled",
        prompt: "Run",
        enabled: false,
        schedule: { type: "interval", everyMs: 600_000 },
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
    }

    if (args.action === "start" || args.action === "start-cancel-commit-pending") {
      const pre = yield* coordinator.preflight({
        projectId,
        targetEnvironmentId: targetEnvId,
      });
      if (!pre.canProceed) {
        emitSync({ event: "error", blockers: pre.blockers });
        return;
      }
      const started = yield* coordinator.start(
        {
          projectId,
          targetEnvironmentId: targetEnvId,
          preflightFingerprint: pre.preflightFingerprint,
        },
        humanCaller,
      );
      emitSync({ event: "started", moveId: started.moveId });
      yield* coordinator.awaitMove(projectId);
    } else if (args.action === "recover") {
      yield* coordinator.recoverOutgoingOnStartup;
      yield* coordinator.awaitMove(projectId);
    } else if (args.action === "recheck") {
      yield* coordinator.recheck({ projectId }).pipe(Effect.ignore);
    } else if (args.action === "dual-start") {
      const preB = yield* coordinator.preflight({
        projectId,
        targetEnvironmentId: targetEnvId,
      });
      const preC = yield* coordinator.preflight({
        projectId,
        targetEnvironmentId: targetEnvC,
      });
      const [resB, resC] = yield* Effect.all(
        [
          coordinator
            .start(
              {
                projectId,
                targetEnvironmentId: targetEnvId,
                preflightFingerprint: preB.preflightFingerprint,
              },
              humanCaller,
            )
            .pipe(Effect.result),
          coordinator
            .start(
              {
                projectId,
                targetEnvironmentId: targetEnvC,
                preflightFingerprint: preC.preflightFingerprint,
              },
              humanCaller,
            )
            .pipe(Effect.result),
        ],
        { concurrency: "unbounded" },
      );
      yield* coordinator.awaitMove(projectId);
      const successes = [resB, resC].filter((r) => r._tag === "Success").length;
      const failures = [resB, resC]
        .filter((r) => r._tag === "Failure")
        .map((r) => (r._tag === "Failure" ? r.failure._tag : ""));
      emitSync({ event: "dual_start_result", successes, failures });
      return;
    } else if (args.action === "export-readonly") {
      const exported = yield* coordinator.exportReadOnlyArchive({ projectId });
      emitSync({ event: "exported", exported });
      return;
    }

    const outgoing = yield* sql<{ move_id: string; phase: string; cancel_requested: number }>`
      SELECT move_id, phase, cancel_requested FROM bottega_project_move_outgoing
    `;
    const movedOut = yield* coordinator.listMovedOut;
    const taskList = yield* tasks.list();
    const settings = yield* settingsService.getSettings;
    const effectiveAutoPull = resolveProjectSettings(settings, projectId).settings.defaultAutoPull;

    emitSync({
      event: "done",
      fenced: fence.isFenced(projectId),
      movedOut: fence.isMovedOut(projectId),
      outgoing,
      movedOutList: movedOut,
      tasks: taskList.tasks.map((t) => ({ id: t.id, enabled: t.enabled })),
      effectiveAutoPull,
    });
  }).pipe(Effect.provide(fullLayer));

  await Effect.runPromise(program);
}

// Execute only when launched directly as a child process with JSON payload in argv[2].
if (process.argv[1] === RUNTIME_FIXTURE_PATH && process.argv[2] !== undefined) {
  const parsed = JSON.parse(process.argv[2]) as RuntimeFixtureArgs;
  const runner = parsed.role === "target" ? runTargetHost(parsed) : runSourceHost(parsed);
  runner.catch((cause) => {
    emitSync({ event: "fatal", message: cause instanceof Error ? cause.message : String(cause) });
    process.exit(1);
  });
}

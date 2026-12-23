/**
 * [INPUT]: `ProjectMoveToolkit`, `ProjectMoveHandlers`, `ProjectMoveCoordinator`, `Orchestrator`, `ThreadManagementService`, and mock target Peer HTTP.
 * [OUTPUT]: Tests `bottega_project_move_propose` tool exposure, plan/scratch/outside-client refusals, `project_move_request` TurnItem emission, `waiting_turn_end` acceptance, user-message auto-expiration via Orchestrator, and turn-end fingerprint recheck settlement.
 * [POS]: Unit and integration tests for the agent project-move proposal MCP tool and waiting lifecycle.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates isolated temporary project directories to test workspace fingerprint recheck at turn end.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  ProviderThreadId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_PROJECT_MOVE_TOOLS,
  PROJECT_MOVE_CHUNK_BYTES,
  ProjectMoveId,
} from "@t3tools/contracts/bottega";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";
import {
  makeProviderThread,
  makeRun,
  makeThread,
} from "../../../../testkit/PersistenceFixtures.ts";
import { makeScheduledTaskDepsLayer } from "../../../../testkit/ScheduledTaskHarness.ts";
import {
  ProjectMoveCoordinator,
  makeProjectMoveCoordinator,
} from "../../../bottega/projectMove/ProjectMoveCoordinator.ts";
import {
  ProjectMoveFence,
  layer as fenceLayer,
} from "../../../bottega/projectMove/ProjectMoveFence.ts";
import { makeProjectMoveWsHandlers } from "../../../bottega/projectMove/wsHandlers.ts";
import * as ServerConfig from "../../../config.ts";
import * as ServerEnvironment from "../../../environment/ServerEnvironment.ts";
import * as EventSink from "../../../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../../../orchestration-v2/Orchestrator.ts";
import * as ProjectStore from "../../../orchestration-v2/ProjectStore.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as PeerLinks from "../../../peer/PeerLinks.ts";
import * as ManagedProjectFolders from "../../../project/ManagedProjectFolders.ts";
import * as ProjectCloneTracker from "../../../project/ProjectCloneTracker.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import { layer as projectDbLayer } from "../../../projectDb/ProjectDb.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import { layerInProcessMcpServer, toolkitRegistration } from "../../McpHttpServer.ts";
import {
  hiddenFromOutsideClients,
  McpInvocationContext,
  type McpInvocationScope,
} from "../../McpInvocationContext.ts";
import * as ProjectMoveHandlers from "./handlers.ts";
import { ProjectMoveToolkit } from "./tools.ts";

const makeTempDir = (prefix: string) =>
  Effect.acquireRelease(
    Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix))),
    (dir) =>
      Effect.promise(() =>
        NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
      ),
  );

const targetEnvId = EnvironmentId.make("env:target-b");
const providerInstanceId = ProviderInstanceId.make("codex");
const humanCaller = {
  kind: "human_client" as const,
  sessionId: "human-1",
  subject: "user",
};

const makeMockPeerHttpClient = (options?: {
  readonly onCapabilities?: () => Effect.Effect<void>;
}): HttpClient.HttpClient =>
  HttpClient.make((request) =>
    Effect.gen(function* () {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/capabilities")) {
        if (options?.onCapabilities !== undefined) {
          yield* options.onCapabilities();
        }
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
        const moveId = "pm_mock";
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ moveId, state: "receiving", receivedChunks: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.pathname.includes("/chunks/")) {
        const moveId = url.pathname.split("/").at(-3) ?? "pm_mock";
        const idx = Number(url.pathname.split("/").at(-1) ?? 0);
        const sha = request.headers["x-chunk-sha256"] ?? "0".repeat(64);
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ moveId, index: idx, sha256: sha, sizeBytes: 1 }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.pathname.endsWith("/commit")) {
        const moveId = url.pathname.split("/").at(-2) ?? "pm_mock";
        return HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({
              moveId,
              state: "committed",
              targetProjectId: "project:b-imported",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return HttpClientResponse.fromWeb(
        request,
        new Response(JSON.stringify({ state: "not_found" }), { status: 200 }),
      );
    }),
  );

const makeProposalTestLayer = (
  baseDir: string,
  options?: {
    readonly scratchProjectId?: ProjectId;
    readonly onCapabilities?: () => Effect.Effect<void>;
  },
) => {
  const deps = makeScheduledTaskDepsLayer();
  const config = ServerConfig.layerTest(baseDir, baseDir).pipe(Layer.provide(NodeServices.layer));
  const settings = ServerSettings.layerTest({});
  const fence = fenceLayer.pipe(Layer.provide(deps));
  const projectStore = ProjectStore.layer.pipe(Layer.provide(deps));
  const idAllocator = IdAllocator.layer.pipe(Layer.provide(NodeCrypto.layer));
  const projectClones = Layer.succeed(ProjectCloneTracker.ProjectCloneTracker, {
    get: () => Effect.succeed(null),
  } as never);
  const projectDb = projectDbLayer.pipe(
    Layer.provide(
      Layer.mergeAll(
        deps,
        config,
        fence,
        projectStore,
        projectClones,
        idAllocator,
        NodeServices.layer,
      ),
    ),
  );
  const managedFolders = Layer.succeed(ManagedProjectFolders.ManagedProjectFolders, {
    namedProjectsRoot: NodePath.join(baseDir, "projects"),
    isScratchProject: (id: ProjectId) => Effect.succeed(id === options?.scratchProjectId),
  } as never);
  const serverEnv = Layer.succeed(ServerEnvironment.ServerEnvironment, {
    getEnvironmentId: Effect.succeed(EnvironmentId.make("env:source-a")),
    getDescriptor: Effect.succeed({
      environmentId: EnvironmentId.make("env:source-a"),
      label: "Source Mac",
      capabilities: { projectMove: true },
    } as never),
  } as never);
  const peerLinks = Layer.succeed(PeerLinks.PeerLinks, {
    get: (envId: EnvironmentId) =>
      Effect.succeed(
        envId === targetEnvId
          ? Option.some({
              environmentId: targetEnvId,
              label: "Office Mac",
              access: "full-access",
            } as never)
          : Option.none(),
      ),
    resolve: () =>
      Effect.succeed({
        link: { environmentId: targetEnvId, label: "Office Mac", access: "full-access" },
        url: "http://office-mac.local",
        token: "tok",
        capabilities: { projectMove: true },
      } as never),
    recordExpiry: () => Effect.void,
    list: Effect.succeed([
      { environmentId: targetEnvId, label: "Office Mac", access: "full-access" } as never,
    ]),
  } as never);

  const coordinator = Layer.effect(
    ProjectMoveCoordinator,
    makeProjectMoveCoordinator({ pollIntervalMs: 10, maxReconcilePolls: 20 }),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        deps,
        config,
        settings,
        fence,
        projectStore,
        projectDb,
        managedFolders,
        serverEnv,
        peerLinks,
        NodeServices.layer,
        Layer.succeed(
          HttpClient.HttpClient,
          makeMockPeerHttpClient(
            options?.onCapabilities === undefined
              ? undefined
              : { onCapabilities: options.onCapabilities },
          ),
        ),
      ),
    ),
  );

  const mcp = toolkitRegistration(ProjectMoveToolkit, ProjectMoveHandlers.layer).pipe(
    Layer.provideMerge(layerInProcessMcpServer),
    Layer.provide(Layer.mergeAll(deps, coordinator, NodeCrypto.layer)),
  );

  return Layer.mergeAll(deps, config, settings, fence, coordinator, mcp, NodeServices.layer);
};

const mcpClient = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "project-move-test", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "project-move-test", version: "1" },
  },
  getClient: Effect.die("No transport needed"),
});

it.live(
  "exposes only bottega_project_move_propose, rejects plan/scratch/outside callers, and runs waiting_turn_end -> user message expiration + turn-end fingerprint recheck",
  () =>
    Effect.gen(function* () {
      const baseDir = yield* makeTempDir("bottega-pm-mcp-base-");
      const wsDir = yield* makeTempDir("bottega-pm-mcp-ws-");
      yield* Effect.promise(() =>
        NodeFSP.writeFile(NodePath.join(wsDir, "app.ts"), "export const x = 1;\n"),
      );

      const scratchId = ProjectId.make("project:scratch");
      const testLayer = makeProposalTestLayer(baseDir, { scratchProjectId: scratchId });

      yield* Effect.gen(function* () {
        const mcp = yield* McpServer.McpServer;
        const projects = yield* ProjectService.ProjectService;
        const eventSink = yield* EventSink.EventSinkV2;
        const threads = yield* ThreadManagementService.ThreadManagementService;
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const coordinator = yield* ProjectMoveCoordinator;
        const fence = yield* ProjectMoveFence;

        // 1. Only 1 tool registered and hidden from outside clients.
        expect(mcp.tools.map((entry) => entry.tool.name)).toEqual([
          BOTTEGA_PROJECT_MOVE_TOOLS.propose,
        ]);
        const registeredTool = mcp.tools[0]!;
        expect(registeredTool.annotations.mapUnsafe.get(McpSchema.EnabledWhen.key)).toBe(
          hiddenFromOutsideClients,
        );

        const project = yield* projects.create({
          commandId: CommandId.make("cmd:pm-mcp-proj"),
          projectId: ProjectId.make("project:pm-mcp-1"),
          title: "Proposal App",
          workspaceRoot: wsDir,
        });

        const seedActiveThread = (
          threadId: ThreadId,
          projectId: ProjectId,
          runId: RunId,
          interactionMode: "default" | "plan" = "default",
        ) =>
          Effect.gen(function* () {
            const now = DateTime.makeUnsafe("2026-12-21T00:00:00.000Z");
            const nodeId = NodeId.make(`node:${runId}`);
            const providerThreadId = ProviderThreadId.make(`pt:${threadId}`);
            yield* eventSink.write({
              events: [
                {
                  id: EventId.make(`evt:t:${threadId}`),
                  type: "thread.created",
                  threadId,
                  occurredAt: now,
                  payload: makeThread(threadId, now, {
                    projectId,
                    interactionMode,
                    providerInstanceId,
                    activeProviderThreadId: providerThreadId,
                  }),
                },
                {
                  id: EventId.make(`evt:pt:${threadId}`),
                  type: "provider-thread.updated",
                  threadId,
                  occurredAt: now,
                  payload: makeProviderThread(threadId, providerThreadId, now, {
                    providerInstanceId,
                    status: "active",
                  }),
                },
                {
                  id: EventId.make(`evt:r:${runId}`),
                  type: "run.created",
                  threadId,
                  runId,
                  occurredAt: now,
                  payload: makeRun(threadId, runId, now, {
                    ordinal: 1,
                    status: "running",
                    providerInstanceId,
                    providerThreadId,
                    rootNodeId: nodeId,
                  }),
                },
              ],
            });
          });

        const callPropose = (
          scope: McpInvocationScope,
          args: { targetEnvironmentId?: EnvironmentId; reason?: string },
        ) =>
          mcp
            .callTool({
              name: BOTTEGA_PROJECT_MOVE_TOOLS.propose,
              arguments: args,
            })
            .pipe(
              Effect.provideService(McpInvocationContext, scope),
              Effect.provideService(McpSchema.McpServerClient, mcpClient),
            );

        // 2. Plan mode thread is refused.
        const planThread = ThreadId.make("thread:plan-1");
        yield* seedActiveThread(planThread, project.id, RunId.make("run:plan-1"), "plan");
        const planRes = yield* callPropose(
          {
            environmentId: EnvironmentId.make("env:source-a"),
            requestNamespace: "test",
            thread: {
              threadId: planThread,
              providerSessionId: "ps:plan",
              providerInstanceId,
            },
            client: undefined,
            capabilities: new Set(["orchestration"]),
            issuedAt: 0,
          },
          { targetEnvironmentId: targetEnvId },
        );
        expect(planRes.isError).toBe(true);

        // 3. Scratch project is refused.
        const scratchThread = ThreadId.make("thread:scratch-1");
        yield* seedActiveThread(scratchThread, scratchId, RunId.make("run:scratch-1"));
        const scratchRes = yield* callPropose(
          {
            environmentId: EnvironmentId.make("env:source-a"),
            requestNamespace: "test",
            thread: {
              threadId: scratchThread,
              providerSessionId: "ps:scratch",
              providerInstanceId,
            },
            client: undefined,
            capabilities: new Set(["orchestration"]),
            issuedAt: 0,
          },
          { targetEnvironmentId: targetEnvId },
        );
        expect(scratchRes.isError).toBe(true);

        // 4. Outside MCP client cannot even see/call the tool (hiddenFromOutsideClients -> InvalidParams).
        const outsideErr = yield* callPropose(
          {
            environmentId: EnvironmentId.make("env:source-a"),
            requestNamespace: "test",
            thread: undefined,
            client: {
              sessionId: "outside-1",
              label: "External CLI",
              access: "full-access",
            },
            capabilities: new Set(["orchestration"]),
            issuedAt: 0,
          },
          { targetEnvironmentId: targetEnvId },
        ).pipe(Effect.flip);
        expect(outsideErr.code).toBe(-32602);

        // Complete the plan & scratch active runs so project has no other active runs.
        const finishRun = (threadId: ThreadId, runId: RunId, suffix: string) =>
          Effect.gen(function* () {
            const now = DateTime.makeUnsafe("2026-12-21T00:01:00.000Z");
            const records = yield* threads.getThreadRecords(threadId, ["runs"], {
              messageRoles: [],
            });
            const run = records.runs.find((r) => r.id === runId)!;
            yield* eventSink.write({
              events: [
                {
                  id: EventId.make(`evt:done:${runId}:${suffix}`),
                  type: "run.updated",
                  threadId,
                  runId,
                  occurredAt: now,
                  payload: { ...run, status: "completed", completedAt: now },
                },
              ],
            });
          });
        yield* finishRun(planThread, RunId.make("run:plan-1"), "1");
        yield* finishRun(scratchThread, RunId.make("run:scratch-1"), "1");

        // 5. Valid in-thread proposal -> creates pending project_move_request TurnItem.
        const mainThread = ThreadId.make("thread:main-propose");
        const run1 = RunId.make("run:main-1");
        yield* seedActiveThread(mainThread, project.id, run1);
        const mainScope: McpInvocationScope = {
          environmentId: EnvironmentId.make("env:source-a"),
          requestNamespace: "test",
          thread: {
            threadId: mainThread,
            providerSessionId: "ps:main",
            providerInstanceId,
          },
          client: undefined,
          capabilities: new Set(["orchestration"]),
          issuedAt: 0,
        };

        const proposed = yield* callPropose(mainScope, {
          targetEnvironmentId: targetEnvId,
          reason: "Continue on Office Mac",
        });
        expect(proposed.isError).not.toBe(true);
        const structured = proposed.structuredContent as {
          turnItemId: string;
          canProceed: boolean;
        };
        expect(structured.canProceed).toBe(true);

        // 6. Accept mid-turn -> enters waiting_turn_end; sending a new user message expires it!
        const accepted1 = yield* coordinator.acceptProposal(
          {
            threadId: mainThread,
            turnItemId: structured.turnItemId as never,
            targetEnvironmentId: targetEnvId,
          },
          humanCaller,
        );
        expect(accepted1.status).toBe("waiting_turn_end");

        yield* orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("cmd:user-interrupt-wait"),
          threadId: mainThread,
          messageId: MessageId.make("msg:user-new"),
          text: "Actually wait, do one more edit first",
          attachments: [],
          dispatchMode: { type: "queue_after_active" },
          createdBy: "user",
          creationSource: "web",
        });

        const afterUserMsg = yield* threads.getThreadRecords(mainThread, ["turnItems"], {
          turnItemTypes: ["project_move_request"],
          messageRoles: [],
        });
        const card1 = afterUserMsg.turnItems.find((i) => i.id === structured.turnItemId);
        expect(card1?.type === "project_move_request" && card1.moveStatus).toBe("expired");
        expect(fence.isFenced(project.id)).toBe(false);

        // Complete the queued run created by the user's message so only run1 remains active.
        const afterQueueRuns = (yield* threads.getThreadRecords(mainThread, ["runs"], {
          messageRoles: [],
        })).runs;
        for (const r of afterQueueRuns) {
          if (r.id !== run1 && r.status !== "completed") {
            yield* finishRun(mainThread, r.id, "q1");
          }
        }

        // 7. New proposal accepted mid-turn -> workspace file changes before turn ends -> settleProposal expires it!
        const proposed2 = yield* callPropose(mainScope, { targetEnvironmentId: targetEnvId });
        const turnItemId2 = (proposed2.structuredContent as { turnItemId: string }).turnItemId;
        const accepted2 = yield* coordinator.acceptProposal(
          {
            threadId: mainThread,
            turnItemId: turnItemId2 as never,
            targetEnvironmentId: targetEnvId,
          },
          humanCaller,
        );
        expect(accepted2.status).toBe("waiting_turn_end");

        // Mutate workspace before turn finishes.
        yield* Effect.promise(() =>
          NodeFSP.writeFile(NodePath.join(wsDir, "app.ts"), "export const x = 2;\n"),
        );
        // Complete all runs in mainThread so settleProposal runs.
        const mainRuns = (yield* threads.getThreadRecords(mainThread, ["runs"], {
          messageRoles: [],
        })).runs;
        for (const r of mainRuns) {
          if (r.status !== "completed") {
            yield* finishRun(mainThread, r.id, "2");
          }
        }
        yield* coordinator.settleProposal(mainThread);

        const afterChange = yield* threads.getThreadRecords(mainThread, ["turnItems"], {
          turnItemTypes: ["project_move_request"],
          messageRoles: [],
        });
        const card2 = afterChange.turnItems.find((i) => i.id === turnItemId2);
        expect(card2?.type === "project_move_request" && card2.moveStatus).toBe("expired");
        expect(fence.isFenced(project.id)).toBe(false);

        // 8. New proposal accepted mid-turn with unchanged workspace -> natural turn end starts move!
        const run3 = RunId.make("run:main-3");
        const now3 = DateTime.makeUnsafe("2026-12-21T00:02:00.000Z");
        yield* eventSink.write({
          events: [
            {
              id: EventId.make("evt:r:main-3"),
              type: "run.created",
              threadId: mainThread,
              runId: run3,
              occurredAt: now3,
              payload: makeRun(mainThread, run3, now3, {
                ordinal: 99,
                status: "running",
                providerInstanceId,
                rootNodeId: NodeId.make("node:run:main-3"),
              }),
            },
          ],
        });

        const proposed3 = yield* callPropose(mainScope, { targetEnvironmentId: targetEnvId });
        const turnItemId3 = (proposed3.structuredContent as { turnItemId: string }).turnItemId;

        // 8a. Real WS handler + real ProjectMoveCoordinator hard-rejects MCP callers on BOTH start and acceptProposal.
        const mcpWsHandlers = makeProjectMoveWsHandlers({
          coordinator,
          receiver: undefined,
          session: { sessionId: "sess-mcp-real", subject: "mcp-client" },
        });
        const mcpStartErr = yield* mcpWsHandlers[WS_METHODS.projectMoveStart]({
          projectId: project.id,
          targetEnvironmentId: targetEnvId,
          preflightFingerprint: "any-fingerprint",
        }).pipe(Effect.flip);
        expect(mcpStartErr._tag).toBe("ProjectMoveError");
        if (mcpStartErr._tag === "ProjectMoveError") {
          expect(mcpStartErr.code).toBe("mcp_forbidden");
        }
        const mcpAcceptErr = yield* mcpWsHandlers[WS_METHODS.projectMoveAcceptProposal]({
          threadId: mainThread,
          turnItemId: turnItemId3 as never,
          targetEnvironmentId: targetEnvId,
        }).pipe(Effect.flip);
        expect(mcpAcceptErr._tag).toBe("ProjectMoveError");
        if (mcpAcceptErr._tag === "ProjectMoveError") {
          expect(mcpAcceptErr.code).toBe("mcp_forbidden");
        }
        expect(fence.isFenced(project.id)).toBe(false);

        const accepted3 = yield* coordinator.acceptProposal(
          {
            threadId: mainThread,
            turnItemId: turnItemId3 as never,
            targetEnvironmentId: targetEnvId,
          },
          humanCaller,
        );
        expect(accepted3.status).toBe("waiting_turn_end");

        yield* finishRun(mainThread, run3, "3");
        yield* coordinator.settleProposal(mainThread);
        yield* coordinator.awaitMove(project.id);

        const afterStart = yield* threads.getThreadRecords(mainThread, ["turnItems"], {
          turnItemTypes: ["project_move_request"],
          messageRoles: [],
        });
        const card3 = afterStart.turnItems.find((i) => i.id === turnItemId3);
        expect(card3?.type === "project_move_request" && card3.moveStatus).toBe("started");
        expect(fence.isMovedOut(project.id)).toBe(true);
      }).pipe(Effect.provide(testLayer));
    }),
);

it.live(
  "declining a waiting_turn_end proposal during settleProposal async preflight prevents starting the move",
  () =>
    Effect.gen(function* () {
      const wsDir = yield* makeTempDir("bottega-pm-decline-race-");
      const baseDir = yield* makeTempDir("bottega-pm-decline-base-");
      yield* Effect.promise(() =>
        NodeFSP.writeFile(NodePath.join(wsDir, "app.ts"), "export const x = 1;\n"),
      );

      let gateNextCapabilities = false;
      const enteredCapabilities = yield* Deferred.make<void>();
      const releaseCapabilities = yield* Deferred.make<void>();

      const testLayer = makeProposalTestLayer(baseDir, {
        onCapabilities: () =>
          Effect.gen(function* () {
            if (!gateNextCapabilities) return;
            gateNextCapabilities = false;
            yield* Deferred.succeed(enteredCapabilities, undefined);
            yield* Deferred.await(releaseCapabilities);
          }),
      });

      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const eventSink = yield* EventSink.EventSinkV2;
        const threads = yield* ThreadManagementService.ThreadManagementService;
        const coordinator = yield* ProjectMoveCoordinator;
        const fenceSvc = yield* ProjectMoveFence;

        const project = yield* projectService.create({
          commandId: CommandId.make("cmd:decline-race-proj"),
          projectId: ProjectId.make("project:decline-race"),
          title: "Decline Race",
          workspaceRoot: wsDir,
        });
        const threadId = ThreadId.make("thread:decline-race");
        const runId = RunId.make("run:decline-race-1");
        const now = DateTime.makeUnsafe("2026-12-21T00:00:00.000Z");
        yield* eventSink.write({
          events: [
            {
              id: EventId.make("evt:dr:t"),
              type: "thread.created",
              threadId,
              occurredAt: now,
              payload: makeThread(threadId, now, { projectId: project.id }),
            },
            {
              id: EventId.make("evt:dr:pt"),
              type: "provider-thread.updated",
              threadId,
              occurredAt: now,
              payload: makeProviderThread(threadId, ProviderThreadId.make("pt:dr"), now, {
                providerInstanceId,
              }),
            },
            {
              id: EventId.make("evt:dr:r"),
              type: "run.created",
              threadId,
              runId,
              occurredAt: now,
              payload: makeRun(threadId, runId, now, {
                status: "running",
                providerInstanceId,
                rootNodeId: NodeId.make("node:dr:1"),
              }),
            },
          ],
        });

        const proposed = yield* coordinator.propose(
          {
            environmentId: EnvironmentId.make("env:source-a"),
            requestNamespace: "test",
            thread: { threadId, providerSessionId: "ps:dr", providerInstanceId },
            client: undefined,
            capabilities: new Set(["orchestration"]),
            issuedAt: 0,
          },
          { targetEnvironmentId: targetEnvId },
        );

        const accepted = yield* coordinator.acceptProposal(
          { threadId, turnItemId: proposed.turnItemId, targetEnvironmentId: targetEnvId },
          humanCaller,
        );
        expect(accepted.status).toBe("waiting_turn_end");

        // End the run so settleProposal enters async preflight.
        const run = (yield* threads.getThreadRecords(threadId, ["runs"], { messageRoles: [] }))
          .runs[0]!;
        yield* eventSink.write({
          events: [
            {
              id: EventId.make("evt:dr:done"),
              type: "run.updated",
              threadId,
              runId,
              occurredAt: now,
              payload: { ...run, status: "completed", completedAt: now },
            },
          ],
        });

        gateNextCapabilities = true;
        const settleFiber = yield* coordinator.settleProposal(threadId).pipe(Effect.forkChild);
        yield* Deferred.await(enteredCapabilities);

        // User declines while settleProposal is awaiting async preflight.
        yield* coordinator.declineProposal({ threadId, turnItemId: proposed.turnItemId });

        // Resume preflight and let settleProposal finish.
        yield* Deferred.succeed(releaseCapabilities, undefined);
        yield* Fiber.join(settleFiber);

        const records = yield* threads.getThreadRecords(threadId, ["turnItems"], {
          turnItemTypes: ["project_move_request"],
          messageRoles: [],
        });
        const card = records.turnItems.find((i) => i.id === proposed.turnItemId);
        expect(card?.type === "project_move_request" && card.moveStatus).toBe("declined");
        expect(fenceSvc.isFenced(project.id)).toBe(false);
        expect(yield* coordinator.getStatus({ projectId: project.id })).toBeNull();
      }).pipe(Effect.provide(testLayer));
    }),
);

it.live(
  "user message expiration serialized via Orchestrator lock prevents settleProposal from starting the move or leaving a fence (F11)",
  () =>
    Effect.gen(function* () {
      const wsDir = yield* makeTempDir("bottega-pm-msg-race-");
      const baseDir = yield* makeTempDir("bottega-pm-msg-race-base-");
      yield* Effect.promise(() =>
        NodeFSP.writeFile(NodePath.join(wsDir, "app.ts"), "export const y = 2;\n"),
      );

      let gateNextCapabilities = false;
      const enteredCapabilities = yield* Deferred.make<void>();
      const releaseCapabilities = yield* Deferred.make<void>();

      const testLayer = makeProposalTestLayer(baseDir, {
        onCapabilities: () =>
          Effect.gen(function* () {
            if (!gateNextCapabilities) return;
            gateNextCapabilities = false;
            yield* Deferred.succeed(enteredCapabilities, undefined);
            yield* Deferred.await(releaseCapabilities);
          }),
      });

      yield* Effect.gen(function* () {
        const projectService = yield* ProjectService.ProjectService;
        const eventSink = yield* EventSink.EventSinkV2;
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const threads = yield* ThreadManagementService.ThreadManagementService;
        const coordinator = yield* ProjectMoveCoordinator;
        const fenceSvc = yield* ProjectMoveFence;

        const project = yield* projectService.create({
          commandId: CommandId.make("cmd:msg-race-proj"),
          projectId: ProjectId.make("project:msg-race"),
          title: "Message Expire Race",
          workspaceRoot: wsDir,
        });
        const threadId = ThreadId.make("thread:msg-race");
        const runId = RunId.make("run:msg-race-1");
        const now = DateTime.makeUnsafe("2026-12-21T00:00:00.000Z");
        yield* eventSink.write({
          events: [
            {
              id: EventId.make("evt:mr:t"),
              type: "thread.created",
              threadId,
              occurredAt: now,
              payload: makeThread(threadId, now, { projectId: project.id }),
            },
            {
              id: EventId.make("evt:mr:pt"),
              type: "provider-thread.updated",
              threadId,
              occurredAt: now,
              payload: makeProviderThread(threadId, ProviderThreadId.make("pt:mr"), now, {
                providerInstanceId,
              }),
            },
            {
              id: EventId.make("evt:mr:r"),
              type: "run.created",
              threadId,
              runId,
              occurredAt: now,
              payload: makeRun(threadId, runId, now, {
                status: "running",
                providerInstanceId,
                rootNodeId: NodeId.make("node:mr:1"),
              }),
            },
          ],
        });

        const proposed = yield* coordinator.propose(
          {
            environmentId: EnvironmentId.make("env:source-a"),
            requestNamespace: "test",
            thread: { threadId, providerSessionId: "ps:mr", providerInstanceId },
            client: undefined,
            capabilities: new Set(["orchestration"]),
            issuedAt: 0,
          },
          { targetEnvironmentId: targetEnvId },
        );

        const accepted = yield* coordinator.acceptProposal(
          { threadId, turnItemId: proposed.turnItemId, targetEnvironmentId: targetEnvId },
          humanCaller,
        );
        expect(accepted.status).toBe("waiting_turn_end");

        const run = (yield* threads.getThreadRecords(threadId, ["runs"], { messageRoles: [] }))
          .runs[0]!;
        yield* eventSink.write({
          events: [
            {
              id: EventId.make("evt:mr:done"),
              type: "run.updated",
              threadId,
              runId,
              occurredAt: now,
              payload: { ...run, status: "completed", completedAt: now },
            },
          ],
        });

        gateNextCapabilities = true;
        const settleFiber = yield* coordinator.settleProposal(threadId).pipe(Effect.forkChild);
        yield* Deferred.await(enteredCapabilities);

        // User sends a new message while settleProposal is in-flight -> Orchestrator atomically expires the card!
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          commandId: CommandId.make("cmd:mr-user-msg"),
          threadId,
          messageId: MessageId.make("msg:mr-user-1"),
          text: "Actually keep working here",
          attachments: [],
          dispatchMode: { type: "queue_after_active" },
          createdBy: "user",
          creationSource: "web",
        });

        yield* Deferred.succeed(releaseCapabilities, undefined);
        yield* Fiber.join(settleFiber);

        const records = yield* threads.getThreadRecords(threadId, ["turnItems"], {
          turnItemTypes: ["project_move_request"],
          messageRoles: [],
        });
        const card = records.turnItems.find((i) => i.id === proposed.turnItemId);
        expect(card?.type === "project_move_request" && card.moveStatus).toBe("expired");
        expect(fenceSvc.isFenced(project.id)).toBe(false);
        expect(yield* coordinator.getStatus({ projectId: project.id })).toBeNull();

        // Direct atomic check: attempting to transition an already-expired proposal to `started` is rejected by Orchestrator.
        const rejectedStart = yield* threads
          .dispatch({
            type: "project_move_request.record",
            commandId: CommandId.make("cmd:mr-stale-start"),
            threadId,
            runId,
            nodeId: NodeId.make("node:mr:1"),
            turnItemId: proposed.turnItemId,
            requestId: "req-stale",
            projectId: project.id,
            moveStatus: "started",
          })
          .pipe(Effect.flip);
        expect(rejectedStart._tag).toBe("OrchestratorDispatchError");

        // F22: A conditional rollback (`started` -> `expired`) succeeds ONLY for the matching claimed moveId.
        const proposed2 = yield* coordinator.propose(
          {
            environmentId: EnvironmentId.make("env:source-a"),
            requestNamespace: "test",
            thread: { threadId, providerSessionId: "ps:mr", providerInstanceId },
            client: undefined,
            capabilities: new Set(["orchestration"]),
            issuedAt: 0,
          },
          { targetEnvironmentId: targetEnvId },
        );
        const claimedId = ProjectMoveId.make("pm_f22_claimed");
        const run2 = (yield* threads.getThreadRecords(threadId, ["runs"], { messageRoles: [] }))
          .runs;
        for (const r of run2) {
          if (r.status !== "completed") {
            yield* eventSink.write({
              events: [
                {
                  id: EventId.make(`evt:mr:done:${r.id}`),
                  type: "run.updated",
                  threadId,
                  runId: r.id,
                  occurredAt: now,
                  payload: { ...r, status: "completed", completedAt: now },
                },
              ],
            });
          }
        }
        const cards2 = (yield* threads.getThreadRecords(threadId, ["turnItems"], {
          turnItemTypes: ["project_move_request"],
          messageRoles: [],
        })).turnItems;
        const card2 = cards2.find((i) => i.id === proposed2.turnItemId);
        if (card2?.type === "project_move_request" && card2.runId && card2.nodeId) {
          yield* threads.dispatch({
            type: "project_move_request.record",
            commandId: CommandId.make("cmd:f22-claim"),
            threadId,
            runId: card2.runId,
            nodeId: card2.nodeId,
            turnItemId: card2.id,
            requestId: card2.requestId,
            projectId: project.id,
            moveStatus: "started",
            moveId: claimedId,
          });
          // Mismatched moveId is rejected/no-op (card remains `started`).
          const wrongRollback = yield* threads
            .dispatch({
              type: "project_move_request.record",
              commandId: CommandId.make("cmd:f22-wrong-rollback"),
              threadId,
              runId: card2.runId,
              nodeId: card2.nodeId,
              turnItemId: card2.id,
              requestId: card2.requestId,
              projectId: project.id,
              moveStatus: "expired",
              moveId: ProjectMoveId.make("pm_f22_wrong"),
              failure: "Wrong move rollback",
            })
            .pipe(Effect.flip);
          expect(wrongRollback._tag).toBe("OrchestratorDispatchError");
          const afterWrong = (yield* threads.getThreadRecords(threadId, ["turnItems"], {
            turnItemTypes: ["project_move_request"],
            messageRoles: [],
          })).turnItems.find((i) => i.id === card2.id);
          expect(afterWrong?.type === "project_move_request" && afterWrong.moveStatus).toBe(
            "started",
          );
          // Matching claimed moveId transitions `started` -> `expired` with the failure message.
          yield* threads.dispatch({
            type: "project_move_request.record",
            commandId: CommandId.make("cmd:f22-match-rollback"),
            threadId,
            runId: card2.runId,
            nodeId: card2.nodeId,
            turnItemId: card2.id,
            requestId: card2.requestId,
            projectId: project.id,
            moveStatus: "expired",
            moveId: claimedId,
            failure: "Could not pause scheduled task",
          });
          const afterMatch = (yield* threads.getThreadRecords(threadId, ["turnItems"], {
            turnItemTypes: ["project_move_request"],
            messageRoles: [],
          })).turnItems.find((i) => i.id === card2.id);
          expect(afterMatch?.type === "project_move_request" && afterMatch.moveStatus).toBe(
            "expired",
          );
          expect(afterMatch?.type === "project_move_request" && afterMatch.failure).toBe(
            "Could not pause scheduled task",
          );
        }
      }).pipe(Effect.provide(testLayer));
    }),
);

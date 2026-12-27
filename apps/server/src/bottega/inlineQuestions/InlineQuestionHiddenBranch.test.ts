/**
 * [INPUT]: `ProjectionStore`, `messageSearchIndex`, `CheckpointCaptureService`, `CheckpointRestoreSafety`, `ProviderSessionManager`, `McpSessionRegistry`, `McpProviderSessions`, and `AgentMcpServers`.
 * [OUTPUT]: Integration tests verifying hidden inline-question branch exclusion across thread listings, FTS5 search, checkpoints, and rollback isolation, plus per-entry MCP credential rotation, third-party MCP quarantine, and revocation on detach.
 * [POS]: Hidden-branch & session-isolation verification for Bottega Inline Questions (PR 1).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import {
  CheckpointScopeId,
  EnvironmentId,
  EventId,
  MessageId,
  ProjectId,
  ProviderSessionId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_INLINE_QUESTION_TOOLS, InlineQuestionEntryId } from "@t3tools/contracts/bottega";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import {
  makeMessage,
  makePersistenceLayers,
  makeProviderSession,
  makeRun,
  makeThread,
  makeTurnItem,
  messageUpdatedEvent,
  runEvent,
  TEST_MODEL_SELECTION,
  TEST_PROVIDER_INSTANCE_ID,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../../testkit/PersistenceFixtures.ts";
import {
  checkpointStoreTestLayer,
  workspaceFoldersTestLayer,
} from "../../../testkit/CheckpointFixtures.ts";
import { layerRealGit } from "../../../testkit/ProviderTurnStartFixtures.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as AgentMcpServers from "../../mcp/AgentMcpServers.ts";
import * as McpSessionRegistry from "../../mcp/McpSessionRegistry.ts";
import * as AgentPullRequestEnds from "../../orchestration-v2/AgentPullRequestEnds.ts";
import { CodexProviderCapabilities } from "../../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as CheckpointCaptureService from "../../orchestration-v2/CheckpointCaptureService.ts";
import { isCheckpointRestoreIsolated } from "../../orchestration-v2/CheckpointRestoreSafety.ts";
import * as CheckpointService from "../../orchestration-v2/CheckpointService.ts";
import * as CommandOutputHub from "../../orchestration-v2/CommandOutputHub.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ProviderEventIngestor from "../../orchestration-v2/ProviderEventIngestor.ts";
import * as ProviderSessionManager from "../../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadCommandExecutor from "../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadViewers from "../../orchestration-v2/ThreadViewers.ts";
import { descriptorOf } from "../../peer/PeerLinks.testkit.ts";
import * as ProviderInstallationGate from "../../provider/ProviderInstallationGate.ts";
import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";
import * as ServerSettings from "../../serverSettings.ts";

const NOW = DateTime.makeUnsafe("2026-12-26T00:00:00.000Z");
const PROJECT_ID = ProjectId.make("project-iq-hidden-branch");
const MAIN_THREAD_ID = ThreadId.make("thread-iq-visible-main");
const HIDDEN_THREAD_ID = ThreadId.make("thread-iq-hidden-branch");
const ENV_ID = EnvironmentId.make("env-iq-hidden-branch");

describe("Inline question hidden-branch exclusion & MCP quarantine", () => {
  it.effect(
    "excludes inlineQuestion threads from thread lists, FTS5 search, checkpoints, and rollback isolation",
    () =>
      Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const projects = yield* ProjectStore.ProjectStoreV2;
        const sql = yield* SqlClient.SqlClient;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const capture = yield* CheckpointCaptureService.CheckpointCaptureServiceV2;

        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-iq-hidden-" });
        yield* projects.apply({
          sequence: 0,
          eventId: EventId.make("ev:proj:create"),
          aggregateKind: "project",
          aggregateId: PROJECT_ID,
          occurredAt: DateTime.formatIso(NOW),
          commandId: null,
          causationEventId: null,
          correlationId: null,
          metadata: {},
          type: "project.created",
          payload: {
            projectId: PROJECT_ID,
            title: "IQ Project",
            workspaceRoot: cwd,
            defaultModelSelection: null,
            scripts: [],
            createdAt: DateTime.formatIso(NOW),
            updatedAt: DateTime.formatIso(NOW),
          },
        });

        // Seed visible main thread and hidden inline-question branch thread in the same workspace.
        yield* eventSink.write({
          events: [
            threadCreatedEvent(
              "ev:main:create",
              makeThread(MAIN_THREAD_ID, NOW, { projectId: PROJECT_ID, worktreePath: cwd }),
            ),
            runEvent(
              "ev:main:run1",
              "run.created",
              makeRun(MAIN_THREAD_ID, RunId.make("run:main:1"), NOW, {
                ordinal: 1,
                userMessageId: MessageId.make("msg:main:u1"),
              }),
            ),
            messageUpdatedEvent(
              "ev:main:m1",
              makeMessage(MAIN_THREAD_ID, MessageId.make("msg:main:u1"), NOW, {
                role: "user",
                runId: RunId.make("run:main:1"),
                text: "VISIBLE_MAIN_SENTINEL_1001",
              }),
            ),
            turnItemUpdatedEvent(
              "ev:main:u1",
              makeTurnItem(MAIN_THREAD_ID, TurnItemId.make("item:main:u1"), NOW, {
                type: "user_message",
                createdBy: "user",
                creationSource: "web",
                runId: RunId.make("run:main:1"),
                ordinal: 1,
                messageId: MessageId.make("msg:main:u1"),
                inputIntent: "turn_start",
                text: "VISIBLE_MAIN_SENTINEL_1001",
                attachments: [],
              }),
            ),
            threadCreatedEvent(
              "ev:hidden:create",
              makeThread(HIDDEN_THREAD_ID, NOW, {
                projectId: PROJECT_ID,
                worktreePath: cwd,
                lineage: {
                  rootThreadId: MAIN_THREAD_ID,
                  parentThreadId: MAIN_THREAD_ID,
                  relationshipToParent: "fork",
                  inlineQuestion: true,
                },
              }),
            ),
            runEvent(
              "ev:hidden:run1",
              "run.created",
              makeRun(HIDDEN_THREAD_ID, RunId.make("run:hidden:1"), NOW, {
                ordinal: 1,
                status: "running",
                userMessageId: MessageId.make("msg:hidden:u1"),
              }),
            ),
            messageUpdatedEvent(
              "ev:hidden:m1",
              makeMessage(HIDDEN_THREAD_ID, MessageId.make("msg:hidden:u1"), NOW, {
                role: "user",
                runId: RunId.make("run:hidden:1"),
                text: "INLINE_HIDDEN_SENTINEL_9812",
              }),
            ),
            turnItemUpdatedEvent(
              "ev:hidden:u1",
              makeTurnItem(HIDDEN_THREAD_ID, TurnItemId.make("item:hidden:u1"), NOW, {
                type: "user_message",
                createdBy: "user",
                creationSource: "web",
                runId: RunId.make("run:hidden:1"),
                ordinal: 1,
                messageId: MessageId.make("msg:hidden:u1"),
                inputIntent: "turn_start",
                text: "INLINE_HIDDEN_SENTINEL_9812",
                attachments: [],
              }),
            ),
          ],
        });

        // 1. Thread listings & awareness snapshot exclude hidden inline-question branches.
        const shellSnapshot = yield* projections.getShellSnapshot();
        expect(shellSnapshot.threads.map((t) => t.id)).toEqual([MAIN_THREAD_ID]);

        const activeIndex = yield* projections.listActiveShellIndex();
        expect(activeIndex.map((t) => t.id)).toEqual([MAIN_THREAD_ID]);

        const page = yield* projections.listActiveThreadPage({
          projectId: PROJECT_ID,
          cursor: 0,
          limit: 20,
        });
        expect(page.threads.map((t) => t.id)).toEqual([MAIN_THREAD_ID]);

        const awareness = yield* projections.getAgentAwarenessSnapshot();
        expect(awareness.threads.map((t) => t.id)).toEqual([MAIN_THREAD_ID]);

        // 2. FTS5 search indexes visible main thread but excludes hidden inline-question branch.
        const visibleHits = yield* sql<{ readonly thread_id: string }>`
          SELECT m.thread_id
          FROM orchestration_v2_message_search s
          JOIN orchestration_v2_projection_messages m ON m.rowid = s.rowid
          WHERE orchestration_v2_message_search MATCH 'VISIBLE_MAIN_SENTINEL_1001'
        `;
        expect(visibleHits.map((r) => r.thread_id)).toEqual([MAIN_THREAD_ID]);

        const hiddenHits = yield* sql<{ readonly thread_id: string }>`
          SELECT m.thread_id
          FROM orchestration_v2_message_search s
          JOIN orchestration_v2_projection_messages m ON m.rowid = s.rowid
          WHERE orchestration_v2_message_search MATCH 'INLINE_HIDDEN_SENTINEL_9812'
        `;
        expect(hiddenHits).toEqual([]);

        // 3. CheckpointCaptureService skips capture for inline-question threads (never calls CheckpointService).
        yield* capture.execute({
          threadId: HIDDEN_THREAD_ID,
          runId: RunId.make("run:hidden:1"),
          scopeId: CheckpointScopeId.make("scope:1"),
        });

        // 4. Running inline-question hidden branch in the same worktree does NOT block main-thread checkpoint restore safety.
        const isolation = yield* isCheckpointRestoreIsolated(
          { id: MAIN_THREAD_ID, worktreePath: cwd },
          { cwd },
          null,
          { fileSystem: fs, path, projections, projects },
        );
        expect(isolation).toBe(true);
      }).pipe(
        Effect.provide(
          (() => {
            const persistence = makePersistenceLayers();
            const layerProjectStore = ProjectStore.layer.pipe(
              Layer.provide(persistence.layerDatabase),
            );
            const layerCheckpointService = CheckpointService.layer.pipe(
              Layer.provide(
                Layer.mergeAll(
                  IdAllocator.layer,
                  workspaceFoldersTestLayer(),
                  checkpointStoreTestLayer(),
                ),
              ),
              Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
            );
            const layerCapture = CheckpointCaptureService.layer.pipe(
              Layer.provide(
                Layer.mergeAll(
                  persistence.layerAll,
                  ThreadCommandExecutor.layer,
                  layerCheckpointService,
                ),
              ),
            );
            return Layer.mergeAll(
              persistence.layerAll,
              layerProjectStore,
              layerCapture,
              NodeServices.layer,
            ).pipe(Layer.provide(NodeCrypto.layer));
          })(),
        ),
      ),
  );

  it.effect(
    "issues fresh per-entry MCP credentials, quarantines Bottega & agent-native third-party MCPs without affecting main thread, and revokes on detach",
    () =>
      Effect.gen(function* () {
        const persistence = makePersistenceLayers();

        const fakeAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
          driver: ProviderDriverKind.make("codex"),
          instanceId: TEST_PROVIDER_INSTANCE_ID,
          supportsMultipleProviderThreads: true,
          getCapabilities: () =>
            Effect.succeed({
              driver: ProviderDriverKind.make("codex"),
              sessions: {
                supportsResume: true,
                supportsFork: true,
                supportsMultipleThreads: true,
                supportsSessionClose: true,
              },
              turns: {
                supportsInterrupt: true,
                supportsSteer: false,
                supportsNativeUserInputRequests: false,
                supportsNativeApprovalRequests: false,
              },
              tools: {
                supportsMcp: true,
                supportsSkills: true,
                supportsBackgroundWait: true,
              },
            }),
          openSession: (input: ProviderAdapter.ProviderAdapterOpenSessionInput) =>
            Effect.succeed({
              driver: ProviderDriverKind.make("codex"),
              instanceId: TEST_PROVIDER_INSTANCE_ID,
              providerSession: makeProviderSession(input.providerSessionId, NOW, {
                providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
                driver: ProviderDriverKind.make("codex"),
                status: "ready",
                capabilities: CodexProviderCapabilities,
                ...(input.runtimePolicy.cwd === null ? {} : { cwd: input.runtimePolicy.cwd }),
              }),
              events: Stream.empty,
              startTurn: () => Effect.die("unused"),
              interruptTurn: () => Effect.void,
              respondToRequest: () => Effect.void,
              close: Effect.void,
            } as unknown as ProviderAdapter.ProviderAdapterSessionRuntime),
          closeInstance: Effect.void,
        } as unknown as ProviderAdapter.ProviderAdapter["Service"];

        const layerEnvironment = Layer.succeed(ServerEnvironment.ServerEnvironment, {
          getEnvironmentId: Effect.succeed(ENV_ID),
          getDescriptor: Effect.succeed(descriptorOf(ENV_ID, "IQ Session Test")),
        });
        const layerRegistry = McpSessionRegistry.layer.pipe(
          Layer.provide(
            Layer.mergeAll(layerEnvironment, NodeHttpServer.layerTest, NodeCrypto.layer),
          ),
        );
        const layerMcpProviderSessions = McpProviderSessions.layer;
        const layerSettings = ServerSettings.layerTest({
          enableAgentBrowserAccess: true,
          enableDeviceSupport: true,
          enableAgentDeviceAccess: true,
          mcpServers: {
            linear: {
              enabled: true,
              transport: { type: "http", url: "https://mcp.linear.example/mcp", headers: [] },
            },
          },
          disabledAgentMcpServers: ["already-off"],
        });
        const layerAgentMcps = Layer.succeed(AgentMcpServers.AgentMcpServers, {
          list: Effect.succeed({
            servers: [
              {
                name: "figma",
                valuesToEnter: [],
                dropped: [],
                sources: [],
              },
              {
                name: "postgres",
                valuesToEnter: [],
                dropped: [],
                sources: [],
              },
              {
                name: "bottega",
                valuesToEnter: [],
                dropped: [],
                sources: [],
              },
            ],
          }),
        });
        const layerAdapters = Layer.succeed(ProviderAdapterRegistry.ProviderAdapterRegistryV2, {
          get: () => Effect.succeed(fakeAdapter),
          list: Effect.succeed([fakeAdapter]),
        } as unknown as ProviderAdapterRegistry.ProviderAdapterRegistryV2["Service"]);
        const layerSharedDeps = Layer.mergeAll(
          CommandOutputHub.layer,
          layerMcpProviderSessions,
          layerRegistry,
          layerAdapters,
          ProviderInstanceRegistry.layerEmpty,
          ProviderInstallationGate.layer.pipe(Layer.provide(ProviderInstanceRegistry.layerEmpty)),
          ThreadCommandExecutor.layer,
          ThreadViewers.layer,
          layerSettings,
          layerAgentMcps,
          layerRealGit,
        ).pipe(
          Layer.provideMerge(persistence.layerAll),
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        );
        const layerManager = ProviderSessionManager.layer.pipe(
          Layer.provide(
            Layer.mergeAll(ProviderEventIngestor.layer, AgentPullRequestEnds.layer).pipe(
              Layer.provideMerge(layerSharedDeps),
            ),
          ),
        );

        const ctx = yield* Layer.build(Layer.mergeAll(layerSharedDeps, layerManager));

        const eventSink = Context.get(ctx, EventSink.EventSinkV2);
        const manager = Context.get(ctx, ProviderSessionManager.ProviderSessionManagerV2);
        const mcpSessions = Context.get(ctx, McpProviderSessions.McpProviderSessions);
        const mcpRegistry = Context.get(ctx, McpSessionRegistry.McpSessionRegistry);
        const idAllocator = Context.get(ctx, IdAllocator.IdAllocatorV2);

        yield* eventSink.write({
          events: [
            threadCreatedEvent(
              "ev:sm:main",
              makeThread(MAIN_THREAD_ID, NOW, { projectId: PROJECT_ID }),
            ),
            threadCreatedEvent(
              "ev:sm:hidden",
              makeThread(HIDDEN_THREAD_ID, NOW, {
                projectId: PROJECT_ID,
                lineage: {
                  rootThreadId: MAIN_THREAD_ID,
                  parentThreadId: MAIN_THREAD_ID,
                  relationshipToParent: "fork",
                  inlineQuestion: true,
                },
              }),
            ),
          ],
        });

        const runtimePolicy = {
          cwd: process.cwd(),
          runtimeMode: "full-access" as const,
          interactionMode: "default" as const,
        };
        const sharedSessionId = ProviderSessionId.make("ps-shared-iq");

        // 1. Open inline question entry 1 -> isolated MCP credential, empty servers, quarantined 3rd-party MCPs (excluding bottega).
        const entry1Id = InlineQuestionEntryId.make("iqe_sess_1");
        yield* manager.open({
          threadId: HIDDEN_THREAD_ID,
          providerSessionId: sharedSessionId,
          modelSelection: TEST_MODEL_SELECTION,
          runtimePolicy,
          inlineQuestion: {
            mainThreadId: MAIN_THREAD_ID,
            entryId: entry1Id,
            snapshotEventSequence: 10,
            allowedToolNames: new Set([BOTTEGA_INLINE_QUESTION_TOOLS.history]),
          },
        });

        const cfg1 = yield* mcpSessions.read(HIDDEN_THREAD_ID);
        expect(cfg1).toBeDefined();
        expect(cfg1!.inlineQuestionEntryId).toBe(entry1Id);
        expect(cfg1!.browserToolsAvailable).toBe(false);
        expect(cfg1!.capabilities?.size).toBe(0);
        expect(cfg1!.tools?.servers).toEqual([]);
        expect(cfg1!.tools?.disabledAgentMcpServers).toEqual([
          "already-off",
          "figma",
          "linear",
          "postgres",
        ]);
        expect(cfg1!.tools?.disabledAgentMcpServers).not.toContain("bottega");
        const token1 = cfg1!.authorizationHeader.slice("Bearer ".length);
        expect((yield* mcpRegistry.resolve(token1))?.inlineQuestion?.entryId).toBe(entry1Id);

        // 2. Open inline question entry 2 on the same hidden thread -> rotates to a brand-new credential and revokes token1!
        const entry2Id = InlineQuestionEntryId.make("iqe_sess_2");
        yield* manager.open({
          threadId: HIDDEN_THREAD_ID,
          providerSessionId: sharedSessionId,
          modelSelection: TEST_MODEL_SELECTION,
          runtimePolicy,
          inlineQuestion: {
            mainThreadId: MAIN_THREAD_ID,
            entryId: entry2Id,
            snapshotEventSequence: 20,
            allowedToolNames: new Set([BOTTEGA_INLINE_QUESTION_TOOLS.history]),
          },
        });

        const cfg2 = yield* mcpSessions.read(HIDDEN_THREAD_ID);
        expect(cfg2).toBeDefined();
        expect(cfg2!.inlineQuestionEntryId).toBe(entry2Id);
        const token2 = cfg2!.authorizationHeader.slice("Bearer ".length);
        expect(token2).not.toBe(token1);
        expect(yield* mcpRegistry.resolve(token1)).toBeUndefined();
        expect((yield* mcpRegistry.resolve(token2))?.inlineQuestion?.entryId).toBe(entry2Id);

        // 3. Detaching with revokeMcpCredential: true immediately revokes token2!
        yield* manager.detach({
          providerSessionId: sharedSessionId,
          threadId: HIDDEN_THREAD_ID,
          revokeMcpCredential: true,
        });
        expect(yield* mcpRegistry.resolve(token2)).toBeUndefined();

        // 4. Main thread opening a normal session is completely unaffected (keeps linear, does not quarantine figma/postgres).
        const mainSessionId = yield* idAllocator.allocate.providerSession({
          providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
          threadId: MAIN_THREAD_ID,
        });
        yield* manager.open({
          threadId: MAIN_THREAD_ID,
          providerSessionId: mainSessionId,
          modelSelection: TEST_MODEL_SELECTION,
          runtimePolicy,
        });
        const mainCfg = yield* mcpSessions.read(MAIN_THREAD_ID);
        expect(mainCfg).toBeDefined();
        expect(mainCfg!.inlineQuestionEntryId).toBeUndefined();
        expect(mainCfg!.browserToolsAvailable).toBe(true);
        expect(mainCfg!.tools?.servers.map((s) => s.name)).toEqual(["linear"]);
        expect(mainCfg!.tools?.disabledAgentMcpServers).toEqual(["already-off"]);
      }),
  );
});

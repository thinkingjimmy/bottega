/**
 * [INPUT]: `InlineQuestionRunner`, `decideInlineQuestionExecutionPath`, `ProviderSessionManager`, `McpSessionRegistry`, `McpProviderSessions`, `AgentMcpServers`, `CommandPolicy`, `InlineQuestionSnapshot`, and `InlineQuestionStore`.
 * [OUTPUT]: Integration tests verifying dynamic path decisions (including Round 3 P1-2 strict native fork lock preventing turn-11 contamination), Codex read-only policy + low reasoningEffort, third-party MCP quarantine, streaming `textOffset` deltas, defensive approval decline, and deterministic `detach({ revokeMcpCredential: true })` revocation.
 * [POS]: Runner execution and isolation verification for Bottega Inline Questions (PR 2).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  EnvironmentId,
  IsoDateTime,
  MessageId,
  NodeId,
  PositiveInt,
  ProjectId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_INLINE_QUESTION_TOOLS,
  InlineQuestionEntryId,
  InlineQuestionId,
} from "@t3tools/contracts/bottega";
import { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  OrchestrationV2ProviderThread,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import type { McpProviderSessionTools } from "@t3tools/provider-core/server/mcpSession";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import {
  makePersistenceLayers,
  makeProviderSession,
  makeProviderThread,
  makeRun,
  makeThread,
  makeTurnItem,
  runEvent,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../../testkit/PersistenceFixtures.ts";
import { layerRealGit } from "../../../testkit/ProviderTurnStartFixtures.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as AgentMcpServers from "../../mcp/AgentMcpServers.ts";
import * as McpSessionRegistry from "../../mcp/McpSessionRegistry.ts";
import { ClaudeProviderCapabilities } from "../../orchestration-v2/Adapters/ClaudeAdapterSupport.ts";
import { CodexProviderCapabilities } from "../../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import { AntigravityProviderCapabilities } from "../../provider/acp/AntigravityConfig.ts";
import * as AgentPullRequestEnds from "../../orchestration-v2/AgentPullRequestEnds.ts";
import * as CommandOutputHub from "../../orchestration-v2/CommandOutputHub.ts";
import * as CommandPolicy from "../../orchestration-v2/CommandPolicy.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as ProviderAdapterRegistry from "../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ProviderEventIngestor from "../../orchestration-v2/ProviderEventIngestor.ts";
import * as ProviderSessionManager from "../../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadCommandExecutor from "../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadViewers from "../../orchestration-v2/ThreadViewers.ts";
import * as OrchestrationEventStore from "../../persistence/OrchestrationEventStore.ts";
import { descriptorOf } from "../../peer/PeerLinks.testkit.ts";
import * as ProviderInstallationGate from "../../provider/ProviderInstallationGate.ts";
import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as InlineQuestionRunner from "./InlineQuestionRunner.ts";
import * as InlineQuestionSnapshot from "./InlineQuestionSnapshot.ts";
import * as InlineQuestionStore from "./InlineQuestionStore.ts";

const NOW = DateTime.makeUnsafe("2026-12-26T22:00:00.000Z");
const NOW_ISO = IsoDateTime.make("2026-12-26T22:00:00.000Z");
const ENV_ID = EnvironmentId.make("env:iq-runner");
const PROJECT_ID = ProjectId.make("project:iq-runner");
const CODEX_INSTANCE = ProviderInstanceId.make("codex");
const CODEX_SELECTION: ModelSelection = {
  instanceId: CODEX_INSTANCE,
  model: "gpt-5.4",
};

function makePersistence() {
  const base = makePersistenceLayers();
  const layerRawEventStore = OrchestrationEventStore.layer.pipe(Layer.provide(base.layerDatabase));
  const iqStoreLayer = InlineQuestionStore.layer.pipe(Layer.provide(base.layerDatabase));
  const iqSnapshotLayer = InlineQuestionSnapshot.layer.pipe(
    Layer.provide(Layer.mergeAll(base.layerStores, layerRawEventStore, iqStoreLayer)),
  );
  return Layer.mergeAll(base.layerAll, layerRawEventStore, iqStoreLayer, iqSnapshotLayer).pipe(
    Layer.provide(NodeCrypto.layer),
  );
}

describe("InlineQuestionRunner", () => {
  it.effect(
    "locks native_fork strictly when Codex has explicit native lastTurnId, and falls back to portable_context when native turn ID is absent (preventing turn-11 tail contamination)",
    () =>
      Effect.gen(function* () {
        const policy = yield* CommandPolicy.CommandPolicyV2;
        const mainThreadId = ThreadId.make("thread:runner-decision");
        const run10Id = RunId.make("run:10");
        const attempt10Id = RunAttemptId.make("attempt:10");
        const providerThreadId = ProviderThreadId.make("pt:10");
        const turn10Id = ProviderTurnId.make("pturn:10");

        const baseProviderThread: OrchestrationV2ProviderThread = makeProviderThread(
          mainThreadId,
          providerThreadId,
          NOW,
          {
            driver: ProviderDriverKind.make("codex"),
            providerInstanceId: CODEX_INSTANCE,
            nativeThreadRef: {
              driver: ProviderDriverKind.make("codex"),
              nativeId: "codex-native-thread-1",
              strength: "strong",
            },
            status: "active",
          },
        );

        const makeProjection = (withNativeTurnId: boolean): OrchestrationV2ThreadProjection => ({
          thread: makeThread(mainThreadId, NOW, {
            projectId: PROJECT_ID,
            title: "Main thread",
            providerInstanceId: CODEX_INSTANCE,
            modelSelection: CODEX_SELECTION,
            runtimeMode: "full-access",
            activeProviderThreadId: providerThreadId,
          }),
          runs: [
            makeRun(mainThreadId, run10Id, NOW, {
              ordinal: 10,
              status: "completed",
              userMessageId: MessageId.make("msg:u10"),
              providerInstanceId: CODEX_INSTANCE,
              modelSelection: CODEX_SELECTION,
              providerThreadId,
              completedAt: NOW,
            }),
          ],
          attempts: [
            {
              id: attempt10Id,
              runId: run10Id,
              attemptOrdinal: PositiveInt.make(1),
              rootNodeId: NodeId.make("node:10"),
              providerInstanceId: CODEX_INSTANCE,
              providerThreadId,
              providerTurnId: turn10Id,
              nativeThreadId: "codex-native-thread-1",
              reason: "initial",
              status: "completed",
              startedAt: NOW,
              completedAt: NOW,
            },
          ],
          providerSessions: [],
          providerThreads: [baseProviderThread],
          providerTurns: [
            {
              id: turn10Id,
              providerThreadId,
              runAttemptId: attempt10Id,
              nodeId: NodeId.make("node:10"),
              ordinal: PositiveInt.make(10),
              nativeTurnRef: withNativeTurnId
                ? {
                    driver: ProviderDriverKind.make("codex"),
                    nativeId: "codex-turn-10",
                    strength: "strong",
                  }
                : null,
              status: "completed",
              startedAt: NOW,
              completedAt: NOW,
            },
          ],
          nodes: [],
          messages: [],
          turnItems: [],
          visibleTurnItems: [],
          runtimeRequests: [],
          checkpointScopes: [],
          checkpoints: [],
          contextHandoffs: [],
          contextTransfers: [],
          subagents: [],
          plans: [],
          updatedAt: NOW,
        });

        const baseEntry: InlineQuestionStore.InlineQuestionEntryRecord = {
          id: InlineQuestionEntryId.make("iqe:decision"),
          questionId: InlineQuestionId.make("iq:decision"),
          mainThreadId,
          clientRequestId: "req-decision",
          queueOrder: 1,
          userText: "Why?",
          assistantText: "",
          status: "queued",
          executionPath: null,
          snapshotEventLogId: "log-1",
          snapshotEventSequence: 20,
          snapshotMainRunOrdinal: 10,
          snapshotMainRunId: run10Id,
          snapshotNativeForkTurnId: turn10Id,
          snapshotMainItemOrdinal: 20,
          snapshotSourceMessageId: MessageId.make("msg:a10"),
          snapshotSourceDeltaSeq: null,
          snapshotSourceRawOffset: 12,
          snapshotSourceText: null,
          snapshotStreamingItems: null,
          snapshotLegacyMessageIds: null,
          snapshotPriorEntryIds: [],
          snapshotInvalidatedAt: null,
          omittedContextNotice: null,
          ephemeralThreadId: null,
          providerRunId: null,
          errorCode: null,
          errorMessage: null,
          readAt: null,
          createdAt: NOW_ISO,
          startedAt: null,
          completedAt: null,
        };

        const question: InlineQuestionStore.InlineQuestionRecord = {
          id: InlineQuestionId.make("iq:decision"),
          mainThreadId,
          messageId: MessageId.make("msg:a10"),
          turnOrdinal: 10,
          anchorVersion: 1,
          anchorText: "WAL mode",
          anchorStart: 0,
          anchorEnd: 8,
          anchorPrefix: "",
          anchorSuffix: "",
          anchorState: "anchored",
          providerInstanceId: CODEX_INSTANCE,
          modelSelection: CODEX_SELECTION,
          unreadCount: 0,
          resolvedAt: null,
          invalidatedByRollbackAt: null,
          deletedAt: null,
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
        };

        const lockedDecision = yield* InlineQuestionRunner.decideInlineQuestionExecutionPath({
          entry: baseEntry,
          question,
          mainProjection: makeProjection(true),
          driver: ProviderDriverKind.make("codex"),
          capabilities: CodexProviderCapabilities,
          ephemeralThreadId: ThreadId.make("inline-question:iqe:decision"),
          commandPolicy: policy,
        });
        assert.equal(lockedDecision.path, "native_fork");
        assert.equal(lockedDecision.nativeForkTarget?.boundaryTurnId, turn10Id);

        // Missing native turn ID on latest turn: MUST NOT fall back to unlocked tail fork!
        const missingTurnIdDecision = yield* InlineQuestionRunner.decideInlineQuestionExecutionPath(
          {
            entry: baseEntry,
            question,
            mainProjection: makeProjection(false),
            driver: ProviderDriverKind.make("codex"),
            capabilities: CodexProviderCapabilities,
            ephemeralThreadId: ThreadId.make("inline-question:iqe:decision"),
            commandPolicy: policy,
          },
        );
        assert.equal(missingTurnIdDecision.path, "portable_context");

        // Mid-stream snapshot truncation MUST also use portable_context.
        const streamingDecision = yield* InlineQuestionRunner.decideInlineQuestionExecutionPath({
          entry: { ...baseEntry, snapshotSourceText: "Partial reply" },
          question,
          mainProjection: makeProjection(true),
          driver: ProviderDriverKind.make("codex"),
          capabilities: CodexProviderCapabilities,
          ephemeralThreadId: ThreadId.make("inline-question:iqe:decision"),
          commandPolicy: policy,
        });
        assert.equal(streamingDecision.path, "portable_context");

        // F2: Unfinished send-time run (`snapshotNativeForkTurnId === null`) MUST stay on
        // portable_context even if the run completed by dequeue time.
        const unfinishedAtSendDecision =
          yield* InlineQuestionRunner.decideInlineQuestionExecutionPath({
            entry: { ...baseEntry, snapshotNativeForkTurnId: null },
            question,
            mainProjection: makeProjection(true),
            driver: ProviderDriverKind.make("codex"),
            capabilities: CodexProviderCapabilities,
            ephemeralThreadId: ThreadId.make("inline-question:iqe:decision-unfinished"),
            commandPolicy: policy,
          });
        assert.equal(unfinishedAtSendDecision.path, "portable_context");

        // Claude: explicit non-synthetic native message UUID locks native_fork; synthetic `turn:*` falls back to portable_context.
        const claudeInstance = ProviderInstanceId.make("claude");
        const claudeDriver = ProviderDriverKind.make("claudeAgent");
        const makeClaudeProjection = (nativeTurnId: string): OrchestrationV2ThreadProjection => ({
          ...makeProjection(true),
          thread: makeThread(mainThreadId, NOW, {
            projectId: PROJECT_ID,
            title: "Main Claude thread",
            providerInstanceId: claudeInstance,
            modelSelection: { instanceId: claudeInstance, model: "claude-sonnet-4-6" },
            runtimeMode: "full-access",
            activeProviderThreadId: providerThreadId,
          }),
          runs: [
            makeRun(mainThreadId, run10Id, NOW, {
              ordinal: 10,
              status: "completed",
              userMessageId: MessageId.make("msg:u10"),
              providerInstanceId: claudeInstance,
              modelSelection: { instanceId: claudeInstance, model: "claude-sonnet-4-6" },
              providerThreadId,
              completedAt: NOW,
            }),
          ],
          attempts: [
            {
              id: attempt10Id,
              runId: run10Id,
              attemptOrdinal: PositiveInt.make(1),
              rootNodeId: NodeId.make("node:10"),
              providerInstanceId: claudeInstance,
              providerThreadId,
              providerTurnId: turn10Id,
              nativeThreadId: "claude-session-1",
              reason: "initial",
              status: "completed",
              startedAt: NOW,
              completedAt: NOW,
            },
          ],
          providerThreads: [
            makeProviderThread(mainThreadId, providerThreadId, NOW, {
              driver: claudeDriver,
              providerInstanceId: claudeInstance,
              nativeThreadRef: {
                driver: claudeDriver,
                nativeId: "claude-session-1",
                strength: "strong",
              },
              status: "active",
            }),
          ],
          providerTurns: [
            {
              id: turn10Id,
              providerThreadId,
              runAttemptId: attempt10Id,
              nodeId: NodeId.make("node:10"),
              ordinal: PositiveInt.make(10),
              nativeTurnRef: {
                driver: claudeDriver,
                nativeId: nativeTurnId,
                strength: "strong",
              },
              status: "completed",
              startedAt: NOW,
              completedAt: NOW,
            },
          ],
        });
        const claudeQuestion = { ...question, providerInstanceId: claudeInstance };
        const claudeExplicitDecision =
          yield* InlineQuestionRunner.decideInlineQuestionExecutionPath({
            entry: baseEntry,
            question: claudeQuestion,
            mainProjection: makeClaudeProjection("msg_0196abc"),
            driver: claudeDriver,
            capabilities: ClaudeProviderCapabilities,
            ephemeralThreadId: ThreadId.make("inline-question:iqe:claude-explicit"),
            commandPolicy: policy,
          });
        assert.equal(claudeExplicitDecision.path, "native_fork");

        const claudeSyntheticDecision =
          yield* InlineQuestionRunner.decideInlineQuestionExecutionPath({
            entry: baseEntry,
            question: claudeQuestion,
            mainProjection: makeClaudeProjection("turn:10"),
            driver: claudeDriver,
            capabilities: ClaudeProviderCapabilities,
            ephemeralThreadId: ThreadId.make("inline-question:iqe:claude-synthetic"),
            commandPolicy: policy,
          });
        assert.equal(claudeSyntheticDecision.path, "portable_context");

        // Antigravity: only forks live session head (`canForkFromTurn: false`), so MUST always stay on frozen portable_context.
        const agyDecision = yield* InlineQuestionRunner.decideInlineQuestionExecutionPath({
          entry: baseEntry,
          question,
          mainProjection: makeProjection(true),
          driver: ProviderDriverKind.make("antigravity"),
          capabilities: AntigravityProviderCapabilities,
          ephemeralThreadId: ThreadId.make("inline-question:iqe:agy"),
          commandPolicy: policy,
        });
        assert.equal(agyDecision.path, "portable_context");
      }).pipe(Effect.provide(CommandPolicy.layer)),
  );

  it.effect(
    "runs Codex read-only with low reasoningEffort, quarantines third-party MCPs, streams deltas, declines unexpected approvals, and revokes the MCP credential via detach",
    () =>
      Effect.gen(function* () {
        const persistence = makePersistence();
        const observedRuntimePolicies: Array<ProviderAdapter.ProviderAdapterRuntimePolicy> = [];
        const observedSelections: Array<ModelSelection> = [];
        const declinedRequestIds: Array<string> = [];
        const capturedMcpTokens: Array<string> = [];
        const capturedMcpTools: Array<McpProviderSessionTools | undefined> = [];

        const layerEnvironment = Layer.succeed(ServerEnvironment.ServerEnvironment, {
          getEnvironmentId: Effect.succeed(ENV_ID),
          getDescriptor: Effect.succeed(descriptorOf(ENV_ID, "IQ Runner Test")),
        });
        const layerRegistry = McpSessionRegistry.layer.pipe(
          Layer.provide(
            Layer.mergeAll(layerEnvironment, NodeHttpServer.layerTest, NodeCrypto.layer),
          ),
        );
        const layerMcpSessions = McpProviderSessions.layer;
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
        });
        const layerAgentMcps = Layer.succeed(AgentMcpServers.AgentMcpServers, {
          list: Effect.succeed({
            servers: [
              { name: "figma", valuesToEnter: [], dropped: [], sources: [] },
              { name: "bottega", valuesToEnter: [], dropped: [], sources: [] },
            ],
          }),
        });

        const layerFakeAdapters = Layer.effect(
          ProviderAdapterRegistry.ProviderAdapterRegistryV2,
          Effect.gen(function* () {
            const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
            const fakeAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
              driver: ProviderDriverKind.make("codex"),
              instanceId: CODEX_INSTANCE,
              supportsMultipleProviderThreads: true,
              getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
              openSession: (input: ProviderAdapter.ProviderAdapterOpenSessionInput) =>
                Effect.gen(function* () {
                  observedRuntimePolicies.push(input.runtimePolicy);
                  observedSelections.push(input.modelSelection);
                  const sessionCfg = yield* mcpSessions.read(input.threadId);
                  if (sessionCfg !== undefined) {
                    capturedMcpTokens.push(
                      sessionCfg.authorizationHeader.replace(/^Bearer\s+/, ""),
                    );
                    capturedMcpTools.push(sessionCfg.tools);
                  }
                  const eventQueue = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterEvent>();
                  const runtime = {
                    driver: ProviderDriverKind.make("codex"),
                    instanceId: CODEX_INSTANCE,
                    providerSessionId: input.providerSessionId,
                    providerSession: makeProviderSession(input.providerSessionId, NOW, {
                      providerInstanceId: CODEX_INSTANCE,
                      driver: ProviderDriverKind.make("codex"),
                      status: "ready",
                      capabilities: CodexProviderCapabilities,
                    }),
                    events: Stream.fromQueue(eventQueue),
                    subscribeEvents: () =>
                      Effect.succeed({
                        events: Stream.fromQueue(eventQueue),
                        close: Effect.void,
                      }),
                    ensureThread: (ensureInput: ProviderAdapter.ProviderAdapterEnsureThreadInput) =>
                      Effect.succeed(
                        makeProviderThread(
                          ensureInput.threadId,
                          ProviderThreadId.make(`pt:${ensureInput.threadId}`),
                          NOW,
                          {
                            providerInstanceId: CODEX_INSTANCE,
                            driver: ProviderDriverKind.make("codex"),
                            nativeThreadRef: {
                              driver: ProviderDriverKind.make("codex"),
                              nativeId: "native-iq-1",
                              strength: "strong",
                            },
                            status: "active",
                          },
                        ),
                      ),
                    startTurn: (turnInput: ProviderAdapter.ProviderAdapterTurnInput) =>
                      Effect.gen(function* () {
                        const pTurnId = ProviderTurnId.make(`pturn:${turnInput.runId}`);
                        if (
                          turnInput.threadId ===
                          ThreadId.make("inline-question:iqe_f8_rollback_interrupt")
                        ) {
                          yield* Queue.offer(eventQueue, {
                            type: "provider_turn.updated",
                            driver: ProviderDriverKind.make("codex"),
                            threadId: turnInput.threadId,
                            providerTurn: {
                              id: pTurnId,
                              providerThreadId: turnInput.providerThread.id,
                              runAttemptId: turnInput.attemptId,
                              nodeId: turnInput.rootNodeId,
                              ordinal: PositiveInt.make(1),
                              nativeTurnRef: null,
                              status: "running",
                              startedAt: NOW,
                              completedAt: null,
                            },
                          });
                          return;
                        }
                        yield* Queue.offer(eventQueue, {
                          type: "provider_turn.updated",
                          driver: ProviderDriverKind.make("codex"),
                          threadId: turnInput.threadId,
                          providerTurn: {
                            id: pTurnId,
                            providerThreadId: turnInput.providerThread.id,
                            runAttemptId: turnInput.attemptId,
                            nodeId: turnInput.rootNodeId,
                            ordinal: PositiveInt.make(1),
                            nativeTurnRef: null,
                            status: "running",
                            startedAt: NOW,
                            completedAt: null,
                          },
                        });
                        // Simulate an unexpected approval request: runner must auto-decline it.
                        yield* Queue.offer(eventQueue, {
                          type: "runtime_request.updated",
                          driver: ProviderDriverKind.make("codex"),
                          threadId: turnInput.threadId,
                          runtimeRequest: {
                            id: RuntimeRequestId.make("req:unexpected-write"),
                            nodeId: turnInput.rootNodeId,
                            providerTurnId: pTurnId,
                            nativeRequestRef: null,
                            kind: "command",
                            status: "pending",
                            responseCapability: {
                              type: "live",
                              providerSessionId: input.providerSessionId,
                            },
                            createdAt: NOW,
                            resolvedAt: null,
                          },
                        });
                        yield* Queue.offer(eventQueue, {
                          type: "turn_item.updated",
                          driver: ProviderDriverKind.make("codex"),
                          turnItem: makeTurnItem(
                            turnInput.threadId,
                            TurnItemId.make("item:iq-reply"),
                            NOW,
                            {
                              runId: turnInput.runId,
                              nodeId: turnInput.rootNodeId,
                              providerThreadId: turnInput.providerThread.id,
                              ordinal: 1,
                              type: "assistant_message",
                              messageId: MessageId.make("msg:iq-reply"),
                              text: "Hello ",
                              streaming: true,
                              status: "running",
                            },
                          ),
                        });
                        yield* Queue.offer(eventQueue, {
                          type: "turn_item.updated",
                          driver: ProviderDriverKind.make("codex"),
                          turnItem: makeTurnItem(
                            turnInput.threadId,
                            TurnItemId.make("item:iq-reply"),
                            NOW,
                            {
                              runId: turnInput.runId,
                              nodeId: turnInput.rootNodeId,
                              providerThreadId: turnInput.providerThread.id,
                              ordinal: 1,
                              type: "assistant_message",
                              messageId: MessageId.make("msg:iq-reply"),
                              text: "Hello world!",
                              streaming: false,
                              status: "completed",
                            },
                          ),
                        });
                        yield* Queue.offer(eventQueue, {
                          type: "turn.terminal",
                          driver: ProviderDriverKind.make("codex"),
                          providerThreadId: turnInput.providerThread.id,
                          providerTurnId: pTurnId,
                          runOrdinal: 1 as never,
                          status:
                            turnInput.threadId === ThreadId.make("inline-question:iqe:interrupted")
                              ? "interrupted"
                              : "completed",
                          failure: null,
                          threadDisposition: "reusable",
                        });
                      }),
                    interruptTurn: () => Effect.void,
                    respondToRuntimeRequest: (
                      req: ProviderAdapter.ProviderAdapterRuntimeRequestResponseInput,
                    ) =>
                      Effect.sync(() => {
                        declinedRequestIds.push(`${req.requestId}:${req.decision ?? ""}`);
                      }),
                    unloadThread: () => Effect.void,
                    close: Effect.void,
                  } as unknown as ProviderAdapter.ProviderAdapterSessionRuntime;
                  return runtime;
                }),
              closeInstance: Effect.void,
            } as unknown as ProviderAdapter.ProviderAdapter["Service"];

            return ProviderAdapterRegistry.ProviderAdapterRegistryV2.of({
              get: () => Effect.succeed(fakeAdapter),
              list: Effect.succeed([fakeAdapter]),
            } as unknown as ProviderAdapterRegistry.ProviderAdapterRegistryV2["Service"]);
          }),
        ).pipe(Layer.provide(layerMcpSessions));

        const sharedDeps = Layer.mergeAll(
          CommandOutputHub.layer,
          layerRegistry,
          layerMcpSessions,
          layerFakeAdapters,
          ProviderInstanceRegistry.layerEmpty,
          ProviderInstallationGate.layer.pipe(Layer.provide(ProviderInstanceRegistry.layerEmpty)),
          ThreadCommandExecutor.layer,
          ThreadViewers.layer,
          layerSettings,
          layerAgentMcps,
          layerRealGit,
          CommandPolicy.layer,
        ).pipe(
          Layer.provideMerge(persistence),
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        );
        const layerSessionManager = ProviderSessionManager.layer.pipe(
          Layer.provide(
            Layer.mergeAll(ProviderEventIngestor.layer, AgentPullRequestEnds.layer).pipe(
              Layer.provideMerge(sharedDeps),
            ),
          ),
        );
        const layerRunner = InlineQuestionRunner.layer.pipe(
          Layer.provide(Layer.mergeAll(sharedDeps, layerSessionManager)),
        );
        const testLayer = Layer.mergeAll(sharedDeps, layerSessionManager, layerRunner);

        yield* Effect.gen(function* () {
          const eventSink = yield* EventSink.EventSinkV2;
          const iqStore = yield* InlineQuestionStore.InlineQuestionStore;
          const iqSnapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;
          const runner = yield* InlineQuestionRunner.InlineQuestionRunner;
          const mcpRegistry = yield* McpSessionRegistry.McpSessionRegistry;

          const mainThreadId = ThreadId.make("thread:runner-e2e");
          const msgA1 = MessageId.make("msg:a1");
          const run1 = RunId.make("run:1");
          yield* eventSink.write({
            events: [
              threadCreatedEvent(
                "ev:t1",
                makeThread(mainThreadId, NOW, {
                  projectId: PROJECT_ID,
                  title: "Main",
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  runtimeMode: "full-access",
                }),
              ),
              runEvent(
                "ev:r1",
                "run.created",
                makeRun(mainThreadId, run1, NOW, {
                  ordinal: 1,
                  status: "completed",
                  userMessageId: MessageId.make("msg:u1"),
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  completedAt: NOW,
                }),
              ),
              turnItemUpdatedEvent(
                "ev:a1",
                makeTurnItem(mainThreadId, TurnItemId.make("item:a1"), NOW, {
                  type: "assistant_message",
                  runId: run1,
                  ordinal: 2,
                  status: "completed",
                  messageId: msgA1,
                  text: "WAL mode enables concurrent readers.",
                  streaming: false,
                }),
              ),
            ],
          });

          const snap = yield* iqSnapshot.captureFrozenSnapshot({
            mainThreadId,
            clientSnapshot: {
              appliedSequence: 3 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 36 as never,
            },
          });

          const questionId = InlineQuestionId.make("iq:e2e-1");
          const entryId = InlineQuestionEntryId.make("iqe:e2e-1");
          yield* iqStore.createFirstQuestionAndEntry({
            questionId,
            entryId,
            mainThreadId,
            clientRequestId: "req-e2e-1",
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "WAL mode" as never,
              start: 0 as never,
              end: 8 as never,
              prefix: "",
              suffix: " enables",
            },
            userText: "Explain WAL mode briefly.",
            providerInstanceId: CODEX_INSTANCE,
            modelSelection: CODEX_SELECTION,
            snapshot: snap.frozenFields,
            now: NOW_ISO,
          });

          const statuses: Array<string> = [];
          const deltas: Array<{ readonly offset: number; readonly delta: string }> = [];

          yield* runner.runEntry({
            mainThreadId,
            entryId,
            callbacks: {
              onStatus: (ev) =>
                Effect.sync(() => {
                  statuses.push(ev.status);
                }),
              onDelta: (ev) =>
                Effect.sync(() => {
                  deltas.push({ offset: ev.textOffset, delta: ev.delta });
                }),
            },
          });

          // 1. Codex read-only runtime policy + low reasoningEffort enforced.
          assert.equal(observedRuntimePolicies[0]?.runtimeMode, "approval-required");
          assert.equal(observedRuntimePolicies[0]?.approvalPolicy, "never");
          assert.deepEqual(observedRuntimePolicies[0]?.sandboxPolicy, { type: "readOnly" });
          assert.isTrue(
            observedSelections[0]?.options?.some(
              (opt) => opt.id === "reasoningEffort" && opt.value === "low",
            ),
          );

          // 2. Third-party Bottega MCPs & agent-native MCPs quarantined (built-in bottega kept).
          assert.deepEqual(capturedMcpTools[0]?.servers, []);
          assert.include(capturedMcpTools[0]?.disabledAgentMcpServers ?? [], "linear");
          assert.include(capturedMcpTools[0]?.disabledAgentMcpServers ?? [], "figma");
          assert.notInclude(capturedMcpTools[0]?.disabledAgentMcpServers ?? [], "bottega");

          // 3. Unexpected approval request auto-declined.
          assert.deepEqual(declinedRequestIds, ["req:unexpected-write:decline"]);

          // 4. Streaming deltas emitted with exact UTF-16 offsets and persisted final answer + unread.
          assert.deepEqual(deltas, [
            { offset: 0, delta: "Hello " },
            { offset: 6, delta: "world!" },
          ]);
          assert.include(statuses, "running");
          assert.include(statuses, "streaming");
          assert.equal(statuses.at(-1), "completed");

          const storedEntry = yield* iqStore.getEntry({ mainThreadId, entryId });
          assert.equal(storedEntry.status, "completed");
          assert.equal(storedEntry.assistantText, "Hello world!");
          const storedQuestion = yield* iqStore.getQuestion({ mainThreadId, questionId });
          assert.equal(storedQuestion.unreadCount, 1);

          // 5. Per-entry MCP credential was deterministically revoked via detach({ revokeMcpCredential: true }).
          assert.equal(capturedMcpTokens.length, 1);
          const resolvedAfterFinish = yield* mcpRegistry.resolve(capturedMcpTokens[0]!);
          assert.isUndefined(resolvedAfterFinish);
          assert.equal(BOTTEGA_INLINE_QUESTION_TOOLS.history, "bottega_inline_question_history");

          // Provider interruptions should be distinct from a reader pressing Stop, including on reopen.
          const interrupted = InlineQuestionEntryId.make("iqe:interrupted");
          yield* iqStore.createFollowUpEntry({
            mainThreadId,
            questionId,
            entryId: interrupted,
            clientRequestId: "req-interrupted",
            userText: "What happens if the writer stops?",
            visiblePriorEntryIds: [entryId],
            snapshot: snap.frozenFields,
            now: NOW_ISO,
          });
          const interruptions: string[] = [];
          yield* runner.runEntry({
            mainThreadId,
            entryId: interrupted,
            callbacks: {
              onStatus: (event) =>
                Effect.sync(() => {
                  if (event.errorCode) interruptions.push(event.errorCode);
                }),
              onDelta: () => Effect.void,
            },
          });
          const stopped = yield* iqStore.getEntry({ mainThreadId, entryId: interrupted });
          assert.equal(stopped.status, "cancelled");
          assert.equal(stopped.errorCode, "interrupted");
          assert.deepEqual(interruptions, ["interrupted"]);

          // F8: Interrupting a running entry after rollback has persisted `failed(snapshot_unavailable)`
          // must preserve that invalidated terminal state rather than overwriting it with `cancelled`.
          const f8EntryId = InlineQuestionEntryId.make("iqe_f8_rollback_interrupt");
          const f8QuestionId = InlineQuestionId.make("iq_f8_rollback_interrupt");
          yield* iqStore.createFirstQuestionAndEntry({
            questionId: f8QuestionId,
            entryId: f8EntryId,
            mainThreadId,
            clientRequestId: "req-f8-rollback",
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "WAL mode" as never,
              start: 0 as never,
              end: 8 as never,
              prefix: "",
              suffix: " enables",
            },
            userText: "Rollback while running",
            providerInstanceId: CODEX_INSTANCE,
            modelSelection: CODEX_SELECTION,
            snapshot: snap.frozenFields,
            now: NOW_ISO,
          });

          const f8Running = yield* Deferred.make<void>();
          const f8Statuses: Array<string> = [];
          const f8Fiber = yield* runner
            .runEntry({
              mainThreadId,
              entryId: f8EntryId,
              callbacks: {
                onStatus: (ev) =>
                  Effect.gen(function* () {
                    f8Statuses.push(ev.status);
                    if (ev.status === "running") {
                      yield* Deferred.succeed(f8Running, undefined).pipe(Effect.ignore);
                    }
                  }),
                onDelta: () => Effect.void,
              },
            })
            .pipe(Effect.forkChild);

          yield* Deferred.await(f8Running);
          // Persist rollback invalidation BEFORE interrupting the runner fiber.
          yield* iqStore.markRollbackInvalidated({
            mainThreadId,
            rolledBackToRunOrdinal: 0,
            now: NOW_ISO,
          });
          yield* Fiber.interrupt(f8Fiber);

          const afterRollbackInterrupt = yield* iqStore.getEntry({
            mainThreadId,
            entryId: f8EntryId,
          });
          assert.equal(afterRollbackInterrupt.status, "failed");
          assert.equal(afterRollbackInterrupt.errorCode, "snapshot_unavailable");
          assert.notInclude(f8Statuses, "cancelled");
        }).pipe(Effect.provide(testLayer));
      }),
  );
});

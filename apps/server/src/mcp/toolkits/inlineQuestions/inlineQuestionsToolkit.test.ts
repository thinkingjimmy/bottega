/**
 * [INPUT]: Production `InlineQuestionsToolkit`, `InlineQuestionsHandlers`, `McpHttpServer`, `McpSessionRegistry`, `McpToolAccess`, `InlineQuestionSnapshot`, and `InlineQuestionStore`.
 * [OUTPUT]: HTTP and in-process MCP tests proving per-entry allowlist enforcement (`deferred-proxy` & `t3-direct-tools`), server-side rejection of disallowed tools and `tool_call`, Base instructions omission, immediate revocation, and ordinary-thread isolation.
 * [POS]: Security and MCP boundary test suite for Bottega Inline Questions (PR 1).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  IsoDateTime,
  MessageId,
  NonBlankString,
  NonNegativeInt,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_INLINE_QUESTION_TOOLS,
  InlineQuestionEntryId,
  InlineQuestionId,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  MCP_DIRECT_TOOLS_HEADER,
  MCP_TOOL_EXPOSURE_HEADER,
} from "@t3tools/provider-core/server/mcpSession";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpRouter from "effect/http/HttpRouter";

import {
  makePersistenceLayers,
  makeRun,
  makeThread,
  makeTurnItem,
  runEvent,
  TEST_MODEL_SELECTION,
  TEST_PROVIDER_INSTANCE_ID,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../../../testkit/PersistenceFixtures.ts";
import * as InlineQuestionSnapshot from "../../../bottega/inlineQuestions/InlineQuestionSnapshot.ts";
import * as InlineQuestionStore from "../../../bottega/inlineQuestions/InlineQuestionStore.ts";
import * as ServerEnvironment from "../../../environment/ServerEnvironment.ts";
import * as EventSink from "../../../orchestration-v2/EventSink.ts";
import * as ProjectionStore from "../../../orchestration-v2/ProjectionStore.ts";
import { descriptorOf } from "../../../peer/PeerLinks.testkit.ts";
import * as OrchestrationEventStore from "../../../persistence/OrchestrationEventStore.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpSessionRegistry from "../../McpSessionRegistry.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as InlineQuestionsHandlers from "./handlers.ts";
import { InlineQuestionsToolkit } from "./tools.ts";

const ENV_ID = EnvironmentId.make("env-iq-mcp-test");
const ENV_DESCRIPTOR = descriptorOf(ENV_ID, "Inline Questions MCP Test");
const NOW = DateTime.makeUnsafe("2026-12-26T00:00:00.000Z");
const ISO_NOW = IsoDateTime.make("2026-12-26T00:00:00.000Z");

const ProbeStandardToolkit = Toolkit.make(
  Tool.make("t3_thread_read", {
    description: "Standard thread read tool.",
    parameters: Schema.Struct({ threadId: Schema.String }),
    success: Schema.Struct({ ok: Schema.Boolean }),
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext.McpInvocationContext],
  }),
  Tool.make("delegate_task", {
    description: "Standard delegation tool.",
    parameters: Schema.Struct({ task: Schema.String }),
    success: Schema.Struct({ ok: Schema.Boolean }),
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext.McpInvocationContext],
  }).annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
);

const layerProbeStandardHandlers = McpToolAccess.toLayer(ProbeStandardToolkit, {
  t3_thread_read: McpToolAccess.reads(() => Effect.succeed({ ok: true })),
  delegate_task: McpToolAccess.readsAsCaller(() => Effect.succeed({ ok: true })),
});

const postMcp = (
  httpClient: HttpClient.HttpClient,
  method: string,
  params: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
) =>
  httpClient.post("/mcp", {
    headers: {
      accept: "application/json, text/event-stream",
      "mcp-method": method,
      "mcp-protocol-version": "2026-07-28",
      ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
      ...extraHeaders,
    },
    body: HttpBody.text(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
            "io.modelcontextprotocol/clientInfo": { name: "iq-mcp-test", version: "1.0.0" },
          },
        },
      }),
      "application/json",
    ),
  });

describe("InlineQuestionsToolkit & McpHttpServer isolation", () => {
  it.effect(
    "exposes only bottega_inline_question_history across deferred-proxy and direct modes, rejects all other tools and tool_call, omits Base instructions, and enforces per-entry snapshot & revocation",
    () =>
      Effect.gen(function* () {
        const persistence = makePersistenceLayers();
        const layerRawEventStore = OrchestrationEventStore.layer.pipe(
          Layer.provide(persistence.layerDatabase),
        );
        const layerIqStore = InlineQuestionStore.layer.pipe(
          Layer.provide(persistence.layerDatabase),
        );
        const layerIqSnapshot = InlineQuestionSnapshot.layer.pipe(
          Layer.provide(Layer.mergeAll(persistence.layerStores, layerRawEventStore, layerIqStore)),
        );
        const layerEnvironment = Layer.succeed(ServerEnvironment.ServerEnvironment, {
          getEnvironmentId: Effect.succeed(ENV_ID),
          getDescriptor: Effect.succeed(ENV_DESCRIPTOR),
        });
        const layerRegistry = McpSessionRegistry.layer.pipe(
          Layer.provide(layerEnvironment),
          Layer.provide(NodeCrypto.layer),
        );

        const baseContext = yield* Layer.build(
          Layer.mergeAll(
            persistence.layerAll,
            layerRawEventStore,
            layerIqStore,
            layerIqSnapshot,
            layerRegistry,
          ).pipe(Layer.provide(NodeCrypto.layer)),
        );

        const eventSink = Context.get(baseContext, EventSink.EventSinkV2);
        const projections = Context.get(baseContext, ProjectionStore.ProjectionStoreV2);
        const iqStore = Context.get(baseContext, InlineQuestionStore.InlineQuestionStore);
        const iqSnapshot = Context.get(baseContext, InlineQuestionSnapshot.InlineQuestionSnapshot);
        const registry = Context.get(baseContext, McpSessionRegistry.McpSessionRegistry);

        // Seed Turn 1, freeze entry 1, then seed Turn 2, freeze entry 2.
        const mainThreadId = ThreadId.make("thread-mcp-iq-main");
        const hiddenBranchId = ThreadId.make("thread-mcp-iq-hidden");
        const msg1Id = MessageId.make("msg:asst:1");
        const msg2Id = MessageId.make("msg:asst:2");
        yield* eventSink.write({
          events: [
            threadCreatedEvent("ev:iqmcp:create", makeThread(mainThreadId, NOW)),
            runEvent(
              "ev:iqmcp:run1",
              "run.created",
              makeRun(mainThreadId, RunId.make("run:iqmcp:1"), NOW, {
                ordinal: 1,
                userMessageId: MessageId.make("msg:user:1"),
              }),
            ),
            turnItemUpdatedEvent(
              "ev:iqmcp:u1",
              makeTurnItem(mainThreadId, TurnItemId.make("item:u1"), NOW, {
                type: "user_message",
                createdBy: "user",
                creationSource: "web",
                runId: RunId.make("run:iqmcp:1"),
                ordinal: 1,
                messageId: MessageId.make("msg:user:1"),
                inputIntent: "turn_start",
                text: "Turn 1 prompt",
                attachments: [],
              }),
            ),
            turnItemUpdatedEvent(
              "ev:iqmcp:a1",
              makeTurnItem(mainThreadId, TurnItemId.make("item:a1"), NOW, {
                type: "assistant_message",
                runId: RunId.make("run:iqmcp:1"),
                ordinal: 2,
                messageId: msg1Id,
                text: "Turn 1 alpha fact.",
                streaming: false,
              }),
            ),
          ],
        });
        const snap1 = yield* projections.getThreadSnapshot(mainThreadId);
        const captured1 = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(snap1.snapshotSequence),
            sourceMessageId: msg1Id,
            sourceRawTextEndOffset: NonNegativeInt.make("Turn 1 alpha fact.".length),
          },
        });
        const questionId = InlineQuestionId.make("iq_mcp_1");
        const entry1Id = InlineQuestionEntryId.make("iqe_mcp_1");
        yield* iqStore.createFirstQuestionAndEntry({
          questionId,
          entryId: entry1Id,
          mainThreadId,
          clientRequestId: "mcp-req-1",
          anchor: {
            messageId: msg1Id,
            turnOrdinal: NonNegativeInt.make(1),
            text: NonBlankString.make("alpha"),
            start: NonNegativeInt.make(7),
            end: NonNegativeInt.make(12),
            prefix: "Turn 1 ",
            suffix: " fact.",
          },
          userText: "Explain alpha",
          providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
          modelSelection: TEST_MODEL_SELECTION,
          snapshot: captured1.frozenFields,
          now: ISO_NOW,
        });

        // Turn 2 arrives after entry 1 was sent!
        yield* eventSink.write({
          events: [
            runEvent(
              "ev:iqmcp:run2",
              "run.created",
              makeRun(mainThreadId, RunId.make("run:iqmcp:2"), NOW, {
                ordinal: 2,
                userMessageId: MessageId.make("msg:user:2"),
              }),
            ),
            turnItemUpdatedEvent(
              "ev:iqmcp:u2",
              makeTurnItem(mainThreadId, TurnItemId.make("item:u2"), NOW, {
                type: "user_message",
                createdBy: "user",
                creationSource: "web",
                runId: RunId.make("run:iqmcp:2"),
                ordinal: 3,
                messageId: MessageId.make("msg:user:2"),
                inputIntent: "turn_start",
                text: "Turn 2 prompt",
                attachments: [],
              }),
            ),
            turnItemUpdatedEvent(
              "ev:iqmcp:a2",
              makeTurnItem(mainThreadId, TurnItemId.make("item:a2"), NOW, {
                type: "assistant_message",
                runId: RunId.make("run:iqmcp:2"),
                ordinal: 4,
                messageId: msg2Id,
                text: "Turn 2 BETA_AFTER_ENTRY_1 secret.",
                streaming: false,
              }),
            ),
          ],
        });
        const snap2 = yield* projections.getThreadSnapshot(mainThreadId);
        const captured2 = yield* iqSnapshot.captureFrozenSnapshot({
          mainThreadId,
          clientSnapshot: {
            appliedSequence: NonNegativeInt.make(snap2.snapshotSequence),
            sourceMessageId: msg1Id,
            sourceRawTextEndOffset: NonNegativeInt.make("Turn 1 alpha fact.".length),
          },
        });
        const entry2Id = InlineQuestionEntryId.make("iqe_mcp_2");
        yield* iqStore.createFollowUpEntry({
          entryId: entry2Id,
          mainThreadId,
          questionId,
          clientRequestId: "mcp-req-2",
          userText: "Follow up after Turn 2",
          visiblePriorEntryIds: [],
          snapshot: captured2.frozenFields,
          now: ISO_NOW,
        });

        // Mount HTTP MCP server with ProbeStandardToolkit + InlineQuestionsToolkit + layerToolSearch.
        const layerServer = McpHttpServer.layerMcpTransport(
          Layer.mergeAll(
            McpHttpServer.toolkitRegistration(ProbeStandardToolkit, layerProbeStandardHandlers),
            McpHttpServer.toolkitRegistration(
              InlineQuestionsToolkit,
              InlineQuestionsHandlers.layer,
            ),
            McpHttpServer.layerToolSearch,
          ),
        ).pipe(
          Layer.provide(ServerSettings.layerTest()),
          Layer.provide(Layer.succeedContext(baseContext)),
        );
        yield* HttpRouter.serve(layerServer, {
          disableListenLog: true,
          disableLogger: true,
        }).pipe(Layer.build);

        const baseHttp = yield* HttpClient.HttpClient;

        // Issue inline question credential for entry 1 and an ordinary credential for mainThreadId.
        const iqCred1 = yield* registry.issue({
          threadId: hiddenBranchId,
          providerInstanceId: ProviderInstanceId.make("antigravity"),
          inlineQuestion: {
            mainThreadId,
            entryId: entry1Id,
            snapshotEventSequence: snap1.snapshotSequence,
            allowedToolNames: new Set([BOTTEGA_INLINE_QUESTION_TOOLS.history]),
          },
        });
        const iqToken1 = iqCred1.config.authorizationHeader.slice("Bearer ".length);
        const iqClient1 = baseHttp.pipe(
          HttpClient.mapRequest(HttpClientRequest.bearerToken(iqToken1)),
        );

        const ordinaryCred = yield* registry.issue({
          threadId: mainThreadId,
          providerInstanceId: ProviderInstanceId.make("codex"),
        });
        const ordinaryToken = ordinaryCred.config.authorizationHeader.slice("Bearer ".length);
        const ordinaryClient = baseHttp.pipe(
          HttpClient.mapRequest(HttpClientRequest.bearerToken(ordinaryToken)),
        );

        // 1. Discovery omits Base instructions for inline question sessions (while ordinary threads keep them).
        const iqDiscover = (yield* (yield* postMcp(iqClient1, "server/discover", {})).json) as {
          result: { instructions?: string };
        };
        expect(iqDiscover.result.instructions).toBeUndefined();

        const ordinaryDiscover = (yield* (yield* postMcp(ordinaryClient, "server/discover", {}))
          .json) as { result: { instructions?: string } };
        expect(ordinaryDiscover.result.instructions).toContain("bottega_base_list_tables");

        // 2. tools/list under default, deferred-proxy (Antigravity), and t3-direct-tools=1 (Codex) ONLY lists bottega_inline_question_history.
        for (const headers of [
          {},
          { [MCP_TOOL_EXPOSURE_HEADER]: "deferred-proxy" },
          { [MCP_DIRECT_TOOLS_HEADER]: "1" },
        ]) {
          const listRes = (yield* (yield* postMcp(iqClient1, "tools/list", {}, headers)).json) as {
            result: { tools: ReadonlyArray<{ name: string }> };
          };
          expect(listRes.result.tools.map((t) => t.name)).toEqual([
            BOTTEGA_INLINE_QUESTION_TOOLS.history,
          ]);
        }

        // 3. Ordinary thread never sees bottega_inline_question_history and cannot call it directly.
        const ordinaryList = (yield* (yield* postMcp(ordinaryClient, "tools/list", {})).json) as {
          result: { tools: ReadonlyArray<{ name: string }> };
        };
        expect(ordinaryList.result.tools.map((t) => t.name)).not.toContain(
          BOTTEGA_INLINE_QUESTION_TOOLS.history,
        );
        const ordinaryDirectCall = (yield* (yield* postMcp(ordinaryClient, "tools/call", {
          name: BOTTEGA_INLINE_QUESTION_TOOLS.history,
          arguments: { mode: "search", query: "alpha" },
        })).json) as { error?: { message: string }; result?: { isError?: boolean } };
        expect(
          ordinaryDirectCall.error !== undefined || ordinaryDirectCall.result?.isError === true,
        ).toBe(true);

        // 4. Inline question credential 1 sees Turn 1 alpha fact, NEVER Turn 2 BETA_AFTER_ENTRY_1.
        const alphaCall = (yield* (yield* postMcp(iqClient1, "tools/call", {
          name: BOTTEGA_INLINE_QUESTION_TOOLS.history,
          arguments: { mode: "search", query: "alpha" },
        })).json) as {
          error?: unknown;
          result?: {
            isError?: boolean;
            structuredContent: { status: string; totalMatches: number };
          };
        };
        expect(alphaCall.error).toBeUndefined();
        expect(alphaCall.result?.isError).not.toBe(true);
        expect(alphaCall.result?.structuredContent).toMatchObject({
          status: "ok",
          totalMatches: 1,
        });

        const betaCall1 = (yield* (yield* postMcp(iqClient1, "tools/call", {
          name: BOTTEGA_INLINE_QUESTION_TOOLS.history,
          arguments: { mode: "search", query: "BETA_AFTER_ENTRY_1" },
        })).json) as {
          result: {
            isError?: boolean;
            structuredContent: { status: string; totalMatches: number };
          };
        };
        expect(betaCall1.result.structuredContent).toMatchObject({ status: "ok", totalMatches: 0 });

        // 5. Direct calls to disallowed tools (`t3_thread_read`, `delegate_task`, `tool_search`, `tool_call`) are all rejected.
        for (const forbidden of [
          { name: "t3_thread_read", arguments: { threadId: mainThreadId } },
          { name: "delegate_task", arguments: { task: "escape" } },
          { name: "tool_search", arguments: { query: "thread" } },
          {
            name: "tool_call",
            arguments: { name: "t3_thread_read", arguments: { threadId: mainThreadId } },
          },
        ]) {
          const denied = (yield* (yield* postMcp(iqClient1, "tools/call", forbidden)).json) as {
            error?: unknown;
            result?: { isError?: boolean };
          };
          expect(denied.error !== undefined || denied.result?.isError === true).toBe(true);
        }

        // 6. Entry 2's credential sees Turn 2 BETA_AFTER_ENTRY_1, while revoking entry 1 immediately yields 401.
        const iqCred2 = yield* registry.issue({
          threadId: hiddenBranchId,
          providerInstanceId: ProviderInstanceId.make("antigravity"),
          inlineQuestion: {
            mainThreadId,
            entryId: entry2Id,
            snapshotEventSequence: snap2.snapshotSequence,
            allowedToolNames: new Set([BOTTEGA_INLINE_QUESTION_TOOLS.history]),
          },
        });
        const iqToken2 = iqCred2.config.authorizationHeader.slice("Bearer ".length);
        const iqClient2 = baseHttp.pipe(
          HttpClient.mapRequest(HttpClientRequest.bearerToken(iqToken2)),
        );
        const betaCall2 = (yield* (yield* postMcp(iqClient2, "tools/call", {
          name: BOTTEGA_INLINE_QUESTION_TOOLS.history,
          arguments: { mode: "search", query: "BETA_AFTER_ENTRY_1" },
        })).json) as {
          result: {
            isError?: boolean;
            structuredContent: { status: string; totalMatches: number };
          };
        };
        expect(betaCall2.result.structuredContent).toMatchObject({ status: "ok", totalMatches: 1 });

        yield* registry.revokeProviderSession(iqCred1.config.providerSessionId);
        const revokedRes = yield* postMcp(iqClient1, "tools/list", {});
        expect(revokedRes.status).toBe(401);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(NodeHttpServer.layerTest, NodeServices.layer, NodeCrypto.layer),
        ),
      ),
  );

  it.effect(
    "blocks standard McpToolAccess declarations at handler level even without visibility middleware",
    () =>
      Effect.gen(function* () {
        const server = yield* McpServer.McpServer;
        const client = McpSchema.McpServerClient.of({
          clientId: 1,
          protocolVersion: "2025-06-18",
          clientCapabilities: {},
          clientInfo: { name: "in-process-iq-test", version: "1" },
          initializePayload: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "in-process-iq-test", version: "1" },
          },
          getClient: Effect.die("unused"),
        });
        const iqScope: McpInvocationContext.McpInvocationScope = {
          environmentId: ENV_ID,
          requestNamespace: "iq-in-process",
          thread: {
            threadId: ThreadId.make("thread-hidden"),
            providerSessionId: "iq-in-process",
            providerInstanceId: TEST_PROVIDER_INSTANCE_ID,
          },
          client: undefined,
          capabilities: new Set(),
          issuedAt: 0,
          inlineQuestion: {
            mainThreadId: ThreadId.make("thread-main"),
            entryId: InlineQuestionEntryId.make("iqe_1"),
            snapshotEventSequence: 5,
            allowedToolNames: new Set([BOTTEGA_INLINE_QUESTION_TOOLS.history]),
          },
        };

        const result = yield* server
          .callTool({ name: "t3_thread_read", arguments: { threadId: "thread-main" } })
          .pipe(
            Effect.provideService(McpSchema.McpServerClient, client),
            Effect.provideService(McpInvocationContext.McpInvocationContext, iqScope),
          );
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toContain("capability_denied");
      }).pipe(
        Effect.provide(
          McpHttpServer.toolkitRegistration(ProbeStandardToolkit, layerProbeStandardHandlers).pipe(
            Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
            Layer.provide(NodeCrypto.layer),
          ),
        ),
      ),
  );
});

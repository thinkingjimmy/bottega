/**
 * [INPUT]: Production `ActionsToolkit` + `ActionsHandlers.layer` mounted on `layerInProcessMcpServer` with real in-memory thread/action adapters.
 * [OUTPUT]: Tests verifying `bottega_register_actions` is offered to live main threads (including `plan` mode), hidden from outside clients and subagents, validates `launch_thread` omitting `runtimeMode`, and returns structured registration results.
 * [POS]: MCP boundary test suite for the deferred `bottega_register_actions` tool.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_ACTION_TOOLS } from "@t3tools/contracts/bottega";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";

import { ActionService } from "../../../bottega/actions/ActionService.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { layerInProcessMcpServer, toolkitRegistration } from "../../McpHttpServer.ts";
import { McpInvocationContext, type McpInvocationScope } from "../../McpInvocationContext.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as ActionsHandlers from "./handlers.ts";
import { ActionsToolkit } from "./tools.ts";

const ENV_ID = EnvironmentId.make("actions-toolkit-env");
const mainThread = liveThreadShell(ThreadId.make("actions-mcp-main"));
const planThread = liveThreadShell(ThreadId.make("actions-mcp-plan"), { interactionMode: "plan" });
const subagentThread = {
  ...liveThreadShell(ThreadId.make("actions-mcp-sub")),
  parentThreadId: mainThread.id,
};

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "actions-toolkit-test", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "actions-toolkit-test", version: "1" },
  },
  getClient: Effect.die("No transport is needed for an in-process MCP tool."),
});

const registeredCalls: Array<unknown> = [];

const threadStore = {
  getThreadShell: (id: ThreadId) =>
    Effect.succeed([mainThread, planThread, subagentThread].find((t) => t.id === id) ?? null),
} as unknown as ThreadManagementService["Service"];

const actionServiceAdapter = {
  registerActions: (
    _scope: McpInvocationScope,
    input: { readonly actions: ReadonlyArray<{ readonly key: string; readonly label: string }> },
  ) =>
    Effect.sync(() => {
      registeredCalls.push(input);
      return {
        registered: input.actions.map((item, idx) => ({
          key: item.key,
          actionId: `act_test0000000${idx + 1}`,
          anchorUrl: `http://bottega.localhost/action/act_test0000000${idx + 1}`,
          markdown: `[${item.label}](http://bottega.localhost/action/act_test0000000${idx + 1})`,
        })),
        instruction: "Place each link beneath its section.",
      };
    }),
} as unknown as ActionService["Service"];

const testLayer = toolkitRegistration(ActionsToolkit, ActionsHandlers.layer).pipe(
  Layer.provideMerge(layerInProcessMcpServer),
  Layer.provide(NodeCrypto.layer),
  Layer.provide(
    Layer.mergeAll(
      Layer.succeed(ThreadManagementService, threadStore),
      Layer.succeed(ActionService, actionServiceAdapter),
    ),
  ),
);

function makeScope(
  opts:
    | { readonly kind: "thread"; readonly thread: typeof mainThread; readonly subagent?: boolean }
    | { readonly kind: "client" },
): McpInvocationScope {
  if (opts.kind === "client") {
    return {
      environmentId: ENV_ID,
      requestNamespace: "actions-toolkit-test",
      thread: undefined,
      client: {
        sessionId: "outside-sess",
        label: "Outside Client",
        access: "full-access",
      },
      issuedAt: 0,
      capabilities: new Set(),
    };
  }
  return {
    environmentId: ENV_ID,
    requestNamespace: "actions-toolkit-test",
    thread: {
      threadId: opts.thread.id,
      providerSessionId: "actions-toolkit-test",
      providerInstanceId: opts.thread.providerInstanceId,
      ...(opts.subagent ? { subagent: true } : {}),
    },
    client: undefined,
    issuedAt: 0,
    capabilities: new Set(),
  };
}

it.effect(
  "exposes bottega_register_actions to live main/plan threads and hides it from outside clients and subagents",
  () =>
    Effect.gen(function* () {
      const server = yield* McpServer.McpServer;

      const isEnabledForScope = (scope: McpInvocationScope) =>
        Effect.sync(() => {
          const entry = server.tools.find(
            ({ tool }) => tool.name === BOTTEGA_ACTION_TOOLS.register,
          );
          if (!entry) return false;
          const enabledWhen = Context.getOrUndefined(entry.annotations, McpSchema.EnabledWhen);
          return enabledWhen ? enabledWhen(client.initializePayload) : true;
        }).pipe(
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.provideService(McpInvocationContext, scope),
        );

      expect(yield* isEnabledForScope(makeScope({ kind: "thread", thread: mainThread }))).toBe(
        true,
      );
      expect(yield* isEnabledForScope(makeScope({ kind: "thread", thread: planThread }))).toBe(
        true,
      );
      expect(
        yield* isEnabledForScope(
          makeScope({ kind: "thread", thread: subagentThread, subagent: true }),
        ),
      ).toBe(false);
      expect(yield* isEnabledForScope(makeScope({ kind: "client" }))).toBe(false);

      registeredCalls.length = 0;
      const mainScope = makeScope({ kind: "thread", thread: mainThread });
      const accepted = yield* server
        .callTool({
          name: BOTTEGA_ACTION_TOOLS.register,
          arguments: {
            actions: [
              {
                key: "new_triage",
                label: "Start triage thread",
                action: {
                  kind: "launch_thread",
                  projectId: ProjectId.make("proj-1"),
                  title: "Triage checkout",
                  message: "Inspect 502 logs",
                },
              },
            ],
          },
        })
        .pipe(
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.provideService(McpInvocationContext, mainScope),
        );

      expect(accepted.isError).not.toBe(true);
      expect(registeredCalls).toHaveLength(1);
      expect(JSON.stringify(accepted.structuredContent)).toContain(
        "http://bottega.localhost/action/act_test00000001",
      );

      // Calling from a subagent is refused at the MCP server layer because EnabledWhen hides the tool
      const subagentRejected = yield* server
        .callTool({
          name: BOTTEGA_ACTION_TOOLS.register,
          arguments: {
            actions: [
              {
                key: "follow",
                label: "Run",
                action: {
                  kind: "followup_prompt",
                  prompt: "Run",
                },
              },
            ],
          },
        })
        .pipe(
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.provideService(
            McpInvocationContext,
            makeScope({ kind: "thread", thread: subagentThread, subagent: true }),
          ),
          Effect.flip,
        );
      expect(subagentRejected).toMatchObject({ _tag: "InvalidParams" });
    }).pipe(Effect.provide(testLayer)),
);

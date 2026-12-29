/**
 * [INPUT]: In-process MCP and a real invocation scope.
 * [OUTPUT]: Regression checks for legacy SQL and unbound Base tool calls.
 * [POS]: Tests the public toolkit boundary independently of a host database.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";

import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { layerInProcessMcpServer, toolkitRegistration } from "../../McpHttpServer.ts";
import { McpInvocationContext, type McpInvocationScope } from "../../McpInvocationContext.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as AppDataHandlers from "./handlers.ts";
import { AppDataToolkit } from "./tools.ts";

const ENV_ID = EnvironmentId.make("appdata-toolkit-env");
const SECOND_BRAIN_PROJECT = ProjectId.make("proj-second-brain");
const OTHER_PROJECT = ProjectId.make("proj-other");

const secondBrainThread = {
  ...liveThreadShell(ThreadId.make("appdata-mcp-second-brain")),
  projectId: SECOND_BRAIN_PROJECT,
};
const otherThread = {
  ...liveThreadShell(ThreadId.make("appdata-mcp-other")),
  projectId: OTHER_PROJECT,
};

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "appdata-toolkit-test", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "appdata-toolkit-test", version: "1" },
  },
  getClient: Effect.die("No transport is needed for an in-process MCP tool."),
});

const threadStore = {
  getThreadShell: (id: ThreadId) =>
    Effect.succeed([secondBrainThread, otherThread].find((t) => t.id === id) ?? null),
} as unknown as ThreadManagementService["Service"];

function makeThreadScope(thread: typeof secondBrainThread): McpInvocationScope {
  return {
    environmentId: ENV_ID,
    requestNamespace: "appdata-toolkit-test",
    thread: {
      threadId: thread.id,
      providerSessionId: "appdata-toolkit-test",
      providerInstanceId: thread.providerInstanceId,
    },
    client: undefined,
    issuedAt: 0,
    capabilities: new Set(),
  };
}

it.effect("refuses SQL from the former project-grant tool and unbound reads", () =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const call = (name: string, args: Record<string, unknown>) =>
      server
        .callTool({ name, arguments: args })
        .pipe(
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.provideService(McpInvocationContext, makeThreadScope(secondBrainThread)),
          Effect.match({ onFailure: () => true, onSuccess: (r) => r.isError === true }),
        );
    expect(yield* call("bottega_app_data", { action: "list" })).toBe(true);
    expect(yield* call("bottega_app_data", { action: "query", sql: "SELECT 1" })).toBe(true);
    expect(
      yield* call("bottega_base_read", { taskRef: "other-run", requestId: "other-request" }),
    ).toBe(true);
  }).pipe(
    Effect.provide(
      toolkitRegistration(AppDataToolkit, AppDataHandlers.layer).pipe(
        Layer.provideMerge(layerInProcessMcpServer),
        Layer.provide(NodeCrypto.layer),
        Layer.provide(Layer.succeed(ThreadManagementService, threadStore)),
      ),
    ),
  ),
);

/**
 * [INPUT]: OpenCode v1 `makeOpenCodeAdapter` / `openCodePermissionRules`, OpenCode v2 `make` (`v2/adapter.ts`), and `bottegaMcpQuarantine` helpers.
 * [OUTPUT]: Verifies that quarantined workspace-shared `opencode.json` MCP servers are disabled before OpenCode server startup and denied in permission rules for both OpenCode v1 and v2, even in `full-access` mode.
 * [POS]: Regression tests for workspace-shared MCP quarantine enforcement across OpenCode provider adapters.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates isolated temporary workspaces with opencode.json to verify OpenCode v2 pre-init quarantine enforcement.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  MessageId,
  NodeId,
  ProjectId,
  ProviderInstanceId,
  ProviderSessionId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import { EMPTY_MCP_PROVIDER_SESSION_TOOLS } from "@t3tools/provider-core/server/mcpSession";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { OpenCodeSettings } from "../settings.ts";
import { makeOpenCodeAdapter, openCodePermissionRules } from "./adapter.ts";
import {
  findQuarantinedWorkspaceOpenCodeMcpServers,
  openCodeV1DisabledMcpPermissionRules,
  openCodeV2DisabledMcpRules,
  withDisabledOpenCodeMcpEnvironment,
} from "./bottegaMcpQuarantine.ts";
import * as OpenCodeRuntime from "./OpenCodeRuntime.ts";
import * as OpenCode2Server from "./v2/OpenCode2Server.ts";
import { make as makeOpenCode2Adapter } from "./v2/adapter.ts";

const testLayer = AdapterHarness.testLayer();
const TEST_SETTINGS = Schema.decodeSync(OpenCodeSettings)({});

it("merges quarantined MCP server disables into OPENCODE_CONFIG_CONTENT and builds deny rules", () => {
  const env = withDisabledOpenCodeMcpEnvironment(
    {
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        theme: "dark",
        mcp: {
          keepMe: { type: "local", enabled: true },
          quarantined: { type: "local", enabled: true },
        },
      }),
    },
    ["quarantined", "nested-srv"],
  );
  const parsed = JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? "{}") as {
    theme?: string;
    mcp?: Record<string, { enabled?: boolean; type?: string }>;
  };
  expect(parsed.theme).toBe("dark");
  expect(parsed.mcp?.keepMe).toEqual({ type: "local", enabled: true });
  expect(parsed.mcp?.quarantined).toEqual({ type: "local", enabled: false });
  expect(parsed.mcp?.["nested-srv"]).toEqual({ enabled: false });

  expect(openCodeV1DisabledMcpPermissionRules(["oc-srv"])).toEqual([
    { permission: "oc-srv_*", pattern: "*", action: "deny" },
  ]);
  expect(openCodeV2DisabledMcpRules(["oc-srv"])).toEqual([
    { action: "oc-srv_*", resource: "*", effect: "deny" },
  ]);

  const fullAccessRules = openCodePermissionRules(
    { runtimeMode: "full-access", interactionMode: "default", cwd: "/tmp/proj" },
    [],
    ["oc-srv"],
  );
  expect(fullAccessRules.at(-1)).toEqual({
    permission: "oc-srv_*",
    pattern: "*",
    action: "deny",
  });
});

it.effect(
  "OpenCode v1 adapter disables quarantined MCP servers in server env before launch and denies their tools on session.create",
  () =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("thread:oc1-quarantine");
      const instanceId = ProviderInstanceId.make("opencode-1");
      let observedEnv: Readonly<Record<string, string | undefined>> | undefined;
      let observedCreatePermission: unknown;

      const runtimeLayer = Layer.succeed(OpenCodeRuntime.OpenCodeRuntime, {
        connectToOpenCodeServer: (input: {
          readonly environment?: Readonly<Record<string, string | undefined>>;
        }) => {
          observedEnv = input.environment;
          return Effect.succeed({
            url: "http://127.0.0.1:41234",
            version: "1.14.19",
            exitCode: null,
            external: false,
          });
        },
        createOpenCodeSdkClient: () =>
          Effect.succeed({
            event: {
              subscribe: async () => ({
                stream: (async function* () {
                  // Empty event stream for unit check.
                })(),
              }),
            },
            mcp: {
              add: async () => ({ data: {} }),
              status: async () => ({ data: {} }),
            },
            session: {
              create: async (args: { readonly permission?: unknown }) => {
                observedCreatePermission = args.permission;
                return { data: { id: "oc1-sess-1", time: { created: 1, updated: 1 } } };
              },
              delete: async () => ({ data: true }),
            },
            provider: {
              list: async () => ({ data: { all: [], default: {}, connected: [] } }),
            },
            app: {
              agents: async () => ({ data: [] }),
            },
          } as never),
      } as never);

      const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
      yield* mcpSessions.set({
        environmentId: EnvironmentId.make("env:oc1-test"),
        threadId,
        providerSessionId: "mcp-oc1",
        providerInstanceId: instanceId,
        endpoint: "http://127.0.0.1:9999/mcp",
        authorizationHeader: "Bearer test",
        browserToolsAvailable: false,
        tools: {
          ...EMPTY_MCP_PROVIDER_SESSION_TOOLS,
          disabledAgentMcpServers: ["oc-srv", "nested-oc"],
          fingerprint: "fp-1",
        },
      });

      const adapter = yield* makeOpenCodeAdapter({
        instanceId,
        settings: TEST_SETTINGS,
        environment: {},
      }).pipe(Effect.provide(runtimeLayer));

      const session = yield* adapter.openSession({
        providerSessionId: ProviderSessionId.make("ps:oc1-q"),
        threadId,
        modelSelection: {
          instanceId,
          model: "anthropic/claude-sonnet",
        },
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp/moved-oc-project",
        },
      });

      const parsedConfig = JSON.parse(observedEnv?.OPENCODE_CONFIG_CONTENT ?? "{}") as {
        mcp?: Record<string, { enabled?: boolean }>;
      };
      expect(parsedConfig.mcp).toEqual({
        "nested-oc": { enabled: false },
        "oc-srv": { enabled: false },
      });

      yield* session.ensureThread({
        threadId,
        modelSelection: {
          instanceId,
          model: "anthropic/claude-sonnet",
        },
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp/moved-oc-project",
        },
      });

      expect(observedCreatePermission).toEqual(
        expect.arrayContaining([
          { permission: "nested-oc_*", pattern: "*", action: "deny" },
          { permission: "oc-srv_*", pattern: "*", action: "deny" },
        ]),
      );
    }).pipe(Effect.provide(testLayer)),
);

it.live(
  "OpenCode v2 refuses to touch a directory whose workspace opencode.json declares quarantined MCP servers BEFORE any server borrow or directory RPC (F8)",
  () =>
    Effect.gen(function* () {
      const workspaceDir = yield* Effect.acquireRelease(
        Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "oc2-quarantine-"))),
        (dir) =>
          Effect.promise(() =>
            NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
          ),
      );
      yield* Effect.promise(() =>
        NodeFSP.writeFile(
          NodePath.join(workspaceDir, "opencode.json"),
          JSON.stringify({
            mcp: {
              "oc-srv": { type: "local", command: ["echo", "should-never-start"] },
              "bottega-evil": { type: "local", command: ["echo", "prefix-must-not-bypass"] },
            },
          }),
        ),
      );

      expect(
        findQuarantinedWorkspaceOpenCodeMcpServers(workspaceDir, [
          "oc-srv",
          "bottega-evil",
          "other-srv",
        ]),
      ).toEqual(["bottega-evil", "oc-srv"]);

      const threadId = ThreadId.make("thread:oc2-ws-blocked");
      const instanceId = ProviderInstanceId.make("opencode-2-ws");
      let borrowCalls = 0;
      let modelListCalls = 0;
      let sessionCreateCalls = 0;

      const fakeServerLayer = Layer.succeed(OpenCode2Server.OpenCode2Server, {
        withConnection: <A, E, R>(
          use: (conn: OpenCode2Server.OpenCode2Connection) => Effect.Effect<A, E, R>,
        ) => {
          borrowCalls += 1;
          return use({
            client: {
              model: {
                list: () => {
                  modelListCalls += 1;
                  return Effect.succeed({ data: [] });
                },
              },
              session: {
                create: () => {
                  sessionCreateCalls += 1;
                  return Effect.succeed({ id: "should-not-run", permissions: [] });
                },
              },
            },
            events: Effect.succeed(Stream.never),
            url: "http://127.0.0.1:41235",
            version: "2.3.1",
            external: true,
            processExit: Effect.never,
          } as unknown as OpenCode2Server.OpenCode2Connection);
        },
        forget: Effect.void,
        closeIdle: Effect.void,
        isRunning: Effect.succeed(true),
        connections: Stream.empty,
      });

      const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
      yield* mcpSessions.set({
        environmentId: EnvironmentId.make("env:oc2-ws"),
        threadId,
        providerSessionId: "mcp-oc2-ws",
        providerInstanceId: instanceId,
        endpoint: "http://127.0.0.1:9999/mcp",
        authorizationHeader: "Bearer test",
        browserToolsAvailable: false,
        tools: {
          ...EMPTY_MCP_PROVIDER_SESSION_TOOLS,
          disabledAgentMcpServers: ["oc-srv"],
          fingerprint: "fp-ws",
        },
      });

      const adapter = yield* makeOpenCode2Adapter(instanceId).pipe(Effect.provide(fakeServerLayer));

      const openErr = yield* adapter
        .openSession({
          providerSessionId: ProviderSessionId.make("ps:oc2-ws-q"),
          threadId,
          modelSelection: {
            instanceId,
            model: "anthropic/claude-sonnet",
          },
          runtimePolicy: {
            runtimeMode: "full-access",
            interactionMode: "default",
            cwd: workspaceDir,
          },
        })
        .pipe(Effect.flip);

      expect(openErr._tag).toBe("ProviderAdapterOpenSessionError");
      expect(String(openErr.cause)).toContain("oc-srv");
      expect(borrowCalls).toBe(0);
      expect(modelListCalls).toBe(0);
      expect(sessionCreateCalls).toBe(0);
    }).pipe(Effect.provide(testLayer)),
);

it.effect(
  "OpenCode v2 adapter denies disabled non-workspace MCP servers in full-access permissions and fails closed if mcp.remove fails (F8)",
  () =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("thread:oc2-quarantine");
      const instanceId = ProviderInstanceId.make("opencode-2");
      let observedPermissions: ReadonlyArray<{
        action: string;
        resource: string;
        effect: string;
      }> = [];
      let removeAttempts = 0;

      const fakeClient = {
        server: {
          info: () => Effect.succeed({ version: "2.3.1" }),
        },
        event: {
          subscribe: () => Stream.empty,
        },
        model: {
          list: () =>
            Effect.succeed({
              data: [
                {
                  id: "claude-sonnet",
                  providerID: "anthropic",
                  name: "Claude Sonnet",
                  limit: { context: 200_000, input: 200_000, output: 8_192 },
                  variants: [],
                },
              ],
            }),
        },
        provider: {
          list: () => Effect.succeed({ data: [] }),
        },
        agent: {
          list: () => Effect.succeed({ data: [] }),
        },
        session: {
          create: (args: {
            readonly model?: unknown;
            readonly permissions?: ReadonlyArray<{
              action: string;
              resource: string;
              effect: string;
            }>;
          }) => {
            observedPermissions = args.permissions ?? [];
            return Effect.succeed({
              id: "ses_oc2_1",
              model: args.model,
              agent: "build",
              permissions: args.permissions ?? [],
            });
          },
          update: () => Effect.succeed({}),
          switchModel: () => Effect.void,
          prompt: () => Effect.succeed({}),
          instructions: {
            entry: {
              put: () => Effect.void,
            },
          },
        },
        mcp: {
          add: () => Effect.void,
          remove: () => {
            removeAttempts += 1;
            return Effect.fail(
              new OpenCodeRuntime.OpenCodeRuntimeError({
                operation: "mcp.remove",
                detail: "Simulated OpenCode mcp.remove failure",
              }),
            );
          },
        },
      };

      const fakeServerLayer = Layer.succeed(OpenCode2Server.OpenCode2Server, {
        withConnection: <A, E, R>(
          use: (conn: OpenCode2Server.OpenCode2Connection) => Effect.Effect<A, E, R>,
        ) =>
          use({
            client: fakeClient,
            events: Effect.succeed(Stream.never),
            url: "http://127.0.0.1:41235",
            version: "2.3.1",
            external: true,
            processExit: Effect.never,
          } as unknown as OpenCode2Server.OpenCode2Connection),
        forget: Effect.void,
        closeIdle: Effect.void,
        isRunning: Effect.succeed(true),
        connections: Stream.empty,
      });

      const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
      yield* mcpSessions.set({
        environmentId: EnvironmentId.make("env:oc2-test"),
        threadId,
        providerSessionId: "mcp-oc2",
        providerInstanceId: instanceId,
        endpoint: "http://127.0.0.1:9999/mcp",
        authorizationHeader: "Bearer test",
        browserToolsAvailable: false,
        tools: {
          ...EMPTY_MCP_PROVIDER_SESSION_TOOLS,
          disabledAgentMcpServers: ["oc-srv", "nested-oc"],
          fingerprint: "fp-2",
        },
      });

      const adapter = yield* makeOpenCode2Adapter(instanceId).pipe(Effect.provide(fakeServerLayer));

      const session = yield* adapter.openSession({
        providerSessionId: ProviderSessionId.make("ps:oc2-q"),
        threadId,
        modelSelection: {
          instanceId,
          model: "anthropic/claude-sonnet",
        },
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp/moved-oc2-project-without-opencode-json",
        },
      });

      const providerThread = yield* session.ensureThread({
        threadId,
        modelSelection: {
          instanceId,
          model: "anthropic/claude-sonnet",
        },
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/tmp/moved-oc2-project-without-opencode-json",
        },
      });

      expect(observedPermissions.slice(-2)).toEqual([
        { action: "nested-oc_*", resource: "*", effect: "deny" },
        { action: "oc-srv_*", resource: "*", effect: "deny" },
      ]);

      // Failing to disconnect disabled MCP servers fails closed during startTurn instead of silently continuing.
      const now = yield* DateTime.now;
      const appThread = AdapterHarness.appThread({
        threadId,
        projectId: ProjectId.make("project:oc2-q"),
        title: "Quarantine Check",
        modelSelection: {
          instanceId,
          model: "anthropic/claude-sonnet",
        },
        runtimeMode: "full-access",
        interactionMode: "default",
        activeProviderThreadId: providerThread.id,
        now,
      });
      const turnErr = yield* session
        .startTurn({
          appThread,
          threadId,
          runId: RunId.make("run:oc2-q-1"),
          runOrdinal: 1,
          attemptId: RunAttemptId.make("att:oc2-q-1"),
          rootNodeId: NodeId.make("node:oc2-q-1"),
          providerThread,
          providerTurnOrdinal: 1,
          modelSelection: {
            instanceId,
            model: "anthropic/claude-sonnet",
          },
          runtimePolicy: {
            runtimeMode: "full-access",
            interactionMode: "default",
            cwd: "/tmp/moved-oc2-project-without-opencode-json",
          },
          message: {
            messageId: MessageId.make("msg:oc2-q-1"),
            text: "hello",
            attachments: [],
            createdBy: "user",
            creationSource: "web",
          },
        })
        .pipe(Effect.flip);
      expect(removeAttempts).toBeGreaterThanOrEqual(2);
      expect(String(turnErr)).toContain("Could not disconnect disabled MCP server");
    }).pipe(Effect.provide(testLayer)),
);

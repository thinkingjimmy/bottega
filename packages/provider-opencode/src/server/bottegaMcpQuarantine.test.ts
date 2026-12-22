/**
 * [INPUT]: OpenCode v1 `makeOpenCodeAdapter` / `openCodePermissionRules`, OpenCode v2 `make` (`v2/adapter.ts`), and `bottegaMcpQuarantine` helpers.
 * [OUTPUT]: Verifies that quarantined workspace-shared `opencode.json` MCP servers are disabled before OpenCode server startup and denied in permission rules for both OpenCode v1 and v2, even in `full-access` mode.
 * [POS]: Regression tests for workspace-shared MCP quarantine enforcement across OpenCode provider adapters.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ProviderSessionId, ThreadId } from "@t3tools/contracts";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import { EMPTY_MCP_PROVIDER_SESSION_TOOLS } from "@t3tools/provider-core/server/mcpSession";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { OpenCodeSettings } from "../settings.ts";
import { makeOpenCodeAdapter, openCodePermissionRules } from "./adapter.ts";
import {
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

it.effect(
  "OpenCode v2 adapter denies quarantined workspace MCP servers in session.create permissions even in full-access mode",
  () =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("thread:oc2-quarantine");
      const instanceId = ProviderInstanceId.make("opencode-2");
      let observedPermissions: ReadonlyArray<{
        action: string;
        resource: string;
        effect: string;
      }> = [];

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
            readonly permissions?: ReadonlyArray<{
              action: string;
              resource: string;
              effect: string;
            }>;
          }) => {
            observedPermissions = args.permissions ?? [];
            return Effect.succeed({
              id: "oc2-sess-1",
              permissions: args.permissions ?? [],
            });
          },
          update: () => Effect.succeed({}),
        },
        mcp: {
          add: () => Effect.void,
          remove: () => Effect.void,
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
          cwd: "/tmp/moved-oc2-project",
        },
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
          cwd: "/tmp/moved-oc2-project",
        },
      });

      expect(observedPermissions.slice(-2)).toEqual([
        { action: "nested-oc_*", resource: "*", effect: "deny" },
        { action: "oc-srv_*", resource: "*", effect: "deny" },
      ]);
    }).pipe(Effect.provide(testLayer)),
);

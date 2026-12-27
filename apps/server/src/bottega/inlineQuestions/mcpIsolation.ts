/**
 * [INPUT]: Configured `McpProviderSessionTools`, `AgentMcpServers`, `McpSessionRegistry`, `McpProviderSessions`, `BOTTEGA_INLINE_QUESTION_TOOLS`, and provider-specific MCP server inventories (`ClaudeAdapter` and `CodexAdapter`).
 * [OUTPUT]: Isolated single-server MCP session preparation & fail-closed verification helpers (`resolveInlineQuestionMcpIsolation`, `prepareInlineQuestionMcpSession`, `isCodexInlineQuestionMcpIsolated`, `buildCodexInlineQuestionMcpOverrides`) ensuring inline question runs expose only Bottega's `bottega_inline_question_history` tool with zero third-party MCP servers.
 * [POS]: Central MCP isolation and credential-preparation policy extracted from inherited orchestration modules (`ProviderSessionManager`, `ClaudeAdapter`, `CodexAdapter`).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_INLINE_QUESTION_TOOLS } from "@t3tools/contracts/bottega";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import type {
  McpProviderSessionConfig,
  McpProviderSessionTools,
} from "@t3tools/provider-core/server/mcpSession";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Schema from "effect/Schema";

import type * as AgentMcpServers from "../../mcp/AgentMcpServers.ts";
import type { McpCapability, McpInlineQuestionScope } from "../../mcp/McpInvocationContext.ts";
import type * as McpSessionRegistry from "../../mcp/McpSessionRegistry.ts";

const BOTTEGA_BUILTIN_MCP_SERVER_NAMES = new Set([
  "bottega",
  "bottega-direct",
  "t3",
  "t3-direct",
  "t3-code",
  "t3code",
  "t3_code",
]);

export interface InlineQuestionMcpIsolationResult {
  readonly browserToolsAvailable: false;
  readonly deviceToolsAvailable: false;
  readonly routedFingerprint: undefined;
  readonly disabledAgentMcpServers: ReadonlyArray<string>;
}

/**
 * Computes the quarantined third-party MCP server list and strips browser/device/standard
 * capabilities for an ephemeral inline-question session.
 */
export function resolveInlineQuestionMcpIsolation(input: {
  readonly configured: McpProviderSessionTools;
  readonly discoveredAgentMcpNames: ReadonlyArray<string>;
}): InlineQuestionMcpIsolationResult {
  const quarantined = Array.from(
    new Set(
      [
        ...(input.configured.disabledAgentMcpServers ?? []),
        ...input.configured.servers.map((server) => server.name),
        ...input.discoveredAgentMcpNames,
      ].filter((name) => !BOTTEGA_BUILTIN_MCP_SERVER_NAMES.has(name.toLowerCase())),
    ),
  );
  return {
    browserToolsAvailable: false,
    deviceToolsAvailable: false,
    routedFingerprint: undefined,
    disabledAgentMcpServers: quarantined,
  };
}

/**
 * Prepares an isolated per-entry MCP credential and session configuration for an ephemeral
 * inline-question thread: discovers and quarantines third-party MCP servers, strips all standard
 * capabilities and gateway/project routing, revokes any stale credential, issues a fresh scoped
 * credential, and reserves it for teardown.
 */
export const prepareInlineQuestionMcpSession = Effect.fn("prepareInlineQuestionMcpSession")(
  function* (input: {
    readonly threadId: ThreadId;
    readonly providerInstanceId: ProviderInstanceId;
    readonly inlineQuestion: McpInlineQuestionScope;
    readonly readConfiguredTools: (
      mainThreadId: ThreadId,
    ) => Effect.Effect<McpProviderSessionTools>;
    readonly agentMcpServers: Option.Option<AgentMcpServers.AgentMcpServers["Service"]>;
    readonly buildTools: (
      servers: McpProviderSessionTools["servers"],
      disabledSkills: McpProviderSessionTools["disabledSkills"],
      disabledAgentMcpServers: ReadonlyArray<string>,
    ) => McpProviderSessionTools;
    readonly mcpSessionRegistry: McpSessionRegistry.McpSessionRegistry["Service"];
    readonly mcpSessions: McpProviderSessions.McpProviderSessions["Service"];
    readonly forgetGatewayThread: (threadId: ThreadId) => Effect.Effect<void>;
    readonly reserveCredential: (threadId: ThreadId, providerSessionId: string) => void;
  }): Effect.fn.Return<{ readonly mcpCredentialId: string; readonly issued: true }> {
    // Ephemeral inline-question threads are not persisted in ProjectionStore, so resolve configured
    // third-party MCP servers from `inlineQuestion.mainThreadId` in order to quarantine them.
    const configured = yield* input.readConfiguredTools(input.inlineQuestion.mainThreadId);
    const discoveredAgentMcpNames = Option.isSome(input.agentMcpServers)
      ? yield* input.agentMcpServers.value.list.pipe(
          Effect.map(({ servers }) => servers.map((server) => server.name)),
          Effect.orElseSucceed(() => [] as ReadonlyArray<string>),
        )
      : ([] as ReadonlyArray<string>);
    const isolated = resolveInlineQuestionMcpIsolation({
      configured,
      discoveredAgentMcpNames,
    });
    const tools = input.buildTools([], configured.disabledSkills, isolated.disabledAgentMcpServers);

    // Revoke any previous credential for this ephemeral thread before issuing a fresh one.
    yield* input.mcpSessionRegistry
      .revokeThread(input.threadId)
      .pipe(Effect.andThen(input.forgetGatewayThread(input.threadId)), Effect.uninterruptible);

    const credential = yield* input.mcpSessionRegistry.issue({
      threadId: input.threadId,
      providerInstanceId: input.providerInstanceId,
      browserToolsAvailable: isolated.browserToolsAvailable,
      capabilities: new Set<McpCapability>(),
      subagent: false,
      inlineQuestion: input.inlineQuestion,
    });
    yield* input.mcpSessions.set({
      ...credential.config,
      subagent: false,
      mcpProject: undefined,
      tools,
      hasPendingWake: Effect.succeed(false),
    });
    input.reserveCredential(input.threadId, credential.config.providerSessionId);
    return { mcpCredentialId: credential.config.providerSessionId, issued: true } as const;
  },
);

/**
 * Verifies that Codex's effective MCP server config (`config/read`) was read cleanly and contains
 * no enabled non-Bottega servers that Codex cannot disable via per-name overrides (e.g. dotted
 * server names). Fails closed when isolation cannot be proven.
 */
export function isCodexInlineQuestionMcpIsolated(input: {
  readonly mcpSession: McpProviderSessionConfig | undefined;
  readonly configReadOk: boolean;
  readonly undisableableMcpServers?: ReadonlyArray<string>;
}): boolean {
  if (input.mcpSession?.inlineQuestionEntryId === undefined) return true;
  if (!input.configReadOk) return false;
  return (input.undisableableMcpServers?.length ?? 0) === 0;
}

/**
 * Builds strict single-server Codex thread MCP config overrides for inline-question sessions:
 * registers only Bottega's HTTP server locked to `bottega_inline_question_history`, omits user
 * servers and `bottega-direct`, and explicitly disables every other server present in Codex's
 * effective config.
 */
export function buildCodexInlineQuestionMcpOverrides(input: {
  readonly bottegaServerName: string;
  readonly bottegaServerConfig: Record<string, Schema.Json>;
  readonly allConfiguredServerNames: ReadonlyArray<string>;
  readonly disabledAgentMcpServers: ReadonlyArray<string>;
}): Readonly<Record<string, Schema.Json>> {
  const disableNames = new Set<string>([
    ...input.allConfiguredServerNames,
    ...input.disabledAgentMcpServers,
  ]);
  const disabledOverrides: Array<[string, Schema.Json]> = [];
  for (const name of disableNames) {
    if (name === input.bottegaServerName) continue;
    // Codex rejects partial `.enabled = false` overrides for server names not defined in its config.
    if (!input.allConfiguredServerNames.includes(name)) continue;
    disabledOverrides.push([`mcp_servers.${name}.enabled`, false]);
  }
  return {
    [`mcp_servers.${input.bottegaServerName}`]: {
      ...input.bottegaServerConfig,
      enabled_tools: [BOTTEGA_INLINE_QUESTION_TOOLS.history],
    },
    ...Object.fromEntries(disabledOverrides),
  };
}

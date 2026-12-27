/**
 * [INPUT]: Configured `McpProviderSessionTools`, discovered agent MCP server names, `BOTTEGA_INLINE_QUESTION_TOOLS`, and provider-specific MCP server inventories (`ClaudeAdapter` and `CodexAdapter`).
 * [OUTPUT]: Isolated single-server MCP session builders and fail-closed verification helpers (`buildInlineQuestionMcpTools`, `buildClaudeInlineQuestionMcpOverrides`, `assertCodexInlineQuestionMcpIsolation`, `buildCodexInlineQuestionMcpOverrides`) ensuring inline question runs expose only Bottega's `bottega_inline_question_history` tool with zero third-party MCP servers.
 * [POS]: Central MCP isolation policy extracted from inherited orchestration adapters (`ProviderSessionManager`, `ClaudeAdapter`, `CodexAdapter`).
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_INLINE_QUESTION_TOOLS } from "@t3tools/contracts/bottega";
import type {
  McpProviderSessionConfig,
  McpProviderSessionTools,
} from "@t3tools/provider-core/server/mcpSession";
import type * as Schema from "effect/Schema";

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

/**
 * [INPUT]: Provider session `OPENCODE_CONFIG_CONTENT` environment record and quarantined/disabled agent MCP server names (`tools.disabledAgentMcpServers`).
 * [OUTPUT]: Pure helpers (`withDisabledOpenCodeMcpEnvironment`, `openCodeV1DisabledMcpPermissionRules`, `openCodeV2DisabledMcpRules`) enforcing workspace-shared MCP quarantine for OpenCode v1 and v2.
 * [POS]: Keeps Bottega's OpenCode MCP quarantine enforcement out of inherited provider adapter files so each adapter only adds minimal marked calls.
 * [PROTOCOL]: Update this header when making changes.
 */

export interface OpenCodeV1DenyRule {
  readonly permission: string;
  readonly pattern: "*";
  readonly action: "deny";
}

export interface OpenCodeV2DenyRule {
  readonly action: string;
  readonly resource: "*";
  readonly effect: "deny";
}

function normalizeDisabledServerNames(
  names: ReadonlyArray<string> | undefined,
): ReadonlyArray<string> {
  if (names === undefined || names.length === 0) return [];
  const unique = new Set<string>();
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed.length > 0) unique.add(trimmed);
  }
  return [...unique].toSorted();
}

/**
 * Merges `{ mcp: { [name]: { enabled: false } } }` into `OPENCODE_CONFIG_CONTENT` before launching
 * an OpenCode server so quarantined workspace `opencode.json` MCP servers are disabled at startup.
 */
export function withDisabledOpenCodeMcpEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  disabledAgentMcpServers: ReadonlyArray<string> | undefined,
): Readonly<Record<string, string | undefined>> {
  const names = normalizeDisabledServerNames(disabledAgentMcpServers);
  if (names.length === 0) return environment;

  let baseConfig: Record<string, unknown> = {};
  const existingRaw = environment.OPENCODE_CONFIG_CONTENT;
  if (typeof existingRaw === "string" && existingRaw.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(existingRaw);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        baseConfig = { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      baseConfig = {};
    }
  }

  const existingMcp =
    typeof baseConfig.mcp === "object" && baseConfig.mcp !== null && !Array.isArray(baseConfig.mcp)
      ? { ...(baseConfig.mcp as Record<string, unknown>) }
      : {};

  for (const name of names) {
    const current = existingMcp[name];
    existingMcp[name] =
      typeof current === "object" && current !== null && !Array.isArray(current)
        ? { ...(current as Record<string, unknown>), enabled: false }
        : { enabled: false };
  }

  return {
    ...environment,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      ...baseConfig,
      mcp: existingMcp,
    }),
  };
}

/**
 * Produces OpenCode v1 permission deny rules (`<server>_*`) placed after all allow rules so
 * quarantined workspace MCP tools remain blocked even on external servers or full-access sessions.
 */
export function openCodeV1DisabledMcpPermissionRules(
  disabledAgentMcpServers: ReadonlyArray<string> | undefined,
): ReadonlyArray<OpenCodeV1DenyRule> {
  return normalizeDisabledServerNames(disabledAgentMcpServers).map((name) => ({
    permission: `${name}_*`,
    pattern: "*",
    action: "deny",
  }));
}

/**
 * Produces OpenCode v2 session permission deny rules (`<server>_*`) placed after all allow rules so
 * quarantined workspace MCP tools remain blocked in every runtime mode including `full-access`.
 */
export function openCodeV2DisabledMcpRules(
  disabledAgentMcpServers: ReadonlyArray<string> | undefined,
): ReadonlyArray<OpenCodeV2DenyRule> {
  return normalizeDisabledServerNames(disabledAgentMcpServers).map((name) => ({
    action: `${name}_*`,
    resource: "*",
    effect: "deny",
  }));
}

/**
 * [INPUT]: Provider session `OPENCODE_CONFIG_CONTENT` environment record, workspace directory, and quarantined/disabled agent MCP server names (`tools.disabledAgentMcpServers`).
 * [OUTPUT]: Pure helpers (`withDisabledOpenCodeMcpEnvironment`, `openCodeV1DisabledMcpPermissionRules`, `openCodeV2DisabledMcpRules`, `findQuarantinedWorkspaceOpenCodeMcpServers`, `formatQuarantinedWorkspaceOpenCodeMcpDetail`) enforcing workspace-shared MCP quarantine for OpenCode v1 and v2.
 * [POS]: Keeps Bottega's OpenCode MCP quarantine enforcement out of inherited provider adapter files so each adapter only adds minimal marked calls.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Synchronous O_NOFOLLOW inspection of workspace opencode.json before touching a shared OpenCode 2 server.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const MAX_WORKSPACE_OPENCODE_CONFIG_BYTES = 1024 * 1024;
const WORKSPACE_OPENCODE_CONFIG_RELATIVE_PATHS = [
  "opencode.json",
  "opencode.jsonc",
  ".opencode/opencode.json",
  ".opencode/opencode.jsonc",
] as const;
const READ_ONLY_NOFOLLOW_FLAGS =
  NodeFS.constants.O_RDONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0) |
  (NodeFS.constants.O_NONBLOCK ?? 0);
const decodeLenientJson = Schema.decodeOption(fromLenientJson(Schema.Unknown));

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

function collectEnabledWorkspaceMcpServers(
  section: unknown,
  disabledSet: ReadonlySet<string>,
  blocked: Set<string>,
): void {
  if (typeof section !== "object" || section === null || Array.isArray(section)) return;
  for (const [rawName, config] of Object.entries(section as Record<string, unknown>)) {
    const name = rawName.trim();
    if (!disabledSet.has(name)) continue;
    if (
      typeof config === "object" &&
      config !== null &&
      !Array.isArray(config) &&
      (config as Record<string, unknown>).enabled === false
    ) {
      continue;
    }
    blocked.add(name);
  }
}

/**
 * Inspects workspace `opencode.json` / `.opencode/opencode.json` files (without following symlinks)
 * and returns any MCP server names declared there that are quarantined in `disabledAgentMcpServers`.
 * Used by OpenCode v2 BEFORE any RPC with `location: { directory }` so a shared/external OpenCode 2
 * server cannot initialize the directory and spawn unapproved workspace MCP processes.
 */
export function findQuarantinedWorkspaceOpenCodeMcpServers(
  directory: string,
  disabledAgentMcpServers: ReadonlyArray<string> | undefined,
): ReadonlyArray<string> {
  const names = normalizeDisabledServerNames(disabledAgentMcpServers).filter(
    (name) => !name.startsWith("bottega-"),
  );
  if (names.length === 0 || directory.trim().length === 0) return [];
  const disabledSet = new Set(names);
  const blocked = new Set<string>();

  for (const relPath of WORKSPACE_OPENCODE_CONFIG_RELATIVE_PATHS) {
    const fullPath = NodePath.join(directory, ...relPath.split("/"));
    let fd: number | undefined;
    try {
      fd = NodeFS.openSync(fullPath, READ_ONLY_NOFOLLOW_FLAGS);
      const stat = NodeFS.fstatSync(fd);
      if (!stat.isFile() || stat.size > MAX_WORKSPACE_OPENCODE_CONFIG_BYTES) {
        return names;
      }
      const raw = NodeFS.readFileSync(fd, "utf8");
      const decoded = decodeLenientJson(raw);
      if (
        Option.isNone(decoded) ||
        typeof decoded.value !== "object" ||
        decoded.value === null ||
        Array.isArray(decoded.value)
      ) {
        return names;
      }
      const record = decoded.value as Record<string, unknown>;
      collectEnabledWorkspaceMcpServers(record.mcp, disabledSet, blocked);
      collectEnabledWorkspaceMcpServers(record.mcpServers, disabledSet, blocked);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === "ENOENT" || code === "ENOTDIR") {
        continue;
      }
      return names;
    } finally {
      if (fd !== undefined) {
        try {
          NodeFS.closeSync(fd);
        } catch {
          // Ignore close failure on read-only fd.
        }
      }
    }
  }

  return [...blocked].toSorted();
}

export function formatQuarantinedWorkspaceOpenCodeMcpDetail(
  blocked: ReadonlyArray<string>,
): string {
  return `Workspace OpenCode configuration declares quarantined MCP server(s) (${blocked.join(", ")}) that have not been approved on this computer. Approve or remove them before opening this project with OpenCode.`;
}

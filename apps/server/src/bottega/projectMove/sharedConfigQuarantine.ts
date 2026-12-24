/**
 * [INPUT]: Target host base directory, moved project ID, final workspace directory, and manifest deferred confirmation metadata.
 * [OUTPUT]: Shared agent config MCP server name extraction, atomic quarantine persistence (`writeProjectMoveQuarantine` / `readProjectMoveQuarantine`), and agent tool blocking helper (`withQuarantinedAgentTools`).
 * [POS]: Prevents moved workspace-shared agent config files (`.mcp.json`, `.claude/settings.json`, `.codex/config.toml`, `opencode.json`, `opencode.jsonc`, `.opencode/opencode.json`, `.opencode/opencode.jsonc`) from silently activating MCP servers on target host B before explicit user approval.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Reads project config files and persists per-project quarantine JSON atomically with restricted permissions.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  ProjectMoveId,
  ProjectMoveManifest,
  ProjectMoveOriginMapping,
  ProjectMoveRelativePath,
} from "@t3tools/contracts/bottega";
import type { ProjectScript } from "@t3tools/contracts/project";
import type { McpProviderSessionTools } from "@t3tools/provider-core/server/mcpSession";
import { fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { agentTools } from "../../mcp/resolveAgentTools.ts";

const QUARANTINE_DIR_NAME = "project-move-quarantine";
const MAX_SHARED_CONFIG_BYTES = 1024 * 1024;
const decodeLenientJson = Schema.decodeOption(fromLenientJson(Schema.Unknown));
const READ_ONLY_NOFOLLOW_FLAGS =
  NodeFS.constants.O_RDONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0) |
  (NodeFS.constants.O_NONBLOCK ?? 0);

export interface ProjectMoveQuarantineRecord {
  readonly projectId: ProjectId;
  readonly moveId: ProjectMoveId;
  readonly sharedAgentConfigPaths: readonly ProjectMoveRelativePath[];
  readonly blockedMcpServerNames: readonly string[];
  readonly disabledScripts: readonly ProjectScript[];
  readonly hadAutoPull: boolean;
  readonly approvedPaths: readonly ProjectMoveRelativePath[];
  readonly createdAt: string;
}

function quarantineDir(baseDir: string): string {
  return NodePath.join(baseDir, QUARANTINE_DIR_NAME);
}

function quarantineFilePath(baseDir: string, projectId: ProjectId): string {
  const safeId = projectId.replace(/[^A-Za-z0-9._-]/g, "_");
  return NodePath.join(quarantineDir(baseDir), `${safeId}.json`);
}

async function readRegularTextNoFollow(filePath: string): Promise<string | null> {
  let handle: NodeFSP.FileHandle | undefined;
  try {
    handle = await NodeFSP.open(filePath, READ_ONLY_NOFOLLOW_FLAGS);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_SHARED_CONFIG_BYTES) return null;
    return await handle.readFile("utf8");
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function collectObjectKeys(value: unknown, names: Set<string>): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  for (const key of Object.keys(value)) {
    const trimmed = key.trim();
    if (trimmed.length > 0) names.add(trimmed);
  }
}

function extractTomlMcpServerNames(content: string, names: Set<string>): void {
  // Matches `[mcp_servers.foo]`, `[mcp_servers."foo"]`, `[mcp_servers.'foo']`, or sub-tables like `[mcp_servers.foo.env]`.
  const pattern =
    /^\s*\[\s*mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))(?:\.[^\]]+)?\s*\]/gm;
  for (const match of content.matchAll(pattern)) {
    const name = (match[1] ?? match[2] ?? match[3]?.split(".")[0] ?? "").trim();
    if (name.length > 0) names.add(name);
  }
}

function extractJsonMcpServerNames(
  relativePath: string,
  content: string,
  names: Set<string>,
): void {
  const decoded = decodeLenientJson(content);
  if (
    Option.isNone(decoded) ||
    typeof decoded.value !== "object" ||
    decoded.value === null ||
    Array.isArray(decoded.value)
  ) {
    throw new Error(
      `Shared agent configuration file "${relativePath}" could not be parsed as a JSON/JSONC object for quarantine.`,
    );
  }
  const record = decoded.value as Record<string, unknown>;
  const lower = relativePath.toLowerCase();
  if (lower === ".mcp.json" || lower === ".claude/settings.json") {
    collectObjectKeys(record.mcpServers, names);
    if (Array.isArray(record.enabledMcpjsonServers)) {
      for (const entry of record.enabledMcpjsonServers) {
        if (typeof entry === "string" && entry.trim().length > 0) {
          names.add(entry.trim());
        }
      }
    }
  }
  if (
    lower === "opencode.json" ||
    lower === "opencode.jsonc" ||
    lower === ".opencode/opencode.json" ||
    lower === ".opencode/opencode.jsonc"
  ) {
    collectObjectKeys(record.mcp, names);
    collectObjectKeys(record.mcpServers, names);
  }
}

/**
 * Extracts MCP server names declared in quarantined workspace-shared agent config files
 * without executing anything or following symlinks. Fails closed when a declared config file
 * cannot be read or parsed so untrusted MCP declarations can never bypass quarantine.
 */
async function extractSharedConfigMcpServerNames(
  finalDir: string,
  sharedAgentConfigPaths: readonly ProjectMoveRelativePath[],
): Promise<readonly string[]> {
  const names = new Set<string>();
  for (const relPath of sharedAgentConfigPaths) {
    const fullPath = NodePath.join(finalDir, ...relPath.split("/"));
    const content = await readRegularTextNoFollow(fullPath);
    if (content === null) {
      throw new Error(
        `Shared agent configuration file "${relPath}" could not be read for quarantine.`,
      );
    }
    if (relPath.toLowerCase().endsWith(".toml")) {
      extractTomlMcpServerNames(content, names);
    } else {
      extractJsonMcpServerNames(relPath, content, names);
    }
  }
  return [...names].toSorted();
}

export async function writeProjectMoveQuarantine(input: {
  readonly baseDir: string;
  readonly projectId: ProjectId;
  readonly moveId: ProjectMoveId;
  readonly finalDir: string;
  readonly deferredConfirmation: ProjectMoveManifest["deferredConfirmation"];
  readonly createdAt: string;
}): Promise<ProjectMoveQuarantineRecord> {
  const blockedMcpServerNames = await extractSharedConfigMcpServerNames(
    input.finalDir,
    input.deferredConfirmation.sharedAgentConfigPaths,
  );
  const record: ProjectMoveQuarantineRecord = {
    projectId: input.projectId,
    moveId: input.moveId,
    sharedAgentConfigPaths: [...input.deferredConfirmation.sharedAgentConfigPaths],
    blockedMcpServerNames,
    disabledScripts: [...input.deferredConfirmation.disabledScripts],
    hadAutoPull: input.deferredConfirmation.hadAutoPull,
    approvedPaths: [],
    createdAt: input.createdAt,
  };
  await NodeFSP.mkdir(quarantineDir(input.baseDir), { recursive: true, mode: 0o700 });
  const targetPath = quarantineFilePath(input.baseDir, input.projectId);
  const tmpPath = `${targetPath}.tmp.${NodeCrypto.randomUUID()}`;
  await NodeFSP.writeFile(tmpPath, `${JSON.stringify(record, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  try {
    await NodeFSP.chmod(tmpPath, 0o600).catch(() => undefined);
    await NodeFSP.rename(tmpPath, targetPath);
  } catch (cause) {
    await NodeFSP.unlink(tmpPath).catch(() => undefined);
    throw cause;
  }
  return record;
}

export function readProjectMoveQuarantineSync(
  baseDir: string,
  projectId: ProjectId,
): ProjectMoveQuarantineRecord | null {
  try {
    const raw = NodeFS.readFileSync(quarantineFilePath(baseDir, projectId), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Partial<ProjectMoveQuarantineRecord>;
    if (
      typeof record.projectId !== "string" ||
      typeof record.moveId !== "string" ||
      !Array.isArray(record.sharedAgentConfigPaths) ||
      !Array.isArray(record.blockedMcpServerNames) ||
      !Array.isArray(record.disabledScripts) ||
      typeof record.hadAutoPull !== "boolean"
    ) {
      return null;
    }
    return {
      projectId: record.projectId,
      moveId: record.moveId,
      sharedAgentConfigPaths: record.sharedAgentConfigPaths,
      blockedMcpServerNames: record.blockedMcpServerNames,
      disabledScripts: record.disabledScripts,
      hadAutoPull: record.hadAutoPull,
      approvedPaths: Array.isArray(record.approvedPaths) ? record.approvedPaths : [],
      createdAt: typeof record.createdAt === "string" ? record.createdAt : "",
    };
  } catch {
    return null;
  }
}

function readQuarantinedMcpServerNamesSync(
  baseDir: string | undefined,
  projectId: ProjectId | null,
): readonly string[] {
  if (baseDir === undefined || projectId === null) return [];
  const record = readProjectMoveQuarantineSync(baseDir, projectId);
  if (record === null) return [];
  const approved = new Set<string>(record.approvedPaths);
  const unapprovedRemaining = record.sharedAgentConfigPaths.some((path) => !approved.has(path));
  if (!unapprovedRemaining) return [];
  return record.blockedMcpServerNames;
}

export function withQuarantinedAgentTools(
  baseDir: string | undefined,
  projectId: ProjectId | null,
  tools: McpProviderSessionTools,
): McpProviderSessionTools {
  const blocked = readQuarantinedMcpServerNamesSync(baseDir, projectId);
  if (blocked.length === 0) return tools;
  return agentTools(tools.servers, tools.disabledSkills, [
    ...(tools.disabledAgentMcpServers ?? []),
    ...blocked,
  ]);
}

export function toOriginDeferredConfirmation(
  record: ProjectMoveQuarantineRecord | null,
): ProjectMoveOriginMapping["deferredConfirmation"] {
  if (record === null) return undefined;
  const approved = new Set<string>(record.approvedPaths);
  const unapprovedShared = record.sharedAgentConfigPaths.filter((path) => !approved.has(path));
  if (!record.hadAutoPull && record.disabledScripts.length === 0 && unapprovedShared.length === 0) {
    return undefined;
  }
  return {
    disabledScripts: record.disabledScripts,
    hadAutoPull: record.hadAutoPull,
    sharedAgentConfigPaths: unapprovedShared,
  };
}

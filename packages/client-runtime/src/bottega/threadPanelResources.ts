/**
 * [INPUT]: Visible turn items for a thread, message resolver, project App summaries (with Base catalog), and device service state.
 * [OUTPUT]: Deduplicated thread-associated Artifacts, verified Base tables, active Devices, and capped Subagent rows for panel launchers.
 * [POS]: Shared projection logic consumed by both PC RightPanelTabs and Mobile inspector launchers.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_BASE_APP_ID,
  BOTTEGA_BASE_TOOLS,
  type AppSummary,
  type DeviceServiceState,
  type OpenArtifactTypeId,
  type OrchestrationV2TurnItem,
  type ProjectId,
  type ThreadId,
  type TurnItemId,
} from "@t3tools/contracts";
import { baseTableFromRoute } from "@t3tools/contracts/baseRoutes";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { compactDynamicToolOutput } from "@t3tools/shared/toolOutput";
import type { ThreadSubagentOverviewRow } from "../state/threadSubagents.ts";
import { subagentRequest } from "../state/threads.ts";
import { artifactCardTitle } from "../userMessage.ts";
import { baseLinkRoute, baseRouteForTool } from "./baseToolRoute.ts";

export interface ThreadArtifactResource {
  readonly key: string;
  readonly itemId: TurnItemId;
  readonly artifactId: string;
  readonly artifactType?: OpenArtifactTypeId | undefined;
  readonly title: string;
}

export interface ThreadBaseTableResource {
  readonly key: string;
  readonly projectId: ProjectId;
  readonly tableName: string;
  readonly route: string;
}

export interface ThreadDeviceResource {
  readonly key: string;
  readonly hostId: string;
  readonly deviceId: string;
  readonly platform: "ios" | "android";
  readonly name: string;
  readonly version: string | null;
  readonly hostLabel: string | null;
}

type TurnItemRow = { readonly item: OrchestrationV2TurnItem };

/** SQLite folds ASCII identifier letters case-insensitively (`A-Z` -> `a-z`). */
function sqliteFoldIdentifier(name: string): string {
  return name.replace(/[A-Z]/g, (char) => char.toLowerCase());
}

function sqlFromToolInput(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  if ("arguments" in input && typeof input.arguments === "object") {
    return sqlFromToolInput(input.arguments);
  }
  return "sql" in input && typeof input.sql === "string" ? input.sql : null;
}

function stripSqlCommentsAndStrings(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'|--[^\r\n]*|\/\*[\s\S]*?\*\//g, " ");
}

function isDropTableToolCall(
  item: Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>,
): boolean {
  const tool = resolveT3McpToolId(item.toolName);
  if (tool !== BOTTEGA_BASE_TOOLS.exec && tool !== BOTTEGA_BASE_TOOLS.migrate) return false;
  const rawSql = sqlFromToolInput(item.input);
  if (!rawSql) return false;
  return /\bdrop\s+table\b/i.test(stripSqlCommentsAndStrings(rawSql));
}

function parseCteAliasNames(sql: string): ReadonlySet<string> {
  const cleaned = stripSqlCommentsAndStrings(sql).trimStart();
  const match = /^with\b(?:\s+recursive\b)?/i.exec(cleaned);
  if (!match) return new Set();

  const aliases = new Set<string>();
  let pos = match[0].length;
  const identPattern = /^\s*(?:"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]+)\]|([\p{L}\p{N}_]+))/u;

  while (pos < cleaned.length) {
    const ident = identPattern.exec(cleaned.slice(pos));
    if (!ident) break;
    const rawName =
      ident[1]?.replaceAll('""', '"') ?? ident[2]?.replaceAll("``", "`") ?? ident[3] ?? ident[4];
    pos += ident[0].length;

    // Optional column list: `cte_name(col1, col2)`
    while (pos < cleaned.length && /\s/.test(cleaned[pos]!)) pos += 1;
    if (cleaned[pos] === "(") {
      let depth = 0;
      while (pos < cleaned.length) {
        if (cleaned[pos] === "(") depth += 1;
        else if (cleaned[pos] === ")") {
          depth -= 1;
          if (depth === 0) {
            pos += 1;
            break;
          }
        }
        pos += 1;
      }
    }

    const asMatch = /^\s*as\b(?:\s+(?:not\s+)?materialized\b)?\s*\(/i.exec(cleaned.slice(pos));
    if (!asMatch) break;
    if (rawName) aliases.add(sqliteFoldIdentifier(rawName));
    pos += asMatch[0].length;

    // Skip balanced CTE body parentheses.
    let depth = 1;
    while (pos < cleaned.length && depth > 0) {
      if (cleaned[pos] === "(") depth += 1;
      else if (cleaned[pos] === ")") depth -= 1;
      pos += 1;
    }

    const comma = /^\s*,/.exec(cleaned.slice(pos));
    if (!comma) break;
    pos += comma[0].length;
  }

  return aliases;
}

function isShadowedByCteAlias(
  item: Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>,
  tableName: string,
): boolean {
  const tool = resolveT3McpToolId(item.toolName);
  if (!tool) return false;
  // Verified write outputs report the real modified table directly.
  if (compactDynamicToolOutput(item.output, tool)?.record) return false;
  const rawSql = sqlFromToolInput(item.input);
  if (!rawSql) return false;
  return parseCteAliasNames(rawSql).has(sqliteFoldIdentifier(tableName));
}

export type KnownBaseTablesByProject = ReadonlyMap<ProjectId, ReadonlyMap<string, string>>;

/**
 * Indexes existing Base table names per project from `appList({ baseCatalog: true })` summaries,
 * mapping SQLite ASCII-folded names to each table's canonical catalog spelling.
 */
export function indexKnownBaseTables(
  apps: ReadonlyArray<Pick<AppSummary, "appId" | "projectId" | "baseTables">>,
  currentProjectId?: ProjectId | null,
): KnownBaseTablesByProject {
  const byProject = new Map<ProjectId, Map<string, string>>();
  if (currentProjectId) byProject.set(currentProjectId, new Map());
  for (const app of apps) {
    if (app.appId !== BOTTEGA_BASE_APP_ID) continue;
    let names = byProject.get(app.projectId);
    if (!names) {
      names = new Map();
      byProject.set(app.projectId, names);
    }
    for (const table of app.baseTables ?? []) {
      names.set(sqliteFoldIdentifier(table.name), table.name);
    }
  }
  return byProject;
}

/**
 * Returns unique artifacts published in this thread, newest first.
 * Repeated notices for the same artifact ID collapse to the latest notice item.
 */
export function deriveThreadArtifacts(
  rows: ReadonlyArray<TurnItemRow>,
  resolve: Parameters<typeof artifactCardTitle>[1],
): ReadonlyArray<ThreadArtifactResource> {
  const seen = new Set<string>();
  const result: ThreadArtifactResource[] = [];

  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const item = rows[index]?.item;
    if (!item || item.type !== "system_notice" || item.openArtifactId === undefined) continue;
    if (seen.has(item.openArtifactId)) continue;
    seen.add(item.openArtifactId);
    result.push({
      key: item.openArtifactId,
      itemId: item.id,
      artifactId: item.openArtifactId,
      artifactType: item.openArtifactType,
      title: artifactCardTitle(item, resolve),
    });
  }

  return result;
}

/**
 * Returns unique Base tables created or touched by completed tools in this thread, newest first.
 * Keeps project identity in the deduplication key, matches names with SQLite ASCII case-folding,
 * rejects CTE aliases and `DROP TABLE`, and uses each table's canonical catalog spelling.
 */
export function deriveThreadBaseTables(
  rows: ReadonlyArray<TurnItemRow>,
  options: {
    readonly projectId: ProjectId | null;
    readonly knownTablesByProject?: KnownBaseTablesByProject | undefined;
  },
): ReadonlyArray<ThreadBaseTableResource> {
  const byProjectAndTable = new Map<string, ThreadBaseTableResource>();

  const resolveCanonicalTableName = (projectId: ProjectId, tableName: string): string | null => {
    if (!options.knownTablesByProject) return tableName;
    const known = options.knownTablesByProject.get(projectId);
    if (known === undefined) return tableName;
    return known.get(sqliteFoldIdentifier(tableName)) ?? null;
  };

  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const item = rows[index]?.item;
    if (!item) continue;

    if (item.type === "system_notice" && item.baseTable !== undefined) {
      const projectId = item.baseTable.projectId;
      const canonicalName = resolveCanonicalTableName(projectId, item.baseTable.name);
      if (!canonicalName) continue;
      const route = baseLinkRoute({ table: canonicalName });
      if (!route) continue;
      const key = `${projectId}:${sqliteFoldIdentifier(canonicalName)}`;
      if (byProjectAndTable.has(key)) continue;
      byProjectAndTable.set(key, {
        key,
        projectId,
        tableName: canonicalName,
        route,
      });
      continue;
    }

    if (item.type === "dynamic_tool") {
      if (item.status !== "completed" || isDropTableToolCall(item)) continue;
      const projectId = options.projectId;
      if (!projectId) continue;
      const rawRoute = baseRouteForTool(item, false);
      if (!rawRoute) continue;
      const inferredName = baseTableFromRoute(rawRoute);
      if (!inferredName || isShadowedByCteAlias(item, inferredName)) continue;
      const canonicalName = resolveCanonicalTableName(projectId, inferredName);
      if (!canonicalName) continue;
      const route = baseLinkRoute({ table: canonicalName });
      if (!route) continue;
      const key = `${projectId}:${sqliteFoldIdentifier(canonicalName)}`;
      if (byProjectAndTable.has(key)) continue;
      byProjectAndTable.set(key, {
        key,
        projectId,
        tableName: canonicalName,
        route,
      });
    }
  }

  return [...byProjectAndTable.values()];
}

/**
 * Returns running device sessions attached to this thread, deduplicated by `(hostId, deviceId)`.
 */
export function deriveThreadDeviceResources(
  state: DeviceServiceState | null | undefined,
  threadId: ThreadId,
): ReadonlyArray<ThreadDeviceResource> {
  if (!state) return [];
  const seen = new Set<string>();
  const result: ThreadDeviceResource[] = [];

  for (const session of state.sessions) {
    if (session.threadId !== threadId) continue;
    const key = JSON.stringify([session.hostId, session.deviceId]);
    if (seen.has(key)) continue;
    seen.add(key);

    const device = state.devices.find(
      (entry) => entry.hostId === session.hostId && entry.id === session.deviceId,
    );
    const host = state.hosts.find((entry) => entry.id === session.hostId);
    result.push({
      key,
      hostId: session.hostId,
      deviceId: session.deviceId,
      platform: session.platform,
      name: device?.name ?? (session.platform === "ios" ? "iOS Simulator" : "Android Emulator"),
      version: device?.version ?? null,
      hostLabel: host?.label ?? null,
    });
  }

  return result;
}

const DEFAULT_MAX_LAUNCHER_SUBAGENTS = 4;

/**
 * Picks up to `maxCount` top-level subagent rows for quick access in surface launchers.
 * When more than `maxCount` exist, rows awaiting approval/input or actively running come first.
 */
export function selectLauncherSubagentRows(
  rows: ReadonlyArray<ThreadSubagentOverviewRow>,
  maxCount = DEFAULT_MAX_LAUNCHER_SUBAGENTS,
): ReadonlyArray<ThreadSubagentOverviewRow> {
  const topLevel = rows.filter((row) => row.depth === 0);
  const candidates = topLevel.length > 0 ? topLevel : rows;
  if (candidates.length <= maxCount) return candidates;

  const needsAttention: ThreadSubagentOverviewRow[] = [];
  const active: ThreadSubagentOverviewRow[] = [];
  const rest: ThreadSubagentOverviewRow[] = [];

  for (const row of candidates) {
    const request = row.childShell !== null ? subagentRequest(row.childShell) : null;
    if (request !== null) {
      needsAttention.push(row);
    } else if (row.active || row.subtreeActive) {
      active.push(row);
    } else {
      rest.push(row);
    }
  }

  return [...needsAttention, ...active, ...rest].slice(0, maxCount);
}

/**
 * [INPUT]: Visible turn items for a thread, message resolver, project App summaries (with Base catalog), side chat shells, and device service state.
 * [OUTPUT]: Artifact link targets, deduplicated thread artifacts, verified Base tables, side chats, active devices, and capped subagent rows.
 * [POS]: Shared projection logic consumed by both PC RightPanelTabs and Mobile inspector launchers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  BOTTEGA_BASE_TOOLS,
  artifactReferenceItemId,
  type AppSummary,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import type {
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { baseTableFromRoute } from "@t3tools/contracts/baseRoutes";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { compactDynamicToolOutput } from "@t3tools/shared/toolOutput";
import * as DateTime from "effect/DateTime";
import {
  shellRuntime,
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
} from "../state/models.ts";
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

export type ThreadSideChatAttention = "approval" | "user_input";

export interface ThreadSideChatResource {
  readonly threadId: ThreadId;
  readonly title: string;
  readonly status: string | null;
  readonly active: boolean;
  readonly attention: ThreadSideChatAttention | null;
}

export interface DeriveThreadSideChatsInput {
  readonly currentThreadId: ThreadId;
  readonly liveShells: ReadonlyArray<
    Pick<
      EnvironmentThreadShell,
      "source" | "hasPendingApprovals" | "hasPendingUserInput" | "pendingSubagentRequest"
    >
  >;
  readonly archivedShells?: ReadonlyArray<OrchestrationV2ThreadShell> | undefined;
  readonly isThreadHidden?: ((threadId: ThreadId) => boolean) | undefined;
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

/** Reuse the card's session, including when the same link appears in several replies. */
export function artifactLinkTarget(rows: ReadonlyArray<TurnItemRow>, artifactId: string) {
  const card = rows.findLast(
    ({ item }) => item.type === "system_notice" && item.openArtifactId === artifactId,
  )?.item;
  return {
    threadId: card?.threadId,
    itemId: card?.id ?? artifactReferenceItemId(artifactId),
    title: card?.title,
    type: card?.type === "system_notice" ? card.openArtifactType : undefined,
  };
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
export const DEFAULT_MAX_LAUNCHER_SIDE_CHATS = 4;

function sideChatParentThreadId(
  thread: Pick<OrchestrationV2ThreadShell, "forkedFrom" | "lineage">,
): ThreadId | null {
  return thread.forkedFrom?.type === "run"
    ? thread.forkedFrom.threadId
    : thread.lineage.parentThreadId;
}

function liveSideChatAttention(
  shell: DeriveThreadSideChatsInput["liveShells"][number],
): ThreadSideChatAttention | null {
  if (shell.hasPendingApprovals || shell.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (shell.hasPendingUserInput || shell.pendingSubagentRequest === "user_input") {
    return "user_input";
  }
  return null;
}

function archivedSideChatAttention(
  thread: OrchestrationV2ThreadShell,
): ThreadSideChatAttention | null {
  const kind = thread.pendingRuntimeRequest?.kind;
  if (kind !== undefined && kind !== "user_input" && kind !== "auth_refresh") {
    return "approval";
  }
  if (
    kind === "user_input" ||
    (thread.pendingBackgroundTasks ?? []).some((task) => task.needsUserAction === true)
  ) {
    return "user_input";
  }
  return null;
}

/**
 * Returns deduplicated side chats belonging to `currentThreadId`.
 * Live shells take precedence over archived copies; attention-needing and active rows sort first,
 * followed by newest-created-first ordering within each group.
 */
export function deriveThreadSideChats(
  input: DeriveThreadSideChatsInput,
): ReadonlyArray<ThreadSideChatResource> {
  const seen = new Set<ThreadId>();
  const entries: Array<{
    readonly resource: ThreadSideChatResource;
    readonly createdAt: number;
  }> = [];

  const append = (
    thread: OrchestrationV2ThreadShell,
    attention: ThreadSideChatAttention | null,
  ) => {
    if (seen.has(thread.id)) return;
    if (thread.lineage.sideChat !== true) return;
    if (thread.id === input.currentThreadId) return;
    if (sideChatParentThreadId(thread) !== input.currentThreadId) return;
    if (input.isThreadHidden?.(thread.id) === true) return;
    seen.add(thread.id);

    const runtime = shellRuntime(thread);
    const status = runtime?.status ?? thread.status ?? null;
    entries.push({
      resource: {
        threadId: thread.id,
        title: thread.title.trim(),
        status,
        active: threadRuntimeIsActive(runtime),
        attention,
      },
      createdAt: DateTime.toEpochMillis(thread.createdAt),
    });
  };

  for (const shell of input.liveShells) {
    append(shell.source, liveSideChatAttention(shell));
  }
  for (const thread of input.archivedShells ?? []) {
    append(thread, archivedSideChatAttention(thread));
  }

  const priorityRank = (resource: ThreadSideChatResource): number => {
    if (resource.attention !== null) return 0;
    if (resource.active) return 1;
    return 2;
  };

  return [...entries]
    .sort((left, right) => {
      const rankDelta = priorityRank(left.resource) - priorityRank(right.resource);
      if (rankDelta !== 0) return rankDelta;
      if (left.createdAt !== right.createdAt) {
        return right.createdAt - left.createdAt;
      }
      return left.resource.threadId < right.resource.threadId
        ? -1
        : left.resource.threadId > right.resource.threadId
          ? 1
          : 0;
    })
    .map((entry) => entry.resource);
}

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

/**
 * [INPUT]: Projected user prompts, database calls, and committed table notices.
 * [OUTPUT]: Per-turn Base reply links and the destinations used by Base tool actions.
 * [POS]: Shared conversation navigation for the web, desktop, and native clients.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  BOTTEGA_BASE_TOOLS,
  type BaseTableRef,
  type OrchestrationV2TurnItem,
  type RunId,
} from "@t3tools/contracts";
import {
  baseRecordToken,
  baseTargetRoute,
  maxBaseRouteLength,
  type BaseTarget,
} from "@t3tools/contracts/baseRoutes";
import {
  collectComposerContextReferences,
  isInsideMarkdownCode,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { compactDynamicToolOutput } from "@t3tools/shared/toolOutput";

const baseTools: ReadonlySet<string> = new Set(Object.values(BOTTEGA_BASE_TOOLS));
const baseChipId = toKindScopedComposerContextId("bottega-skill", "use-base");

function usesBase(item: Extract<OrchestrationV2TurnItem, { type: "user_message" }>) {
  return (
    item.context?.records.some(
      (record) =>
        record.kind === "bottega-skill" && "skillId" in record && record.skillId === "use-base",
    ) ||
    collectComposerContextReferences(item.text).some(
      (ref) =>
        ref.kind === "bottega-skill" &&
        ref.contextId === baseChipId &&
        !isInsideMarkdownCode(item.text, ref.start + 1),
    )
  );
}

export function baseLinkRoute(target: BaseTarget): string {
  if (target.table && /^(?:_base_|_bottega_|sqlite_)/i.test(target.table)) return "";
  try {
    const route = baseTargetRoute(target);
    return route.length <= maxBaseRouteLength ? route : "";
  } catch {
    return "";
  }
}

function tableFrom(tool: string, input: unknown) {
  if (!input || typeof input !== "object") return;
  if ("arguments" in input && typeof input.arguments === "object")
    return tableFrom(tool, input.arguments);
  if (tool === BOTTEGA_BASE_TOOLS.createTable && "name" in input && typeof input.name === "string")
    return input.name;
  if (!("sql" in input) || typeof input.sql !== "string") return;
  const sql = input.sql.replace(/'(?:[^']|'')*'|--[^\r\n]*|\/\*[\s\S]*?\*\//g, " ");
  const match =
    /\b(?:from|into|update(?:\s+or\s+(?:rollback|abort|replace|fail|ignore))?|table)\s+(?:if\s+not\s+exists\s+)?(?:(?:main)\s*\.\s*)?(?:"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]+)\]|([\p{L}\p{N}_]+))/iu.exec(
      sql,
    );
  return (
    match?.[1]?.replaceAll('""', '"') ??
    match?.[2]?.replaceAll("``", "`") ??
    match?.[3] ??
    match?.[4]
  );
}

export function baseRouteForTool(item: OrchestrationV2TurnItem | undefined, includeRecord = true) {
  if (item?.type !== "dynamic_tool") return;
  const tool = resolveT3McpToolId(item.toolName);
  if (!tool || !baseTools.has(tool)) return;
  const output = compactDynamicToolOutput(item.output, tool);
  if (output?.isError || item.status === "failed") return "";
  const record = output?.record;
  if (record) {
    if (record.table === "_base_views" || record.table === "_base_fields") {
      const isView = record.table === "_base_views";
      const field = record.key.find(({ column }) => column === (isView ? "id" : "table_name"));
      if (field?.storage === "text" && typeof field.value === "string") {
        return baseLinkRoute(isView ? { view: field.value } : { table: field.value });
      }
      return "";
    }
    return baseLinkRoute({
      table: record.table,
      ...(includeRecord ? { record: baseRecordToken(record.key) } : {}),
    });
  }
  const table = tableFrom(tool, item.input);
  return table ? baseLinkRoute({ table }) : "";
}

export interface BaseReply {
  readonly route: string;
  readonly createdTable?: BaseTableRef;
}

export function deriveBaseReplies(rows: ReadonlyArray<{ readonly item: OrchestrationV2TurnItem }>) {
  const replies = new Map<RunId, BaseReply>();
  for (const { item } of rows) {
    if (item.runId && item.type === "user_message" && usesBase(item))
      replies.set(item.runId, { route: "" });
  }
  if (replies.size === 0) return replies;
  for (const { item } of rows) {
    if (!item.runId || item.status !== "completed") continue;
    const reply = replies.get(item.runId);
    if (!reply || reply.createdTable) continue;
    if (item.type === "system_notice" && item.baseTable) {
      const route = baseLinkRoute({ table: item.baseTable.name });
      if (route) replies.set(item.runId, { route, createdTable: item.baseTable });
    } else if (item.type === "dynamic_tool") {
      // A verification query can read another table after the agent has finished the user's edit.
      if (reply.route && resolveT3McpToolId(item.toolName) === BOTTEGA_BASE_TOOLS.query) continue;
      const route = baseRouteForTool(item, false);
      if (route) replies.set(item.runId, { route });
    }
  }
  return replies;
}

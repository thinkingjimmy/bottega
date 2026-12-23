/**
 * [INPUT]: A projected Base database call and its optional verified record.
 * [OUTPUT]: A local Base route for a tool action, reply, or App picker.
 * [POS]: Base-specific navigation behind the shared tool presentation entry point.
 * [PROTOCOL]: Update this header when making changes.
 */
import { BOTTEGA_BASE_TOOLS } from "@t3tools/contracts/bottega";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import {
  baseRecordToken,
  baseTargetRoute,
  maxBaseRouteLength,
  type BaseTarget,
} from "@t3tools/contracts/baseRoutes";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { compactDynamicToolOutput } from "@t3tools/shared/toolOutput";

const baseTools: ReadonlySet<string> = new Set(Object.values(BOTTEGA_BASE_TOOLS));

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
  if (
    tool === BOTTEGA_BASE_TOOLS.updateAttachments &&
    "table" in input &&
    typeof input.table === "string"
  )
    return input.table;
  if (
    tool === BOTTEGA_BASE_TOOLS.exec &&
    "rowUpdate" in input &&
    input.rowUpdate !== null &&
    typeof input.rowUpdate === "object" &&
    "table" in input.rowUpdate &&
    typeof input.rowUpdate.table === "string"
  )
    return input.rowUpdate.table;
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
  // Pending-writeback lifecycle rows (armed/bound/executing/settled-queue) have no verified record
  // commit of their own; only committed immediate/synthetic rows carry record navigation.
  if (
    output?.status === "armed" ||
    output?.status === "bound" ||
    output?.status === "executing" ||
    output?.status === "completed" ||
    output?.status === "cancelled" ||
    output?.status === "failed" ||
    output?.status === "expired"
  ) {
    return undefined;
  }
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

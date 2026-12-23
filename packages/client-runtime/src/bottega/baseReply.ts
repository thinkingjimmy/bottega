/**
 * [INPUT]: Projected user prompts, database calls, and committed table notices.
 * [OUTPUT]: One Base result link for each turn that invoked the Base command.
 * [POS]: Shared conversation navigation for the web, desktop, and native clients.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RunId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_TOOLS, type BaseTableRef } from "@t3tools/contracts/bottega";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import {
  collectComposerContextReferences,
  isInsideMarkdownCode,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { baseLinkRoute, baseRouteForTool } from "./baseToolRoute.ts";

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
      const route = baseRouteForTool(item, false);
      if (!route) continue;
      const currentIsView = reply.route.startsWith("view/");
      const nextIsView = route.startsWith("view/");
      if (currentIsView && !nextIsView) continue;
      // At equal specificity, a verification read should keep the target of the edit.
      if (
        reply.route &&
        currentIsView === nextIsView &&
        resolveT3McpToolId(item.toolName) === BOTTEGA_BASE_TOOLS.query
      )
        continue;
      replies.set(item.runId, { route });
    }
  }
  return replies;
}

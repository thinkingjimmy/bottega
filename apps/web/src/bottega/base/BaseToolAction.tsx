/**
 * [INPUT]: A saved Base table or projected database call, the scoped thread, and its right panel.
 * [OUTPUT]: BaseTableCard, BaseToolAction, and baseRouteForTool open the shared Base tab at a table or an identified record.
 * [POS]: Base table links in conversation replies, tool activity, and the App picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_BASE_APP_ID,
  BOTTEGA_BASE_TOOLS,
  type BaseTableRef,
  type OrchestrationV2TurnItem,
  type ProjectId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import {
  baseRecordToken,
  baseTargetRoute,
  maxBaseRouteLength,
} from "@t3tools/contracts/baseRoutes";
import { compactDynamicToolOutput } from "@t3tools/shared/toolOutput";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { T, useGT } from "gt-react";
import { Table2Icon } from "lucide-react";
import { InlineButton } from "../../components/ui/button";
import { useRightPanelStore } from "../../rightPanelStore";
import { useThreadShell } from "../../state/entities";
import { PanelOpenButton } from "../panel/PanelOpenButton";

const baseTools: ReadonlySet<string> = new Set(Object.values(BOTTEGA_BASE_TOOLS));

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
  if (includeRecord && (tool === BOTTEGA_BASE_TOOLS.query || tool === BOTTEGA_BASE_TOOLS.exec)) {
    const record = compactDynamicToolOutput(item.output, tool)?.record;
    if (record && baseTableRoute(record.table))
      return baseTargetRoute({ table: record.table, record: baseRecordToken(record.key) });
  }
  return baseTableRoute(tableFrom(tool, item.input));
}

function baseTableRoute(table: string | undefined) {
  if (!table || table.toLowerCase().startsWith("_base_")) return "";
  try {
    const route = `table/${encodeURIComponent(table)}`;
    return route.length <= maxBaseRouteLength ? route : "";
  } catch {
    return "";
  }
}

function openBase(threadRef: ScopedThreadRef, projectId: ProjectId, route: string) {
  useRightPanelStore.getState().openApp(threadRef, {
    projectId,
    appId: BOTTEGA_BASE_APP_ID,
    name: "Base",
    route,
  });
}

export function BaseTableCard({
  table,
  threadRef,
}: {
  table: BaseTableRef;
  threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const route = baseTableRoute(table.name);
  if (!route) return null;
  return (
    <PanelOpenButton
      title={table.name}
      icon={Table2Icon}
      label={gt("Open {title}", { title: table.name })}
      onClick={() => openBase(threadRef, table.projectId, route)}
    />
  );
}

export function BaseToolAction({
  item,
  threadRef,
}: {
  item: OrchestrationV2TurnItem | undefined;
  threadRef: ScopedThreadRef | null;
}) {
  const route = baseRouteForTool(item);
  return threadRef && route !== undefined ? <OpenBase threadRef={threadRef} route={route} /> : null;
}

function OpenBase({ threadRef, route }: { threadRef: ScopedThreadRef; route: string }) {
  const thread = useThreadShell(threadRef);
  if (!thread) return null;
  return (
    <InlineButton
      data-base-route={route}
      onClick={(event) => {
        event.stopPropagation();
        openBase(threadRef, thread.projectId, route);
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <T>Open in Base</T>
    </InlineButton>
  );
}

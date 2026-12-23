/**
 * [INPUT]: A provider context report and the latest usage in the same conversation.
 * [OUTPUT]: Ordered window categories with localized labels, colors and live growth.
 * [POS]: Presentation data for the thread context meter and its disclosure.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextBreakdown } from "@t3tools/contracts/bottega";
export { contextBreakdownRows } from "@t3tools/shared/bottega/contextBreakdown";
import { msg } from "gt-react";

type Category = ContextBreakdown["categories"][number];

const labels: Readonly<Record<string, string>> = {
  messages: msg("Messages"),
  mcp_tools: msg("MCP tools"),
  system_tools: msg("System tools"),
  memory_files: msg("Memory files"),
  skills: msg("Skills"),
  system_prompt: msg("System prompt"),
  mcp_instructions: msg("MCP server instructions"),
  custom_agents: msg("Custom agents"),
  since_update: msg("Since last update"),
  autocompact_buffer: msg("Autocompact buffer"),
  compact_buffer: msg("Compaction buffer"),
  free_space: msg("Free space"),
  system_tools_deferred: msg("System tools (deferred)"),
  mcp_tools_deferred: msg("MCP tools (deferred)"),
};

export function contextCategoryLabel(row: Category, translate: (message: string) => string) {
  const label = row.id && Object.hasOwn(labels, row.id) ? labels[row.id] : undefined;
  return label ? translate(label) : row.label;
}

export function contextCategoryColor(row: Category) {
  if (row.kind === "free") return "bg-muted-foreground/15";
  if (row.kind !== "used") return "bg-muted-foreground/40";
  switch (row.id) {
    case "messages":
      return "bg-blue-500 dark:bg-blue-400";
    case "mcp_tools":
      return "bg-orange-500 dark:bg-orange-400";
    case "system_tools":
      return "bg-teal-500 dark:bg-teal-400";
    case "since_update":
      return "bg-violet-500 dark:bg-violet-400";
    default:
      return "bg-muted-foreground/75";
  }
}

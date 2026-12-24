/**
 * [INPUT]: Pending tasks, thread turn items, and the shared shell label helpers.
 * [OUTPUT]: Background work rows with a concise label and the original command and output identity.
 * [POS]: Resolves the same task for the composer shelf and its details dialog.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  commandDisplayText,
  commandPreviewText,
} from "@t3tools/client-runtime/work-log/command-label";
import type { OrchestrationV2PendingBackgroundTask } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

export function backgroundWorkRow(
  task: OrchestrationV2PendingBackgroundTask,
  turnItems: ThreadStructure["turnItems"],
  fallbackLabel: string,
) {
  const nativeId = task.nativeItemId ?? task.taskId;
  const item = turnItems.findLast((candidate) => {
    if (task.itemId !== undefined) return candidate.id === task.itemId;
    return (
      (!task.sourceThreadId || candidate.threadId === task.sourceThreadId) &&
      (candidate.nativeItemRef?.nativeId || candidate.id) === nativeId
    );
  });
  let command = task.command ?? (item?.type === "command_execution" ? item.input : undefined);
  const description = task.description?.trim();
  // Some providers send only a description. Treat it as code only when shell syntax identifies it.
  if (
    !command &&
    description &&
    (task.kind === "command" || task.kind === "monitor") &&
    commandPreviewText(description) !== description
  ) {
    command = description;
  }
  const isCommandLabel =
    !!command && (!description || commandDisplayText(command) === fallbackLabel);
  return {
    task,
    item,
    command,
    label: isCommandLabel ? commandPreviewText(command ?? fallbackLabel) : fallbackLabel,
    isCommandLabel,
    progress: item?.type === "subagent" ? item.progress?.replace(/\s+/gu, " ").trim() : undefined,
    updatedAtMs: item?.type === "subagent" ? DateTime.toEpochMillis(item.updatedAt) : 0,
  };
}

export type BackgroundWorkRow = ReturnType<typeof backgroundWorkRow>;

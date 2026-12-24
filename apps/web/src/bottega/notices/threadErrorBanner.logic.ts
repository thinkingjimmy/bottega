/**
 * [INPUT]: The thread runtime error source and visible timeline items.
 * [OUTPUT]: threadErrorHasTimelineRow.
 * [POS]: Determines when the timeline already presents the same error as the chat banner.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  ThreadStructureRuntime,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/models";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";

export function threadErrorHasTimelineRow(
  runtime: Pick<ThreadStructureRuntime, "lastError" | "lastErrorSource">,
  threadId: ThreadId,
  rows: ReadonlyArray<ThreadStructureVisibleTurnItem>,
): boolean {
  const source = runtime.lastErrorSource;
  if (!source) return false;

  // The runtime appends the completion time to the source record ID.
  const separator = source.lastIndexOf("@");
  if (separator < 0) return false;
  const itemId = source.slice(0, separator);
  return rows.some(
    ({ sourceThreadId, sourceItemId, item }) =>
      sourceThreadId === threadId &&
      sourceItemId === itemId &&
      item.type === "error" &&
      item.status === "failed" &&
      item.failure.message === runtime.lastError,
  );
}

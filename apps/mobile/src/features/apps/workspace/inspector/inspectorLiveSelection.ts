/**
 * [INPUT]: Live in-pane selection reports (active browser tab, device key, or local preview URL).
 * [OUTPUT]: Zero-dependency selection hook and collapse-handoff consumer for embedded third-column previews.
 * [POS]: Decouples embedded preview screens from AdaptiveWorkspaceLayout so their unit tests stay lightweight.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect } from "react";

import type { ThreadInspectorTarget } from "../../../threads/thread-inspector-navigation";

export type InspectorLiveSelectionEntry =
  | {
      readonly kind: "browser" | "device";
      readonly environmentId: string;
      readonly threadId: string;
      readonly value: string | null;
    }
  | {
      readonly kind: "localPreview";
      readonly environmentId: string;
      readonly initialUrl: string;
      readonly value: string | null;
    };

const liveInspectorSelections = new Map<string, string>();

function liveSelectionKey(
  target:
    | Pick<ThreadInspectorTarget, "type" | "environmentId" | "threadId" | "url">
    | InspectorLiveSelectionEntry,
): string | null {
  if ("kind" in target) {
    return target.kind === "localPreview"
      ? `localPreview:${target.environmentId}:${target.initialUrl}`
      : `${target.kind}:${target.environmentId}:${target.threadId}`;
  }
  if (target.type === "browser" || target.type === "device") {
    return `${target.type}:${target.environmentId}:${target.threadId}`;
  }
  if (target.type === "localPreview" && target.url) {
    return `localPreview:${target.environmentId}:${target.url}`;
  }
  return null;
}

export function consumeLiveInspectorSelection(
  target: ThreadInspectorTarget | undefined,
): string | null {
  if (target === undefined) return null;
  const key = liveSelectionKey(target);
  if (key === null) return null;
  const value = liveInspectorSelections.get(key) ?? null;
  liveInspectorSelections.delete(key);
  return value;
}

/**
 * Reports an embedded pane's current on-screen selection (active browser tab,
 * device key, or local URL) so collapsing the column hands off what is visible
 * without mutating route params or remounting the pane.
 */
export function useReportInspectorSelection(entry: InspectorLiveSelectionEntry | null) {
  const key = entry === null ? null : liveSelectionKey(entry);
  const value = entry?.value ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors live embedded pane selection into the collapse-handoff store without remounting
  useEffect(() => {
    if (key === null) return;
    if (value) liveInspectorSelections.set(key, value);
    else liveInspectorSelections.delete(key);
  }, [key, value]);
}

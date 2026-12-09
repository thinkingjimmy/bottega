/**
 * [INPUT]: Native iOS search-controller dismissal text alongside current workspace or AppBar search state.
 * [OUTPUT]: Pure state-sync decisions for WorkspaceToolbar and AppBar when UIKit dismisses search.
 * [POS]: Bridges iOS 27's integrated search close button, which dismisses UISearchController without firing cancel or text-change callbacks.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { WorkspaceSearchMode } from "../../layout/workspace/workspace-tabs-state";

export type WorkspaceSearchDismissAction = "ignore" | "cancel" | "clear-and-cancel";
export type AppBarSearchDismissAction = "ignore" | "clear-query" | "clear-native-and-query";

export function resolveWorkspaceSearchDismissAction(input: {
  readonly hostVisible: boolean;
  readonly searchMode: WorkspaceSearchMode;
  readonly query: string;
  readonly dismissedText: string;
}): WorkspaceSearchDismissAction {
  if (!input.hostVisible) return "ignore";
  if (input.searchMode === "resting" && input.query === "") return "ignore";
  return input.dismissedText === "" ? "cancel" : "clear-and-cancel";
}

export function resolveAppBarSearchDismissAction(input: {
  readonly currentText: string;
  readonly dismissedText: string;
}): AppBarSearchDismissAction {
  if (input.currentText === "" && input.dismissedText === "") return "ignore";
  return input.dismissedText === "" ? "clear-query" : "clear-native-and-query";
}

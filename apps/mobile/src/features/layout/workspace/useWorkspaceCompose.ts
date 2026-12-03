/**
 * [INPUT]: Workspace selection, enabled tabs, and the new task action.
 * [OUTPUT]: The compose action when the Threads tab is open.
 * [POS]: Keeps workspace compose controls on destinations that can start a thread.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";
import { useEnabledNavigationTabs } from "./navigation-tabs";
import { useWorkspaceTabControls, useWorkspaceTabsSelector } from "./WorkspaceTabsContext";

/** What the compose button starts on the selected tab; null where the tab has nothing to start. */
export function useWorkspaceCompose() {
  const workspace = useWorkspaceTabControls();
  const threadsSelected = useWorkspaceTabsSelector((state) => state.selectedTab === "threads");
  const enabled = useEnabledNavigationTabs();
  const { startNewTask } = useAdaptiveWorkspaceLayout();
  if (
    !workspace ||
    workspace.settingsOpen ||
    !enabled.includes("threads") ||
    threadsSelected !== true
  )
    return null;
  return startNewTask;
}

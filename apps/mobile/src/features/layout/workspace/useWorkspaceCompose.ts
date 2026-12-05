/**
 * [INPUT]: Workspace selection, enabled tabs, and the new task action.
 * [OUTPUT]: The new chat action on Chats and Settings when Chats is enabled.
 * [POS]: Supplies the compose button in the iOS workspace dock and toolbars.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";
import { useEnabledNavigationTabs } from "./navigation-tabs";
import { useWorkspaceTabControls, useWorkspaceTabsSelector } from "./WorkspaceTabsContext";

/** Both home tabs open the same new chat flow. */
export function useWorkspaceCompose() {
  const workspace = useWorkspaceTabControls();
  const threadsSelected = useWorkspaceTabsSelector((state) => state.selectedTab === "threads");
  const enabled = useEnabledNavigationTabs();
  const { startNewTask } = useAdaptiveWorkspaceLayout();
  if (
    !workspace ||
    !enabled.includes("threads") ||
    (!workspace.settingsOpen && threadsSelected !== true)
  )
    return null;
  return startNewTask;
}

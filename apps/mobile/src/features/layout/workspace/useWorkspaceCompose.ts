/**
 * [INPUT]: Workspace controls, enabled tabs, and the new task action.
 * [OUTPUT]: The new chat action across all home tabs when Chats is enabled.
 * [POS]: Supplies the compose button in the iOS workspace dock and toolbars.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";
import { useEnabledNavigationTabs } from "./navigation-tabs";
import { useWorkspaceTabControls } from "./WorkspaceTabsContext";

/** All home tabs open the same new chat flow so the dock stays steady across switches. */
export function useWorkspaceCompose() {
  const workspace = useWorkspaceTabControls();
  const enabled = useEnabledNavigationTabs();
  const { startNewTask } = useAdaptiveWorkspaceLayout();
  if (!workspace || !enabled.includes("threads")) return null;
  return startNewTask;
}

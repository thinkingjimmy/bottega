/**
 * [INPUT]: Enabled workspace sections and the active destination.
 * [OUTPUT]: The tabs and selection for the iOS workspace bar.
 * [POS]: Keeps Chats and Settings on the bar while developer sections open from the workspace menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useWorkspaceTabs } from "../../layout/workspace/WorkspaceTabsContext";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";

export function useIosWorkspaceTabBar() {
  const { state, settingsOpen } = useWorkspaceTabs()!;
  const enabled = useEnabledNavigationTabs();
  const primary = enabled.filter((tab) => tab === "threads");
  const selected =
    !settingsOpen && state.selectedTab === "threads" && primary.length > 0 ? "threads" : "settings";
  return { enabled, primary, selected } as const;
}

/**
 * [INPUT]: Enabled workspace sections and the active destination.
 * [OUTPUT]: The tabs, selection, and system selection color for the iOS workspace bar.
 * [POS]: Keeps Chats and Settings on the bar while developer sections open from the workspace menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import { PlatformColor } from "react-native";
import { useWorkspaceTabs } from "../../layout/workspace/WorkspaceTabsContext";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";

const selectedColor = PlatformColor("systemBlueColor");

export function useIosWorkspaceTabBar() {
  const { state, settingsOpen } = useWorkspaceTabs()!;
  const enabled = useEnabledNavigationTabs();
  const primary = enabled.filter((tab) => tab === "threads");
  const selected =
    !settingsOpen && state.selectedTab === "threads" && primary.length > 0 ? "threads" : "settings";
  return { enabled, primary, selected, selectedColor } as const;
}

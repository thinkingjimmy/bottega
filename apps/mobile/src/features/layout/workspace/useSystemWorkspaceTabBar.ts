import { isDuoDevice } from "../../../lib/device-type";
import { Platform } from "react-native";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";
import { useDeviceType, useNativeLayoutMetrics } from "../../../native/native-layout-metrics";
import { useWorkspaceTabControls, useWorkspaceTabsSelector } from "./WorkspaceTabsContext";
import { workspaceUsesColumns } from "./workspace-tabs-state";

function useWorkspacePage() {
  const settingsOpen = useWorkspaceTabControls()?.settingsOpen ?? false;
  return (
    useWorkspaceTabsSelector((state) => !workspaceUsesColumns(state.selectedTab, settingsOpen)) ===
    true
  );
}

export function useSidebarWorkspaceTabs(): "picker" | "toolbar" | null {
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  const metrics = useNativeLayoutMetrics();
  const page = useWorkspacePage();
  if (Platform.OS !== "ios" || !layout.usesSplitView || page) return null;
  if (deviceType === "pad") return null;
  // Portrait Duo has no system rail; keep its tabs in the sidebar like iPad.
  if (deviceType === "duo-unfolded" && (metrics?.verticalBarEdge ?? "none") === "none")
    return "picker";
  return (metrics?.verticalBarEdge ?? "none") === "none" ? "toolbar" : null;
}

export function useCompactWorkspaceTabs() {
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  // The compact glass picker reserves the trailing edge for a separate compose button.
  return (
    Platform.OS === "ios" &&
    deviceType !== "pad" &&
    !layout.usesSplitView &&
    !isDuoDevice(deviceType)
  );
}

// bottega: Portrait Duo has no system vertical rail, so single-page tabs like Space keep the floating Bottega dock.
export function useIosPortraitDuoNoRail(): boolean {
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  const metrics = useNativeLayoutMetrics();
  return (
    Platform.OS === "ios" &&
    layout.usesSplitView &&
    deviceType === "duo-unfolded" &&
    (metrics?.verticalBarEdge ?? "none") === "none"
  );
}

export function useSystemWorkspaceTabBar() {
  const deviceType = useDeviceType();
  const { layout } = useAdaptiveWorkspaceLayout();
  const sidebarTabs = useSidebarWorkspaceTabs();
  const compactTabs = useCompactWorkspaceTabs();
  // bottega: Portrait Duo has no system rail even when showing a single-page tab like Space.
  const portraitDuo = useIosPortraitDuoNoRail();
  return (
    Platform.OS === "ios" &&
    deviceType !== "pad" &&
    layout.variant !== "medium" &&
    sidebarTabs === null &&
    !compactTabs &&
    !portraitDuo
  );
}

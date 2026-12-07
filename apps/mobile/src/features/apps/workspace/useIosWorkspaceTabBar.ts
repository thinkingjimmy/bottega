/**
 * [INPUT]: Enabled workspace sections, active destination, device/column layout, and native tab row layout events.
 * [OUTPUT]: iOS workspace tab bar selection, cached tab row layout, and shared dock/header compose ownership hooks.
 * [POS]: Keeps Chats, Settings, and New chat placement consistent across iPhone, iPad (18+), and Duo layouts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useState } from "react";
import { Platform, PlatformColor } from "react-native";
import { isDuoDevice } from "../../../lib/device-type";
import { useDeviceType } from "../../../native/native-layout-metrics";
import { useNativeWorkspaceColumnsSupported } from "../../../native/NativeWorkspaceColumns";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../../layout/adaptive-workspace-context";
import {
  useWorkspaceTabControls,
  useWorkspaceTabs,
  useWorkspaceTabsSelector,
} from "../../layout/workspace/WorkspaceTabsContext";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";
import {
  useCompactWorkspaceTabs,
  useSidebarWorkspaceTabs,
} from "../../layout/workspace/useSystemWorkspaceTabBar";
import { workspaceUsesColumns } from "../../layout/workspace/workspace-tabs-state";

const selectedColor = PlatformColor("labelColor");

export const IOS_HOME_SELECTED_SYMBOLS = {
  threads: "text.bubble.fill",
  settings: "gearshape.fill",
} as const;

export interface IosTabRowLayout {
  readonly height: number;
  readonly bottom: number;
}

const cachedIosTabRowLayouts = new Map<string, IosTabRowLayout>();

export function useCachedIosTabRowLayout(placement: "column" | "window", bottomInset: number) {
  const key = `${placement}:${bottomInset}`;
  const [measured, setMeasured] = useState<{
    readonly key: string;
    readonly layout: IosTabRowLayout;
  } | null>(() => {
    const cached = cachedIosTabRowLayouts.get(key);
    return cached ? { key, layout: cached } : null;
  });
  const row = measured?.key === key ? measured.layout : cachedIosTabRowLayouts.get(key);
  const onTabRowLayout = ({
    nativeEvent: { height, bottom },
  }: {
    readonly nativeEvent: IosTabRowLayout;
  }) => {
    const next: IosTabRowLayout = { height, bottom };
    cachedIosTabRowLayouts.set(key, next);
    setMeasured({ key, layout: next });
  };
  return { row, onTabRowLayout };
}

export function useIosDockOwnsCompose(): boolean {
  const deviceType = useDeviceType();
  const compactTabs = useCompactWorkspaceTabs();
  const sidebarTabs = useSidebarWorkspaceTabs();
  return compactTabs || sidebarTabs === "picker" || (Platform.OS === "ios" && deviceType === "pad");
}

export function useIosColumnDetailCompose(
  compose: (() => void) | null | undefined,
): (() => void) | undefined {
  const deviceType = useDeviceType();
  const dockOwnsCompose = useIosDockOwnsCompose();
  return deviceType === "duo-unfolded" && !dockOwnsCompose ? (compose ?? undefined) : undefined;
}

export function useIosAppBarCompose(onCompose: (() => void) | undefined): (() => void) | undefined {
  const { layout } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const usesNativeWorkspaceColumns = useNativeWorkspaceColumnsSupported();
  const deviceType = useDeviceType();
  const dockOwnsCompose = useIosDockOwnsCompose();
  const settingsOpen = useWorkspaceTabControls()?.settingsOpen ?? false;
  const usesColumns =
    useWorkspaceTabsSelector((state) => workspaceUsesColumns(state.selectedTab, settingsOpen)) ??
    true;
  const dockHiddenWithJsSidebar =
    !usesNativeWorkspaceColumns &&
    deviceType === "pad" &&
    layout.usesSplitView &&
    usesColumns &&
    !panes.primarySidebarVisible;
  const ownedByWorkspaceChrome =
    (dockOwnsCompose && !dockHiddenWithJsSidebar) ||
    (usesNativeWorkspaceColumns && isDuoDevice(deviceType));
  return layout.usesSplitView && !ownedByWorkspaceChrome ? onCompose : undefined;
}

export function useIosWorkspaceTabBar() {
  const { state, settingsOpen } = useWorkspaceTabs()!;
  const enabled = useEnabledNavigationTabs();
  const primary = enabled.filter((tab) => tab === "threads");
  const selected =
    !settingsOpen && state.selectedTab === "threads" && primary.length > 0 ? "threads" : "settings";
  return { enabled, primary, selected, selectedColor } as const;
}

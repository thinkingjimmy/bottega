/**
 * [INPUT]: Enabled workspace sections, active destination, device/column layout, and native tab row layout events.
 * [OUTPUT]: iOS workspace tab bar selection, compact width styles, cached tab row layout, and shared dock/header compose ownership hooks.
 * [POS]: Keeps Chats, Pull requests, Issues, Settings, and New chat placement consistent across iPhone, iPad (18+), and Duo layouts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useState } from "react";
import { Platform, PlatformColor, type ViewStyle } from "react-native";
import { isDuoDevice } from "../../../lib/device-type";
import { useDeviceType, useNativeLayoutMetrics } from "../../../native/native-layout-metrics";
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
import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";
import {
  useCompactWorkspaceTabs,
  useSidebarWorkspaceTabs,
} from "../../layout/workspace/useSystemWorkspaceTabBar";
import { workspaceUsesColumns } from "../../layout/workspace/workspace-tabs-state";

const selectedColor = PlatformColor("labelColor");

const IOS_HOME_PRIMARY_TABS = ["threads", "pullRequests", "issues"] as const;
export type IosHomePrimaryTab = (typeof IOS_HOME_PRIMARY_TABS)[number];
export type IosHomeDockTab = IosHomePrimaryTab | "settings";

function isIosHomePrimaryTab(tab: NavigationTab): tab is IosHomePrimaryTab {
  return IOS_HOME_PRIMARY_TABS.some((candidate) => candidate === tab);
}

export const IOS_HOME_SELECTED_SYMBOLS = {
  threads: "text.bubble.fill",
  settings: "gearshape.fill",
} as const;

export function iosHomeSelectedSymbol(tab: IosHomePrimaryTab) {
  return tab === "threads" ? IOS_HOME_SELECTED_SYMBOLS.threads : undefined;
}

export function iosCompactTabBarStyle(tabCount: number): ViewStyle {
  if (tabCount <= 1) return { width: 80 };
  if (tabCount === 2) return { width: 232 };
  if (tabCount === 3) return { flex: 1, minWidth: 0, maxWidth: 288 };
  return { flex: 1, minWidth: 0, maxWidth: 340 };
}

export function resolveIosWorkspaceTabBar(options: {
  readonly enabled: readonly NavigationTab[];
  readonly selectedTab: NavigationTab;
  readonly settingsOpen: boolean;
}) {
  const primary = options.enabled.filter(isIosHomePrimaryTab).slice(0, 3);
  const selected: IosHomeDockTab =
    !options.settingsOpen &&
    isIosHomePrimaryTab(options.selectedTab) &&
    primary.includes(options.selectedTab)
      ? options.selectedTab
      : "settings";
  return { primary, selected } as const;
}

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

export function useIosDockOwnsCompose(): boolean {
  const deviceType = useDeviceType();
  const compactTabs = useCompactWorkspaceTabs();
  const sidebarTabs = useSidebarWorkspaceTabs();
  const portraitDuo = useIosPortraitDuoNoRail();
  return (
    compactTabs ||
    sidebarTabs === "picker" ||
    portraitDuo ||
    (Platform.OS === "ios" && deviceType === "pad")
  );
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
  const { primary, selected } = resolveIosWorkspaceTabBar({
    enabled,
    selectedTab: state.selectedTab,
    settingsOpen,
  });
  return {
    enabled,
    primary,
    selected,
    selectedColor,
    selectedTab: state.selectedTab,
    settingsOpen,
  } as const;
}

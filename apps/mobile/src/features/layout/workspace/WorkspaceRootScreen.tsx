/**
 * [INPUT]: Workspace state, native column layout, and tab navigation controls.
 * [OUTPUT]: The iOS Home route with tab content, Settings list, and workspace toolbar.
 * [POS]: Renders the workspace root on phones and in the native primary column.
 * [PROTOCOL]: Update this header when making changes.
 */

import { WorkspaceNoTabs } from "./WorkspaceNoTabs";
import { isSharedSlotTab } from "./navigation-tab-order";
import { SharedSlotTitle } from "./SharedSlotTitle";
import { WORKSPACE_TAB_LABELS, useEnabledNavigationTabs } from "./navigation-tabs";
import { WorkspaceExtraTab } from "./WorkspaceExtraTab";
import { WorkspaceSettingsList } from "../../settings/SettingsRouteScreen";
import { WorkspaceSectionToolbar } from "./WorkspaceSectionToolbar";
import { useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { use } from "react";
import { View, useWindowDimensions } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { CompactBrandTitle } from "../../../components/CompactBrandTitle";
import { HeaderItemsWidthContext } from "../../../native/header-items-width";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import {
  NativePrimaryColumnContext,
  NativeWorkspaceTabActivityContext,
} from "../../../native/v5-workspace-context";
import { isDuoDevice } from "../../../lib/device-type";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import {
  useDeviceType,
  useNativeColumnLayoutMetrics,
  useNativeLayoutMetrics,
} from "../../../native/native-layout-metrics";
// bottega: Render Space as a first-class workspace tab and preserve its Create button under UIKit's vertical rail.
import { SpaceScreen } from "../../apps/space/SpaceScreen";
import { IosSpaceHeaderCreateAction } from "../../apps/workspace/IosSpaceHeaderCreateAction";
// bottega: Use the static Bottega wordmark in the iOS thread home header.
import { ThreadWorkspaceBrand } from "../../apps/workspace/ThreadHomeChrome";
import { HomeRouteScreen } from "../../home/HomeRouteScreen";
import { WorkspaceConnectionTitle } from "../../home/WorkspaceConnectionTitle";
import { useAdaptiveWorkspaceLayout } from "../AdaptiveWorkspaceLayout";
import { PullRequestsScreen } from "../../pull-requests/PullRequestsScreen";
import { IssuesScreen } from "../../issues/IssuesScreen";
import {
  WorkspaceTabsContext,
  WorkspaceTabsProvider,
  useWorkspaceTabControls,
  useWorkspaceTabs,
} from "./WorkspaceTabsContext";
import { WorkspaceToolbar } from "./WorkspaceToolbar";
import {
  WORKSPACE_DOCK,
  workspaceDockBottomClearance,
  workspaceUsesColumns,
} from "./workspace-tabs-state";
import { WorkspaceTabDock } from "./WorkspaceTabDock";
import {
  useCompactWorkspaceTabs,
  useIosPortraitDuoNoRail,
  useSidebarWorkspaceTabs,
  useSystemWorkspaceTabBar,
} from "./useSystemWorkspaceTabBar";
import { openSettings } from "../../settings/settings-navigation";

const TAB_TITLES = WORKSPACE_TAB_LABELS;

function WorkspaceRootTitle(props: {
  readonly columnWidth: number;
  readonly onOpenEnvironments: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { state } = useWorkspaceTabs()!;
  const maxWidth = Math.max(0, props.columnWidth - (use(HeaderItemsWidthContext) ?? 160));
  const enabled = useEnabledNavigationTabs();
  const tabTitle = enabled.length
    ? m(TAB_TITLES[state.selectedTab])
    : gt({ context: "screen title when every navigation tab is hidden" })`Navigation`;
  if (enabled.length > 0 && state.selectedTab === "threads") {
    return (
      <View className="min-h-11 flex-row items-center gap-2" style={{ maxWidth }}>
        <ThreadWorkspaceBrand maxWidth={maxWidth} />
        <WorkspaceConnectionTitle
          brand={null}
          maxWidth={Math.max(0, maxWidth - 91)}
          onPress={props.onOpenEnvironments}
        />
      </View>
    );
  }
  return (
    <View style={{ width: maxWidth, minHeight: 32, justifyContent: "center" }}>
      <WorkspaceConnectionTitle
        brand={
          // bottega: Space uses the same top-level workspace title as Pull requests and Issues.
          isSharedSlotTab(state.selectedTab) || state.selectedTab === "space" ? (
            <SharedSlotTitle tab={state.selectedTab} />
          ) : (
            <CompactBrandTitle
              accessibilityLabel={gt`${{ product: "Bottega" }}, ${{ title: tabTitle }}`}
              fit
            />
          )
        }
        maxWidth={maxWidth}
        onPress={props.onOpenEnvironments}
      />
    </View>
  );
}

function WorkspaceRootContent() {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const { width: windowWidth } = useWindowDimensions();
  const { layout, startNewTask } = useAdaptiveWorkspaceLayout();
  const primaryColumn = use(NativePrimaryColumnContext);
  const columnMetrics = useNativeColumnLayoutMetrics();
  const nativeMetrics = useNativeLayoutMetrics();
  const deviceType = useDeviceType();
  const systemTabBar = useSystemWorkspaceTabBar();
  const compactTabs = useCompactWorkspaceTabs();
  // bottega: Portrait Duo keeps the floating dock on Space and needs its bottom clearance.
  const portraitDuo = useIosPortraitDuoNoRail();
  const enabled = useEnabledNavigationTabs();
  const sidebarTabs = useSidebarWorkspaceTabs();
  const sidebarPicker = sidebarTabs === "picker" || (deviceType === "pad" && layout.usesSplitView);
  const sidebarNavigation =
    primaryColumn !== null &&
    (layout.usesSplitView ||
      deviceType === "pad" ||
      (nativeMetrics !== null && nativeMetrics.verticalBarEdge !== "none"));
  const width = columnMetrics?.width ?? windowWidth;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardState((keyboard) => keyboard.height);
  const workspace = useWorkspaceTabs()!;
  const controls = useWorkspaceTabControls()!;
  const { state } = workspace;
  // Settings is a workspace tab too; its list takes the place of the selected tab's.
  const settingsOpen = workspace.settingsOpen;
  const headerOnly = use(NativeWorkspaceTabActivityContext)?.headerOnly === true;
  const tab = state.tabs[settingsOpen ? "settings" : state.selectedTab];
  const threadHome =
    !settingsOpen && enabled.includes("threads") && state.selectedTab === "threads";
  const nativeThreadHome = threadHome && (!layout.usesSplitView || primaryColumn !== null);
  // bottega: Space uses the workspace header with no back button and moves Create to the dock.
  const spaceTab = !settingsOpen && state.selectedTab === "space";
  const renderHeaderTitle = () => (
    <WorkspaceRootTitle
      columnWidth={width}
      onOpenEnvironments={() => openSettings(navigation, "SettingsEnvironments")}
    />
  );
  const bottomClearance =
    // bottega: Reserve floating dock clearance on portrait Duo single-page tabs like Space.
    (layout.variant === "medium" || portraitDuo) && !workspaceUsesColumns(state.selectedTab)
      ? workspaceDockBottomClearance({ bottomInset: insets.bottom, keyboardHeight })
      : isDuoDevice(deviceType)
        ? // The column's safe area holds the Duo's search toolbar, but not the sidebar's own tab bar.
          Math.max(insets.bottom + (sidebarPicker ? 64 : 0), keyboardHeight) + 16
        : compactTabs || deviceType === "pad"
          ? workspaceDockBottomClearance({ bottomInset: insets.bottom, keyboardHeight })
          : Math.max(insets.bottom, keyboardHeight) +
            (systemTabBar || sidebarTabs || tab.searchMode !== "resting"
              ? sidebarPicker
                ? 80
                : 16
              : WORKSPACE_DOCK.height + WORKSPACE_DOCK.bottomGap + 16);
  const context = { ...controls, bottomClearance };

  return (
    <WorkspaceTabsContext value={context}>
      <View
        className={
          sidebarPicker || (layout.usesSplitView && state.selectedTab === "threads")
            ? "flex-1 bg-drawer"
            : "flex-1 bg-screen"
        }
      >
        <NativeStackScreenOptions
          optionsVersion={[
            settingsOpen,
            state.selectedTab,
            width,
            sidebarNavigation,
            nativeThreadHome,
            systemTabBar,
            enabled.length,
          ]}
          options={{
            title: settingsOpen
              ? gt`Settings`
              : spaceTab || enabled.length
                ? m(TAB_TITLES[state.selectedTab])
                : gt({ context: "screen title when every navigation tab is hidden" })`Navigation`,
            headerShown: true,
            headerTransparent: NATIVE_LIQUID_GLASS_SUPPORTED,
            headerStyle: NATIVE_LIQUID_GLASS_SUPPORTED
              ? { backgroundColor: "transparent" }
              : undefined,
            contentStyle: undefined,
            // bottega: Keep Space's header clean when the dock owns Create; let IosSpaceHeaderCreateAction own right items under the system vertical rail.
            ...(enabled.length === 0
              ? { headerSearchBarOptions: undefined, unstable_headerRightItems: () => [] }
              : spaceTab
                ? {
                    headerSearchBarOptions: undefined,
                    ...(!systemTabBar ? { unstable_headerRightItems: () => [] } : {}),
                  }
                : {}),
            unstable_headerLeftItems: () => [],
            // bottega: Settings uses its native title in both compact and split layouts.
            headerTitle:
              !settingsOpen &&
              (sidebarNavigation || workspaceUsesColumns(state.selectedTab) || spaceTab)
                ? renderHeaderTitle
                : undefined,
          }}
        />
        <SafeAreaInsetsContext value={compactTabs ? { ...insets, bottom: 0 } : insets}>
          {headerOnly ? null : settingsOpen ? (
            <WorkspaceSettingsList />
          ) : spaceTab ? (
            // bottega: Render Space in-place as a top-level workspace tab.
            <SpaceScreen />
          ) : enabled.length === 0 ? (
            <WorkspaceNoTabs />
          ) : state.selectedTab === "threads" ? (
            nativeThreadHome ? (
              <HomeRouteScreen
                renderFrame={(filter, content) => (
                  <>
                    {content}
                    <WorkspaceToolbar sidebar={sidebarNavigation} threadProjectFilter={filter} />
                  </>
                )}
              />
            ) : (
              <HomeRouteScreen />
            )
          ) : state.selectedTab === "pullRequests" ? (
            <PullRequestsScreen />
          ) : state.selectedTab === "issues" ? (
            <IssuesScreen />
          ) : (
            <WorkspaceExtraTab />
          )}
        </SafeAreaInsetsContext>
        {deviceType === "duo-unfolded" && sidebarPicker ? (
          <WorkspaceTabDock placement="column" />
        ) : null}
        {(nativeThreadHome && !headerOnly) ||
        (enabled.length === 0 && !settingsOpen && !spaceTab) ? null : settingsOpen ||
          workspaceUsesColumns(state.selectedTab) ? (
          <WorkspaceToolbar sidebar={sidebarNavigation} />
        ) : spaceTab ? (
          // bottega: Keep Space's Create action reachable in the header when UIKit's system vertical rail replaces the floating dock.
          <IosSpaceHeaderCreateAction />
        ) : (
          <WorkspaceSectionToolbar onNewTask={startNewTask} showCompose={false} />
        )}
      </View>
    </WorkspaceTabsContext>
  );
}

export function WorkspaceRootScreen() {
  const workspace = useWorkspaceTabControls();
  return workspace ? (
    <WorkspaceRootContent />
  ) : (
    <WorkspaceTabsProvider>
      <WorkspaceRootContent />
    </WorkspaceTabsProvider>
  );
}

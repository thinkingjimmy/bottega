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
import { use, useState } from "react";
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
// bottega: Threads and the project catalog share the workspace's primary pane.
import { WorkspaceProjects } from "../../apps/WorkspaceProjects";
import {
  THREAD_HOME_ACTIONS_HEIGHT,
  ThreadHomeActions,
  ThreadWorkspaceBrand,
} from "../../apps/workspace/ThreadHomeChrome";
import { HomeRouteScreen } from "../../home/HomeRouteScreen";
import { WorkspaceConnectionTitle } from "../../home/WorkspaceConnectionTitle";
import { useAdaptiveWorkspaceLayout } from "../AdaptiveWorkspaceLayout";
import { withNativeGlassHeaderItem } from "../native-glass-header-items";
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
  useSidebarWorkspaceTabs,
  useSystemWorkspaceTabBar,
} from "./useSystemWorkspaceTabBar";
import { openSettings } from "../../settings/settings-navigation";
import { useWorkspaceConnectionState } from "../../../state/workspace";
import { useSelectWorkspaceTab } from "./useSelectWorkspaceTab";

const TAB_TITLES = WORKSPACE_TAB_LABELS;

function WorkspaceRootTitle(props: {
  readonly columnWidth: number;
  readonly onOpenEnvironments: () => void;
  readonly onOpenProjects?: (() => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const { state } = useWorkspaceTabs()!;
  const maxWidth = Math.max(0, props.columnWidth - (use(HeaderItemsWidthContext) ?? 160));
  const enabled = useEnabledNavigationTabs();
  const tabTitle = enabled.length
    ? m(TAB_TITLES[state.selectedTab])
    : gt("Navigation", { $context: "screen title when every navigation tab is hidden" });
  if (enabled.length > 0 && state.selectedTab === "threads") {
    return (
      <View className="min-h-11 flex-row items-center gap-2" style={{ maxWidth }}>
        <ThreadWorkspaceBrand
          maxWidth={maxWidth}
          onOpenEnvironments={props.onOpenEnvironments}
          onOpenProjects={props.onOpenProjects}
        />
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
          isSharedSlotTab(state.selectedTab) ? (
            <SharedSlotTitle tab={state.selectedTab} />
          ) : (
            <CompactBrandTitle
              accessibilityLabel={gt("{product}, {title}", { product: "Bottega", title: tabTitle })}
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
  const selectTab = useSelectWorkspaceTab();
  const { hasReadyEnvironment } = useWorkspaceConnectionState();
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
  const [catalogOpen, setCatalogOpen] = useState(false);
  const tab = state.tabs[settingsOpen ? "settings" : state.selectedTab];
  const threadHome =
    !settingsOpen && enabled.includes("threads") && state.selectedTab === "threads";
  const nativeThreadHome = threadHome && (!layout.usesSplitView || primaryColumn !== null);
  const renderHeaderTitle = () => (
    <WorkspaceRootTitle
      columnWidth={width}
      onOpenEnvironments={() => openSettings(navigation, "SettingsEnvironments")}
      onOpenProjects={nativeThreadHome ? () => setCatalogOpen(true) : undefined}
    />
  );
  // bottega: The shared actions belong to the list, including the native iPad and Duo columns.
  const threadHomeActions = nativeThreadHome && tab.searchMode === "resting";
  const bottom = Math.max(insets.bottom, keyboardHeight);
  const bottomClearance =
    settingsOpen || threadHome
      ? bottom + (threadHomeActions ? THREAD_HOME_ACTIONS_HEIGHT : 16)
      : (layout.variant === "medium" && !workspaceUsesColumns(state.selectedTab)) ||
          compactTabs ||
          deviceType === "pad"
        ? workspaceDockBottomClearance({ bottomInset: insets.bottom, keyboardHeight })
        : isDuoDevice(deviceType)
          ? Math.max(insets.bottom + (sidebarPicker ? 64 : 0), keyboardHeight) + 16
          : bottom +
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
            enabled.length,
          ]}
          options={{
            title: settingsOpen
              ? gt("Settings")
              : enabled.length
                ? m(TAB_TITLES[state.selectedTab])
                : gt("Navigation", {
                    $context: "screen title when every navigation tab is hidden",
                  }),
            headerShown: true,
            headerTransparent: NATIVE_LIQUID_GLASS_SUPPORTED,
            headerStyle: NATIVE_LIQUID_GLASS_SUPPORTED
              ? { backgroundColor: "transparent" }
              : undefined,
            contentStyle: undefined,
            ...(enabled.length === 0
              ? { headerSearchBarOptions: undefined, unstable_headerRightItems: () => [] }
              : {}),
            // bottega: Settings has its own Back action while workspace navigation is hidden.
            unstable_headerLeftItems: () =>
              settingsOpen
                ? [
                    withNativeGlassHeaderItem({
                      type: "button",
                      identifier: "workspace-settings-back",
                      label: gt("Back"),
                      icon: { type: "sfSymbol", name: "chevron.left" },
                      onPress: () => selectTab(state.selectedTab),
                    }),
                  ]
                : [],
            // bottega: Settings uses its native title in both compact and split layouts.
            headerTitle:
              !settingsOpen && (sidebarNavigation || workspaceUsesColumns(state.selectedTab))
                ? renderHeaderTitle
                : undefined,
          }}
        />
        <SafeAreaInsetsContext
          value={compactTabs && !settingsOpen ? { ...insets, bottom: 0 } : insets}
        >
          {headerOnly ? null : settingsOpen ? (
            <WorkspaceSettingsList />
          ) : enabled.length === 0 ? (
            <WorkspaceNoTabs />
          ) : state.selectedTab === "threads" ? (
            nativeThreadHome ? (
              <HomeRouteScreen
                renderFrame={(filter, content) => (
                  <>
                    <WorkspaceProjects
                      threadsFirst
                      catalog={{ open: catalogOpen, onOpenChange: setCatalogOpen }}
                    >
                      {content}
                    </WorkspaceProjects>
                    <WorkspaceToolbar
                      sidebar={sidebarNavigation}
                      threadProjectFilter={
                        catalogOpen && tab.searchMode === "resting" ? undefined : filter
                      }
                    />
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
        {!headerOnly && threadHomeActions ? (
          <ThreadHomeActions
            bottom={insets.bottom}
            canCompose={hasReadyEnvironment}
            onNewThread={startNewTask}
            onSettings={() => selectTab("settings")}
          />
        ) : null}
        {!settingsOpen && !threadHome && deviceType === "duo-unfolded" && sidebarPicker ? (
          <WorkspaceTabDock placement="column" />
        ) : null}
        {(nativeThreadHome && !headerOnly) ||
        (enabled.length === 0 && !settingsOpen) ? null : settingsOpen ||
          workspaceUsesColumns(state.selectedTab) ? (
          <WorkspaceToolbar sidebar={sidebarNavigation} />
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

/**
 * [INPUT]: Workspace navigation state, window layout, and Android tab controls.
 * [OUTPUT]: The Android Home route with its active workspace tab.
 * [POS]: Renders workspace lists in compact and split windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useAndroidFloatingTabs } from "../../settings/appearance/AppearancePreferencesProvider";
import { WorkspaceNoTabs } from "./WorkspaceNoTabs";
import { useEnabledNavigationTabs } from "./navigation-tabs";
import { NAVIGATION_TAB_ORDER } from "./navigation-tab-order";
import { WorkspaceExtraTab } from "./WorkspaceExtraTab";
import { useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { AppBar } from "../../../components/ui/AppBar";
import { WorkspaceEmptyDetail } from "../WorkspaceEmptyDetail";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { HomeRouteScreen } from "../../home/HomeRouteScreen";
import { PullRequestsScreen } from "../../pull-requests/PullRequestsScreen";
import { ListSearchToolbar } from "./ListSearchToolbar.android";
import { IssuesScreen } from "../../issues/IssuesScreen";
import { useAdaptiveWorkspaceLayout } from "../AdaptiveWorkspaceLayout";
import { WorkspaceSettledContentWidthContext } from "../workspace-content-width";
import { AndroidWorkspaceNavigation, FloatingWorkspaceTabs } from "./AndroidWorkspaceNavigation";
import { FLOATING_TABS } from "./floating-workspace-tabs";
import {
  WorkspaceTabsContext,
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "./WorkspaceTabsContext";
import { WorkspaceTabPanes } from "./WorkspaceTabPanes";
import { WorkspaceAppBarScope } from "../../../components/ui/WorkspaceAppBar.android";
import { usePaneRole } from "../../../components/ui/Pane";
import { AndroidWorkspaceSidebar } from "./AndroidWorkspaceSidebar.android";
import { WorkspaceThreadSidebar } from "./WorkspaceThreadSidebar";
import { workspaceUsesColumns, type WorkspaceTab } from "./workspace-tabs-state";
import { useSelectWorkspaceTab } from "./useSelectWorkspaceTab";
import { useHardwareBack } from "../../../lib/backHandler";
// bottega: Share the frosted AndroidHomeDock across compact Chats, Pull requests, Issues, and Space panes, and host AndroidSpaceDetailPane in split view.
import { AndroidHomeDockPane } from "../../apps/workspace/AndroidHomeDockPane";
import { AndroidSpaceDetailPane } from "../../apps/workspace/AndroidSpaceDetailPane.android";
import { AndroidSpacePane } from "../../apps/workspace/AndroidSpacePane.android";
// bottega: Present a handed-off swipe-back Snooze sheet on the active Home root across all tabs.
import { SwipeBackSnoozeFallbackHost } from "../../apps/workspace/SwipeBackSnoozeFallbackHost";
import {
  ANDROID_HOME_DOCK_CLEARANCE,
  isAndroidHomePrimaryTab,
} from "../../apps/workspace/androidHomeDock.logic";

// bottega: Keep Space mounted alongside Chats, Pull requests, and Issues as a retained Android workspace pane.
const TABS: readonly WorkspaceTab[] = [...NAVIGATION_TAB_ORDER, "space"];

export function WorkspaceRootScreen() {
  return usePaneRole() === "sidebar" ? <AndroidWorkspaceSidebar /> : <WorkspaceRoot />;
}

function WorkspaceRoot() {
  const gt = useGT();
  const floatingTabsEnabled = useAndroidFloatingTabs();
  const { layout, startNewTask, workspacePageWidth } = useAdaptiveWorkspaceLayout();
  const controls = useWorkspaceTabControls()!;
  const tab = useWorkspaceTabsSelector((state) => state.selectedTab)!;
  const searchResting = useWorkspaceTabsSelector(
    (state) => state.tabs[state.selectedTab].searchMode === "resting",
  );
  const enabled = useEnabledNavigationTabs();
  const insets = useSafeAreaInsets();
  const { fabSize } = useAndroidControlSizing();
  // Each pane gets values for its own tab, so switching tabs leaves every pane's context alone
  // and hidden panes do not re-render.
  const panes = useMemo(() => {
    const paneFor = (paneTab: WorkspaceTab) => {
      // bottega: Compact Chats, Pull requests, Issues, and Space share the frosted AndroidHomeDock; split Space uses the sidebar dock.
      const bottomClearance =
        paneTab === "threads"
          ? 0
          : layout.usesSplitView
            ? controls.bottomClearance
            : isAndroidHomePrimaryTab(paneTab)
              ? insets.bottom + ANDROID_HOME_DOCK_CLEARANCE
              : floatingTabsEnabled
                ? insets.bottom + FLOATING_TABS.bottom + FLOATING_TABS.edge + fabSize
                : 16;
      return {
        context: { ...controls, bottomClearance },
        insets:
          layout.usesSplitView || isAndroidHomePrimaryTab(paneTab)
            ? insets
            : floatingTabsEnabled
              ? !workspaceUsesColumns(paneTab)
                ? { ...insets, bottom: bottomClearance }
                : insets
              : { ...insets, bottom: 0 },
      };
    };
    return Object.fromEntries(TABS.map((paneTab) => [paneTab, paneFor(paneTab)])) as Record<
      WorkspaceTab,
      ReturnType<typeof paneFor>
    >;
  }, [controls, layout.usesSplitView, floatingTabsEnabled, insets, fabSize]);
  const selectTab = useSelectWorkspaceTab();
  // Tabs are panes of Home, not routes, so Back has nothing to pop and would leave the app.
  // An open search keeps Back for itself.
  useHardwareBack(
    tab !== "threads" && enabled.includes("threads") && searchResting === true,
    () => {
      selectTab("threads");
      return true;
    },
  );

  const renderPane = (tab: WorkspaceTab) =>
    tab === "threads" ? (
      layout.usesSplitView ? (
        <HomeRouteScreen />
      ) : (
        <WorkspaceThreadSidebar />
      )
    ) : tab === "space" ? (
      layout.usesSplitView ? (
        // bottega: Render Space's live Option-C preview workbench in the inset detail panel beside the split sidebar.
        <AndroidSpaceDetailPane />
      ) : (
        // bottega: Render Space as a full-screen workspace tab with the frosted bottom dock and Create button on compact phones.
        <AndroidSpacePane />
      )
    ) : tab === "workflows" ? (
      <WorkspacePageFrame width={workspacePageWidth ?? null}>
        <WorkspaceExtraTab />
      </WorkspacePageFrame>
    ) : layout.usesSplitView ? (
      <>
        <NativeStackScreenOptions options={{ headerShown: false }} />
        <AppBar
          embedded
          title={
            tab === "issues"
              ? gt({ context: "screen title, list of issues" })`Issues`
              : gt`Pull requests`
          }
        />
        <WorkspaceEmptyDetail tab={tab} />
      </>
    ) : (
      // bottega: Wrap compact Pull requests and Issues in the shared four-tab frosted dock pane without rounded ScreenContent corners.
      <AndroidHomeDockPane selectedTab={tab}>
        {tab === "issues" ? (
          <IssuesScreen
            renderFrame={(filters, list) => (
              <>
                <ListSearchToolbar tab="issues" filters={filters} />
                {list}
              </>
            )}
          />
        ) : (
          <PullRequestsScreen
            renderFrame={(filters, list) => (
              <>
                <ListSearchToolbar tab="pullRequests" filters={filters} />
                {list}
              </>
            )}
          />
        )}
      </AndroidHomeDockPane>
    );

  // bottega: Compact Pull requests, Issues, and Space use a flat full-bleed bg-screen surface matching Settings and iOS.
  const usesFlatScreenSurface =
    !layout.usesSplitView && (tab === "pullRequests" || tab === "issues" || tab === "space");

  return (
    <WorkspaceTabsContext value={panes[tab].context}>
      <View
        className={
          layout.usesSplitView || usesFlatScreenSurface ? "flex-1 bg-screen" : "flex-1 bg-header"
        }
      >
        {!layout.usesSplitView ? (
          <NativeStackScreenOptions options={{ headerShown: false }} />
        ) : null}
        {enabled.length === 0 && tab !== "space" ? (
          <SafeAreaInsetsContext value={panes[tab].insets}>
            {layout.usesSplitView ? <View className="flex-1 bg-screen" /> : <WorkspaceNoTabs />}
          </SafeAreaInsetsContext>
        ) : (
          // bottega: The thread home draws its own bar and applies the status bar inset.
          <WorkspaceAppBarScope
            enabled={!layout.usesSplitView && tab !== "threads"}
            surface={usesFlatScreenSurface ? "screen" : "header"}
          >
            <WorkspaceTabPanes
              tabs={TABS}
              selected={tab}
              renderTab={(tab) => (
                <WorkspaceTabsContext value={panes[tab].context}>
                  <SafeAreaInsetsContext value={panes[tab].insets}>
                    {renderPane(tab)}
                  </SafeAreaInsetsContext>
                </WorkspaceTabsContext>
              )}
            />
          </WorkspaceAppBarScope>
        )}
        {layout.usesSplitView || isAndroidHomePrimaryTab(tab) ? null : floatingTabsEnabled ? (
          <FloatingWorkspaceTabs fillWidth onNewThread={startNewTask} />
        ) : (
          <AndroidWorkspaceNavigation onNewThread={startNewTask} />
        )}
        {/* bottega: Present a handed-off swipe-back Snooze sheet on the active Home root across all tabs. */}
        <SwipeBackSnoozeFallbackHost active={!layout.usesSplitView} />
      </View>
    </WorkspaceTabsContext>
  );
}

// Hidden, the page sits in the narrower pane beside the list; laying it out at the width it opens
// at keeps measured bars and breakpoints from catching up a frame after it appears.
function WorkspacePageFrame(props: {
  readonly width: number | null;
  readonly children: ReactNode;
}) {
  if (props.width === null) return props.children;
  return (
    <WorkspaceSettledContentWidthContext value={props.width}>
      <View style={{ flex: 1, width: props.width }}>{props.children}</View>
    </WorkspaceSettledContentWidthContext>
  );
}

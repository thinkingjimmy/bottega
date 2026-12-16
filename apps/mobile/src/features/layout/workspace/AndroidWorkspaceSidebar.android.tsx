/**
 * [INPUT]: Workspace tab state, safe area insets, and selected detail routes.
 * [OUTPUT]: The selected tab's list in the Android workspace sidebar.
 * [POS]: Renders the primary column beside the workspace detail pane.
 * [PROTOCOL]: Update this header when making changes.
 */

import { WorkspaceNoTabs } from "./WorkspaceNoTabs";
import { useEnabledNavigationTabs } from "./navigation-tabs";
import { NAVIGATION_TAB_ORDER } from "./navigation-tab-order";
import { useNavigationState } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View } from "react-native";
import { PullRequestsScreen } from "../../pull-requests/PullRequestsScreen";
import { ListSearchToolbar } from "./ListSearchToolbar.android";
import { IssuesScreen } from "../../issues/IssuesScreen";
import { selectedIssueKey } from "../../issues/issueParams";
import { selectedPullRequestKey } from "../../pull-requests/pullRequestSelection";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";
import {
  WorkspaceTabsContext,
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "./WorkspaceTabsContext";
import { WorkspaceTabPanes } from "./WorkspaceTabPanes";
import { WorkspaceThreadSidebar } from "./WorkspaceThreadSidebar";
import { WorkspaceAppBarScope } from "../../../components/ui/WorkspaceAppBar.android";
// bottega: Reuse the four-tab frosted dock in the split sidebar for Pull requests and Issues.
import { AndroidHomeDockPane } from "../../apps/workspace/AndroidHomeDockPane";
import { ANDROID_HOME_DOCK_CLEARANCE } from "../../apps/workspace/androidHomeDock.logic";

/** The Home route in the sidebar column: the selected tab's list. */
export function AndroidWorkspaceSidebar() {
  const controls = useWorkspaceTabControls()!;
  const selectedTab = useWorkspaceTabsSelector((state) => state.selectedTab)!;
  const enabled = useEnabledNavigationTabs();
  const insets = useSafeAreaInsets();
  const { revealPrimarySidebar } = useAdaptiveWorkspaceLayout();
  const selectedPullRequest = useNavigationState(selectedPullRequestKey);
  const selectedIssue = useNavigationState(selectedIssueKey);
  // bottega: Reserve space for the frosted four-tab home dock in the split sidebar.
  const bottomClearance = insets.bottom + ANDROID_HOME_DOCK_CLEARANCE;
  const context = { ...controls, bottomClearance };
  if (enabled.length === 0) return <WorkspaceNoTabs />;
  return (
    // bottega: The thread list already draws its own sidebar header.
    <WorkspaceAppBarScope enabled={selectedTab !== "threads"}>
      <WorkspaceTabPanes
        tabs={NAVIGATION_TAB_ORDER}
        selected={selectedTab}
        renderTab={(tab) =>
          tab === "threads" ? (
            <WorkspaceThreadSidebar />
          ) : // bottega: Space is a single-page tab with no split sidebar column.
          tab === "workflows" || tab === "space" ? (
            <View className="flex-1 bg-screen" />
          ) : (
            <WorkspaceTabsContext value={context}>
              {/* bottega: Wrap split Pull requests and Issues in the shared four-tab frosted dock pane. */}
              <AndroidHomeDockPane selectedTab={tab}>
                {tab === "issues" ? (
                  <IssuesScreen
                    sidebar
                    selectedIssueKey={selectedIssue}
                    renderFrame={(filters, list) => (
                      // bottega: Keep split sidebar Pull requests and Issues flush on bg-drawer without 28dp ScreenContent corners.
                      <View className="flex-1 bg-drawer">
                        <ListSearchToolbar
                          tab="issues"
                          filters={filters}
                          onRequestVisibility={revealPrimarySidebar}
                        />
                        {list}
                      </View>
                    )}
                  />
                ) : (
                  <PullRequestsScreen
                    sidebar
                    selectedPullRequestKey={selectedPullRequest}
                    renderFrame={(filters, list) => (
                      // bottega: Keep split sidebar Pull requests and Issues flush on bg-drawer without 28dp ScreenContent corners.
                      <View className="flex-1 bg-drawer">
                        <ListSearchToolbar
                          tab="pullRequests"
                          filters={filters}
                          onRequestVisibility={revealPrimarySidebar}
                        />
                        {list}
                      </View>
                    )}
                  />
                )}
              </AndroidHomeDockPane>
            </WorkspaceTabsContext>
          )
        }
      />
    </WorkspaceAppBarScope>
  );
}

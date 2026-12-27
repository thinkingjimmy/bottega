/**
 * [INPUT]: Workspace pane geometry, navigation, and thread list actions.
 * [OUTPUT]: The thread sidebar with the workspace's column width and optional home actions.
 * [POS]: Connects the shared thread list to the workspace shell.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { useNavigation, useNavigationState } from "@react-navigation/native";
import { use } from "react";
import { Platform, useWindowDimensions } from "react-native";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import { uuidv4 } from "../../../lib/uuid";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { usePendingTaskListActions } from "../../home/usePendingTaskListActions";
import { useAdaptiveWorkspaceLayout, useWorkspacePaneState } from "../adaptive-workspace-context";
import { openSettings } from "../../settings/settings-navigation";
// bottega: Use the same projects and Apps home in the split sidebar.
import { WorkspaceProjects } from "../../apps/WorkspaceProjects";
import { ThreadNavigationSidebar } from "../../threads/ThreadNavigationSidebar";
import { useOpenThreadPullRequests } from "../../threads/use-open-thread-pull-requests";
import { useSelectWorkspaceDetail } from "./useSelectWorkspaceDetail";

type Route = { readonly name: string; readonly params?: object };

function selectedThreadKey(state: { readonly index: number; readonly routes: readonly Route[] }) {
  const params = state.routes
    .slice(0, state.index + 1)
    .findLast((route) => route.name.startsWith("Thread"))?.params;
  if (
    !params ||
    !("environmentId" in params) ||
    !("threadId" in params) ||
    typeof params.environmentId !== "string" ||
    typeof params.threadId !== "string"
  ) {
    return null;
  }
  try {
    return scopedThreadKey(
      EnvironmentId.make(params.environmentId),
      ThreadId.make(params.threadId),
    );
  } catch {
    return null;
  }
}

/** The thread list in the workspace's sidebar column. */
export function WorkspaceThreadSidebar() {
  const navigation = useNavigation();
  const dimensions = useWindowDimensions();
  const {
    layout,
    setPrimarySidebarSearchQuery,
    revealPrimarySidebar,
    openWorkspaceTab,
    startNewTask,
  } = useAdaptiveWorkspaceLayout();
  const { panes, primarySidebarSearchQuery } = useWorkspacePaneState();
  const selectDetail = useSelectWorkspaceDetail();
  const openThreadPullRequests = useOpenThreadPullRequests();
  const selectedThread = useNavigationState(selectedThreadKey);
  const selectThreadRoute = (params: ReactNavigation.RootParamList["Thread"]) =>
    selectDetail({ name: "Thread", params });
  const { openPendingTask } = usePendingTaskListActions(selectThreadRoute);
  // A retained Android tab pane keeps this list mounted while another tab is shown.
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  return (
    <WorkspaceProjects threadsFirst={Platform.OS === "android"}>
      <ThreadNavigationSidebar
        // bottega: Distinguish compact Android phone Home ("screen") from split-view sidebars ("sidebar").
        pane={layout.usesSplitView ? "sidebar" : "screen"}
        width={panes.primarySidebarWidth ?? dimensions.width}
        visible={(!layout.usesSplitView || panes.primarySidebarVisible) && tabActive}
        onRequestVisibility={revealPrimarySidebar}
        selectedThreadKey={selectedThread}
        onOpenSettings={() => openWorkspaceTab("settings")}
        onStartNewTask={startNewTask}
        onOpenEnvironmentSettings={() => openSettings(navigation, "SettingsEnvironments")}
        onNewThreadInProject={(project: EnvironmentProject) =>
          selectThreadRoute({
            draft: {
              requestId: uuidv4(),
              environmentId: String(project.environmentId),
              projectId: String(project.id),
              title: project.title,
            },
          })
        }
        // bottega: Forward single-row group "New thread in group" drafts with their target group.
        onNewThreadInGroup={(project: EnvironmentProject, group: ThreadGroup) =>
          selectThreadRoute({
            draft: {
              requestId: uuidv4(),
              environmentId: String(project.environmentId),
              projectId: String(project.id),
              title: project.title,
              group,
            },
          })
        }
        onNewThreadOnBranch={(thread: EnvironmentThreadShell) =>
          selectThreadRoute({
            draft: {
              requestId: uuidv4(),
              environmentId: String(thread.environmentId),
              projectId: String(thread.projectId),
              branch: thread.branch,
              worktreePath: thread.worktreePath,
            },
          })
        }
        onOpenPendingTask={openPendingTask}
        onSelectThread={(thread) =>
          selectThreadRoute({
            environmentId: String(thread.environmentId),
            threadId: String(thread.id),
          })
        }
        onOpenThread={selectThreadRoute}
        onOpenThreadPullRequests={openThreadPullRequests}
        onSearchQueryChange={setPrimarySidebarSearchQuery}
        searchQuery={primarySidebarSearchQuery}
      />
    </WorkspaceProjects>
  );
}

/**
 * [INPUT]: Workspace routes, threads, and the saved thread-list scope.
 * [OUTPUT]: The Home list, with project filter choices for its native frame.
 * [POS]: Connects thread actions and filters to the workspace navigator.
 * [PROTOCOL]: Update this header when making changes.
 */

import { uuidv4 } from "../../lib/uuid";
import { ThreadUndoNotice } from "./ThreadUndoNotice";
import { use, type ReactNode } from "react";
import { NativePrimaryColumnContext } from "../../native/v5-workspace-context";
// bottega: Route add-connection entry points to unified Connect page when pairing UI is hidden.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useNavigation } from "@react-navigation/native";
import { useMemo, useState } from "react";
import { Platform } from "react-native";
import { useGT, useMessages } from "gt-react-native";

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useAtomValue } from "@effect/atom-react";
// bottega: Align Home filter environment statuses with Connect Settings offline state.
import { resolveFilterEnvironmentPhase } from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";

import { useProjects } from "../../state/entities";
import { threadListEnvironmentsAtom } from "../../state/presentation";
// bottega: Read environment availability from an isolated Bottega atom so presentation.ts stays untouched.
import { environmentAvailabilityByIdAtom } from "../apps/workspace/environmentAvailabilityAtom";
import {
  searchThreadShellsAtom,
  steadyNavigationThreadShellsAtom,
  useThreadListOnScreen,
} from "../../state/threads";
import { useLaunchingThreads, usePendingNewTasks } from "../../state/use-pending-new-tasks";
import { useSavedRemoteConnections } from "../../state/use-remote-environment-registry";
import { useWorkspaceState } from "../../state/workspace";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/AdaptiveWorkspaceLayout";
import { AndroidHomeFabLayout } from "./AndroidHomeFab";
import { HomeScreen } from "./HomeScreen";
import { useHomeListOptions } from "./home-list-options";
import {
  runWhenHomeCovered,
  useAtomValueWhileVisible,
  useHomeRouteVisible,
} from "./home-route-visibility";
import {
  buildHomeProjectScopes,
  resolveHomeProjectFilterScope,
  sortHomeProjectScopes,
} from "./homeThreadList";
import { usePendingTaskListActions } from "./usePendingTaskListActions";
import { useThreadListActions } from "./useThreadListActions";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { openSettings } from "../settings/settings-navigation";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { WorkspaceListEmptyDetail } from "../layout/workspace/WorkspaceListEmptyDetail";
import { WorkspaceListHeader } from "../layout/workspace/WorkspaceListHeader";
import { buildHomeListFilterMenuItems, homeListFilterEnvironments } from "./home-list-filter-menu";
// bottega: Align iOS Home thread search with Android's dedicated full-screen ThreadSearchModal.
import { IosHomeThreadSearch } from "../apps/workspace/IosHomeThreadSearch";
// bottega: Project and environment filtering live together in the header sheet.
import {
  buildThreadFilterState,
  nextProjectKeyForEnvironmentChange,
  type ThreadFilterState,
} from "../apps/workspace/threadFilterSheet.logic";

export type ThreadProjectFilter = ThreadFilterState;

export function HomeRouteScreen(props: {
  readonly renderFrame?: (filter: ThreadProjectFilter, content: ReactNode) => ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const nativePrimaryColumn = use(NativePrimaryColumnContext);
  const { layout, setPrimarySidebarSearchQuery, startNewTask } = useAdaptiveWorkspaceLayout();
  const { primarySidebarSearchQuery } = useWorkspacePaneState();
  const selectDetail = useSelectWorkspaceDetail();
  const projects = useProjects();
  // Stop rebuilding the streaming thread list while Thread covers Home.
  const visible = useHomeRouteVisible();
  const threadsTab = useWorkspaceTabsSelector((state) => state.tabs.threads);
  const [localSearchQuery, setLocalSearchQuery] = useState("");
  const searchQuery =
    Platform.OS === "android" ? primarySidebarSearchQuery : (threadsTab?.query ?? localSearchQuery);
  // From the query, not its setters, which the native search bar and recents bypass. Results
  // read live rows, so the held list is off screen and catches up meanwhile.
  const searching = searchQuery.trim().length > 0;
  useThreadListOnScreen(
    visible && !searching && (!layout.usesSplitView || Boolean(nativePrimaryColumn)),
  );
  const threads = useLaunchingThreads(
    useAtomValueWhileVisible(
      searching ? searchThreadShellsAtom : steadyNavigationThreadShellsAtom,
      visible,
    ),
  );
  const { environments: workspaceEnvironments, state: catalogState } = useWorkspaceState();
  const { machineByEnvironmentId } = useAtomValue(threadListEnvironmentsAtom);
  // bottega: Keep filter-sheet availability consistent with Home rows and Connect Settings.
  const environmentAvailabilityById = useAtomValue(environmentAvailabilityByIdAtom);
  const { savedConnectionsById } = useSavedRemoteConnections();
  const navigation = useNavigation();
  const selectTab = useSelectWorkspaceTab();
  const workspace = useWorkspaceTabControls();
  const setSearchQuery = (query: string) => {
    if (Platform.OS === "android") setPrimarySidebarSearchQuery(query);
    else if (workspace) workspace.dispatch({ type: "query", query, tab: "threads" });
    else setLocalSearchQuery(query);
  };
  // Split layouts keep the query; only the stacked layout opens the thread over the list.
  // Android's search field keeps its own open state, which a cleared query would leave open.
  const clearsSearchOnOpen = Platform.OS !== "android" && !layout.usesSplitView;
  const selectThreadRoute = (params: ReactNavigation.RootParamList["Thread"]) => {
    if (searchQuery !== "" && clearsSearchOnOpen && workspace)
      runWhenHomeCovered(() => workspace.cancelSearch("threads"));
    selectDetail({ name: "Thread", params });
  };
  const handleSelectThread = (thread: EnvironmentThreadShell) =>
    selectThreadRoute({ environmentId: String(thread.environmentId), threadId: String(thread.id) });
  const handleNewThreadOnBranch = (thread: EnvironmentThreadShell) => {
    selectThreadRoute({
      draft: {
        requestId: uuidv4(),
        environmentId: String(thread.environmentId),
        projectId: String(thread.projectId),
        branch: thread.branch,
        worktreePath: thread.worktreePath,
      },
    });
  };

  const {
    archiveThread,
    confirmDeleteThread,
    settleThread,
    snoozeThread,
    unsnoozeThread,
    pinThread,
    unpinThread,
    setThreadAutoSettle,
    moveThread,
    renameThread,
    regenerateThreadTitle,
    unsettleThread,
  } = useThreadListActions();
  const pendingTasks = usePendingNewTasks();
  const { openPendingTask, confirmDeletePendingTask } =
    usePendingTaskListActions(selectThreadRoute);
  const environments = homeListFilterEnvironments(workspaceEnvironments);
  const availableEnvironmentIds = useMemo(
    () => new Set(environments.map((environment) => environment.environmentId)),
    [environments],
  );
  const {
    options: listOptions,
    setSelectedEnvironmentId,
    setSelectedProjectKey,
  } = useHomeListOptions(availableEnvironmentIds);
  const selectedEnvironmentId = listOptions.selectedEnvironmentId;
  const projectScopes = useMemo(
    () =>
      buildHomeProjectScopes(
        {
          projects,
          environmentId: selectedEnvironmentId,
          projectGroupingMode: listOptions.projectGroupingMode,
        },
        m,
      ),
    [listOptions.projectGroupingMode, projects, selectedEnvironmentId, m],
  );
  // bottega: The project picker and sidebar folders share the same project order.
  const orderedProjectScopes = useMemo(
    () =>
      sortHomeProjectScopes({
        scopes: projectScopes,
        threads,
        pendingTasks,
        projectSortOrder: listOptions.projectSortOrder,
      }),
    [projectScopes, threads, pendingTasks, listOptions.projectSortOrder],
  );
  const projectFilterOptions = pickableProjectGroups(orderedProjectScopes).map((scope) => ({
    key: scope.key,
    label: scope.title,
  }));
  const selectedProjectKey =
    resolveHomeProjectFilterScope(projectScopes, projects, listOptions)?.key ?? null;
  // bottega: Switching environments keeps a shared project or falls back to all projects.
  const handleEnvironmentChange = (nextEnvironmentId: EnvironmentId | null) => {
    const nextProjectKey = nextProjectKeyForEnvironmentChange(
      {
        projects,
        nextEnvironmentId,
        selectedProjectKey,
        projectGroupingMode: listOptions.projectGroupingMode,
      },
      m,
    );
    setSelectedEnvironmentId(nextEnvironmentId);
    if (nextProjectKey !== listOptions.selectedProjectKey) {
      setSelectedProjectKey(nextProjectKey);
    }
  };
  const threadFilter = buildThreadFilterState({
    environments: environments.map((environment) => ({
      ...environment,
      // bottega: Normalize offline backoff hosts in the Home filter sheet.
      connectionState: resolveFilterEnvironmentPhase(
        environment.connectionState,
        environmentAvailabilityById.get(environment.environmentId),
      ),
      availability: environmentAvailabilityById.get(environment.environmentId),
      kind: machineByEnvironmentId.get(environment.environmentId),
    })),
    selectedEnvironmentId,
    onEnvironmentChange: handleEnvironmentChange,
    projectScopes: orderedProjectScopes,
    selectedProjectKey,
    onProjectChange: setSelectedProjectKey,
    threads,
    pendingTasks,
  });

  if (layout.usesSplitView && !nativePrimaryColumn) {
    return (
      <WorkspaceListEmptyDetail
        hasConnections={catalogState.hasConnections}
        onAddConnection={() =>
          openSettings(
            navigation,
            isHidden("non-account-pairing") ? "SettingsEnvironments" : "SettingsEnvironmentNew",
          )
        }
        onStartNewTask={startNewTask}
      />
    );
  }

  const projectFilter = {
    projects: projectFilterOptions,
    selectedProjectKey,
    onProjectChange: setSelectedProjectKey,
  };
  // bottega: The native frame puts these choices beside its existing search control.
  const content = (
    <AndroidHomeFabLayout onStartNewTask={startNewTask}>
      <>
        {props.renderFrame ? null : (
          <WorkspaceListHeader
            accessibilityLabel={gt`Bottega, Threads`}
            onOpenEnvironments={() => openSettings(navigation, "SettingsEnvironments")}
            search={{
              value: searchQuery,
              onChangeText: setSearchQuery,
              placeholder: gt({ context: "search field placeholder" })`Search`,
              accessibilityLabel: gt`Search threads`,
            }}
            filter={{
              customized: selectedEnvironmentId !== null || selectedProjectKey !== null,
              items: buildHomeListFilterMenuItems(
                {
                  environments,
                  ...projectFilter,
                  selectedEnvironmentId,
                  onEnvironmentChange: handleEnvironmentChange,
                },
                m,
              ),
            }}
          />
        )}

        <HomeScreen
          catalogState={catalogState}
          environments={environments}
          onAddConnection={() =>
            openSettings(
              navigation,
              isHidden("non-account-pairing") ? "SettingsEnvironments" : "SettingsEnvironmentNew",
            )
          }
          onArchiveThread={archiveThread}
          onDeleteThread={confirmDeleteThread}
          onSettleThread={settleThread}
          onSnoozeThread={snoozeThread}
          onUnsnoozeThread={unsnoozeThread}
          onUnsettleThread={unsettleThread}
          onPinThread={pinThread}
          onUnpinThread={unpinThread}
          onSetThreadAutoSettle={setThreadAutoSettle}
          onMoveThread={moveThread}
          onRenameThread={renameThread}
          onRegenerateThreadTitle={regenerateThreadTitle}
          onOpenSettings={() => selectTab("settings")}
          onSearchQueryChange={setSearchQuery}
          onSelectThread={handleSelectThread}
          onSelectPendingTask={openPendingTask}
          onDeletePendingTask={confirmDeletePendingTask}
          onNewThreadOnBranch={handleNewThreadOnBranch}
          onNewThreadInProject={(project) => {
            selectThreadRoute({
              draft: {
                requestId: uuidv4(),
                environmentId: String(project.environmentId),
                projectId: String(project.id),
                title: project.title,
              },
            });
          }}
          // bottega: Forward single-row group "New thread in group" drafts with their target group.
          onNewThreadInGroup={(project, group) => {
            selectThreadRoute({
              draft: {
                requestId: uuidv4(),
                environmentId: String(project.environmentId),
                projectId: String(project.id),
                title: project.title,
                group,
              },
            });
          }}
          onStartNewTask={startNewTask}
          pendingTasks={pendingTasks}
          projectScopes={orderedProjectScopes}
          projects={projects}
          searchQuery={searchQuery}
          selectedEnvironmentId={selectedEnvironmentId}
          selectedProjectKey={selectedProjectKey}
          // bottega: Mirror the real Threads header filter visibility and active badge in the Pinned second floor transition.
          pinnedHeaderFilter={{
            hasChoices: threadFilter.hasChoices,
            activeCount: threadFilter.activeCount,
          }}
          threads={threads}
          visible={visible}
        />
        {/* bottega: Mount iOS thread search once at the Home route without altering HomeScreen. */}
        <IosHomeThreadSearch
          projects={projects}
          pendingTasks={pendingTasks}
          savedConnectionsById={savedConnectionsById}
          environments={environments}
          selectedEnvironmentId={selectedEnvironmentId}
          projectScopes={orderedProjectScopes}
          selectedProjectKey={selectedProjectKey}
          onSelectThread={handleSelectThread}
          onSelectPendingTask={openPendingTask}
        />
        <ThreadUndoNotice visible={visible} onOpenThread={selectThreadRoute} />
      </>
    </AndroidHomeFabLayout>
  );
  return props.renderFrame ? props.renderFrame(threadFilter, content) : content;
}

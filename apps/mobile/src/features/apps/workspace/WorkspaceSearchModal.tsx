/**
 * [INPUT]: Workspace projects, pending tasks, connections, persisted Home scope, and close callback.
 * [OUTPUT]: Self-contained full-screen search modal searching threads, drafts, messages, and Settings.
 * [POS]: Mounted while search is open from Settings on iOS and Android so it matches Home search identically.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useMessages } from "gt-react-native";
import { useMemo } from "react";

import { useProjects } from "../../../state/entities";
import { usePendingNewTasks } from "../../../state/use-pending-new-tasks";
import { useSavedRemoteConnections } from "../../../state/use-remote-environment-registry";
import { useWorkspaceState } from "../../../state/workspace";
import { homeListFilterEnvironments } from "../../home/home-list-filter-menu";
import { useHomeListOptions } from "../../home/home-list-options";
import { buildHomeProjectScopes, resolveHomeProjectFilterScope } from "../../home/homeThreadList";
import { usePendingTaskListActions } from "../../home/usePendingTaskListActions";
import { useSelectWorkspaceDetail } from "../../layout/workspace/useSelectWorkspaceDetail";
import { IosHomeThreadSearchContent } from "./IosHomeThreadSearch";

export function WorkspaceSearchModal(props: { readonly onClose: () => void }) {
  const m = useMessages();
  const projects = useProjects();
  const pendingTasks = usePendingNewTasks();
  const { environments: workspaceEnvironments } = useWorkspaceState();
  const { savedConnectionsById } = useSavedRemoteConnections();
  const selectDetail = useSelectWorkspaceDetail();
  const selectThreadRoute = (params: ReactNavigation.RootParamList["Thread"]) =>
    selectDetail({ name: "Thread", params });
  const { openPendingTask } = usePendingTaskListActions(selectThreadRoute);

  const environments = homeListFilterEnvironments(workspaceEnvironments);
  const availableEnvironmentIds = useMemo(
    () => new Set(environments.map((environment) => environment.environmentId)),
    [environments],
  );
  const { options } = useHomeListOptions(availableEnvironmentIds);
  const selectedEnvironmentId = options.selectedEnvironmentId;

  const projectScopes = useMemo(
    () =>
      buildHomeProjectScopes(
        {
          projects,
          environmentId: selectedEnvironmentId,
          projectGroupingMode: options.projectGroupingMode,
        },
        m,
      ),
    [m, options.projectGroupingMode, projects, selectedEnvironmentId],
  );
  const selectedProjectKey =
    resolveHomeProjectFilterScope(projectScopes, projects, options)?.key ?? null;

  const handleSelectThread = (thread: EnvironmentThreadShell) => {
    selectThreadRoute({
      environmentId: String(thread.environmentId),
      threadId: String(thread.id),
    });
  };

  return (
    <IosHomeThreadSearchContent
      projects={projects}
      pendingTasks={pendingTasks}
      savedConnectionsById={savedConnectionsById}
      environments={environments}
      selectedEnvironmentId={selectedEnvironmentId}
      projectScopes={projectScopes}
      selectedProjectKey={selectedProjectKey}
      onSelectThread={handleSelectThread}
      onSelectPendingTask={openPendingTask}
      onClose={props.onClose}
    />
  );
}

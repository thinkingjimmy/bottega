/**
 * [INPUT]: Active Home scope, projects, pending tasks, connections, and thread/pending open callbacks.
 * [OUTPUT]: Renders the unified ThreadSearchModal on iOS only while Home thread search is open.
 * [POS]: Aligns iOS Home thread search with Android's dedicated full-screen search experience without re-rendering the background list.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform } from "react-native";
import type { SavedRemoteConnection } from "../../../lib/connection";
import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import { threadListEnvironmentsAtom } from "../../../state/presentation";
import { usePendingThreadOrder } from "../../../state/thread-order";
import { searchThreadShellsAtom } from "../../../state/threads";
import { useLaunchingThreads, type PendingNewTask } from "../../../state/use-pending-new-tasks";
import { useQueuedThreadKeys } from "../../../state/use-thread-outbox";
import type { WorkspaceEnvironment } from "../../../state/workspaceModel";
import type { HomeListFilterMenuEnvironment } from "../../home/home-list-filter-menu";
import {
  findHomeProjectScope,
  homeProjectIconFallbacksByKey,
  type HomeProjectScope,
} from "../../home/homeThreadList";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../../layout/workspace/WorkspaceTabsContext";
import { THREAD_LIST_SETTLED_INITIAL_COUNT } from "../../threads/threadList";
import { requestThreadMessageJump } from "@t3tools/client-runtime/thread-message-jump";
import { useThreadListNow } from "../../threads/use-thread-list-now";
import { useThreadListSearchMatches } from "../../threads/useThreadListSearchMatches";
import { useThreadList } from "../../threads/useThreadList";
import { ThreadSearchModal } from "./ThreadSearchModal";
import { buildThreadSearchResults, formatThreadSearchScope } from "./threadSearchModal.logic";

const EMPTY_COLLAPSED_PROJECT_GROUPS: readonly string[] = [];

export interface IosHomeThreadSearchProps {
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
  readonly savedConnectionsById: Readonly<Record<string, SavedRemoteConnection>>;
  readonly environments: ReadonlyArray<
    HomeListFilterMenuEnvironment & Pick<WorkspaceEnvironment, "connectionState">
  >;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly projectScopes: ReadonlyArray<HomeProjectScope>;
  readonly selectedProjectKey: string | null;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onSelectPendingTask: (pendingTask: PendingNewTask) => void;
}

export function IosHomeThreadSearch(props: IosHomeThreadSearchProps) {
  const workspace = useWorkspaceTabControls();
  const searchMode = useWorkspaceTabsSelector((state) => state.tabs.threads.searchMode);
  if (
    Platform.OS !== "ios" ||
    workspace === null ||
    searchMode === undefined ||
    searchMode === "resting"
  ) {
    return null;
  }
  return (
    <IosHomeThreadSearchContent {...props} onClose={() => workspace.cancelSearch("threads")} />
  );
}

export function IosHomeThreadSearchContent(
  props: IosHomeThreadSearchProps & {
    readonly onClose: () => void;
  },
) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const closedRef = useRef(false);
  const handleClose = () => {
    closedRef.current = true;
    props.onClose();
  };
  const cancelSearchOnUnmount = useEffectEvent(() => {
    if (!closedRef.current) props.onClose();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears workspace thread search mode if a layout resize unmounts the modal before close completes
  useEffect(() => () => cancelSearchOnUnmount(), []);
  const threads = useLaunchingThreads(useAtomValue(searchThreadShellsAtom));
  const now = useThreadListNow(threads);
  const {
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
  } = useAtomValue(threadListEnvironmentsAtom);
  const queuedThreadKeys = useQueuedThreadKeys();
  const pendingOrder = usePendingThreadOrder();

  const projectByKey = new Map<string, EnvironmentProject>();
  for (const project of props.projects) {
    projectByKey.set(scopedProjectKey(project.environmentId, project.id), project);
  }
  const projectIconFallbacksByKey = homeProjectIconFallbacksByKey(props.projectScopes);
  const scopedProjectGroup = findHomeProjectScope(
    pickableProjectGroups(props.projectScopes),
    props.selectedProjectKey,
  );

  const searchEnvironmentIds =
    props.selectedEnvironmentId === null
      ? props.environments
          .filter((environment) => environment.connectionState === "connected")
          .map((environment) => environment.environmentId)
      : props.environments.some(
            (environment) =>
              environment.environmentId === props.selectedEnvironmentId &&
              environment.connectionState === "connected",
          )
        ? [props.selectedEnvironmentId]
        : [];

  const environmentLabelsById = new Map<EnvironmentId, string>(
    Object.values(props.savedConnectionsById).map((connection) => [
      connection.environmentId,
      connection.environmentLabel,
    ]),
  );

  const {
    search: threadSearch,
    searchMatches: threadSearchMatchByKey,
    projectTitleByKey: searchProjectTitleByKey,
    environmentLabelById: searchEnvironmentLabelById,
  } = useThreadListSearchMatches({
    threads,
    projects: props.projects,
    environmentLabelsById,
    environmentIds: searchEnvironmentIds,
    projectRefs: scopedProjectGroup?.projectRefs ?? null,
    query,
    selectedThreadKey: null,
  });

  const { items, contentOnlyThreadKeys } = useThreadList({
    threads,
    pendingTasks: props.pendingTasks,
    environmentId: props.selectedEnvironmentId,
    projectRefs: scopedProjectGroup === null ? null : scopedProjectGroup.projectRefs,
    folderScopes: null,
    collapsedProjectGroups: EMPTY_COLLAPSED_PROJECT_GROUPS,
    selectedPendingKey: undefined,
    searchQuery: query,
    searchMatches: threadSearchMatchByKey,
    projectTitleByKey: searchProjectTitleByKey,
    ...(searchEnvironmentLabelById === undefined
      ? {}
      : { environmentLabelById: searchEnvironmentLabelById }),
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    queuedThreadKeys,
    settledLimit: THREAD_LIST_SETTLED_INITIAL_COUNT,
    now,
    pendingOrder,
    shelfPreferencesLoaded: true,
    workingShelfEnabled: false,
    workingShelfExpanded: false,
    snoozedShelfExpanded: false,
    settledShelfExpanded: false,
    selectedThreadKey: null,
  });

  const activeEnvironmentLabel = props.environments.find(
    ({ environmentId }) => environmentId === props.selectedEnvironmentId,
  )?.label;
  const results = buildThreadSearchResults({
    items,
    projectByKey,
    projectIconFallbacksByKey,
    threadSearchMatchByKey,
    contentOnlyThreadKeys,
  });

  return (
    <ThreadSearchModal
      query={query}
      matchedQuery={threadSearch.query}
      scope={formatThreadSearchScope(activeEnvironmentLabel, scopedProjectGroup?.title, {
        allEnvironments: gt`All environments`,
        allProjects: gt`All projects`,
      })}
      pending={threadSearch.isPending}
      failed={threadSearch.failed}
      results={results}
      onQuery={setQuery}
      onClose={handleClose}
      onOpen={(result, atMessage) => {
        if (result.kind === "pending") {
          props.onSelectPendingTask(result.pendingTask);
          return;
        }
        const messageId = atMessage ? result.message?.messageId : undefined;
        if (messageId) {
          requestThreadMessageJump(
            scopedThreadKey(result.thread.environmentId, result.thread.id),
            messageId,
          );
        }
        props.onSelectThread(result.thread);
      }}
    />
  );
}

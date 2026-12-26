/**
 * [INPUT]: Workspace threads, projects, filters, and navigation actions.
 * [OUTPUT]: The workspace sidebar and its thread actions.
 * [POS]: Renders the Android and fallback split workspace list.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  createListedThreadGroupsCache,
  createThreadGroupDestinationsCache,
} from "@t3tools/client-runtime/state/thread-groups";
import { threadGroupHeadingPermissions } from "./threadList";
import type { ThreadGroupHeadingActions } from "./threadGroupActions";
import { useGT, useMessages } from "gt-react-native";
import { useActiveNewTask } from "../../state/active-new-task";
import { ThreadUndoNotice } from "../home/ThreadUndoNotice";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { threadSearchMatchKey } from "@t3tools/client-runtime/state/thread-search";
import type { OpenThread } from "../home/HostPressurePill";
import type { LegendListRef } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { THREAD_LIST_ROW_LAYOUT } from "./threadListAnimations";
import { useAtomValue } from "@effect/atom-react";
// bottega: Align sidebar filter statuses with offline computer detection.
import { resolveFilterEnvironmentPhase } from "@t3tools/client-runtime/bottega/environment-availability";
import { use, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Keyboard, Platform, StyleSheet, View } from "react-native";
import { GestureDetector, useNativeGesture } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
// bottega: Read the fallback iOS sidebar bar inset for Threads pull-down Pinned overscroll math.
import { useBarInset } from "../../components/ui/useBarInset";
import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import { useProjects } from "../../state/entities";
import {
  searchThreadShellsAtom,
  steadyNavigationThreadShellsAtom,
  useThreadListOnScreen,
} from "../../state/threads";
import { useThreadListShelfPreferences } from "./use-thread-list-shelf-preferences";
import { useThreadListNow } from "./use-thread-list-now";
import { usePendingThreadOrder } from "../../state/thread-order";
import { threadListEnvironmentsAtom } from "../../state/presentation";
// bottega: Read environment availability from an isolated Bottega atom so presentation.ts stays untouched.
import { environmentAvailabilityByIdAtom } from "../apps/workspace/environmentAvailabilityAtom";
import { threadRowPermissionsAtom } from "../../state/thread-row-permissions-atom";
import { DEFAULT_THREAD_ROW_PERMISSIONS } from "../../state/thread-row-permissions";
import {
  useLaunchingThreads,
  usePendingNewTasks,
  type PendingNewTask,
} from "../../state/use-pending-new-tasks";
import { useQueuedThreadKeys } from "../../state/use-thread-outbox";
import { useWorkspaceState } from "../../state/workspace";
import { useSavedEnvironmentLabels } from "../../state/use-remote-environment-registry";
// bottega: Use the same computer subtitle in the sidebar as on Home.
import { threadRowEnvironmentLabel } from "../apps/workspace/threadRowEnvironmentLabel";
import { useThreadList, useThreadListSnoozePresets } from "./useThreadList";
// bottega: Share the phone list's usage display.
import { SidebarUsageFooter } from "../apps/workspace/SidebarUsageFooter";
import { useSidebarRowThreadKey } from "./useSidebarRowThreadKey";
import { ThreadJumpHintBadge } from "../keyboard/ThreadJumpHintBadge";
import { useThreadJumpShortcuts } from "../keyboard/threadKeyboardShortcuts";
import { requestThreadMessageJump } from "@t3tools/client-runtime/thread-message-jump";
import { useThreadListSearchMatches } from "./useThreadListSearchMatches";
import { useHomeListOptions } from "../home/home-list-options";
import { useAtomValueWhileVisible } from "../home/home-route-visibility";
import { homeListFilterEnvironments } from "../home/home-list-filter-menu";
// bottega: Share the unified environment and project filter sheet across Android and fallback iOS sidebars.
import { ThreadFilterSheet } from "../apps/workspace/ThreadFilterSheet";
// bottega: Read customized thread swipe preferences for sidebar rows.
import { useThreadSwipes } from "../apps/settings/useThreadSwipes";
import {
  buildThreadFilterState,
  nextProjectKeyForEnvironmentChange,
} from "../apps/workspace/threadFilterSheet.logic";
import {
  buildHomeProjectScopes,
  homeProjectDisplayNamesByKey,
  homeProjectIconFallbacksByKey,
  resolveHomeProjectFilterScope,
  sortHomeProjectScopes,
} from "../home/homeThreadList";
import { SwipeableScrollGateProvider, useSwipeableScrollGate } from "../home/thread-swipe-actions";
import { usePendingTaskListActions } from "../home/usePendingTaskListActions";
import { useThreadListActions } from "../home/useThreadListActions";
import { useFabScroll } from "../home/FabScrollContext";
import { WorkspaceListHeader } from "../layout/workspace/WorkspaceListHeader";
import { WorkspaceSidebarColumn } from "../layout/workspace/WorkspaceSidebarColumn";
import {
  ThreadListGroupHeader,
  ThreadListPendingRow,
  ThreadListRow,
  ThreadListSettledShelfHeader,
  ThreadListShowMoreRow,
  ThreadListSnoozedShelfHeader,
  ThreadListWorkingShelfHeader,
} from "./thread-list-items";
// bottega: Import Route C collapsible Pinned and static Inbox section headers.
import {
  ThreadListInboxShelfHeader,
  ThreadListPinnedShelfHeader,
} from "../apps/workspace/ThreadListRouteCViews";
import { useThreadRowProviderInstanceResolver } from "./thread-provider-instance";
import type { ThreadPrPresentation } from "../../state/thread-pr-presentation";
import { ThreadPrDemandProvider } from "../../state/thread-pr-demand";
import { showMoreOlderSettled } from "../../state/olderSettledShelf";
import {
  isThreadListListItem,
  threadListListItemsAreEqual,
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
  type ThreadListListItem,
} from "./threadList";
import { useThreadListScrollAnchor } from "./thread-list-scroll-anchor";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
// bottega: The Android home and expanded sidebar share the conversation workspace.
import {
  THREAD_HOME_ACTIONS_HEIGHT,
  ThreadHomeActions,
  AndroidThreadHomeHeader,
} from "../apps/workspace/ThreadHomeChrome";
// bottega: Wrap the Android thread list in BlurTargetView so the floating dock renders live frosted glass.
import { AndroidHomeDockHost } from "../apps/workspace/AndroidHomeDock";
// bottega: Pull down Threads (phone and split sidebar) to open the Variant A Pinned second floor.
import {
  AndroidPinnedPullSurface,
  useAndroidThreadsPinnedPull,
} from "../apps/space/AndroidPinnedPullHost";
import { PinnedFloorWorkspaceNavigationProvider } from "../apps/space/pinnedFloorNavigationContext";
import {
  IosPinnedPullHost,
  renderIosPinnedSidebarScrollView,
  useIosThreadsPinnedPull,
} from "../apps/space/useIosThreadsPinnedPull";
// bottega: Share the full-screen ThreadSearchModal across Android and fallback iOS split sidebars.
import { ThreadSearchModal } from "../apps/workspace/ThreadSearchModal";
import {
  buildThreadSearchResults,
  formatThreadSearchScope,
} from "../apps/workspace/threadSearchModal.logic";
import { ProjectFolderRow } from "../apps/workspace/ProjectFolderRow";
// bottega: Render single-row non-splitting mobile group workspaces in the sidebar.
import { MobileThreadGroupRow } from "../apps/workspace/MobileThreadGroupRow";
import { isSelectedPendingTask } from "../apps/workspace/projectFolderRows";
// bottega: Share project folder '+' target lookup and press handling across mobile lists.
import { useProjectFolderHeader } from "../apps/workspace/useProjectFolderHeader";
import { useHardwareKeyboardCommand } from "../keyboard/hardwareKeyboardCommands";
import { useAndroidWorkspaceRoot } from "../layout/workspace/AndroidWorkspaceTabsProvider";
import { useWorkspaceTabs } from "../layout/workspace/WorkspaceTabsContext";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";

type SidebarListItem =
  | ThreadListListItem
  | {
      readonly type: "show-more";
      readonly key: string;
      readonly hiddenCount: number;
      readonly state?: "loading" | "failed";
    };

interface ThreadNavigationSidebarProps {
  // bottega: Distinguish compact Android phone Home ("screen") from split-view sidebars ("sidebar").
  readonly pane?: "screen" | "sidebar";
  readonly width: number;
  readonly visible: boolean;
  readonly selectedThreadKey: string | null;
  readonly onOpenSettings: () => void;
  readonly onStartNewTask: () => void;
  readonly onOpenEnvironmentSettings: () => void;
  readonly onNewThreadOnBranch: (thread: EnvironmentThreadShell) => void;
  readonly onNewThreadInProject: (project: EnvironmentProject) => void;
  // bottega: Optional group-scoped thread creation handler for single-row group menus.
  readonly onNewThreadInGroup?: (project: EnvironmentProject, group: ThreadGroup) => void;
  readonly onOpenPendingTask: (pendingTask: PendingNewTask) => void;
  readonly onSearchQueryChange: (query: string) => void;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  /** Opens a thread by id, such as one named in a warning whose shell is not loaded. */
  readonly onOpenThread: OpenThread;
  readonly onOpenThreadPullRequests: (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => void;
  readonly onRequestVisibility: () => void;
  readonly searchQuery: string;
}

export function ThreadNavigationSidebar(props: ThreadNavigationSidebarProps) {
  return (
    <ThreadPrDemandProvider visible={props.visible}>
      {/* bottega: Capture workspace-root navigation and overlay state before WorkspaceSidebarColumn enters StandaloneStack. */}
      <PinnedFloorWorkspaceNavigationProvider>
        <WorkspaceSidebarColumn width={props.width}>
          <ThreadNavigationSidebarPane {...props} />
        </WorkspaceSidebarColumn>
      </PinnedFloorWorkspaceNavigationProvider>
    </ThreadPrDemandProvider>
  );
}

function ThreadNavigationSidebarPane(props: ThreadNavigationSidebarProps) {
  // bottega: Apply phone ("screen") vs split-view ("sidebar") geometry and typography from workspace shell.
  const pane = props.pane ?? "sidebar";
  const gt = useGT();
  // bottega: Subscribe sidebar rows to customized thread swipe preferences.
  const threadSwipes = useThreadSwipes();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  // bottega: Share search modal open state across Android and fallback iOS split sidebars.
  const [searchOpen, setSearchOpen] = useState(false);
  // bottega: Open the unified filter sheet from the fallback iOS split-view sidebar header.
  const [iosFilterOpen, setIosFilterOpen] = useState(false);
  const androidSettingsOpen = useAndroidWorkspaceRoot()?.settingsOpen === true;
  const workspace = useWorkspaceTabs();
  const openSearch = () => {
    if (
      (Platform.OS !== "android" && Platform.OS !== "ios") ||
      androidSettingsOpen ||
      workspace?.isTabActive("threads") === false
    )
      return false;
    if (Platform.OS === "android") props.onRequestVisibility();
    setSearchOpen(true);
    return true;
  };
  const closeSearch = () => {
    Keyboard.dismiss();
    props.onSearchQueryChange("");
    setSearchOpen(false);
  };
  // bottega: Clear stale sidebar search state if a split-to-compact resize unmounts the sidebar while its modal is open.
  const clearSidebarSearchOnUnmount = useEffectEvent(() => {
    if (searchOpen || props.searchQuery !== "") props.onSearchQueryChange("");
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resets sidebar search query when layout transitions unmount the sidebar pane
  useEffect(() => () => clearSidebarSearchOnUnmount(), []);
  // bottega: SidebarColumnHeader owns ⌘F on iOS; handle it here for Android.
  useHardwareKeyboardCommand("focusSearch", () =>
    Platform.OS === "android" ? openSearch() : false,
  );
  const listRef = useRef<LegendListRef>(null);
  const projects = useProjects();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const searching = props.searchQuery.trim().length > 0;
  // The workspace keeps a hidden sidebar mounted. Search results read live rows, so the held
  // list is off screen and catches up meanwhile.
  useThreadListOnScreen(tabActive && props.visible && !searching);
  const threads = useAtomValueWhileVisible(
    searching ? searchThreadShellsAtom : steadyNavigationThreadShellsAtom,
    tabActive,
  );
  const selectedThreadKey = useSidebarRowThreadKey(props.selectedThreadKey);
  const { environments: workspaceEnvironments, state: catalogState } = useWorkspaceState();
  const environmentLabelsById = useSavedEnvironmentLabels();
  const openSwipeableRef = useRef<SwipeableMethods | null>(null);
  const sidebarScrollGesture = useNativeGesture();
  const {
    archiveThread,
    confirmDeleteThread,
    settleThread,
    snoozeThread,
    unsnoozeThread,
    unsettleThread,
    pinThread,
    unpinThread,
    setThreadAutoSettle,
    moveThread,
    renameThread,
    regenerateThreadTitle,
  } = useThreadListActions();
  const pendingTasks = usePendingNewTasks();
  const launchingThreads = useLaunchingThreads(threads);
  const activeNewTask = useActiveNewTask();
  const queuedThreadKeys = useQueuedThreadKeys();
  const selectDetail = useSelectWorkspaceDetail();
  const { confirmDeletePendingTask } = usePendingTaskListActions((params) =>
    selectDetail({ name: "Thread", params }),
  );
  const environments = homeListFilterEnvironments(workspaceEnvironments);
  const availableEnvironmentIds = new Set(
    environments.map((environment) => environment.environmentId),
  );
  const { options, setSelectedEnvironmentId, setSelectedProjectKey } =
    useHomeListOptions(availableEnvironmentIds);
  const searchEnvironmentIds =
    options.selectedEnvironmentId === null
      ? workspaceEnvironments
          .filter((environment) => environment.connectionState === "connected")
          .map((environment) => environment.environmentId)
      : workspaceEnvironments.some(
            (environment) =>
              environment.environmentId === options.selectedEnvironmentId &&
              environment.connectionState === "connected",
          )
        ? [options.selectedEnvironmentId]
        : [];
  const projectScopes = useMemo(
    () =>
      buildHomeProjectScopes(
        {
          projects,
          environmentId: options.selectedEnvironmentId,
          projectGroupingMode: options.projectGroupingMode,
        },
        messages,
      ),
    [projects, options.selectedEnvironmentId, options.projectGroupingMode, messages],
  );
  // bottega: Share the project order between the filter and the folder rows.
  const orderedProjectScopes = useMemo(
    () =>
      sortHomeProjectScopes({
        scopes: projectScopes,
        threads,
        pendingTasks,
        projectSortOrder: options.projectSortOrder,
      }),
    [projectScopes, threads, pendingTasks, options.projectSortOrder],
  );
  const projectIconFallbacksByKey = useMemo(
    () => homeProjectIconFallbacksByKey(projectScopes),
    [projectScopes],
  );
  const projectDisplayNameByKey = useMemo(
    () => homeProjectDisplayNamesByKey(projects, projectScopes),
    [projects, projectScopes],
  );
  const selectedProjectScope = resolveHomeProjectFilterScope(projectScopes, projects, options);
  // This map reaches LegendList's extraData, which re-renders every row whenever it changes
  // identity; the hook keeps it stable.
  const {
    search: threadSearch,
    searchMatches: threadSearchMatchByKey,
    projectTitleByKey: searchProjectTitleByKey,
    environmentLabelById: searchEnvironmentLabelById,
  } = useThreadListSearchMatches({
    threads,
    projects,
    environmentLabelsById,
    environmentIds: searchEnvironmentIds,
    projectRefs: selectedProjectScope?.projectRefs ?? null,
    query: props.searchQuery,
    selectedThreadKey,
  });
  const selectedProjectKey = selectedProjectScope?.key ?? null;
  const projectByKey = useMemo(() => {
    const map = new Map<string, EnvironmentProject>();
    for (const project of projects) {
      map.set(scopedProjectKey(project.environmentId, project.id), project);
    }
    return map;
  }, [projects]);

  const [settledVisibleCount, setSettledVisibleCount] = useState(THREAD_LIST_SETTLED_INITIAL_COUNT);
  const settledResetKey = `${options.selectedEnvironmentId ?? "all"}:${selectedProjectKey ?? "all"}:${props.searchQuery.trim()}`;
  const [lastSettledResetKey, setLastSettledResetKey] = useState(settledResetKey);
  if (lastSettledResetKey !== settledResetKey) {
    setLastSettledResetKey(settledResetKey);
    setSettledVisibleCount(THREAD_LIST_SETTLED_INITIAL_COUNT);
  }
  const showMoreSettled = () =>
    setSettledVisibleCount((count) => count + THREAD_LIST_SETTLED_PAGE_COUNT);
  const {
    loaded: shelfPreferencesLoaded,
    projectFoldersEnabled,
    // bottega: Respect fields selected in a device template and Route C pinned/hairline preferences.
    hasTemplate,
    multiLineTemplate,
    pinnedShelfExpanded,
    togglePinnedShelf,
    collapsedProjectGroups,
    settledShelfExpanded,
    snoozedShelfExpanded,
    workingShelfEnabled,
    workingShelfExpanded,
    toggledGroupKeys,
    toggleThreadGroup,
    toggleSettledShelf,
    toggleSnoozedShelf,
    toggleWorkingShelf,
  } = useThreadListShelfPreferences();
  const [readListedThreadGroups] = useState(createListedThreadGroupsCache);
  const listedThreadGroups = readListedThreadGroups(launchingThreads);
  const now = useThreadListNow(threads);
  // bottega: Track connecting/offline environments reactively for sidebar thread rows and filter choices.
  const environmentAvailabilityById = useAtomValue(environmentAvailabilityByIdAtom);
  const {
    providersByEnvironmentId,
    machineByEnvironmentId,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    snoozePresetsByEnvironmentId,
    pinningEnvironmentIds,
    autoSettleOptOutEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    titleRegenerationEnvironmentIds,
  } = useAtomValue(threadListEnvironmentsAtom);
  const rowPermissionsByEnvironmentId = useAtomValue(threadRowPermissionsAtom);
  const [readGroupDestinations] = useState(createThreadGroupDestinationsCache);
  const groupDestinationsOf = readGroupDestinations({
    threads: threads,
    projectLabel: (projectRef) => {
      const key = scopedProjectKey(projectRef.environmentId, projectRef.projectId);
      const project = projectByKey.get(key);
      return project &&
        project.archivedAt == null &&
        environments.some(
          (environment) =>
            environment.environmentId === projectRef.environmentId &&
            environment.connectionState === "connected",
        ) &&
        rowPermissionsByEnvironmentId.get(projectRef.environmentId)?.canGroupThreads === true
        ? (projectDisplayNameByKey.get(key) ?? project.title)
        : null;
    },
    environmentLabel: (environmentId) => environmentLabelsById.get(environmentId) ?? null,
  });
  const {
    locale: snoozeMenuLocale,
    minute: snoozePresetMinute,
    presetsByEnvironment: resolvedSnoozePresets,
  } = useThreadListSnoozePresets(snoozePresetsByEnvironmentId, now);
  const resolveProviderInstance = useThreadRowProviderInstanceResolver(providersByEnvironmentId);
  const pendingOrder = usePendingThreadOrder();
  const {
    layout: threadListLayout,
    items: threadListItems,
    contentOnlyThreadKeys,
    olderSettledShelf,
    olderSettledFailed,
  } = useThreadList({
    threads: launchingThreads,
    pendingTasks,
    environmentId: options.selectedEnvironmentId,
    projectRefs: selectedProjectScope === null ? null : selectedProjectScope.projectRefs,
    folderScopes: projectFoldersEnabled ? orderedProjectScopes : null,
    collapsedProjectGroups,
    selectedPendingKey: activeNewTask?.pendingKey,
    searchQuery: props.searchQuery,
    searchMatches: threadSearchMatchByKey,
    projectTitleByKey: searchProjectTitleByKey,
    ...(searchEnvironmentLabelById === undefined
      ? {}
      : { environmentLabelById: searchEnvironmentLabelById }),
    settlementEnvironmentIds,
    pinReorderEnvironmentIds,
    activeReorderEnvironmentIds,
    queuedThreadKeys,
    settledLimit: settledVisibleCount,
    now,
    pendingOrder,
    shelfPreferencesLoaded,
    workingShelfEnabled,
    workingShelfExpanded,
    // bottega: Pass Route C collapsible Pinned shelf state and multi-line hairline eligibility.
    pinnedShelfExpanded,
    multiLineTemplate,
    snoozedShelfExpanded,
    settledShelfExpanded,
    selectedThreadKey,
    toggledGroupKeys,
  });
  const listItems: readonly SidebarListItem[] =
    settledShelfExpanded && threadListLayout.hiddenSettledCount > 0
      ? [
          ...threadListItems,
          {
            type: "show-more",
            key: "show-more",
            hiddenCount: threadListLayout.hiddenSettledCount,
            ...(olderSettledShelf.loading
              ? { state: "loading" as const }
              : olderSettledFailed
                ? { state: "failed" as const }
                : {}),
          },
        ]
      : threadListItems;
  const { bindContainer, maintainVisibleContentPosition } = useThreadListScrollAnchor(
    listItems,
    tabActive &&
      props.visible &&
      !searching &&
      pendingOrder === null &&
      activeNewTask === null &&
      shelfPreferencesLoaded,
    options.selectedEnvironmentId,
    selectedProjectKey,
    () => listRef.current?.getState(),
  );

  const handleSwipeableWillOpen = (methods: SwipeableMethods) => {
    if (openSwipeableRef.current !== methods) {
      openSwipeableRef.current?.close();
      openSwipeableRef.current = methods;
    }
  };
  const handleSwipeableClose = (methods: SwipeableMethods) => {
    if (openSwipeableRef.current === methods) {
      openSwipeableRef.current = null;
    }
  };
  // Destructure callback props; capturing all props would invalidate these row-closing handlers on unrelated changes.
  const { onSelectThread, onOpenThreadPullRequests, onNewThreadInProject, onNewThreadInGroup } =
    props;
  // bottega: Close any open swipe row and route group-scoped thread creation through the sidebar handler.
  const handleNewThreadInGroup = (project: EnvironmentProject, group: ThreadGroup) => {
    openSwipeableRef.current?.close();
    if (onNewThreadInGroup) onNewThreadInGroup(project, group);
    else onNewThreadInProject(project);
  };
  // bottega: Resolve folder '+' targets from the active draft or open thread's own checkout.
  const projectFolderHeader = useProjectFolderHeader({
    enabled: projectFoldersEnabled,
    openThreadKey: props.selectedThreadKey,
    activeNewTask,
    pendingTasks,
    rowPermissionsByEnvironmentId,
    onNewThreadInProject,
    onBeforeNewThread: () => openSwipeableRef.current?.close(),
  });
  // A row listed for a message match opens the thread at that message, by
  // tap or by shortcut.
  const handleSelectThread = (thread: EnvironmentThreadShell) => {
    const key = threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id });
    const messageId = contentOnlyThreadKeys.has(key)
      ? threadSearchMatchByKey.get(key)?.messageId
      : undefined;
    if (messageId) {
      requestThreadMessageJump(scopedThreadKey(thread.environmentId, thread.id), messageId);
    }
    onSelectThread(thread);
    openSwipeableRef.current?.close();
  };
  const handleOpenThreadPullRequests = (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => {
    onOpenThreadPullRequests(thread, pr);
    openSwipeableRef.current?.close();
  };
  const handleScrollBeginDrag = () => {
    openSwipeableRef.current?.close();
  };
  const onFabScroll = useFabScroll();
  // bottega: Read the fallback iOS sidebar header inset for pull-down Pinned overscroll math.
  const iosBarInset = useBarInset();
  const { swipeEnabled, scrollGateHandlers } = useSwipeableScrollGate({
    onScroll: onFabScroll,
    onScrollBeginDrag: handleScrollBeginDrag,
  });
  const jumpHintByKey = useThreadJumpShortcuts(
    listItems,
    tabActive && props.visible,
    handleSelectThread,
    props.onOpenPendingTask,
  );
  // Recycle equality needs project/search data for titles and favicons; keep reorder support on items and the snooze minute in rows to limit updates.
  const listExtraData = {
    jumpHintByKey,
    snoozeMenuLocale,
    activeNewTask,
    selectedThreadKey: selectedThreadKey ?? "",
    // bottega: Refresh folder `+` targets when the active thread or draft changes checkout.
    preferredFolderProjectKey: projectFolderHeader.preferredProjectKey,
    projectByKey,
    projectIconFallbacksByKey,
    projectDisplayNameByKey,
    environmentLabelsById,
    // bottega: Refresh cached single-computer labels when the template changes.
    hasTemplate,
    providersByEnvironmentId,
    machineByEnvironmentId,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinningEnvironmentIds,
    autoSettleOptOutEnvironmentIds,
    titleRegenerationEnvironmentIds,
    snoozePresetsByEnvironmentId,
    // bottega: Re-render visible sidebar rows when a computer's connection availability changes.
    environmentAvailabilityById,
    rowPermissionsByEnvironmentId,
    threadSearchMatchByKey,
    listedThreadGroups,
    // bottega: Re-render visible sidebar rows when customized thread swipe actions change.
    threadSwipes,
  };
  const sidebarItemsAreEqual = (previous: SidebarListItem, item: SidebarListItem): boolean => {
    if (isThreadListListItem(previous) && isThreadListListItem(item)) {
      return threadListListItemsAreEqual(previous, item);
    }
    if (previous.type === "show-more" && item.type === "show-more") {
      return previous.hiddenCount === item.hiddenCount && previous.state === item.state;
    }
    return false;
  };
  // bottega: Track list index so first-section headers omit top whitespace gap.
  const renderListItem = ({
    item,
    index,
  }: {
    readonly item: SidebarListItem;
    readonly index: number;
  }) => {
    // Pending rows place their own hint, below the section divider they may start with.
    const jumpHint = item.type === "pending" ? undefined : jumpHintByKey?.get(item.key);
    // Always a fragment, so the hint coming and going never remounts the row under it.
    return (
      <>
        {renderListRow(item, index)}
        {jumpHint ? <ThreadJumpHintBadge label={jumpHint} /> : null}
      </>
    );
  };
  const renderListRow = (item: SidebarListItem, index: number) => {
    // bottega: Omit top section spacing on the very first list header.
    const first = index === 0;
    switch (item.type) {
      // bottega: Collapsible Pinned and static Inbox section headers for Route C lists.
      case "pinned-shelf":
        return (
          <ThreadListPinnedShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={togglePinnedShelf}
            pane={pane}
            first={first}
          />
        );
      case "inbox-shelf":
        return <ThreadListInboxShelfHeader pane={pane} first={first} />;
      // bottega: The sidebar uses the phone's folder disclosures and compact child rows.
      case "project-folder":
        return (
          <ProjectFolderRow
            folder={item}
            pane={pane}
            first={first}
            targetProject={projectFolderHeader.resolveTargetProject(item.scope)}
            onNewThreadInProject={projectFolderHeader.onNewThreadInProject}
          />
        );
      case "pending": {
        const pendingScopeKey = scopedProjectKey(
          item.pendingTask.environmentId,
          item.pendingTask.projectId,
        );
        return (
          <ThreadListPendingRow
            pendingTask={item.pendingTask}
            inProjectFolder={item.inProjectFolder}
            selected={isSelectedPendingTask(
              item.pendingTask,
              activeNewTask?.pendingKey,
              selectedThreadKey,
            )}
            project={projectByKey.get(pendingScopeKey) ?? null}
            projectDisplayName={projectDisplayNameByKey.get(pendingScopeKey) ?? null}
            projectIconFallbacks={projectIconFallbacksByKey.get(pendingScopeKey)}
            environmentLabel={threadRowEnvironmentLabel(
              Platform.OS,
              environmentLabelsById,
              item.pendingTask.environmentId,
            )}
            environmentMachine={machineByEnvironmentId.get(item.pendingTask.environmentId)}
            // bottega: Pass host availability, pane role, and smart hairline flag into pending/draft rows.
            environmentAvailability={environmentAvailabilityById.get(
              item.pendingTask.environmentId,
            )}
            pane={pane}
            showPendingDivider={item.showPendingDivider}
            showTrailingDivider={item.showTrailingDivider}
            jumpHint={jumpHintByKey?.get(item.key)}
            onSelectPendingTask={props.onOpenPendingTask}
            onDeletePendingTask={confirmDeletePendingTask}
            fullSwipeWidth={props.width - 20}
            onSwipeableClose={handleSwipeableClose}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            simultaneousSwipeGesture={sidebarScrollGesture}
          />
        );
      }
      case "thread": {
        const thread = item.item.thread;
        const searchMatchKey = threadSearchMatchKey({
          environmentId: thread.environmentId,
          threadId: thread.id,
        });
        // Only rows listed for their messages show one and open at it.
        const searchMatch = contentOnlyThreadKeys.has(searchMatchKey)
          ? threadSearchMatchByKey.get(searchMatchKey)
          : undefined;
        const scopeKey = scopedProjectKey(thread.environmentId, thread.projectId);
        const rowPermissions =
          rowPermissionsByEnvironmentId.get(thread.environmentId) ?? DEFAULT_THREAD_ROW_PERMISSIONS;
        return (
          <ThreadListRow
            // bottega: Pass customized swipe actions from Appearance preferences.
            threadSwipes={threadSwipes}
            onNewThreadOnBranch={props.onNewThreadOnBranch}
            thread={thread}
            variant={item.item.variant}
            inProjectFolder={item.inProjectFolder}
            outline={item.item.outline}
            groupEnd={item.item.groupEnd}
            groupActive={item.item.groupActive}
            canGroupThreads={rowPermissions.canGroupThreads}
            threadGroups={listedThreadGroups}
            hasQueuedMessages={item.hasQueuedMessages}
            snoozed={item.item.snoozed}
            pinned={item.item.pinned}
            wokeAt={item.item.wokeAt}
            snoozePresetMinute={snoozePresetMinute}
            resolvedSnoozePresets={resolvedSnoozePresets.get(thread.environmentId)}
            snoozeWakeLabelText={item.snoozeWakeLabelText}
            timeLabel={item.timeLabel}
            project={projectByKey.get(scopeKey) ?? null}
            projectDisplayName={projectDisplayNameByKey.get(scopeKey) ?? null}
            projectIconFallbacks={projectIconFallbacksByKey.get(scopeKey)}
            providerInstance={resolveProviderInstance(thread)}
            providers={providersByEnvironmentId.get(thread.environmentId)}
            environmentLabel={threadRowEnvironmentLabel(
              Platform.OS,
              environmentLabelsById,
              thread.environmentId,
              // bottega: An explicit environment field can show a single computer.
              hasTemplate,
            )}
            environmentMachine={machineByEnvironmentId.get(thread.environmentId)}
            // bottega: Pass host availability into sidebar thread rows.
            environmentAvailability={environmentAvailabilityById.get(thread.environmentId)}
            searchMatch={searchMatch}
            // Only rows that show the query get it, so a new one does not render the others.
            searchQuery={searchMatch ? threadSearch.query : ""}
            // bottega: Forward workspace pane role, Route C pin-glyph suppression, single-host hint, and smart hairline flag.
            pane={pane}
            hidePinGlyph={!searching}
            singleEnvironment={environmentLabelsById.size <= 1}
            showTrailingDivider={item.showTrailingDivider}
            selected={
              !activeNewTask &&
              scopedThreadKey(thread.environmentId, thread.id) === selectedThreadKey
            }
            fullSwipeWidth={props.width - 20}
            onSelectThread={handleSelectThread}
            onOpenThreadPullRequests={handleOpenThreadPullRequests}
            onDeleteThread={confirmDeleteThread}
            onArchiveThread={archiveThread}
            onRenameThread={renameThread}
            onRegenerateThreadTitle={regenerateThreadTitle}
            titleRegenerationSupported={titleRegenerationEnvironmentIds.has(thread.environmentId)}
            canOperateThread={rowPermissions.canOperateThread}
            triageOnly={rowPermissions.triageOnly}
            canShareWithGuest={rowPermissions.canShareWithGuest}
            canMoveThreads={rowPermissions.canMoveThreads}
            settlementSupported={settlementEnvironmentIds.has(thread.environmentId)}
            onSettleThread={settleThread}
            snoozeSupported={snoozeEnvironmentIds.has(thread.environmentId)}
            snoozePresets={snoozePresetsByEnvironmentId.get(thread.environmentId)}
            pinningSupported={pinningEnvironmentIds.has(thread.environmentId)}
            autoSettleOptOutSupported={autoSettleOptOutEnvironmentIds.has(thread.environmentId)}
            reorderSupported={item.reorderSupported}
            canMoveUp={item.canMoveUp}
            canMoveDown={item.canMoveDown}
            onSnoozeThread={snoozeThread}
            onUnsnoozeThread={unsnoozeThread}
            onUnsettleThread={unsettleThread}
            onPinThread={pinThread}
            onUnpinThread={unpinThread}
            onSetThreadAutoSettle={setThreadAutoSettle}
            onMoveThread={moveThread}
            onSwipeableClose={handleSwipeableClose}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            simultaneousSwipeGesture={sidebarScrollGesture}
          />
        );
      }
      case "group":
        // bottega: Render single-row non-splitting mobile group workspaces when mobileGroup metadata is present.
        if (item.mobileGroup) {
          const anchorEnvironmentId = item.mobileGroup.anchorThread.environmentId;
          return (
            <MobileThreadGroupRow
              groupItem={item.mobileGroup}
              inProjectFolder={item.inProjectFolder}
              pane={pane}
              hidePinGlyph={!searching}
              showTrailingDivider={item.showTrailingDivider}
              snoozePresetMinute={item.snoozePresetMinute}
              resolvedSnoozePresets={
                item.snoozePresetMinute === undefined
                  ? undefined
                  : resolvedSnoozePresets.get(anchorEnvironmentId)
              }
              snoozePresets={snoozePresetsByEnvironmentId.get(anchorEnvironmentId)}
              threadSwipes={threadSwipes}
              projectByKey={projectByKey}
              projectTitleByKey={projectDisplayNameByKey}
              environmentLabelsById={environmentLabelsById}
              rowPermissionsByEnvironmentId={rowPermissionsByEnvironmentId}
              settlementEnvironmentIds={settlementEnvironmentIds}
              snoozeEnvironmentIds={snoozeEnvironmentIds}
              pinningEnvironmentIds={pinningEnvironmentIds}
              fullSwipeWidth={props.width - 20}
              simultaneousSwipeGesture={sidebarScrollGesture}
              onSwipeableClose={handleSwipeableClose}
              onSwipeableWillOpen={handleSwipeableWillOpen}
              onSelectThread={handleSelectThread}
              onNewThreadInGroup={handleNewThreadInGroup}
              onSettleThread={settleThread}
              onUnsettleThread={unsettleThread}
              onSnoozeThread={snoozeThread}
              onUnsnoozeThread={unsnoozeThread}
              onPinThread={pinThread}
              onUnpinThread={unpinThread}
            />
          );
        }
        return (
          <ThreadListGroupHeader
            heading={item.heading}
            sharedWakeLabelText={item.sharedWakeLabelText}
            {...threadGroupHeadingPermissions({
              heading: item.heading,
              canOperate: (id) => rowPermissionsByEnvironmentId.get(id)?.canOperateThread === true,
              canTriage: (id) => {
                const permissions = rowPermissionsByEnvironmentId.get(id);
                return permissions?.canOperateThread === true || permissions?.triageOnly === true;
              },
              pinningEnvironmentIds,
              settlementEnvironmentIds,
              snoozeEnvironmentIds,
            })}
            snoozePresets={resolvedSnoozePresets.get(item.heading.environmentIds[0]!)}
            snoozePresetSettings={snoozePresetsByEnvironmentId.get(item.heading.environmentIds[0]!)}
            actions={
              // bottega: Run whole-group actions directly from single-thread handlers without declined multi-select.
              {
                pinThreads: (targets) => Promise.all(targets.map((target) => pinThread(target))),
                unpinThreads: (targets) =>
                  Promise.all(targets.map((target) => unpinThread(target))),
                settleThreads: (targets) =>
                  Promise.all(targets.map((target) => settleThread(target))),
                unsettleThreads: (targets) =>
                  Promise.all(targets.map((target) => unsettleThread(target))),
                snoozeThreads: (targets, snoozedUntil, snoozeNote) =>
                  Promise.all(
                    targets.map((target) => snoozeThread(target, snoozedUntil, snoozeNote)),
                  ),
                unsnoozeThreads: (targets) =>
                  Promise.all(targets.map((target) => unsnoozeThread(target))),
              } satisfies ThreadGroupHeadingActions
            }
            newThreadDestinations={groupDestinationsOf(item.heading.group.id)}
            onNewThreadInGroup={(group, projectRef) => {
              const project = projectByKey.get(
                scopedProjectKey(projectRef.environmentId, projectRef.projectId),
              );
              if (project) handleNewThreadInGroup(project, group);
            }}
            onToggle={toggleThreadGroup}
            pane={pane}
          />
        );
      case "working-shelf":
        return (
          <ThreadListWorkingShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleWorkingShelf}
            pane={pane}
            first={first}
          />
        );
      case "snoozed-shelf":
        return (
          <ThreadListSnoozedShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleSnoozedShelf}
            pane={pane}
            first={first}
          />
        );
      case "settled-shelf":
        return (
          <ThreadListSettledShelfHeader
            count={item.count}
            disabled={item.disabled}
            expanded={item.expanded}
            onToggle={toggleSettledShelf}
            pane={pane}
            first={first}
          />
        );
      case "show-more":
        return (
          <ThreadListShowMoreRow
            pane={pane}
            hiddenCount={item.hiddenCount}
            {...(item.state === undefined ? {} : { state: item.state })}
            onPress={() =>
              showMoreOlderSettled(olderSettledShelf, olderSettledFailed, showMoreSettled)
            }
          />
        );
    }
  };
  // bottega: Keep environment switching and project filtering unified across sidebar layouts.
  const handleEnvironmentChange = (nextEnvironmentId: EnvironmentId | null) => {
    const nextProjectKey = nextProjectKeyForEnvironmentChange(
      {
        projects,
        nextEnvironmentId,
        selectedProjectKey,
        projectGroupingMode: options.projectGroupingMode,
      },
      messages,
    );
    setSelectedEnvironmentId(nextEnvironmentId);
    if (nextProjectKey !== options.selectedProjectKey) {
      setSelectedProjectKey(nextProjectKey);
    }
  };
  const filterEnvironments = environments.map((environment) => ({
    ...environment,
    // bottega: Normalize offline backoff hosts in the sidebar filter sheet.
    connectionState: resolveFilterEnvironmentPhase(
      environment.connectionState,
      environmentAvailabilityById.get(environment.environmentId),
    ),
    availability: environmentAvailabilityById.get(environment.environmentId),
    kind: machineByEnvironmentId.get(environment.environmentId),
  }));
  const threadFilter = buildThreadFilterState({
    environments: filterEnvironments,
    selectedEnvironmentId: options.selectedEnvironmentId,
    onEnvironmentChange: handleEnvironmentChange,
    projectScopes: orderedProjectScopes,
    selectedProjectKey,
    onProjectChange: setSelectedProjectKey,
    threads: launchingThreads,
    pendingTasks,
  });
  // bottega: Support pull-down Pinned second floor inside the iPadOS 18–25 JS split sidebar.
  const iosPinnedPull = useIosThreadsPinnedPull({
    enabled: Platform.OS === "ios" && !searching && !searchOpen && !iosFilterOpen,
    contentTopInset: iosBarInset,
    visible: props.visible,
    headerFilter: {
      hasChoices: threadFilter.hasChoices,
      activeCount: threadFilter.activeCount,
    },
    columnWidth: props.width,
    inSidebar: true,
    scrollGateHandlers,
    upstreamHostRef: bindContainer,
  });
  // bottega: Support pull-down Pinned second floor on Android phones and foldable/tablet split sidebars.
  const androidPinnedPull = useAndroidThreadsPinnedPull({
    enabled: Platform.OS === "android" && !searching && !searchOpen && !androidSettingsOpen,
    visible: props.visible,
    isEmpty: listItems.length === 0,
    scrollGesture: sidebarScrollGesture,
    scrollGateHandlers,
  });
  const header = (
    <WorkspaceListHeader
      accessibilityLabel={gt`${{ appName: "Bottega" }}, Threads`}
      onOpenEnvironments={props.onOpenEnvironmentSettings}
      search={{
        value: props.searchQuery,
        onChangeText: props.onSearchQueryChange,
        placeholder: gt({ context: "search field placeholder" })`Search`,
        accessibilityLabel: gt`Search threads`,
        // bottega: Open the shared ThreadSearchModal instead of stacked UIKit search on iPadOS 18-25 split sidebars.
        onPress: openSearch,
      }}
      // bottega: Open ThreadFilterSheet from the fallback iOS split-view sidebar while keeping its active-filter icon.
      filter={{
        customized: threadFilter.activeCount > 0,
        items: [],
        onPress: threadFilter.hasChoices ? () => setIosFilterOpen(true) : undefined,
      }}
      sidebar={{
        width: props.width,
        visible: props.visible,
        onRequestVisibility: props.onRequestVisibility,
      }}
    />
  );
  const showAddEnvironment =
    !catalogState.isLoadingConnections &&
    !catalogState.hasReadyEnvironment &&
    !catalogState.hasConnectingEnvironment;
  const listEmpty = (
    <View>
      <Text
        className={
          Platform.OS === "android"
            ? "px-4 py-4 text-center text-sm text-drawer-foreground-muted"
            : "px-2 py-4 text-sm text-drawer-foreground-muted"
        }
      >
        {catalogState.isLoadingConnections
          ? gt`Loading threads…`
          : showAddEnvironment
            ? gt`No environments connected`
            : props.searchQuery.trim().length > 0
              ? threadSearch.isPending
                ? gt`Searching thread messages…`
                : threadSearch.failed
                  ? gt`Couldn't search thread messages`
                  : gt`No matching threads`
              : selectedProjectScope !== null
                ? gt`No threads in ${{ project: selectedProjectScope.title }}`
                : gt`No threads yet`}
      </Text>
      {showAddEnvironment ? (
        <View className={Platform.OS === "android" ? "self-center" : "px-2"}>
          <Button
            tone="primary"
            size="compact"
            icon="plus"
            label={gt`Add environment`}
            onPress={props.onOpenEnvironmentSettings}
          />
        </View>
      ) : null}
    </View>
  );

  const activeEnvironmentLabel = environments.find(
    ({ environmentId }) => environmentId === options.selectedEnvironmentId,
  )?.label;
  // bottega: Share ThreadSearchModal (including pending drafts and unsent tasks) across Android and iOS split sidebars.
  const searchModal = searchOpen ? (
    <ThreadSearchModal
      query={props.searchQuery}
      matchedQuery={threadSearch.query}
      scope={formatThreadSearchScope(activeEnvironmentLabel, selectedProjectScope?.title, {
        allEnvironments: gt`All environments`,
        allProjects: gt`All projects`,
      })}
      pending={threadSearch.isPending}
      failed={threadSearch.failed}
      results={buildThreadSearchResults({
        items: threadListItems,
        projectByKey,
        projectIconFallbacksByKey,
        threadSearchMatchByKey,
        contentOnlyThreadKeys,
      })}
      onQuery={props.onSearchQueryChange}
      onClose={closeSearch}
      onOpen={(result, atMessage) => {
        if (result.kind === "pending") {
          props.onOpenPendingTask(result.pendingTask);
          return;
        }
        const messageId = atMessage ? result.message?.messageId : undefined;
        if (messageId) {
          requestThreadMessageJump(
            scopedThreadKey(result.thread.environmentId, result.thread.id),
            messageId,
          );
        }
        onSelectThread(result.thread);
      }}
    />
  ) : null;

  if (Platform.OS === "ios") {
    return (
      <>
        {header}
        {/* bottega: Measure fallback iOS split-column bounds while keeping bindContainer wired. */}
        <View ref={(node) => iosPinnedPull.bindHost(node)} className="flex-1">
          {/* bottega: Keep the fallback sidebar aligned with the moving Pinned header. */}
          <IosPinnedPullHost
            contentAnimatedStyle={iosPinnedPull.contentAnimatedStyle}
            overlay={iosPinnedPull.overlay}
          >
            <SwipeableScrollGateProvider enabled={swipeEnabled}>
              <GestureDetector gesture={sidebarScrollGesture}>
                <AnimatedLegendList
                  // bottega: Show device-local usage controls at the end of the sidebar.
                  ListFooterComponent={SidebarUsageFooter}
                  ref={listRef}
                  // bottega: Keep vertical overscroll enabled so short fallback iOS sidebar lists can pull down into Pinned.
                  renderScrollComponent={renderIosPinnedSidebarScrollView}
                  itemLayoutAnimation={THREAD_LIST_ROW_LAYOUT}
                  data={listItems}
                  drawDistance={500}
                  estimatedItemSize={64}
                  maintainVisibleContentPosition={maintainVisibleContentPosition}
                  extraData={listExtraData}
                  getItemType={(item) => item.type}
                  itemsAreEqual={sidebarItemsAreEqual}
                  keyExtractor={(item) => item.key}
                  renderItem={renderListItem}
                  automaticallyAdjustsScrollIndicatorInsets
                  // The column lays the list under its bar, glass or solid; UIKit insets it past both.
                  contentInsetAdjustmentBehavior="automatic"
                  contentContainerStyle={[
                    styles.threadListContent,
                    {
                      paddingBottom: Math.max(insets.bottom, 16) + 16,
                      paddingTop: 6,
                    },
                  ]}
                  keyboardDismissMode="on-drag"
                  keyboardShouldPersistTaps="handled"
                  // bottega: Compose pull-down overscroll handlers with the swipeable scroll gate.
                  {...iosPinnedPull.scrollHandlers}
                  recycleItems
                  scrollEventThrottle={16}
                  showsVerticalScrollIndicator={false}
                  style={styles.threadList}
                  ListEmptyComponent={listEmpty}
                />
              </GestureDetector>
            </SwipeableScrollGateProvider>
          </IosPinnedPullHost>
          <ThreadUndoNotice visible={props.visible} onOpenThread={props.onOpenThread} />
        </View>
        {iosFilterOpen ? (
          <ThreadFilterSheet filter={threadFilter} onClose={() => setIosFilterOpen(false)} />
        ) : null}
        {searchModal}
      </>
    );
  }

  // bottega: Host the Android thread list inside BlurTargetView for the frosted-glass bottom dock.
  return (
    <AndroidHomeDockHost
      testID="thread-navigation-sidebar"
      // bottega: Match Android phone canvas ("bg-screen") vs split sidebar ("bg-drawer") to row backgrounds.
      className={pane === "sidebar" ? "bg-drawer" : "bg-screen"}
      dock={
        // bottega: Hide the floating bottom dock while the real Android Threads header is parked at the bottom of the Pinned second floor.
        androidPinnedPull.open ? null : (
          <ThreadHomeActions
            bottom={insets.bottom}
            canCompose={catalogState.hasReadyEnvironment}
            onNewThread={props.onStartNewTask}
            onSettings={props.onOpenSettings}
          />
        )
      }
      overlay={
        <>
          {searchModal}
          <ThreadUndoNotice visible={props.visible} onOpenThread={props.onOpenThread} />
        </>
      }
    >
      {/* bottega: Pull down the real Android Threads header and list into the Variant A Pinned second floor. */}
      <AndroidPinnedPullSurface controller={androidPinnedPull}>
        {/* bottega: Match inner container background to phone ("bg-screen") vs split sidebar ("bg-drawer"). */}
        <View className={pane === "sidebar" ? "flex-1 bg-drawer" : "flex-1 bg-screen"}>
          <AndroidThreadHomeHeader
            filter={threadFilter}
            onSearch={openSearch}
            onOpenEnvironments={props.onOpenEnvironmentSettings}
          />
          <View ref={bindContainer} className="flex-1">
            {listItems.length === 0 ? (
              <View className="flex-1 items-center justify-center">{listEmpty}</View>
            ) : (
              <SwipeableScrollGateProvider enabled={swipeEnabled}>
                <GestureDetector gesture={sidebarScrollGesture}>
                  {/* oxlint-disable-next-line t3code/require-registered-list-scroll -- The Android sidebar has no native header to register with. */}
                  <AnimatedLegendList
                    // bottega: Show device-local usage controls at the end of the sidebar.
                    ListFooterComponent={SidebarUsageFooter}
                    ref={listRef}
                    itemLayoutAnimation={THREAD_LIST_ROW_LAYOUT}
                    data={listItems}
                    drawDistance={500}
                    estimatedItemSize={54}
                    maintainVisibleContentPosition={maintainVisibleContentPosition}
                    extraData={listExtraData}
                    getItemType={(item) => item.type}
                    itemsAreEqual={sidebarItemsAreEqual}
                    keyExtractor={(item) => item.key}
                    renderItem={renderListItem}
                    contentContainerStyle={{
                      paddingBottom: insets.bottom + THREAD_HOME_ACTIONS_HEIGHT,
                      paddingTop: 4,
                    }}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    // bottega: Track Android list top-of-scroll state alongside the swipeable scroll gate.
                    {...androidPinnedPull.scrollHandlers}
                    recycleItems
                    scrollEventThrottle={16}
                    showsVerticalScrollIndicator={false}
                    style={styles.threadList}
                    ListEmptyComponent={listEmpty}
                  />
                </GestureDetector>
              </SwipeableScrollGateProvider>
            )}
          </View>
        </View>
      </AndroidPinnedPullSurface>
    </AndroidHomeDockHost>
  );
}

const styles = StyleSheet.create({
  threadList: {
    flex: 1,
  },
  threadListContent: {
    paddingHorizontal: 8,
  },
});

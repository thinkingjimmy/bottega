/**
 * [INPUT]: Workspace projects, thread records, filters, and list actions.
 * [OUTPUT]: The virtualized conversation list and its empty and search states.
 * [POS]: Renders the primary mobile thread list under the workspace chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  createListedThreadGroupsCache,
  createThreadGroupDestinationsCache,
} from "@t3tools/client-runtime/state/thread-groups";
import { threadGroupHeadingPermissions } from "../threads/threadList";
import type { ThreadGroupHeadingActions } from "../threads/threadGroupActions";
import { useGT, useMessages } from "gt-react-native";

import { useContentTopInset } from "../../components/ui/useBarInset";
import { usePaneRole } from "../../components/ui/Pane";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useActiveNewTask } from "../../state/active-new-task";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import type { ThreadMoveDestination } from "../threads/threadOrder";
import type { LegendListRef, LegendListState } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { THREAD_LIST_ROW_LAYOUT } from "../threads/threadListAnimations";
import {
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { threadSearchMatchKey } from "@t3tools/client-runtime/state/thread-search";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { useAtomValue } from "@effect/atom-react";
import {
  useMemo,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  Platform,
  ScrollView,
  useWindowDimensions,
  View,
  type ScrollViewProps,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { NativeScrollViewMarker as ScrollViewMarker } from "../../native/NativeScrollViewMarker";
import { GestureDetector, useNativeGesture } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cn } from "../../lib/cn";
import { EmptyState } from "../../components/ui/EmptyState";
import { FloatingActionButton } from "../../components/ui/FloatingActionButton";
import type { WorkspaceEnvironment, WorkspaceState } from "../../state/workspaceModel";
import { useSavedEnvironmentLabels } from "../../state/use-remote-environment-registry";
import { scopedProjectKey, scopedThreadKey } from "../../lib/scopedEntities";
import { NativePrimaryColumnContext } from "../../native/v5-workspace-context";
import {
  useNativeColumnLayoutMetrics,
  useNativeLayoutMetrics,
} from "../../native/native-layout-metrics";
import { useWorkspaceListEmptyTopInset } from "../layout/workspace/workspace-list-insets";
import { useNativeWorkspaceColumnsSupported } from "../../native/NativeWorkspaceColumns";
import { requestThreadMessageJump } from "@t3tools/client-runtime/thread-message-jump";
import { useThreadListSearchMatches } from "../threads/useThreadListSearchMatches";
import { useThreadList, useThreadListSnoozePresets } from "../threads/useThreadList";
// bottega: The list footer reflects this device's usage display preference.
import { SidebarUsageFooter } from "../apps/workspace/SidebarUsageFooter";
import { useSidebarRowThreadKey } from "../threads/useSidebarRowThreadKey";
import { useThreadListNow } from "../threads/use-thread-list-now";
import { useSearchScrollRestoration } from "../layout/workspace/useSearchScrollRestoration";
import { ThreadJumpHintBadge } from "../keyboard/ThreadJumpHintBadge";
import { useThreadJumpShortcuts } from "../keyboard/threadKeyboardShortcuts";
import { usePendingThreadOrder } from "../../state/thread-order";
import { threadListEnvironmentsAtom } from "../../state/presentation";
// bottega: Read environment availability from an isolated Bottega atom so presentation.ts stays untouched.
import { environmentAvailabilityByIdAtom } from "../apps/workspace/environmentAvailabilityAtom";
import { threadRowPermissionsAtom } from "../../state/thread-row-permissions-atom";
import { DEFAULT_THREAD_ROW_PERMISSIONS } from "../../state/thread-row-permissions";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import { useQueuedThreadKeys } from "../../state/use-thread-outbox";
import { showMoreOlderSettled } from "../../state/olderSettledShelf";
import {
  ThreadListGroupHeader,
  ThreadListPendingRow,
  ThreadListRow,
  ThreadListSettledShelfHeader,
  ThreadListShowMoreRow,
  ThreadListSnoozedShelfHeader,
  ThreadListWorkingShelfHeader,
} from "../threads/thread-list-items";
// bottega: Import Route C collapsible Pinned and static Inbox section headers.
import {
  ThreadListInboxShelfHeader,
  ThreadListPinnedShelfHeader,
} from "../apps/workspace/ThreadListRouteCViews";
import { useThreadRowProviderInstanceResolver } from "../threads/thread-provider-instance";
import { useOpenThreadPullRequests } from "../threads/use-open-thread-pull-requests";
import type { ThreadPrPresentation } from "../../state/thread-pr-presentation";
import {
  threadListListItemsAreEqual,
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
  type ThreadListListItem,
} from "../threads/threadList";
import { useThreadListScrollAnchor } from "../threads/thread-list-scroll-anchor";
import { useThreadListShelfPreferences } from "../threads/use-thread-list-shelf-preferences";
import { ProjectFolderRow } from "../apps/workspace/ProjectFolderRow";
// bottega: Render single-row non-splitting mobile group workspaces on Home.
import { MobileThreadGroupRow } from "../apps/workspace/MobileThreadGroupRow";
// bottega: Read customized thread swipe preferences for Home rows.
import { useThreadSwipes } from "../apps/settings/useThreadSwipes";
import { isSelectedPendingTask } from "../apps/workspace/projectFolderRows";
// bottega: Share project folder '+' target lookup and press handling across mobile lists.
import { useProjectFolderHeader } from "../apps/workspace/useProjectFolderHeader";
import type { HomeListFilterMenuEnvironment } from "./home-list-filter-menu";
import {
  findHomeProjectScope,
  homeProjectDisplayNamesByKey,
  homeProjectIconFallbacksByKey,
  type HomeProjectScope,
} from "./homeThreadList";
import { createSwipeRowActivation } from "./swipe-row-activation";
import { SwipeableScrollGateProvider, useSwipeableScrollGate } from "./thread-swipe-actions";
import { useFabScroll } from "./FabScrollContext";
import { holdLaunchSplashForHomeRows, settleLaunchSplashHomeRows } from "./home-launch-splash";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { deriveHomeEmptyState } from "./home-empty-state";
// bottega: Identify each conversation's computer even in a single-environment iOS workspace.
import { threadRowEnvironmentLabel } from "../apps/workspace/threadRowEnvironmentLabel";
// bottega: Keep split sidebars from inheriting full-window centering padding before column layout settles.
import { resolveHomeListGutter } from "../apps/workspace/homeListGutter";
// bottega: Enable Threads pull-down Pinned second floor on iOS phones and split sidebars.
import type { PinnedHeaderFilterState } from "../apps/space/pinnedFloor.logic";
import { IosPinnedPullHost, useIosThreadsPinnedPull } from "../apps/space/useIosThreadsPinnedPull";

interface HomeScreenProps {
  /** Whether this list is the one on screen; see `useHomeRouteVisible`. */
  readonly visible: boolean;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
  readonly catalogState: WorkspaceState;
  readonly environments: ReadonlyArray<
    HomeListFilterMenuEnvironment & Pick<WorkspaceEnvironment, "connectionState">
  >;
  readonly searchQuery: string;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly selectedProjectKey: string | null;
  // bottega: Real header filter visibility and badge mirrored in the Pinned second floor transition.
  readonly pinnedHeaderFilter?: PinnedHeaderFilterState;
  readonly projectScopes: readonly HomeProjectScope[];
  readonly onSearchQueryChange: (query: string) => void;
  readonly onAddConnection: () => void;
  readonly onOpenSettings: () => void;
  readonly onStartNewTask: () => void;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onArchiveThread: (thread: EnvironmentThreadShell) => void;
  readonly onDeleteThread: (thread: EnvironmentThreadShell) => void;
  readonly onSettleThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onSnoozeThread: (
    thread: EnvironmentThreadShell,
    snoozedUntil: string,
    // bottega: The picker may attach one private letter.
    snoozeNote?: string,
  ) => Promise<boolean>;
  readonly onUnsnoozeThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnsettleThread: (thread: EnvironmentThreadShell) => void;
  readonly onPinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onUnpinThread: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onSetThreadAutoSettle: (
    thread: EnvironmentThreadShell,
    enabled: boolean,
  ) => Promise<boolean>;
  readonly onMoveThread: (
    thread: EnvironmentThreadShell,
    direction: ThreadMoveDestination,
  ) => Promise<boolean>;
  readonly onRenameThread: (thread: EnvironmentThreadShell) => void;
  readonly onRegenerateThreadTitle: (thread: EnvironmentThreadShell) => Promise<boolean>;
  readonly onSelectPendingTask: (pendingTask: PendingNewTask) => void;
  readonly onDeletePendingTask: (pendingTask: PendingNewTask) => void;
  readonly onNewThreadOnBranch: (thread: EnvironmentThreadShell) => void;
  readonly onNewThreadInProject: (project: EnvironmentProject) => void;
  // bottega: Optional group-scoped thread creation handler for single-row group menus.
  readonly onNewThreadInGroup?: (project: EnvironmentProject, group: ThreadGroup) => void;
}

const ESTIMATED_THREAD_LIST_ROW_HEIGHT = 72;
// Rows away from the viewport skip their swipe actions (see
// swipe-row-activation), so render further ahead: a fast fling then reaches
// rows that are already built instead of rows still being rebuilt.
const THREAD_LIST_DRAW_DISTANCE = 1_000;

interface ListScrollTarget {
  readonly index: number;
  readonly viewOffset: number;
}

const ANDROID_LIST_TOP_SPACER_HEIGHT = 16;

/** The row at the top of the list and how far it sits from the viewport's top edge. */
function createListScrollAnchor() {
  let anchor: { readonly key: string; readonly viewOffset: number } | null = null;
  return {
    record: (state: LegendListState | undefined) => {
      const row = state?.data[state.start] as { readonly key: string } | undefined;
      if (!state || !row) return;
      // Row positions exclude the list header (the spacer below); the scroll offset includes it.
      const top = state.positionAtIndex(state.start) + ANDROID_LIST_TOP_SPACER_HEIGHT;
      anchor = { key: row.key, viewOffset: top - state.scroll };
    },
    resolve: (rows: ReadonlyArray<{ readonly key: string }>): ListScrollTarget | undefined => {
      if (!anchor) return undefined;
      const key = anchor.key;
      const index = rows.findIndex((row) => row.key === key);
      return index < 0 ? undefined : { index, viewOffset: anchor.viewOffset };
    },
  };
}

function HomeTopContentSpacer() {
  return <View style={{ height: ANDROID_LIST_TOP_SPACER_HEIGHT }} />;
}

function HomeScrollView(props: ComponentProps<typeof ScrollView>) {
  const primaryColumn = use(NativePrimaryColumnContext);
  const sidebarSurface = usePaneRole() === "sidebar" && primaryColumn !== null;
  if (Platform.OS !== "ios") return <ScrollView {...props} />;

  // Register the scroll view explicitly; layout and header siblings hide it from UIKit.
  return (
    <ScrollViewMarker style={{ flex: 1 }}>
      <ScrollView
        {...props}
        // bottega: Always allow vertical pull-down overscroll on iOS Threads (phone and split sidebar) so the Pinned second floor opens even with few threads.
        alwaysBounceVertical
        // UIKit's scroll-edge material needs the scroll view's own surface color.
        className={cn(props.className, sidebarSurface ? "bg-drawer" : "bg-screen")}
      />
    </ScrollViewMarker>
  );
}

function renderHomeScrollView(props: ScrollViewProps) {
  // The list passes its content and ref in these props; keep the marker inside the real ScrollView.
  return <HomeScrollView {...props} />;
}

export function HomeScreen(props: HomeScreenProps) {
  const gt = useGT();
  // bottega: Subscribe Home rows to customized thread swipe preferences.
  const threadSwipes = useThreadSwipes();
  const m = useMessages();
  const usesNativeWorkspaceColumns = useNativeWorkspaceColumnsSupported();
  const workspace = useWorkspaceTabControls();
  const threadsTab = useWorkspaceTabsSelector((state) => state.tabs.threads);
  const [initialScrollOffset] = useState(() => workspace?.getScrollOffset("threads") ?? 0);
  const [scrollAnchor] = useState(createListScrollAnchor);
  const primaryColumn = use(NativePrimaryColumnContext);
  const sidebarSurface = usePaneRole() === "sidebar" && primaryColumn !== null;
  const contentBackground = sidebarSurface ? "bg-drawer" : "bg-screen";
  const containerClassName = cn(
    "flex-1",
    Platform.OS === "android" ? "bg-header" : contentBackground,
  );
  const columnMetrics = useNativeColumnLayoutMetrics();
  const activeNewTask = useActiveNewTask();
  const sidebarRowThreadKey = useSidebarRowThreadKey(primaryColumn?.selectedThreadKey ?? null);
  const selectedThreadKey = activeNewTask ? null : sidebarRowThreadKey;
  const fullSwipeWidth = primaryColumn && columnMetrics ? columnMetrics.width - 16 : undefined;
  const queuedThreadKeys = useQueuedThreadKeys();
  const openSwipeableRef = useRef<SwipeableMethods | null>(null);
  const homeScrollGesture = useNativeGesture();
  const insets = useSafeAreaInsets();
  const contentTopInset = useContentTopInset();
  const emptyTopInset = useWorkspaceListEmptyTopInset();
  const { fabClearance } = useAndroidControlSizing();
  const screenMetrics = useNativeLayoutMetrics();
  const contentSideInsets = usesNativeWorkspaceColumns
    ? (columnMetrics ?? screenMetrics)?.safeArea
    : undefined;
  // Wide lists use the same reading width as the detail pane.
  const { width: windowWidth } = useWindowDimensions();
  // bottega: Keep split sidebars free of full-window padding so LegendList tracks divider resizes.
  const listGutter = resolveHomeListGutter({
    sidebarSurface,
    hasNativePrimaryColumn: primaryColumn !== null,
    columnWidth: columnMetrics?.width,
    windowWidth,
  });
  const iosBottomClearance = Math.max(
    columnMetrics?.safeArea.bottom ?? insets.bottom,
    24,
    workspace?.bottomClearance ?? 0,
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

  const handleScrollBeginDrag = () => {
    openSwipeableRef.current?.close();
  };
  const openThreadPullRequests = useOpenThreadPullRequests();
  const handleOpenThreadPullRequests = (
    thread: EnvironmentThreadShell,
    pr: ThreadPrPresentation,
  ) => {
    openSwipeableRef.current?.close();
    openThreadPullRequests(thread, pr);
  };
  const onFabScroll = useFabScroll();
  const listRef = useRef<LegendListRef>(null);
  const searchMode = threadsTab?.searchMode;
  const restoredOffset = threadsTab?.scrollOffset;
  useSearchScrollRestoration(searchMode, () => {
    if (restoredOffset === undefined) return;
    void listRef.current?.scrollToOffset({
      offset: restoredOffset - contentTopInset,
      animated: false,
    });
  });
  const swipeRowActivation = createSwipeRowActivation();
  const activateVisibleRows = (rows: ReadonlyArray<ThreadListListItem>) => {
    const state = listRef.current?.getState();
    if (state === undefined || !(state.end >= 0)) return;
    swipeRowActivation.activate(
      rows.slice(Math.max(0, state.start - 2), state.end + 3).map((row) => row.key),
    );
  };
  // Status-bar, accessibility and programmatic scrolls bypass the gate; activate visible rows after settling.
  const activationTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the row activation timer on unmount
  useEffect(() => () => clearTimeout(activationTimerRef.current), []);
  const hasSearchQuery = props.searchQuery.trim().length > 0;
  const handleListScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    onFabScroll?.(event);
    // A shrinking result list clamps the offset; keep the pre-search position for the list's remount.
    if (!hasSearchQuery) {
      workspace?.recordScrollOffset(
        "threads",
        Math.max(0, event.nativeEvent.contentOffset.y + contentTopInset),
      );
      if (Platform.OS === "android") scrollAnchor.record(listRef.current?.getState());
    }
    clearTimeout(activationTimerRef.current);
    activationTimerRef.current = setTimeout(
      () => activateVisibleRows(listRef.current?.getState().data ?? []),
      200,
    );
  };
  const trackListTouches = (event: GestureResponderEvent, started: boolean) => {
    const { changedTouches, touches } = event.nativeEvent;
    swipeRowActivation.trackTouches(
      started ? changedTouches.map((touch) => String(touch.identifier)) : [],
      touches.map((touch) => String(touch.identifier)),
    );
  };
  const { swipeEnabled, scrollGateHandlers } = useSwipeableScrollGate({
    onScroll: handleListScroll,
    onScrollBeginDrag: handleScrollBeginDrag,
  });
  // bottega: Track iOS pull-down overscroll from the top of Threads (compact phone and split sidebar) to open the Variant A Pinned floor.
  const pinnedPull = useIosThreadsPinnedPull({
    enabled: !hasSearchQuery,
    contentTopInset,
    visible: props.visible,
    headerFilter: props.pinnedHeaderFilter ?? { hasChoices: false, activeCount: 0 },
    columnWidth: columnMetrics?.width,
    inSidebar: sidebarSurface,
    scrollGateHandlers,
  });

  // bottega: Reuse the same logical projects as the workspace filter.
  const { projectScopes } = props;
  const projectIconFallbacksByKey = homeProjectIconFallbacksByKey(projectScopes);
  const projectByKey = (() => {
    const map = new Map<string, EnvironmentProject>();
    for (const project of props.projects) {
      map.set(scopedProjectKey(project.environmentId, project.id), project);
    }
    return map;
  })();

  const projectScopeKey = props.selectedProjectKey;
  // An archived project's filter reads as all projects, matching the filter menu.
  const scopedProjectGroup = findHomeProjectScope(
    pickableProjectGroups(projectScopes),
    projectScopeKey,
  );
  const projectDisplayNameByKey = useMemo(
    () => homeProjectDisplayNamesByKey(props.projects, projectScopes),
    [props.projects, projectScopes],
  );
  const environmentLabelsById = useSavedEnvironmentLabels();
  const {
    search: threadSearch,
    searchMatches: threadSearchMatchByKey,
    projectTitleByKey: searchProjectTitleByKey,
    environmentLabelById: searchEnvironmentLabelById,
  } = useThreadListSearchMatches({
    threads: props.threads,
    projects: props.projects,
    environmentLabelsById,
    environmentIds: searchEnvironmentIds,
    projectRefs: scopedProjectGroup?.projectRefs ?? null,
    query: props.searchQuery,
    selectedThreadKey,
  });
  const handleSettleThread = props.onSettleThread;
  const handleSnoozeThread = props.onSnoozeThread;
  const handleUnsnoozeThread = props.onUnsnoozeThread;
  const handlePinThread = props.onPinThread;
  const handleMoveThread = props.onMoveThread;
  const handleUnpinThread = props.onUnpinThread;
  const handleSetThreadAutoSettle = props.onSetThreadAutoSettle;
  const handleRegenerateThreadTitle = props.onRegenerateThreadTitle;
  const handleRenameThread = props.onRenameThread;
  const handleDeleteThread = props.onDeleteThread;
  const handleUnsettleThread = props.onUnsettleThread;
  const [settledVisibleCount, setSettledVisibleCount] = useState(THREAD_LIST_SETTLED_INITIAL_COUNT);
  const settledResetKey = `${props.selectedEnvironmentId ?? "all"}:${projectScopeKey ?? "all"}:${props.searchQuery.trim()}`;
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
  const listedThreadGroups = readListedThreadGroups(props.threads);
  const now = useThreadListNow(props.threads);
  // bottega: Track connecting/offline environments reactively for Home thread rows and list recycling.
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
    threads: props.threads,
    projectLabel: (projectRef) => {
      const key = scopedProjectKey(projectRef.environmentId, projectRef.projectId);
      const project = projectByKey.get(key);
      return project &&
        project.archivedAt == null &&
        props.environments.some(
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
    threads: props.threads,
    pendingTasks: props.pendingTasks,
    environmentId: props.selectedEnvironmentId,
    projectRefs: scopedProjectGroup === null ? null : scopedProjectGroup.projectRefs,
    folderScopes: projectFoldersEnabled ? projectScopes : null,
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
  // Called as `props.onSelectThread(...)`, the compiler would cache this handler on the whole
  // props object, which is new on every render of Home's parent.
  const { onSelectThread, onNewThreadInProject, onNewThreadInGroup } = props;
  // bottega: Close any open swipe row and route group-scoped thread creation through the workspace handler.
  const handleNewThreadInGroup = (project: EnvironmentProject, group: ThreadGroup) => {
    openSwipeableRef.current?.close();
    if (onNewThreadInGroup) onNewThreadInGroup(project, group);
    else onNewThreadInProject(project);
  };
  // bottega: Resolve folder '+' targets from the active draft or open thread's own checkout.
  const projectFolderHeader = useProjectFolderHeader({
    enabled: projectFoldersEnabled,
    openThreadKey: primaryColumn?.selectedThreadKey ?? null,
    activeNewTask,
    pendingTasks: props.pendingTasks,
    rowPermissionsByEnvironmentId,
    onNewThreadInProject,
    onBeforeNewThread: () => openSwipeableRef.current?.close(),
  });
  // A row listed for a message match opens the thread at that message, by
  // tap or by shortcut.
  const selectThread = (thread: EnvironmentThreadShell) => {
    const key = threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id });
    const messageId = contentOnlyThreadKeys.has(key)
      ? threadSearchMatchByKey.get(key)?.messageId
      : undefined;
    if (messageId) {
      requestThreadMessageJump(scopedThreadKey(thread.environmentId, thread.id), messageId);
    }
    onSelectThread(thread);
  };
  const { bindContainer, maintainVisibleContentPosition } = useThreadListScrollAnchor(
    threadListItems,
    props.visible &&
      !hasSearchQuery &&
      (searchMode === undefined || searchMode === "resting") &&
      pendingOrder === null &&
      activeNewTask === null &&
      shelfPreferencesLoaded,
    props.selectedEnvironmentId,
    scopedProjectGroup?.key ?? null,
    () => listRef.current?.getState(),
  );
  const jumpHintByKey = useThreadJumpShortcuts(
    threadListItems,
    props.visible,
    selectThread,
    props.onSelectPendingTask,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the list's visible range after commit to enable swipe gestures on those rows
  useEffect(() => {
    if (swipeEnabled) activateVisibleRows(threadListItems);
  }, [activateVisibleRows, swipeEnabled, threadListItems]);

  // bottega: Track list index so first-section headers omit top whitespace gap.
  const renderItem = ({
    item,
    index,
  }: {
    readonly item: ThreadListListItem;
    readonly index: number;
  }) => {
    // Pending rows place their own hint, below the section divider they may start with.
    const jumpHint = item.type === "pending" ? undefined : jumpHintByKey?.get(item.key);
    // Always a fragment, so the hint coming and going never remounts the row under it.
    return (
      <>
        {renderRow(item, index)}
        {jumpHint ? <ThreadJumpHintBadge label={jumpHint} /> : null}
      </>
    );
  };
  const renderRow = (item: ThreadListListItem, index: number) => {
    // bottega: Omit top section spacing on the very first list header.
    const first = index === 0;
    // bottega: Collapsible Pinned and static Inbox section headers for Route C.
    if (item.type === "pinned-shelf") {
      return (
        <ThreadListPinnedShelfHeader
          pane={sidebarSurface ? "sidebar" : "screen"}
          first={first}
          count={item.count}
          disabled={item.disabled}
          expanded={item.expanded}
          onToggle={togglePinnedShelf}
        />
      );
    }
    if (item.type === "inbox-shelf") {
      return (
        <ThreadListInboxShelfHeader pane={sidebarSurface ? "sidebar" : "screen"} first={first} />
      );
    }
    // bottega: Folder headers and their children share the virtualized thread list.
    if (item.type === "project-folder") {
      return (
        <ProjectFolderRow
          folder={item}
          pane={sidebarSurface ? "sidebar" : "screen"}
          first={first}
          targetProject={projectFolderHeader.resolveTargetProject(item.scope)}
          onNewThreadInProject={projectFolderHeader.onNewThreadInProject}
        />
      );
    }
    if (item.type === "pending") {
      const pendingScopeKey = scopedProjectKey(
        item.pendingTask.environmentId,
        item.pendingTask.projectId,
      );
      return (
        <ThreadListPendingRow
          pane={sidebarSurface ? "sidebar" : "screen"}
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
          // bottega: Pass host availability into pending/draft rows.
          environmentAvailability={environmentAvailabilityById.get(item.pendingTask.environmentId)}
          showPendingDivider={item.showPendingDivider}
          jumpHint={jumpHintByKey?.get(item.key)}
          showTrailingDivider={item.showTrailingDivider}
          onSelectPendingTask={props.onSelectPendingTask}
          onDeletePendingTask={props.onDeletePendingTask}
          fullSwipeWidth={fullSwipeWidth}
          onSwipeableClose={handleSwipeableClose}
          onSwipeableWillOpen={handleSwipeableWillOpen}
          simultaneousSwipeGesture={homeScrollGesture}
          activationKey={item.key}
        />
      );
    }
    if (item.type === "group") {
      // bottega: Render single-row non-splitting mobile group workspaces when mobileGroup metadata is present.
      if (item.mobileGroup) {
        const anchorEnvironmentId = item.mobileGroup.anchorThread.environmentId;
        return (
          <MobileThreadGroupRow
            groupItem={item.mobileGroup}
            inProjectFolder={item.inProjectFolder}
            pane={sidebarSurface ? "sidebar" : "screen"}
            hidePinGlyph={!hasSearchQuery}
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
            fullSwipeWidth={fullSwipeWidth}
            activationKey={item.key}
            simultaneousSwipeGesture={homeScrollGesture}
            onSwipeableClose={handleSwipeableClose}
            onSwipeableWillOpen={handleSwipeableWillOpen}
            onSelectThread={selectThread}
            onNewThreadInGroup={handleNewThreadInGroup}
            onSettleThread={handleSettleThread}
            onUnsettleThread={handleUnsettleThread}
            onSnoozeThread={handleSnoozeThread}
            onUnsnoozeThread={handleUnsnoozeThread}
            onPinThread={handlePinThread}
            onUnpinThread={handleUnpinThread}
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
              pinThreads: (targets) =>
                Promise.all(targets.map((target) => handlePinThread(target))),
              unpinThreads: (targets) =>
                Promise.all(targets.map((target) => handleUnpinThread(target))),
              settleThreads: (targets) =>
                Promise.all(targets.map((target) => handleSettleThread(target))),
              unsettleThreads: (targets) =>
                Promise.all(targets.map((target) => handleUnsettleThread(target))),
              snoozeThreads: (targets, snoozedUntil, snoozeNote) =>
                Promise.all(
                  targets.map((target) => handleSnoozeThread(target, snoozedUntil, snoozeNote)),
                ),
              unsnoozeThreads: (targets) =>
                Promise.all(targets.map((target) => handleUnsnoozeThread(target))),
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
          pane={sidebarSurface ? "sidebar" : "screen"}
        />
      );
    }
    if (item.type === "working-shelf") {
      return (
        // bottega: Pass the pane role so sidebar shelf headers align with sidebar rows.
        <ThreadListWorkingShelfHeader
          pane={sidebarSurface ? "sidebar" : "screen"}
          first={first}
          count={item.count}
          disabled={item.disabled}
          expanded={item.expanded}
          onToggle={toggleWorkingShelf}
        />
      );
    }
    if (item.type === "snoozed-shelf") {
      return (
        // bottega: Pass the pane role so sidebar shelf headers align with sidebar rows.
        <ThreadListSnoozedShelfHeader
          pane={sidebarSurface ? "sidebar" : "screen"}
          first={first}
          count={item.count}
          disabled={item.disabled}
          expanded={item.expanded}
          onToggle={toggleSnoozedShelf}
        />
      );
    }
    if (item.type === "settled-shelf") {
      return (
        // bottega: Pass the pane role so sidebar shelf headers align with sidebar rows.
        <ThreadListSettledShelfHeader
          pane={sidebarSurface ? "sidebar" : "screen"}
          first={first}
          count={item.count}
          disabled={item.disabled}
          expanded={item.expanded}
          onToggle={toggleSettledShelf}
        />
      );
    }
    const thread = item.item.thread;
    const searchMatchKey = threadSearchMatchKey({
      environmentId: thread.environmentId,
      threadId: thread.id,
    });
    // Only rows listed for their messages show one and open at it.
    const searchMatch = contentOnlyThreadKeys.has(searchMatchKey)
      ? threadSearchMatchByKey.get(searchMatchKey)
      : undefined;
    const rowPermissions =
      rowPermissionsByEnvironmentId.get(thread.environmentId) ?? DEFAULT_THREAD_ROW_PERMISSIONS;
    return (
      <ThreadListRow
        // bottega: Pass customized swipe actions from Appearance preferences.
        threadSwipes={threadSwipes}
        pane={sidebarSurface ? "sidebar" : "screen"}
        // bottega: Hide redundant pin glyphs under the Pinned header and pass single-host hint for compact Route C rows.
        hidePinGlyph={!hasSearchQuery}
        singleEnvironment={environmentLabelsById.size <= 1}
        selected={scopedThreadKey(thread.environmentId, thread.id) === selectedThreadKey}
        fullSwipeWidth={fullSwipeWidth}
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
        showTrailingDivider={item.showTrailingDivider}
        project={projectByKey.get(scopedProjectKey(thread.environmentId, thread.projectId)) ?? null}
        projectDisplayName={
          projectDisplayNameByKey.get(scopedProjectKey(thread.environmentId, thread.projectId)) ??
          null
        }
        projectIconFallbacks={projectIconFallbacksByKey.get(
          scopedProjectKey(thread.environmentId, thread.projectId),
        )}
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
        // bottega: Pass host availability into Home thread rows.
        environmentAvailability={environmentAvailabilityById.get(thread.environmentId)}
        searchMatch={searchMatch}
        // Only rows that show the query get it, so a new one does not render the others.
        searchQuery={searchMatch ? threadSearch.query : ""}
        onSelectThread={selectThread}
        onOpenThreadPullRequests={handleOpenThreadPullRequests}
        onDeleteThread={handleDeleteThread}
        onArchiveThread={props.onArchiveThread}
        onRenameThread={handleRenameThread}
        onRegenerateThreadTitle={handleRegenerateThreadTitle}
        titleRegenerationSupported={titleRegenerationEnvironmentIds.has(thread.environmentId)}
        canOperateThread={rowPermissions.canOperateThread}
        triageOnly={rowPermissions.triageOnly}
        canShareWithGuest={rowPermissions.canShareWithGuest}
        canMoveThreads={rowPermissions.canMoveThreads}
        settlementSupported={settlementEnvironmentIds.has(thread.environmentId)}
        onSettleThread={handleSettleThread}
        snoozeSupported={snoozeEnvironmentIds.has(thread.environmentId)}
        snoozePresets={snoozePresetsByEnvironmentId.get(thread.environmentId)}
        pinningSupported={pinningEnvironmentIds.has(thread.environmentId)}
        autoSettleOptOutSupported={autoSettleOptOutEnvironmentIds.has(thread.environmentId)}
        reorderSupported={item.reorderSupported}
        canMoveUp={item.canMoveUp}
        canMoveDown={item.canMoveDown}
        onSnoozeThread={handleSnoozeThread}
        onUnsnoozeThread={handleUnsnoozeThread}
        onUnsettleThread={handleUnsettleThread}
        onPinThread={handlePinThread}
        onUnpinThread={handleUnpinThread}
        onSetThreadAutoSettle={handleSetThreadAutoSettle}
        onMoveThread={handleMoveThread}
        onSwipeableClose={handleSwipeableClose}
        onSwipeableWillOpen={handleSwipeableWillOpen}
        simultaneousSwipeGesture={homeScrollGesture}
        activationKey={item.key}
      />
    );
  };
  const keyExtractor = (item: ThreadListListItem) => item.key;

  // extraData changes invalidate every visible row; keep reorder support on items and the snooze minute in rows to limit updates.
  const extraData = {
    jumpHintByKey,
    listedThreadGroups,
    snoozeMenuLocale,
    activeNewTask,
    projectByKey,
    projectIconFallbacksByKey,
    projectDisplayNameByKey,
    providersByEnvironmentId,
    machineByEnvironmentId,
    settlementEnvironmentIds,
    snoozeEnvironmentIds,
    pinningEnvironmentIds,
    autoSettleOptOutEnvironmentIds,
    titleRegenerationEnvironmentIds,
    snoozePresetsByEnvironmentId,
    // bottega: Re-render visible rows when a computer's connection availability changes.
    environmentAvailabilityById,
    rowPermissionsByEnvironmentId,
    environmentLabelsById,
    // bottega: Refresh cached single-computer labels when the template changes.
    hasTemplate,
    searchQuery: props.searchQuery,
    selectedThreadKey,
    // bottega: Refresh folder `+` targets when the active thread or draft changes checkout.
    preferredFolderProjectKey: projectFolderHeader.preferredProjectKey,
    // bottega: Re-render visible headers and rows when transitioning between compact and sidebar panes.
    sidebarSurface,
    threadSearchMatchByKey,
    // bottega: Re-render visible rows when customized thread swipe actions change.
    threadSwipes,
  };

  const hasAnyThreads =
    props.threads.some((thread) => thread.archivedAt === null) ||
    props.pendingTasks.length > 0 ||
    threadListLayout.settledCount > 0;
  const listMounted = hasAnyThreads && (Platform.OS !== "android" || threadListItems.length > 0);
  // Android unmounts the list for an empty search. A remount measures rows afresh, so a pixel
  // offset drifts; anchor on the row that was at the top when returning to the unfiltered list.
  const [lastListMounted, setLastListMounted] = useState(listMounted);
  const [remountScrollIndex, setRemountScrollIndex] = useState<ListScrollTarget | undefined>();
  if (lastListMounted !== listMounted) {
    setLastListMounted(listMounted);
    setRemountScrollIndex(
      listMounted && Platform.OS === "android" && !hasSearchQuery
        ? scrollAnchor.resolve(threadListItems)
        : undefined,
    );
  }
  // A hidden list gets no layout, so it never reports its rows as laid out.
  const hasRowsToLayOut = props.visible && hasAnyThreads && threadListItems.length > 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the native launch splash, which is outside React, until the rows are gone or this list unmounts; a layout effect runs before the splash hides in this commit
  useLayoutEffect(() => {
    return hasRowsToLayOut ? holdLaunchSplashForHomeRows() : undefined;
  }, [hasRowsToLayOut]);
  const selectedEnvironmentLabel =
    props.selectedEnvironmentId === null
      ? null
      : (environmentLabelsById.get(props.selectedEnvironmentId) ?? "this environment");
  const emptyState = deriveHomeEmptyState(props.catalogState, props.projects.length, m);
  // bottega: Environment selection lives inside the top-right filter sheet instead of an inline strip.
  if (!hasAnyThreads) {
    return (
      // bottega: Keep the pull-down Pinned second floor reachable even when Threads is empty.
      <View ref={(node) => pinnedPull.bindHost(node)} className={containerClassName}>
        <ScreenContent surface={sidebarSurface ? "drawer" : "screen"}>
          {/* bottega: Keep the empty scroll surface aligned with the Pinned header during a pull. */}
          <IosPinnedPullHost
            contentAnimatedStyle={pinnedPull.contentAnimatedStyle}
            overlay={pinnedPull.overlay}
          >
            {/* bottega: Use an overscroll-enabled scroll surface so users with pinned Apps/Base can pull down without threads. */}
            <HomeScrollView
              contentInsetAdjustmentBehavior="never"
              contentContainerStyle={{ flexGrow: 1 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              {...pinnedPull.emptyScrollHandlers}
            >
              <View
                className={cn(
                  "flex-1 items-center justify-center px-8",
                  Platform.OS !== "android" && contentBackground,
                )}
                style={{
                  paddingBottom:
                    Platform.OS === "ios" ? iosBottomClearance : Math.max(insets.bottom, 24),
                  paddingTop: emptyTopInset,
                  paddingLeft: 32 + (contentSideInsets?.left ?? 0),
                  paddingRight: 32 + (contentSideInsets?.right ?? 0),
                }}
              >
                <View className="w-full max-w-[430px]">
                  <EmptyState
                    title={emptyState.title}
                    detail={emptyState.detail}
                    actionLabel={emptyState.showsAddEnvironment ? gt`Add environment` : undefined}
                    onAction={emptyState.showsAddEnvironment ? props.onAddConnection : undefined}
                    action={
                      Platform.OS === "android" && emptyState.showsAddEnvironment ? (
                        <FloatingActionButton
                          label={gt`Add environment`}
                          icon="plus"
                          variant="extended"
                          tone="primary"
                          onPress={props.onAddConnection}
                        />
                      ) : undefined
                    }
                    variant="plain"
                  />
                  {emptyState.loading ? (
                    <View className="mt-4 items-center">
                      <AppActivityIndicator colorClassName="accent-icon-muted" />
                    </View>
                  ) : null}
                </View>
              </View>
            </HomeScrollView>
          </IosPinnedPullHost>
        </ScreenContent>
      </View>
    );
  }

  // bottega: Keep the top of the iOS list clear without an inline environment strip.
  const listHeader = Platform.OS === "ios" ? null : <HomeTopContentSpacer />;

  const listEmpty =
    hasSearchQuery && threadSearch.isPending ? (
      <EmptyState
        title={gt`Searching thread messages…`}
        detail={gt`Looking for "${{ query: props.searchQuery }}" in messages.`}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : hasSearchQuery && threadSearch.failed ? (
      <EmptyState
        title={gt`Search failed`}
        detail={gt`Couldn't search messages for "${{ query: props.searchQuery }}". Change the search to try again.`}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : hasSearchQuery ? (
      <EmptyState
        title={gt`No results`}
        detail={gt`No threads matching "${{ query: props.searchQuery }}".`}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : scopedProjectGroup !== null ? (
      <EmptyState
        title={gt`No threads in ${{ name: scopedProjectGroup.title }}`}
        detail={gt`Choose another project or create a new task.`}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : selectedEnvironmentLabel ? (
      <EmptyState
        title={gt`No threads in ${{ name: selectedEnvironmentLabel }}`}
        detail={gt`Choose another environment or create a new task.`}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    ) : (
      <EmptyState
        title={gt`No threads yet`}
        detail={gt`Create a task to start a new coding session.`}
        variant={Platform.OS === "android" ? "plain" : undefined}
      />
    );

  if (Platform.OS === "android" && threadListItems.length === 0) {
    return (
      <ScreenContent surface="screen">
        <View
          className="flex-1 items-center justify-center px-4"
          style={{ paddingBottom: insets.bottom }}
        >
          {listEmpty}
        </View>
      </ScreenContent>
    );
  }

  return (
    // bottega: Measure split-column bounds for the column-scoped iOS Pinned second floor.
    <View ref={(node) => pinnedPull.bindHost(node)} className={containerClassName}>
      <ScreenContent surface="screen">
        <View
          ref={bindContainer}
          className={cn("flex-1", Platform.OS !== "android" && contentBackground)}
        >
          {/* bottega: Keep the real list aligned with the moving header while Pinned is revealed. */}
          <IosPinnedPullHost
            contentAnimatedStyle={pinnedPull.contentAnimatedStyle}
            overlay={pinnedPull.overlay}
          >
            <SwipeableScrollGateProvider enabled={swipeEnabled} activation={swipeRowActivation}>
              <GestureDetector gesture={homeScrollGesture}>
                <AnimatedLegendList
                  itemLayoutAnimation={THREAD_LIST_ROW_LAYOUT}
                  ref={listRef}
                  onLoad={() => {
                    settleLaunchSplashHomeRows();
                    activateVisibleRows(threadListItems);
                  }}
                  onTouchStart={(event) => trackListTouches(event, true)}
                  onTouchEnd={(event) => trackListTouches(event, false)}
                  onTouchCancel={(event) => trackListTouches(event, false)}
                  renderScrollComponent={Platform.OS === "ios" ? renderHomeScrollView : undefined}
                  data={threadListItems}
                  renderItem={renderItem}
                  keyExtractor={keyExtractor}
                  getItemType={(item) => item.type}
                  itemsAreEqual={threadListListItemsAreEqual}
                  estimatedItemSize={ESTIMATED_THREAD_LIST_ROW_HEIGHT}
                  drawDistance={THREAD_LIST_DRAW_DISTANCE}
                  maintainVisibleContentPosition={maintainVisibleContentPosition}
                  recycleItems
                  extraData={extraData}
                  ListHeaderComponent={listHeader}
                  // bottega: Keep the usage shortcut below any remaining settled pages.
                  ListFooterComponent={
                    <>
                      {settledShelfExpanded && threadListLayout.hiddenSettledCount > 0 ? (
                        <ThreadListShowMoreRow
                          // bottega: Match sidebar muted styling for the settled footer action.
                          pane={sidebarSurface ? "sidebar" : "screen"}
                          hiddenCount={threadListLayout.hiddenSettledCount}
                          {...(olderSettledShelf.loading
                            ? { state: "loading" as const }
                            : olderSettledFailed
                              ? { state: "failed" as const }
                              : {})}
                          onPress={() =>
                            showMoreOlderSettled(
                              olderSettledShelf,
                              olderSettledFailed,
                              showMoreSettled,
                            )
                          }
                        />
                      ) : null}
                      <SidebarUsageFooter />
                    </>
                  }
                  // Rows inset their own content, so the card needs the same inset to clear the edges.
                  ListEmptyComponent={
                    <View className={sidebarSurface ? "px-3" : "px-5"}>{listEmpty}</View>
                  }
                  style={{ flex: 1 }}
                  automaticallyAdjustsScrollIndicatorInsets={Platform.OS === "ios"}
                  contentInsetAdjustmentBehavior="never"
                  contentInset={Platform.OS === "ios" ? { top: contentTopInset } : undefined}
                  initialScrollIndex={remountScrollIndex}
                  initialScrollOffset={
                    remountScrollIndex === undefined && initialScrollOffset > 0
                      ? initialScrollOffset - contentTopInset
                      : undefined
                  }
                  showsVerticalScrollIndicator={false}
                  keyboardDismissMode="on-drag"
                  keyboardShouldPersistTaps="handled"
                  // bottega: Compose pull-down overscroll handlers with the swipeable scroll gate.
                  {...pinnedPull.scrollHandlers}
                  scrollEventThrottle={16}
                  contentContainerStyle={{
                    paddingLeft: (contentSideInsets?.left ?? 0) + listGutter,
                    paddingRight: (contentSideInsets?.right ?? 0) + listGutter,
                    paddingBottom:
                      Platform.OS === "ios"
                        ? iosBottomClearance
                        : (workspace?.bottomClearance ??
                          Math.max(insets.bottom, 16) +
                            (Platform.OS === "android" ? fabClearance : 88)),
                  }}
                />
              </GestureDetector>
            </SwipeableScrollGateProvider>
          </IosPinnedPullHost>
        </View>
      </ScreenContent>
    </View>
  );
}

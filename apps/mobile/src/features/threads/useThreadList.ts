import { foldSearchText } from "@t3tools/shared/path";
import type { OlderSettledScope } from "@t3tools/client-runtime/state/threads";
import type { ThreadListMessageMatches } from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { useMessages } from "gt-react-native";
import { useMemo, useSyncExternalStore } from "react";

// bottega: Use the same regional date conventions as the open snooze sheet.
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { scopedProjectKey } from "../../lib/scopedEntities";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import { buildProjectFolderRows } from "../apps/workspace/projectFolderRows";
// bottega: Decorate mobile lists with collapsible Pinned/Inbox headers and smart selected-avoiding hairlines.
import { decorateMobileThreadListItems } from "../apps/workspace/mobileThreadListLayout.logic";
import type { HomeProjectScope } from "../home/homeThreadList";
import {
  buildThreadListItems,
  buildThreadListListItems,
  getThreadListOrderedSection,
  resolveThreadListSnoozePresetsByEnvironment,
  threadListInboxReturns,
  threadListLayoutTime,
  threadListMinute,
  type ThreadListItem,
} from "./threadList";
import { computeThreadMoveAvailability } from "./threadOrder";

/**
 * Screens' select handlers read the content-only key set; a fresh one per list rebuild gave
 * every row a new handler whenever any thread shell changed. Keyed by a string, the set keeps
 * its identity until its keys change.
 */
function useKeySet(newlineSeparatedKeys: string): ReadonlySet<string> {
  return useMemo(
    () => new Set(newlineSeparatedKeys.length === 0 ? [] : newlineSeparatedKeys.split("\n")),
    [newlineSeparatedKeys],
  );
}

export function useThreadListSnoozePresets(
  settings: ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePresetSetting> | undefined>,
  now: string,
) {
  const resolve = useMessages();
  // bottega: A catalog language can cover several regional date formats.
  const locale = useFormattingLocale();
  const minute = threadListMinute(now);
  const presetsByEnvironment = useMemo(
    () => resolveThreadListSnoozePresetsByEnvironment(settings, minute, resolve, locale),
    [settings, minute, resolve, locale],
  );
  return { locale, minute, presetsByEnvironment };
}

type LayoutInput = Parameters<typeof buildThreadListItems>[0];

const EMPTY_ENVIRONMENT_IDS: ReadonlySet<EnvironmentId> = new Set();

function reorderableSectionMask(
  ordered: ReadonlyArray<LayoutInput["threads"][number]>,
  reorderableEnvironmentIds: ReadonlySet<EnvironmentId>,
): string {
  if (ordered.length < 2) return "";
  let mask = "";
  let hasReorderable = false;
  for (const thread of ordered) {
    if (reorderableEnvironmentIds.has(thread.environmentId)) {
      mask += "1";
      hasReorderable = true;
    } else {
      mask += "0";
    }
  }
  return hasReorderable ? mask : "";
}

function reorderableEnvironmentIdsForMask(
  ordered: ReadonlyArray<LayoutInput["threads"][number]>,
  mask: string,
): ReadonlySet<EnvironmentId> {
  if (mask.length === 0) return EMPTY_ENVIRONMENT_IDS;
  const ids = new Set<EnvironmentId>();
  for (let index = 0; index < ordered.length; index += 1) {
    const thread = ordered[index];
    if (thread !== undefined && mask[index] === "1") {
      ids.add(thread.environmentId);
    }
  }
  return ids;
}

function visibleReorderSupportMask(
  items: ReadonlyArray<ThreadListItem>,
  pinReorderEnvironmentIds: ReadonlySet<EnvironmentId>,
  activeReorderEnvironmentIds: ReadonlySet<EnvironmentId>,
  workingShelfEnabled: boolean,
): string {
  let mask = "";
  let hasReorderable = false;
  for (const item of items) {
    const supported =
      !item.snoozed &&
      (item.pinned
        ? pinReorderEnvironmentIds.has(item.thread.environmentId)
        : !workingShelfEnabled && activeReorderEnvironmentIds.has(item.thread.environmentId));
    if (supported) {
      mask += "1";
      hasReorderable = true;
    } else {
      mask += "0";
    }
  }
  return hasReorderable ? mask : "";
}

function visibleReorderEnvironmentIdsForMask(
  items: ReadonlyArray<ThreadListItem>,
  mask: string,
): {
  readonly pinReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly activeReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
} {
  if (mask.length === 0) {
    return {
      pinReorderEnvironmentIds: EMPTY_ENVIRONMENT_IDS,
      activeReorderEnvironmentIds: EMPTY_ENVIRONMENT_IDS,
    };
  }
  const pinReorderEnvironmentIds = new Set<EnvironmentId>();
  const activeReorderEnvironmentIds = new Set<EnvironmentId>();
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined || mask[index] !== "1") continue;
    if (item.pinned) {
      pinReorderEnvironmentIds.add(item.thread.environmentId);
    } else {
      activeReorderEnvironmentIds.add(item.thread.environmentId);
    }
  }
  return { pinReorderEnvironmentIds, activeReorderEnvironmentIds };
}

/**
 * The React Compiler drops unread dependencies, so pass the expired-grace version through
 * this call to keep inbox updates tied to its subscription.
 */
function observeInbox(
  threads: Parameters<typeof threadListInboxReturns.observe>[0],
  _expiredGraceVersion: number,
) {
  return threadListInboxReturns.observe(threads);
}

/**
 * Shelf callbacks prevent compiler caching across the whole derivation, so each stage keeps
 * its own memo boundary to preserve the list's identity during unrelated navigation renders.
 */
export function useThreadList(input: {
  readonly threads: LayoutInput["threads"];
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: LayoutInput["projectRefs"];
  // bottega: Folder scopes are supplied only when the user chooses Project folders.
  readonly folderScopes?: readonly HomeProjectScope[] | null;
  readonly collapsedProjectGroups?: readonly string[] | undefined;
  readonly selectedPendingKey?: string | null | undefined;
  readonly searchQuery: string;
  /** Threads that match the search by content, keyed like `threadSearchMatchKey`. */
  readonly searchMatches: ThreadListMessageMatches;
  readonly projectTitleByKey?: LayoutInput["projectTitleByKey"];
  readonly environmentLabelById?: LayoutInput["environmentLabelById"];
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
  // bottega: Kept optional for mobile group rows and IosHomeThreadSearch callers.
  readonly snoozeEnvironmentIds?: ReadonlySet<EnvironmentId>;
  readonly pinReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly activeReorderEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly queuedThreadKeys: ReadonlySet<string>;
  readonly settledLimit: number;
  readonly now: string;
  readonly pendingOrder: LayoutInput["pendingOrder"];
  readonly shelfPreferencesLoaded: boolean;
  readonly toggledGroupKeys?: ReadonlySet<string>;
  readonly workingShelfEnabled: boolean;
  readonly workingShelfExpanded: boolean;
  // bottega: Optional Pinned disclosure state and multi-line template flag for Route C smart hairlines.
  readonly pinnedShelfExpanded?: boolean;
  readonly multiLineTemplate?: boolean;
  readonly snoozedShelfExpanded: boolean;
  readonly settledShelfExpanded: boolean;
  readonly selectedThreadKey: string | null;
}) {
  // Rows hold resolved text, so two builds of an unchanged row compare equal; a language switch rebuilds them.
  const messages = useMessages();
  const { threads, folderScopes } = input;
  // bottega: Working conversations stay in their project, ordered by last send.
  const folderMode = folderScopes != null;
  const workingShelfEnabled = !folderMode && input.workingShelfEnabled;
  const activeReorderEnabled = !folderMode && !workingShelfEnabled;
  const layoutTime = useMemo(
    () => threadListLayoutTime({ threads, now: input.now, searchQuery: input.searchQuery }),
    [threads, input.now, input.searchQuery],
  );
  // A thread can stop working when the threads change, or when its exit grace expires.
  const inboxVersion = useSyncExternalStore(
    threadListInboxReturns.subscribe,
    threadListInboxReturns.getSnapshot,
  );
  const inbox = useMemo(
    () => observeInbox(workingShelfEnabled ? threads : null, inboxVersion),
    [threads, workingShelfEnabled, inboxVersion],
  );
  // Section order does not depend on reorder permissions, so host readiness updates skip re-sorting.
  const orderedReorderSections = useMemo(
    () => ({
      pinned: getThreadListOrderedSection({
        threads,
        section: "pinned",
        pendingOrder: input.pendingOrder,
        now: layoutTime,
        queuedThreadKeys: input.queuedThreadKeys,
      }),
      active: !activeReorderEnabled
        ? []
        : getThreadListOrderedSection({
            threads,
            section: "active",
            pendingOrder: input.pendingOrder,
            now: layoutTime,
            queuedThreadKeys: input.queuedThreadKeys,
          }),
    }),
    [threads, input.pendingOrder, layoutTime, input.queuedThreadKeys, activeReorderEnabled],
  );
  const pinnedReorderMask =
    input.pendingOrder != null
      ? ""
      : reorderableSectionMask(orderedReorderSections.pinned, input.pinReorderEnvironmentIds);
  const activeReorderMask =
    input.pendingOrder != null || !activeReorderEnabled
      ? ""
      : reorderableSectionMask(orderedReorderSections.active, input.activeReorderEnvironmentIds);
  // Compute move availability per section; per-row planning is quadratic.
  const moveAvailability = useMemo(() => {
    const sectionAvailability = (
      section: "pinned" | "active",
      ordered: ReadonlyArray<LayoutInput["threads"][number]>,
      reorderMask: string,
    ) =>
      ordered.length === 0
        ? []
        : computeThreadMoveAvailability({
            allThreads: threads,
            section,
            pendingOrder: input.pendingOrder,
            reorderableEnvironmentIds: reorderableEnvironmentIdsForMask(ordered, reorderMask),
            ordered,
          });
    return new Map([
      ...sectionAvailability("pinned", orderedReorderSections.pinned, pinnedReorderMask),
      ...(activeReorderEnabled
        ? sectionAvailability("active", orderedReorderSections.active, activeReorderMask)
        : []),
    ]);
  }, [
    threads,
    input.pendingOrder,
    orderedReorderSections,
    pinnedReorderMask,
    activeReorderMask,
    activeReorderEnabled,
  ]);
  // Older settled threads load in pages; the shelf lists them only as far as they are loaded.
  const scopes = useMemo(
    () =>
      olderSettledScopes({
        environmentId: input.environmentId,
        projectRefs: input.projectRefs,
        settlementEnvironmentIds: input.settlementEnvironmentIds,
      }),
    [input.environmentId, input.projectRefs, input.settlementEnvironmentIds],
  );
  const olderSettledShelf = useOlderSettledShelf({
    scopes,
    expanded: input.settledShelfExpanded,
    // A search lists only matches, so the shelf would page forever; loaded pages stay.
    visibleCount: input.searchQuery.trim().length === 0 ? input.settledLimit : 0,
  });
  const { isListed, unloadedCount } = olderSettledShelf;
  const layout = useMemo(
    () =>
      buildThreadListItems({
        pendingOrder: input.pendingOrder,
        threads: threads.filter((thread) => thread.archivedAt === null),
        environmentId: input.environmentId,
        projectRefs: input.projectRefs,
        searchQuery: input.searchQuery,
        messageMatches: input.searchMatches,
        ...(input.projectTitleByKey === undefined
          ? {}
          : { projectTitleByKey: input.projectTitleByKey }),
        ...(input.environmentLabelById === undefined
          ? {}
          : { environmentLabelById: input.environmentLabelById }),
        queuedThreadKeys: input.queuedThreadKeys,
        settledLimit: input.settledLimit,
        now: layoutTime,
        sortActiveBySend: folderMode,
        workingShelfEnabled,
        workingShelfExpanded: input.workingShelfExpanded,
        inboxReturnAt: inbox.returnedAt,
        isWorking: inbox.isWorking,
        snoozedShelfExpanded: input.snoozedShelfExpanded,
        settledShelfExpanded: input.settledShelfExpanded,
        selectedThreadKey: input.selectedThreadKey,
        toggledGroupKeys: input.toggledGroupKeys,
        isListedSettled: isListed,
        unloadedSettledCount: unloadedCount(
          threads.filter(
            (thread) =>
              thread.archivedAt === null &&
              scopes.some(
                (scope) =>
                  scope.environmentId === thread.environmentId &&
                  (scope.projectIds === null || scope.projectIds.includes(thread.projectId)),
              ),
          ),
        ),
      }),
    [
      input.pendingOrder,
      threads,
      input.environmentId,
      input.projectRefs,
      input.searchQuery,
      input.searchMatches,
      input.projectTitleByKey,
      input.environmentLabelById,
      input.queuedThreadKeys,
      input.settledLimit,
      layoutTime,
      folderMode,
      workingShelfEnabled,
      input.workingShelfExpanded,
      inbox.returnedAt,
      inbox.isWorking,
      input.snoozedShelfExpanded,
      input.settledShelfExpanded,
      input.selectedThreadKey,
      input.toggledGroupKeys,
      isListed,
      unloadedCount,
      scopes,
    ],
  );
  const olderSettledFailed = useOlderSettledShelfGrowth(
    olderSettledShelf,
    layout.listedSettledThreads,
  );
  const contentOnlyThreadKeys = useKeySet([...layout.contentOnlyThreadKeys].sort().join("\n"));
  const pendingTasks = useMemo(() => {
    const scopedProjectKeys =
      input.projectRefs == null
        ? null
        : new Set(
            input.projectRefs.map((ref) => scopedProjectKey(ref.environmentId, ref.projectId)),
          );
    const searchQuery = foldSearchText(input.searchQuery.trim());
    return input.pendingTasks.filter(
      (pendingTask) =>
        (input.environmentId === null || pendingTask.environmentId === input.environmentId) &&
        (scopedProjectKeys === null ||
          scopedProjectKeys.has(
            scopedProjectKey(pendingTask.environmentId, pendingTask.projectId),
          )) &&
        (searchQuery.length === 0 || foldSearchText(pendingTask.title).includes(searchQuery)),
    );
  }, [input.projectRefs, input.searchQuery, input.pendingTasks, input.environmentId]);
  const visibleReorderMask = visibleReorderSupportMask(
    layout.items,
    input.pinReorderEnvironmentIds,
    input.activeReorderEnvironmentIds,
    !activeReorderEnabled,
  );
  const items = useMemo(() => {
    const visibleReorderEnvironmentIds = visibleReorderEnvironmentIdsForMask(
      layout.items,
      visibleReorderMask,
    );
    return buildThreadListListItems({
      items: layout.items,
      pendingTasks,
      workingCount: layout.workingCount,
      workingShelfExpanded: input.workingShelfExpanded,
      workingShelfHeaderIndex: layout.workingShelfHeaderIndex,
      snoozedCount: layout.snoozedCount,
      snoozedShelfExpanded: input.snoozedShelfExpanded,
      snoozedShelfHeaderIndex: layout.snoozedShelfHeaderIndex,
      settledCount: layout.settledCount,
      settledShelfExpanded: input.settledShelfExpanded,
      settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
      snoozeLabelNow: threadListMinute(input.now),
      pinReorderEnvironmentIds: visibleReorderEnvironmentIds.pinReorderEnvironmentIds,
      activeReorderEnvironmentIds: visibleReorderEnvironmentIds.activeReorderEnvironmentIds,
      workingShelfEnabled: !activeReorderEnabled,
      queuedThreadKeys: input.queuedThreadKeys,
      moveAvailability,
      shelfPreferencesLoading: !input.shelfPreferencesLoaded,
      groupHeadings: layout.groupHeadings,
      resolve: messages,
    });
  }, [
    layout,
    pendingTasks,
    input.workingShelfExpanded,
    input.snoozedShelfExpanded,
    input.settledShelfExpanded,
    input.now,
    visibleReorderMask,
    activeReorderEnabled,
    input.queuedThreadKeys,
    moveAvailability,
    input.shelfPreferencesLoaded,
    messages,
  ]);
  // bottega: A search remains ranked across folders, even when a folder is collapsed.
  const searching = input.searchQuery.trim() !== "";
  const showFolders = folderScopes != null && !searching;
  const pinnedShelfExpanded = input.pinnedShelfExpanded ?? true;
  const multiLineTemplate = input.multiLineTemplate ?? true;
  const visibleItems = useMemo(() => {
    const projected = showFolders
      ? buildProjectFolderRows({
          items,
          scopes: folderScopes,
          collapsedProjectGroups: input.collapsedProjectGroups,
          selectedThreadKey: input.selectedThreadKey,
          selectedPendingKey: input.selectedPendingKey,
        })
      : items;
    return decorateMobileThreadListItems({
      items: projected,
      folderMode: showFolders,
      searching,
      pinnedShelfExpanded,
      shelfDisabled: !input.shelfPreferencesLoaded,
      multiLineTemplate,
      selectedThreadKey: input.selectedThreadKey,
      selectedPendingKey: input.selectedPendingKey,
    });
  }, [
    items,
    showFolders,
    searching,
    folderScopes,
    input.collapsedProjectGroups,
    input.selectedThreadKey,
    input.selectedPendingKey,
    pinnedShelfExpanded,
    input.shelfPreferencesLoaded,
    multiLineTemplate,
  ]);
  return {
    layout,
    items: visibleItems,
    contentOnlyThreadKeys,
    olderSettledShelf,
    olderSettledFailed,
  };
}

/** The list's scope per environment: its projects there, or every project. */
function olderSettledScopes(input: {
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: LayoutInput["projectRefs"];
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
}): ReadonlyArray<OlderSettledScope> {
  const environmentIds =
    input.environmentId === null ? [...input.settlementEnvironmentIds] : [input.environmentId];
  return environmentIds.flatMap((environmentId): ReadonlyArray<OlderSettledScope> => {
    if (input.projectRefs == null) return [{ environmentId, projectIds: null }];
    const projectIds = input.projectRefs.flatMap((ref) =>
      ref.environmentId === environmentId ? [ref.projectId] : [],
    );
    return projectIds.length === 0 ? [] : [{ environmentId, projectIds }];
  });
}

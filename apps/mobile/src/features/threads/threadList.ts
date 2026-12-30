import {
  adjacentGroupMembers,
  pinnedThreadsByGroup,
  placePinnedGroups,
  threadGroupCollapsed,
  threadGroupIcons,
  threadGroupPinTargets,
  threadGroupPullRequestCount,
  threadGroupRows,
  threadGroups,
  groupRowsEqual,
  type ThreadGroupRow,
} from "@t3tools/client-runtime/state/thread-groups";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus as resolveSharedThreadListRowStatus,
  waitsOnlyOnUserAction,
  type ThreadListRowStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import { mSource, msg, plural, part as gtPart } from "gt-react-native";
import {
  canSnooze,
  effectiveSnoozed,
  hasQueuedTurnStart,
  QUEUED_TURN_START_GRACE_MS,
  resolveSnoozePresets,
  snoozeWakeLabel,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenRunFailure,
  type SnoozePreset,
} from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  resolveThreadConnectionStatus,
  resolveThreadProviderStack,
} from "@t3tools/client-runtime/state/models";
import {
  filterSearchableThreads,
  threadSearchMatchKey,
} from "@t3tools/client-runtime/state/thread-search";
import { foldSearchQuery } from "@t3tools/shared/paletteSearch";
import {
  createInboxReturnTracker,
  isThreadWorking,
  sortInboxThreadsByReturn,
  sortWorkingThreadsBySend,
} from "@t3tools/client-runtime/state/thread-inbox";
import {
  formatCompactRelativeElapsed,
  relativeTimeElapsedMs,
} from "@t3tools/client-runtime/relative-time";
import {
  createMemoizedSectionThreadSorters,
  createMemoizedSettledThreadSorter,
  resolveThreadListSection,
  searchThreadList,
  type ThreadListMessageMatches,
  type ThreadListSection,
} from "@t3tools/client-runtime/state/thread-list";
import {
  resolveSettledThreadTimestamp,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  isListedThreadLineage,
  isProviderNativeSubagentThread,
  sameThreadGroup,
  type ThreadGroup,
} from "@t3tools/contracts/orchestrationV2";
import { threadLimitRecoveryOwnsSnooze } from "@t3tools/client-runtime/state/thread-execution";
import { threadHandoffClosesComposer } from "@t3tools/client-runtime/state/peerLinks";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import type { MenuAction } from "@react-native-menu/menu";

import type { ThreadListProvider } from "../../state/thread-list-environments";
// bottega: Project headers use the same scopes as the Home project filter.
import type { HomeProjectScope } from "../home/homeThreadList";
// bottega: Share proximity-aware section topBreak typing without introducing an import cycle.
import type { MobileSectionTopBreak } from "../apps/workspace/threadListRowInsets";
// bottega: Project mobile thread groups into single non-splitting workspace rows.
import {
  buildMobileGroupListItem,
  mobileThreadGroupModelsEqual,
  projectMobileGroupedThreadList,
  type MobileThreadGroupRowModel,
  type MobileThreadGroupSummary,
} from "../apps/workspace/mobileGroupList.logic";
import type { ThreadMoveAvailability } from "./threadOrder";

import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import type { MessageResolver } from "../../i18n/messages";

import {
  applyPendingThreadOrder,
  reconcilePendingThreadOrder,
  type PendingThreadOrder,
} from "./threadOrder";

export const threadListInboxReturns = createInboxReturnTracker();

export function threadListMinute(now: string) {
  return `${now.slice(0, 16)}:00.000Z`;
}

export function resolveThreadListProviderStack(
  thread: Pick<EnvironmentThreadShell, "providerInstanceHistory" | "modelSelection" | "runtime">,
  providers: ReadonlyArray<ThreadListProvider> | undefined,
): ReadonlyArray<ThreadListProvider> {
  if (providers === undefined) return [];
  const stack = resolveThreadProviderStack(thread).flatMap((instanceId) => {
    const provider = providers.find((candidate) => candidate.instanceId === instanceId);
    return provider === undefined ? [] : [provider];
  });
  const currentInstanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  return stack.at(-1)?.instanceId === currentInstanceId ? stack : [];
}

export type ThreadListStatus =
  | "connecting"
  | "reconnecting"
  | "offline"
  | "approval"
  | "input"
  | "action"
  | "request"
  | "working"
  | "waiting"
  | "failed"
  | "limited"
  | "ready";
export type ThreadListSwipeAction = "archive" | "settle" | "unsettle" | "snooze" | "unsnooze";

export function threadTitleDeadline(thread: EnvironmentThreadShell | null) {
  if (!thread) return null;
  const grace = resolveThreadListSnoozeGateExpiryMs(thread, {
    now: thread.latestUserMessageAt ?? "",
  });
  return grace === null ? null : grace + 1;
}

export function canSettleSnoozedThread(input: {
  readonly settledOverride: EnvironmentThreadShell["settledOverride"];
  readonly settlementSupported: boolean;
}) {
  return input.settlementSupported && input.settledOverride !== "settled";
}

export function threadTitleActions(thread: EnvironmentThreadShell, now: string) {
  if (
    thread.archivedAt !== null ||
    !isListedThreadLineage(thread.lineage) ||
    isProviderNativeSubagentThread(thread.source) ||
    threadHandoffClosesComposer(thread.handoff)
  )
    return null;

  const snoozed = effectiveSnoozed(thread, { now });
  if (snoozed && threadLimitRecoveryOwnsSnooze(thread, Date.parse(now))) return null;
  return {
    pin: thread.pinnedAt == null ? "pinThread" : "unpinThread",
    primary: snoozed
      ? "unsnoozeThread"
      : thread.settledOverride === "settled"
        ? "unsettleThread"
        : "settleThread",
    snooze: !snoozed && canSnooze(thread, { now }),
    settleSnoozed:
      snoozed &&
      canSettleSnoozedThread({
        settledOverride: thread.settledOverride,
        settlementSupported: true,
      }),
  } as const;
}

// bottega: Only open sheets need to resolve a selection. The list shares the displayed times.
export function resolveThreadListSnoozePresetsByEnvironment(
  presetsByEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePresetSetting> | undefined>,
  now: string,
  resolve: MessageResolver,
  locale: string,
): ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePreset>> {
  const bySettings = new Map<
    ReadonlyArray<SnoozePresetSetting> | undefined,
    ReadonlyArray<SnoozePreset>
  >();
  const date = new Date(now);
  return new Map(
    Array.from(presetsByEnvironment, ([environmentId, settings]) => {
      let presets = bySettings.get(settings);
      if (!presets) {
        // bottega: Cross-day subtitles use the language of the sheet.
        presets = resolveSnoozePresets(
          date,
          settings ? { presets: settings, locale } : { locale },
          resolve,
        );
        bySettings.set(settings, presets);
      }
      return [environmentId, presets];
    }),
  );
}

export function resolveThreadListSwipeActions(input: {
  readonly variant: "card" | "slim";
  readonly settlementSupported: boolean;
  readonly snoozeSupported: boolean;
  readonly snoozable: boolean;
  readonly snoozed?: boolean;
}): {
  readonly primary: Exclude<ThreadListSwipeAction, "snooze">;
  readonly secondary: "snooze" | null;
} {
  if (input.snoozed === true) {
    return { primary: "unsnooze", secondary: null };
  }
  const primary = input.settlementSupported
    ? input.variant === "slim"
      ? "unsettle"
      : "settle"
    : "archive";
  return {
    primary,
    secondary: input.snoozeSupported && input.snoozable ? "snooze" : null,
  };
}

// Nested keeps iOS menus short: UIKit scrolls a taller menu, and that scroll
// cancels press-drag-release selection.
export function layoutThreadListRowMenuActions(
  input: {
    readonly nested: boolean;
    readonly direct: readonly MenuAction[];
    readonly reorder: readonly MenuAction[];
    readonly pin: readonly MenuAction[];
    readonly secondary: readonly MenuAction[];
  },
  resolve: MessageResolver = mSource,
): MenuAction[] {
  if (!input.nested) {
    return [...input.direct, ...input.reorder, ...input.pin, ...input.secondary];
  }
  return [
    ...input.direct,
    ...input.pin,
    {
      id: "more",
      title: resolve(msg({ context: "menu that holds more thread actions" })`More`),
      image: "ellipsis.circle",
      subactions: [
        ...(input.reorder.length > 1
          ? [
              {
                id: "arrange-menu",
                title: resolve(msg({ context: "submenu for reordering threads" })`Arrange`),
                image: "arrow.up.arrow.down",
                subactions: [...input.reorder],
              },
            ]
          : input.reorder),
        ...input.secondary,
      ],
    },
  ];
}

export function resolveThreadListSnoozeGateExpiryMs(
  thread: Pick<
    EnvironmentThreadShell,
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingSubagentRequest"
    | "latestRun"
    | "latestUserMessageAt"
    | "runtime"
  >,
  options: { readonly now: string },
): number | null {
  if (thread.hasPendingApprovals) return null;
  if (thread.pendingSubagentRequest != null) return null;
  if (!hasQueuedTurnStart(thread, options)) return null;
  const messageAtMs = Date.parse(thread.latestUserMessageAt ?? "");
  if (Number.isNaN(messageAtMs)) return null;
  return messageAtMs + QUEUED_TURN_START_GRACE_MS;
}

/** The earliest `snoozedUntil` strictly after `nowMs`, in epoch ms. */
export function nextSnoozeWakeAfter(
  threads: ReadonlyArray<{ readonly snoozedUntil?: string | null }>,
  nowMs: number,
): number | null {
  let next: number | null = null;
  for (const thread of threads) {
    if (thread.snoozedUntil == null) continue;
    const wakeAtMs = Date.parse(thread.snoozedUntil);
    if (wakeAtMs > nowMs && (next === null || wakeAtMs < next)) next = wakeAtMs;
  }
  return next;
}

// Outside search, the clock only changes list membership/order at snooze deadlines.
export function threadListLayoutTime(input: {
  readonly threads: ReadonlyArray<{ readonly snoozedUntil?: string | null }>;
  readonly now: string;
  readonly searchQuery: string;
}) {
  if (input.searchQuery !== "") return input.now;
  const nowMs = Date.parse(input.now);
  if (!Number.isFinite(nowMs)) return input.now;
  let previousWakeAt: number | undefined;
  let nextWakeAt: number | undefined;
  for (const thread of input.threads) {
    if (thread.snoozedUntil == null) continue;
    const wakeAt = Date.parse(thread.snoozedUntil);
    if (!Number.isFinite(wakeAt)) continue;
    if (wakeAt <= nowMs) previousWakeAt = Math.max(previousWakeAt ?? wakeAt, wakeAt);
    else nextWakeAt = Math.min(nextWakeAt ?? wakeAt, wakeAt);
  }
  return new Date(previousWakeAt ?? (nextWakeAt === undefined ? 0 : nextWakeAt - 1)).toISOString();
}

export const THREAD_LIST_SETTLED_INITIAL_COUNT = 10;
export const THREAD_LIST_SETTLED_PAGE_COUNT = 25;

export function threadHasUnseenCompletion(
  thread: Pick<EnvironmentThreadShell, "latestRun" | "lastVisitedAt">,
): boolean {
  const completedAt = thread.latestRun?.completedAt;
  if (!completedAt) return false;
  const status = thread.latestRun?.status;
  if (status === "interrupted" || status === "cancelled") return false;
  const completedAtMs = Date.parse(completedAt);
  if (Number.isNaN(completedAtMs)) return false;
  if (!thread.lastVisitedAt) return false;
  const lastVisitedAtMs = Date.parse(thread.lastVisitedAt);
  if (Number.isNaN(lastVisitedAtMs)) return true;
  return completedAtMs > lastVisitedAtMs;
}

export function resolveThreadListWokeAt(
  thread: EnvironmentThreadShell,
  options: { readonly now: string },
): string | null {
  // Older servers cannot persist an acknowledgement.
  // bottega: A visit cannot acknowledge a letter.
  if (thread.snoozeLetter) return threadWokeAt(thread, options);
  if (thread.lastVisitedAt === undefined || thread.settledOverride === "settled") return null;
  const wokeAt = threadWokeAt(thread, options);
  if (wokeAt === null) return null;
  const wokeAtMs = Date.parse(wokeAt);
  const lastVisitedAtMs = Date.parse(thread.lastVisitedAt ?? "");
  return !Number.isNaN(wokeAtMs) && (Number.isNaN(lastVisitedAtMs) || lastVisitedAtMs < wokeAtMs)
    ? wokeAt
    : null;
}

export function resolveThreadListStatus(
  thread: Pick<
    EnvironmentThreadShell,
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingSubagentRequest"
    | "pendingGuestMessageCount"
    | "runtime"
    | "blockedOnThreadWait"
    | "connectionPhase"
    | "pendingBackgroundTasks"
    | "remoteWorking"
  > & {
    readonly source?: Pick<EnvironmentThreadShell["source"], "pendingRuntimeRequest"> | undefined;
  },
): ThreadListStatus {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return waitsOnlyOnUserAction(thread) ? "action" : "input";
  }
  // A guest is waiting on the owner; the agent's own requests come first.
  if ((thread.pendingGuestMessageCount ?? 0) > 0) {
    return "request";
  }
  const connectionStatus = resolveThreadConnectionStatus(thread);
  if (connectionStatus !== null) return connectionStatus;
  if (thread.runtime?.status === "running" && thread.blockedOnThreadWait === true) {
    return "waiting";
  }
  if (
    thread.runtime !== null &&
    ["preparing", "queued", "starting", "running", "waiting"].includes(thread.runtime.status)
  ) {
    return "working";
  }
  if (thread.runtime?.status === "idle") {
    return "waiting";
  }
  if (thread.remoteWorking) return "working";
  if (thread.runtime?.status === "failed") {
    return thread.runtime.lastErrorClass === "usage_limit" ? "limited" : "failed";
  }
  return "ready";
}

export function threadListShowMoreAccessibilityLabel(
  hiddenCount: number,
  resolve: MessageResolver = mSource,
): string {
  return resolve(
    msg`${plural(
      { count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) },
      {
        one: gtPart`Show ${{ count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more settled thread`,
        other: gtPart`Show ${{ count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more settled threads`,
      },
    )}`,
  );
}

export function threadListRowAccessibilityLabel(
  input: {
    readonly title: string;
    readonly variant: "card" | "slim";
    readonly statusLabel: string | undefined;
    readonly timeLabel: string;
    readonly snoozeWakeLabel: string | undefined;
    readonly providerNameLabel: string | null;
    readonly hasQueuedMessages: boolean;
    readonly regeneratingTitle: boolean;
  },
  resolve: MessageResolver = mSource,
): string {
  // bottega: Use the card's visible status for its accessible name.
  const meta =
    input.variant === "slim"
      ? (input.snoozeWakeLabel ?? input.timeLabel)
      : (input.statusLabel ?? input.timeLabel);
  // Leaves out empty parts, such as a ready row's time label while its Done is hidden.
  return [
    input.title,
    meta,
    input.providerNameLabel,
    input.hasQueuedMessages ? resolve(msg("messages queued to send")) : null,
    input.regeneratingTitle ? resolve(msg("regenerating title")) : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Row status: a failure the user has already opened settles to ready, like Done. */
export function resolveThreadListRowStatus(
  thread: Parameters<typeof resolveThreadListStatus>[0] &
    Pick<EnvironmentThreadShell, "latestRun" | "lastVisitedAt">,
): ThreadListStatus {
  const status = resolveThreadListStatus(thread);
  // A runtime failure without a failed run has nothing to date it, so it stays.
  if (status !== "failed" || thread.latestRun?.status !== "failed") return status;
  return hasUnseenRunFailure(thread) ? status : "ready";
}

function parseTimestampMs(isoDate: string): number {
  const parsed = Date.parse(isoDate);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function getThreadListOrderedSection(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly section: "pinned" | "active";
  readonly pendingOrder?: PendingThreadOrder | null;
  readonly now: string;
  readonly queuedThreadKeys?: ReadonlySet<string>;
}): EnvironmentThreadShell[] {
  const queuedThreadKeys = input.queuedThreadKeys?.size ? input.queuedThreadKeys : undefined;
  const visible = input.threads.filter(
    (thread) => thread.archivedAt === null && isListedThreadLineage(thread.lineage),
  );
  const pinned: EnvironmentThreadShell[] = [];
  const active: EnvironmentThreadShell[] = [];
  for (const thread of visible) {
    const snoozed = effectiveSnoozed(thread, { now: input.now });
    const settled =
      thread.settledOverride === "settled" &&
      queuedThreadKeys?.has(`${thread.environmentId}:${thread.id}`) !== true;
    const section = resolveThreadListSection({ snoozed, settled, pinned: thread.pinnedAt != null });
    if (section === "pinned") pinned.push(thread);
    else if (section === "active") active.push(thread);
  }
  // Unpinned members of a pinned group list under Pinned and hold no place of their own.
  placePinnedGroups([...pinned], active);
  const threads = input.section === "pinned" ? pinned : active;
  const ordered =
    input.section === "pinned"
      ? sortSectionsReusingLast.pinned(threads)
      : sortSectionsReusingLast.active(threads, visible);
  const pending =
    input.pendingOrder?.section === input.section
      ? reconcilePendingThreadOrder(input.pendingOrder, ordered)
      : null;
  // Moves plan against the visible order, which keeps group members together.
  return [
    ...adjacentGroupMembers(
      applyPendingThreadOrder(ordered, input.section, pending),
      input.section !== "pinned",
    ),
  ];
}

// bottega: Unpinned active threads that follow a pinned group, matching threadListLayout's partitionThreadList.
export function getPinnedGroupFollowers(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly now: string;
  readonly queuedThreadKeys?: ReadonlySet<string>;
}): EnvironmentThreadShell[] {
  const queuedThreadKeys = input.queuedThreadKeys?.size ? input.queuedThreadKeys : undefined;
  const visible = input.threads.filter(
    (thread) => thread.archivedAt === null && isListedThreadLineage(thread.lineage),
  );
  const pinned: EnvironmentThreadShell[] = [];
  const active: EnvironmentThreadShell[] = [];
  for (const thread of visible) {
    const snoozed = effectiveSnoozed(thread, { now: input.now });
    const settled =
      thread.settledOverride === "settled" &&
      queuedThreadKeys?.has(`${thread.environmentId}:${thread.id}`) !== true;
    const section = resolveThreadListSection({ snoozed, settled, pinned: thread.pinnedAt != null });
    if (section === "pinned") pinned.push(thread);
    else if (section === "active") active.push(thread);
  }
  placePinnedGroups(pinned, active);
  return pinned.filter((thread) => thread.pinnedAt == null);
}

export interface ThreadListItem {
  readonly outline?: ThreadGroupRow | undefined;
  /** The last row its group's heading lists. */
  readonly groupEnd?: boolean;
  /** Its group holds the selected thread. */
  readonly groupActive?: boolean;
  readonly thread: EnvironmentThreadShell;
  readonly variant: "card" | "slim";
  readonly snoozed: boolean;
  readonly pinned: boolean;
  readonly wokeAt: string | null;
  readonly isLast: boolean;
}

export interface ThreadListLayout {
  readonly items: ThreadListItem[];
  readonly hiddenSettledCount: number;
  /** The settled rows the shelf may list, before its visible limit. */
  readonly listedSettledThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly workingCount: number;
  readonly workingShelfHeaderIndex: number | null;
  readonly snoozedCount: number;
  readonly snoozedShelfHeaderIndex: number | null;
  readonly settledCount: number;
  readonly settledShelfHeaderIndex: number | null;
  /** Arm a timeout here to repartition at snooze expiry rather than the next minute tick. */
  readonly nextSnoozeWakeAt: string | null;
  /** Threads listed only because their messages match the search. */
  readonly contentOnlyThreadKeys: ReadonlySet<string>;
  /** In list order. */
  readonly groupHeadings?: ReadonlyArray<ThreadListGroupHeadingPlacement>;
}

// bottega: Keep project headers with the other row types shared by Home and the sidebar.
export type ProjectFolderDot = "attention" | "failed" | "unread" | "working";

/** Most urgent status among hidden conversations in a project folder or collapsed group; idle and waiting stay quiet. */
export function resolveProjectFolderDot(
  threads: ReadonlyArray<ThreadListRowStatusInput>,
): ProjectFolderDot | null {
  let hasFailed = false;
  let hasUnread = false;
  let hasWorking = false;
  for (const thread of threads) {
    const status = resolveSharedThreadListRowStatus(thread);
    if (
      status === "input" ||
      status === "action" ||
      status === "approval" ||
      status === "request" ||
      status === "limited"
    ) {
      return "attention";
    }
    if (status === "failed") hasFailed = true;
    else if (status === "ready" && hasUnseenCompletion(thread)) hasUnread = true;
    else if (status === "working" || status === "preparing") hasWorking = true;
  }
  return hasFailed ? "failed" : hasUnread ? "unread" : hasWorking ? "working" : null;
}

export interface ThreadListGroupHeading {
  /** `group:<section>:<group id>`; a group with threads in two sections has a heading in each. */
  readonly key: string;
  readonly group: ThreadGroup;
  readonly section: ThreadListSection;
  readonly count: number;
  /** The shelf lists only some of the group's loaded threads, so the count reads "3+". */
  readonly partial: boolean;
  readonly collapsed: boolean;
  /** The group holds the selected thread. */
  readonly active: boolean;
  /** Only while collapsed: the most urgent state among the group's threads. */
  readonly dot: ProjectFolderDot | null;
  readonly pullRequestCount: number;
  /** Every thread under a Snoozed heading wakes at this time. */
  readonly sharedWakeAt: string | null;
  /** The machines of the threads under the heading, sorted. */
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  /** Keys (`environmentId:threadId`) of the threads under the heading, in list order. */
  readonly threadKeys: ReadonlyArray<string>;
  // bottega: Single-row non-splitting mobile group projection metadata.
  readonly mobileGroup?: MobileThreadGroupSummary | undefined;
}

export type ThreadGroupHeadingAction = "pin" | "settle" | "snooze" | "wake";

export type ThreadGroupHeadingActionPlan =
  | {
      readonly kind: "pin" | "unpin" | "settle" | "unsettle" | "snooze" | "unsnooze";
      readonly threads: ReadonlyArray<EnvironmentThreadShell>;
    }
  /** A thread under the heading cannot snooze yet, so the group keeps its threads together. */
  | {
      readonly kind: "cannot-snooze";
      readonly thread: EnvironmentThreadShell;
      /** Why, for the alert. */
      readonly reason: string;
    };

// The order canSnooze checks in: what waits on the user, then a guest's message, then a turn starting.
function snoozeBlockedReason(thread: EnvironmentThreadShell) {
  const request = thread.source?.pendingRuntimeRequest;
  if (
    thread.hasPendingApprovals ||
    thread.pendingSubagentRequest != null ||
    (request != null && request.kind !== "user_input")
  ) {
    return msg("This thread is waiting on you. Respond to the pending request before snoozing it.");
  }
  if ((thread.pendingGuestMessageCount ?? 0) > 0) {
    return msg("A guest sent this thread a message. Review it before snoozing the thread.");
  }
  return msg("This thread is still starting a turn. Try again once it's running.");
}

/** Which of a group heading's menu items this connection may use on every machine under it. */
export function threadGroupHeadingPermissions(input: {
  readonly heading: Pick<ThreadListGroupHeading, "environmentIds">;
  readonly canOperate: (environmentId: EnvironmentId) => boolean;
  /** Settle, snooze and their undo, which a triage-only connection may also do. */
  readonly canTriage: (environmentId: EnvironmentId) => boolean;
  readonly pinningEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozeEnvironmentIds: ReadonlySet<EnvironmentId>;
}) {
  const every = (allowed: (environmentId: EnvironmentId) => boolean) =>
    input.heading.environmentIds.every(allowed);
  return {
    canEdit: every(input.canOperate),
    canPin: every((id) => input.canOperate(id) && input.pinningEnvironmentIds.has(id)),
    canSettle: every((id) => input.canTriage(id) && input.settlementEnvironmentIds.has(id)),
    canSnooze: every((id) => input.canTriage(id) && input.snoozeEnvironmentIds.has(id)),
  };
}

/**
 * What a group heading's menu item does to the current threads under it, as the web sidebar's
 * group menu does: Pin and Settle turn into Unpin and Reopen in their own sections.
 */
export function resolveThreadGroupHeadingAction(input: {
  readonly heading: Pick<ThreadListGroupHeading, "section" | "group" | "threadKeys">;
  readonly action: ThreadGroupHeadingAction;
  /** Every loaded thread shell. */
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: string;
}): ThreadGroupHeadingActionPlan {
  const { heading, action } = input;
  const byKey = new Map<string, EnvironmentThreadShell>(
    input.threads.map((thread) => [`${thread.environmentId}:${thread.id}`, thread]),
  );
  // In the heading's order, so pinning keeps the group's order. The keys date from the last
  // render, so a thread that has since left the group is dropped.
  const members = heading.threadKeys.flatMap((key) => {
    const thread = byKey.get(key);
    return thread?.group?.id === heading.group.id ? [thread] : [];
  });
  switch (action) {
    case "pin":
      return {
        kind: heading.section === "pinned" ? "unpin" : "pin",
        threads: threadGroupPinTargets(
          { section: heading.section, groupId: heading.group.id },
          members,
          pinnedThreadsByGroup(input.threads),
        ),
      };
    case "settle":
      return { kind: heading.section === "settled" ? "unsettle" : "settle", threads: members };
    case "wake":
      return { kind: "unsnooze", threads: members };
    case "snooze": {
      const blocked = members.find((thread) => !canSnooze(thread, { now: input.now }));
      return blocked
        ? { kind: "cannot-snooze", thread: blocked, reason: snoozeBlockedReason(blocked) }
        : { kind: "snooze", threads: members };
    }
  }
}

export interface ThreadListGroupHeadingPlacement {
  /** Lists before `items[index]`, or last in its section when no row of the section follows. */
  readonly index: number;
  readonly heading: ThreadListGroupHeading;
}

export interface ThreadListGroupListItem {
  readonly type: "group";
  readonly key: string;
  readonly heading: ThreadListGroupHeading;
  readonly sharedWakeLabelText: string | undefined;
  // bottega: Single-row mobile group workspace model, folder flag, and minute-keyed snooze state.
  readonly mobileGroup?: MobileThreadGroupRowModel | undefined;
  readonly inProjectFolder?: boolean | undefined;
  readonly snoozePresetMinute?: string | undefined;
  readonly showTrailingDivider?: boolean | undefined;
}

export function threadGroupHeadingsEqual(a: ThreadListGroupHeading, b: ThreadListGroupHeading) {
  return (
    a.key === b.key &&
    sameThreadGroup(a.group, b.group) &&
    a.count === b.count &&
    a.partial === b.partial &&
    a.collapsed === b.collapsed &&
    a.active === b.active &&
    a.dot === b.dot &&
    a.pullRequestCount === b.pullRequestCount &&
    a.sharedWakeAt === b.sharedWakeAt &&
    a.environmentIds.join("\n") === b.environmentIds.join("\n") &&
    a.threadKeys.join("\n") === b.threadKeys.join("\n")
  );
}

/**
 * Headings for the groups in one section's rows, and the rows left once collapsed groups hide
 * theirs. A collapsed group still lists the selected thread. `loaded` is every loaded thread of
 * the shelf when `threads` shows part of it.
 */
export function layoutThreadGroupSection(input: {
  readonly groupIcons?: ReturnType<typeof threadGroupIcons>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly loaded?: ReadonlyArray<EnvironmentThreadShell>;
  readonly section: ThreadListSection;
  /** The list index of the section's first row. */
  readonly startIndex: number;
  readonly toggledGroupKeys: ReadonlySet<string> | undefined;
  readonly selectedThreadKey: string | null;
}) {
  const { threads, section } = input;
  const groups = threadGroups(threads);
  const headings: ThreadListGroupHeadingPlacement[] = [];
  const ends = new Set<EnvironmentThreadShell>();
  const activeIds = new Set<string>();
  if (groups.size === 0) return { threads, outlines: null, headings, ends, activeIds };
  const loadedGroups =
    input.loaded === undefined || input.loaded === threads ? null : threadGroups(input.loaded);
  const groupIcons = input.groupIcons ?? threadGroupIcons(threads);
  const outlines = threadGroupRows(threads, groupIcons);
  const shown: EnvironmentThreadShell[] = [];
  const collapsedIds = new Set<string>();
  for (const thread of threads) {
    const key = `${thread.environmentId}:${thread.id}`;
    const group = thread.group;
    if (!group) {
      shown.push(thread);
      continue;
    }
    const members = groups.get(group.id);
    if (members) {
      groups.delete(group.id);
      const collapsed = threadGroupCollapsed(section, group.id, input.toggledGroupKeys);
      if (collapsed) collapsedIds.add(group.id);
      const wake = members[0]!.snoozedUntil ?? null;
      const selected = members.find(
        (member) => `${member.environmentId}:${member.id}` === input.selectedThreadKey,
      );
      const last = collapsed ? selected : members.at(-1);
      if (last) ends.add(last);
      if (selected) activeIds.add(group.id);
      const icon = groupIcons.get(group.id);
      headings.push({
        index: input.startIndex + shown.length,
        heading: {
          key: `group:${section}:${group.id}`,
          group: icon ? { ...group, icon } : group,
          section,
          count: members.length,
          partial: (loadedGroups?.get(group.id)?.length ?? 0) > members.length,
          collapsed,
          active: selected !== undefined,
          dot: collapsed ? resolveProjectFolderDot(members) : null,
          pullRequestCount: threadGroupPullRequestCount(members),
          sharedWakeAt:
            section === "snoozed" && members.every((member) => member.snoozedUntil === wake)
              ? wake
              : null,
          environmentIds: [...new Set(members.map((member) => member.environmentId))].sort(),
          threadKeys: members.map((member) => `${member.environmentId}:${member.id}`),
        },
      });
    }
    if (!collapsedIds.has(group.id) || key === input.selectedThreadKey) shown.push(thread);
  }
  return { threads: shown, outlines, headings, ends, activeIds };
}

/**
 * Interleaves group headings with the thread rows of one or more adjacent sections, the rows
 * at `start` up to `end` of `rows`. Headings of other sections are left out.
 */
export function withThreadGroupHeadings<Row>(
  rows: ReadonlyArray<Row>,
  start: number,
  end: number,
  headings: ReadonlyArray<ThreadListGroupHeadingPlacement>,
  sections: ReadonlyArray<ThreadListSection>,
  toItem: (heading: ThreadListGroupHeading) => ThreadListGroupListItem,
): Array<Row | ThreadListGroupListItem> {
  const listed = headings.filter((placement) => sections.includes(placement.heading.section));
  if (listed.length === 0) return rows.slice(start, end);
  const out: Array<Row | ThreadListGroupListItem> = [];
  let next = 0;
  for (let index = start; index <= end; index += 1) {
    while (next < listed.length && listed[next]!.index <= index) {
      out.push(toItem(listed[next]!.heading));
      next += 1;
    }
    if (index < end) out.push(rows[index]!);
  }
  return out;
}

export interface ProjectFolderListItem {
  readonly type: "project-folder";
  readonly key: string;
  readonly scope: HomeProjectScope;
  readonly hiddenCount: number;
  readonly dot: ProjectFolderDot | null;
  readonly expanded: boolean;
  // bottega: Proximity-aware top break so consecutive collapsed folders stay contiguous without 20pt dead gaps.
  readonly topBreak?: MobileSectionTopBreak | undefined;
}

export interface ThreadListThreadListItem {
  readonly type: "thread";
  // bottega: Folder rows share thread actions but use a compact title and status.
  readonly inProjectFolder?: boolean;
  readonly key: string;
  readonly item: ThreadListItem;
  readonly snoozeWakeLabelText: string | undefined;
  readonly timeLabel: string;
  readonly showTrailingDivider: boolean;
  /** Include queued state in item equality; outbox writes do not update thread shells. */
  readonly hasQueuedMessages: boolean;
  readonly reorderSupported: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
}

export interface ThreadListPendingListItem {
  readonly type: "pending";
  // bottega: Drafts and offline sends can appear inside their project folder.
  readonly inProjectFolder?: boolean;
  readonly key: string;
  readonly pendingTask: PendingNewTask;
  readonly showPendingDivider: boolean;
  // bottega: Proximity-aware topBreak for the Unsent divider so drafts at index 0 omit a top hairline.
  readonly pendingTopBreak?: MobileSectionTopBreak | undefined;
  readonly showTrailingDivider: boolean;
}

// bottega: Collapsible Pinned section header and Inbox section divider for Route C home/sidebar lists.
export interface ThreadListPinnedShelfListItem {
  readonly type: "pinned-shelf";
  readonly key: "pinned-shelf";
  readonly count: number;
  readonly expanded: boolean;
  readonly disabled: boolean;
  readonly topBreak?: MobileSectionTopBreak | undefined;
}

export interface ThreadListInboxShelfListItem {
  readonly type: "inbox-shelf";
  readonly key: "inbox-shelf";
  readonly topBreak?: MobileSectionTopBreak | undefined;
}

export interface ThreadListWorkingShelfListItem {
  readonly type: "working-shelf";
  readonly key: "working-shelf";
  readonly count: number;
  readonly expanded: boolean;
  readonly disabled: boolean;
  // bottega: Proximity-aware top break for consecutive utility shelves.
  readonly topBreak?: MobileSectionTopBreak | undefined;
}

export interface ThreadListSnoozedShelfListItem {
  readonly type: "snoozed-shelf";
  readonly key: "snoozed-shelf";
  readonly count: number;
  readonly expanded: boolean;
  /** Include disabled state in item equality; recycled cells ignore render-closure updates. */
  readonly disabled: boolean;
  // bottega: Proximity-aware top break for consecutive utility shelves.
  readonly topBreak?: MobileSectionTopBreak | undefined;
}

export interface ThreadListSettledShelfListItem {
  readonly type: "settled-shelf";
  readonly key: "settled-shelf";
  readonly count: number;
  readonly expanded: boolean;
  readonly disabled: boolean;
  // bottega: Proximity-aware top break for consecutive utility shelves.
  readonly topBreak?: MobileSectionTopBreak | undefined;
}

export type ThreadListListItem =
  | ProjectFolderListItem
  | ThreadListPinnedShelfListItem
  | ThreadListInboxShelfListItem
  | ThreadListThreadListItem
  | ThreadListGroupListItem
  | ThreadListPendingListItem
  | ThreadListWorkingShelfListItem
  | ThreadListSnoozedShelfListItem
  | ThreadListSettledShelfListItem;

export function isThreadListListItem(value: {
  readonly type: string;
}): value is ThreadListListItem {
  return (
    value.type === "project-folder" ||
    value.type === "pinned-shelf" ||
    value.type === "inbox-shelf" ||
    value.type === "thread" ||
    value.type === "group" ||
    value.type === "pending" ||
    value.type === "working-shelf" ||
    value.type === "snoozed-shelf" ||
    value.type === "settled-shelf"
  );
}

/** Compare rebuilt items by content so minute ticks and partition runs do not re-render every mounted row. */
export function threadListListItemsAreEqual(
  previous: ThreadListListItem,
  item: ThreadListListItem,
): boolean {
  switch (item.type) {
    // bottega: Refresh a recycled header when its project, fallback icon source, status dot, hidden count, or topBreak changes.
    case "project-folder":
      return (
        previous.type === "project-folder" &&
        previous.key === item.key &&
        previous.scope === item.scope &&
        previous.hiddenCount === item.hiddenCount &&
        previous.dot === item.dot &&
        previous.expanded === item.expanded &&
        previous.topBreak === item.topBreak
      );
    case "thread":
      return (
        previous.type === "thread" &&
        previous.inProjectFolder === item.inProjectFolder &&
        previous.key === item.key &&
        previous.item.thread === item.item.thread &&
        groupRowsEqual(previous.item.outline, item.item.outline) &&
        previous.item.groupEnd === item.item.groupEnd &&
        previous.item.groupActive === item.item.groupActive &&
        previous.item.variant === item.item.variant &&
        previous.item.snoozed === item.item.snoozed &&
        previous.item.pinned === item.item.pinned &&
        previous.item.wokeAt === item.item.wokeAt &&
        previous.snoozeWakeLabelText === item.snoozeWakeLabelText &&
        previous.timeLabel === item.timeLabel &&
        previous.showTrailingDivider === item.showTrailingDivider &&
        previous.hasQueuedMessages === item.hasQueuedMessages &&
        previous.reorderSupported === item.reorderSupported &&
        previous.canMoveUp === item.canMoveUp &&
        previous.canMoveDown === item.canMoveDown
      );
    case "group":
      return (
        previous.type === "group" &&
        previous.sharedWakeLabelText === item.sharedWakeLabelText &&
        // bottega: Compare single-row mobile group fields for recycled LegendList cells.
        previous.inProjectFolder === item.inProjectFolder &&
        previous.snoozePresetMinute === item.snoozePresetMinute &&
        previous.showTrailingDivider === item.showTrailingDivider &&
        mobileThreadGroupModelsEqual(previous.mobileGroup, item.mobileGroup) &&
        threadGroupHeadingsEqual(previous.heading, item.heading)
      );
    case "pending":
      return (
        previous.type === "pending" &&
        previous.inProjectFolder === item.inProjectFolder &&
        previous.key === item.key &&
        previous.pendingTask === item.pendingTask &&
        previous.showPendingDivider === item.showPendingDivider &&
        // bottega: Re-render recycled Unsent headers when proximity spacing changes.
        previous.pendingTopBreak === item.pendingTopBreak &&
        previous.showTrailingDivider === item.showTrailingDivider
      );
    // bottega: Compare Route C Pinned and Inbox section headers for recycled LegendList cells.
    case "pinned-shelf":
      return (
        previous.type === "pinned-shelf" &&
        previous.count === item.count &&
        previous.expanded === item.expanded &&
        previous.disabled === item.disabled &&
        previous.topBreak === item.topBreak
      );
    case "inbox-shelf":
      return previous.type === "inbox-shelf" && previous.topBreak === item.topBreak;
    case "working-shelf":
      return (
        previous.type === "working-shelf" &&
        previous.count === item.count &&
        previous.expanded === item.expanded &&
        previous.disabled === item.disabled &&
        // bottega: Re-render recycled shelf headers when proximity spacing changes.
        previous.topBreak === item.topBreak
      );
    case "snoozed-shelf":
      return (
        previous.type === "snoozed-shelf" &&
        previous.count === item.count &&
        previous.expanded === item.expanded &&
        previous.disabled === item.disabled &&
        // bottega: Re-render recycled shelf headers when proximity spacing changes.
        previous.topBreak === item.topBreak
      );
    case "settled-shelf":
      return (
        previous.type === "settled-shelf" &&
        previous.count === item.count &&
        previous.expanded === item.expanded &&
        previous.disabled === item.disabled &&
        // bottega: Re-render recycled shelf headers when proximity spacing changes.
        previous.topBreak === item.topBreak
      );
  }
}

// Shells are replaced on change, so a shell's status checks and parsed label time stay valid.
const threadTimeLabelSources = new WeakMap<
  EnvironmentThreadShell,
  {
    readonly variant: ThreadListItem["variant"];
    readonly snoozed: boolean;
    readonly timestamp: number | null;
  }
>();

function threadTimeLabelTimestamp(
  thread: EnvironmentThreadShell,
  variant: ThreadListItem["variant"],
  snoozed: boolean,
): number | null {
  const cached = threadTimeLabelSources.get(thread);
  if (cached?.variant === variant && cached.snoozed === snoozed) return cached.timestamp;
  const timestamp =
    variant === "card" &&
    (resolveThreadListRowStatus(thread) !== "ready" || threadHasUnseenCompletion(thread))
      ? null
      : Date.parse(
          (variant === "slim" && !snoozed ? resolveSettledThreadTimestamp(thread) : null) ??
            resolveThreadActivityTimestamp(thread) ??
            thread.createdAt,
        );
  threadTimeLabelSources.set(thread, { variant, snoozed, timestamp });
  return timestamp;
}

function createThreadListTimeLabelResolver(resolve: MessageResolver) {
  const elapsedLabels = new Map<number, string>();
  return (item: ThreadListItem, showSnoozeWakeLabel: boolean): string => {
    if (showSnoozeWakeLabel || (item.variant === "card" && item.wokeAt !== null)) return "";
    const timestamp = threadTimeLabelTimestamp(item.thread, item.variant, item.snoozed);
    if (timestamp === null) return "";
    const elapsedMs = relativeTimeElapsedMs(timestamp);
    if (elapsedMs === null) return "";
    let label = elapsedLabels.get(elapsedMs);
    if (label === undefined) {
      label = formatCompactRelativeElapsed(elapsedMs, resolve);
      elapsedLabels.set(elapsedMs, label);
    }
    return label;
  };
}

export function buildThreadListListItems(input: {
  readonly items: ReadonlyArray<ThreadListItem>;
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
  readonly workingCount?: number;
  readonly workingShelfExpanded?: boolean;
  readonly workingShelfHeaderIndex?: number | null;
  readonly snoozedCount?: number;
  readonly snoozedShelfExpanded?: boolean;
  readonly snoozedShelfHeaderIndex?: number | null;
  readonly settledCount?: number;
  readonly settledShelfExpanded?: boolean;
  readonly settledShelfHeaderIndex?: number | null;
  readonly snoozeLabelNow?: string;
  readonly snoozeEnvironmentIds?: ReadonlySet<EnvironmentId>;
  readonly pinReorderEnvironmentIds?: ReadonlySet<EnvironmentId>;
  readonly activeReorderEnvironmentIds?: ReadonlySet<EnvironmentId>;
  readonly workingShelfEnabled?: boolean;
  readonly queuedThreadKeys?: ReadonlySet<string>;
  readonly moveAvailability?: ReadonlyMap<string, ThreadMoveAvailability>;
  readonly shelfPreferencesLoading?: boolean;
  readonly groupHeadings?: ThreadListLayout["groupHeadings"];
  readonly resolve?: MessageResolver;
}): ThreadListListItem[] {
  const resolve = input.resolve ?? mSource;
  const timeLabel = createThreadListTimeLabelResolver(resolve);
  const queuedThreadKeys = input.queuedThreadKeys?.size ? input.queuedThreadKeys : undefined;
  const headings = input.groupHeadings ?? [];
  // A Snoozed heading that shows one wake time for its rows replaces their own labels.
  const sharedWakeGroups = new Set(
    headings.flatMap(({ heading }) => (heading.sharedWakeAt !== null ? [heading.group.id] : [])),
  );
  const threadItems = input.items.map((item): ThreadListListItem => {
    const snoozeWakeLabelText =
      item.snoozed &&
      item.thread.snoozedUntil != null &&
      input.snoozeLabelNow !== undefined &&
      !(item.thread.group && sharedWakeGroups.has(item.thread.group.id))
        ? snoozeWakeLabel(item.thread.snoozedUntil, { now: input.snoozeLabelNow }, resolve)
        : undefined;
    const move =
      item.variant === "card"
        ? input.moveAvailability?.get(`${item.thread.environmentId}:${item.thread.id}`)
        : undefined;
    const reorderSupported =
      !item.snoozed &&
      (item.pinned
        ? input.pinReorderEnvironmentIds?.has(item.thread.environmentId) === true
        : input.workingShelfEnabled !== true &&
          input.activeReorderEnvironmentIds?.has(item.thread.environmentId) === true);
    return {
      type: "thread",
      key: `thread:${item.thread.environmentId}:${item.thread.id}`,
      item,
      snoozeWakeLabelText,
      timeLabel: timeLabel(item, snoozeWakeLabelText !== undefined),
      showTrailingDivider: false,
      hasQueuedMessages:
        queuedThreadKeys?.has(`${item.thread.environmentId}:${item.thread.id}`) === true,
      reorderSupported,
      canMoveUp: move?.canMoveUp === true,
      canMoveDown: move?.canMoveDown === true,
    };
  });
  const pendingItems = input.pendingTasks.map((pendingTask, index): ThreadListListItem => ({
    type: "pending",
    key: pendingTask.key,
    pendingTask,
    showPendingDivider: index === 0,
    showTrailingDivider: false,
  }));
  const workingCount = input.workingCount ?? 0;
  const workingShelfHeaderIndex = input.workingShelfHeaderIndex ?? null;
  const snoozedCount = input.snoozedCount ?? 0;
  const snoozedShelfHeaderIndex = input.snoozedShelfHeaderIndex ?? null;
  const settledCount = input.settledCount ?? 0;
  const settledShelfHeaderIndex = input.settledShelfHeaderIndex ?? null;
  const snoozedEnd = settledShelfHeaderIndex ?? threadItems.length;
  const workingEnd = snoozedShelfHeaderIndex ?? snoozedEnd;
  const activeEnd = workingShelfHeaderIndex ?? workingEnd;
  const shelfDisabled = input.shelfPreferencesLoading === true;
  const toGroupItem = (heading: ThreadListGroupHeading): ThreadListGroupListItem => {
    // bottega: Build single-row mobile group items with condensed urgency subtitles and snooze state.
    if (heading.mobileGroup) {
      return buildMobileGroupListItem({
        heading,
        summary: heading.mobileGroup,
        snoozeLabelNow: input.snoozeLabelNow,
        snoozeEnvironmentIds: input.snoozeEnvironmentIds,
        resolve,
      });
    }
    return {
      type: "group",
      key: heading.key,
      heading,
      sharedWakeLabelText:
        heading.sharedWakeAt !== null && input.snoozeLabelNow !== undefined
          ? snoozeWakeLabel(heading.sharedWakeAt, { now: input.snoozeLabelNow }, resolve)
          : undefined,
    };
  };
  const section = (start: number, end: number, sections: ReadonlyArray<ThreadListSection>) =>
    withThreadGroupHeadings(threadItems, start, end, headings, sections, toGroupItem);
  const result: ThreadListListItem[] = [
    ...pendingItems,
    ...section(0, activeEnd, ["pinned", "active"]),
  ];
  if (workingShelfHeaderIndex !== null && workingCount > 0) {
    result.push({
      type: "working-shelf",
      key: "working-shelf",
      count: workingCount,
      expanded: input.workingShelfExpanded === true,
      disabled: shelfDisabled,
    });
    result.push(...section(workingShelfHeaderIndex, workingEnd, ["working"]));
  }
  if (snoozedShelfHeaderIndex !== null && snoozedCount > 0) {
    result.push({
      type: "snoozed-shelf",
      key: "snoozed-shelf",
      count: snoozedCount,
      expanded: input.snoozedShelfExpanded === true,
      disabled: shelfDisabled,
    });
    result.push(...section(snoozedShelfHeaderIndex, snoozedEnd, ["snoozed"]));
  }
  if (settledShelfHeaderIndex !== null && settledCount > 0) {
    result.push({
      type: "settled-shelf",
      key: "settled-shelf",
      count: settledCount,
      expanded: input.settledShelfExpanded !== false,
      disabled: shelfDisabled,
    });
    result.push(...section(settledShelfHeaderIndex, threadItems.length, ["settled"]));
  }
  return result.map((entry, index) => {
    const isRow =
      entry.type === "thread" ||
      entry.type === "pending" ||
      // bottega: Treat single-row mobile groups like standalone rows for trailing dividers.
      (entry.type === "group" && entry.mobileGroup !== undefined);
    if (!isRow) return entry;
    const next = result[index + 1];
    const showTrailingDivider =
      next?.type === "thread" ||
      (next?.type === "group" && next.mobileGroup !== undefined) ||
      (next?.type === "pending" && !next.showPendingDivider);
    return showTrailingDivider === entry.showTrailingDivider
      ? entry
      : { ...entry, showTrailingDivider };
  });
}

const sortSettledThreadsReusingLast = createMemoizedSettledThreadSorter<EnvironmentThreadShell>();
const sortSectionsReusingLast = createMemoizedSectionThreadSorters<EnvironmentThreadShell>();

export function buildThreadListItems(input: {
  readonly pendingOrder?: PendingThreadOrder | null;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs?: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
  }> | null;
  readonly searchQuery: string;
  readonly messageMatches?: ThreadListMessageMatches;
  readonly projectTitleByKey?: ReadonlyMap<string, string>;
  readonly environmentLabelById?: ReadonlyMap<EnvironmentId, string>;
  readonly settledLimit?: number;
  readonly now: string;
  // bottega: Inside project folders, order conversations by the user's latest send.
  readonly sortActiveBySend?: boolean;
  readonly workingShelfEnabled?: boolean;
  readonly workingShelfExpanded?: boolean;
  readonly isWorking?: (thread: EnvironmentThreadShell) => boolean;
  readonly inboxReturnAt?: (thread: EnvironmentThreadShell) => number | undefined;
  readonly snoozedShelfExpanded?: boolean;
  readonly settledShelfExpanded?: boolean;
  readonly selectedThreadKey?: string | null;
  readonly queuedThreadKeys?: ReadonlySet<string>;
  /** Whether the shelf may list a settled row yet; older settled rows load in pages. */
  readonly isListedSettled?: (thread: EnvironmentThreadShell) => boolean;
  /** Settled threads in scope that are not local (older settled threads not loaded). */
  readonly unloadedSettledCount?: number;
  /** Groups toggled away from how their section starts (see threadGroupCollapseKey). */
  readonly toggledGroupKeys?: ReadonlySet<string>;
}): ThreadListLayout {
  const now = input.now;
  const pending =
    input.pendingOrder == null
      ? null
      : reconcilePendingThreadOrder(
          input.pendingOrder,
          getThreadListOrderedSection({
            ...input,
            section: input.pendingOrder.section,
            pendingOrder: null,
          }),
        );
  const query = foldSearchQuery(input.searchQuery);
  const nowMs = Date.parse(now);
  const projectKeys = input.projectRefs
    ? new Set(input.projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`))
    : null;

  const workingShelfEnabled = input.workingShelfEnabled === true;
  const pinned: EnvironmentThreadShell[] = [];
  const active: EnvironmentThreadShell[] = [];
  const working: EnvironmentThreadShell[] = [];
  const settled: EnvironmentThreadShell[] = [];
  const snoozed: EnvironmentThreadShell[] = [];
  let nextSnoozeWakeAt: string | null = null;
  const queuedThreadKeys = input.queuedThreadKeys?.size ? input.queuedThreadKeys : undefined;
  const listedThreads = input.threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      isListedThreadLineage(thread.lineage) &&
      (input.environmentId === null || thread.environmentId === input.environmentId) &&
      (projectKeys === null || projectKeys.has(`${thread.environmentId}:${thread.projectId}`)),
  );
  // The same matches as the command palette, typo fallback included. Only
  // searchable threads are ranked: a hidden exact match must not turn typos off.
  const searchResult =
    query.length > 0
      ? searchThreadList(
          filterSearchableThreads(listedThreads),
          input.searchQuery,
          input.messageMatches,
          nowMs,
          {
            ...(input.projectTitleByKey === undefined
              ? {}
              : {
                  projectTitleOf: (thread) =>
                    input.projectTitleByKey?.get(`${thread.environmentId}:${thread.projectId}`) ??
                    null,
                }),
            ...(input.environmentLabelById === undefined
              ? {}
              : {
                  environmentLabelOf: (thread) =>
                    input.environmentLabelById?.get(thread.environmentId) ?? null,
                }),
          },
        )
      : null;
  const searchResultThreads = searchResult === null ? null : new Set(searchResult.results);
  // Threads listed only because their messages match; only their rows show
  // the message and open at it.
  const contentOnlyThreadKeys = new Set(
    (searchResult?.contentMatches ?? []).map((thread) =>
      threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
    ),
  );
  // bottega: Project grouped threads into single non-splitting mobile rows whenever thread.group is present.
  if (searchResult === null && listedThreads.some((thread) => thread.group != null)) {
    return projectMobileGroupedThreadList({
      allThreads: input.threads,
      listedThreads,
      now,
      pendingOrder: pending,
      sortActiveBySend: input.sortActiveBySend,
      workingShelfEnabled,
      workingShelfExpanded: input.workingShelfExpanded,
      isWorking: input.isWorking,
      inboxReturnAt: input.inboxReturnAt,
      snoozedShelfExpanded: input.snoozedShelfExpanded,
      settledShelfExpanded: input.settledShelfExpanded,
      selectedThreadKey: input.selectedThreadKey,
      queuedThreadKeys,
      settledLimit: input.settledLimit,
      isListedSettled: input.isListedSettled,
      unloadedSettledCount: input.unloadedSettledCount,
      resolveWokeAt: resolveThreadListWokeAt,
      sortSettled: sortSettledThreadsReusingLast,
    });
  }
  for (const thread of listedThreads) {
    if (searchResultThreads !== null && !searchResultThreads.has(thread)) {
      continue;
    }
    if (effectiveSnoozed(thread, { now })) {
      snoozed.push(thread);
      if (
        thread.snoozedUntil != null &&
        (nextSnoozeWakeAt === null ||
          parseTimestampMs(thread.snoozedUntil) < parseTimestampMs(nextSnoozeWakeAt))
      ) {
        nextSnoozeWakeAt = thread.snoozedUntil;
      }
      continue;
    }
    const hasQueuedMessages =
      queuedThreadKeys?.has(`${thread.environmentId}:${thread.id}`) === true;
    if (thread.settledOverride === "settled" && !hasQueuedMessages) {
      settled.push(thread);
    } else if (thread.pinnedAt != null) {
      pinned.push(thread);
    } else if (
      workingShelfEnabled &&
      !thread.group &&
      (input.isWorking ?? isThreadWorking)(thread)
    ) {
      working.push(thread);
    } else {
      active.push(thread);
    }
  }

  if (searchResult !== null) {
    // Searching lists every match by rank across shelves, as the palette and
    // the web sidebar do, then threads listed for their messages in the
    // server's order. Each row keeps its shelf's look.
    const slim = new Set([...snoozed, ...settled]);
    const snoozedThreads = new Set(snoozed);
    const pinnedThreads = new Set(pinned);
    const { results } = searchResult;
    return {
      items: results.map((thread, index) => ({
        thread,
        variant: slim.has(thread) ? "slim" : "card",
        snoozed: snoozedThreads.has(thread),
        // A pinned group brings its unpinned members into Pinned.
        pinned: pinnedThreads.has(thread) && thread.pinnedAt != null,
        wokeAt: slim.has(thread) ? null : resolveThreadListWokeAt(thread, { now }),
        isLast: index === results.length - 1,
      })),
      hiddenSettledCount: 0,
      listedSettledThreads: [],
      workingCount: 0,
      workingShelfHeaderIndex: null,
      snoozedCount: 0,
      snoozedShelfHeaderIndex: null,
      settledCount: 0,
      settledShelfHeaderIndex: null,
      nextSnoozeWakeAt,
      contentOnlyThreadKeys,
    };
  }

  placePinnedGroups(pinned, active);
  // A pending reorder can split a group, so its members are put back together.
  const orderedPinned = adjacentGroupMembers(
    applyPendingThreadOrder(sortSectionsReusingLast.pinned(pinned), "pinned", pending),
  );
  const orderedActive = adjacentGroupMembers(
    input.sortActiveBySend
      ? sortWorkingThreadsBySend(active)
      : workingShelfEnabled
        ? sortInboxThreadsByReturn(active, input.inboxReturnAt, listedThreads)
        : applyPendingThreadOrder(
            sortSectionsReusingLast.active(active, listedThreads),
            "active",
            pending,
          ),
    true,
  );
  const orderedWorking = adjacentGroupMembers(sortWorkingThreadsBySend(working), true);
  const orderedSnoozed = adjacentGroupMembers(
    [...snoozed].sort(
      (left, right) =>
        parseTimestampMs(left.snoozedUntil ?? "") - parseTimestampMs(right.snoozedUntil ?? ""),
    ),
    true,
  );
  const selectedThreadKey = input.selectedThreadKey ?? null;
  const visibleWorking =
    input.workingShelfExpanded === true
      ? orderedWorking
      : orderedWorking.filter(
          (thread) => `${thread.environmentId}:${thread.id}` === selectedThreadKey,
        );
  const visibleSnoozed =
    input.snoozedShelfExpanded === true
      ? orderedSnoozed
      : orderedSnoozed.filter(
          (thread) => `${thread.environmentId}:${thread.id}` === selectedThreadKey,
        );
  const orderedSettled = sortSettledThreadsReusingLast(settled);
  const listedSettled =
    input.isListedSettled === undefined
      ? orderedSettled
      : orderedSettled.filter(input.isListedSettled);
  const settledTotal = orderedSettled.length + (input.unloadedSettledCount ?? 0);
  const settledLimit = input.settledLimit ?? Number.POSITIVE_INFINITY;
  const limitedSettled =
    listedSettled.length > settledLimit ? listedSettled.slice(0, settledLimit) : listedSettled;
  const selectedSettled =
    selectedThreadKey === null ||
    limitedSettled.some((thread) => `${thread.environmentId}:${thread.id}` === selectedThreadKey)
      ? undefined
      : orderedSettled.find(
          (thread) => `${thread.environmentId}:${thread.id}` === selectedThreadKey,
        );
  const pagedSettled = adjacentGroupMembers(
    selectedSettled === undefined ? limitedSettled : [...limitedSettled, selectedSettled],
  );
  const visibleSettled =
    input.settledShelfExpanded !== false
      ? pagedSettled
      : pagedSettled.filter(
          (thread) => `${thread.environmentId}:${thread.id}` === selectedThreadKey,
        );

  const items: ThreadListItem[] = [];
  const groupHeadings: ThreadListGroupHeadingPlacement[] = [];
  const groupIcons = threadGroupIcons(input.threads);
  const push = (
    section: ThreadListSection,
    listed: ReadonlyArray<EnvironmentThreadShell>,
    shape: Pick<ThreadListItem, "variant" | "snoozed" | "pinned">,
    loaded: ReadonlyArray<EnvironmentThreadShell> | null = listed,
  ) => {
    // A closed shelf keeps only the open thread. Its group cannot expand until the shelf opens.
    const grouped =
      loaded === null
        ? { threads: listed, outlines: null, headings: [], ends: null, activeIds: null }
        : layoutThreadGroupSection({
            threads: listed,
            groupIcons,
            loaded,
            section,
            startIndex: items.length,
            toggledGroupKeys: input.toggledGroupKeys,
            selectedThreadKey,
          });
    groupHeadings.push(...grouped.headings);
    for (const thread of grouped.threads) {
      items.push({
        thread,
        outline: grouped.outlines?.get(thread),
        ...(grouped.ends?.has(thread) ? { groupEnd: true } : {}),
        ...(thread.group && grouped.activeIds?.has(thread.group.id) ? { groupActive: true } : {}),
        ...shape,
        // A pinned group brings its unpinned members into Pinned.
        pinned: shape.pinned && thread.pinnedAt != null,
        wokeAt: shape.variant !== "slim" ? resolveThreadListWokeAt(thread, { now }) : null,
        isLast: false,
      });
    }
  };
  push("pinned", orderedPinned, { variant: "card", snoozed: false, pinned: true });
  // bottega: Project folders list active threads under project headers without active group headings.
  push(
    "active",
    orderedActive,
    { variant: "card", snoozed: false, pinned: false },
    input.sortActiveBySend ? null : orderedActive,
  );
  const workingShelfHeaderIndex = orderedWorking.length > 0 ? items.length : null;
  push(
    "working",
    visibleWorking,
    { variant: "card", snoozed: false, pinned: false },
    input.workingShelfExpanded === true ? orderedWorking : null,
  );
  const snoozedShelfHeaderIndex = orderedSnoozed.length > 0 ? items.length : null;
  push(
    "snoozed",
    visibleSnoozed,
    { variant: "slim", snoozed: true, pinned: false },
    input.snoozedShelfExpanded === true ? orderedSnoozed : null,
  );
  const settledShelfHeaderIndex = settledTotal > 0 ? items.length : null;
  push(
    "settled",
    visibleSettled,
    { variant: "slim", snoozed: false, pinned: false },
    input.settledShelfExpanded !== false ? orderedSettled : null,
  );
  const last = items.at(-1);
  if (last) {
    items[items.length - 1] = { ...last, isLast: true };
  }
  return {
    items,
    hiddenSettledCount: Math.max(0, settledTotal - pagedSettled.length),
    listedSettledThreads: listedSettled,
    workingCount: orderedWorking.length,
    workingShelfHeaderIndex,
    snoozedCount: orderedSnoozed.length,
    snoozedShelfHeaderIndex,
    settledCount: settledTotal,
    settledShelfHeaderIndex,
    nextSnoozeWakeAt,
    contentOnlyThreadKeys,
    groupHeadings,
  };
}

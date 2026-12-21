/**
 * [INPUT]: Partitioned sidebar threads, environment thread-group flags, workspace layout settings, and project folder metadata.
 * [OUTPUT]: Pure gating, non-splitting single-row group projection, status aggregation, anchor resolution, action targets, and project-folder placement.
 * [POS]: Core pure logic for Phase 1 Multi-column × Thread groups sidebar integration.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroupPullRequestCount } from "@t3tools/client-runtime/state/thread-groups";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import {
  resolveDesktopWorkspaceLayout,
  type DesktopWorkspaceLayout,
  type EnvironmentId,
  type MultiColumnCrossProjectGroupPlacement,
  type ThreadGroup,
} from "@t3tools/contracts";

import { resolveThreadLastVisitedAt, sidebarFolderPreview } from "~/components/Sidebar.logic";

export type MultiColumnGroupSection = "pinned" | "active" | "snoozed" | "settled";

export type MultiColumnGroupMemberState = "active" | "snoozed" | "settled";

const MULTI_COLUMN_GROUP_ROW_PREFIX = "mc-group:";

export function multiColumnGroupRowId(groupId: string): string {
  return `${MULTI_COLUMN_GROUP_ROW_PREFIX}${groupId}`;
}

// Lower is more urgent. Matches SidebarThreadGroup's HEADING_STATUS_RANK.
const MULTI_COLUMN_GROUP_STATUS_RANK: Partial<Record<ThreadListStatus, number>> = {
  input: 0,
  action: 0,
  approval: 1,
  request: 2,
  limited: 2,
  failed: 3,
  preparing: 4,
  working: 4,
  waiting: 5,
};

const MULTI_COLUMN_GROUP_UNREAD_DONE_RANK = 6;

export interface MultiColumnGroupHeadingStatus {
  readonly status: ThreadListStatus;
  readonly unread: boolean;
  readonly goal: boolean;
  readonly rank: number;
}

export type MultiColumnGroupThreadInput = Pick<
  EnvironmentThreadShell,
  | "id"
  | "environmentId"
  | "projectId"
  | "title"
  | "createdAt"
  | "updatedAt"
  | "archivedAt"
  | "pinnedAt"
  | "pinOrderKey"
  | "activeOrderKey"
  | "settledOverride"
  | "settledAt"
  | "unsettledAt"
  | "snoozedAt"
  | "snoozedUntil"
  | "lastVisitedAt"
  | "latestUserMessageAt"
  | "latestUserAuthoredMessageAt"
  | "latestRun"
  | "runtime"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingUserInputAt"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "blockedOnThreadWait"
  | "connectionPhase"
  | "remoteWorking"
  | "pendingBackgroundTasks"
  | "goal"
  | "group"
  | "modelSelection"
  | "pullRequests"
  | "linkedPullRequest"
  | "branchPullRequest"
> & {
  readonly source?: Pick<
    EnvironmentThreadShell["source"],
    "pendingRuntimeRequest" | "latestRunQuiet"
  >;
};

export interface MultiColumnFolderGroupInput {
  readonly projectKey: string;
  readonly memberProjectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: string;
  }>;
}

export interface MultiColumnSidebarGroupsGateInput {
  readonly desktopWorkspaceLayout: DesktopWorkspaceLayout;
  readonly topTabBarEnabled: boolean;
  readonly isMobile: boolean;
  readonly compactSheet: boolean;
  readonly threadGroupsHidden?: boolean | undefined;
  readonly isThreadGroupsEnabled: (environmentId: EnvironmentId) => boolean;
  readonly threads: ReadonlyArray<
    Pick<EnvironmentThreadShell, "environmentId" | "archivedAt" | "group">
  >;
}

export interface MultiColumnSidebarGroup<
  TThread extends MultiColumnGroupThreadInput = EnvironmentThreadShell,
> {
  readonly id: string;
  readonly group: ThreadGroup;
  readonly section: MultiColumnGroupSection;
  readonly members: readonly TThread[];
  readonly activeMemberCount: number;
  readonly snoozedMemberCount: number;
  readonly settledMemberCount: number;
  readonly pullRequestCount: number;
  readonly headingStatus: MultiColumnGroupHeadingStatus | null;
  /** Shared or nearest future wake time when section === "snoozed". */
  readonly wakeAt: string | null;
  /** Thread opened when clicking this group row. */
  readonly anchorThread: TThread;
  readonly anchorThreadKey: string;
  /** True when the currently open route thread belongs to this group. */
  readonly isActive: boolean;
  /** True when members span two or more distinct project folders/projects. */
  readonly isCrossProject: boolean;
  /** Earliest-created member used for primary-project placement. */
  readonly primaryMember: TThread;
  /** Assigned folder projectKey in Project folders mode, or null when in top Groups / inbox mode. */
  readonly folderProjectKey: string | null;
}

export type MultiColumnSidebarFolderEntry<
  TThread extends MultiColumnGroupThreadInput = EnvironmentThreadShell,
> =
  | { readonly kind: "group"; readonly group: MultiColumnSidebarGroup<TThread> }
  | { readonly kind: "thread"; readonly thread: TThread };

export interface MultiColumnSidebarProjectFolder<
  TFolderGroup extends MultiColumnFolderGroupInput,
  TThread extends MultiColumnGroupThreadInput = EnvironmentThreadShell,
> {
  readonly group: TFolderGroup;
  readonly collapsed: boolean;
  readonly entries: readonly MultiColumnSidebarFolderEntry<TThread>[];
  readonly hiddenEntries: readonly MultiColumnSidebarFolderEntry<TThread>[];
  /** Flattened member threads from hidden entries for collapsed folder status dot & count. */
  readonly hiddenThreads: readonly TThread[];
  readonly canShowLess: boolean;
}

export interface MultiColumnGroupActionTargets<TThread> {
  readonly pin: readonly TThread[];
  readonly unpin: readonly TThread[];
  readonly settle: readonly TThread[];
  readonly reopen: readonly TThread[];
  readonly snooze: readonly TThread[];
  readonly wake: readonly TThread[];
}

export interface MultiColumnSidebarProjection<
  TFolderGroup extends MultiColumnFolderGroupInput,
  TThread extends MultiColumnGroupThreadInput = EnvironmentThreadShell,
> {
  readonly active: boolean;
  readonly pinnedGroups: readonly MultiColumnSidebarGroup<TThread>[];
  readonly activeGroups: readonly MultiColumnSidebarGroup<TThread>[];
  readonly snoozedGroups: readonly MultiColumnSidebarGroup<TThread>[];
  readonly settledGroups: readonly MultiColumnSidebarGroup<TThread>[];
  readonly visibleSnoozedGroups: readonly MultiColumnSidebarGroup<TThread>[];
  readonly visibleSettledGroups: readonly MultiColumnSidebarGroup<TThread>[];
  readonly ungroupedPinnedThreads: readonly TThread[];
  readonly ungroupedActiveThreads: readonly TThread[];
  readonly ungroupedWorkingThreads: readonly TThread[];
  readonly visibleUngroupedWorkingThreads: readonly TThread[];
  readonly ungroupedSnoozedThreads: readonly TThread[];
  readonly ungroupedSettledThreads: readonly TThread[];
  readonly visibleUngroupedSnoozedThreads: readonly TThread[];
  readonly visibleUngroupedSettledThreads: readonly TThread[];
  readonly snoozedCount: number;
  readonly settledCount: number;
  readonly hiddenSettledCount: number;
  readonly topSectionGroups: readonly MultiColumnSidebarGroup<TThread>[];
  readonly projectFolders: readonly MultiColumnSidebarProjectFolder<TFolderGroup, TThread>[] | null;
  readonly groupById: ReadonlyMap<string, MultiColumnSidebarGroup<TThread>>;
  readonly orderedRowThreadKeys: readonly string[];
}

export interface ProjectMultiColumnSidebarInput<
  TFolderGroup extends MultiColumnFolderGroupInput,
  TThread extends MultiColumnGroupThreadInput = EnvironmentThreadShell,
> {
  readonly desktopWorkspaceLayout: DesktopWorkspaceLayout;
  readonly topTabBarEnabled: boolean;
  readonly isMobile: boolean;
  readonly compactSheet: boolean;
  readonly threadGroupsHidden?: boolean | undefined;
  readonly isThreadGroupsEnabled: (environmentId: EnvironmentId) => boolean;
  /** All unarchived, non-delegated threads across non-excluded environments (before project filter). */
  readonly allVisibleThreads?: readonly TThread[] | undefined;
  /** Threads within the current sidebar project/environment scope. */
  readonly scopedVisibleThreads: readonly TThread[];
  readonly pinnedThreads: readonly TThread[];
  readonly activeThreads: readonly TThread[];
  readonly workingThreads: readonly TThread[];
  readonly visibleWorkingThreads: readonly TThread[];
  readonly snoozedThreads: readonly TThread[];
  readonly settledThreads: readonly TThread[];
  readonly now: string;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
  readonly routeRowThreadKey: string | null;
  readonly parkedRouteThreadKey: string | null;
  readonly snoozedShelfExpanded: boolean;
  readonly settledShelfExpanded: boolean;
  readonly settledLimit: number;
  readonly isListedSettled?: ((thread: TThread) => boolean) | undefined;
  readonly unloadedSettledCount?: number | undefined;
  readonly folderGroups: readonly TFolderGroup[] | null;
  readonly keepEmptyFolders?: ((group: TFolderGroup) => boolean) | undefined;
  readonly isFolderCollapsed?: ((group: TFolderGroup) => boolean) | undefined;
  readonly isFolderShowAll?: ((group: TFolderGroup) => boolean) | undefined;
  readonly crossProjectGroupPlacement: MultiColumnCrossProjectGroupPlacement;
}

function threadKeyOf(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

function parseMs(timestamp: string | null | undefined): number {
  if (!timestamp) return Number.NaN;
  return Date.parse(timestamp);
}

function compareCreatedAsc(
  left: Pick<EnvironmentThreadShell, "createdAt" | "environmentId" | "id">,
  right: Pick<EnvironmentThreadShell, "createdAt" | "environmentId" | "id">,
): number {
  const leftMs = parseMs(left.createdAt);
  const rightMs = parseMs(right.createdAt);
  const leftValid = Number.isFinite(leftMs);
  const rightValid = Number.isFinite(rightMs);
  if (leftValid && rightValid && leftMs !== rightMs) return leftMs - rightMs;
  if (leftValid !== rightValid) return leftValid ? -1 : 1;
  return left.environmentId.localeCompare(right.environmentId) || left.id.localeCompare(right.id);
}

function compareTimestampDesc(left: string | null | undefined, right: string | null | undefined) {
  const leftMs = parseMs(left);
  const rightMs = parseMs(right);
  const leftValid = Number.isFinite(leftMs);
  const rightValid = Number.isFinite(rightMs);
  if (leftValid && rightValid && leftMs !== rightMs) return rightMs - leftMs;
  if (leftValid !== rightValid) return leftValid ? -1 : 1;
  return 0;
}

/**
 * Integrated single-row sidebar groups activate only on desktop/web wide Multi-column layout
 * when at least one unarchived visible thread belongs to a group on an environment with
 * `threadGroupsEnabled === true`.
 */
export function isMultiColumnSidebarGroupsActive(
  input: MultiColumnSidebarGroupsGateInput,
): boolean {
  if (input.threadGroupsHidden === true) return false;
  if (input.isMobile || input.compactSheet) return false;
  const layout = resolveDesktopWorkspaceLayout({
    desktopWorkspaceLayout: input.desktopWorkspaceLayout,
    topTabBarEnabled: input.topTabBarEnabled,
  });
  if (layout !== "multi-column") return false;
  return input.threads.some(
    (thread) =>
      thread.archivedAt === null &&
      thread.group != null &&
      input.isThreadGroupsEnabled(thread.environmentId),
  );
}

export function resolveMultiColumnGroupMemberState(
  thread: Pick<
    MultiColumnGroupThreadInput,
    | "settledOverride"
    | "snoozedUntil"
    | "snoozedAt"
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingUserInputAt"
    | "pendingSubagentRequest"
    | "pendingGuestMessageCount"
    | "latestUserMessageAt"
    | "latestRun"
    | "runtime"
    | "source"
  >,
  now: string,
): MultiColumnGroupMemberState {
  if (effectiveSnoozed(thread, { now })) return "snoozed";
  if (thread.settledOverride === "settled") return "settled";
  return "active";
}

/**
 * Single non-splitting section rule:
 * Pinned (at least one active pinned member) > Active (>= 1 active member) >
 * Snoozed (no active, >= 1 snoozed member) > Settled (all members settled).
 */
export function resolveMultiColumnGroupSection<TThread extends MultiColumnGroupThreadInput>(
  members: readonly TThread[],
  now: string,
): MultiColumnGroupSection {
  const hasActivePinned = members.some(
    (member) =>
      member.pinnedAt != null && resolveMultiColumnGroupMemberState(member, now) === "active",
  );
  if (hasActivePinned) return "pinned";
  if (members.some((member) => resolveMultiColumnGroupMemberState(member, now) === "active")) {
    return "active";
  }
  if (members.some((member) => resolveMultiColumnGroupMemberState(member, now) === "snoozed")) {
    return "snoozed";
  }
  return "settled";
}

const LIVE_ACTIVE_STATUSES: ReadonlySet<ThreadListStatus> = new Set([
  "input",
  "action",
  "approval",
  "request",
  "limited",
  "preparing",
  "working",
]);

function evaluateMemberStatus(
  thread: MultiColumnGroupThreadInput,
  localLastVisitedAtById: Readonly<Record<string, string>>,
): MultiColumnGroupHeadingStatus | null {
  const lastVisitedAt = resolveThreadLastVisitedAt(
    thread.lastVisitedAt,
    localLastVisitedAtById[threadKeyOf(thread)],
  );
  const row = { ...thread, lastVisitedAt };
  const status = resolveThreadListRowStatus(row);
  const unread = status === "ready" && hasUnseenCompletion(row);
  const rank =
    status === "ready"
      ? unread
        ? MULTI_COLUMN_GROUP_UNREAD_DONE_RANK
        : undefined
      : MULTI_COLUMN_GROUP_STATUS_RANK[status];
  if (rank === undefined) return null;
  return { status, unread, goal: thread.goal?.status === "active", rank };
}

/**
 * Highest urgency status across the group's relevant members using `HEADING_STATUS_RANK`:
 * input/action > approval > request/limited > failed > preparing/working > waiting > unread done.
 * For active/pinned groups, already-settled history members only participate if they are still
 * actively running or requesting attention.
 */
export function resolveMultiColumnGroupHeadingStatus<TThread extends MultiColumnGroupThreadInput>(
  members: readonly TThread[],
  section: MultiColumnGroupSection,
  localLastVisitedAtById: Readonly<Record<string, string>>,
  now: string,
): MultiColumnGroupHeadingStatus | null {
  let best: MultiColumnGroupHeadingStatus | null = null;
  for (const thread of members) {
    const state = resolveMultiColumnGroupMemberState(thread, now);
    const candidate = evaluateMemberStatus(thread, localLastVisitedAtById);
    if (candidate === null) continue;
    if (
      (section === "pinned" || section === "active") &&
      state === "settled" &&
      !LIVE_ACTIVE_STATUSES.has(candidate.status)
    ) {
      continue;
    }
    if (section === "snoozed" && state === "settled") {
      continue;
    }
    if (best === null || candidate.rank < best.rank) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Shared or nearest future snooze wake timestamp across snoozed members of a group.
 */
export function resolveMultiColumnGroupWakeAt<TThread extends MultiColumnGroupThreadInput>(
  members: readonly TThread[],
  now: string,
): string | null {
  let earliest: { readonly value: string; readonly ms: number } | null = null;
  for (const member of members) {
    if (!effectiveSnoozed(member, { now }) || member.snoozedUntil == null) continue;
    const ms = parseMs(member.snoozedUntil);
    if (!Number.isFinite(ms)) continue;
    if (earliest === null || ms < earliest.ms) {
      earliest = { value: member.snoozedUntil, ms };
    }
  }
  return earliest?.value ?? null;
}

/** Primary member of a group: earliest createdAt, deterministic tie-breaker on environmentId/id. */
function resolveMultiColumnGroupPrimaryMember<TThread extends MultiColumnGroupThreadInput>(
  members: readonly TThread[],
): TThread {
  let primary = members[0]!;
  for (let index = 1; index < members.length; index += 1) {
    const candidate = members[index]!;
    if (compareCreatedAsc(candidate, primary) < 0) {
      primary = candidate;
    }
  }
  return primary;
}

/**
 * Anchor thread navigated to when clicking a single-row group:
 * 1. Currently open route thread if it is in the eligible pool
 * 2. Most recently visited eligible member
 * 3. Most recently active eligible member (tie-broken by primary / earliest created)
 */
export function resolveMultiColumnGroupAnchorThread<TThread extends MultiColumnGroupThreadInput>(
  members: readonly TThread[],
  section: MultiColumnGroupSection,
  options: {
    readonly now: string;
    readonly routeThreadKey: string | null;
    readonly localLastVisitedAtById: Readonly<Record<string, string>>;
  },
): TThread {
  const pool =
    section === "pinned" || section === "active"
      ? members.filter((m) => resolveMultiColumnGroupMemberState(m, options.now) === "active")
      : section === "snoozed"
        ? members.filter((m) => resolveMultiColumnGroupMemberState(m, options.now) === "snoozed")
        : members;
  const eligible = pool.length > 0 ? pool : members;

  if (options.routeThreadKey !== null) {
    const activeRouteMember = eligible.find(
      (member) => threadKeyOf(member) === options.routeThreadKey,
    );
    if (activeRouteMember !== undefined) return activeRouteMember;
  }

  let bestVisited: { readonly member: TThread; readonly visitedAt: string } | null = null;
  for (const member of eligible) {
    const visitedAt = resolveThreadLastVisitedAt(
      member.lastVisitedAt,
      options.localLastVisitedAtById[threadKeyOf(member)],
    );
    if (!visitedAt || !Number.isFinite(parseMs(visitedAt))) continue;
    if (
      bestVisited === null ||
      compareTimestampDesc(visitedAt, bestVisited.visitedAt) < 0 ||
      (compareTimestampDesc(visitedAt, bestVisited.visitedAt) === 0 &&
        compareCreatedAsc(member, bestVisited.member) < 0)
    ) {
      bestVisited = { member, visitedAt };
    }
  }
  if (bestVisited !== null) return bestVisited.member;

  let bestRecent = eligible[0]!;
  let bestActivity = resolveThreadActivityTimestamp(bestRecent);
  for (let index = 1; index < eligible.length; index += 1) {
    const candidate = eligible[index]!;
    const candidateActivity = resolveThreadActivityTimestamp(candidate);
    const cmp = compareTimestampDesc(candidateActivity, bestActivity);
    if (cmp < 0 || (cmp === 0 && compareCreatedAsc(candidate, bestRecent) < 0)) {
      bestRecent = candidate;
      bestActivity = candidateActivity;
    }
  }
  return bestRecent;
}

const MEMBER_STATE_ORDER: Record<MultiColumnGroupMemberState, number> = {
  active: 0,
  snoozed: 1,
  settled: 2,
};

function sortMultiColumnGroupMembers<TThread extends MultiColumnGroupThreadInput>(
  members: readonly TThread[],
  now: string,
  localLastVisitedAtById: Readonly<Record<string, string>>,
): readonly TThread[] {
  return members.toSorted((left, right) => {
    const leftState = resolveMultiColumnGroupMemberState(left, now);
    const rightState = resolveMultiColumnGroupMemberState(right, now);
    if (leftState !== rightState) {
      return MEMBER_STATE_ORDER[leftState] - MEMBER_STATE_ORDER[rightState];
    }
    if (leftState === "active") {
      const leftRank =
        evaluateMemberStatus(left, localLastVisitedAtById)?.rank ?? Number.POSITIVE_INFINITY;
      const rightRank =
        evaluateMemberStatus(right, localLastVisitedAtById)?.rank ?? Number.POSITIVE_INFINITY;
      if (leftRank !== rightRank) return leftRank - rightRank;
      const byActivity = compareTimestampDesc(
        resolveThreadActivityTimestamp(left),
        resolveThreadActivityTimestamp(right),
      );
      if (byActivity !== 0) return byActivity;
      return compareCreatedAsc(left, right);
    }
    if (leftState === "snoozed") {
      const leftWake = parseMs(left.snoozedUntil);
      const rightWake = parseMs(right.snoozedUntil);
      if (Number.isFinite(leftWake) && Number.isFinite(rightWake) && leftWake !== rightWake) {
        return leftWake - rightWake;
      }
      return compareCreatedAsc(left, right);
    }
    const bySettled = compareTimestampDesc(
      left.settledAt ?? resolveThreadActivityTimestamp(left),
      right.settledAt ?? resolveThreadActivityTimestamp(right),
    );
    return bySettled || compareCreatedAsc(left, right);
  });
}

/**
 * Exact target member lists for every whole-group action on a single-row group.
 */
export function resolveMultiColumnGroupActionTargets<TThread extends MultiColumnGroupThreadInput>(
  group: Pick<MultiColumnSidebarGroup<TThread>, "section" | "members">,
  now: string,
): MultiColumnGroupActionTargets<TThread> {
  const activeMembers = group.members.filter(
    (member) => resolveMultiColumnGroupMemberState(member, now) === "active",
  );
  const pinnedMembers = group.members.filter((member) => member.pinnedAt != null);
  const nonSettledMembers = group.members.filter((member) => member.settledOverride !== "settled");
  const settledMembers = group.members.filter((member) => member.settledOverride === "settled");
  const snoozedMembers = group.members.filter((member) => effectiveSnoozed(member, { now }));

  return {
    pin: activeMembers.length > 0 ? activeMembers : group.members,
    unpin: pinnedMembers,
    settle: nonSettledMembers,
    reopen: settledMembers,
    snooze: group.section === "settled" ? group.members : nonSettledMembers,
    wake:
      snoozedMembers.length > 0
        ? snoozedMembers
        : group.members.filter((member) => member.snoozedUntil != null),
  };
}

function earliestMemberIndex<TThread extends Pick<EnvironmentThreadShell, "environmentId" | "id">>(
  members: readonly TThread[],
  indexByKey: ReadonlyMap<string, number>,
): number {
  let earliest = Number.POSITIVE_INFINITY;
  for (const member of members) {
    const idx = indexByKey.get(threadKeyOf(member));
    if (idx !== undefined && idx < earliest) earliest = idx;
  }
  return earliest;
}

function emptyInactiveProjection<
  TFolderGroup extends MultiColumnFolderGroupInput,
  TThread extends MultiColumnGroupThreadInput,
>(
  input: ProjectMultiColumnSidebarInput<TFolderGroup, TThread>,
): MultiColumnSidebarProjection<TFolderGroup, TThread> {
  return {
    active: false,
    pinnedGroups: [],
    activeGroups: [],
    snoozedGroups: [],
    settledGroups: [],
    visibleSnoozedGroups: [],
    visibleSettledGroups: [],
    ungroupedPinnedThreads: input.pinnedThreads,
    ungroupedActiveThreads: input.activeThreads,
    ungroupedWorkingThreads: input.workingThreads,
    visibleUngroupedWorkingThreads: input.visibleWorkingThreads,
    ungroupedSnoozedThreads: input.snoozedThreads,
    ungroupedSettledThreads: input.settledThreads,
    visibleUngroupedSnoozedThreads: [],
    visibleUngroupedSettledThreads: [],
    snoozedCount: input.snoozedThreads.length,
    settledCount: input.settledThreads.length + (input.unloadedSettledCount ?? 0),
    hiddenSettledCount: 0,
    topSectionGroups: [],
    projectFolders: null,
    groupById: new Map(),
    orderedRowThreadKeys: [],
  };
}

function isRouteInGroup<TThread extends MultiColumnGroupThreadInput>(
  group: Pick<MultiColumnSidebarGroup<TThread>, "members">,
  routeKey: string | null,
): boolean {
  return routeKey !== null && group.members.some((member) => threadKeyOf(member) === routeKey);
}

function routeThreadOnly<TThread extends Pick<EnvironmentThreadShell, "environmentId" | "id">>(
  threads: readonly TThread[],
  routeKey: string | null,
): readonly TThread[] {
  if (routeKey === null) return [];
  const found = threads.find((thread) => threadKeyOf(thread) === routeKey);
  return found === undefined ? [] : [found];
}

/**
 * Projects sidebar threads into single-row non-splitting groups + remaining ungrouped threads
 * across both Inbox mode and Project folders (`boringSidebarEnabled`) mode.
 */
export function projectMultiColumnSidebar<
  TFolderGroup extends MultiColumnFolderGroupInput,
  TThread extends MultiColumnGroupThreadInput = EnvironmentThreadShell,
>(
  input: ProjectMultiColumnSidebarInput<TFolderGroup, TThread>,
): MultiColumnSidebarProjection<TFolderGroup, TThread> {
  const active = isMultiColumnSidebarGroupsActive({
    desktopWorkspaceLayout: input.desktopWorkspaceLayout,
    topTabBarEnabled: input.topTabBarEnabled,
    isMobile: input.isMobile,
    compactSheet: input.compactSheet,
    threadGroupsHidden: input.threadGroupsHidden,
    isThreadGroupsEnabled: input.isThreadGroupsEnabled,
    threads: input.scopedVisibleThreads,
  });
  if (!active) {
    return emptyInactiveProjection(input);
  }

  const allSourceThreads = input.allVisibleThreads ?? input.scopedVisibleThreads;
  const scopedGroupIds = new Set<string>();
  for (const thread of input.scopedVisibleThreads) {
    if (
      thread.archivedAt === null &&
      thread.group != null &&
      input.isThreadGroupsEnabled(thread.environmentId)
    ) {
      scopedGroupIds.add(thread.group.id);
    }
  }

  const membersByGroupId = new Map<string, TThread[]>();
  const iconByGroupId = new Map<string, NonNullable<ThreadGroup["icon"]>>();
  for (const thread of allSourceThreads) {
    if (
      thread.archivedAt !== null ||
      thread.group == null ||
      !scopedGroupIds.has(thread.group.id) ||
      !input.isThreadGroupsEnabled(thread.environmentId)
    ) {
      continue;
    }
    if (thread.group.icon && !iconByGroupId.has(thread.group.id)) {
      iconByGroupId.set(thread.group.id, thread.group.icon);
    }
    const list = membersByGroupId.get(thread.group.id);
    if (list) list.push(thread);
    else membersByGroupId.set(thread.group.id, [thread]);
  }

  const folderKeyByProjectRef = new Map<string, string>();
  const availableFolderKeys = new Set<string>();
  if (input.folderGroups !== null) {
    for (const folder of input.folderGroups) {
      availableFolderKeys.add(folder.projectKey);
      for (const ref of folder.memberProjectRefs) {
        folderKeyByProjectRef.set(`${ref.environmentId}:${ref.projectId}`, folder.projectKey);
      }
    }
  }

  const projectIdentityOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">) =>
    folderKeyByProjectRef.get(`${thread.environmentId}:${thread.projectId}`) ??
    `${thread.environmentId}:${thread.projectId}`;

  const groupById = new Map<string, MultiColumnSidebarGroup<TThread>>();
  const pinnedGroupsRaw: MultiColumnSidebarGroup<TThread>[] = [];
  const activeGroupsRaw: MultiColumnSidebarGroup<TThread>[] = [];
  const snoozedGroupsRaw: MultiColumnSidebarGroup<TThread>[] = [];
  const settledGroupsRaw: MultiColumnSidebarGroup<TThread>[] = [];

  for (const [groupId, rawMembers] of membersByGroupId) {
    const sortedMembers = sortMultiColumnGroupMembers(
      rawMembers,
      input.now,
      input.localLastVisitedAtById,
    );
    const baseGroup = sortedMembers[0]!.group!;
    const icon = iconByGroupId.get(groupId);
    const group: ThreadGroup = icon ? { ...baseGroup, icon } : baseGroup;
    const section = resolveMultiColumnGroupSection(sortedMembers, input.now);

    let activeMemberCount = 0;
    let snoozedMemberCount = 0;
    let settledMemberCount = 0;
    const distinctProjects = new Set<string>();
    for (const member of sortedMembers) {
      const state = resolveMultiColumnGroupMemberState(member, input.now);
      if (state === "active") activeMemberCount += 1;
      else if (state === "snoozed") snoozedMemberCount += 1;
      else settledMemberCount += 1;
      distinctProjects.add(projectIdentityOf(member));
    }

    const isCrossProject = distinctProjects.size > 1;
    const primaryMember = resolveMultiColumnGroupPrimaryMember(sortedMembers);
    const anchorThread = resolveMultiColumnGroupAnchorThread(sortedMembers, section, {
      now: input.now,
      routeThreadKey: input.routeRowThreadKey,
      localLastVisitedAtById: input.localLastVisitedAtById,
    });
    const anchorThreadKey = threadKeyOf(anchorThread);
    const headingStatus = resolveMultiColumnGroupHeadingStatus(
      sortedMembers,
      section,
      input.localLastVisitedAtById,
      input.now,
    );
    const wakeAt =
      section === "snoozed" ? resolveMultiColumnGroupWakeAt(sortedMembers, input.now) : null;
    const pullRequestCount = threadGroupPullRequestCount(sortedMembers);
    const isActive =
      input.routeRowThreadKey !== null &&
      sortedMembers.some((member) => threadKeyOf(member) === input.routeRowThreadKey);

    let folderProjectKey: string | null = null;
    if (input.folderGroups !== null && section === "active") {
      if (!isCrossProject) {
        const singleKey = folderKeyByProjectRef.get(
          `${primaryMember.environmentId}:${primaryMember.projectId}`,
        );
        folderProjectKey = singleKey && availableFolderKeys.has(singleKey) ? singleKey : null;
      } else if (input.crossProjectGroupPlacement === "primary-project") {
        const primaryFolderKey = folderKeyByProjectRef.get(
          `${primaryMember.environmentId}:${primaryMember.projectId}`,
        );
        if (primaryFolderKey && availableFolderKeys.has(primaryFolderKey)) {
          folderProjectKey = primaryFolderKey;
        } else {
          // If a project filter hides the earliest member's folder, fall back to the earliest visible member's folder.
          const fallback = sortedMembers.toSorted(compareCreatedAsc).find((member) => {
            const key = folderKeyByProjectRef.get(`${member.environmentId}:${member.projectId}`);
            return key !== undefined && availableFolderKeys.has(key);
          });
          folderProjectKey = fallback
            ? (folderKeyByProjectRef.get(`${fallback.environmentId}:${fallback.projectId}`) ?? null)
            : null;
        }
      } else {
        folderProjectKey = null;
      }
    }

    const projectedGroup: MultiColumnSidebarGroup<TThread> = {
      id: multiColumnGroupRowId(groupId),
      group,
      section,
      members: sortedMembers,
      activeMemberCount,
      snoozedMemberCount,
      settledMemberCount,
      pullRequestCount,
      headingStatus,
      wakeAt,
      anchorThread,
      anchorThreadKey,
      isActive,
      isCrossProject,
      primaryMember,
      folderProjectKey,
    };
    groupById.set(groupId, projectedGroup);
    switch (section) {
      case "pinned":
        pinnedGroupsRaw.push(projectedGroup);
        break;
      case "active":
        activeGroupsRaw.push(projectedGroup);
        break;
      case "snoozed":
        snoozedGroupsRaw.push(projectedGroup);
        break;
      case "settled":
        settledGroupsRaw.push(projectedGroup);
        break;
    }
  }

  const indexMap = (list: readonly TThread[]) =>
    new Map(list.map((thread, index) => [threadKeyOf(thread), index] as const));
  const pinnedIndex = indexMap(input.pinnedThreads);
  const activeIndex = indexMap(input.activeThreads);
  const settledIndex = indexMap(input.settledThreads);

  const compareGroupTie = (
    left: MultiColumnSidebarGroup<TThread>,
    right: MultiColumnSidebarGroup<TThread>,
  ) =>
    left.group.name.localeCompare(right.group.name) || left.group.id.localeCompare(right.group.id);

  const pinnedGroups = pinnedGroupsRaw.toSorted(
    (left, right) =>
      earliestMemberIndex(left.members, pinnedIndex) -
        earliestMemberIndex(right.members, pinnedIndex) || compareGroupTie(left, right),
  );
  const activeGroups = activeGroupsRaw.toSorted(
    (left, right) =>
      earliestMemberIndex(left.members, activeIndex) -
        earliestMemberIndex(right.members, activeIndex) || compareGroupTie(left, right),
  );
  const snoozedGroups = snoozedGroupsRaw.toSorted((left, right) => {
    const leftMs = parseMs(left.wakeAt);
    const rightMs = parseMs(right.wakeAt);
    if (Number.isFinite(leftMs) && Number.isFinite(rightMs) && leftMs !== rightMs) {
      return leftMs - rightMs;
    }
    if (Number.isFinite(leftMs) !== Number.isFinite(rightMs)) {
      return Number.isFinite(leftMs) ? -1 : 1;
    }
    return compareGroupTie(left, right);
  });
  const settledGroups = settledGroupsRaw.toSorted(
    (left, right) =>
      earliestMemberIndex(left.members, settledIndex) -
        earliestMemberIndex(right.members, settledIndex) || compareGroupTie(left, right),
  );

  const isGroupedThread = (thread: TThread) =>
    thread.group != null &&
    groupById.has(thread.group.id) &&
    input.isThreadGroupsEnabled(thread.environmentId);

  const ungroupedPinnedThreads = input.pinnedThreads.filter((thread) => !isGroupedThread(thread));
  const ungroupedActiveThreads = input.activeThreads.filter((thread) => !isGroupedThread(thread));
  const ungroupedWorkingThreads = input.workingThreads.filter((thread) => !isGroupedThread(thread));
  const visibleUngroupedWorkingThreads = input.visibleWorkingThreads.filter(
    (thread) => !isGroupedThread(thread),
  );
  const ungroupedSnoozedThreads = input.snoozedThreads.filter((thread) => !isGroupedThread(thread));
  const ungroupedSettledThreads = input.settledThreads.filter((thread) => !isGroupedThread(thread));

  const snoozedCount = snoozedGroups.length + ungroupedSnoozedThreads.length;
  const visibleSnoozedGroups = input.snoozedShelfExpanded
    ? snoozedGroups
    : snoozedGroups.filter((group) => isRouteInGroup(group, input.parkedRouteThreadKey));
  const visibleUngroupedSnoozedThreads = input.snoozedShelfExpanded
    ? ungroupedSnoozedThreads
    : routeThreadOnly(ungroupedSnoozedThreads, input.parkedRouteThreadKey);

  const listedSettledGroups =
    input.isListedSettled === undefined
      ? settledGroups
      : settledGroups.filter((group) => group.members.some(input.isListedSettled!));
  const listedUngroupedSettledThreads =
    input.isListedSettled === undefined
      ? ungroupedSettledThreads
      : ungroupedSettledThreads.filter(input.isListedSettled);

  const settledCount =
    settledGroups.length + ungroupedSettledThreads.length + (input.unloadedSettledCount ?? 0);

  const limitedSettledGroups = listedSettledGroups.slice(0, input.settledLimit);
  const remainingSettledLimit = Math.max(0, input.settledLimit - limitedSettledGroups.length);
  const limitedUngroupedSettled = listedUngroupedSettledThreads.slice(0, remainingSettledLimit);

  const routeSettledGroup =
    input.parkedRouteThreadKey !== null &&
    !limitedSettledGroups.some((group) => isRouteInGroup(group, input.parkedRouteThreadKey))
      ? settledGroups.find((group) => isRouteInGroup(group, input.parkedRouteThreadKey))
      : undefined;
  const pagedSettledGroups =
    routeSettledGroup === undefined
      ? limitedSettledGroups
      : [...limitedSettledGroups, routeSettledGroup];

  const routeUngroupedSettled =
    input.parkedRouteThreadKey !== null &&
    !limitedUngroupedSettled.some((thread) => threadKeyOf(thread) === input.parkedRouteThreadKey)
      ? ungroupedSettledThreads.find((thread) => threadKeyOf(thread) === input.parkedRouteThreadKey)
      : undefined;
  const pagedUngroupedSettled =
    routeUngroupedSettled === undefined
      ? limitedUngroupedSettled
      : [...limitedUngroupedSettled, routeUngroupedSettled];

  const visibleSettledGroups = input.settledShelfExpanded
    ? pagedSettledGroups
    : settledGroups.filter((group) => isRouteInGroup(group, input.parkedRouteThreadKey));
  const visibleUngroupedSettledThreads = input.settledShelfExpanded
    ? pagedUngroupedSettled
    : routeThreadOnly(ungroupedSettledThreads, input.parkedRouteThreadKey);
  const hiddenSettledCount = Math.max(
    0,
    settledCount - (pagedSettledGroups.length + pagedUngroupedSettled.length),
  );

  let topSectionGroups: readonly MultiColumnSidebarGroup<TThread>[] = [];
  let projectFolders: readonly MultiColumnSidebarProjectFolder<TFolderGroup, TThread>[] | null =
    null;

  if (input.folderGroups !== null) {
    topSectionGroups = activeGroups.filter((group) => group.folderProjectKey === null);
    const keepEmpty = input.keepEmptyFolders ?? (() => false);
    const isCollapsed = input.isFolderCollapsed ?? (() => false);
    const isShowAll = input.isFolderShowAll ?? (() => false);

    const groupsByFolderKey = new Map<string, MultiColumnSidebarGroup<TThread>[]>();
    for (const group of activeGroups) {
      if (group.folderProjectKey === null) continue;
      const list = groupsByFolderKey.get(group.folderProjectKey);
      if (list) list.push(group);
      else groupsByFolderKey.set(group.folderProjectKey, [group]);
    }

    const threadsByFolderKey = new Map<string, TThread[]>();
    for (const thread of ungroupedActiveThreads) {
      const folderKey = folderKeyByProjectRef.get(`${thread.environmentId}:${thread.projectId}`);
      if (!folderKey) continue;
      const list = threadsByFolderKey.get(folderKey);
      if (list) list.push(thread);
      else threadsByFolderKey.set(folderKey, [thread]);
    }

    const entryRank = (entry: MultiColumnSidebarFolderEntry<TThread>) =>
      entry.kind === "group"
        ? earliestMemberIndex(entry.group.members, activeIndex)
        : (activeIndex.get(threadKeyOf(entry.thread)) ?? Number.POSITIVE_INFINITY);

    const builtFolders: MultiColumnSidebarProjectFolder<TFolderGroup, TThread>[] = [];
    for (const folderGroup of input.folderGroups) {
      const assignedGroups = groupsByFolderKey.get(folderGroup.projectKey) ?? [];
      const assignedThreads = threadsByFolderKey.get(folderGroup.projectKey) ?? [];
      if (assignedGroups.length === 0 && assignedThreads.length === 0 && !keepEmpty(folderGroup)) {
        continue;
      }
      const combinedEntries: MultiColumnSidebarFolderEntry<TThread>[] = [
        ...assignedGroups.map((group) => ({ kind: "group" as const, group })),
        ...assignedThreads.map((thread) => ({ kind: "thread" as const, thread })),
      ].toSorted((left, right) => entryRank(left) - entryRank(right));

      const collapsed = isCollapsed(folderGroup);
      const preview = sidebarFolderPreview({
        threads: combinedEntries,
        collapsed,
        showAll: !collapsed && isShowAll(folderGroup),
        keyOf: (entry) =>
          entry.kind === "group"
            ? entry.group.isActive && input.routeRowThreadKey !== null
              ? input.routeRowThreadKey
              : entry.group.id
            : threadKeyOf(entry.thread),
        routeRowThreadKey: input.routeRowThreadKey,
      });

      builtFolders.push({
        group: folderGroup,
        collapsed,
        entries: preview.threads,
        hiddenEntries: preview.hiddenThreads,
        hiddenThreads: preview.hiddenThreads.flatMap((entry) =>
          entry.kind === "group" ? entry.group.members : [entry.thread],
        ),
        canShowLess: preview.canShowLess,
      });
    }
    projectFolders = builtFolders;
  }

  const orderedRowThreadKeys: string[] = [
    ...pinnedGroups.map((group) => group.anchorThreadKey),
    ...ungroupedPinnedThreads.map(threadKeyOf),
    ...(projectFolders !== null
      ? [
          ...topSectionGroups.map((group) => group.anchorThreadKey),
          ...projectFolders.flatMap((folder) =>
            folder.entries.map((entry) =>
              entry.kind === "group" ? entry.group.anchorThreadKey : threadKeyOf(entry.thread),
            ),
          ),
        ]
      : [
          ...activeGroups.map((group) => group.anchorThreadKey),
          ...ungroupedActiveThreads.map(threadKeyOf),
        ]),
    ...visibleUngroupedWorkingThreads.map(threadKeyOf),
    ...visibleSnoozedGroups.map((group) => group.anchorThreadKey),
    ...visibleUngroupedSnoozedThreads.map(threadKeyOf),
    ...visibleSettledGroups.map((group) => group.anchorThreadKey),
    ...visibleUngroupedSettledThreads.map(threadKeyOf),
  ];

  return {
    active: true,
    pinnedGroups,
    activeGroups,
    snoozedGroups,
    settledGroups,
    visibleSnoozedGroups,
    visibleSettledGroups,
    ungroupedPinnedThreads,
    ungroupedActiveThreads,
    ungroupedWorkingThreads,
    visibleUngroupedWorkingThreads,
    ungroupedSnoozedThreads,
    ungroupedSettledThreads,
    visibleUngroupedSnoozedThreads,
    visibleUngroupedSettledThreads,
    snoozedCount,
    settledCount,
    hiddenSettledCount,
    topSectionGroups,
    projectFolders,
    groupById,
    orderedRowThreadKeys,
  };
}

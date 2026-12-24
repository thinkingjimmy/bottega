/**
 * [INPUT]: Active and cross-environment thread shells, side chats, capsule and feed measurements, and current timestamp.
 * [OUTPUT]: Sorted group members, switch direction, group/side-chat capsule presentations, settle-next transitions, header state, and new-thread destinations.
 * [POS]: Pure presentation and state-transition logic for Bottega's mobile thread-group workspace capsule, sheet, and header menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadLimitRecoveryOwnsSnooze } from "@t3tools/client-runtime/state/thread-execution";
import { canSnooze, effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import type { ThreadContentPresentation } from "../../threads/threadContentPresentation";
import type { MobileSideChatItem, MobileSideChatStatus } from "./threadSideChatsCapsule.logic";

export type MobileWorkspaceCapsuleStatus =
  | "input"
  | "action"
  | "approval"
  | "request"
  | "limited"
  | "failed"
  | "working"
  | "preparing"
  | "queued"
  | "waiting"
  | "reconnecting"
  | "connecting"
  | "unread"
  | "offline"
  | "ready";

export type MobileGroupMemberBucket = "attention" | "working" | "other" | "settled";

export interface MobileGroupMemberItem {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly status: MobileWorkspaceCapsuleStatus;
  readonly bucket: MobileGroupMemberBucket;
  readonly isCurrent: boolean;
  readonly isSettled: boolean;
  readonly isSnoozed: boolean;
  readonly snoozedUntil: string | null;
  readonly updatedAt: string;
  readonly settledAt: string | null;
  readonly shell: EnvironmentThreadShell;
}

export interface MobileGroupMembersProjection {
  readonly group: ThreadGroup;
  readonly allMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly activeMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly otherActiveMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly settledMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly otherSettledMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly hasMultipleProjects: boolean;
  readonly hasMultipleEnvironments: boolean;
}

export type GroupWorkspaceCapsulePresentation =
  | {
      readonly mode: "single";
      readonly action: "open-group-member";
      readonly count: 1;
      readonly otherGroupCount: 1;
      readonly sideChatCount: 0;
      readonly priorityStatus: MobileWorkspaceCapsuleStatus;
      readonly singleMember: MobileGroupMemberItem;
      readonly titleMaxWidth: number;
    }
  | {
      readonly mode: "count";
      readonly action: "open-sheet";
      readonly count: number;
      readonly otherGroupCount: number;
      readonly sideChatCount: number;
      readonly priorityStatus: MobileWorkspaceCapsuleStatus;
      readonly singleMember: null;
      readonly labelMaxWidth: number;
    }
  | {
      readonly mode: "compact";
      readonly action: "open-group-member" | "open-sheet";
      readonly count: number;
      readonly otherGroupCount: number;
      readonly sideChatCount: number;
      readonly priorityStatus: MobileWorkspaceCapsuleStatus;
      readonly singleMember: MobileGroupMemberItem | null;
    };

export type SettleCurrentGroupMemberOutcome =
  | { readonly kind: "switch"; readonly target: MobileGroupMemberItem }
  | { readonly kind: "return-home" };

export interface MobileGroupHeaderState {
  readonly group: ThreadGroup;
  readonly memberCount: number;
  readonly unsettledMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly settledMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly pinnedMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly pinnableMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly snoozedMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly wakeableMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly snoozableMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly isAllSettled: boolean;
  readonly isGroupPinned: boolean;
  readonly isGroupSnoozed: boolean;
  readonly isCurrentSettled: boolean;
  readonly canPin: boolean;
  readonly canUnpin: boolean;
  readonly canSnoozeGroup: boolean;
  readonly canWakeGroup: boolean;
  readonly canSettleGroup: boolean;
  readonly canReopenGroup: boolean;
  readonly canSettleCurrent: boolean;
  readonly canReopenCurrent: boolean;
}

export interface MobileGroupDestination {
  readonly projectRef: ScopedProjectRef;
  readonly projectLabel: string;
  /** Present when the destinations span more than one machine. */
  readonly environmentLabel: string | null;
}

const MIN_SINGLE_TITLE_MAX_WIDTH = 72;
const MAX_SINGLE_TITLE_MAX_WIDTH = 184;
// Matches threadSideChatsCapsule.logic.ts: px-3.5 (28) + icon/dot (14) + two gap-2 gutters (16) + chevron (10).
const SEGMENT_CHROME_OVERHEAD = 68;
// Base text width at 1x font scale for localized count triggers (e.g. "N in group" / "N threads").
const COUNT_LABEL_MIN_WIDTH_BASE = 128;

const STATUS_PRIORITY_RANK: Record<MobileWorkspaceCapsuleStatus, number> = {
  input: 0,
  action: 1,
  approval: 2,
  request: 3,
  limited: 4,
  failed: 5,
  working: 6,
  preparing: 7,
  queued: 8,
  waiting: 9,
  reconnecting: 10,
  connecting: 11,
  unread: 12,
  offline: 13,
  ready: 14,
};

/** Returns the urgency rank of a workspace capsule status (lower is more urgent). */
export function workspaceCapsuleStatusRank(status: MobileWorkspaceCapsuleStatus): number {
  return STATUS_PRIORITY_RANK[status];
}

/** Maps a mobile side-chat status onto the shared workspace capsule status scale. */
export function mapSideChatStatusToCapsuleStatus(
  status: MobileSideChatStatus,
): MobileWorkspaceCapsuleStatus {
  if (status === "running") return "working";
  if (status === "idle") return "ready";
  return status;
}

/** Resolves a group member thread's live urgency status. */
export function resolveGroupMemberStatus(
  shell: EnvironmentThreadShell,
): MobileWorkspaceCapsuleStatus {
  const rowStatus = resolveThreadListRowStatus(shell);
  if (rowStatus === "working" && shell.runtime?.status === "queued") {
    return "queued";
  }
  if (rowStatus === "ready" && hasUnseenCompletion(shell)) {
    return "unread";
  }
  return rowStatus;
}

/** Buckets a group member into attention > working > other > settled. */
export function resolveGroupMemberBucket(
  status: MobileWorkspaceCapsuleStatus,
  isSettled: boolean,
): MobileGroupMemberBucket {
  if (isSettled) return "settled";
  switch (status) {
    case "input":
    case "action":
    case "approval":
    case "request":
    case "limited":
    case "failed":
      return "attention";
    case "working":
    case "preparing":
    case "queued":
    case "waiting":
      return "working";
    case "reconnecting":
    case "connecting":
    case "unread":
    case "offline":
    case "ready":
      return "other";
  }
}

/** Picks the icon from any non-archived member carrying one so older members still display it. */
export function resolveResolvedThreadGroup(
  group: ThreadGroup,
  members: ReadonlyArray<Pick<EnvironmentThreadShell, "group" | "archivedAt">>,
): ThreadGroup {
  if (group.icon) return group;
  for (const member of members) {
    if (member.archivedAt === null && member.group?.id === group.id && member.group.icon) {
      return { ...group, icon: member.group.icon };
    }
  }
  return group;
}

function compareTimestampDesc(left: string | null | undefined, right: string | null | undefined) {
  const leftMs = left ? Date.parse(left) : NaN;
  const rightMs = right ? Date.parse(right) : NaN;
  const normalizedLeft = Number.isFinite(leftMs) ? leftMs : -Infinity;
  const normalizedRight = Number.isFinite(rightMs) ? rightMs : -Infinity;
  if (normalizedLeft !== normalizedRight) return normalizedRight - normalizedLeft;
  return 0;
}

export function resolveGroupSwitchDirection(
  members: ReadonlyArray<MobileGroupMemberItem>,
  from: string,
  to: string,
): -1 | 0 | 1 {
  const source = members.findIndex((member) => member.key === from);
  const target = members.findIndex((member) => member.key === to);
  if (source < 0 || target < 0 || source === target) return 0;
  return target > source ? 1 : -1;
}

export type GroupSlide = {
  readonly from: string;
  readonly to: string;
  readonly direction: number;
  readonly returning?: boolean;
};

export function resolveGroupSlide(
  previous: GroupSlide | null,
  progress: number,
  request: GroupSlide,
): GroupSlide {
  "worklet";
  // A second tap can arrive while navigation already names B but A still fills the screen.
  if (previous?.to === request.from && previous.from === request.to && progress < 0.5) {
    return { ...previous, returning: true };
  }
  return request;
}

// LegendList includes the bottom inset in contentLength. Native rows exclude it.
// Short threads initially report ready with the last message behind the composer.
export function canRevealGroupFeed(
  list: { readonly contentLength: number; readonly scrollLength: number } | null,
  nativeHeight: number,
  bottomInset: number,
  presentation: ThreadContentPresentation["kind"],
): boolean {
  // An offline conversation can briefly report unavailable before its local cache arrives.
  if (presentation !== "ready") return false;
  if (!list || list.contentLength > list.scrollLength + 2) return true;
  return Math.abs(nativeHeight + bottomInset - list.contentLength) <= 2;
}

/**
 * Projects all non-archived members sharing `currentThread.group.id` across loaded environments,
 * splitting active members (sorted by attention > working > other) from settled history.
 */
export function deriveMobileGroupMembers(input: {
  readonly currentThread: EnvironmentThreadShell;
  readonly allShells: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: string;
}): MobileGroupMembersProjection | null {
  const rawGroup = input.currentThread.group;
  if (!rawGroup || input.currentThread.archivedAt !== null) return null;

  const currentKey = scopedThreadKey(input.currentThread.environmentId, input.currentThread.id);
  const memberShellsByKey = new Map<string, EnvironmentThreadShell>();

  for (const shell of input.allShells) {
    if (shell.archivedAt !== null) continue;
    if (shell.group?.id !== rawGroup.id) continue;
    memberShellsByKey.set(scopedThreadKey(shell.environmentId, shell.id), shell);
  }
  if (!memberShellsByKey.has(currentKey)) {
    memberShellsByKey.set(currentKey, input.currentThread);
  }

  const memberShells = [...memberShellsByKey.values()];
  const group = resolveResolvedThreadGroup(rawGroup, memberShells);
  const projectKeys = new Set<string>();
  const environmentIds = new Set<EnvironmentId>();
  const activeMembers: MobileGroupMemberItem[] = [];
  const settledMembers: MobileGroupMemberItem[] = [];

  for (const shell of memberShells) {
    const key = scopedThreadKey(shell.environmentId, shell.id);
    projectKeys.add(`${shell.environmentId}:${shell.projectId}`);
    environmentIds.add(shell.environmentId);
    const isSettled = shell.settledOverride === "settled";
    const isSnoozed = !isSettled && effectiveSnoozed(shell, { now: input.now });
    const status = isSettled ? "ready" : resolveGroupMemberStatus(shell);
    const item: MobileGroupMemberItem = {
      key,
      environmentId: shell.environmentId,
      id: shell.id,
      projectId: shell.projectId,
      title: shell.title.trim(),
      status,
      bucket: resolveGroupMemberBucket(status, isSettled),
      isCurrent: key === currentKey,
      isSettled,
      isSnoozed,
      snoozedUntil: isSnoozed ? (shell.snoozedUntil ?? null) : null,
      updatedAt: shell.updatedAt,
      settledAt: shell.settledAt ?? null,
      shell,
    };
    if (isSettled) settledMembers.push(item);
    else activeMembers.push(item);
  }

  activeMembers.sort((left, right) => {
    const rankDelta =
      workspaceCapsuleStatusRank(left.status) - workspaceCapsuleStatusRank(right.status);
    if (rankDelta !== 0) return rankDelta;
    // Active unsnoozed members stay ahead of snoozed members of equal idle urgency.
    if (left.isSnoozed !== right.isSnoozed) return left.isSnoozed ? 1 : -1;
    const updatedDelta = compareTimestampDesc(left.updatedAt, right.updatedAt);
    if (updatedDelta !== 0) return updatedDelta;
    return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
  });

  settledMembers.sort((left, right) => {
    const settledDelta = compareTimestampDesc(
      left.settledAt ?? left.updatedAt,
      right.settledAt ?? right.updatedAt,
    );
    if (settledDelta !== 0) return settledDelta;
    return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
  });

  return {
    group,
    allMembers: [...activeMembers, ...settledMembers],
    activeMembers,
    otherActiveMembers: activeMembers.filter((member) => !member.isCurrent),
    settledMembers,
    otherSettledMembers: settledMembers.filter((member) => !member.isCurrent),
    hasMultipleProjects: projectKeys.size > 1,
    hasMultipleEnvironments: environmentIds.size > 1,
  };
}

/** Picks the highest-urgency status across other active group members and coexisting side chats. */
export function resolveWorkspaceCapsulePriorityStatus(input: {
  readonly otherActiveMembers: ReadonlyArray<Pick<MobileGroupMemberItem, "status">>;
  readonly sideChats: ReadonlyArray<Pick<MobileSideChatItem, "status">>;
}): MobileWorkspaceCapsuleStatus {
  let highest: MobileWorkspaceCapsuleStatus = "ready";
  let highestRank = workspaceCapsuleStatusRank(highest);

  for (const member of input.otherActiveMembers) {
    const rank = workspaceCapsuleStatusRank(member.status);
    if (rank < highestRank) {
      highest = member.status;
      highestRank = rank;
      if (highestRank === 0) return highest;
    }
  }

  for (const sideChat of input.sideChats) {
    const mapped = mapSideChatStatusToCapsuleStatus(sideChat.status);
    const rank = workspaceCapsuleStatusRank(mapped);
    if (rank < highestRank) {
      highest = mapped;
      highestRank = rank;
      if (highestRank === 0) return highest;
    }
  }

  return highest;
}

/**
 * Resolves 3-tier adaptive capsule presentation (`single` / `count` / `compact`) for a grouped
 * thread, merging coexisting side chats into one sheet trigger; returns `null` if no siblings exist.
 */
export function resolveGroupWorkspaceCapsulePresentation(input: {
  readonly otherActiveMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly otherSettledMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly sideChats: ReadonlyArray<MobileSideChatItem>;
  readonly crowded: boolean;
  readonly availableWidth: number;
  readonly fontScale?: number;
}): GroupWorkspaceCapsulePresentation | null {
  const otherGroupCount = input.otherActiveMembers.length + input.otherSettledMembers.length;
  if (otherGroupCount === 0) return null;

  const sideChatCount = input.sideChats.length;
  const totalCount = otherGroupCount + sideChatCount;
  const fontScale =
    typeof input.fontScale === "number" && Number.isFinite(input.fontScale)
      ? Math.max(1, input.fontScale)
      : 1;
  const minSingleSegmentWidth =
    Math.ceil(MIN_SINGLE_TITLE_MAX_WIDTH * fontScale) + SEGMENT_CHROME_OVERHEAD;
  const minCountSegmentWidth =
    Math.ceil(COUNT_LABEL_MIN_WIDTH_BASE * fontScale) + SEGMENT_CHROME_OVERHEAD;
  const priorityStatus = resolveWorkspaceCapsulePriorityStatus({
    otherActiveMembers: input.otherActiveMembers,
    sideChats: input.sideChats,
  });

  const singleDirectSwitch =
    input.otherActiveMembers.length === 1 &&
    input.otherSettledMembers.length === 0 &&
    sideChatCount === 0;

  if (singleDirectSwitch) {
    const singleMember = input.otherActiveMembers[0]!;
    if (input.crowded || input.availableWidth < minSingleSegmentWidth) {
      return {
        mode: "compact",
        action: "open-group-member",
        count: 1,
        otherGroupCount: 1,
        sideChatCount: 0,
        priorityStatus,
        singleMember,
      };
    }
    const rawMaxWidth = Math.floor(input.availableWidth - SEGMENT_CHROME_OVERHEAD);
    return {
      mode: "single",
      action: "open-group-member",
      count: 1,
      otherGroupCount: 1,
      sideChatCount: 0,
      priorityStatus,
      singleMember,
      titleMaxWidth: Math.min(MAX_SINGLE_TITLE_MAX_WIDTH, rawMaxWidth),
    };
  }

  if (input.crowded || input.availableWidth < minCountSegmentWidth) {
    return {
      mode: "compact",
      action: "open-sheet",
      count: totalCount,
      otherGroupCount,
      sideChatCount,
      priorityStatus,
      singleMember: null,
    };
  }

  return {
    mode: "count",
    action: "open-sheet",
    count: totalCount,
    otherGroupCount,
    sideChatCount,
    priorityStatus,
    singleMember: null,
    labelMaxWidth: Math.max(0, Math.floor(input.availableWidth - SEGMENT_CHROME_OVERHEAD)),
  };
}

/**
 * Decides where navigation goes after settling the currently viewed thread in a group:
 * switches seamlessly to the highest-urgency remaining active member, or returns Home
 * when the last active member in the group was settled.
 */
export function resolveSettleCurrentGroupMemberOutcome(input: {
  readonly currentThreadKey: string;
  readonly activeMembers: ReadonlyArray<MobileGroupMemberItem>;
}): SettleCurrentGroupMemberOutcome {
  const nextActive = input.activeMembers.find((member) => member.key !== input.currentThreadKey);
  if (nextActive) {
    return { kind: "switch", target: nextActive };
  }
  return { kind: "return-home" };
}

/**
 * Computes aggregate group triage state for ThreadHeader's group management menu.
 * Follows the shared `Pinned > Active > Snoozed > Settled` group model and restricts Snooze
 * strictly to the group level.
 */
export function resolveMobileGroupHeaderState(input: {
  readonly currentThread: EnvironmentThreadShell;
  readonly members: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: string;
  readonly canPinMember?: ((member: EnvironmentThreadShell) => boolean) | undefined;
  readonly canSnoozeMember?: ((member: EnvironmentThreadShell) => boolean) | undefined;
  readonly canSettleMember?: ((member: EnvironmentThreadShell) => boolean) | undefined;
}): MobileGroupHeaderState | null {
  const rawGroup = input.currentThread.group;
  if (!rawGroup || input.currentThread.archivedAt !== null) return null;

  const canPinMember = input.canPinMember ?? (() => true);
  const canSnoozeMember = input.canSnoozeMember ?? (() => true);
  const canSettleMember = input.canSettleMember ?? (() => true);

  const currentKey = scopedThreadKey(input.currentThread.environmentId, input.currentThread.id);
  const byKey = new Map<string, EnvironmentThreadShell>();
  for (const member of input.members) {
    if (member.archivedAt !== null || member.group?.id !== rawGroup.id) continue;
    byKey.set(scopedThreadKey(member.environmentId, member.id), member);
  }
  if (!byKey.has(currentKey)) {
    byKey.set(currentKey, input.currentThread);
  }
  const allMembers = [...byKey.values()];
  const group = resolveResolvedThreadGroup(rawGroup, allMembers);

  const unsettledMembers = allMembers.filter((member) => member.settledOverride !== "settled");
  const settledMembers = allMembers.filter((member) => member.settledOverride === "settled");
  const pinnedMembers = allMembers.filter((member) => member.pinnedAt != null);
  const snoozedMembers = unsettledMembers.filter((member) =>
    effectiveSnoozed(member, { now: input.now }),
  );
  // Active (non-settled, non-snoozed) members are the sole targets for Pin and Snooze so mixed groups never reopen settled or wake snoozed threads.
  const activeMembers = unsettledMembers.filter(
    (member) => !effectiveSnoozed(member, { now: input.now }),
  );
  const pinnableMembers = activeMembers;
  const allActiveCanSnooze =
    activeMembers.length > 0 &&
    activeMembers.every(
      (member) => canSnooze(member, { now: input.now }) && canSnoozeMember(member),
    );
  const snoozableMembers = allActiveCanSnooze ? activeMembers : [];

  const isAllSettled = unsettledMembers.length === 0 && settledMembers.length > 0;
  const isGroupPinned = !isAllSettled && pinnedMembers.length > 0;
  const isGroupSnoozed =
    unsettledMembers.length > 0 && snoozedMembers.length === unsettledMembers.length;
  const isCurrentSettled = input.currentThread.settledOverride === "settled";
  const wakeableMembers = snoozedMembers.filter(
    (member) => !threadLimitRecoveryOwnsSnooze(member, Date.parse(input.now)),
  );

  return {
    group,
    memberCount: allMembers.length,
    unsettledMembers,
    settledMembers,
    pinnedMembers,
    pinnableMembers,
    snoozedMembers,
    wakeableMembers,
    snoozableMembers,
    isAllSettled,
    isGroupPinned,
    isGroupSnoozed,
    isCurrentSettled,
    canPin:
      !isGroupPinned &&
      !isAllSettled &&
      !isGroupSnoozed &&
      pinnableMembers.length > 0 &&
      pinnableMembers.every(canPinMember),
    canUnpin: isGroupPinned && pinnedMembers.length > 0 && pinnedMembers.every(canPinMember),
    canSnoozeGroup: !isAllSettled && !isGroupSnoozed && allActiveCanSnooze,
    canWakeGroup:
      isGroupSnoozed &&
      wakeableMembers.length > 0 &&
      wakeableMembers.length === snoozedMembers.length &&
      wakeableMembers.every(canSnoozeMember),
    canSettleGroup:
      !isAllSettled && unsettledMembers.length > 0 && unsettledMembers.every(canSettleMember),
    canReopenGroup:
      isAllSettled && settledMembers.length > 0 && settledMembers.every(canSettleMember),
    canSettleCurrent: !isCurrentSettled && canSettleMember(input.currentThread),
    canReopenCurrent: isCurrentSettled && canSettleMember(input.currentThread),
  };
}

/**
 * Lists distinct project/machine destinations where a new thread can start inside a group,
 * preserving member order and showing machine labels when the group spans multiple hosts.
 */
export function resolveGroupNewThreadDestinations(input: {
  readonly members: ReadonlyArray<Pick<EnvironmentThreadShell, "environmentId" | "projectId">>;
  readonly projectLabel: (projectRef: ScopedProjectRef) => string | null;
  readonly environmentLabel: (environmentId: EnvironmentId) => string | null;
}): ReadonlyArray<MobileGroupDestination> {
  const seen = new Set<string>();
  const destinations: Array<Omit<MobileGroupDestination, "environmentLabel">> = [];
  for (const { environmentId, projectId } of input.members) {
    const key = `${environmentId}:${projectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const projectRef: ScopedProjectRef = { environmentId, projectId };
    const projectLabel = input.projectLabel(projectRef);
    if (projectLabel !== null) {
      destinations.push({ projectRef, projectLabel });
    }
  }
  const machines = new Set(destinations.map(({ projectRef }) => projectRef.environmentId));
  return destinations.map((destination) => ({
    ...destination,
    environmentLabel:
      machines.size > 1 ? input.environmentLabel(destination.projectRef.environmentId) : null,
  }));
}

/** Chooses a comfortable initial iOS sheet detent height for the segmented group sheet. */
export function resolveGroupSheetInitialDetent(input: {
  readonly activeCount: number;
  readonly settledCount: number;
  readonly sideChatCount: number;
  readonly hasNewThreadAction: boolean;
  readonly hasNewSideChatAction: boolean;
}): number {
  const sectionCount =
    Number(input.activeCount > 0) +
    Number(input.settledCount > 0) +
    Number(input.sideChatCount > 0);
  const rows =
    input.activeCount +
    input.settledCount +
    input.sideChatCount +
    Number(input.hasNewThreadAction) +
    Number(input.hasNewSideChatAction);
  const weight = rows + Math.max(0, sectionCount - 1);
  if (weight <= 3) return 0.42;
  if (weight <= 5) return 0.56;
  return 0.72;
}

/** Builds the in-place Thread detail payload for switching to a sibling member without stacking. */
export function buildGroupMemberNavigationDetail(
  shell: Pick<EnvironmentThreadShell, "environmentId" | "id">,
) {
  return {
    name: "Thread" as const,
    params: {
      environmentId: String(shell.environmentId),
      threadId: String(shell.id),
    },
  };
}

/** Builds the draft Thread detail payload for starting a new thread inside `group`. */
export function buildGroupDraftNavigationDetail(input: {
  readonly requestId: string;
  readonly projectRef: ScopedProjectRef;
  readonly group: ThreadGroup;
}) {
  return {
    name: "Thread" as const,
    params: {
      draft: {
        requestId: input.requestId,
        environmentId: String(input.projectRef.environmentId),
        projectId: String(input.projectRef.projectId),
        group: input.group,
      },
    },
  };
}

/**
 * Runs a single-thread settle inside a group and applies post-settle navigation when settling the
 * currently viewed thread (switching to the next urgent active member or returning Home).
 */
export async function executeSettleGroupMember(input: {
  readonly member: MobileGroupMemberItem;
  readonly currentThreadKey: string;
  readonly activeMembers: ReadonlyArray<MobileGroupMemberItem>;
  readonly settleThread: (shell: EnvironmentThreadShell) => Promise<boolean>;
  readonly switchToMember: (shell: EnvironmentThreadShell) => void;
  readonly returnHome: () => void;
}): Promise<boolean> {
  const outcome = input.member.isCurrent
    ? resolveSettleCurrentGroupMemberOutcome({
        currentThreadKey: input.currentThreadKey,
        activeMembers: input.activeMembers,
      })
    : null;
  const settled = await input.settleThread(input.member.shell);
  if (!settled || outcome === null) return settled;
  if (outcome.kind === "switch") {
    input.switchToMember(outcome.target.shell);
  } else {
    input.returnHome();
  }
  return true;
}

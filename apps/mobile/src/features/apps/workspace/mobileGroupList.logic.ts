/**
 * [INPUT]: Listed thread shells, thread-list layout options, group permissions, project metadata, and swipe preferences.
 * [OUTPUT]: Single-row non-splitting mobile group projection, urgent status subtitle extraction, anchor/project resolution, and whole-group swipe/menu descriptors.
 * [POS]: Core pure logic for mobile Home and iPad sidebar thread-group workspaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MenuAction } from "@react-native-menu/menu";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  threadGroupIcons,
  threadGroupPullRequestCount,
  threadGroups,
} from "@t3tools/client-runtime/state/thread-groups";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import {
  isThreadWorking,
  sortInboxThreadsByReturn,
  sortWorkingThreadsBySend,
} from "@t3tools/client-runtime/state/thread-inbox";
import {
  canSnooze,
  effectiveSnoozed,
  hasQueuedTurnStart,
  QUEUED_TURN_START_GRACE_MS,
  snoozeWakeLabel,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  resolveSettledThreadTimestamp,
  resolveThreadActivityTimestamp,
  sortActiveThreadsByOrderKey,
  sortPinnedThreadsByOrderKey,
  sortSettledThreads,
} from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus as resolveSharedThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { sameThreadGroup, type ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { mSource, msg, part, plural } from "gt-react-native";

import type { MessageResolver } from "../../../i18n/messages";
import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { applyPendingThreadOrder, type PendingThreadOrder } from "../../threads/threadOrder";
import {
  DEFAULT_THREAD_SWIPES,
  hasDefaultThreadSwipes,
  type ThreadSwipePreferences,
} from "../settings/threadSwipeActions.logic";

type MobileGroupStatusDot = "attention" | "failed" | "unread" | "working";

interface MobileGroupProjectedThreadItem {
  readonly thread: EnvironmentThreadShell;
  readonly variant: "card" | "slim";
  readonly snoozed: boolean;
  readonly pinned: boolean;
  readonly wokeAt: string | null;
  readonly isLast: boolean;
}

interface MobileGroupHeading {
  readonly key: string;
  readonly group: ThreadGroup;
  readonly section: MobileGroupSection;
  readonly count: number;
  readonly partial: boolean;
  readonly collapsed: boolean;
  readonly active: boolean;
  readonly dot: MobileGroupStatusDot | null;
  readonly pullRequestCount: number;
  readonly sharedWakeAt: string | null;
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly threadKeys: ReadonlyArray<string>;
  readonly mobileGroup: MobileThreadGroupSummary;
}

interface MobileGroupHeadingPlacement {
  readonly index: number;
  readonly heading: MobileGroupHeading;
}

interface MobileGroupProjectedLayout {
  readonly items: MobileGroupProjectedThreadItem[];
  readonly hiddenSettledCount: number;
  readonly listedSettledThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly workingCount: number;
  readonly workingShelfHeaderIndex: number | null;
  readonly snoozedCount: number;
  readonly snoozedShelfHeaderIndex: number | null;
  readonly settledCount: number;
  readonly settledShelfHeaderIndex: number | null;
  readonly nextSnoozeWakeAt: string | null;
  readonly contentOnlyThreadKeys: ReadonlySet<string>;
  readonly groupHeadings: ReadonlyArray<MobileGroupHeadingPlacement>;
}

interface MobileGroupListItem<THeading extends { readonly key: string }> {
  readonly type: "group";
  readonly key: string;
  readonly heading: THeading;
  readonly sharedWakeLabelText: string | undefined;
  readonly mobileGroup: MobileThreadGroupRowModel;
  readonly snoozePresetMinute: string | undefined;
  readonly showTrailingDivider: boolean;
}

export type MobileGroupSection = "pinned" | "active" | "snoozed" | "settled";

export type MobileGroupUrgencyKind =
  | "input"
  | "action"
  | "approval"
  | "request"
  | "limited"
  | "failed"
  | "working"
  | "waiting"
  | "unread"
  | "idle";

export interface MobileGroupUrgentSummary {
  readonly kind: MobileGroupUrgencyKind;
  readonly highlightThread: EnvironmentThreadShell | null;
  readonly highlightTitle: string | null;
  /** Number of active members sharing `kind` (0 for `idle`). */
  readonly statusCount: number;
  readonly totalCount: number;
  readonly activeCount: number;
  readonly settledCount: number;
  readonly snoozedCount: number;
}

export interface MobileGroupSubtitleParts {
  readonly highlightTitle: string | null;
  readonly statusLabel: string | null;
  readonly countLabel: string;
  readonly text: string;
}

export interface MobileGroupProjectRef {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}

/** Clock- and locale-independent group workspace summary carried on `ThreadListGroupHeading`. */
export interface MobileThreadGroupSummary {
  readonly group: ThreadGroup;
  readonly section: MobileGroupSection;
  readonly members: ReadonlyArray<EnvironmentThreadShell>;
  readonly activeMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly snoozedMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly settledMembers: ReadonlyArray<EnvironmentThreadShell>;
  readonly anchorThread: EnvironmentThreadShell;
  readonly primaryProjectRef: MobileGroupProjectRef;
  readonly urgentSummary: MobileGroupUrgentSummary;
  readonly dot: MobileGroupStatusDot | null;
  readonly pullRequestCount: number;
  readonly sharedWakeAt: string | null;
  readonly earliestWakeAt: string | null;
  readonly wakeAt: string | null;
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly isSelected: boolean;
  readonly isPinned: boolean;
  readonly isSnoozed: boolean;
  readonly isSettled: boolean;
  readonly partial: boolean;
  readonly snoozeGateExpiryMs: number | null;
}

/** Resolved display model for `MobileThreadGroupRow` and `LegendList` item equality. */
export interface MobileThreadGroupRowModel extends MobileThreadGroupSummary {
  readonly subtitle: MobileGroupSubtitleParts;
  readonly timeLabel: string;
  readonly wakeLabelText: string | undefined;
  readonly canSnooze: boolean;
}

export interface MobileGroupDestination {
  readonly project: EnvironmentProject;
  readonly projectLabel: string;
  readonly environmentLabel: string | null;
}

export type MobileGroupActionKind = "pin" | "unpin" | "settle" | "reopen" | "snooze" | "wake";

export type MobileGroupSwipeActionId =
  | "settle"
  | "unsettle"
  | "snooze"
  | "unsnooze"
  | "pin"
  | "unpin";

export interface MobileGroupSwipeButtons {
  readonly primary: MobileGroupSwipeActionId | null;
  readonly secondary: MobileGroupSwipeActionId | null;
  readonly fullSwipeAction: "primary" | "none";
  readonly resetKeySuffix: string;
}

const URGENCY_RANK: Record<MobileGroupUrgencyKind, number> = {
  input: 0,
  action: 0,
  approval: 1,
  request: 2,
  limited: 2,
  failed: 3,
  working: 4,
  waiting: 5,
  unread: 6,
  idle: 7,
};

function parseTimestampMs(isoDate: string | null | undefined): number {
  if (!isoDate) return 0;
  const parsed = Date.parse(isoDate);
  return Number.isFinite(parsed) ? parsed : 0;
}

function memberActivityMs(thread: EnvironmentThreadShell): number {
  return parseTimestampMs(resolveThreadActivityTimestamp(thread) ?? thread.createdAt);
}

function memberSettledMs(thread: EnvironmentThreadShell): number {
  return parseTimestampMs(resolveSettledThreadTimestamp(thread) ?? thread.createdAt);
}

function memberCreatedMs(thread: EnvironmentThreadShell): number {
  return parseTimestampMs(thread.createdAt);
}

function isMemberQueued(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "id">,
  queuedThreadKeys: ReadonlySet<string> | undefined,
): boolean {
  return queuedThreadKeys?.has(scopedThreadKey(thread.environmentId, thread.id)) === true;
}

function isMemberSettled(
  thread: EnvironmentThreadShell,
  options: { readonly now: string; readonly queuedThreadKeys?: ReadonlySet<string> | undefined },
): boolean {
  return (
    !effectiveSnoozed(thread, { now: options.now }) &&
    thread.settledOverride === "settled" &&
    !isMemberQueued(thread, options.queuedThreadKeys)
  );
}

function partitionGroupMembers(
  members: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly now: string; readonly queuedThreadKeys?: ReadonlySet<string> | undefined },
) {
  const activeMembers: EnvironmentThreadShell[] = [];
  const snoozedMembers: EnvironmentThreadShell[] = [];
  const settledMembers: EnvironmentThreadShell[] = [];
  for (const member of members) {
    if (effectiveSnoozed(member, { now: options.now })) {
      snoozedMembers.push(member);
    } else if (isMemberSettled(member, options)) {
      settledMembers.push(member);
    } else {
      activeMembers.push(member);
    }
  }
  return { activeMembers, snoozedMembers, settledMembers };
}

/** Resolves the single non-splitting section for a group: Pinned > Active > Snoozed > Settled. */
export function resolveMobileGroupSection(
  members: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly now: string; readonly queuedThreadKeys?: ReadonlySet<string> | undefined },
): MobileGroupSection {
  if (members.length === 0) return "settled";
  const { activeMembers, snoozedMembers, settledMembers } = partitionGroupMembers(members, options);
  const allSettled = settledMembers.length === members.length;
  const hasPinnedUnsnoozed = members.some(
    (member) => !effectiveSnoozed(member, { now: options.now }) && member.pinnedAt != null,
  );
  const allPinnedUnsnoozed = members.every(
    (member) => !effectiveSnoozed(member, { now: options.now }) && member.pinnedAt != null,
  );

  if ((hasPinnedUnsnoozed && !allSettled) || allPinnedUnsnoozed) {
    return "pinned";
  }
  if (activeMembers.length > 0) {
    return "active";
  }
  if (snoozedMembers.length > 0) {
    return "snoozed";
  }
  return "settled";
}

export function resolveMobileGroupUrgencyKind(
  thread: EnvironmentThreadShell,
): MobileGroupUrgencyKind {
  const status = resolveSharedThreadListRowStatus(thread);
  switch (status) {
    case "input":
      return "input";
    case "action":
      return "action";
    case "approval":
      return "approval";
    case "request":
      return "request";
    case "limited":
      return "limited";
    case "failed":
      return "failed";
    case "preparing":
    case "working":
      return "working";
    case "waiting":
      return "waiting";
    case "ready":
      return hasUnseenCompletion(thread) ? "unread" : "idle";
    case "connecting":
    case "reconnecting":
    case "offline":
      return "idle";
  }
}

export function resolveMobileGroupUrgencyRank(kind: MobileGroupUrgencyKind): number {
  return URGENCY_RANK[kind];
}

export function resolveMobileGroupDot(kind: MobileGroupUrgencyKind): MobileGroupStatusDot | null {
  switch (kind) {
    case "input":
    case "action":
    case "approval":
    case "request":
    case "limited":
      return "attention";
    case "failed":
      return "failed";
    case "working":
      return "working";
    case "unread":
      return "unread";
    case "waiting":
    case "idle":
      return null;
  }
}

function compareMostRecentActivity(
  left: EnvironmentThreadShell,
  right: EnvironmentThreadShell,
): number {
  return (
    memberActivityMs(right) - memberActivityMs(left) ||
    memberCreatedMs(right) - memberCreatedMs(left) ||
    left.id.localeCompare(right.id) ||
    left.environmentId.localeCompare(right.environmentId)
  );
}

function comparePrimaryOrigin(left: EnvironmentThreadShell, right: EnvironmentThreadShell): number {
  return (
    memberCreatedMs(left) - memberCreatedMs(right) ||
    left.id.localeCompare(right.id) ||
    left.environmentId.localeCompare(right.environmentId)
  );
}

/**
 * Extracts the most urgent child thread summary for a mobile group row.
 * Evaluates active (unsettled, unsnoozed) members when the group is Pinned or Active.
 */
export function resolveMobileGroupUrgentSummary(
  members: ReadonlyArray<EnvironmentThreadShell>,
  section: MobileGroupSection,
  options: { readonly now: string; readonly queuedThreadKeys?: ReadonlySet<string> | undefined },
): MobileGroupUrgentSummary {
  const { activeMembers, snoozedMembers, settledMembers } = partitionGroupMembers(members, options);
  const totalCount = members.length;
  const baseCounts = {
    totalCount,
    activeCount: activeMembers.length,
    settledCount: settledMembers.length,
    snoozedCount: snoozedMembers.length,
  };

  if (section === "snoozed" || section === "settled" || activeMembers.length === 0) {
    return {
      kind: "idle",
      highlightThread: null,
      highlightTitle: null,
      statusCount: 0,
      ...baseCounts,
    };
  }

  let bestThread: EnvironmentThreadShell | null = null;
  let bestKind: MobileGroupUrgencyKind = "idle";
  let bestRank = URGENCY_RANK.idle;
  const countByKind = new Map<MobileGroupUrgencyKind, number>();

  for (const member of activeMembers) {
    const kind = resolveMobileGroupUrgencyKind(member);
    const rank = URGENCY_RANK[kind];
    if (kind !== "idle") {
      countByKind.set(kind, (countByKind.get(kind) ?? 0) + 1);
    }
    if (
      bestThread === null ||
      rank < bestRank ||
      (rank === bestRank && compareMostRecentActivity(member, bestThread) < 0)
    ) {
      bestThread = member;
      bestKind = kind;
      bestRank = rank;
    }
  }

  return {
    kind: bestKind,
    highlightThread: bestThread,
    highlightTitle: bestThread?.title ?? null,
    statusCount: bestKind === "idle" ? 0 : (countByKind.get(bestKind) ?? 1),
    ...baseCounts,
  };
}

function formatThreadCountLabel(count: number, partial: boolean, resolve: MessageResolver): string {
  const shown = `${count}${partial ? "+" : ""}`;
  return resolve(
    msg`${plural(
      { count },
      {
        one: part`${{ shown }} thread`,
        other: part`${{ shown }} threads`,
      },
    )}`,
  );
}

function formatUrgencyStatusLabel(
  kind: Exclude<MobileGroupUrgencyKind, "idle">,
  statusCount: number,
  resolve: MessageResolver,
): string {
  if (statusCount > 1) {
    switch (kind) {
      case "input":
        return resolve(msg`${{ count: statusCount }} need input`);
      case "action":
        return resolve(msg`${{ count: statusCount }} need you`);
      case "approval":
        return resolve(msg`${{ count: statusCount }} need approval`);
      case "request":
        return resolve(msg`${{ count: statusCount }} requests`);
      case "limited":
        return resolve(msg`${{ count: statusCount }} limited`);
      case "failed":
        return resolve(msg`${{ count: statusCount }} failed`);
      case "working":
        return resolve(msg`${{ count: statusCount }} working`);
      case "waiting":
        return resolve(msg`${{ count: statusCount }} waiting`);
      case "unread":
        return resolve(msg`${{ count: statusCount }} done`);
    }
  }
  switch (kind) {
    case "input":
      return resolve(msg({ context: "group row urgent status" })`Needs input`);
    case "action":
      return resolve(msg({ context: "group row urgent status" })`Needs you`);
    case "approval":
      return resolve(msg({ context: "group row urgent status" })`Needs approval`);
    case "request":
      return resolve(msg({ context: "group row urgent status" })`Guest request`);
    case "limited":
      return resolve(msg({ context: "group row urgent status" })`Usage limited`);
    case "failed":
      return resolve(msg({ context: "group row urgent status" })`Failed`);
    case "working":
      return resolve(msg({ context: "group row urgent status" })`Working`);
    case "waiting":
      return resolve(msg({ context: "group row urgent status" })`Waiting`);
    case "unread":
      return resolve(msg({ context: "group row urgent status" })`Done`);
  }
}

/**
 * Formats the condensed mobile subtitle for a group row so users can scan blockers or progress
 * at a glance without hover. Returns structured parts so narrow widths truncate only the title.
 */
export function formatMobileGroupSubtitle(
  summary: MobileGroupUrgentSummary,
  section: MobileGroupSection,
  options?: {
    readonly partial?: boolean;
    readonly resolve?: MessageResolver;
    readonly groupName?: string | undefined;
  },
): MobileGroupSubtitleParts {
  const resolve = options?.resolve ?? mSource;
  const countLabel = formatThreadCountLabel(summary.totalCount, options?.partial === true, resolve);
  const normalizedGroupName = options?.groupName?.trim().toLowerCase() || null;
  const rawHighlight = summary.highlightTitle?.trim() || null;
  const highlightTitle =
    rawHighlight !== null &&
    (normalizedGroupName === null || rawHighlight.toLowerCase() !== normalizedGroupName)
      ? rawHighlight
      : null;

  if (section === "snoozed" || section === "settled") {
    return {
      highlightTitle: null,
      statusLabel: null,
      countLabel,
      text: countLabel,
    };
  }

  if (summary.kind !== "idle") {
    const statusLabel = formatUrgencyStatusLabel(summary.kind, summary.statusCount, resolve);
    if (summary.statusCount > 1) {
      return {
        highlightTitle: null,
        statusLabel,
        countLabel,
        text: `${statusLabel} · ${countLabel}`,
      };
    }
    const text = highlightTitle
      ? `${highlightTitle} · ${statusLabel} · ${countLabel}`
      : `${statusLabel} · ${countLabel}`;
    return {
      highlightTitle,
      statusLabel,
      countLabel,
      text,
    };
  }

  if (highlightTitle && summary.totalCount > 1) {
    return {
      highlightTitle,
      statusLabel: null,
      countLabel,
      text: `${highlightTitle} · ${countLabel}`,
    };
  }
  if (highlightTitle) {
    return {
      highlightTitle,
      statusLabel: null,
      countLabel,
      text: highlightTitle,
    };
  }
  return {
    highlightTitle: null,
    statusLabel: null,
    countLabel,
    text: countLabel,
  };
}

/** Picks the tap anchor: selected > urgent blocker > recent active > soonest wake > latest settled. */
export function resolveMobileGroupAnchorThread(
  members: ReadonlyArray<EnvironmentThreadShell>,
  section: MobileGroupSection,
  options: {
    readonly now: string;
    readonly selectedThreadKey?: string | null | undefined;
    readonly queuedThreadKeys?: ReadonlySet<string> | undefined;
  },
): EnvironmentThreadShell {
  const selectedKey = options.selectedThreadKey ?? null;
  if (selectedKey !== null) {
    const selected = members.find(
      (member) => scopedThreadKey(member.environmentId, member.id) === selectedKey,
    );
    if (selected) return selected;
  }

  const { activeMembers, snoozedMembers, settledMembers } = partitionGroupMembers(members, options);

  if (activeMembers.length > 0) {
    const urgent = resolveMobileGroupUrgentSummary(members, section, options);
    if (urgent.highlightThread !== null && URGENCY_RANK[urgent.kind] <= URGENCY_RANK.failed) {
      return urgent.highlightThread;
    }
    return [...activeMembers].sort(compareMostRecentActivity)[0]!;
  }

  if (snoozedMembers.length > 0) {
    return [...snoozedMembers].sort(
      (left, right) =>
        parseTimestampMs(left.snoozedUntil) - parseTimestampMs(right.snoozedUntil) ||
        compareMostRecentActivity(left, right),
    )[0]!;
  }

  if (settledMembers.length > 0) {
    return [...settledMembers].sort(
      (left, right) =>
        memberSettledMs(right) - memberSettledMs(left) || comparePrimaryOrigin(left, right),
    )[0]!;
  }

  return [...members].sort(comparePrimaryOrigin)[0]!;
}

/**
 * Resolves the owning project folder for a group:
 * single-project groups map to their project; cross-project groups map to the earliest/primary member's project.
 */
export function resolveMobileGroupPrimaryProjectRef(
  members: ReadonlyArray<EnvironmentThreadShell>,
): MobileGroupProjectRef {
  const first = members[0]!;
  const firstKey = scopedProjectKey(first.environmentId, first.projectId);
  if (
    members.every((member) => scopedProjectKey(member.environmentId, member.projectId) === firstKey)
  ) {
    return { environmentId: first.environmentId, projectId: first.projectId };
  }
  const primary = [...members].sort(comparePrimaryOrigin)[0]!;
  return { environmentId: primary.environmentId, projectId: primary.projectId };
}

export function resolveMobileGroupWakeTimes(
  members: ReadonlyArray<EnvironmentThreadShell>,
  section: MobileGroupSection,
  now: string,
): {
  readonly sharedWakeAt: string | null;
  readonly earliestWakeAt: string | null;
  readonly wakeAt: string | null;
} {
  if (section !== "snoozed") {
    return { sharedWakeAt: null, earliestWakeAt: null, wakeAt: null };
  }
  const wakes = members
    .filter((member) => effectiveSnoozed(member, { now }) && member.snoozedUntil != null)
    .map((member) => member.snoozedUntil!);
  if (wakes.length === 0) {
    return { sharedWakeAt: null, earliestWakeAt: null, wakeAt: null };
  }
  const firstWake = wakes[0]!;
  const sharedWakeAt = wakes.every((wake) => wake === firstWake) ? firstWake : null;
  let earliestWakeAt = firstWake;
  let earliestMs = parseTimestampMs(firstWake);
  for (let index = 1; index < wakes.length; index += 1) {
    const candidate = wakes[index]!;
    const ms = parseTimestampMs(candidate);
    if (ms < earliestMs) {
      earliestMs = ms;
      earliestWakeAt = candidate;
    }
  }
  return {
    sharedWakeAt,
    earliestWakeAt,
    wakeAt: sharedWakeAt ?? earliestWakeAt,
  };
}

export function resolveMobileGroupSnoozeGateExpiryMs(
  activeMembers: ReadonlyArray<EnvironmentThreadShell>,
): number | null {
  let latestExpiry: number | null = null;
  for (const thread of activeMembers) {
    if (thread.hasPendingApprovals || thread.pendingSubagentRequest != null) return null;
    if (!hasQueuedTurnStart(thread, { now: thread.latestUserMessageAt ?? "" })) continue;
    const messageAtMs = Date.parse(thread.latestUserMessageAt ?? "");
    if (Number.isNaN(messageAtMs)) continue;
    const expiry = messageAtMs + QUEUED_TURN_START_GRACE_MS;
    if (latestExpiry === null || expiry > latestExpiry) latestExpiry = expiry;
  }
  return latestExpiry;
}

export function canSnoozeMobileGroup(
  activeMembers: ReadonlyArray<EnvironmentThreadShell>,
  now: string,
): boolean {
  return activeMembers.length > 0 && activeMembers.every((member) => canSnooze(member, { now }));
}

export function resolveMobileGroupTimeLabel(
  summary: Pick<MobileThreadGroupSummary, "section" | "activeMembers" | "members">,
  showWakeLabel: boolean,
  resolve: MessageResolver = mSource,
): string {
  if (showWakeLabel) return "";
  if (summary.section === "settled") {
    let latestIso: string | null = null;
    let latestMs = Number.NEGATIVE_INFINITY;
    for (const member of summary.members) {
      const iso = resolveSettledThreadTimestamp(member) ?? member.createdAt;
      const ms = parseTimestampMs(iso);
      if (ms > latestMs) {
        latestMs = ms;
        latestIso = iso;
      }
    }
    return latestIso ? formatCompactRelativeTime(latestIso, resolve) : "";
  }
  const pool = summary.activeMembers.length > 0 ? summary.activeMembers : summary.members;
  let latestIso: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const member of pool) {
    const iso = resolveThreadActivityTimestamp(member) ?? member.createdAt;
    const ms = parseTimestampMs(iso);
    if (ms > latestMs) {
      latestMs = ms;
      latestIso = iso;
    }
  }
  return latestIso ? formatCompactRelativeTime(latestIso, resolve) : "";
}

/**
 * Resolves live member threads targeted by a whole-group action.
 * Uses all unarchived threads of the group so filtered-out members are handled consistently.
 */
export function resolveMobileGroupActionTargets(
  allThreads: ReadonlyArray<EnvironmentThreadShell>,
  groupId: string,
  action: MobileGroupActionKind,
  options: { readonly now: string; readonly queuedThreadKeys?: ReadonlySet<string> | undefined },
): EnvironmentThreadShell[] {
  const members = filterVisibleThreadListThreads(allThreads).filter(
    (thread) => thread.group?.id === groupId,
  );
  if (members.length === 0) return [];
  const { activeMembers, snoozedMembers, settledMembers } = partitionGroupMembers(members, options);

  switch (action) {
    case "pin":
      return activeMembers.length > 0 ? activeMembers : members;
    case "unpin":
      return members.filter((member) => member.pinnedAt != null);
    case "settle":
      return [...activeMembers, ...snoozedMembers];
    case "reopen":
      return settledMembers;
    case "snooze":
      return activeMembers;
    case "wake":
      return snoozedMembers.length > 0
        ? snoozedMembers
        : members.filter((member) => member.snoozedUntil != null);
  }
}

/**
 * Resolves unique eligible project/environment destinations for "New thread in group".
 */
export function resolveMobileGroupNewThreadDestinations(input: {
  readonly members: ReadonlyArray<EnvironmentThreadShell>;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly projectTitleByKey?: ReadonlyMap<string, string> | undefined;
  readonly environmentLabelById?: ReadonlyMap<EnvironmentId, string> | undefined;
  readonly canGroupOnEnvironment: (environmentId: EnvironmentId) => boolean;
}): MobileGroupDestination[] {
  const seen = new Set<string>();
  const base: Array<{ readonly project: EnvironmentProject; readonly projectLabel: string }> = [];
  for (const member of input.members) {
    const key = scopedProjectKey(member.environmentId, member.projectId);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!input.canGroupOnEnvironment(member.environmentId)) continue;
    const project = input.projectByKey.get(key);
    if (!project || project.archivedAt != null) continue;
    base.push({
      project,
      projectLabel: input.projectTitleByKey?.get(key) ?? project.title,
    });
  }
  const environments = new Set(base.map(({ project }) => project.environmentId));
  return base.map((entry) => ({
    ...entry,
    environmentLabel:
      environments.size > 1
        ? (input.environmentLabelById?.get(entry.project.environmentId) ?? null)
        : null,
  }));
}

export function resolveMobileGroupSwipeButtons(input: {
  readonly section: MobileGroupSection;
  readonly settlementSupported: boolean;
  readonly snoozeSupported: boolean;
  readonly canSnooze: boolean;
  readonly pinningSupported: boolean;
  readonly canOperate: boolean;
  readonly canTriage: boolean;
  readonly threadSwipes?: ThreadSwipePreferences | undefined;
}): MobileGroupSwipeButtons {
  if (!input.canTriage && !input.canOperate) {
    return { primary: null, secondary: null, fullSwipeAction: "none", resetKeySuffix: "none:none" };
  }

  if (input.section === "snoozed") {
    const primary: MobileGroupSwipeActionId | null =
      input.snoozeSupported && input.canTriage ? "unsnooze" : null;
    const secondary: MobileGroupSwipeActionId | null =
      input.settlementSupported && input.canTriage ? "settle" : null;
    return finalizeSwipeButtons(primary, secondary);
  }

  if (input.section === "settled") {
    const primary: MobileGroupSwipeActionId | null =
      input.settlementSupported && input.canTriage ? "unsettle" : null;
    return finalizeSwipeButtons(primary, null);
  }

  const defaultPrimary: MobileGroupSwipeActionId | null =
    input.settlementSupported && input.canTriage ? "settle" : null;
  const defaultSnooze: MobileGroupSwipeActionId | null =
    input.snoozeSupported && input.canTriage && input.canSnooze ? "snooze" : null;
  const pinAction: MobileGroupSwipeActionId | null =
    input.pinningSupported && input.canOperate
      ? input.section === "pinned"
        ? "unpin"
        : "pin"
      : null;

  const preferences = input.threadSwipes ?? DEFAULT_THREAD_SWIPES;
  if (hasDefaultThreadSwipes(preferences)) {
    return finalizeSwipeButtons(defaultPrimary, defaultSnooze ?? pinAction);
  }

  const resolveSlot = (slot: ThreadSwipePreferences["full"]): MobileGroupSwipeActionId | null => {
    switch (slot) {
      case "settle":
        return defaultPrimary;
      case "snooze":
        return defaultSnooze;
      case "pin":
        return pinAction;
      case "copy-thread":
      case "mark-unread":
        return null;
    }
  };

  const primary = resolveSlot(preferences.full);
  const secondary = resolveSlot(preferences.secondary);
  if (primary === null && secondary === null) {
    return finalizeSwipeButtons(defaultPrimary, defaultSnooze ?? pinAction);
  }
  return finalizeSwipeButtons(primary, secondary);
}

function finalizeSwipeButtons(
  primary: MobileGroupSwipeActionId | null,
  secondary: MobileGroupSwipeActionId | null,
): MobileGroupSwipeButtons {
  const effectivePrimary = primary ?? secondary;
  const effectiveSecondary = primary === null ? null : secondary;
  return {
    primary: effectivePrimary,
    secondary: effectiveSecondary,
    fullSwipeAction: primary === null ? "none" : "primary",
    resetKeySuffix: `${primary ?? "none"}:${secondary ?? "none"}`,
  };
}

export const MOBILE_GROUP_MENU_IDS = {
  newThreadPrefix: "group:new-thread:",
  newThreadMenu: "group:new-thread-menu",
  newThreadDisabled: "group:new-thread-disabled",
  pin: "group:pin",
  unpin: "group:unpin",
  settle: "group:settle",
  reopen: "group:reopen",
  snooze: "group:snooze",
  wake: "group:wake",
  edit: "group:edit",
  ungroup: "group:ungroup",
} as const;

const GROUP_TRIAGE_MENU_IDS = new Set<string>([
  MOBILE_GROUP_MENU_IDS.settle,
  MOBILE_GROUP_MENU_IDS.reopen,
  MOBILE_GROUP_MENU_IDS.snooze,
  MOBILE_GROUP_MENU_IDS.wake,
]);

export function buildMobileGroupMenuActions(
  input: {
    readonly section: MobileGroupSection;
    readonly destinations: ReadonlyArray<MobileGroupDestination>;
    readonly canOperate: boolean;
    readonly triageOnly: boolean;
    readonly canPin: boolean;
    readonly canSettle: boolean;
    readonly canSnooze: boolean;
    readonly canWake: boolean;
    readonly canEdit: boolean;
  },
  resolve: MessageResolver = mSource,
): MenuAction[] {
  const actions: MenuAction[] = [];

  if (!input.triageOnly) {
    if (input.destinations.length > 1) {
      actions.push({
        id: MOBILE_GROUP_MENU_IDS.newThreadMenu,
        title: resolve(msg("New thread in group")),
        image: "square.and.pencil",
        subactions: input.destinations.map((destination) => ({
          id: `${MOBILE_GROUP_MENU_IDS.newThreadPrefix}${destination.project.environmentId}:${destination.project.id}`,
          title: destination.projectLabel,
          ...(destination.environmentLabel ? { subtitle: destination.environmentLabel } : {}),
        })),
      });
    } else if (input.destinations.length === 1) {
      const only = input.destinations[0]!;
      actions.push({
        id: `${MOBILE_GROUP_MENU_IDS.newThreadPrefix}${only.project.environmentId}:${only.project.id}`,
        title: resolve(msg("New thread in group")),
        image: "square.and.pencil",
      });
    } else {
      actions.push({
        id: MOBILE_GROUP_MENU_IDS.newThreadDisabled,
        title: resolve(msg("New thread in group")),
        image: "square.and.pencil",
        attributes: { disabled: true },
      });
    }
  }

  if (!input.triageOnly && (input.section === "pinned" || input.section === "active")) {
    actions.push(
      input.section === "pinned"
        ? {
            id: MOBILE_GROUP_MENU_IDS.unpin,
            title: resolve(msg("Unpin group")),
            image: "pin.slash",
            attributes: { disabled: !input.canPin },
          }
        : {
            id: MOBILE_GROUP_MENU_IDS.pin,
            title: resolve(msg("Pin group")),
            image: "pin",
            attributes: { disabled: !input.canPin },
          },
    );
  }

  actions.push(
    input.section === "settled"
      ? {
          id: MOBILE_GROUP_MENU_IDS.reopen,
          title: resolve(msg("Reopen group")),
          image: "arrow.uturn.backward",
          attributes: { disabled: !input.canSettle },
        }
      : {
          id: MOBILE_GROUP_MENU_IDS.settle,
          title: resolve(msg("Settle group")),
          image: "checkmark",
          attributes: { disabled: !input.canSettle },
        },
  );

  if (input.section === "snoozed") {
    actions.push({
      id: MOBILE_GROUP_MENU_IDS.wake,
      title: resolve(msg("Wake group")),
      image: "clock",
      attributes: { disabled: !input.canWake },
    });
  } else if (input.section === "pinned" || input.section === "active") {
    actions.push({
      id: MOBILE_GROUP_MENU_IDS.snooze,
      title: resolve(msg("Snooze group")),
      image: "clock",
      attributes: { disabled: !input.canSnooze },
    });
  }

  if (!input.triageOnly) {
    actions.push({
      id: MOBILE_GROUP_MENU_IDS.edit,
      title: resolve(msg("Edit group")),
      image: "pencil",
      attributes: { disabled: !input.canEdit },
    });
    actions.push({
      id: MOBILE_GROUP_MENU_IDS.ungroup,
      title: resolve(msg("Ungroup threads")),
      image: "list.bullet.indent",
      attributes: { disabled: !input.canEdit, destructive: true },
    });
  }

  return input.triageOnly
    ? actions.filter((action) => GROUP_TRIAGE_MENU_IDS.has(action.id ?? ""))
    : actions;
}

export function buildMobileGroupListItem<THeading extends { readonly key: string }>(input: {
  readonly heading: THeading;
  readonly summary: MobileThreadGroupSummary;
  readonly snoozeLabelNow?: string | undefined;
  readonly snoozeEnvironmentIds?: ReadonlySet<EnvironmentId> | undefined;
  readonly resolve: MessageResolver;
}): MobileGroupListItem<THeading> {
  const { heading, summary, resolve } = input;
  const wakeLabelText =
    summary.wakeAt !== null && input.snoozeLabelNow !== undefined
      ? snoozeWakeLabel(summary.wakeAt, { now: input.snoozeLabelNow }, resolve)
      : undefined;
  const canSnoozeNow =
    (summary.section === "pinned" || summary.section === "active") &&
    canSnoozeMobileGroup(summary.activeMembers, input.snoozeLabelNow ?? "");
  const snoozePresetMinute =
    canSnoozeNow &&
    input.snoozeLabelNow !== undefined &&
    summary.environmentIds.every((id) => input.snoozeEnvironmentIds?.has(id) ?? true)
      ? input.snoozeLabelNow
      : undefined;
  const subtitle = formatMobileGroupSubtitle(summary.urgentSummary, summary.section, {
    partial: summary.partial,
    resolve,
    groupName: summary.group.name,
  });
  const timeLabel = resolveMobileGroupTimeLabel(summary, wakeLabelText !== undefined, resolve);
  const mobileGroup: MobileThreadGroupRowModel = {
    ...summary,
    subtitle,
    timeLabel,
    wakeLabelText,
    canSnooze: canSnoozeNow,
  };
  return {
    type: "group",
    key: heading.key,
    heading,
    sharedWakeLabelText: wakeLabelText,
    mobileGroup,
    snoozePresetMinute,
    showTrailingDivider: false,
  };
}

function sameThreadArray(
  left: ReadonlyArray<EnvironmentThreadShell>,
  right: ReadonlyArray<EnvironmentThreadShell>,
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export function mobileThreadGroupModelsEqual(
  left: MobileThreadGroupRowModel | undefined,
  right: MobileThreadGroupRowModel | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    sameThreadGroup(left.group, right.group) &&
    left.section === right.section &&
    left.anchorThread === right.anchorThread &&
    left.primaryProjectRef.environmentId === right.primaryProjectRef.environmentId &&
    left.primaryProjectRef.projectId === right.primaryProjectRef.projectId &&
    left.dot === right.dot &&
    left.pullRequestCount === right.pullRequestCount &&
    left.sharedWakeAt === right.sharedWakeAt &&
    left.earliestWakeAt === right.earliestWakeAt &&
    left.wakeAt === right.wakeAt &&
    left.isSelected === right.isSelected &&
    left.partial === right.partial &&
    left.canSnooze === right.canSnooze &&
    left.snoozeGateExpiryMs === right.snoozeGateExpiryMs &&
    left.timeLabel === right.timeLabel &&
    left.wakeLabelText === right.wakeLabelText &&
    left.subtitle.highlightTitle === right.subtitle.highlightTitle &&
    left.subtitle.statusLabel === right.subtitle.statusLabel &&
    left.subtitle.countLabel === right.subtitle.countLabel &&
    left.subtitle.text === right.subtitle.text &&
    left.urgentSummary.kind === right.urgentSummary.kind &&
    left.urgentSummary.statusCount === right.urgentSummary.statusCount &&
    left.urgentSummary.totalCount === right.urgentSummary.totalCount &&
    left.urgentSummary.activeCount === right.urgentSummary.activeCount &&
    left.urgentSummary.settledCount === right.urgentSummary.settledCount &&
    left.urgentSummary.snoozedCount === right.urgentSummary.snoozedCount &&
    left.environmentIds.join("\n") === right.environmentIds.join("\n") &&
    sameThreadArray(left.members, right.members)
  );
}

type SectionEntry =
  | { readonly kind: "thread"; readonly thread: EnvironmentThreadShell }
  | { readonly kind: "group"; readonly summary: MobileThreadGroupSummary };

/**
 * Projects listed threads into a `ThreadListLayout` where every thread group renders as exactly
 * one non-splitting workspace row in `Pinned > Active > Snoozed > Settled`.
 */
export function projectMobileGroupedThreadList(input: {
  readonly allThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly listedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: string;
  readonly pendingOrder?: PendingThreadOrder | null;
  readonly sortActiveBySend?: boolean;
  readonly workingShelfEnabled?: boolean;
  readonly workingShelfExpanded?: boolean;
  readonly isWorking?: (thread: EnvironmentThreadShell) => boolean;
  readonly inboxReturnAt?: (thread: EnvironmentThreadShell) => number | undefined;
  readonly snoozedShelfExpanded?: boolean;
  readonly settledShelfExpanded?: boolean;
  readonly selectedThreadKey?: string | null;
  readonly queuedThreadKeys?: ReadonlySet<string>;
  readonly settledLimit?: number;
  readonly isListedSettled?: (thread: EnvironmentThreadShell) => boolean;
  readonly unloadedSettledCount?: number;
  readonly resolveWokeAt: (
    thread: EnvironmentThreadShell,
    options: { readonly now: string },
  ) => string | null;
  readonly sortSettled: (
    settled: ReadonlyArray<EnvironmentThreadShell>,
  ) => ReadonlyArray<EnvironmentThreadShell>;
}): MobileGroupProjectedLayout {
  const { now, listedThreads, queuedThreadKeys } = input;
  const selectedThreadKey = input.selectedThreadKey ?? null;
  const workingShelfEnabled = input.workingShelfEnabled === true;

  const visibleAllThreads = filterVisibleThreadListThreads(input.allThreads);
  const groupIcons = threadGroupIcons(visibleAllThreads);
  // Scope filters decide WHICH groups appear; section, counts, permissions, and actions always
  // derive from the complete visible membership of each matching group.
  const matchingGroupIds = new Set<string>();
  for (const thread of listedThreads) {
    if (thread.group) matchingGroupIds.add(thread.group.id);
  }
  const groupedById = threadGroups(
    visibleAllThreads.filter(
      (thread) => thread.group != null && matchingGroupIds.has(thread.group.id),
    ),
  );

  let nextSnoozeWakeAt: string | null = null;
  const trackSnoozeWake = (thread: EnvironmentThreadShell) => {
    if (!effectiveSnoozed(thread, { now }) || thread.snoozedUntil == null) return;
    if (
      nextSnoozeWakeAt === null ||
      parseTimestampMs(thread.snoozedUntil) < parseTimestampMs(nextSnoozeWakeAt)
    ) {
      nextSnoozeWakeAt = thread.snoozedUntil;
    }
  };
  for (const thread of listedThreads) {
    if (!thread.group) trackSnoozeWake(thread);
  }
  for (const members of groupedById.values()) {
    for (const member of members) trackSnoozeWake(member);
  }

  const ungroupedPinned: EnvironmentThreadShell[] = [];
  const ungroupedActive: EnvironmentThreadShell[] = [];
  const ungroupedWorking: EnvironmentThreadShell[] = [];
  const ungroupedSnoozed: EnvironmentThreadShell[] = [];
  const ungroupedSettled: EnvironmentThreadShell[] = [];

  for (const thread of listedThreads) {
    if (thread.group) continue;
    if (effectiveSnoozed(thread, { now })) {
      ungroupedSnoozed.push(thread);
      continue;
    }
    if (isMemberSettled(thread, { now, queuedThreadKeys })) {
      ungroupedSettled.push(thread);
    } else if (thread.pinnedAt != null) {
      ungroupedPinned.push(thread);
    } else if (workingShelfEnabled && (input.isWorking ?? isThreadWorking)(thread)) {
      ungroupedWorking.push(thread);
    } else {
      ungroupedActive.push(thread);
    }
  }

  const summariesBySection: Record<MobileGroupSection, MobileThreadGroupSummary[]> = {
    pinned: [],
    active: [],
    snoozed: [],
    settled: [],
  };
  const summaryByGroupId = new Map<string, MobileThreadGroupSummary>();

  for (const [groupId, members] of groupedById) {
    const baseGroup = members[0]!.group!;
    const icon = groupIcons.get(groupId);
    const group = icon ? { ...baseGroup, icon } : baseGroup;
    const section = resolveMobileGroupSection(members, { now, queuedThreadKeys });
    const { activeMembers, snoozedMembers, settledMembers } = partitionGroupMembers(members, {
      now,
      queuedThreadKeys,
    });
    const urgentSummary = resolveMobileGroupUrgentSummary(members, section, {
      now,
      queuedThreadKeys,
    });
    const anchorThread = resolveMobileGroupAnchorThread(members, section, {
      now,
      selectedThreadKey,
      queuedThreadKeys,
    });
    const primaryProjectRef = resolveMobileGroupPrimaryProjectRef(members);
    const { sharedWakeAt, earliestWakeAt, wakeAt } = resolveMobileGroupWakeTimes(
      members,
      section,
      now,
    );
    const isSelected =
      selectedThreadKey !== null &&
      members.some(
        (member) => scopedThreadKey(member.environmentId, member.id) === selectedThreadKey,
      );
    const environmentIds = [...new Set(members.map((member) => member.environmentId))].sort();
    const partial =
      section === "settled" &&
      input.isListedSettled !== undefined &&
      members.some((member) => !input.isListedSettled!(member));

    const summary: MobileThreadGroupSummary = {
      group,
      section,
      members,
      activeMembers,
      snoozedMembers,
      settledMembers,
      anchorThread,
      primaryProjectRef,
      urgentSummary,
      dot:
        section === "pinned" || section === "active"
          ? resolveMobileGroupDot(urgentSummary.kind)
          : null,
      pullRequestCount: threadGroupPullRequestCount(members),
      sharedWakeAt,
      earliestWakeAt,
      wakeAt,
      environmentIds,
      isSelected,
      isPinned: section === "pinned",
      isSnoozed: section === "snoozed",
      isSettled: section === "settled",
      partial,
      snoozeGateExpiryMs:
        section === "pinned" || section === "active"
          ? resolveMobileGroupSnoozeGateExpiryMs(activeMembers)
          : null,
    };
    summariesBySection[section].push(summary);
    summaryByGroupId.set(groupId, summary);
  }

  // Deduplicates sorted threads (ungrouped + group members) into ordered SectionEntries.
  const toOrderedEntries = (
    sortedThreads: ReadonlyArray<EnvironmentThreadShell>,
  ): SectionEntry[] => {
    const entries: SectionEntry[] = [];
    const emittedGroups = new Set<string>();
    for (const thread of sortedThreads) {
      if (!thread.group) {
        entries.push({ kind: "thread", thread });
        continue;
      }
      if (emittedGroups.has(thread.group.id)) continue;
      const summary = summaryByGroupId.get(thread.group.id);
      if (!summary) continue;
      emittedGroups.add(thread.group.id);
      entries.push({ kind: "group", summary });
    }
    return entries;
  };

  // Pinned: combine ungrouped pinned threads + pinned members (or all members) of pinned groups.
  const pinnedCandidates = [
    ...ungroupedPinned,
    ...summariesBySection.pinned.flatMap((summary) => {
      const pinnedMembers = summary.members.filter(
        (member) => !effectiveSnoozed(member, { now }) && member.pinnedAt != null,
      );
      return pinnedMembers.length > 0 ? pinnedMembers : summary.members;
    }),
  ];
  const orderedPinnedEntries = toOrderedEntries(
    applyPendingThreadOrder(
      sortPinnedThreadsByOrderKey(pinnedCandidates),
      "pinned",
      input.pendingOrder ?? null,
    ),
  );

  // Active: combine ungrouped active threads + active members of active groups.
  const activeCandidates = [
    ...ungroupedActive,
    ...summariesBySection.active.flatMap((summary) => summary.activeMembers),
  ];
  const orderedActiveThreads = input.sortActiveBySend
    ? sortWorkingThreadsBySend(activeCandidates)
    : workingShelfEnabled
      ? sortInboxThreadsByReturn(activeCandidates, input.inboxReturnAt, listedThreads)
      : applyPendingThreadOrder(
          sortActiveThreadsByOrderKey(activeCandidates, undefined, listedThreads),
          "active",
          input.pendingOrder ?? null,
        );
  const orderedActiveEntries = toOrderedEntries(orderedActiveThreads);

  // Working: ungrouped working threads only (groups stay out of Working).
  const orderedWorking = sortWorkingThreadsBySend(ungroupedWorking);
  const visibleWorking =
    input.workingShelfExpanded === true
      ? orderedWorking
      : orderedWorking.filter(
          (thread) => scopedThreadKey(thread.environmentId, thread.id) === selectedThreadKey,
        );

  // Snoozed: combine ungrouped snoozed threads + snoozed members of snoozed groups by wake time.
  const snoozedCandidates = [
    ...ungroupedSnoozed,
    ...summariesBySection.snoozed.flatMap((summary) => summary.snoozedMembers),
  ];
  const orderedSnoozedEntries = toOrderedEntries(
    [...snoozedCandidates].sort(
      (left, right) =>
        parseTimestampMs(left.snoozedUntil) - parseTimestampMs(right.snoozedUntil) ||
        compareMostRecentActivity(left, right),
    ),
  );
  const visibleSnoozedEntries =
    input.snoozedShelfExpanded === true
      ? orderedSnoozedEntries
      : orderedSnoozedEntries.filter((entry) =>
          entry.kind === "thread"
            ? scopedThreadKey(entry.thread.environmentId, entry.thread.id) === selectedThreadKey
            : entry.summary.isSelected,
        );

  // Settled: combine ungrouped settled threads + fully settled groups sorted by most recent settled time.
  const orderedUngroupedSettled = input.sortSettled(ungroupedSettled);
  const settledCandidates = [
    ...orderedUngroupedSettled,
    ...summariesBySection.settled.map((summary) => {
      const sorted = sortSettledThreads(summary.members);
      return sorted[0] ?? summary.anchorThread;
    }),
  ];
  const orderedSettledEntries = toOrderedEntries(sortSettledThreads(settledCandidates));
  const isEntryListedSettled = (entry: SectionEntry): boolean => {
    if (input.isListedSettled === undefined) return true;
    return entry.kind === "thread"
      ? input.isListedSettled(entry.thread)
      : entry.summary.members.some(input.isListedSettled);
  };
  const listedSettledEntries = orderedSettledEntries.filter(isEntryListedSettled);
  const listedSettledThreads: EnvironmentThreadShell[] = listedSettledEntries.flatMap((entry) =>
    entry.kind === "thread"
      ? [entry.thread]
      : input.isListedSettled === undefined
        ? [...entry.summary.members]
        : entry.summary.members.filter(input.isListedSettled),
  );
  const settledTotal = orderedSettledEntries.length + (input.unloadedSettledCount ?? 0);
  const settledLimit = input.settledLimit ?? Number.POSITIVE_INFINITY;
  const limitedSettledEntries =
    listedSettledEntries.length > settledLimit
      ? listedSettledEntries.slice(0, settledLimit)
      : listedSettledEntries;
  const entryMatchesSelected = (entry: SectionEntry): boolean =>
    selectedThreadKey !== null &&
    (entry.kind === "thread"
      ? scopedThreadKey(entry.thread.environmentId, entry.thread.id) === selectedThreadKey
      : entry.summary.isSelected);
  const selectedSettledEntry =
    selectedThreadKey === null || limitedSettledEntries.some(entryMatchesSelected)
      ? undefined
      : orderedSettledEntries.find(entryMatchesSelected);
  const pagedSettledEntries =
    selectedSettledEntry === undefined
      ? limitedSettledEntries
      : [...limitedSettledEntries, selectedSettledEntry];
  const visibleSettledEntries =
    input.settledShelfExpanded !== false
      ? pagedSettledEntries
      : pagedSettledEntries.filter(entryMatchesSelected);

  const items: MobileGroupProjectedThreadItem[] = [];
  const groupHeadings: MobileGroupHeadingPlacement[] = [];

  const pushEntries = (
    entries: ReadonlyArray<SectionEntry>,
    shape: Pick<MobileGroupProjectedThreadItem, "variant" | "snoozed" | "pinned">,
  ) => {
    for (const entry of entries) {
      if (entry.kind === "thread") {
        items.push({
          thread: entry.thread,
          ...shape,
          pinned: shape.pinned && entry.thread.pinnedAt != null,
          wokeAt: shape.variant !== "slim" ? input.resolveWokeAt(entry.thread, { now }) : null,
          isLast: false,
        });
      } else {
        const { summary } = entry;
        groupHeadings.push({
          index: items.length,
          heading: {
            key: `group:${summary.section}:${summary.group.id}`,
            group: summary.group,
            section: summary.section,
            count: summary.members.length,
            partial: summary.partial,
            collapsed: true,
            active: summary.isSelected,
            dot: summary.dot,
            pullRequestCount: summary.pullRequestCount,
            sharedWakeAt: summary.sharedWakeAt,
            environmentIds: summary.environmentIds,
            threadKeys: summary.members.map((member) => `${member.environmentId}:${member.id}`),
            mobileGroup: summary,
          },
        });
      }
    }
  };

  pushEntries(orderedPinnedEntries, { variant: "card", snoozed: false, pinned: true });
  pushEntries(orderedActiveEntries, { variant: "card", snoozed: false, pinned: false });

  const workingShelfHeaderIndex = orderedWorking.length > 0 ? items.length : null;
  for (const thread of visibleWorking) {
    items.push({
      thread,
      variant: "card",
      snoozed: false,
      pinned: false,
      wokeAt: input.resolveWokeAt(thread, { now }),
      isLast: false,
    });
  }

  const snoozedShelfHeaderIndex = orderedSnoozedEntries.length > 0 ? items.length : null;
  pushEntries(visibleSnoozedEntries, { variant: "slim", snoozed: true, pinned: false });

  const settledShelfHeaderIndex = settledTotal > 0 ? items.length : null;
  pushEntries(visibleSettledEntries, { variant: "slim", snoozed: false, pinned: false });

  const last = items.at(-1);
  if (last) {
    items[items.length - 1] = { ...last, isLast: true };
  }

  return {
    items,
    hiddenSettledCount: Math.max(0, settledTotal - pagedSettledEntries.length),
    listedSettledThreads,
    workingCount: orderedWorking.length,
    workingShelfHeaderIndex,
    snoozedCount: orderedSnoozedEntries.length,
    snoozedShelfHeaderIndex,
    settledCount: settledTotal,
    settledShelfHeaderIndex,
    nextSnoozeWakeAt,
    contentOnlyThreadKeys: new Set(),
    groupHeadings,
  };
}

/**
 * [INPUT]: A pending swipe-back snooze identity, live thread shells, current ISO timestamp, and operation permission predicate.
 * [OUTPUT]: Live snoozable thread targets evaluated from current state, or an empty array when the thread/group is no longer eligible.
 * [POS]: Shared pure resolver for SwipeBackSnoozeFallbackHost so Home fallback sheets never snooze stale or former group members.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";

import { resolveMobileGroupHeaderState } from "./threadGroupCapsule.logic";
import type { PendingSwipeBackSnooze } from "./ThreadSwipeBackTriageContext";

export function resolvePendingSwipeBackSnoozeTargets(input: {
  readonly pending: PendingSwipeBackSnooze;
  readonly allShells: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: string;
  readonly canOperateMember: (member: EnvironmentThreadShell) => boolean;
}): ReadonlyArray<EnvironmentThreadShell> {
  const { pending, allShells, now, canOperateMember } = input;
  if (pending.kind === "thread") {
    const liveThread = allShells.find(
      (shell) =>
        shell.archivedAt === null &&
        shell.environmentId === pending.environmentId &&
        shell.id === pending.threadId,
    );
    if (!liveThread) return [];
    if (!canOperateMember(liveThread) || !canSnooze(liveThread, { now })) return [];
    return [liveThread];
  }

  const liveGroupMembers = allShells.filter(
    (shell) => shell.archivedAt === null && shell.group?.id === pending.groupId,
  );
  if (liveGroupMembers.length === 0) return [];
  const anchor =
    liveGroupMembers.find(
      (shell) => shell.environmentId === pending.environmentId && shell.id === pending.threadId,
    ) ?? liveGroupMembers[0];
  if (!anchor) return [];
  const headerState = resolveMobileGroupHeaderState({
    currentThread: anchor,
    members: liveGroupMembers,
    now,
    canSnoozeMember: canOperateMember,
  });
  if (!headerState?.canSnoozeGroup) return [];
  return headerState.snoozableMembers;
}

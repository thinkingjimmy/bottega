/**
 * [INPUT]: Thread group members, visible canvas thread keys, local visit timestamps, and minimized multi-column cards.
 * [OUTPUT]: Pure 3-bucket off-canvas status chip grouping (single vs aggregate), settled history partitioning, and right-dock card filtering.
 * [POS]: Logic layer for MultiColumnGroupStatusChips and MultiColumnTopShelf in group workspace mode.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";

import type { MultiColumnCard } from "./multiColumnDeck.logic";
import type { MultiColumnGroupChipBucket, MultiColumnGroupContext } from "./multiColumnGroupTypes";

export interface MultiColumnGroupChipMember {
  readonly thread: EnvironmentThreadShell;
  readonly threadKey: string;
  readonly title: string;
  readonly bucket: MultiColumnGroupChipBucket;
  readonly status: ThreadListStatus;
  readonly unread: boolean;
  readonly goal: boolean;
}

export interface MultiColumnGroupChipBucketGroup {
  readonly bucket: MultiColumnGroupChipBucket;
  readonly mode: "single" | "aggregate";
  /** Present only when `mode === "single"`. */
  readonly singleItem: MultiColumnGroupChipMember | null;
  /** Most urgent member in the bucket, used for the aggregate chip icon and tone. */
  readonly leadItem: MultiColumnGroupChipMember;
  /** Active off-canvas members in priority order. */
  readonly items: readonly MultiColumnGroupChipMember[];
  readonly totalCount: number;
}

export interface DeriveMultiColumnGroupChipsInput {
  readonly members: readonly EnvironmentThreadShell[];
  readonly visibleThreadKeys: ReadonlySet<string>;
  readonly closedThreadKeys?: ReadonlySet<string> | undefined;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
}

export interface MultiColumnClosedGroupThreads {
  readonly closedActiveThreads: readonly EnvironmentThreadShell[];
  readonly settledThreads: readonly {
    readonly thread: EnvironmentThreadShell;
    readonly threadKey: string;
    readonly isVisible: boolean;
  }[];
}

const BUCKET_ORDER: readonly MultiColumnGroupChipBucket[] = ["attention", "working", "other"];

const ATTENTION_RANK: Partial<Record<ThreadListStatus, number>> = {
  input: 0,
  action: 1,
  approval: 2,
  request: 3,
  limited: 4,
  failed: 5,
};

const WORKING_RANK: Partial<Record<ThreadListStatus, number>> = {
  working: 0,
  preparing: 1,
};

function classifyActiveBucket(status: ThreadListStatus): MultiColumnGroupChipBucket {
  if (ATTENTION_RANK[status] !== undefined) return "attention";
  if (WORKING_RANK[status] !== undefined) return "working";
  return "other";
}

export function shouldAutoSurfaceClosedGroupMember(
  member: EnvironmentThreadShell,
  localLastVisitedAt?: string,
): boolean {
  if (member.settledOverride === "settled" || member.archivedAt != null || member.deletedAt != null)
    return false;
  const lastVisitedAt = resolveThreadLastVisitedAt(member.lastVisitedAt, localLastVisitedAt);
  return classifyActiveBucket(resolveThreadListRowStatus({ ...member, lastVisitedAt })) !== "other";
}

function activeItemPriority(item: MultiColumnGroupChipMember): number {
  if (item.bucket === "attention") {
    return ATTENTION_RANK[item.status] ?? 99;
  }
  if (item.bucket === "working") {
    return WORKING_RANK[item.status] ?? 99;
  }
  if (item.unread) return 0;
  if (item.status === "waiting") return 1;
  return 2;
}

function settledTimestampMs(thread: EnvironmentThreadShell): number {
  const raw = thread.settledAt ?? thread.updatedAt;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function buildBucketGroup(
  bucket: MultiColumnGroupChipBucket,
  activeEntries: readonly { readonly item: MultiColumnGroupChipMember; readonly order: number }[],
): MultiColumnGroupChipBucketGroup | null {
  if (activeEntries.length === 0) return null;

  const items = [...activeEntries]
    .sort((left, right) => {
      const rankDelta = activeItemPriority(left.item) - activeItemPriority(right.item);
      return rankDelta !== 0 ? rankDelta : left.order - right.order;
    })
    .map((entry) => entry.item);

  const mode: "single" | "aggregate" = items.length === 1 ? "single" : "aggregate";

  return {
    bucket,
    mode,
    singleItem: mode === "single" ? items[0]! : null,
    leadItem: items[0]!,
    items,
    totalCount: items.length,
  };
}

/**
 * Classifies active off-canvas group members into up to 3 ordered buckets (`attention`, `working`,
 * `other`), excluding settled and closed idle threads while auto-surfacing closed active work.
 */
export function deriveMultiColumnGroupChipBuckets(
  input: DeriveMultiColumnGroupChipsInput,
): readonly MultiColumnGroupChipBucketGroup[] {
  const seenKeys = new Set<string>();
  const closedKeys = input.closedThreadKeys;
  const activeByBucket: Record<
    MultiColumnGroupChipBucket,
    Array<{ readonly item: MultiColumnGroupChipMember; readonly order: number }>
  > = {
    attention: [],
    working: [],
    other: [],
  };

  input.members.forEach((member, order) => {
    if (member.archivedAt != null || member.deletedAt != null) return;
    const threadKey = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
    if (seenKeys.has(threadKey)) return;
    seenKeys.add(threadKey);
    if (input.visibleThreadKeys.has(threadKey)) return;
    if (member.settledOverride === "settled") return;

    const title = member.title.trim();
    const lastVisitedAt = resolveThreadLastVisitedAt(
      member.lastVisitedAt,
      input.localLastVisitedAtById[threadKey],
    );
    const row = { ...member, lastVisitedAt };
    const status = resolveThreadListRowStatus(row);
    const unread = status === "ready" && hasUnseenCompletion(row);
    const bucket = classifyActiveBucket(status);

    // Explicitly closed idle threads belong in the top-right Closed dropdown unless they need attention or are running.
    if (bucket === "other" && closedKeys?.has(threadKey)) return;

    activeByBucket[bucket].push({
      order,
      item: {
        thread: member,
        threadKey,
        title,
        bucket,
        status,
        unread,
        goal: member.goal?.status === "active",
      },
    });
  });

  const groups: MultiColumnGroupChipBucketGroup[] = [];
  for (const bucket of BUCKET_ORDER) {
    const group = buildBucketGroup(bucket, activeByBucket[bucket]);
    if (group !== null) {
      groups.push(group);
    }
  }
  return groups;
}

/**
 * Derives the Thread entries shown inside the top-right Closed dropdown for a group:
 * - `closedActiveThreads`: unsettled threads explicitly closed from the workspace (MRU order, excluding those surfaced back to top shelf for attention/working).
 * - `settledThreads`: settled threads in the group (most recently settled first).
 */
export function deriveMultiColumnClosedGroupThreads(input: {
  readonly members: readonly EnvironmentThreadShell[];
  readonly visibleThreadKeys: ReadonlySet<string>;
  readonly closedMemberKeys: readonly string[];
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
}): MultiColumnClosedGroupThreads {
  const byKey = new Map<string, EnvironmentThreadShell>();
  const settledEntries: Array<{
    readonly thread: EnvironmentThreadShell;
    readonly threadKey: string;
    readonly isVisible: boolean;
    readonly order: number;
  }> = [];

  input.members.forEach((member, order) => {
    if (member.archivedAt != null || member.deletedAt != null) return;
    const threadKey = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
    if (byKey.has(threadKey)) return;
    byKey.set(threadKey, member);
    if (member.settledOverride === "settled") {
      settledEntries.push({
        thread: member,
        threadKey,
        isVisible: input.visibleThreadKeys.has(threadKey),
        order,
      });
    }
  });

  const closedActiveThreads: EnvironmentThreadShell[] = [];
  const seenClosed = new Set<string>();
  for (const key of input.closedMemberKeys) {
    if (seenClosed.has(key) || input.visibleThreadKeys.has(key)) continue;
    seenClosed.add(key);
    const member = byKey.get(key);
    if (!member || member.settledOverride === "settled") continue;
    if (shouldAutoSurfaceClosedGroupMember(member, input.localLastVisitedAtById[key])) continue;
    closedActiveThreads.push(member);
  }

  const settledThreads = settledEntries
    .toSorted((left, right) => {
      const timeDelta = settledTimestampMs(right.thread) - settledTimestampMs(left.thread);
      return timeDelta !== 0 ? timeDelta : left.order - right.order;
    })
    .map(({ thread, threadKey, isVisible }) => ({ thread, threadKey, isVisible }));

  return { closedActiveThreads, settledThreads };
}

/**
 * Removes minimized cards representing group member threads from the right-side tool dock
 * when the left-side group status chips already represent off-canvas group members.
 */
export function filterNonGroupMinimizedCards(
  minimizedCards: readonly MultiColumnCard[],
  threadRef: ScopedThreadRef,
  groupContext: Pick<MultiColumnGroupContext, "members"> | undefined,
): readonly MultiColumnCard[] {
  if (!groupContext) return minimizedCards;

  const memberKeys = new Set<string>();
  for (const member of groupContext.members) {
    memberKeys.add(scopedThreadKey(scopeThreadRef(member.environmentId, member.id)));
  }

  return minimizedCards.filter((card) => {
    if (card.surface.kind === "thread") {
      const key = scopedThreadKey(
        scopeThreadRef(
          card.surface.environmentId ?? threadRef.environmentId,
          card.surface.threadId,
        ),
      );
      return !memberKeys.has(key);
    }
    if (card.surface.kind === "linked-thread") {
      const key = scopedThreadKey(
        scopeThreadRef(card.surface.environmentId, card.surface.threadId),
      );
      return !memberKeys.has(key);
    }
    return true;
  });
}

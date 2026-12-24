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
  readonly settled: boolean;
}

export interface MultiColumnGroupChipBucketGroup {
  readonly bucket: MultiColumnGroupChipBucket;
  readonly mode: "single" | "aggregate";
  /** Present only when `mode === "single"`. */
  readonly singleItem: MultiColumnGroupChipMember | null;
  /** Most urgent member in the bucket, used for the aggregate chip icon and tone. */
  readonly leadItem: MultiColumnGroupChipMember;
  /** Active off-canvas members in this bucket (always ordered before settled history). */
  readonly activeItems: readonly MultiColumnGroupChipMember[];
  /** Settled history members in this bucket (populated only in the `other` bucket). */
  readonly settledItems: readonly MultiColumnGroupChipMember[];
  /** All members in display order (`activeItems` followed by `settledItems`). */
  readonly items: readonly MultiColumnGroupChipMember[];
  readonly totalCount: number;
}

export interface DeriveMultiColumnGroupChipsInput {
  readonly members: readonly EnvironmentThreadShell[];
  readonly visibleThreadKeys: ReadonlySet<string>;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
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
  settledEntries: readonly { readonly item: MultiColumnGroupChipMember; readonly order: number }[],
): MultiColumnGroupChipBucketGroup | null {
  if (activeEntries.length === 0 && settledEntries.length === 0) return null;

  const activeItems = [...activeEntries]
    .sort((left, right) => {
      const rankDelta = activeItemPriority(left.item) - activeItemPriority(right.item);
      return rankDelta !== 0 ? rankDelta : left.order - right.order;
    })
    .map((entry) => entry.item);

  const settledItems = [...settledEntries]
    .sort((left, right) => {
      const timeDelta =
        settledTimestampMs(right.item.thread) - settledTimestampMs(left.item.thread);
      return timeDelta !== 0 ? timeDelta : left.order - right.order;
    })
    .map((entry) => entry.item);

  const items = [...activeItems, ...settledItems];
  const mode: "single" | "aggregate" =
    activeItems.length === 1 && settledItems.length === 0 ? "single" : "aggregate";

  return {
    bucket,
    mode,
    singleItem: mode === "single" ? activeItems[0]! : null,
    leadItem: items[0]!,
    activeItems,
    settledItems,
    items,
    totalCount: items.length,
  };
}

/**
 * Classifies off-canvas group members into at most 3 ordered status buckets (`attention`,
 * `working`, `other`), switching each bucket between single-chip direct open and collapsed
 * aggregate popover based on item count and settled history presence.
 */
export function deriveMultiColumnGroupChipBuckets(
  input: DeriveMultiColumnGroupChipsInput,
): readonly MultiColumnGroupChipBucketGroup[] {
  const seenKeys = new Set<string>();
  const activeByBucket: Record<
    MultiColumnGroupChipBucket,
    Array<{ readonly item: MultiColumnGroupChipMember; readonly order: number }>
  > = {
    attention: [],
    working: [],
    other: [],
  };
  const settledOther: Array<{ readonly item: MultiColumnGroupChipMember; readonly order: number }> =
    [];

  input.members.forEach((member, order) => {
    if (member.archivedAt != null || member.deletedAt != null) return;
    const threadKey = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
    if (seenKeys.has(threadKey)) return;
    seenKeys.add(threadKey);
    if (input.visibleThreadKeys.has(threadKey)) return;

    const title = member.title.trim();
    const settled = member.settledOverride === "settled";
    if (settled) {
      settledOther.push({
        order,
        item: {
          thread: member,
          threadKey,
          title,
          bucket: "other",
          status: "ready",
          unread: false,
          goal: false,
          settled: true,
        },
      });
      return;
    }

    const lastVisitedAt = resolveThreadLastVisitedAt(
      member.lastVisitedAt,
      input.localLastVisitedAtById[threadKey],
    );
    const row = { ...member, lastVisitedAt };
    const status = resolveThreadListRowStatus(row);
    const unread = status === "ready" && hasUnseenCompletion(row);
    const bucket = classifyActiveBucket(status);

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
        settled: false,
      },
    });
  });

  const groups: MultiColumnGroupChipBucketGroup[] = [];
  for (const bucket of BUCKET_ORDER) {
    const group = buildBucketGroup(
      bucket,
      activeByBucket[bucket],
      bucket === "other" ? settledOther : [],
    );
    if (group !== null) {
      groups.push(group);
    }
  }
  return groups;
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

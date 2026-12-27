/**
 * [INPUT]: `TimelineMinimapItem`, `TimelineMinimapMarker`, `InlineQuestionTurnSummary`, `InlineQuestionAnchorSummary`, and minimap geometry helpers (`TIMELINE_MINIMAP_MIN_ITEMS`, `resolveTimelineMinimapTopPercent`).
 * [OUTPUT]: Pure single-column minimap state mapping (`completedCount`-aware 3-state model), single-turn visibility exception, fixed-point vertical collision clustering (`minPitch = 14 px`), viewing-period lock with `< 14 px` new-arrival absorption, and clamped `0.00 px` overlap hitboxes.
 * [POS]: Layout and state math backing `InlineQuestionClusterPopover.tsx` and `TimelineMinimap.tsx`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  InlineQuestionAnchorSummary,
  InlineQuestionTurnSummary,
} from "@t3tools/contracts/bottega";

import {
  resolveTimelineMinimapTopPercent,
  TIMELINE_MINIMAP_MIN_ITEMS,
} from "~/components/chat/MessagesTimeline.logic";
import type {
  TimelineMinimapItem,
  TimelineMinimapMarker,
} from "~/components/chat/timelineMinimapItems";

export const IQ_BUBBLE_WIDTH = 11;
export const IQ_BUBBLE_HEIGHT = 10;
export const IQ_MIN_BUBBLE_PITCH = 14;
const IQ_HITBOX_HEIGHT = 14;

export type MinimapInlineQuestionMarkerStatus = "none" | "read" | "unread";

export interface MinimapMarkerInlineQuestionState {
  readonly markerIndex: number;
  readonly markerId: string;
  readonly day: number | null;
  readonly turnIndices: ReadonlyArray<number>;
  readonly y: number;
  readonly topPercent: number;
  readonly status: MinimapInlineQuestionMarkerStatus;
  readonly totalCount: number;
  readonly completedCount: number;
  readonly unreadCount: number;
  readonly activeGeneratingCount: number;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
}

export interface MinimapClusterLock {
  readonly clusterKey: string;
  readonly lockedCenterY: number;
  readonly memberMarkerIds: ReadonlyArray<string>;
}

export interface MinimapInlineQuestionBubble {
  readonly key: string;
  readonly locked: boolean;
  readonly centerY: number;
  readonly minY: number;
  readonly maxY: number;
  readonly hitTop: number;
  readonly hitBottom: number;
  readonly markerIndices: ReadonlyArray<number>;
  readonly memberMarkerIds: ReadonlyArray<string>;
  readonly turnIndices: ReadonlyArray<number>;
  readonly unreadCount: number;
  readonly completedCount: number;
  readonly totalCount: number;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
}

export interface MinimapInlineQuestionLayout {
  readonly markerStates: ReadonlyArray<MinimapMarkerInlineQuestionState>;
  readonly bubbles: ReadonlyArray<MinimapInlineQuestionBubble>;
  readonly bubbleMarkerIndices: ReadonlySet<number>;
  /** Top-of-rail read marker when unloaded earlier turns contain only read inline questions (F14). */
  readonly unloadedReadMarker: MinimapMarkerInlineQuestionState | null;
}

/**
 * Single-turn exception (PRD 4.2): show the minimap on a 1-turn conversation as soon as it has
 * at least one inline question; revert to the standard 2-turn threshold once the last question is deleted.
 */
export function shouldShowTimelineMinimapWithInlineQuestions(
  itemCount: number,
  hasAnyInlineQuestions: boolean,
): boolean {
  return itemCount >= TIMELINE_MINIMAP_MIN_ITEMS || (itemCount === 1 && hasAnyInlineQuestions);
}

/**
 * Strict 3-state mapping distinguishing generating-only (`completedCount === 0`) from read (`completedCount > 0`).
 */
function classifyMinimapMarkerStatus(counts: {
  readonly unreadCount: number;
  readonly completedCount: number;
}): MinimapInlineQuestionMarkerStatus {
  if (counts.unreadCount > 0) return "unread";
  if (counts.completedCount > 0) return "read";
  return "none";
}

function collectTurnQuestions(
  item: TimelineMinimapItem,
  fallbackOrdinal: number | null,
  questionsByMessageId: ReadonlyMap<string, ReadonlyArray<InlineQuestionAnchorSummary>>,
  questionsByTurnOrdinal: ReadonlyMap<number, ReadonlyArray<InlineQuestionAnchorSummary>>,
): ReadonlyArray<InlineQuestionAnchorSummary> {
  const seen = new Set<string>();
  const matched: Array<InlineQuestionAnchorSummary> = [];

  for (const messageId of item.assistantMessageIds ?? []) {
    const byMsg = questionsByMessageId.get(messageId);
    if (!byMsg) continue;
    for (const q of byMsg) {
      if (!seen.has(q.id)) {
        seen.add(q.id);
        matched.push(q);
      }
    }
  }

  if (matched.length === 0 && fallbackOrdinal !== null) {
    const byOrdinal = questionsByTurnOrdinal.get(fallbackOrdinal);
    if (byOrdinal) {
      for (const q of byOrdinal) {
        if (!seen.has(q.id)) {
          seen.add(q.id);
          matched.push(q);
        }
      }
    }
  }

  return matched;
}

function collectTurnSummaries(
  item: TimelineMinimapItem,
  fallbackOrdinal: number | null,
  turnsByMessageId: ReadonlyMap<string, InlineQuestionTurnSummary>,
  turnsByOrdinal: ReadonlyMap<number, ReadonlyArray<InlineQuestionTurnSummary>>,
): ReadonlyArray<InlineQuestionTurnSummary> {
  const seen = new Set<string>();
  const matched: Array<InlineQuestionTurnSummary> = [];

  for (const messageId of item.assistantMessageIds ?? []) {
    const summary = turnsByMessageId.get(messageId);
    if (summary && !seen.has(summary.messageId)) {
      seen.add(summary.messageId);
      matched.push(summary);
    }
  }

  if (matched.length === 0 && fallbackOrdinal !== null) {
    const byOrdinal = turnsByOrdinal.get(fallbackOrdinal);
    if (byOrdinal) {
      for (const summary of byOrdinal) {
        if (!seen.has(summary.messageId)) {
          seen.add(summary.messageId);
          matched.push(summary);
        }
      }
    }
  }

  return matched;
}

export function buildMinimapMarkerInlineQuestionStates(input: {
  readonly items: ReadonlyArray<TimelineMinimapItem>;
  readonly markers: ReadonlyArray<TimelineMinimapMarker>;
  readonly turns: ReadonlyArray<InlineQuestionTurnSummary>;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
  readonly railHeightPx: number;
}): ReadonlyArray<MinimapMarkerInlineQuestionState> {
  const { items, markers, turns, questions, railHeightPx } = input;

  const turnsByMessageId = new Map<string, InlineQuestionTurnSummary>();
  const turnsByOrdinal = new Map<number, Array<InlineQuestionTurnSummary>>();
  for (const turn of turns) {
    turnsByMessageId.set(turn.messageId, turn);
    const list = turnsByOrdinal.get(turn.turnOrdinal) ?? [];
    list.push(turn);
    turnsByOrdinal.set(turn.turnOrdinal, list);
  }

  const questionsByMessageId = new Map<string, Array<InlineQuestionAnchorSummary>>();
  const questionsByTurnOrdinal = new Map<number, Array<InlineQuestionAnchorSummary>>();
  for (const question of questions) {
    const byMsg = questionsByMessageId.get(question.messageId) ?? [];
    byMsg.push(question);
    questionsByMessageId.set(question.messageId, byMsg);

    const byOrd = questionsByTurnOrdinal.get(question.turnOrdinal) ?? [];
    byOrd.push(question);
    questionsByTurnOrdinal.set(question.turnOrdinal, byOrd);
  }

  // F14: Never equate loaded array indices with absolute run ordinals on paginated threads where
  // `assistantMessageIds` are populated; only allow ordinal fallback when an explicit `runOrdinal`
  // is present or when legacy fixtures omit `assistantMessageIds` altogether.
  const itemsCarryMessageIds = items.some((item) => item.assistantMessageIds !== undefined);

  return markers.map((marker, markerIndex) => {
    let totalCount = 0;
    let completedCount = 0;
    let unreadCount = 0;
    let activeGeneratingCount = 0;
    const markerQuestions: Array<InlineQuestionAnchorSummary> = [];
    const seenQuestionIds = new Set<string>();

    for (const turnIndex of marker.turnIndices) {
      const item = items[turnIndex];
      if (!item) continue;
      const fallbackOrdinal =
        item.runOrdinal !== undefined
          ? item.runOrdinal
          : itemsCarryMessageIds
            ? null
            : turnIndex + 1;
      const matchedTurns = collectTurnSummaries(
        item,
        fallbackOrdinal,
        turnsByMessageId,
        turnsByOrdinal,
      );
      for (const summary of matchedTurns) {
        totalCount += summary.totalCount;
        completedCount += summary.completedCount;
        unreadCount += summary.unreadCount;
        activeGeneratingCount += summary.activeGeneratingCount;
      }

      const matchedQuestions = collectTurnQuestions(
        item,
        fallbackOrdinal,
        questionsByMessageId,
        questionsByTurnOrdinal,
      );
      for (const q of matchedQuestions) {
        if (!seenQuestionIds.has(q.id)) {
          seenQuestionIds.add(q.id);
          markerQuestions.push(q);
        }
      }
    }

    // Fallback when callers pass questions directly without pre-aggregated turns (e.g. unit tests).
    if (totalCount === 0 && markerQuestions.length > 0) {
      for (const q of markerQuestions) {
        totalCount += q.totalCount;
        completedCount += q.completedCount;
        unreadCount += q.unreadCount;
        activeGeneratingCount += q.activeGeneratingCount;
      }
    }

    const topPercent = resolveTimelineMinimapTopPercent(markerIndex, markers.length);
    const y = (topPercent / 100) * Math.max(0, railHeightPx);

    return {
      markerIndex,
      markerId: marker.id,
      day: marker.day,
      turnIndices: marker.turnIndices,
      y,
      topPercent,
      status: classifyMinimapMarkerStatus({ unreadCount, completedCount }),
      totalCount,
      completedCount,
      unreadCount,
      activeGeneratingCount,
      questions: markerQuestions,
    };
  });
}

export const UNLOADED_EARLIER_IQ_MARKER_ID = "__unloaded_earlier__";

/**
 * Collects inline questions whose turns are outside the currently loaded timeline window into a
 * dedicated top-of-rail synthetic marker (`markerIndex: -1`, `turnIndices: []`) so they stay
 * reachable via `onLoadEarlier` without ever attaching to the first loaded turn (F14).
 */
export function buildUnloadedInlineQuestionMarkerState(input: {
  readonly items: ReadonlyArray<TimelineMinimapItem>;
  readonly markerStates: ReadonlyArray<MinimapMarkerInlineQuestionState>;
  readonly turns: ReadonlyArray<InlineQuestionTurnSummary>;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
}): MinimapMarkerInlineQuestionState | null {
  const { items, markerStates, turns, questions } = input;
  const loadedMessageIds = new Set<string>();
  const loadedRunOrdinals = new Set<number>();
  for (const item of items) {
    if (item.assistantMessageIds !== undefined) {
      for (const msgId of item.assistantMessageIds) loadedMessageIds.add(msgId);
    }
    if (item.runOrdinal !== undefined) {
      loadedRunOrdinals.add(item.runOrdinal);
    }
  }
  const matchedQuestionIds = new Set<string>();
  for (const state of markerStates) {
    for (const q of state.questions) matchedQuestionIds.add(q.id);
  }

  const unloadedQuestions = questions.filter(
    (q) =>
      !matchedQuestionIds.has(q.id) &&
      !loadedMessageIds.has(q.messageId) &&
      !loadedRunOrdinals.has(q.turnOrdinal),
  );
  const unloadedTurns = turns.filter(
    (t) => !loadedMessageIds.has(t.messageId) && !loadedRunOrdinals.has(t.turnOrdinal),
  );
  if (unloadedQuestions.length === 0 && unloadedTurns.length === 0) {
    return null;
  }

  let totalCount = 0;
  let completedCount = 0;
  let unreadCount = 0;
  let activeGeneratingCount = 0;
  if (unloadedTurns.length > 0) {
    for (const turn of unloadedTurns) {
      totalCount += turn.totalCount;
      completedCount += turn.completedCount;
      unreadCount += turn.unreadCount;
      activeGeneratingCount += turn.activeGeneratingCount;
    }
  } else {
    for (const q of unloadedQuestions) {
      totalCount += q.totalCount;
      completedCount += q.completedCount;
      unreadCount += q.unreadCount;
      activeGeneratingCount += q.activeGeneratingCount;
    }
  }

  const status = classifyMinimapMarkerStatus({ unreadCount, completedCount });
  if (status === "none") return null;

  return {
    markerIndex: -1,
    markerId: UNLOADED_EARLIER_IQ_MARKER_ID,
    day: null,
    turnIndices: [],
    y: 0,
    topPercent: 0,
    status,
    totalCount,
    completedCount,
    unreadCount,
    activeGeneratingCount,
    questions: unloadedQuestions,
  };
}

interface WorkingCluster {
  readonly key: string;
  readonly locked: boolean;
  readonly centerY: number;
  readonly minY: number;
  readonly maxY: number;
  readonly members: Array<MinimapMarkerInlineQuestionState>;
}

function finalizeCluster(
  cluster: WorkingCluster,
  hitTop: number,
  hitBottom: number,
): MinimapInlineQuestionBubble {
  const sortedMembers = cluster.members.toSorted((a, b) => a.markerIndex - b.markerIndex);
  const turnIndices: Array<number> = [];
  const questions: Array<InlineQuestionAnchorSummary> = [];
  const seenQuestionIds = new Set<string>();
  let unreadCount = 0;
  let completedCount = 0;
  let totalCount = 0;

  for (const member of sortedMembers) {
    for (const ti of member.turnIndices) turnIndices.push(ti);
    unreadCount += member.unreadCount;
    completedCount += member.completedCount;
    totalCount += member.totalCount;
    for (const q of member.questions) {
      if (!seenQuestionIds.has(q.id)) {
        seenQuestionIds.add(q.id);
        questions.push(q);
      }
    }
  }

  return {
    key: cluster.key,
    locked: cluster.locked,
    centerY: cluster.centerY,
    minY: cluster.minY,
    maxY: cluster.maxY,
    hitTop,
    hitBottom,
    markerIndices: sortedMembers.map((m) => m.markerIndex),
    memberMarkerIds: sortedMembers.map((m) => m.markerId),
    turnIndices,
    unreadCount,
    completedCount,
    totalCount,
    questions,
  };
}

/**
 * Runs fixed-point vertical collision clustering (`minPitch = 14 px`), honors viewing-period lock
 * with `< 14 px` new-arrival absorption (Round 3 P2), and computes midpoint-clamped `14 px`
 * hitboxes guaranteeing `0.00 px` overlap at every density.
 */
export function computeMinimapInlineQuestionLayout(input: {
  readonly markerStates: ReadonlyArray<MinimapMarkerInlineQuestionState>;
  readonly unloadedMarkerState?: MinimapMarkerInlineQuestionState | null | undefined;
  readonly lock?: MinimapClusterLock | null | undefined;
}): MinimapInlineQuestionLayout {
  const { markerStates, unloadedMarkerState = null, lock = null } = input;
  const effectiveStates =
    unloadedMarkerState === null ? markerStates : [unloadedMarkerState, ...markerStates];
  const byId = new Map<string, MinimapMarkerInlineQuestionState>();
  for (const state of effectiveStates) {
    byId.set(state.markerId, state);
  }

  const claimedIndices = new Set<number>();
  let lockedCluster: WorkingCluster | null = null;

  if (lock !== null) {
    const lockedMembers: Array<MinimapMarkerInlineQuestionState> = [];
    for (const markerId of lock.memberMarkerIds) {
      const state = byId.get(markerId);
      if (state && !claimedIndices.has(state.markerIndex)) {
        lockedMembers.push(state);
        claimedIndices.add(state.markerIndex);
      }
    }

    if (lockedMembers.length > 0) {
      // Absorb any newly arrived unread marker within `< 14 px` of the locked centerY directly into
      // the locked cluster so no overlapping sibling bubble is painted while viewing (Round 3 P2).
      for (const state of effectiveStates) {
        if (claimedIndices.has(state.markerIndex) || state.status !== "unread") continue;
        if (Math.abs(state.y - lock.lockedCenterY) < IQ_MIN_BUBBLE_PITCH) {
          lockedMembers.push(state);
          claimedIndices.add(state.markerIndex);
        }
      }

      const ys = lockedMembers.map((m) => m.y);
      lockedCluster = {
        key: lock.clusterKey,
        locked: true,
        centerY: lock.lockedCenterY,
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
        members: lockedMembers,
      };
    }
  }

  // Fixed-point merge on remaining unread markers until every adjacent pair is >= 14 px apart.
  let freeClusters: Array<WorkingCluster> = effectiveStates
    .filter((state) => !claimedIndices.has(state.markerIndex) && state.status === "unread")
    .map((state) => ({
      key: `iq-cluster:${state.markerId}`,
      locked: false,
      centerY: state.y,
      minY: state.y,
      maxY: state.y,
      members: [state],
    }))
    .toSorted((left, right) => left.centerY - right.centerY);

  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    const next: Array<WorkingCluster> = [];
    for (const cluster of freeClusters) {
      const prev = next.at(-1);
      if (prev !== undefined && cluster.centerY - prev.centerY < IQ_MIN_BUBBLE_PITCH) {
        const minY = Math.min(prev.minY, cluster.minY);
        const maxY = Math.max(prev.maxY, cluster.maxY);
        const mergedMembers = [...prev.members, ...cluster.members].toSorted(
          (a, b) => a.markerIndex - b.markerIndex,
        );
        next[next.length - 1] = {
          key: `iq-cluster:${mergedMembers.map((m) => m.markerId).join("+")}`,
          locked: false,
          minY,
          maxY,
          centerY: (minY + maxY) / 2,
          members: mergedMembers,
        };
        mergedAny = true;
      } else {
        next.push(cluster);
      }
    }
    freeClusters = next;

    // If a newly formed free cluster's centroid drifted within `< 14 px` of `lockedCluster`, absorb
    // it into `lockedCluster` without moving `lockedCenterY` and re-check free neighbors.
    if (lockedCluster !== null) {
      const keptFree: Array<WorkingCluster> = [];
      let absorbedIntoLock = false;
      for (const cluster of freeClusters) {
        if (Math.abs(cluster.centerY - lockedCluster.centerY) < IQ_MIN_BUBBLE_PITCH) {
          lockedCluster = {
            ...lockedCluster,
            minY: Math.min(lockedCluster.minY, cluster.minY),
            maxY: Math.max(lockedCluster.maxY, cluster.maxY),
            members: [...lockedCluster.members, ...cluster.members],
          };
          absorbedIntoLock = true;
        } else {
          keptFree.push(cluster);
        }
      }
      if (absorbedIntoLock) {
        freeClusters = keptFree;
        mergedAny = true;
      }
    }
  }

  const allClusters: Array<WorkingCluster> = (
    lockedCluster === null ? freeClusters : [...freeClusters, lockedCluster]
  ).toSorted((left, right) => left.centerY - right.centerY);

  const halfHit = IQ_HITBOX_HEIGHT / 2;
  const bubbles: Array<MinimapInlineQuestionBubble> = allClusters.map((cluster, idx) => {
    const prev = allClusters[idx - 1];
    const next = allClusters[idx + 1];
    const idealTop = cluster.centerY - halfHit;
    const idealBottom = cluster.centerY + halfHit;
    const hitTop = prev ? Math.max(idealTop, (prev.centerY + cluster.centerY) / 2) : idealTop;
    const hitBottom = next
      ? Math.min(idealBottom, (cluster.centerY + next.centerY) / 2)
      : idealBottom;
    return finalizeCluster(cluster, hitTop, hitBottom);
  });

  const bubbleMarkerIndices = new Set<number>();
  for (const bubble of bubbles) {
    for (const idx of bubble.markerIndices) {
      if (idx >= 0) bubbleMarkerIndices.add(idx);
    }
  }

  return {
    markerStates,
    bubbles,
    bubbleMarkerIndices,
    unloadedReadMarker:
      unloadedMarkerState !== null && unloadedMarkerState.status === "read"
        ? unloadedMarkerState
        : null,
  };
}

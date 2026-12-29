/**
 * [INPUT]: Rendered feed rows, the list's visible anchor, and touch positions within the feed.
 * [OUTPUT]: Navigable prompts, reading position, and the dense rail's selection and release rules.
 * [POS]: Keeps the thread directory independent of native gesture and list rendering.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { LegendListRef } from "@legendapp/list/react-native";
import { isCompactionCommandMessage } from "@t3tools/contracts/orchestrationV2";
import { isThreadMoveMessage } from "@t3tools/contracts/orchestratorMcp";
import { CHAT_LIST_ANCHOR_OFFSET } from "@t3tools/shared/chatList";
import type { ThreadFeedRow } from "../../threads/pending-thread-feed";

export const DIRECTORY_PITCH = 10;
const PRECISE_STEP = 16;

type Turn = Extract<ThreadFeedRow, { type: "message" }>;
type Anchor = NonNullable<ReturnType<LegendListRef["anchorVisibleContent"]>>;

function isPrompt(row: ThreadFeedRow, openingId?: string): row is Turn {
  return (
    row.type === "message" &&
    row.message.role === "user" &&
    row.id !== openingId &&
    (!row.pendingMessage || !!row.acknowledged) &&
    !isCompactionCommandMessage(row.message) &&
    !isThreadMoveMessage(row.message)
  );
}

// While output streams, stop as soon as the menu can be offered. Only collect the
// full set of prompts when the directory opens.
export function hasDirectory(
  rows: readonly ThreadFeedRow[],
  openingId: string | undefined,
  hasMore: boolean,
) {
  let needed = hasMore ? 1 : 2;
  for (const row of rows) {
    if (isPrompt(row, openingId) && --needed === 0) return true;
  }
  return false;
}

export function directoryTurns(rows: readonly ThreadFeedRow[], openingId?: string) {
  return rows.filter((row) => isPrompt(row, openingId));
}

// A touch holds a snapshot of the prompts. Resolve both destinations by stable
// row key, even if prepending older history changed every list index.
export function directoryDestination(target: string | Anchor, top: number, nativeInset: number) {
  const jump = typeof target === "string";
  // anchorVisibleContent measures from the physical viewport. scrollToKey
  // already subtracts the native top inset, just as the feed's resume path does.
  return {
    key: jump ? target : target.key,
    viewPosition: 0,
    viewOffset: (jump ? top + CHAT_LIST_ANCHOR_OFFSET : -target.offset) - nativeInset,
    animated: false,
  };
}

export function directoryReturnTarget(
  state: Pick<ReturnType<LegendListRef["getState"]>, "indexByKey">,
  origin: Anchor,
  prompt: string,
) {
  // The first visible row may have folded away when a running turn finished.
  return state.indexByKey(origin.key) === undefined ? prompt : origin;
}

export function shouldOfferReturn(
  state: Pick<ReturnType<LegendListRef["getState"]>, "isAtStart" | "isAtEnd" | "positionByKey">,
  origin: Anchor,
  target: string,
  top: number,
) {
  const from = state.positionByKey(origin.key);
  const to = state.positionByKey(target);
  // An offscreen prompt may not have a position until the native list loads it.
  if (from === undefined || to === undefined) return true;
  const delta = to - from - origin.offset - top - CHAT_LIST_ANCHOR_OFFSET;
  if (delta > 16) return !state.isAtEnd;
  return delta < -16 && !state.isAtStart;
}

export function readingTurn(
  turns: readonly { id: string }[],
  state: Pick<ReturnType<LegendListRef["getState"]>, "isAtEnd" | "positionByKey">,
  first: { key: string; offset: number },
  topInset: number,
) {
  if (state.isAtEnd) return turns.length - 1;
  // The list's scroll offset includes its header and padding. Compare in item coordinates.
  const top = (state.positionByKey(first.key) ?? 0) + first.offset + topInset;
  return Math.max(
    0,
    turns.findLastIndex((turn) => (state.positionByKey(turn.id) ?? Infinity) <= top + 44),
  );
}

export function directoryRail(height: number, count: number) {
  // Keep the two step controls reachable, even in a short landscape pane. Very long
  // threads sample the whole range, while the arrows still visit every prompt.
  const ticks = Math.min(count, Math.max(2, Math.floor((height - 112) / DIRECTORY_PITCH)));
  const span = (ticks - 1) * DIRECTORY_PITCH;
  const top = (height - span) / 2;
  const unit = span / Math.max(1, count - 1);
  const tick = (index: number) => Math.round((index * unit) / DIRECTORY_PITCH);
  const index = (y: number, previous?: number) => snap((y - top) / (unit || 1), count, previous);
  return {
    ticks,
    top,
    tick,
    index,
    // Several prompts can share one tick. A tap confirms the visible preview,
    // while a continuous drag can still reach the other prompts in that tick.
    tap: (y: number, selected: number) =>
      Math.round((y - top) / DIRECTORY_PITCH) === tick(selected) ? selected : index(y),
  };
}

function snap(raw: number, count: number, previous?: number) {
  if (previous !== undefined && Math.abs(raw - previous) < 0.7) return previous;
  return Math.min(count - 1, Math.max(0, Math.round(raw)));
}

export interface DirectoryPull {
  startX: number;
  minX: number;
  origin: { x: number; y: number } | null;
  anchor: number;
  selected: number;
  count: number;
  scrubbing: boolean;
  cancel: boolean;
}

export function moveDirectoryPull(pull: DirectoryPull, x: number, y: number, height: number) {
  const minX = Math.min(pull.minX, x);
  // A horizontal pull always starts on the current prompt regardless of thumb height.
  const origin = pull.origin ?? (pull.startX - x >= 24 ? { x, y } : null);
  if (!origin) return { ...pull, minX };
  const distance = Math.abs(y - origin.y);
  if (!pull.scrubbing) {
    // A thumb traces a shallow arc during a long horizontal swipe. Only start
    // scrolling through prompts after the user turns up or down.
    if (origin.x - x > Math.max(24, distance * 1.5)) return { ...pull, minX, origin: { x, y } };
    if (distance < 12) return { ...pull, minX, origin };
  }
  const direction = Math.sign(y - origin.y);
  const remaining = direction < 0 ? pull.anchor : pull.count - 1 - pull.anchor;
  const room = direction < 0 ? origin.y : height - origin.y;
  // Give adjacent turns more finger travel than their visual pitch. Accelerate only
  // after those fine steps, so a long thread can still be crossed in one stroke.
  const near = Math.min(4, remaining, Math.max(1, Math.floor(room / 32)));
  const stride = Math.min(
    DIRECTORY_PITCH,
    Math.max(1, room - near * PRECISE_STEP) / Math.max(1, remaining - near),
  );
  const steps =
    distance <= near * PRECISE_STEP
      ? distance / PRECISE_STEP
      : near + (distance - near * PRECISE_STEP) / stride;
  return {
    ...pull,
    minX,
    origin,
    scrubbing: true,
    selected: snap(pull.anchor + direction * steps, pull.count, pull.selected),
    cancel: x - minX >= 48 || x > pull.startX - 9,
  };
}

export function releaseDirectoryPull(pull: DirectoryPull, x: number) {
  if (!pull.scrubbing) return pull.startX - x < 25 ? "close" : "stay";
  return pull.cancel || pull.selected === pull.anchor ? "close" : "jump";
}

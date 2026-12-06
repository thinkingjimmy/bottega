/**
 * [INPUT]: Active top push notice registrations from any mounted workspace, thread, or keyboard surface.
 * [OUTPUT]: useTopNoticeSlot hook guaranteeing at most one top push banner renders window-wide.
 * [POS]: Coordinates split-view and root overlays so undo, copy, Git, connection, and host pressure never stack.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useId, useLayoutEffect, useSyncExternalStore } from "react";

import {
  selectWinningTopNoticeId,
  type ActiveTopNotice,
  type TopNoticeKind,
} from "./topBanner.logic";

const activeNotices = new Map<string, ActiveTopNotice>();
const listeners = new Set<() => void>();
let nextSeq = 1;
let winningId: string | null = null;

function recomputeAndNotify() {
  const nextWinner = selectWinningTopNoticeId([...activeNotices.values()]);
  if (nextWinner === winningId) return;
  winningId = nextWinner;
  for (const listener of listeners) listener();
}

function registerTopNotice(id: string, kind: TopNoticeKind) {
  const existing = activeNotices.get(id);
  if (existing !== undefined && existing.kind === kind) return;
  activeNotices.set(id, { id, kind, seq: nextSeq++ });
  recomputeAndNotify();
}

function unregisterTopNotice(id: string) {
  if (!activeNotices.delete(id)) return;
  recomputeAndNotify();
}

function subscribeTopNoticeSlot(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getWinningTopNoticeId(): string | null {
  return winningId;
}

/**
 * Registers a top push notice candidate while `active` is true and returns whether this caller
 * currently owns the single window-wide top banner slot.
 */
export function useTopNoticeSlot(kind: TopNoticeKind, active: boolean): boolean {
  const id = useId();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers and cleans up this mount's slot in the shared top-notice arbiter
  useLayoutEffect(() => {
    if (!active) {
      unregisterTopNotice(id);
      return;
    }
    registerTopNotice(id, kind);
    return () => {
      unregisterTopNotice(id);
    };
  }, [active, id, kind]);

  const currentWinner = useSyncExternalStore(subscribeTopNoticeSlot, getWinningTopNoticeId);
  return active && currentWinner === id;
}

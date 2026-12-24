/**
 * [INPUT]: Active ScopedThreadRef and container selection snapshots from multiColumnStore.logic.
 * [OUTPUT]: Reactive hook returning the thread's sticky selected surface IDs for Multi-column singleton container cards.
 * [POS]: Bridges multiColumnStore.logic's non-persisted container selections to useMultiColumnDeck without extra fields on ThreadRightPanelState.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useSyncExternalStore } from "react";

import {
  getContainerSelectionSnapshot,
  subscribeContainerSelection,
} from "./multiColumnStore.logic";

export function useMultiColumnContainerSelection(
  threadRef: ScopedThreadRef | null,
): Readonly<Record<string, string>> {
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  return useSyncExternalStore(
    subscribeContainerSelection,
    () => getContainerSelectionSnapshot(threadKey),
    () => getContainerSelectionSnapshot(threadKey),
  );
}

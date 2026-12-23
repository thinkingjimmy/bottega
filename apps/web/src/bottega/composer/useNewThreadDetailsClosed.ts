/**
 * [INPUT]: rightPanelStore's thread-panel visibility and the thread's scoped key from client-runtime.
 * [OUTPUT]: Provides useNewThreadDetailsClosed, which starts a new thread with its details card closed.
 * [POS]: apps/web/src/bottega/composer's new-thread default; ChatView calls it with its draft hero state.
 * [PROTOCOL]: Update this header when making changes.
 */
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useLayoutEffect } from "react";

import { useRightPanelStore } from "~/rightPanelStore";

// Threads already given the closed default this session. The store drops an entry that matches its
// open default, so without this a card the user opened would close again on the next render.
const settled = new Set<string>();

export function useNewThreadDetailsClosed(threadRef: ScopedThreadRef | null, isNewThread: boolean) {
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records a new thread's closed details card once, before paint, so the card never flashes open and its toggle then works as usual
  useLayoutEffect(() => {
    if (!isNewThread || !threadRef || !threadKey || settled.has(threadKey)) return;
    settled.add(threadKey);
    const store = useRightPanelStore.getState();
    // A choice the user already made for this thread stands.
    if (threadKey in store.threadPanelVisibilityByThreadKey) return;
    store.setThreadPanelOpen(threadRef, "inline", false);
  }, [isNewThread, threadKey, threadRef]);
}

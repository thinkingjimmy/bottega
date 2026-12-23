/**
 * [INPUT]: Thread pop-out feature visibility, client setting, desktop support, threadPopoutActions, and threadPopoutStore actions.
 * [OUTPUT]: Menu state and toggle handler for popping a thread out into its own desktop window or returning it.
 * [POS]: Shared Bottega entry-point helper used by useThreadActionMenu (Top tab bar, chat header, command palette).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { mSource, type M } from "gt-react";

import { popOutThread } from "~/threadPopoutActions";
import { closeThreadPopout, isThreadPoppedOut, threadPopoutsSupported } from "~/threadPopoutStore";

export function readThreadPopoutMenuState(
  threadRef: ScopedThreadRef,
  enabled: boolean,
): { readonly canPopout: boolean; readonly isPoppedOut: boolean } {
  const isPoppedOut = isThreadPoppedOut(threadRef);
  return {
    // With Labs off, an open window still offers its way back.
    canPopout:
      !isHidden("thread-popout-windows") && threadPopoutsSupported && (enabled || isPoppedOut),
    isPoppedOut,
  };
}

export function toggleThreadPopout(
  threadRef: ScopedThreadRef,
  wasPoppedOut: boolean,
  onReturn?: () => void,
  m: M = mSource,
): void {
  if (!wasPoppedOut) {
    popOutThread(threadRef, m);
    return;
  }
  closeThreadPopout(threadRef);
  onReturn?.();
}

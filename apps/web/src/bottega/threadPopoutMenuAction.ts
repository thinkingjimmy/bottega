/**
 * [INPUT]: Thread pop-out feature visibility, client setting, desktop support, and threadPopoutStore actions.
 * [OUTPUT]: Menu state and toggle handler for popping a thread out into its own desktop window or returning it.
 * [POS]: Shared Bottega entry-point helper used by useThreadActionMenu (Top tab bar, chat header, command palette).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ScopedThreadRef } from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";

import {
  closeThreadPopout,
  isThreadPoppedOut,
  openThreadPopout,
  threadPopoutsSupported,
} from "~/threadPopoutStore";

export function readThreadPopoutMenuState(
  threadRef: ScopedThreadRef,
  enabled: boolean,
): { readonly canPopout: boolean; readonly isPoppedOut: boolean } {
  return {
    canPopout: !isHidden("thread-popout-windows") && enabled && threadPopoutsSupported,
    isPoppedOut: isThreadPoppedOut(threadRef),
  };
}

export function toggleThreadPopout(threadRef: ScopedThreadRef, wasPoppedOut: boolean): void {
  if (wasPoppedOut) closeThreadPopout(threadRef);
  else void openThreadPopout(threadRef);
}

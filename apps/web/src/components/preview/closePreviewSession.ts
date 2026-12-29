import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewCloseInput, PreviewSessionSnapshot } from "@t3tools/contracts/preview";

import { rendersServerTabNatively } from "~/browser/previewRuntime";
import { useClosedViewStore } from "~/closedViewStore";
import {
  beginPreviewSessionClose,
  cancelPreviewSessionClose,
  markPreviewSessionClosing,
} from "~/previewStateStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";

interface ClosePreviewSessionInput<E> {
  readonly closePreview: (input: {
    readonly environmentId: EnvironmentId;
    readonly input: PreviewCloseInput;
  }) => Promise<AtomCommandResult<void, E>>;
  readonly snapshot: PreviewSessionSnapshot | null;
  readonly tabId: string;
  readonly threadRef: ScopedThreadRef;
  // bottega: Preserve the panel host thread when a fork or group member closes an inherited preview.
  readonly panelHostThreadRef?: ScopedThreadRef | undefined;
  // bottega: Skip closed-view history when closing suppressed duplicate group artifact peers.
  readonly rememberClosed?: boolean | undefined;
}

export async function closePreviewSession<E>(
  input: ClosePreviewSessionInput<E>,
): Promise<AtomCommandResult<void, E>> {
  // Unmounting a webview destroys its page, so a tab this window renders stays mounted until the
  // server has unloaded it.
  const keepMounted = rendersServerTabNatively(
    input.threadRef.environmentId,
    appAtomRegistry.get(primaryEnvironmentIdAtom),
    input.snapshot,
  );
  let fallbackTabId: string | undefined;
  if (keepMounted) markPreviewSessionClosing(input.threadRef, input.tabId);
  else fallbackTabId = beginPreviewSessionClose(input.threadRef, input.tabId);
  const result = await input.closePreview({
    environmentId: input.threadRef.environmentId,
    input: { threadId: input.threadRef.threadId, tabId: input.tabId },
  });
  if (result._tag === "Failure") {
    cancelPreviewSessionClose(input.threadRef, input.snapshot, input.tabId, fallbackTabId);
    return result;
  }
  if (keepMounted) beginPreviewSessionClose(input.threadRef, input.tabId);
  // bottega: Skip closed-view history when releasing suppressed duplicate peers of a merged card.
  if (input.snapshot && input.rememberClosed !== false) {
    useClosedViewStore.getState().remember({
      kind: "browser",
      threadRef: input.threadRef,
      // bottega: Record the panel host alongside the preview owner so forks can see and reopen inherited artifacts.
      ...(input.panelHostThreadRef ? { panelHostThreadRef: input.panelHostThreadRef } : {}),
      snapshot: input.snapshot,
    });
  }
  return result;
}

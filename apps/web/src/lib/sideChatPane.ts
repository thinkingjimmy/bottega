import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  resolveSideThreadOpenTarget,
  type SideThreadOpenIntent,
} from "@t3tools/client-runtime/side-thread";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { SideThreadOpenTarget } from "@t3tools/contracts/settings";

// bottega: Reuse Base third-column launch metadata type from Bottega's Base module.
import type { BaseChatLaunchContext } from "../bottega/base/baseChatStore.logic";
import type { ToolCallDiffTarget } from "../diffPanelStore";
import type { LinkedThreadTarget } from "@t3tools/client-runtime/linked-thread";
import type { useNavigate } from "@tanstack/react-router";

import { getClientSettings } from "../hooks/useSettings";
import { linkedThreadRouteParams } from "../linkedThreadSurface";
import { isElementOfAnyWindow } from "./ownerWindow";
import { rightPanelHostRef, useRightPanelStore } from "../rightPanelStore";
import { isThreadPoppedOut } from "../threadPopoutStore";

/** Whether an event started in the side chat pane (`data-side-chat-pane`), which the main chat ignores. */
export function isInSideChatPane(target: EventTarget | null): boolean {
  return isElementOfAnyWindow(target) && target.closest("[data-side-chat-pane]") !== null;
}

/**
 * Opens an embedded side thread's tool diffs in its parent's diff panel and runs its shell commands
 * in the parent's terminal drawer, since the embedded view hides its own. Other panel actions reach
 * the parent through `hostRightPanel`; diff selection and the drawer are not panel state.
 */
export interface SideChatParentPanel {
  /** The thread whose panel shows the embedded one. */
  readonly hostRef: ScopedThreadRef;
  // bottega: Embedded panes without diff or terminal surfaces can omit these callbacks to hide unsupported actions.
  readonly openToolDiff?: ((target: ToolCallDiffTarget) => void) | undefined;
  readonly runShellCommand?: ((command: string) => void) | undefined;
  // bottega: True when runShellCommand executes directly in the embedded thread's own checkout.
  readonly checkoutBoundToThread?: boolean;
  // bottega: Embedded Base third-column drafts lock to the table's project and report their launched thread.
  readonly lockProject?: boolean;
  readonly baseChat?: BaseChatLaunchContext;
}

/**
 * Where opening `threadRef` should route. A side chat opens as a tab of its parent and returns the
 * parent; any other thread returns `threadRef`. So does the side chat of a parent in a thread
 * pop-out, which shows no such tab, and for a click in a pop-out (`fromPopout`) a side chat in
 * its own window, which the pop-out's router raises. The main window keeps the parent.
 */
export function resolveThreadOpenRoute(
  threadRef: ScopedThreadRef,
  thread: {
    readonly lineage: Pick<OrchestrationV2ThreadShell["lineage"], "sideChat" | "parentThreadId">;
  } | null,
  fromPopout: boolean,
): ScopedThreadRef {
  const parentThreadId = thread?.lineage.sideChat === true ? thread.lineage.parentThreadId : null;
  if (parentThreadId === null) return threadRef;
  const parentRef = scopeThreadRef(threadRef.environmentId, parentThreadId);
  if (isThreadPoppedOut(parentRef) || (fromPopout && isThreadPoppedOut(threadRef))) {
    return threadRef;
  }
  useRightPanelStore.getState().openThread(parentRef, threadRef.threadId);
  return parentRef;
}

/**
 * Whether `panelRef`'s right panel can show `threadRef` as a tab: a thread of the same environment
 * that is not the one the panel belongs to. A thread pop-out shows one conversation, so its panel
 * takes none.
 */
function canOpenThreadInPanel(
  threadRef: ScopedThreadRef,
  panelRef: ScopedThreadRef | null,
): panelRef is ScopedThreadRef {
  if (panelRef === null) return false;
  const host = rightPanelHostRef(panelRef);
  return (
    host.environmentId === threadRef.environmentId &&
    host.threadId !== threadRef.threadId &&
    !isThreadPoppedOut(host)
  );
}

/**
 * Opens a side chat or subagent where the click asked: as a tab beside `panelRef`, the thread the
 * click happened in, or on the main screen through `navigate`. Returns where it went.
 */
export function openSideThread(input: {
  readonly threadRef: ScopedThreadRef;
  readonly panelRef: ScopedThreadRef | null;
  readonly intent: SideThreadOpenIntent;
  readonly navigate: (threadRef: ScopedThreadRef) => void;
}): SideThreadOpenTarget {
  const { threadRef, panelRef } = input;
  const target = resolveSideThreadOpenTarget({
    preference: getClientSettings().sideThreadOpenTarget,
    intent: input.intent,
    panelAvailable: canOpenThreadInPanel(threadRef, panelRef),
  });
  if (target === "panel" && panelRef !== null) {
    useRightPanelStore.getState().openThread(panelRef, threadRef.threadId);
  } else {
    input.navigate(threadRef);
  }
  return target;
}

/**
 * Opens the read-only view of a linked environment's thread where the click asked: as a tab in
 * `panelRef`'s right panel, or on the main screen, which is also where it goes without a panel.
 */
export function openLinkedThreadRead(input: {
  readonly panelRef: ScopedThreadRef | null;
  readonly target: LinkedThreadTarget;
  readonly intent: SideThreadOpenIntent;
  readonly navigate: ReturnType<typeof useNavigate>;
}) {
  const { panelRef, target } = input;
  const place = resolveSideThreadOpenTarget({
    preference: getClientSettings().sideThreadOpenTarget,
    intent: input.intent,
    panelAvailable: panelRef !== null && !isThreadPoppedOut(rightPanelHostRef(panelRef)),
  });
  if (place === "panel" && panelRef !== null) {
    useRightPanelStore.getState().openLinkedThread(panelRef, target);
    return;
  }
  void input.navigate({
    to: "/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId",
    params: linkedThreadRouteParams(target),
  });
}

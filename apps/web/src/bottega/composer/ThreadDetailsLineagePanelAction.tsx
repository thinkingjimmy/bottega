/**
 * [INPUT]: A scoped thread reference and running subagent count from ThreadRelationshipsPanel.
 * [OUTPUT]: Bottega's Option A right-rail subagents panel toggle (ArrowUpRight) and live-dot lineage icon.
 * [POS]: Adapts the Lineage section header to Bottega's thread details toggle (inline/popover) and right panel state.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ArrowUpRightIcon, GitForkIcon } from "~/bottega/icons";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import {
  rightPanelHostRef,
  selectThreadRightPanelState,
  useRightPanelStore,
  withoutConversationSurfaces,
} from "~/rightPanelStore";

/** Lineage section icon with a subtle live status dot while subagents are running. */
export function ThreadDetailsLineageSectionIcon({
  runningCount,
}: {
  readonly runningCount: number;
}) {
  return (
    <>
      <GitForkIcon aria-hidden />
      {runningCount > 0 ? (
        <span
          aria-hidden
          data-lineage-running-dot=""
          className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full border border-popover bg-info"
        />
      ) : null}
    </>
  );
}

/**
 * Right-rail action placed before the section count and disclosure chevron.
 * Toggles the Subagents panel, closes the details popover when opening, and reflects active panel state.
 */
export function ThreadDetailsLineagePanelAction({
  threadRef,
}: {
  readonly threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const subagentsOpen = useRightPanelStore((state) => {
    const stored = selectThreadRightPanelState(state.byThreadKey, rightPanelHostRef(threadRef));
    const panel = view !== window ? withoutConversationSurfaces(stored) : stored;
    return panel.isOpen && panel.activeSurfaceId === "subagents";
  });
  const toggleSubagents = () => {
    const store = useRightPanelStore.getState();
    if (subagentsOpen) {
      store.setMaximized(rightPanelHostRef(threadRef), false);
      store.close(threadRef);
      // Closing the panel can remount this button in the inline details card.
      requestWorkspaceFocus(
        {
          area: "details",
          selector: '[data-thread-details-panel="inline"] [data-lineage-subagents]',
        },
        view.document,
      );
    } else {
      store.open(threadRef, "subagents");
      store.setThreadPanelOpen(threadRef, "popover", false);
      requestWorkspaceFocus({ area: "panel" }, view.document);
    }
  };
  const onToggleSubagents = useStableCallback(toggleSubagents);
  const label = subagentsOpen ? gt`Close right panel` : gt`Open subagents in panel`;

  return (
    <SharedTooltipTrigger
      render={
        <ThreadDetailsControl
          size="icon-xs"
          variant="ghost"
          part="icon"
          tone={subagentsOpen ? "primary" : "muted"}
          data-lineage-subagents
          aria-label={label}
          aria-expanded={subagentsOpen}
          data-active={subagentsOpen ? "true" : undefined}
          className="size-5.5 sm:size-5.5"
          onClick={onToggleSubagents}
        />
      }
      label={label}
      side="left"
    >
      <ArrowUpRightIcon aria-hidden className={cn("size-3.5", subagentsOpen && "text-info")} />
    </SharedTooltipTrigger>
  );
}

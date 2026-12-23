/**
 * [INPUT]: A scoped thread reference and running subagent count from ThreadRelationshipsPanel.
 * [OUTPUT]: Bottega's Option A right-rail subagents panel launcher (ArrowUpRight) and live-dot lineage icon.
 * [POS]: Adapts the Lineage section header to Bottega's thread details toggle (inline/popover) and right panel state.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ArrowUpRightIcon, GitForkIcon } from "~/bottega/icons";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import { selectActiveRightPanel, useRightPanelStore } from "~/rightPanelStore";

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
 * Opens the Subagents panel, closes the details popover if open, and reflects active panel state.
 */
export function ThreadDetailsLineagePanelAction({
  threadRef,
}: {
  readonly threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const isSubagentsPanelOpen = useRightPanelStore(
    (state) => selectActiveRightPanel(state.byThreadKey, threadRef) === "subagents",
  );
  const label = gt`Open subagents in panel`;

  return (
    <SharedTooltipTrigger
      render={
        <ThreadDetailsControl
          size="icon-xs"
          variant="ghost"
          part="icon"
          tone={isSubagentsPanelOpen ? "primary" : "muted"}
          aria-label={label}
          data-active={isSubagentsPanelOpen ? "true" : undefined}
          className="size-5.5 sm:size-5.5"
          onClick={() => {
            const store = useRightPanelStore.getState();
            store.open(threadRef, "subagents");
            store.setThreadPanelOpen(threadRef, "popover", false);
            requestWorkspaceFocus({ area: "panel" });
          }}
        />
      }
      label={label}
      side="left"
    >
      <ArrowUpRightIcon
        aria-hidden
        className={cn("size-3.5", isSubagentsPanelOpen && "text-info")}
      />
    </SharedTooltipTrigger>
  );
}

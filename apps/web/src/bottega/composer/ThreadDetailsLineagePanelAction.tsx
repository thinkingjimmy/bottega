/**
 * [INPUT]: Scoped thread, relationship groups, running count and disconnect menu.
 * [OUTPUT]: Collapsible lineage with one summary and an action to open the subagents panel.
 * [POS]: Thread details header shared by the inline card and popover.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import type { ReactNode } from "react";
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
import { ThreadDetailsCollapsibleSection } from "./ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "./threadDetailsCollapseStore";

export function ThreadDetailsLineageSection(props: {
  readonly threadRef: ScopedThreadRef;
  readonly groups: ReadonlyArray<{ readonly id: string; readonly rows: readonly unknown[] }>;
  readonly runningCount: number;
  readonly hasDelegator: boolean;
  readonly hasSubagents: boolean;
  readonly actions: ReactNode;
  readonly children: ReactNode;
}) {
  const { groups, hasDelegator, runningCount, actions } = props;
  const gt = useGT();
  const [expanded, onToggle] = useThreadDetailsSectionExpanded("lineage");
  const title = gt({ context: "thread details section: parent and child agents" })`Lineage`;
  const count = groups.reduce((sum, group) => sum + group.rows.length, hasDelegator ? 1 : 0);
  // An expanded section already counts previous agents in their own header.
  const showTotal =
    !expanded ||
    hasDelegator ||
    groups.some((group) => group.id !== "previous" && group.rows.length > 0);
  const total = showTotal && count > 0 ? count : null;
  return (
    <ThreadDetailsCollapsibleSection
      headingId="thread-details-lineage-heading"
      bodyId="thread-details-lineage-body"
      title={title}
      accessibleTitle={title}
      icon={<ThreadDetailsLineageSectionIcon runningCount={runningCount} />}
      summary={runningCount > 0 ? gt`${{ count: runningCount }} running` : total}
      ariaLabel={runningCount > 0 ? gt`Lineage · ${{ runningCount }} running` : undefined}
      actions={
        actions ? (
          <span className="inline-flex opacity-0 group-hover/collapsible-header:opacity-100 group-focus-within/collapsible-header:opacity-100 has-[[data-popup-open]]:opacity-100 pointer-coarse:opacity-100 [@media(hover:none)]:opacity-100">
            {actions}
          </span>
        ) : null
      }
      trailingAction={
        props.hasSubagents ? (
          <ThreadDetailsLineagePanelAction threadRef={props.threadRef} />
        ) : undefined
      }
      expanded={expanded}
      onToggle={onToggle}
      data-thread-relationships-panel
    >
      {props.children}
    </ThreadDetailsCollapsibleSection>
  );
}

/** Lineage section icon with a subtle live status dot while subagents are running. */
function ThreadDetailsLineageSectionIcon({ runningCount }: { readonly runningCount: number }) {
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
function ThreadDetailsLineagePanelAction({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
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

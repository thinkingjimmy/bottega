/**
 * [INPUT]: Active thread title and restore action, optional group context, minimized tools and card actions.
 * [OUTPUT]: Full-width Scheme A top shelf sitting on the sidebar canvas with a frameless title anchor, hairline separators, and unified left-to-right shelf queue beside the stationary top-right + Add button.
 * [POS]: Sits flush above the multi-column cards so thread chips and minimized tool chips flow together in one unified order with open drag space before + Add.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createPortal } from "react-dom";
import { useEffectEvent, useLayoutEffect, useRef, type ReactNode } from "react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { useGT } from "gt-react";
import { MessageSquareIcon } from "lucide-react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
import { isElectron } from "~/env";
import { useStableCallback } from "~/hooks/useStableCallback";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import { useQuietThreadShell } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

import type { MultiColumnCard, MultiColumnDeck } from "./multiColumnDeck.logic";
import { filterNonGroupMinimizedCards } from "./multiColumnGroupChips.logic";
import { MultiColumnGroupHeaderPill } from "./MultiColumnGroupHeaderPill";
import { MultiColumnGroupStatusChips } from "./MultiColumnGroupStatusChips";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import { MultiColumnMinimizedChip } from "./MultiColumnMinimizedChip";
import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";
import {
  MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
  ShelfThreadPreviewPopup,
} from "./MultiColumnShelfPreviewCard";

export function MultiColumnTopShelf(props: {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly threadTitle: string;
  readonly onRestoreThread?: (() => void) | undefined;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onRestoreCard: (card: MultiColumnCard) => void;
  readonly onCloseCard: (card: MultiColumnCard) => void;
  readonly groupContext?: MultiColumnGroupContext | undefined;
  readonly className?: string | undefined;
  readonly dock?: HTMLDivElement | null | undefined;
}) {
  const minimizedCards = filterNonGroupMinimizedCards(
    props.deck.minimizedCards,
    props.threadRef,
    props.groupContext,
  );
  const chipNodesRef = useRef<Map<string, HTMLDivElement> | null>(null);
  const previousCardsRef = useRef<{ scopeKey: string; signature: string } | null>(null);
  const handleChipNode = useStableCallback((cardId: string, node: HTMLDivElement | null) => {
    const nodes = (chipNodesRef.current ??= new Map());
    if (node) nodes.set(cardId, node);
    else nodes.delete(cardId);
  });
  const revealNewlyMinimizedCard = useEffectEvent(
    (scopeKey: string, signature: string, ready: boolean) => {
      if (!ready) return;
      const previous = previousCardsRef.current;
      previousCardsRef.current = { scopeKey, signature };
      if (!previous || previous.scopeKey !== scopeKey) return;
      const prevSet = new Set(previous.signature ? previous.signature.split("\0") : []);
      const nextIds = signature ? signature.split("\0") : [];
      const added = nextIds.filter((id) => !prevSet.has(id));
      if (added.length !== 1) return;
      chipNodesRef.current?.get(added[0]!)?.scrollIntoView({ inline: "nearest", block: "nearest" });
    },
  );
  const scopeKey = props.groupContext
    ? `group:${props.groupContext.group.id}:${scopedThreadKey(props.threadRef)}`
    : scopedThreadKey(props.threadRef);
  const minimizedSignature = minimizedCards.map((card) => card.id).join("\0");
  const dockReady = props.dock === undefined || props.dock !== null;

  // Reveal a single newly minimized tool chip synchronously before shelf-flight measurement,
  // while keeping initial load with saved minimized tools and group/thread switches anchored at scrollLeft 0.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls a newly minimized tool chip DOM node into view synchronously before paint/flight measurement
  useLayoutEffect(() => {
    revealNewlyMinimizedCard(scopeKey, minimizedSignature, dockReady);
  }, [scopeKey, minimizedSignature, dockReady]);

  const chips = (
    <>
      {minimizedCards.map((card) => (
        <MultiColumnMinimizedChip
          key={card.id}
          threadRef={props.threadRef}
          deck={props.deck}
          card={card}
          previewSessions={props.previewSessions}
          desktopByTabId={props.desktopByTabId}
          terminalLabelsById={props.terminalLabelsById}
          onRestore={props.onRestoreCard}
          onClose={props.onCloseCard}
          onChipNode={handleChipNode}
        />
      ))}
    </>
  );
  if (props.dock !== undefined)
    return props.dock && minimizedCards.length ? createPortal(chips, props.dock) : null;
  return (
    <MultiColumnShelfFrame
      threadRef={props.threadRef}
      groupContext={props.groupContext}
      threadTitle={props.threadTitle}
      onRestoreThread={props.onRestoreThread}
      className={props.className}
    >
      {chips}
    </MultiColumnShelfFrame>
  );
}

export function MultiColumnShelfFrame({
  dockRef,
  trailingControls,
  ...props
}: {
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly groupContext?: MultiColumnGroupContext | undefined;
  readonly threadTitle?: string | undefined;
  readonly onRestoreThread?: (() => void) | undefined;
  readonly className?: string | undefined;
  readonly children?: ReactNode;
  readonly trailingControls?: ReactNode;
  readonly dockRef?: (node: HTMLDivElement | null) => void;
}) {
  const gt = useGT();
  const title = props.threadTitle ?? "";
  const mainThreadShell = useQuietThreadShell(
    props.onRestoreThread && !props.groupContext ? (props.threadRef ?? null) : null,
  );
  const mainThreadSettled = mainThreadShell?.settledOverride === "settled";
  const mainThreadStatus =
    mainThreadShell && !mainThreadSettled ? resolveThreadListRowStatus(mainThreadShell) : undefined;
  const restoreLabel = gt`Restore ${{ title }}`;
  const restoreChipClass = cn(
    "mb-2.5 max-w-60 shrink-0 cursor-pointer gap-1.5 bg-foreground/[0.048] px-2.5 text-foreground/85 hover:border-border/75 hover:bg-background hover:text-foreground hover:shadow-xs/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
    MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
  );
  const titleAnchorClass =
    "mb-2.5 flex h-7 max-w-60 shrink-0 items-center gap-1.5 px-1.5 text-sm font-semibold tracking-tight text-foreground/85 [-webkit-app-region:no-drag]";

  const attachShelfRail = useStableCallback((dock: HTMLDivElement | null) => {
    if (!dock) return;
    const syncOverflow = () => {
      const overflowing = dock.scrollWidth > dock.clientWidth + 1;
      dock.toggleAttribute("data-drag-region-clipped-no-drag", isElectron && overflowing);
    };
    // Translate vertical mouse wheel into horizontal scroll when the shelf overflows while
    // leaving horizontal trackpad gestures native.
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      if (dock.scrollWidth <= dock.clientWidth + 1) return;
      let delta = event.deltaY;
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= dock.clientWidth;
      const previousScrollLeft = dock.scrollLeft;
      dock.scrollLeft += delta;
      if (dock.scrollLeft === previousScrollLeft) return;
      event.preventDefault();
    };
    const stopObserving = observeResize(dock, syncOverflow);
    const mutationObserver = new MutationObserver(syncOverflow);
    mutationObserver.observe(dock, { childList: true, subtree: true });
    dock.addEventListener("wheel", handleWheel, { passive: false });
    syncOverflow();
    return () => {
      stopObserving();
      mutationObserver.disconnect();
      dock.removeEventListener("wheel", handleWheel);
    };
  });

  const attachSingleDock = useStableCallback((dock: HTMLDivElement | null) => {
    dockRef?.(dock);
    const cleanupRail = attachShelfRail(dock);
    return () => {
      cleanupRail?.();
      dockRef?.(null);
    };
  });

  return (
    <div
      data-multi-column-top-shelf=""
      data-multi-column-top-shelf-mode={props.groupContext ? "group" : "single"}
      className={cn(
        "flex h-full min-h-0 shrink-0 items-end gap-1.5 bg-transparent pl-0 pr-(--workspace-controls-right) motion-safe:[[data-sidebar-motion=true]_&]:transition-[padding-left] [[data-sidebar-motion=true]_&]:duration-(--sidebar-motion-duration) [[data-sidebar-motion=true]_&]:ease-(--sidebar-motion-easing) [[data-multi-column-shelf-entering=true]_&]:overflow-hidden",
        isElectron && "drag-region",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        props.className,
      )}
    >
      {props.groupContext ? (
        <div data-multi-column-group-shelf-left="" className="flex shrink-0 items-end gap-1.5">
          <MultiColumnGroupHeaderPill groupContext={props.groupContext} />
          <span
            aria-hidden
            className="mb-[17px] hidden h-3.5 w-px shrink-0 bg-border [[data-multi-column-top-shelf]:has([data-multi-column-group-chip],[data-multi-column-minimized-chip])_&]:block"
          />
        </div>
      ) : (
        <>
          {props.onRestoreThread ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    data-multi-column-minimized-chip={MULTI_COLUMN_CHAT_COLUMN_ID}
                    aria-label={restoreLabel}
                    onClick={props.onRestoreThread}
                    className={restoreChipClass}
                  />
                }
              >
                <MessageSquareIcon
                  aria-hidden
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 truncate" dir={textDirection(title)}>
                  {title}
                </span>
              </TooltipTrigger>
              <ShelfThreadPreviewPopup
                title={title}
                thread={mainThreadShell ?? null}
                status={mainThreadStatus}
                goal={mainThreadShell?.goal?.status === "active"}
                settled={mainThreadSettled}
              />
            </Tooltip>
          ) : (
            <SharedTooltipTrigger
              label={title}
              side="bottom"
              render={<div className={titleAnchorClass} />}
            >
              <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate" dir={textDirection(title)}>
                {title}
              </span>
            </SharedTooltipTrigger>
          )}
          {props.onRestoreThread ? (
            <span
              aria-hidden
              className="mb-[22.5px] hidden size-[3px] shrink-0 rounded-full bg-foreground/25 [[data-multi-column-top-shelf]:has([data-multi-column-minimized-dock]_[data-multi-column-minimized-chip])_&]:block"
            />
          ) : (
            <span
              aria-hidden
              className="mb-[17px] hidden h-3.5 w-px shrink-0 bg-border [[data-multi-column-top-shelf]:has([data-multi-column-minimized-chip])_&]:block"
            />
          )}
        </>
      )}

      {props.groupContext ? (
        <div
          ref={attachShelfRail}
          data-multi-column-shelf-rail=""
          className="flex h-full min-w-0 flex-1 items-end justify-start gap-1.5 overflow-x-auto px-0.5 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <MultiColumnGroupStatusChips groupContext={props.groupContext} />
          <span
            aria-hidden
            className="mb-[12.5px] hidden size-[3px] shrink-0 rounded-full bg-foreground/25 [[data-multi-column-top-shelf]:has([data-multi-column-group-chip]):has([data-multi-column-minimized-chip])_&]:block"
          />
          <div
            ref={dockRef}
            data-multi-column-minimized-dock=""
            className="flex shrink-0 items-center gap-1.5 empty:hidden"
          >
            {props.children}
          </div>
        </div>
      ) : (
        <div
          ref={attachSingleDock}
          data-multi-column-shelf-rail=""
          data-multi-column-minimized-dock=""
          className="flex h-full min-w-0 flex-1 items-end justify-start gap-1.5 overflow-x-auto px-0.5 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {props.children}
        </div>
      )}

      {trailingControls ? (
        <div className="mb-2.5 flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
          {trailingControls}
        </div>
      ) : (
        /* Reserve the exact footprint (and Electron no-drag region) of the pinned top-right + Add trigger. */
        <div
          aria-hidden
          data-multi-column-add-spacer=""
          className="mr-px h-full shrink-0 [-webkit-app-region:no-drag]"
          style={{ width: "var(--multi-column-add-width, 4.25rem)" }}
        />
      )}
    </div>
  );
}

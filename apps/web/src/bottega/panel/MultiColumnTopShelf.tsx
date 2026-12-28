/**
 * [INPUT]: Active thread title and restore action, optional group context, minimized tools and card actions.
 * [OUTPUT]: Full-width Scheme A top shelf sitting on the sidebar canvas with a frameless title anchor, hairline separators, and unified left-to-right shelf queue beside the stationary top-right + Add button.
 * [POS]: Sits flush above the multi-column cards so thread chips and minimized tool chips flow together in one unified order with open drag space before + Add.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { useGT } from "gt-react";
import { MessageSquareIcon } from "lucide-react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
import { isElectron } from "~/env";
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
        <>
          <div
            data-multi-column-group-shelf-left=""
            className="flex min-w-0 shrink items-end gap-1.5"
          >
            <MultiColumnGroupHeaderPill groupContext={props.groupContext} />
            <span
              aria-hidden
              className="mb-[17px] hidden h-3.5 w-px shrink-0 bg-border [[data-multi-column-top-shelf]:has([data-multi-column-group-chip],[data-multi-column-minimized-chip])_&]:block"
            />
            <MultiColumnGroupStatusChips groupContext={props.groupContext} />
          </div>
          <span
            aria-hidden
            className="mb-[22.5px] hidden size-[3px] shrink-0 rounded-full bg-foreground/25 [[data-multi-column-top-shelf]:has([data-multi-column-group-chip]):has([data-multi-column-minimized-chip])_&]:block"
          />
        </>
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

      <div
        className="flex h-full min-w-0 flex-1 items-end justify-start gap-1.5 overflow-x-auto px-0.5 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        data-multi-column-minimized-dock=""
        ref={dockRef}
      >
        {props.children}
      </div>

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

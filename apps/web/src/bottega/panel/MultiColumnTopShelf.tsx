/**
 * [INPUT]: Active thread title and restore action, optional group context, minimized tools and card actions.
 * [OUTPUT]: Full-width top shelf sitting directly on the sidebar canvas, showing a unified left-to-right queue of thread and minimized tool chips beside the stationary top-right + Add button.
 * [POS]: Sits flush above the multi-column cards so thread chips and minimized tool chips flow together in one unified order with open drag space before + Add.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { useGT } from "gt-react";
import { MessageSquareIcon } from "lucide-react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import { textDirection } from "~/textDirection";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

import type { MultiColumnCard, MultiColumnDeck } from "./multiColumnDeck.logic";
import { filterNonGroupMinimizedCards } from "./multiColumnGroupChips.logic";
import { MultiColumnGroupHeaderPill } from "./MultiColumnGroupHeaderPill";
import { MultiColumnGroupStatusChips } from "./MultiColumnGroupStatusChips";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import { MultiColumnMinimizedChip } from "./MultiColumnMinimizedChip";
import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";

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
  ...props
}: {
  readonly groupContext?: MultiColumnGroupContext | undefined;
  readonly threadTitle?: string | undefined;
  readonly onRestoreThread?: (() => void) | undefined;
  readonly className?: string | undefined;
  readonly children?: ReactNode;
  readonly dockRef?: (node: HTMLDivElement | null) => void;
}) {
  const gt = useGT();
  const title = props.threadTitle ?? "";
  const label = props.onRestoreThread ? gt`Restore ${{ title }}` : title;
  const pillClass =
    "mb-2.5 flex h-7 max-w-60 shrink-0 items-center gap-1.5 rounded-full border border-border/75 bg-background/90 px-2.5 text-xs font-medium text-foreground shadow-xs/5 [-webkit-app-region:no-drag]";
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
        <div
          data-multi-column-group-shelf-left=""
          className="flex min-w-0 shrink items-end gap-1.5"
        >
          <MultiColumnGroupHeaderPill groupContext={props.groupContext} />
          <MultiColumnGroupStatusChips groupContext={props.groupContext} />
        </div>
      ) : (
        <SharedTooltipTrigger
          label={label}
          side="bottom"
          render={
            props.onRestoreThread ? (
              <button
                type="button"
                data-multi-column-minimized-chip={MULTI_COLUMN_CHAT_COLUMN_ID}
                aria-label={label}
                onClick={props.onRestoreThread}
                className={cn(
                  pillClass,
                  "cursor-pointer transition-colors hover:border-border hover:bg-background focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                )}
              />
            ) : (
              <div className={pillClass} />
            )
          }
        >
          <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate" dir={textDirection(title)}>
            {title}
          </span>
        </SharedTooltipTrigger>
      )}

      <div
        className="flex h-full min-w-0 flex-1 items-end justify-start gap-1.5 overflow-x-auto px-0.5 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        data-multi-column-minimized-dock=""
        ref={dockRef}
      >
        {props.children}
      </div>

      {/* Reserve the exact footprint (and Electron no-drag region) of the pinned top-right + Add trigger. */}
      <div
        aria-hidden
        data-multi-column-add-spacer=""
        className="mr-px h-full shrink-0 [-webkit-app-region:no-drag]"
        style={{ width: "var(--multi-column-add-width, 4.25rem)" }}
      />
    </div>
  );
}

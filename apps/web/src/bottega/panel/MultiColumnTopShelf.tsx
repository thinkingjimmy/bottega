/**
 * [INPUT]: Active thread title, optional MultiColumnGroupContext, minimized MultiColumnCards, artifact thumbnails, and card restore/close callbacks.
 * [OUTPUT]: Full-width top shelf sitting directly on the sidebar canvas, showing either the single-thread pill or the two-zone group header pill + 3-bucket status chips on the left and minimized tool chips on the right.
 * [POS]: Sits flush above the multi-column cards so group status chips and minimized tool chips have generous horizontal space beside the stationary top-right + Add button.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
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

export function MultiColumnTopShelf(props: {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly threadTitle: string;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly artifactThumbnailByArtifactId: ReadonlyMap<string, string>;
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
          artifactThumbnailByArtifactId={props.artifactThumbnailByArtifactId}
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
  readonly className?: string | undefined;
  readonly children?: ReactNode;
  readonly dockRef?: (node: HTMLDivElement | null) => void;
}) {
  return (
    <div
      data-multi-column-top-shelf=""
      data-multi-column-top-shelf-mode={props.groupContext ? "group" : "single"}
      className={cn(
        "flex h-full min-h-0 shrink-0 items-end gap-2 bg-transparent pl-0 pr-(--workspace-controls-right) motion-safe:[[data-sidebar-motion=true]_&]:transition-[padding-left] [[data-sidebar-motion=true]_&]:duration-(--sidebar-motion-duration) [[data-sidebar-motion=true]_&]:ease-(--sidebar-motion-easing) [[data-multi-column-shelf-entering=true]_&]:overflow-hidden",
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
          label={props.threadTitle ?? ""}
          side="bottom"
          render={
            <div className="mb-1 flex h-7 max-w-60 shrink-0 items-center gap-1.5 rounded-full border border-border/75 bg-background/85 px-3 text-xs font-medium text-foreground shadow-xs/5 [-webkit-app-region:no-drag]">
              <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate" dir={textDirection(props.threadTitle ?? "")}>
                {props.threadTitle}
              </span>
            </div>
          }
        />
      )}

      <div
        className="flex h-full min-w-0 flex-1 items-end justify-end gap-2.5 overflow-x-auto px-1.5 pt-1.5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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

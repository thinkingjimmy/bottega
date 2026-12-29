/**
 * [INPUT]: A minimized MultiColumnCard, preview state, and restore/close callbacks.
 * [OUTPUT]: Scheme A ghost-to-surface restore chip with whole-chip hover left-icon close swap, pure Chrome preview card, and right-click context menu.
 * [POS]: Lives inside MultiColumnTopShelf in the unified left-to-right shelf queue.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { T, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Menu, MenuItem, MenuPopup, MenuSeparator } from "~/components/ui/menu";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import { textDirection } from "~/textDirection";

import {
  canRevealMultiColumnCard,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";
import {
  MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
  MultiColumnShelfSwapIconButton,
  ShelfCardPreviewPopup,
} from "./MultiColumnShelfPreviewCard";
import { recordShelfChipRestoreRect } from "./multiColumnShelfMotion";
import {
  resolveCardDisplay,
  useCardArtifactInfo,
  useCardThreadShell,
} from "./multiColumnSurfaceMeta";

export function MultiColumnMinimizedChip(props: {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly card: MultiColumnCard;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onRestore: (card: MultiColumnCard) => void;
  readonly onClose: (card: MultiColumnCard) => void;
  readonly onChipNode?: ((cardId: string, node: HTMLDivElement | null) => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const threadShell = useCardThreadShell(props.threadRef.environmentId, props.card);
  const artifactInfo = useCardArtifactInfo(
    props.threadRef,
    props.card,
    props.previewSessions,
    messages,
  );
  const [chipEl, setChipEl] = useState<HTMLDivElement | null>(null);
  const [faviconFailedUrl, setFaviconFailedUrl] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionHovered, setActionHovered] = useState(false);
  const attachChipRef = useStableCallback((node: HTMLDivElement | null) => {
    setChipEl(node);
    props.onChipNode?.(props.card.id, node);
  });

  const display = resolveCardDisplay({
    card: props.card,
    previewSessions: props.previewSessions,
    desktopByTabId: props.desktopByTabId,
    terminalLabelsById: props.terminalLabelsById,
    artifactInfo,
    threadShell,
    resolve: messages,
  });

  const snapshot =
    props.card.surface.kind === "preview" && props.card.surface.resourceId
      ? props.previewSessions[props.card.surface.resourceId]
      : undefined;
  const quota = canRevealMultiColumnCard(props.deck, props.card.category);
  const restoreBlocked = !quota.allowed;
  const Icon = display.icon;
  const showFavicon =
    props.card.category === "browser" &&
    display.previewFaviconUrl !== null &&
    faviconFailedUrl !== display.previewFaviconUrl;
  const chipText =
    props.card.category === "browser" ? (display.previewHost ?? display.title) : display.title;
  const fullLabel = `${display.typeLabel} / ${display.title}`;
  const restoreLabel = gt`Restore ${{ title: fullLabel }}`;

  return (
    <div
      ref={attachChipRef}
      data-multi-column-minimized-chip={props.card.id}
      data-menu-open={menuOpen ? "true" : undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
      className={cn(
        "group/chip relative max-w-44 shrink-0 scroll-mx-1.5 overflow-hidden bg-transparent text-muted-foreground",
        MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
        restoreBlocked
          ? "opacity-60 hover:bg-background/70"
          : "hover:border-border/75 hover:bg-background hover:text-foreground hover:shadow-xs/5 data-[menu-open=true]:border-border data-[menu-open=true]:bg-background data-[menu-open=true]:text-foreground data-[menu-open=true]:shadow-xs/5",
      )}
    >
      <MultiColumnShelfSwapIconButton
        actionTone="close"
        actionLabel={gt`Close ${{ title: fullLabel }}`}
        tooltipLabel={gt`Close`}
        tooltipDisabled={menuOpen}
        onAction={() => props.onClose(props.card)}
        onActionHoverChange={setActionHovered}
      >
        <span className="relative inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
          {showFavicon ? (
            <img
              src={display.previewFaviconUrl!}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setFaviconFailedUrl(display.previewFaviconUrl)}
              className="size-3.5 shrink-0 rounded-xs"
            />
          ) : (
            <Icon
              className={cn("size-3.5 shrink-0", props.card.category === "chat" && "fill-current")}
            />
          )}
          {display.activeRunning ? (
            <span
              data-minimized-chip-running=""
              className="absolute -right-0.5 -bottom-0.5 size-1.5 animate-pulse rounded-full bg-info ring-1 ring-background"
            />
          ) : null}
        </span>
      </MultiColumnShelfSwapIconButton>

      <Tooltip disabled={menuOpen || actionHovered}>
        <TooltipTrigger
          render={
            <span
              className={cn(
                "flex h-full min-w-0 flex-1 items-center",
                restoreBlocked && "cursor-not-allowed",
              )}
            />
          }
        >
          <button
            type="button"
            disabled={restoreBlocked}
            onClick={() => {
              if (restoreBlocked) return;
              recordShelfChipRestoreRect(chipEl);
              props.onRestore(props.card);
            }}
            aria-label={restoreLabel}
            className={cn(
              "flex h-full min-w-0 flex-1 items-center py-0 pr-2.5 pl-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              restoreBlocked ? "pointer-events-none" : "cursor-pointer",
            )}
          >
            <span className="min-w-0 truncate" dir={textDirection(chipText)}>
              {chipText}
            </span>
          </button>
        </TooltipTrigger>
        <ShelfCardPreviewPopup
          card={props.card}
          display={display}
          snapshot={snapshot}
          quota={quota}
          anchor={chipEl}
        />
      </Tooltip>

      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup anchor={chipEl} align="start" side="bottom" sideOffset={6} className="min-w-36">
          <MenuItem
            disabled={restoreBlocked}
            onClick={() => {
              if (restoreBlocked) return;
              recordShelfChipRestoreRect(chipEl);
              props.onRestore(props.card);
            }}
          >
            <ArrowUpRightIcon />
            <T>Restore</T>
          </MenuItem>
          <MenuSeparator />
          <MenuItem onClick={() => props.onClose(props.card)}>
            <XIcon />
            <T>Close</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

/**
 * [INPUT]: A minimized MultiColumnCard, preview state, and restore/close callbacks.
 * [OUTPUT]: A unified pill-style one-click restore chip matching thread status pills, with hover/right-click More menu for Close.
 * [POS]: Lives inside MultiColumnTopShelf in the unified left-to-right shelf queue.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { useGT, useMessages } from "gt-react";
import { EllipsisIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import { textDirection } from "~/textDirection";

import {
  canRevealMultiColumnCard,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";
import {
  resolveCardDisplay,
  useCardArtifactInfo,
  useCardThreadShell,
} from "./multiColumnSurfaceMeta";

// Reveal a newly mounted chip before the canvas measures its destination. Updates
// to titles and thumbnails must not move a shelf the user has scrolled.
function revealShelfChip(chip: HTMLDivElement | null) {
  chip?.scrollIntoView({ inline: "nearest", block: "nearest" });
}

export function MultiColumnMinimizedChip(props: {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly card: MultiColumnCard;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly onRestore: (card: MultiColumnCard) => void;
  readonly onClose: (card: MultiColumnCard) => void;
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
  const [faviconFailedUrl, setFaviconFailedUrl] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const display = resolveCardDisplay({
    card: props.card,
    previewSessions: props.previewSessions,
    desktopByTabId: props.desktopByTabId,
    terminalLabelsById: props.terminalLabelsById,
    artifactInfo,
    threadShell,
    resolve: messages,
  });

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
  const tooltipLabel =
    restoreBlocked && quota.limit !== null
      ? gt`${{ title: fullLabel }}: Limit reached (${{ count: quota.visibleCount }}/${{ limit: quota.limit }}). Minimize or close one first.`
      : restoreLabel;

  return (
    <div
      ref={revealShelfChip}
      data-multi-column-minimized-chip={props.card.id}
      data-menu-open={menuOpen ? "true" : undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
      className={cn(
        "group/chip relative flex h-7 max-w-44 shrink-0 scroll-mx-1.5 items-center overflow-hidden rounded-full border border-border/75 bg-background/90 text-xs font-medium text-foreground shadow-xs/5 transition-colors [-webkit-app-region:no-drag]",
        restoreBlocked ? "opacity-60" : "hover:border-border hover:bg-background",
      )}
    >
      <SharedTooltipTrigger
        label={tooltipLabel}
        side="bottom"
        disabled={menuOpen}
        render={
          <button
            type="button"
            disabled={restoreBlocked}
            onClick={() => {
              if (!restoreBlocked) props.onRestore(props.card);
            }}
            aria-label={restoreLabel}
            className={cn(
              "flex h-full min-w-0 items-center gap-1.5 rounded-l-full py-0 pr-1 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              restoreBlocked ? "cursor-not-allowed" : "cursor-pointer",
            )}
          />
        }
      >
        <span
          aria-hidden
          className="relative inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground"
        >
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
        <span className="min-w-0 truncate" dir={textDirection(chipText)}>
          {chipText}
        </span>
      </SharedTooltipTrigger>

      <div
        className={cn(
          "mr-1 flex shrink-0 items-center transition-opacity",
          menuOpen
            ? "opacity-100"
            : "opacity-35 group-hover/chip:opacity-100 group-focus-within/chip:opacity-100",
        )}
      >
        <Menu open={menuOpen} onOpenChange={setMenuOpen}>
          <MenuTrigger
            aria-label={gt`More actions for ${{ label: fullLabel }}`}
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs-pill"
                onClick={(event) => event.stopPropagation()}
              />
            }
          >
            <EllipsisIcon className="size-3" />
          </MenuTrigger>
          <MenuPopup align="end" side="bottom" sideOffset={6}>
            <MenuItem onClick={() => props.onClose(props.card)}>
              <XIcon />
              <span>{gt`Close`}</span>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </div>
  );
}

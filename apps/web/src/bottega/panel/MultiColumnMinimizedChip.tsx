/**
 * [INPUT]: A minimized MultiColumnCard, artifact thumbnail map, preview state, and restore/close callbacks.
 * [OUTPUT]: Option A minimized chip for the top shelf: floating top-left type badge + visual thumbnail for Artifacts/Browser or concise title for Chat/tools.
 * [POS]: Lives inside MultiColumnTopShelf beside the + Add pill button.
 * [PROTOCOL]: Update this header when making changes.
 */

import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { useGT, useMessages } from "gt-react";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";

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

function MiniArtifactWireframe({ type }: { readonly type: OpenArtifactTypeId | undefined }) {
  switch (type) {
    case "design":
      return (
        <div
          aria-hidden
          className="flex size-full items-center justify-center gap-1 bg-muted/45 px-2"
        >
          <span className="h-4.5 w-4 rounded-xs border border-border/80 bg-background" />
          <span className="h-4.5 w-5 rounded-xs border border-border/80 bg-background" />
          <span className="h-4.5 w-3 rounded-xs border border-border/80 bg-background" />
        </div>
      );
    case "sheets":
      return (
        <div aria-hidden className="grid size-full grid-cols-3 grid-rows-2 bg-muted/35 p-1.5">
          <span className="border-r border-b border-border/60 bg-background/80" />
          <span className="border-r border-b border-border/60 bg-background/80" />
          <span className="border-b border-border/60 bg-background/80" />
          <span className="border-r border-border/50 bg-background/50" />
          <span className="border-r border-border/50 bg-background/50" />
          <span className="bg-background/50" />
        </div>
      );
    case "data":
      return (
        <div
          aria-hidden
          className="flex size-full items-end justify-center gap-1 bg-muted/40 px-3 pb-1.5"
        >
          <span className="h-2 w-1.5 rounded-t-xs bg-foreground/20" />
          <span className="h-4 w-1.5 rounded-t-xs bg-foreground/30" />
          <span className="h-3 w-1.5 rounded-t-xs bg-foreground/22" />
          <span className="h-5 w-1.5 rounded-t-xs bg-primary/50" />
        </div>
      );
    case "slides":
    case "motion":
      return (
        <div aria-hidden className="flex size-full items-center justify-center bg-muted/40 px-2">
          <div className="flex h-5 w-12 flex-col justify-between rounded-xs border border-border/80 bg-background p-1">
            <span className="h-1 w-6 rounded-full bg-foreground/25" />
            <span className="h-1.5 w-full rounded-xs bg-primary/25" />
          </div>
        </div>
      );
    case "whiteboard":
      return (
        <div aria-hidden className="relative size-full bg-muted/40">
          <span className="absolute top-1.5 left-4 h-2.5 w-4 rounded-xs border border-border/80 bg-background" />
          <span className="absolute right-3 bottom-1.5 h-2.5 w-5 rounded-xs border border-border/80 bg-background" />
        </div>
      );
    default:
      return (
        <div aria-hidden className="flex size-full flex-col justify-center gap-1 bg-muted/35 px-3">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
          <span className="h-1 w-12 rounded-full bg-foreground/12" />
          <span className="h-1 w-7 rounded-full bg-foreground/10" />
        </div>
      );
  }
}

export function MultiColumnMinimizedChip(props: {
  readonly threadRef: ScopedThreadRef;
  readonly deck: MultiColumnDeck;
  readonly card: MultiColumnCard;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly desktopByTabId: Readonly<Record<string, DesktopPreviewOverlay>>;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
  readonly artifactThumbnailByArtifactId: ReadonlyMap<string, string>;
  readonly onRestore: (card: MultiColumnCard) => void;
  readonly onClose: (card: MultiColumnCard) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(props.threadRef.environmentId);
  const threadShell = useCardThreadShell(props.threadRef.environmentId, props.card);
  const artifactInfo = useCardArtifactInfo(
    props.threadRef,
    props.card,
    props.previewSessions,
    messages,
  );
  const [thumbnailFailedUrl, setThumbnailFailedUrl] = useState<string | null>(null);
  const [faviconFailedUrl, setFaviconFailedUrl] = useState<string | null>(null);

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
  const rawThumbnail = display.artifactInfo
    ? (props.artifactThumbnailByArtifactId.get(display.artifactInfo.openArtifactId) ?? null)
    : null;
  const resolvedThumbnailUrl =
    rawThumbnail && httpBaseUrl ? resolveAssetUrl(httpBaseUrl, rawThumbnail) : null;
  const showArtifactThumbnail =
    resolvedThumbnailUrl !== null && thumbnailFailedUrl !== resolvedThumbnailUrl;
  const showFavicon =
    display.previewFaviconUrl !== null && faviconFailedUrl !== display.previewFaviconUrl;
  const fullLabel = `${display.typeLabel} / ${display.title}`;
  const tooltipLabel =
    restoreBlocked && quota.limit !== null
      ? gt`${{ title: fullLabel }}: Limit reached (${{ count: quota.visibleCount }}/${{ limit: quota.limit }}). Minimize or close one first.`
      : fullLabel;

  return (
    <div
      className="group relative shrink-0 [-webkit-app-region:no-drag]"
      data-multi-column-minimized-chip={props.card.id}
    >
      <SharedTooltipTrigger
        label={tooltipLabel}
        side="bottom"
        disabled={false}
        render={
          <button
            type="button"
            disabled={restoreBlocked}
            onClick={() => {
              if (!restoreBlocked) props.onRestore(props.card);
            }}
            aria-label={gt`Restore ${{ title: fullLabel }}`}
            className={cn(
              "relative flex h-8 w-24 items-center overflow-hidden rounded-lg border border-border/75 bg-background/90 text-left shadow-xs/5 transition-colors",
              restoreBlocked
                ? "cursor-not-allowed opacity-60"
                : "cursor-pointer hover:border-border hover:bg-background focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
            )}
          >
            {props.card.category === "artifact" ? (
              <div className="relative flex size-full items-end overflow-hidden">
                {showArtifactThumbnail ? (
                  <img
                    src={resolvedThumbnailUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setThumbnailFailedUrl(resolvedThumbnailUrl)}
                    className="absolute inset-0 size-full object-cover object-top"
                  />
                ) : (
                  <MiniArtifactWireframe type={display.artifactInfo?.openArtifactType} />
                )}
                <span className="relative z-1 w-full truncate bg-gradient-to-t from-background/95 via-background/80 to-transparent px-1.5 pt-2 pb-0.5 text-3xs font-medium leading-tight text-foreground">
                  {display.title}
                </span>
              </div>
            ) : props.card.category === "browser" ? (
              <div className="flex size-full items-center gap-1.5 px-2 pl-3.5">
                {showFavicon ? (
                  <img
                    src={display.previewFaviconUrl!}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setFaviconFailedUrl(display.previewFaviconUrl)}
                    className="size-3 shrink-0 rounded-xs"
                  />
                ) : null}
                <span className="min-w-0 truncate text-2xs font-medium text-foreground/85">
                  {display.previewHost ?? display.title}
                </span>
              </div>
            ) : (
              <span className="w-full truncate px-2 pl-3.5 text-2xs font-medium leading-tight text-foreground/85">
                {display.title}
              </span>
            )}
          </button>
        }
      />

      {/* Floating top-left category icon badge matching the minimized chip design */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-1.5 -left-1.5 z-10 flex size-4.5 items-center justify-center rounded-sm border border-border/80 bg-background text-foreground shadow-xs"
      >
        <Icon className={cn("size-2.5", props.card.category === "chat" && "fill-current")} />
        {display.activeRunning ? (
          <span
            data-minimized-chip-running=""
            className="absolute -right-0.5 -bottom-0.5 size-1.5 animate-pulse rounded-full bg-info ring-1 ring-background"
          />
        ) : null}
      </span>

      <button
        type="button"
        aria-label={gt`Close ${{ title: fullLabel }}`}
        onClick={(event) => {
          event.stopPropagation();
          props.onClose(props.card);
        }}
        className={cn(
          "absolute -top-1.5 -right-1.5 z-20 flex size-4 cursor-pointer items-center justify-center rounded-full border border-border/80 bg-background text-muted-foreground shadow-xs transition-opacity",
          "opacity-0 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
        )}
      >
        <XIcon className="size-2.5" />
      </button>
    </div>
  );
}

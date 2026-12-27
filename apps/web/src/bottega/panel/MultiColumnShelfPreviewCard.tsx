/**
 * [INPUT]: Shelf chip metadata (group member threads, aggregate buckets, minimized cards, preview snapshots) and left-slot action callbacks.
 * [OUTPUT]: Shared Scheme A chip styling, whole-chip hover left-icon swap button, and pure read-only Chrome-style hover preview cards.
 * [POS]: Shared presentation primitives for MultiColumnTopShelf, MultiColumnGroupStatusChips, and MultiColumnMinimizedChip.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { T, useGT } from "gt-react";
import { CircleCheckIcon, GitBranchIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";

import { resolveThreadStatusPresentation } from "~/components/sidebar/SidebarThreadRow";
import { ThreadHoverCardPopup } from "~/components/ThreadHoverCard";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

import type { canRevealMultiColumnCard, MultiColumnCard } from "./multiColumnDeck.logic";
import type {
  MultiColumnGroupChipBucketGroup,
  MultiColumnGroupChipMember,
} from "./multiColumnGroupChips.logic";
import type { MultiColumnCardDisplay } from "./multiColumnSurfaceMeta";

const MAX_BUCKET_PREVIEW_ROWS = 5;

export const MULTI_COLUMN_SHELF_CHIP_BASE_CLASS =
  "flex h-7 items-center rounded-lg border border-transparent text-xs font-medium transition-[background-color,border-color,color,box-shadow] [-webkit-app-region:no-drag]";

export function MultiColumnShelfSwapIconButton(props: {
  readonly actionTone: "settle" | "close";
  readonly actionLabel: string;
  readonly tooltipLabel?: string | undefined;
  readonly tooltipDisabled?: boolean | undefined;
  readonly onAction: () => void;
  readonly onActionHoverChange?: ((hovered: boolean) => void) | undefined;
  readonly children: ReactNode;
}) {
  const isSettle = props.actionTone === "settle";
  return (
    <SharedTooltipTrigger
      label={props.tooltipLabel ?? props.actionLabel}
      side="bottom"
      disabled={props.tooltipDisabled}
      render={
        <button
          type="button"
          aria-label={props.actionLabel}
          data-multi-column-chip-action={props.actionTone}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseEnter={() => props.onActionHoverChange?.(true)}
          onMouseLeave={() => props.onActionHoverChange?.(false)}
          onFocus={() => props.onActionHoverChange?.(true)}
          onBlur={() => props.onActionHoverChange?.(false)}
          onClick={(event) => {
            event.stopPropagation();
            props.onActionHoverChange?.(false);
            props.onAction();
          }}
          className={cn(
            "relative ml-1 flex size-4.5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none transition-[background-color,color] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            isSettle
              ? "hover:bg-success/15 hover:text-success-foreground focus-visible:bg-success/15 focus-visible:text-success-foreground"
              : "hover:bg-destructive/12 hover:text-destructive-foreground focus-visible:bg-destructive/12 focus-visible:text-destructive-foreground",
          )}
        />
      }
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center transition-[opacity,transform] duration-120 group-hover/chip:scale-75 group-hover/chip:opacity-0 group-focus-within/chip:scale-75 group-focus-within/chip:opacity-0"
      >
        {props.children}
      </span>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 flex scale-75 items-center justify-center opacity-0 transition-[opacity,transform] duration-120 group-hover/chip:scale-100 group-hover/chip:opacity-100 group-focus-within/chip:scale-100 group-focus-within/chip:opacity-100"
      >
        {isSettle ? <CircleCheckIcon className="size-3.5" /> : <XIcon className="size-3" />}
      </span>
    </SharedTooltipTrigger>
  );
}

export function ShelfThreadPreviewPopup(props: {
  readonly title: string;
  readonly thread: EnvironmentThreadShell | null;
  readonly status?: ThreadListStatus | undefined;
  readonly goal?: boolean | undefined;
  readonly unread?: boolean | undefined;
  readonly settled?: boolean | undefined;
  readonly anchor?: HTMLElement | null | undefined;
}) {
  const gt = useGT();
  const displayTitle = props.title || gt`New thread`;
  const presentation =
    props.settled || props.status === undefined
      ? null
      : resolveThreadStatusPresentation(gt, {
          status: props.status,
          goal: props.goal ?? false,
          woke: false,
          unread: props.unread ?? false,
        });
  const branch = props.thread?.branch?.trim() || null;
  const lastError = props.thread?.runtime?.lastError?.trim() || null;
  const visiblePullRequests = (props.thread?.pullRequests ?? []).filter(
    (link) => link.source !== "stack-dismissed",
  );
  const firstPullRequest = visiblePullRequests[0];
  const pullRequestSummary = firstPullRequest
    ? visiblePullRequests.length > 1
      ? `#${firstPullRequest.number} +${visiblePullRequests.length - 1}`
      : `#${firstPullRequest.number}`
    : null;

  return (
    <ThreadHoverCardPopup
      anchor={props.anchor}
      side="bottom"
      align="start"
      sideOffset={6}
      variant="glass"
      className="pointer-events-none w-64 max-w-68"
      data-multi-column-shelf-preview="thread"
    >
      <div className="flex min-w-0 flex-col gap-1.5 px-1 py-1.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span
            className="min-w-0 truncate text-xs font-medium text-foreground"
            dir={textDirection(displayTitle)}
          >
            {displayTitle}
          </span>
          {props.settled ? (
            <span className="shrink-0 text-2xs font-medium text-muted-foreground">
              <T>Settled</T>
            </span>
          ) : presentation ? (
            <span
              className={cn(
                "shrink-0 text-2xs font-medium",
                presentation.icon === "waiting" ? "text-info-foreground" : presentation.className,
              )}
            >
              {presentation.label}
            </span>
          ) : null}
        </div>
        {lastError ? (
          <p className="line-clamp-2 text-2xs leading-relaxed text-error-foreground">{lastError}</p>
        ) : null}
        {branch || pullRequestSummary ? (
          <div className="flex min-w-0 items-center gap-2 text-2xs text-muted-foreground">
            {branch ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <GitBranchIcon aria-hidden className="size-3 shrink-0" />
                <span className="truncate font-mono">{branch}</span>
              </span>
            ) : null}
            {pullRequestSummary ? (
              <span className="shrink-0 font-mono tabular-nums">{pullRequestSummary}</span>
            ) : null}
          </div>
        ) : null}
      </div>
    </ThreadHoverCardPopup>
  );
}

export function ShelfBucketPreviewPopup(props: {
  readonly bucket: MultiColumnGroupChipBucketGroup;
  readonly renderGlyph: (item: MultiColumnGroupChipMember) => ReactNode;
}) {
  const gt = useGT();
  const { bucket } = props;
  const heading =
    bucket.bucket === "attention" ? (
      <T>Needs attention</T>
    ) : bucket.bucket === "working" ? (
      <T>Working</T>
    ) : bucket.activeItems.length === 0 ? (
      <T>Settled</T>
    ) : (
      <T>Other threads</T>
    );
  const visibleItems = bucket.items.slice(0, MAX_BUCKET_PREVIEW_ROWS);
  const overflowCount = Math.max(0, bucket.items.length - visibleItems.length);

  return (
    <ThreadHoverCardPopup
      side="bottom"
      align="start"
      sideOffset={6}
      variant="glass"
      className="pointer-events-none w-60 max-w-68"
      data-multi-column-shelf-preview="bucket"
    >
      <div className="flex min-w-0 flex-col gap-1.5 px-1 py-1.5">
        <div className="flex items-center justify-between gap-2 text-2xs font-medium text-muted-foreground">
          <span>{heading}</span>
          <span className="tabular-nums">{bucket.totalCount}</span>
        </div>
        <div className="flex flex-col gap-1">
          {visibleItems.map((item) => {
            const title = item.title || gt`New thread`;
            return (
              <div
                key={item.threadKey}
                className={cn(
                  "flex min-w-0 items-center gap-1.5 text-xs",
                  item.settled ? "text-muted-foreground" : "text-foreground",
                )}
              >
                {props.renderGlyph(item)}
                <span className="min-w-0 flex-1 truncate" dir={textDirection(title)}>
                  {title}
                </span>
              </div>
            );
          })}
        </div>
        {overflowCount > 0 ? (
          <div className="border-t border-border/60 pt-1 text-2xs text-muted-foreground">
            {gt`+${{ count: overflowCount }} more`}
          </div>
        ) : null}
      </div>
    </ThreadHoverCardPopup>
  );
}

function previewDetailText(
  card: MultiColumnCard,
  snapshot: PreviewSessionSnapshot | undefined,
): string | null {
  if (card.surface.kind === "preview" && snapshot && "url" in snapshot.navStatus) {
    const url = snapshot.navStatus.url.trim();
    return url.length > 0 ? url : null;
  }
  if (card.surface.kind === "file") {
    return card.surface.relativePath;
  }
  if (card.surface.kind === "pull-request") {
    return `${card.surface.repository}#${card.surface.number}`;
  }
  if (card.surface.kind === "issue") {
    return card.surface.scope ? `${card.surface.scope} · ${card.surface.key}` : card.surface.key;
  }
  return null;
}

export function ShelfCardPreviewPopup(props: {
  readonly card: MultiColumnCard;
  readonly display: MultiColumnCardDisplay;
  readonly snapshot: PreviewSessionSnapshot | undefined;
  readonly quota: ReturnType<typeof canRevealMultiColumnCard>;
  readonly anchor?: HTMLElement | null | undefined;
}) {
  const gt = useGT();
  const detail = previewDetailText(props.card, props.snapshot);
  const restoreBlocked = !props.quota.allowed;

  return (
    <ThreadHoverCardPopup
      anchor={props.anchor}
      side="bottom"
      align="start"
      sideOffset={6}
      variant="glass"
      className="pointer-events-none w-64 max-w-68"
      data-multi-column-shelf-preview="card"
    >
      <div className="flex min-w-0 flex-col gap-1.5 px-1 py-1.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span
            className="min-w-0 truncate text-xs font-medium text-foreground"
            dir={textDirection(props.display.title)}
          >
            {props.display.title}
          </span>
          <span className="shrink-0 text-2xs text-muted-foreground">{props.display.typeLabel}</span>
        </div>
        {detail ? (
          <div className="truncate rounded-sm border border-border/60 bg-muted/40 px-1.5 py-1 font-mono text-2xs text-muted-foreground">
            {detail}
          </div>
        ) : null}
        {props.display.activeRunning ? (
          <div className="flex items-center gap-1.5 text-2xs font-medium text-info-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-info" />
            <span>
              <T>Running</T>
            </span>
          </div>
        ) : null}
        {restoreBlocked && props.quota.limit !== null ? (
          <p className="text-2xs leading-snug text-warning-foreground">
            {gt`Limit reached (${{ count: props.quota.visibleCount }}/${{ limit: props.quota.limit }}). Minimize or close one first.`}
          </p>
        ) : null}
      </div>
    </ThreadHoverCardPopup>
  );
}

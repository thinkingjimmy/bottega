/**
 * [INPUT]: MultiColumnGroupContext and local thread visit timestamps from useUiStateStore.
 * [OUTPUT]: Off-canvas thread chips and the destination of each hidden or settled conversation.
 * [POS]: Lives in the left zone of MultiColumnTopShelf beside MultiColumnGroupHeaderPill.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { CircleCheckIcon, MessageSquareIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

import {
  resolveThreadStatusPresentation,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "~/uiStateStore";

import {
  deriveMultiColumnGroupChipBuckets,
  type MultiColumnGroupChipBucketGroup,
  type MultiColumnGroupChipMember,
} from "./multiColumnGroupChips.logic";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import { threadShelfChipRef } from "./multiColumnShelfMotion";

export interface MultiColumnGroupStatusChipsProps {
  readonly groupContext: MultiColumnGroupContext;
}

function chipToneClassName(bucket: MultiColumnGroupChipBucketGroup): string {
  if (bucket.bucket === "working") {
    return "border-info-foreground/30 bg-background/90 hover:border-info-foreground/50 hover:bg-background";
  }
  if (bucket.bucket === "attention") {
    switch (bucket.leadItem.status) {
      case "failed":
        return "border-error-foreground/30 bg-background/90 hover:border-error-foreground/50 hover:bg-background";
      case "approval":
      case "limited":
        return "border-warning-foreground/30 bg-background/90 hover:border-warning-foreground/50 hover:bg-background";
      case "input":
      case "action":
        return "border-indigo-500/30 bg-background/90 hover:border-indigo-500/50 hover:bg-background";
      case "request":
        return "border-guest-foreground/30 bg-background/90 hover:border-guest-foreground/50 hover:bg-background";
      default:
        return "border-warning-foreground/30 bg-background/90 hover:border-warning-foreground/50 hover:bg-background";
    }
  }
  return "border-border/75 bg-background/85 hover:border-border hover:bg-background";
}

function MemberStatusGlyph({ item }: { readonly item: MultiColumnGroupChipMember }) {
  const gt = useGT();
  if (item.settled) {
    return <CircleCheckIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
  }
  if (item.status === "working" || item.status === "preparing") {
    return (
      <span className="inline-flex shrink-0 text-info-foreground">
        <Spinner size="xs" aria-hidden="true" role={undefined} />
      </span>
    );
  }
  const presentation = resolveThreadStatusPresentation(gt, {
    status: item.status,
    goal: item.goal,
    woke: false,
    unread: item.unread,
  });
  if (presentation) {
    return (
      <TopStatusIcon
        icon={presentation.icon}
        className={cn(
          "size-3.5",
          presentation.icon === "waiting" ? "text-info-foreground" : presentation.className,
        )}
      />
    );
  }
  return <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
}

function AggregateBucketLeadGlyph({
  bucket,
}: {
  readonly bucket: MultiColumnGroupChipBucketGroup;
}) {
  if (bucket.bucket === "working") {
    return (
      <span className="inline-flex shrink-0 text-info-foreground">
        <Spinner size="xs" aria-hidden="true" role={undefined} />
      </span>
    );
  }
  if (bucket.bucket === "attention") {
    return <MemberStatusGlyph item={bucket.leadItem} />;
  }
  if (bucket.activeItems.length === 0) {
    return <CircleCheckIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
  }
  return <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
}

function GroupChipPopoverRow({
  item,
  canSettle,
  onOpen,
  onSettle,
  onReopen,
}: {
  readonly item: MultiColumnGroupChipMember;
  readonly canSettle: boolean;
  readonly onOpen: () => void;
  readonly onSettle: () => void;
  readonly onReopen: () => void;
}) {
  const gt = useGT();
  const displayTitle = item.title || gt`New thread`;
  const presentation = item.settled
    ? null
    : resolveThreadStatusPresentation(gt, {
        status: item.status,
        goal: item.goal,
        woke: false,
        unread: item.unread,
      });

  return (
    <div
      data-multi-column-group-chip-row={item.thread.id}
      data-group-chip-settled={item.settled ? "true" : "false"}
      className="group/chip-row flex items-center gap-1 rounded-md pr-1 hover:bg-accent/70"
    >
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          item.settled ? "text-muted-foreground" : "text-foreground",
        )}
      >
        <MemberStatusGlyph item={item} />
        <span className="min-w-0 flex-1 truncate" dir={textDirection(displayTitle)}>
          {displayTitle}
        </span>
        {presentation ? (
          <span
            className={cn(
              "shrink-0 text-2xs font-medium",
              presentation.icon === "waiting" ? "text-info-foreground" : presentation.className,
            )}
          >
            {presentation.label}
          </span>
        ) : null}
      </button>

      {canSettle ? (
        item.settled ? (
          <button
            type="button"
            aria-label={gt`Reopen ${{ title: displayTitle }}`}
            onClick={(event) => {
              event.stopPropagation();
              onReopen();
            }}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
          >
            <Undo2Icon aria-hidden className="size-3.5" />
          </button>
        ) : (
          <button
            type="button"
            aria-label={gt`Settle ${{ title: displayTitle }}`}
            onClick={(event) => {
              event.stopPropagation();
              onSettle();
            }}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-70 transition-opacity hover:bg-background hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
          >
            <CircleCheckIcon aria-hidden className="size-3.5" />
          </button>
        )
      ) : null}
    </div>
  );
}

function AggregateGroupChip({
  bucket,
  groupContext,
}: {
  readonly bucket: MultiColumnGroupChipBucketGroup;
  readonly groupContext: MultiColumnGroupContext;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);

  const chipAriaLabel =
    bucket.bucket === "attention"
      ? gt`Needs attention (${{ count: bucket.totalCount }})`
      : bucket.bucket === "working"
        ? gt`Working (${{ count: bucket.totalCount }})`
        : bucket.activeItems.length === 0
          ? gt`Settled threads (${{ count: bucket.totalCount }})`
          : gt`Other threads (${{ count: bucket.totalCount }})`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            data-multi-column-group-chip={bucket.bucket}
            data-multi-column-group-chip-mode="aggregate"
            ref={threadShelfChipRef(bucket)}
            aria-label={chipAriaLabel}
            className={cn(
              "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium text-foreground shadow-xs/5 transition-colors data-popup-open:border-border data-popup-open:bg-background focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
              chipToneClassName(bucket),
            )}
          />
        }
      >
        <AggregateBucketLeadGlyph bucket={bucket} />
        <span className="tabular-nums">{bucket.totalCount}</span>
      </PopoverTrigger>

      <PopoverPopup
        align="start"
        side="bottom"
        sideOffset={6}
        padding="compact"
        width="sm"
        className="max-h-80"
        data-multi-column-group-chip-popover={bucket.bucket}
      >
        <div className="flex flex-col gap-1">
          {bucket.bucket !== "other" ? (
            <>
              <div className="flex items-center justify-between px-2 py-1 text-2xs font-medium text-muted-foreground">
                <span>
                  {bucket.bucket === "attention" ? <T>Needs attention</T> : <T>Working</T>}
                </span>
                <span className="tabular-nums">{bucket.activeItems.length}</span>
              </div>
              <div className="flex flex-col gap-0.5" data-group-chip-section="active">
                {bucket.activeItems.map((item) => (
                  <GroupChipPopoverRow
                    key={item.threadKey}
                    item={item}
                    canSettle={groupContext.canSettle}
                    onOpen={() => {
                      groupContext.onOpenGroupThread(item.thread);
                      setOpen(false);
                    }}
                    onSettle={() => {
                      groupContext.onSettleGroupThread(item.thread);
                      if (bucket.totalCount <= 1) setOpen(false);
                    }}
                    onReopen={() => {
                      groupContext.onReopenGroupThread(item.thread);
                    }}
                  />
                ))}
              </div>
            </>
          ) : (
            <>
              {bucket.activeItems.length > 0 ? (
                <div className="flex flex-col gap-0.5" data-group-chip-section="active">
                  <div className="flex items-center justify-between px-2 py-1 text-2xs font-medium text-muted-foreground">
                    <span>
                      {bucket.settledItems.length > 0 ? <T>Active</T> : <T>Other threads</T>}
                    </span>
                    <span className="tabular-nums">{bucket.activeItems.length}</span>
                  </div>
                  {bucket.activeItems.map((item) => (
                    <GroupChipPopoverRow
                      key={item.threadKey}
                      item={item}
                      canSettle={groupContext.canSettle}
                      onOpen={() => {
                        groupContext.onOpenGroupThread(item.thread);
                        setOpen(false);
                      }}
                      onSettle={() => {
                        groupContext.onSettleGroupThread(item.thread);
                        if (bucket.totalCount <= 1) setOpen(false);
                      }}
                      onReopen={() => {
                        groupContext.onReopenGroupThread(item.thread);
                      }}
                    />
                  ))}
                </div>
              ) : null}

              {bucket.activeItems.length > 0 && bucket.settledItems.length > 0 ? (
                <div role="separator" className="mx-1 my-1 h-px bg-border/75" />
              ) : null}

              {bucket.settledItems.length > 0 ? (
                <div className="flex flex-col gap-0.5" data-group-chip-section="settled">
                  <div className="flex items-center justify-between px-2 py-1 text-2xs font-medium text-muted-foreground">
                    <span>
                      <T>Settled</T>
                    </span>
                    <span className="tabular-nums">{bucket.settledItems.length}</span>
                  </div>
                  {bucket.settledItems.map((item) => (
                    <GroupChipPopoverRow
                      key={item.threadKey}
                      item={item}
                      canSettle={groupContext.canSettle}
                      onOpen={() => {
                        groupContext.onOpenGroupThread(item.thread);
                        setOpen(false);
                      }}
                      onSettle={() => {
                        groupContext.onSettleGroupThread(item.thread);
                      }}
                      onReopen={() => {
                        groupContext.onReopenGroupThread(item.thread);
                        if (bucket.totalCount <= 1) setOpen(false);
                      }}
                    />
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function MultiColumnGroupStatusChips({ groupContext }: MultiColumnGroupStatusChipsProps) {
  const gt = useGT();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const buckets = deriveMultiColumnGroupChipBuckets({
    members: groupContext.members,
    visibleThreadKeys: groupContext.visibleThreadKeys,
    localLastVisitedAtById,
  });

  if (buckets.length === 0) return null;

  return (
    <div
      data-multi-column-group-status-chips=""
      className="mb-2.5 flex min-w-0 shrink items-center gap-1.5 [-webkit-app-region:no-drag]"
    >
      {buckets.map((bucket) => {
        if (bucket.mode === "single" && bucket.singleItem !== null) {
          const item = bucket.singleItem;
          const displayTitle = item.title || gt`New thread`;
          const presentation = resolveThreadStatusPresentation(gt, {
            status: item.status,
            goal: item.goal,
            woke: false,
            unread: item.unread,
          });
          const tooltipLabel = presentation
            ? `${displayTitle} · ${presentation.label}`
            : displayTitle;

          return (
            <SharedTooltipTrigger
              key={bucket.bucket}
              label={tooltipLabel}
              side="bottom"
              render={
                <button
                  type="button"
                  data-multi-column-group-chip={bucket.bucket}
                  data-multi-column-group-chip-mode="single"
                  ref={threadShelfChipRef(bucket)}
                  onClick={() => groupContext.onOpenGroupThread(item.thread)}
                  className={cn(
                    "flex h-7 max-w-44 min-w-0 shrink cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium text-foreground shadow-xs/5 transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                    chipToneClassName(bucket),
                  )}
                >
                  <MemberStatusGlyph item={item} />
                  <span className="min-w-0 truncate" dir={textDirection(displayTitle)}>
                    {displayTitle}
                  </span>
                </button>
              }
            />
          );
        }

        return (
          <AggregateGroupChip key={bucket.bucket} bucket={bucket} groupContext={groupContext} />
        );
      })}
    </div>
  );
}

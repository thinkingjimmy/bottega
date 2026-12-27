/**
 * [INPUT]: MultiColumnGroupContext and local thread visit timestamps from useUiStateStore.
 * [OUTPUT]: Off-canvas thread chips with Scheme A rail styling, whole-chip hover settle swap, pure Chrome preview cards, and right-click context actions.
 * [POS]: Lives in the left zone of MultiColumnTopShelf beside MultiColumnGroupHeaderPill.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  CircleCheckIcon,
  MessageSquareIcon,
  Undo2Icon,
  UngroupIcon,
} from "lucide-react";
import { useState } from "react";

import {
  resolveThreadStatusPresentation,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { Menu, MenuItem, MenuPopup, MenuSeparator } from "~/components/ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Spinner } from "~/components/ui/spinner";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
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
import {
  MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
  MultiColumnShelfSwapIconButton,
  ShelfBucketPreviewPopup,
  ShelfThreadPreviewPopup,
} from "./MultiColumnShelfPreviewCard";

export interface MultiColumnGroupStatusChipsProps {
  readonly groupContext: MultiColumnGroupContext;
}

function chipToneClassName(bucket: MultiColumnGroupChipBucketGroup): string {
  if (bucket.bucket === "working") {
    return "bg-info/10 text-foreground hover:border-info-foreground/30 hover:bg-info/15 hover:shadow-xs/5 data-popup-open:border-info-foreground/35 data-popup-open:bg-info/15 data-popup-open:shadow-xs/5";
  }
  if (bucket.bucket === "attention") {
    switch (bucket.leadItem.status) {
      case "failed":
        return "bg-error/10 text-foreground hover:border-error-foreground/30 hover:bg-error/15 hover:shadow-xs/5 data-popup-open:border-error-foreground/35 data-popup-open:bg-error/15 data-popup-open:shadow-xs/5";
      case "approval":
      case "limited":
        return "bg-warning/12 text-foreground hover:border-warning-foreground/30 hover:bg-warning/18 hover:shadow-xs/5 data-popup-open:border-warning-foreground/35 data-popup-open:bg-warning/18 data-popup-open:shadow-xs/5";
      case "input":
      case "action":
        return "bg-indigo-500/10 text-foreground hover:border-indigo-500/30 hover:bg-indigo-500/15 hover:shadow-xs/5 data-popup-open:border-indigo-500/35 data-popup-open:bg-indigo-500/15 data-popup-open:shadow-xs/5";
      case "request":
        return "bg-guest/12 text-foreground hover:border-guest-foreground/30 hover:bg-guest/18 hover:shadow-xs/5 data-popup-open:border-guest-foreground/35 data-popup-open:bg-guest/18 data-popup-open:shadow-xs/5";
      default:
        return "bg-warning/12 text-foreground hover:border-warning-foreground/30 hover:bg-warning/18 hover:shadow-xs/5 data-popup-open:border-warning-foreground/35 data-popup-open:bg-warning/18 data-popup-open:shadow-xs/5";
    }
  }
  return "bg-foreground/[0.048] text-foreground/85 hover:border-border/75 hover:bg-background hover:text-foreground hover:shadow-xs/5 data-popup-open:border-border data-popup-open:bg-background data-popup-open:text-foreground data-popup-open:shadow-xs/5";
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

function SingleGroupChip({
  bucket,
  item,
  groupContext,
}: {
  readonly bucket: MultiColumnGroupChipBucketGroup;
  readonly item: MultiColumnGroupChipMember;
  readonly groupContext: MultiColumnGroupContext;
}) {
  const gt = useGT();
  const [chipEl, setChipEl] = useState<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionHovered, setActionHovered] = useState(false);

  const displayTitle = item.title || gt`New thread`;
  const registerRef = threadShelfChipRef(bucket);
  const canRemove = groupContext.canEdit && groupContext.onRemoveGroupThread !== undefined;

  return (
    <div
      ref={(node) => {
        setChipEl(node);
        registerRef(node);
      }}
      data-multi-column-group-chip={bucket.bucket}
      data-multi-column-group-chip-mode="single"
      data-popup-open={menuOpen ? "" : undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
      className={cn(
        "group/chip relative max-w-44 min-w-0 shrink overflow-hidden",
        MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
        chipToneClassName(bucket),
      )}
    >
      {groupContext.canSettle ? (
        <MultiColumnShelfSwapIconButton
          actionTone="settle"
          actionLabel={gt`Settle ${{ title: displayTitle }}`}
          tooltipLabel={gt`Settle`}
          tooltipDisabled={menuOpen}
          onAction={() => groupContext.onSettleGroupThread(item.thread)}
          onActionHoverChange={setActionHovered}
        >
          <MemberStatusGlyph item={item} />
        </MultiColumnShelfSwapIconButton>
      ) : (
        <span aria-hidden className="ml-2 inline-flex shrink-0 items-center justify-center">
          <MemberStatusGlyph item={item} />
        </span>
      )}

      <Tooltip disabled={menuOpen || actionHovered}>
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={() => groupContext.onOpenGroupThread(item.thread)}
              className="flex h-full min-w-0 flex-1 cursor-pointer items-center py-0 pr-2.5 pl-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <span className="min-w-0 truncate" dir={textDirection(displayTitle)}>
            {displayTitle}
          </span>
        </TooltipTrigger>
        <ShelfThreadPreviewPopup
          title={item.title}
          thread={item.thread}
          status={item.status}
          goal={item.goal}
          unread={item.unread}
          anchor={chipEl}
        />
      </Tooltip>

      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup anchor={chipEl} align="start" side="bottom" sideOffset={6} className="min-w-40">
          <MenuItem onClick={() => groupContext.onOpenGroupThread(item.thread)}>
            <ArrowUpRightIcon />
            <T>Open</T>
          </MenuItem>
          {groupContext.canSettle || canRemove ? <MenuSeparator /> : null}
          {groupContext.canSettle ? (
            <MenuItem onClick={() => groupContext.onSettleGroupThread(item.thread)}>
              <CircleCheckIcon />
              <T>Settle</T>
            </MenuItem>
          ) : null}
          {canRemove ? (
            <MenuItem onClick={() => groupContext.onRemoveGroupThread?.(item.thread)}>
              <UngroupIcon />
              <T>Remove from group</T>
            </MenuItem>
          ) : null}
        </MenuPopup>
      </Menu>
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
      <Tooltip disabled={open}>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  type="button"
                  data-multi-column-group-chip={bucket.bucket}
                  data-multi-column-group-chip-mode="aggregate"
                  ref={threadShelfChipRef(bucket)}
                  aria-label={chipAriaLabel}
                  className={cn(
                    "shrink-0 cursor-pointer gap-1.5 px-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                    MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
                    chipToneClassName(bucket),
                  )}
                />
              }
            >
              <AggregateBucketLeadGlyph bucket={bucket} />
              <span className="tabular-nums">{bucket.totalCount}</span>
            </PopoverTrigger>
          }
        />
        <ShelfBucketPreviewPopup
          bucket={bucket}
          renderGlyph={(item) => <MemberStatusGlyph item={item} />}
        />
      </Tooltip>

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
      {buckets.map((bucket) =>
        bucket.mode === "single" && bucket.singleItem !== null ? (
          <SingleGroupChip
            key={`${bucket.bucket}:${bucket.singleItem.threadKey}`}
            bucket={bucket}
            item={bucket.singleItem}
            groupContext={groupContext}
          />
        ) : (
          <AggregateGroupChip key={bucket.bucket} bucket={bucket} groupContext={groupContext} />
        ),
      )}
    </div>
  );
}

/**
 * [INPUT]: Group members, local thread visit timestamps, and the minimized tool dock.
 * [OUTPUT]: Scrollable thread chips and a pinned menu for running threads with shared preview and context actions.
 * [POS]: Between the group name and the pinned Closed control in MultiColumnTopShelf.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { T, useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  CircleCheckIcon,
  MessageSquareIcon,
  UngroupIcon,
  XIcon,
} from "lucide-react";
import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";

import {
  resolveThreadStatusPresentation,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { Menu, MenuItem, MenuPopup, MenuSeparator } from "~/components/ui/menu";
import { Popover, PopoverPopup } from "~/components/ui/popover";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "~/uiStateStore";

import {
  deriveMultiColumnGroupShelfChips,
  type MultiColumnGroupChipMember,
} from "./multiColumnGroupChips.logic";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import { groupThreadColumnKey } from "./multiColumnGroupWorkspace.logic";
import {
  MultiColumnRestoreCardsButton,
  MultiColumnShelfMenuTrigger,
} from "./MultiColumnShelfMenuTrigger";
import {
  MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
  MultiColumnShelfSwapIconButton,
  ShelfThreadPreviewPopup,
} from "./MultiColumnShelfPreviewCard";
import { recordShelfChipRestoreRect, setRunningShelfColumns } from "./multiColumnShelfMotion";

export interface MultiColumnGroupStatusChipsProps {
  readonly groupContext: MultiColumnGroupContext;
  readonly railRef?: Ref<HTMLDivElement>;
  readonly children?: ReactNode;
}

function chipToneClassName(item: MultiColumnGroupChipMember): string {
  if (item.bucket === "attention") {
    switch (item.status) {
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

function columnKey(item: MultiColumnGroupChipMember) {
  return groupThreadColumnKey(scopeThreadRef(item.thread.environmentId, item.thread.id));
}

function GroupThreadItem({
  item,
  groupContext,
  onChipNode,
  onSelect,
}: {
  readonly item: MultiColumnGroupChipMember;
  readonly groupContext: MultiColumnGroupContext;
  readonly onChipNode?: (threadKey: string, node: HTMLDivElement | null) => void;
  readonly onSelect?: () => void;
}) {
  const gt = useGT();
  const [chipEl, setChipEl] = useState<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionHovered, setActionHovered] = useState(false);

  const displayTitle = item.title || gt`New thread`;
  const inMenu = item.bucket === "working";
  const canClose = item.bucket === "other" && groupContext.onCloseGroupThread !== undefined;
  const canRemove = groupContext.canEdit && groupContext.onRemoveGroupThread !== undefined;

  const openThread = () => {
    if (!inMenu) recordShelfChipRestoreRect(chipEl);
    onSelect?.();
    groupContext.onOpenGroupThread(item.thread);
  };

  const attachChipRef = useStableCallback((node: HTMLDivElement | null) => {
    setChipEl(node);
    onChipNode?.(item.threadKey, node);
  });

  return (
    <div
      ref={attachChipRef}
      data-multi-column-group-chip={inMenu ? undefined : item.bucket}
      data-multi-column-group-chip-thread={inMenu ? undefined : columnKey(item)}
      data-popup-open={menuOpen ? "" : undefined}
      onMouseDown={(event) => {
        if (event.button === 1 && canClose) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1 || !canClose) return;
        event.preventDefault();
        groupContext.onCloseGroupThread?.(item.thread);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuOpen(true);
      }}
      className={
        inMenu
          ? "flex h-8 min-w-0 items-center rounded-md text-sm hover:bg-foreground/[0.06] data-popup-open:bg-foreground/[0.06]"
          : cn(
              "group/chip relative min-w-20 max-w-44 shrink scroll-mx-1.5 overflow-hidden",
              MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
              chipToneClassName(item),
            )
      }
    >
      {inMenu ? null : canClose ? (
        <MultiColumnShelfSwapIconButton
          actionTone="close"
          actionLabel={gt`Close ${{ title: displayTitle }}`}
          tooltipLabel={gt`Close`}
          tooltipDisabled={menuOpen}
          onAction={() => groupContext.onCloseGroupThread?.(item.thread)}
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
              onClick={openThread}
              className={cn(
                "flex h-full min-w-0 flex-1 cursor-pointer items-center py-0 pr-2.5 pl-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                inMenu && "gap-2 rounded-md pl-2",
              )}
            />
          }
        >
          {inMenu ? (
            <MessageSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          ) : null}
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
          <MenuItem onClick={openThread}>
            <ArrowUpRightIcon />
            <T>Open</T>
          </MenuItem>
          {canClose || groupContext.canSettle || canRemove ? <MenuSeparator /> : null}
          {canClose ? (
            <MenuItem onClick={() => groupContext.onCloseGroupThread?.(item.thread)}>
              <XIcon />
              <T>Close</T>
            </MenuItem>
          ) : null}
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

function RunningMenu({
  running,
  groupContext,
}: {
  readonly running: readonly MultiColumnGroupChipMember[];
  readonly groupContext: MultiColumnGroupContext;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <MultiColumnShelfMenuTrigger
        runningCount={running.length}
        triggerRef={(node) => {
          triggerRef.current = node;
          if (node) setRunningShelfColumns(node, running.map(columnKey));
        }}
      />
      <PopoverPopup
        align="end"
        side="bottom"
        sideOffset={6}
        padding="none"
        className="w-80 overflow-hidden"
        data-multi-column-running-popover=""
      >
        <div className="flex items-center justify-between px-3.5 pt-3 pb-1 text-xs font-medium text-muted-foreground">
          {gt({ context: "status of background work" })`Running`}
          <span className="tabular-nums">{running.length}</span>
        </div>
        <ScrollArea
          className="max-h-[min(28rem,calc(100dvh-7rem))]"
          observeContent
          scrollFade
          focusRing={false}
        >
          <div className="p-1.5">
            {running.map((item) => (
              <GroupThreadItem
                key={item.threadKey}
                item={item}
                groupContext={groupContext}
                onSelect={() => {
                  recordShelfChipRestoreRect(triggerRef.current, columnKey(item));
                  setOpen(false);
                }}
              />
            ))}
          </div>
        </ScrollArea>
      </PopoverPopup>
    </Popover>
  );
}

export function MultiColumnGroupStatusChips({
  groupContext,
  railRef,
  children,
}: MultiColumnGroupStatusChipsProps) {
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const chipNodesRef = useRef<Map<string, HTMLDivElement> | null>(null);
  const previousShelfRef = useRef<{
    groupId: string;
    chipKeys: string;
    runningKeys: string;
  } | null>(null);
  const handleChipNode = useStableCallback((threadKey: string, node: HTMLDivElement | null) => {
    const nodes = (chipNodesRef.current ??= new Map());
    if (node) nodes.set(threadKey, node);
    else nodes.delete(threadKey);
  });
  const revealNewlyShelvedChip = useEffectEvent(
    (groupId: string, chipKeys: string, runningKeys: string) => {
      const previous = previousShelfRef.current;
      previousShelfRef.current = { groupId, chipKeys, runningKeys };
      if (!previous || previous.groupId !== groupId) return;
      if (!chipKeys || previous.chipKeys === chipKeys) return;
      const existing = new Set(previous.chipKeys.split("\0"));
      const added = chipKeys.split("\0").filter((key) => !existing.has(key));
      // A reconnect can finish several threads at once. Start with the first completion
      // so the others can fit, without jumping for unrelated bulk additions.
      const wasRunning = new Set(previous.runningKeys.split("\0"));
      const target = added.length === 1 ? added[0] : added.find((key) => wasRunning.has(key));
      if (target) {
        chipNodesRef.current?.get(target)?.scrollIntoView({
          inline: added.length === 1 ? "nearest" : "start",
          block: "nearest",
        });
      }
    },
  );

  const closedThreadKeys = groupContext.closedMemberKeys
    ? new Set(groupContext.closedMemberKeys)
    : undefined;
  const { chips, running } = deriveMultiColumnGroupShelfChips({
    members: groupContext.members,
    visibleThreadKeys: groupContext.visibleThreadKeys,
    closedThreadKeys,
    localLastVisitedAtById,
  });
  const groupId = groupContext.group.id;
  const chipKeys = chips.map((item) => item.threadKey).join("\0");
  const runningKeys = running.map((item) => item.threadKey).join("\0");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reveal new chips before the canvas measures animation targets
  useLayoutEffect(() => {
    revealNewlyShelvedChip(groupId, chipKeys, runningKeys);
  }, [groupId, chipKeys, runningKeys]);

  return (
    <>
      <div
        ref={railRef}
        data-multi-column-shelf-rail=""
        className="flex h-full min-w-0 flex-1 items-end justify-start gap-1.5 overflow-x-auto px-0.5 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {chips.map((item) => (
          <GroupThreadItem
            key={item.threadKey}
            item={item}
            groupContext={groupContext}
            onChipNode={handleChipNode}
          />
        ))}
        {children}
      </div>
      {groupContext.collapsedCardCount ? (
        <div className="mb-2.5 shrink-0 [-webkit-app-region:no-drag]">
          <MultiColumnRestoreCardsButton
            threadRef={groupContext.focusedThreadRef}
            count={groupContext.collapsedCardCount}
          />
        </div>
      ) : null}
      {running.length > 0 ? (
        <RunningMenu key={groupId} running={running} groupContext={groupContext} />
      ) : null}
    </>
  );
}

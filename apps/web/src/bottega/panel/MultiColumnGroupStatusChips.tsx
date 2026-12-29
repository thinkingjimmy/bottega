/**
 * [INPUT]: MultiColumnGroupContext and local thread visit timestamps from useUiStateStore.
 * [OUTPUT]: Flat browser-tab-style off-canvas thread chips with whole-chip hover close swap, middle-click close, hover preview cards, and right-click context actions.
 * [POS]: Lives inside the unified scrollable rail of MultiColumnTopShelf beside MultiColumnGroupHeaderPill.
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
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import {
  resolveThreadStatusPresentation,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { Menu, MenuItem, MenuPopup, MenuSeparator } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/spinner";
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
  MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
  MultiColumnShelfSwapIconButton,
  ShelfThreadPreviewPopup,
} from "./MultiColumnShelfPreviewCard";
import { recordShelfChipRestoreRect } from "./multiColumnShelfMotion";

export interface MultiColumnGroupStatusChipsProps {
  readonly groupContext: MultiColumnGroupContext;
}

function chipToneClassName(item: MultiColumnGroupChipMember): string {
  if (item.bucket === "working") {
    return "bg-info/10 text-foreground hover:border-info-foreground/30 hover:bg-info/15 hover:shadow-xs/5 data-popup-open:border-info-foreground/35 data-popup-open:bg-info/15 data-popup-open:shadow-xs/5";
  }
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

function GroupThreadShelfChip({
  item,
  groupContext,
  onChipNode,
}: {
  readonly item: MultiColumnGroupChipMember;
  readonly groupContext: MultiColumnGroupContext;
  readonly onChipNode: (threadKey: string, node: HTMLDivElement | null) => void;
}) {
  const gt = useGT();
  const [chipEl, setChipEl] = useState<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionHovered, setActionHovered] = useState(false);

  const displayTitle = item.title || gt`New thread`;
  const threadColumnKey = groupThreadColumnKey(
    scopeThreadRef(item.thread.environmentId, item.thread.id),
  );
  // Attention and working threads must stay surfaced on the top shelf; only idle (`other`) chips close into Closed.
  const canClose = item.bucket === "other" && groupContext.onCloseGroupThread !== undefined;
  const canRemove = groupContext.canEdit && groupContext.onRemoveGroupThread !== undefined;

  const openThread = () => {
    recordShelfChipRestoreRect(chipEl);
    groupContext.onOpenGroupThread(item.thread);
  };

  const attachChipRef = useStableCallback((node: HTMLDivElement | null) => {
    setChipEl(node);
    onChipNode(item.threadKey, node);
  });

  return (
    <div
      ref={attachChipRef}
      data-multi-column-group-chip={item.bucket}
      data-multi-column-group-chip-thread={threadColumnKey}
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
      className={cn(
        "group/chip relative min-w-20 max-w-44 shrink scroll-mx-1.5 overflow-hidden",
        MULTI_COLUMN_SHELF_CHIP_BASE_CLASS,
        chipToneClassName(item),
      )}
    >
      {canClose ? (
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

export function MultiColumnGroupStatusChips({ groupContext }: MultiColumnGroupStatusChipsProps) {
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const chipNodesRef = useRef<Map<string, HTMLDivElement> | null>(null);
  const previousShelfRef = useRef<{ groupId: string; signature: string } | null>(null);
  const handleChipNode = useStableCallback((threadKey: string, node: HTMLDivElement | null) => {
    const nodes = (chipNodesRef.current ??= new Map());
    if (node) nodes.set(threadKey, node);
    else nodes.delete(threadKey);
  });
  const revealNewlyShelvedChip = useEffectEvent((groupId: string, signature: string) => {
    const previous = previousShelfRef.current;
    previousShelfRef.current = { groupId, signature };
    if (!previous || previous.groupId !== groupId) return;
    const prevSet = new Set(previous.signature ? previous.signature.split("\0") : []);
    const nextKeys = signature ? signature.split("\0") : [];
    const added = nextKeys.filter((key) => !prevSet.has(key));
    if (added.length !== 1) return;
    chipNodesRef.current?.get(added[0]!)?.scrollIntoView({ inline: "nearest", block: "nearest" });
  });

  const closedThreadKeys = groupContext.closedMemberKeys
    ? new Set(groupContext.closedMemberKeys)
    : undefined;
  const chips = deriveMultiColumnGroupShelfChips({
    members: groupContext.members,
    visibleThreadKeys: groupContext.visibleThreadKeys,
    closedThreadKeys,
    localLastVisitedAtById,
  });
  const groupId = groupContext.group.id;
  const chipKeysSignature = chips.map((item) => item.threadKey).join("\0");

  // Reveal a single newly minimized thread chip before the canvas measures shelf flight targets,
  // while keeping initial load, group switches, and bulk updates anchored at the start of the rail.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls a newly shelved chip DOM node into view synchronously before paint/flight measurement
  useLayoutEffect(() => {
    revealNewlyShelvedChip(groupId, chipKeysSignature);
  }, [groupId, chipKeysSignature]);

  if (chips.length === 0) return null;

  return (
    <>
      {chips.map((item) => (
        <GroupThreadShelfChip
          key={item.threadKey}
          item={item}
          groupContext={groupContext}
          onChipNode={handleChipNode}
        />
      ))}
    </>
  );
}

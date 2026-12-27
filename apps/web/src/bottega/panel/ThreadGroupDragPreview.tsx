/**
 * [INPUT]: A picked conversation, its visible messages, pointer coordinates and live drop slots.
 * [OUTPUT]: A compact sidebar preview and a full-width slot at the chosen insertion point.
 * [POS]: Keeps the drag alive across the switch from a conversation to the group route.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeProjectRef,
} from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { GripVerticalIcon } from "lucide-react";
import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { ChatHeader } from "~/components/chat/ChatHeader";
import { usePortalContainer } from "~/components/ui/portal-container";
import {
  useProject,
  useQuietThreadShell,
  useThreadStatus,
  useThreadVisibleTurnItems,
} from "~/state/entities";
import { textDirection } from "~/textDirection";
import { groupThreadColumnKey } from "./multiColumnGroupWorkspace.logic";
import { MULTI_COLUMN_CHAT_COLUMN_ID, multiColumnCardGridColumn } from "./multiColumnResize.logic";
import { MultiColumnThreadActionsPreview } from "./MultiColumnThreadHeader";
import { threadDragConversation } from "./threadDragConversation.logic";
import {
  placeThreadColumn,
  type ThreadDropSide,
  type ThreadDropWorkspace,
} from "./threadGroupDrop.logic";

import {
  cardBounds,
  COLUMN_LANDING_MS,
  COLUMN_PICKUP_MS,
  columnCardPosition,
  compactCardHeight,
  morphThreadCard,
  translate,
} from "./threadGroupCardMotion";

type Point = { x: number; y: number };
type Pickup = {
  action: "create" | "join" | "remove" | "reorder";
  ref: ScopedThreadRef;
  title: string;
  targetKey: string;
  side?: ThreadDropSide | undefined;
  groupId?: string | undefined;
  originalColumn?: DOMRect | undefined;
  sidebar?: HTMLElement | undefined;
};

function rowFor(key: string) {
  return document.querySelector<HTMLElement>(`[data-sidebar-row="${CSS.escape(key)}"]`);
}
function columnFor(key: string) {
  return document.querySelector<HTMLElement>(
    `[data-thread-group-target="${CSS.escape(key)}"]:not([hidden])`,
  );
}

// Search, filters and collapsed folders can hide the group's normal sidebar row.
function fallbackRow({ sidebar, groupId }: Pickup, point: Point) {
  if (!sidebar || !groupId) return null;
  const row = sidebar.querySelector<HTMLElement>(
    `[data-sidebar-section][data-multi-column-group="${CSS.escape(groupId)}"]`,
  );
  const anchor = row?.getBoundingClientRect();
  const bounds = sidebar.getBoundingClientRect();
  if (anchor?.height && anchor.top >= bounds.top && anchor.bottom + anchor.height <= bounds.bottom)
    return null;
  return {
    left: bounds.left + 8,
    width: bounds.width - 16,
    top: Math.max(bounds.top + 8, Math.min(point.y - 110, bounds.bottom - 48)),
  };
}

// Only a change of destination re-renders the grid. Pointer motion goes straight to the outer
// transform, independent of the inner surface's pickup and landing animations.
function makePreview(input: Pickup, pointer: Point) {
  const key = scopedThreadKey(input.ref);
  const fromColumn = input.action === "remove" || input.action === "reorder";
  const source = fromColumn ? columnFor(key) : rowFor(key);
  const origin = input.originalColumn ?? source?.getBoundingClientRect();
  const grip = fromColumn
    ? source?.querySelector("[data-multi-column-drag-handle]")?.getBoundingClientRect()
    : null;
  let card: HTMLElement | null = null;
  let slot: DOMRect | undefined;
  let initial: ThreadDropWorkspace | undefined;
  let released = false;
  let width = 0;
  let height = 0;
  let landing: Animation | undefined;

  const follow = (point: Point) => {
    pointer = point;
    if (!card || released || !width) return;
    const { x, y } = columnCardPosition(point, width, height, grip, origin);
    card.style.transform = translate(x, y);
  };

  const pickup = () => {
    const frame = fromColumn ? origin : slot;
    if (!card || !frame || released || width) return;
    width = fromColumn ? frame.width : frame.width * 0.7;
    height = compactCardHeight(frame.width);
    follow(pointer);
    const rect = card.getBoundingClientRect();
    const target = new DOMRect(rect.x, rect.y, width, height);
    card.style.visibility = "visible";
    morphThreadCard(card, origin ?? target, target, { width, height }, COLUMN_PICKUP_MS);
  };

  const current = (): boolean => usePreview.getState()?.follow === follow;
  const clear = () => {
    if (current()) usePreview.setState(null, true);
  };
  const land = (rect: DOMRect | undefined) => {
    if (!card || !rect || !width || !rect.width || !rect.height) return;
    landing = morphThreadCard(
      card,
      cardBounds(card),
      rect,
      { width, height },
      fromColumn ? COLUMN_LANDING_MS : 240,
    );
  };

  const preview = {
    ...input,
    detailsOpen:
      fromColumn && !!source?.querySelector("[data-thread-panel-toggle] [aria-pressed=true]"),
    revealing: false,
    fallback: fallbackRow(input, pointer),
    columnId: groupThreadColumnKey(input.ref),
    follow,
    retarget: (next: Pickup, point: Point) => {
      if (fromColumn) slot = undefined;
      usePreview.setState({
        action: next.action,
        targetKey: next.targetKey,
        side: next.side,
        sidebar: next.sidebar,
        fallback: fallbackRow(next, point),
      });
      follow(point);
    },
    attach: (el: HTMLDivElement | null) => {
      card = el;
      pickup();
    },
    reserve: (el: HTMLDivElement | null) => {
      if (!el || released) return;
      slot = el.getBoundingClientRect();
      pickup();
    },
    place: (bounds: DOMRect, workspace?: ThreadDropWorkspace) => {
      if (released) return;
      slot = bounds;
      initial = workspace;
      pickup();
    },
    cancel: (returnToOrigin: boolean) => {
      if (released) return;
      released = true;
      if (returnToOrigin) land(origin);
      if (landing) landing.onfinish = clear;
      else clear();
    },
    release: (groupId: string) => {
      released = true;
      if (input.groupId !== groupId) usePreview.setState({ groupId });
      const reordering = usePreview.getState()?.action === "reorder";
      land(reordering ? columnFor(key)?.getBoundingClientRect() : slot);
      const finish = (saved: boolean) => {
        if (!current()) return;
        if (!saved) land(origin);
        requestAnimationFrame(() => {
          if (!current()) return;
          const fade = () => {
            if (!current() || !card) return clear();
            if (reordering) usePreview.setState({ revealing: true });
            card.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: 100,
              fill: "forwards",
            }).onfinish = clear;
          };
          if (landing?.playState === "running") landing.onfinish = fade;
          else fade();
        });
      };
      return { initial, finish };
    },
    isReleased: () => released,
  };
  return preview;
}

type Preview = ReturnType<typeof makePreview>;
const usePreview = create<Preview | null>(() => null);

export function moveGroupPreview(input: Pickup, point: Point) {
  const active = usePreview.getState();
  if (
    active &&
    !active.isReleased() &&
    active.columnId === groupThreadColumnKey(input.ref) &&
    active.groupId === input.groupId
  ) {
    if (
      active.action !== input.action ||
      active.targetKey !== input.targetKey ||
      active.side !== input.side
    ) {
      active.retarget(input, point);
      return;
    }
    active.follow(point);
    return;
  }
  usePreview.setState(makePreview(input, point), true);
}

export function cancelGroupPreview(returnToOrigin = false) {
  usePreview.getState()?.cancel(returnToOrigin);
}

export function releaseGroupPreview(groupId: string) {
  const active = usePreview.getState();
  if (active && !active.isReleased()) return active.release(groupId);
  return undefined;
}

export function useRemovingColumn(groupId: string) {
  return usePreview((p) => (p?.action === "remove" && p.groupId === groupId ? p.columnId : null));
}

export function useColumnDropLayout(
  scope: string | null,
  groupId: string | undefined,
  ids: readonly string[],
) {
  const reserved = usePreview((p) =>
    p &&
    p.action !== "remove" &&
    (p.targetKey === scope || (groupId && p.groupId === groupId)) &&
    (p.action === "reorder" ? ids.includes(p.columnId) : !ids.includes(p.columnId))
      ? p
      : null,
  );
  const target = groupId && reserved?.side ? parseScopedThreadKey(reserved.targetKey) : null;
  const columnIds = reserved?.side
    ? placeThreadColumn(
        ids,
        reserved.columnId,
        target ? groupThreadColumnKey(target) : MULTI_COLUMN_CHAT_COLUMN_ID,
        reserved.side,
      )
    : ids;
  return { reserved, columnIds };
}

export type ColumnSlot = Pick<Preview, "action" | "columnId" | "targetKey" | "originalColumn"> &
  Partial<Pick<Preview, "place" | "isReleased">>;

export function ReservedColumn({ preview, ids }: { preview: ColumnSlot; ids: readonly string[] }) {
  const moving = preview.action === "reorder";
  if (moving && preview.isReleased?.()) return null;
  const from = ids.indexOf(preview.columnId);
  const index = moving ? ids.indexOf(preview.targetKey) : from;
  return (
    <div
      aria-hidden="true"
      data-thread-group-drop={preview.action}
      data-thread-group-slot={preview.targetKey}
      style={{
        gridRow: 2,
        gridColumn: multiColumnCardGridColumn(index),
        ...(moving &&
          from !== index && {
            width: preview.originalColumn?.width,
            justifySelf: index < from ? "start" : "end",
          }),
      }}
      className="pointer-events-none min-h-0 min-w-0 rounded-xl border border-dashed border-border"
    />
  );
}

export function useSidebarGroupDropSlot(
  groupId: string,
  members: readonly { environmentId: string; id: string }[],
) {
  const preview = usePreview((p) => (p?.action === "remove" && p.groupId === groupId ? p : null));
  if (
    !preview ||
    preview.fallback ||
    !members.some(
      (m) => m.environmentId === preview.ref.environmentId && m.id === preview.ref.threadId,
    )
  )
    return null;
  const { reserve } = preview;
  return (
    <div
      ref={reserve}
      aria-hidden="true"
      data-thread-group-drop="remove"
      className="pointer-events-none absolute inset-x-0 top-full mt-1 h-9 rounded-md border border-dashed border-ring/55"
    />
  );
}

// The inert preview keeps the column's controls in place without registering another drag handle.
function DragHeader({ preview }: { preview: Preview }) {
  const threadRef = preview.ref;
  const thread = useQuietThreadShell(threadRef);
  const project = useProject(thread && scopeProjectRef(thread.environmentId, thread.projectId));
  return (
    <div className="@container/drag-header mx-px mt-px flex h-9.5 shrink-0 items-center gap-1.5 px-2.5">
      <span className="grid size-6 shrink-0 place-items-center text-muted-foreground/35">
        <GripVerticalIcon className="size-3.5" />
      </span>
      <ChatHeader
        groupCard
        rightPanelOpen
        isServerThread
        activeThreadEnvironmentId={threadRef.environmentId}
        activeThreadId={threadRef.threadId}
        activeThreadTitle={thread?.title ?? preview.title}
        activeThreadLinkOrigin={thread?.linkOrigin?.label}
        activeProject={project}
        originTitle={null}
        originDescription={null}
        onOpenOrigin={() => undefined}
      />
      <div
        className={preview.originalColumn ? "contents" : "contents @max-[22rem]/drag-header:hidden"}
      >
        <MultiColumnThreadActionsPreview detailsOpen={preview.detailsOpen} />
      </div>
    </div>
  );
}

// Only the lifted card reads the thread detail. Pointer moves never rebuild this preview.
function DragConversation({ threadRef }: { threadRef: ScopedThreadRef }) {
  const rows = useThreadVisibleTurnItems(threadRef);
  const status = useThreadStatus(threadRef);
  const { userText, assistantText } = threadDragConversation(rows);
  if (!userText && !assistantText) {
    if (status !== "empty" && status !== "synchronizing") return null;
    return (
      <>
        <div className="h-9 w-3/5 self-end rounded-2xl bg-message" />
        <div className="h-2 w-4/5 rounded-full bg-foreground/8" />
        <div className="h-2 w-1/2 rounded-full bg-foreground/8" />
      </>
    );
  }
  return (
    <>
      {userText && (
        <div className="max-w-4/5 shrink-0 self-end rounded-2xl bg-message px-3.5 py-2 text-message-foreground">
          <div dir={textDirection(userText)} className="line-clamp-2">
            {userText}
          </div>
        </div>
      )}
      {assistantText && (
        <div dir={textDirection(assistantText)} className="line-clamp-4 shrink-0">
          {assistantText}
        </div>
      )}
    </>
  );
}

function ConversationCard({ preview }: { preview: Preview }) {
  const { attach, ref } = preview;
  return (
    <div
      ref={attach}
      inert
      aria-hidden="true"
      data-thread-group-drag-card=""
      className="pointer-events-none invisible fixed top-0 left-0 z-[100] text-foreground"
    >
      <div
        data-drag-surface=""
        className="absolute inset-0 origin-top-left rounded-xl border border-border/60 bg-background shadow-xl"
      />
      <div data-drag-content="" className="absolute top-0 left-0 flex flex-col text-sm">
        <DragHeader preview={preview} />
        <div className="flex min-h-0 flex-col gap-4 overflow-hidden px-5 pt-3 pb-4 leading-5 wrap-anywhere mask-b-from-90%">
          <DragConversation threadRef={ref} />
        </div>
      </div>
    </div>
  );
}

export function ThreadGroupDragLayer() {
  const preview = usePreview();
  const portal = usePortalContainer();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leave the original row or column mounted while the card travels
  useLayoutEffect(() => {
    if (!preview || preview.revealing || preview.action === "remove") return;
    const key = scopedThreadKey(preview.ref);
    const source = preview.action === "reorder" ? columnFor(key) : rowFor(key);
    if (!source) return;
    const visibility = source.style.visibility;
    source.style.visibility = "hidden";
    return () => {
      source.style.visibility = visibility;
    };
  }, [preview]);
  if (!preview) return null;
  const { reserve, fallback } = preview;
  return createPortal(
    <>
      {/* Keep the sidebar itself hittable without opening hover cards on the rows below. */}
      {preview.sidebar &&
        createPortal(
          <div
            aria-hidden="true"
            className="absolute inset-0 z-50 cursor-grabbing [-webkit-app-region:no-drag]"
          />,
          preview.sidebar,
        )}
      {fallback && (
        <div
          ref={reserve}
          aria-hidden="true"
          data-thread-group-drop="remove"
          className="pointer-events-none fixed z-[90] h-9 rounded-md border border-dashed border-ring/55"
          style={fallback}
        />
      )}
      <ConversationCard key={scopedThreadKey(preview.ref)} preview={preview} />
    </>,
    portal ?? document.body,
  );
}

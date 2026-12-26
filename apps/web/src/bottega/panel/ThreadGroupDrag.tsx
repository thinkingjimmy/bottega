/**
 * [INPUT]: Pointer positions, conversation and tool columns, group actions and live thread permissions.
 * [OUTPUT]: Sidebar drops on the nearest side of a conversation and live slides across dividers.
 * [POS]: Connects sidebar dragging to the multi-column workspace without taking composer drops.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useSensor, useSensors, type DragStartEvent } from "@dnd-kit/core";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadGroupName } from "@t3tools/client-runtime/state/thread-groups";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import {
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag,
} from "~/components/chat/threadContextDrag";
import { SidebarPointerSensor } from "~/components/Sidebar.pointer";
import type { useSetThreadGroups } from "~/components/ThreadGroupDialog";
import { useStableCallback } from "~/hooks/useStableCallback";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readEnvironmentThreadGroupsEnabled, readThreadShell } from "~/state/entities";
import { readEnvironmentScope } from "~/state/session";
import { environmentThreadShells } from "~/state/threads";
import { waitForAtomValue } from "~/state/waitForAtomValue";
import { isThreadPoppedOut } from "~/threadPopoutStore";

import {
  getMultiColumnGroupLayoutSnapshot,
  parseGroupThreadColumnKey,
  setMultiColumnGroupLayout,
} from "./multiColumnGroupWorkspace.logic";
import {
  getMultiColumnWeightsSnapshot,
  MULTI_COLUMN_CHAT_COLUMN_ID,
} from "./multiColumnResize.logic";
import { liftToolColumn } from "./multiColumnToolDrag";
import { createColumnSlide } from "./threadGroupCardMotion";
import {
  applyThreadGroupDrop,
  canGroupThreads,
  layoutAfterGroupDrop,
  planThreadColumnDrag,
  type ThreadDropSide,
} from "./threadGroupDrop.logic";
import {
  cancelGroupPreview,
  type ColumnSlot,
  moveGroupPreview,
  releaseGroupPreview,
  ThreadGroupDragLayer,
} from "./ThreadGroupDragPreview";
import type { useGroupWorkspaceActions } from "./useGroupWorkspaceActions";

type Point = { x: number; y: number };

function containsPoint(bounds: DOMRect, point: Point) {
  return (
    point.x >= bounds.left &&
    point.x <= bounds.right &&
    point.y >= bounds.top &&
    point.y <= bounds.bottom
  );
}

function editableThread(ref: ScopedThreadRef) {
  if (
    !readEnvironmentThreadGroupsEnabled(ref.environmentId) ||
    !readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope) ||
    isThreadPoppedOut(ref)
  )
    return null;
  return readThreadShell(ref);
}

// Save the hit areas of every visible conversation before the slot shrinks the grid.
function conversationTargets(element: HTMLElement) {
  const canvas = element.closest("[data-multi-column-canvas]");
  return Array.from(
    canvas?.querySelectorAll<HTMLElement>("[data-thread-group-target]") ?? [],
    (target) => {
      const composer = target.querySelector<HTMLElement>("[data-thread-context-drop]");
      return {
        target,
        bounds: target.getBoundingClientRect(),
        composer: composer && { node: composer, bounds: composer.getBoundingClientRect() },
      };
    },
  ).filter(
    ({ target, bounds }) =>
      bounds.width > 0 &&
      bounds.height > 0 &&
      target.closest("[data-multi-column-canvas]") === canvas,
  );
}

type GroupTargets = ReturnType<typeof conversationTargets>;

function groupDestination(
  point: Point,
  refs: readonly ScopedThreadRef[],
  original: GroupTargets | null,
) {
  const sourceRef = refs[0];
  if (!sourceRef || refs.length !== 1 || isHidden("thread-groups")) return null;
  // A composer inside the column still accepts a conversation as context.
  const hit = document.elementFromPoint(point.x, point.y);
  if (!hit) return null;
  const liveComposer = hit.closest<HTMLElement>("[data-thread-context-drop]");
  if (liveComposer) return { composer: liveComposer };
  // Use the original midpoint even when a new slot or another card slides under the pointer.
  const hovered = original?.find(
    ({ bounds, target }) =>
      containsPoint(bounds, point) && target.closest("[data-multi-column-canvas]")?.contains(hit),
  );
  // Opening a slot on the left can push the intended composer entirely out of reach.
  const composer = hovered?.composer;
  if (composer?.node.isConnected && containsPoint(composer.bounds, point)) {
    return { composer: composer.node };
  }
  const element =
    hovered?.target ??
    (hit.matches("[data-multi-column-canvas]")
      ? hit.querySelector<HTMLElement>("[data-thread-group-slot]")
      : hit.closest<HTMLElement>("[data-thread-group-target], [data-thread-group-slot]"));
  const key = element?.dataset.threadGroupTarget ?? element?.dataset.threadGroupSlot;
  if (!element || !key) return null;
  const targetRef = parseScopedThreadKey(key);
  if (!targetRef) return null;
  const source = editableThread(sourceRef);
  const target = editableThread(targetRef);
  if (!source || !target || !canGroupThreads(source, target)) return null;
  const bounds =
    hovered?.bounds ??
    original?.find(({ target }) => target.dataset.threadGroupTarget === key)?.bounds ??
    element.getBoundingClientRect();
  const side: ThreadDropSide = point.x > bounds.left + bounds.width / 2 ? "right" : "left";
  const pickup = {
    action: target.group ? "join" : "create",
    ref: sourceRef,
    targetKey: key,
    groupId: target.group?.id,
    side,
  } as const;
  return { element, source, target, targetRef, pickup };
}

export function useSidebarThreadDrag(setGroups: ReturnType<typeof useSetThreadGroups>) {
  const gt = useGT();
  const original = useRef<GroupTargets | null>(null);
  const move = useStableCallback(
    (
      point: Point,
      label: { title: string; count: number },
      refs: readonly ScopedThreadRef[] = [],
    ) => {
      const destination = groupDestination(point, refs, original.current);
      if (!destination || destination.composer) {
        if (!destination) original.current = null;
        cancelGroupPreview();
        moveThreadContextDrag(point, label, destination?.composer);
        return;
      }
      if (!original.current) original.current = conversationTargets(destination.element);
      endThreadContextDrag();
      moveGroupPreview({ ...destination.pickup, title: label.title }, point);
    },
  );
  const end = useStableCallback(() => {
    original.current = null;
    cancelGroupPreview(true);
    endThreadContextDrag();
  });
  const drop = useStableCallback(async (point: Point, refs: readonly ScopedThreadRef[]) => {
    const destination = groupDestination(point, refs, original.current);
    if (!destination || destination.composer) {
      dropThreadContext(point, refs, destination?.composer);
      return;
    }
    const { element, source, target, targetRef, pickup } = destination;
    const { ref: sourceRef, side } = pickup;
    // The release can cross the midpoint before the last pointer move has painted.
    flushSync(() => moveGroupPreview({ ...pickup, title: source.title }, point));
    const canvas = element.closest<HTMLElement>("[data-multi-column-canvas]");
    const initial =
      !target.group && canvas
        ? {
            ids: canvasColumns(canvas).map(({ id }) => id),
            weights: getMultiColumnWeightsSnapshot(pickup.targetKey),
          }
        : undefined;
    // The dragged row disappears on success. Keep keyboard focus out of unrelated sidebar rows.
    canvas
      ?.querySelector<HTMLElement>(
        `[data-thread-group-target="${CSS.escape(pickup.targetKey)}"] [data-workspace-focus-default]`,
      )
      ?.focus({ preventScroll: true, focusVisible: false });
    const group = target.group ?? {
      id: randomUUID(),
      name: threadGroupName(target.title) ?? gt`Thread`,
    };
    const finish = releaseGroupPreview(group.id);
    if (!(await applyThreadGroupDrop(source, target, group, setGroups))) {
      finish?.(false);
      return;
    }
    // The command can finish before its shell update, especially across machines. Until the
    // source is listed the workspace would immediately discard its new column.
    const joined = await waitForAtomValue({
      registry: appAtomRegistry,
      atom: environmentThreadShells.threadShellAtom(sourceRef),
      predicate: (thread) => thread?.group?.id === group.id,
      timeoutMs: 5000,
    });
    finish?.(joined);
    if (!joined) return;
    const layout = target.group ? getMultiColumnGroupLayoutSnapshot(group.id) : null;
    setMultiColumnGroupLayout(
      group.id,
      layoutAfterGroupDrop(layout, targetRef, sourceRef, side, initial),
    );
  });
  return { move, end, drop, indicator: <ThreadGroupDragLayer /> };
}

function sidebarAt(point: Point) {
  return document
    .elementFromPoint(point.x, point.y)
    ?.closest<HTMLElement>(
      '[data-slot="sidebar"][data-side="left"][data-state="expanded"] [data-slot="sidebar-container"]',
    );
}

// The DOM preserves mounted conversations. Reordering only changes their visual order.
function canvasColumns(canvas: HTMLElement) {
  return Array.from(
    canvas.querySelectorAll<HTMLElement>(
      ":scope > [data-chat-column]:not([hidden]), [data-multi-column-card]",
    ),
    (node) => ({
      node,
      id: node.dataset.multiColumnCard ?? MULTI_COLUMN_CHAT_COLUMN_ID,
      rect: node.getBoundingClientRect(),
    }),
  )
    .filter(
      ({ node, rect }) => rect.width > 0 && node.closest("[data-multi-column-canvas]") === canvas,
    )
    .sort((a, b) => a.rect.left - b.rect.left);
}

// Hit-test the original tracks, including after a detour over the sidebar resizes the grid.
function pickColumn(event: Event, id: string) {
  const handle = event.target;
  const ref = parseGroupThreadColumnKey(id);
  const source =
    handle instanceof Element ? handle.closest<HTMLElement>("[data-multi-column-card]") : null;
  const canvas = source?.closest<HTMLElement>("[data-multi-column-canvas]");
  if (!source || !canvas) return null;
  const columns = canvasColumns(canvas);
  const from = columns.findIndex(({ node }) => node === source);
  if (from < 0) return null;
  // A guest page can otherwise take the pointer before it crosses the divider.
  const pointer = event instanceof PointerEvent && event.isTrusted ? event.pointerId : null;
  if (pointer !== null) canvas.setPointerCapture(pointer);
  const origin = columns[from]!.rect;
  const plan = planThreadColumnDrag(
    columns.map(({ rect }) => rect),
    from,
  );
  const slides = plan.dividers.map(({ neighbor, distance }) =>
    createColumnSlide(columns[neighbor]!.node, distance),
  );
  let over = from;
  const setTarget = (next: number) => {
    if (next !== over) {
      const start = Math.min(from, next);
      const end = Math.max(from, next);
      slides.forEach((slide, index) => slide.move(index >= start && index < end));
      over = next;
    }
    return columns[over]!.id;
  };
  return {
    ref,
    id,
    origin,
    tool: ref ? null : liftToolColumn(source, origin),
    releasePointer() {
      if (pointer !== null && canvas.hasPointerCapture(pointer))
        canvas.releasePointerCapture(pointer);
    },
    target(point: Point | null) {
      // The sidebar hit area can overlap the first column. Keep its drop slot stable.
      if (!point || point.y < origin.top || point.y > origin.bottom) return setTarget(from);
      return setTarget(plan.target(point.x, over));
    },
    cancel() {
      setTarget(from);
    },
    settle() {
      for (const slide of slides) slide.commit();
    },
  };
}

export function useColumnDrag(
  reorder: (from: string, to: string) => void,
  actions?: ReturnType<typeof useGroupWorkspaceActions>,
) {
  const [toolSlot, setToolSlot] = useState<ColumnSlot | null>(null);
  const groupContext = actions?.groupContext;
  const sensor = useRef<SidebarPointerSensor | null>(null);
  const active = useRef<ReturnType<typeof pickColumn>>(null);
  const onDragStart = (event: DragStartEvent) => {
    active.current = pickColumn(event.activatorEvent, String(event.active.id));
  };
  const memberAt = (ref: ScopedThreadRef) => {
    if (!groupContext?.canEdit) return null;
    const member = editableThread(ref);
    return member?.group?.id === groupContext.group.id ? member : null;
  };
  const onMove = useStableCallback((point: Point) => {
    const sidebar = sidebarAt(point);
    const column = active.current;
    if (!column) return !!sidebar;
    const targetKey = column.target(sidebar ? null : point);
    if (column.tool) {
      column.tool.follow(point);
      if (toolSlot?.targetKey !== targetKey) {
        setToolSlot({
          action: "reorder",
          columnId: column.id,
          targetKey,
          originalColumn: column.origin,
        });
      }
      return true;
    }
    if (!column.ref || !groupContext) return true;
    const removing = sidebar && memberAt(column.ref);
    moveGroupPreview(
      {
        action: removing ? "remove" : "reorder",
        ref: column.ref,
        title: readThreadShell(column.ref)?.title ?? "",
        targetKey,
        groupId: groupContext.group.id,
        originalColumn: column.origin,
        sidebar: removing ? sidebar : undefined,
      },
      point,
    );
    // Keep dnd-kit from applying a second displacement to the live column.
    return true;
  });
  const onDrop = useStableCallback((point: Point) => {
    const column = active.current;
    const sidebar = sidebarAt(point);
    if (!column) return !!sidebar;
    column.releasePointer();
    const target = column.target(sidebar ? null : point);
    if (column.tool) {
      column.tool.land(() => {
        flushSync(() => {
          setToolSlot(null);
          if (target !== column.id) reorder(column.id, target);
        });
        column.settle();
      });
      active.current = null;
    } else if (sidebar && column.ref && actions && memberAt(column.ref)) {
      flushSync(() => onMove(point));
      const finish = releaseGroupPreview(actions.groupContext.group.id);
      void actions.removeCardThreadFromGroup(column.ref).then(finish);
    } else if (groupContext && target !== column.id) {
      // Read final positions before paint, including unequal tracks and tool columns.
      flushSync(() => {
        onMove(point);
        reorder(column.id, target);
      });
      column.settle();
      active.current = null;
      releaseGroupPreview(groupContext.group.id)?.(true);
    }
    return true;
  });
  const sensors = useSensors(
    useSensor(SidebarPointerSensor, {
      distance: 6,
      commitReleasePosition: true,
      onAttach: (current) => {
        sensor.current = current;
      },
      onFinish: () => {
        const column = active.current;
        column?.releasePointer();
        column?.cancel();
        if (column?.tool) {
          setToolSlot(null);
          column.tool.land();
        } else if (column?.ref) {
          cancelGroupPreview(true);
        }
        sensor.current = null;
        active.current = null;
      },
      onMove,
      onDrop,
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remove document listeners if navigation unmounts the grid during a drag
  useLayoutEffect(() => () => sensor.current?.cancel(), []);
  return { sensors, onDragStart, toolSlot };
}

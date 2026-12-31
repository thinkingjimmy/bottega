/**
 * [INPUT]: Conversation and tool cards, individual and grouped shelf targets and the grid's before/after geometry.
 * [OUTPUT]: Card flights, staggered grid timing and cleanup for interrupted shelf changes.
 * [POS]: Shared shelf motion inside single-thread and grouped multi-column workspaces.
 * [PROTOCOL]: Update this header when making changes.
 */
import { animateShelfWebviews } from "./browserSurfaceShelfMotion";
import {
  MULTI_COLUMN_TRANSITION_EASING,
  type MultiColumnExitGhost,
  type MultiColumnLayoutTransitionPlan,
} from "./multiColumnMotion.logic";

export const SHELF_FLIGHT_CLASS =
  "data-shelf-flight:pointer-events-none data-shelf-flight:absolute data-shelf-flight:z-40 data-shelf-flight:origin-center data-shelf-flight:shadow-xl! data-shelf-flight:[grid-area:auto]!";
export const SHELF_FLIGHT_ID = "multi-column-shelf";

interface ShelfTarget {
  readonly chip: HTMLElement;
  readonly rect: DOMRect;
  readonly rail: HTMLElement | null;
  readonly railScrollLeft: number;
}

const pendingRestores = new WeakMap<HTMLElement, { id: string; target: ShelfTarget }>();
const runningShelfColumns = new WeakMap<HTMLElement, readonly string[]>();

/** Each background column minimizes to the same fixed trigger, even when its menu is closed. */
export function setRunningShelfColumns(trigger: HTMLElement, ids: readonly string[]): void {
  runningShelfColumns.set(trigger, ids);
}

function shelfColumnId(chip: HTMLElement) {
  return chip.dataset.multiColumnMinimizedChip ?? chip.dataset.multiColumnGroupChipThread;
}

// A status change can replace a chip with the running menu or vice versa without a grid
// transition. Capture the clicked column's current origin before the rail can reflow.
export function recordShelfChipRestoreRect(chip: HTMLElement | null, columnId?: string): void {
  if (!chip) return;
  const canvas = chip.closest<HTMLElement>("[data-multi-column-canvas]");
  const id = columnId ?? shelfColumnId(chip);
  if (!canvas || !id) return;
  const rect = chip.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  pendingRestores.set(canvas, { id, target: { chip, rect, rail: null, railScrollLeft: 0 } });
}

export function measureColumnShelf(canvas: HTMLElement) {
  const targets = new Map<string, ShelfTarget>();
  for (const chip of canvas.querySelectorAll<HTMLElement>(
    "[data-multi-column-group-chip], [data-multi-column-minimized-chip], [data-multi-column-running-trigger]",
  )) {
    const rect = chip.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const id = shelfColumnId(chip);
    const rail = chip.closest<HTMLElement>("[data-multi-column-shelf-rail]");
    const target = { chip, rect, rail, railScrollLeft: rail?.scrollLeft ?? 0 };
    if (id) {
      targets.set(id, target);
    } else {
      for (const columnId of runningShelfColumns.get(chip) ?? []) targets.set(columnId, target);
    }
  }
  return targets;
}

export function animateColumnShelf(input: {
  canvas: HTMLElement;
  plan: MultiColumnLayoutTransitionPlan;
  previous: ReadonlyMap<string, ShelfTarget>;
  current: ReadonlyMap<string, ShelfTarget>;
  duration: number;
}) {
  const { canvas, plan, previous, current } = input;
  const animations: Animation[] = [];
  const releaseWebviews: Array<() => void> = [];
  const cards = new Map<string, HTMLElement>();
  const animatedChips = new Set<HTMLElement>();
  const restore = pendingRestores.get(canvas);
  pendingRestores.delete(canvas);
  const origin = (id: string) => (restore?.id === id ? restore.target : previous.get(id));
  const movingToShelf = plan.exitingGhosts.some(({ id }) => current.has(id));
  const movingFromShelf = plan.enteringCardIds.some((id) => origin(id) !== undefined);
  // A full column can travel the entire workspace. Lift first, fly, then close the gap
  // while the conversation is still in view. Respect the user's panel speed throughout.
  const duration = input.duration * (movingToShelf ? 1.6 : movingFromShelf ? 1.25 : 1);
  const delay = movingToShelf ? duration * 0.28 : 0;
  const travel = "cubic-bezier(0.32, 0.06, 0.26, 1)";
  const gridTiming: KeyframeAnimationOptions = {
    delay,
    duration: duration - delay,
    fill: "backwards",
    easing: movingToShelf || movingFromShelf ? travel : MULTI_COLUMN_TRANSITION_EASING,
  };

  function fly(id: string, target: ShelfTarget, exit?: MultiColumnExitGhost) {
    const card = canvas.querySelector<HTMLElement>(`[data-shelf-column="${CSS.escape(id)}"]`);
    if (!card || card.hidden !== Boolean(exit)) return;
    const bounds = canvas.getBoundingClientRect();
    const full = exit
      ? new DOMRect(bounds.left + exit.leftPx, bounds.top + exit.topPx, exit.widthPx, exit.heightPx)
      : card.getBoundingClientRect();
    if (!full.width || !full.height) return;
    cards.set(id, card);

    // Preserve the layout width so neither a transcript nor an embedded document reflows.
    card.dataset.shelfFlight = exit ? "hide" : "restore";
    if (exit) card.style.setProperty("display", "flex", "important");
    Object.assign(card.style, {
      left: `${full.left - bounds.left}px`,
      top: `${full.top - bounds.top}px`,
      width: `${full.width}px`,
      height: `${full.height}px`,
    });
    const { chip } = target;
    let rect = target.rect;
    if (!exit && target.rail?.isConnected) {
      const scrollDelta = target.rail.scrollLeft - target.railScrollLeft;
      if (scrollDelta !== 0) {
        rect = new DOMRect(rect.left - scrollDelta, rect.top, rect.width, rect.height);
      }
    }
    const scale = Math.min(rect.width / full.width, rect.height / full.height);
    const dx = rect.left - full.left + (rect.width - full.width) / 2;
    const dy = rect.top - full.top + (rect.height - full.height) / 2;
    const expanded = {
      transform: "translate3d(0, 0, 0) scale(1)",
      opacity: 1,
    };
    const compact = {
      transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`,
      opacity: 0,
    };
    const frames = exit
      ? [
          { ...expanded, easing: "cubic-bezier(0.25, 0.46, 0.45, 0.94)" },
          { transform: "translate3d(0, 0, 0) scale(0.8)", offset: 0.2, easing: travel },
          { opacity: 1, offset: 0.62 },
          compact,
        ]
      : [{ ...compact, easing: travel }, { opacity: 1, offset: 0.18 }, expanded];
    const timing: KeyframeAnimationOptions = { id: SHELF_FLIGHT_ID, duration, fill: "both" };
    releaseWebviews.push(animateShelfWebviews(card, full, frames, timing));
    animations.push(card.animate(frames, timing));
    if (exit && !animatedChips.has(chip)) {
      animatedChips.add(chip);
      const existing = [...previous.values()].some((old) => old.chip === chip);
      animations.push(
        chip.animate(
          existing
            ? [
                { scale: 1 },
                { scale: 1, offset: 0.62 },
                { scale: 1.06, offset: 0.82 },
                { scale: 1 },
              ]
            : [
                { opacity: 0, scale: 0.92 },
                { opacity: 0, offset: 0.62 },
                { opacity: 1, scale: 1 },
              ],
          { duration },
        ),
      );
    }
  }

  for (const exit of plan.exitingGhosts) {
    const target = current.get(exit.id);
    if (target) fly(exit.id, target, exit);
  }
  for (const id of plan.enteringCardIds) {
    const target = origin(id);
    if (target) fly(id, target);
  }
  return {
    cards,
    gridTiming,
    clear() {
      for (const animation of animations) animation.cancel();
      for (const card of cards.values()) {
        Object.assign(card.style, { left: "", top: "", width: "", height: "" });
        if (card.dataset.shelfFlight === "hide") card.style.removeProperty("display");
        delete card.dataset.shelfFlight;
      }
      for (const release of releaseWebviews) release();
    },
  };
}

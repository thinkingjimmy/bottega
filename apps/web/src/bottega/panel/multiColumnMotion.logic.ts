/**
 * [INPUT]: Previous and next Multi-column layout snapshots (thread/group key, card mode, shelf state, ordered column IDs, pixel widths/gutters, and container dimensions), plus motion settings.
 * [OUTPUT]: Pure CSS Grid pixel-track transition plans (preserving full container width for the top shelf, supporting peer main chat reordering/hiding and single-card maximize), entering card IDs, and positioned exit ghost descriptors.
 * [POS]: Pure motion planner for apps/web/src/bottega/panel/useMultiColumnTransition.ts so all geometry math is testable without a DOM.
 * [PROTOCOL]: Update this header when making changes.
 */

import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";

export const MULTI_COLUMN_TRANSITION_MS = 280;
export const MULTI_COLUMN_TRANSITION_EASING = "cubic-bezier(0.2, 0.9, 0.3, 1)";
export const MULTI_COLUMN_TOP_SHELF_HEIGHT =
  "max(2.75rem, calc(var(--workspace-controls-top) + var(--workspace-window-topbar-height) / 2 + 1.125rem))";

const MULTI_COLUMN_GUTTER_REM = 0.375;
const MULTI_COLUMN_IDLE_PADDING_TOP_REM = 0.25;
const DEFAULT_GUTTER_PX = 6;
const TRAILING_TRACK_EPSILON_PX = 0.5;

export interface MultiColumnLayoutSnapshot {
  readonly threadKey: string | null;
  readonly cardsActive: boolean;
  readonly shelfActive: boolean;
  readonly shelfHeightPx: number;
  readonly paddingTopPx: number;
  readonly paddingLeftPx: number;
  readonly paddingBottomPx: number;
  readonly containerWidthPx: number;
  readonly containerHeightPx: number;
  readonly columnIds: readonly string[];
  readonly columnWidthsPx: Readonly<Record<string, number>>;
  readonly gutterWidthsPx: readonly number[];
}

export interface MultiColumnExitGhost {
  readonly id: string;
  readonly leftPx: number;
  readonly topPx: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly kind: "minimize" | "close";
}

export interface MultiColumnLayoutTransitionPlan {
  readonly fromGridTemplateColumns: string;
  readonly toGridTemplateColumns: string;
  readonly fromGridTemplateRows: string;
  readonly toGridTemplateRows: string;
  readonly fromPaddingTop: string;
  readonly toPaddingTop: string;
  readonly shelfTransition: "enter" | "exit" | "none";
  readonly enteringCardIds: readonly string[];
  readonly exitingGhosts: readonly MultiColumnExitGhost[];
}

export function resolveMultiColumnTransitionDurationMs(input: {
  readonly prefersReducedMotion: boolean;
  readonly suppressed: boolean;
  readonly panelAnimationDurationMs: number;
}): number {
  if (input.prefersReducedMotion || input.suppressed) return 0;
  if (Number.isFinite(input.panelAnimationDurationMs) && input.panelAnimationDurationMs > 0) {
    return input.panelAnimationDurationMs;
  }
  return MULTI_COLUMN_TRANSITION_MS;
}

export function resolveRemLayoutMetrics(input: {
  readonly rootFontSizePx: number;
  readonly windowTopbarHeightPx: number;
}): {
  readonly gutterPx: number;
  readonly idlePaddingTopPx: number;
  readonly shelfHeightPx: number;
} {
  const root =
    Number.isFinite(input.rootFontSizePx) && input.rootFontSizePx > 0 ? input.rootFontSizePx : 16;
  const topbar =
    Number.isFinite(input.windowTopbarHeightPx) && input.windowTopbarHeightPx > 0
      ? input.windowTopbarHeightPx
      : 52;
  return {
    gutterPx: MULTI_COLUMN_GUTTER_REM * root,
    idlePaddingTopPx: MULTI_COLUMN_IDLE_PADDING_TOP_REM * root,
    shelfHeightPx: Math.max(2.75 * root, topbar / 2 + 1.125 * root),
  };
}

export function parseGridTrackPixels(computedTemplate: string): readonly number[] {
  const trimmed = computedTemplate.trim();
  if (trimmed.length === 0 || trimmed === "none") return [];
  const parts = trimmed.split(/\s+/);
  const values: number[] = [];
  for (const part of parts) {
    if (!part.endsWith("px")) return [];
    const parsed = Number.parseFloat(part);
    if (!Number.isFinite(parsed) || parsed < 0) return [];
    values.push(parsed);
  }
  return values;
}

export function computeColumnWidthsFromFractions(
  columnIds: readonly string[],
  fractions: readonly number[],
  containerWidthPx: number,
  gutterPx: number = DEFAULT_GUTTER_PX,
): {
  readonly columnWidthsPx: Record<string, number>;
  readonly gutterWidthsPx: readonly number[];
} {
  const count = columnIds.length;
  const columnWidthsPx: Record<string, number> = {};
  if (count === 0) return { columnWidthsPx, gutterWidthsPx: [] };
  const gutterCount = Math.max(0, count - 1);
  const gutterWidthsPx = Array.from({ length: gutterCount }, () => gutterPx);
  const cardsAreaPx = Math.max(0, containerWidthPx - gutterCount * gutterPx);
  for (let index = 0; index < count; index += 1) {
    const id = columnIds[index]!;
    const fraction = fractions[index] ?? 1 / count;
    columnWidthsPx[id] = Math.max(0, fraction * cardsAreaPx);
  }
  return { columnWidthsPx, gutterWidthsPx };
}

function formatPx(value: number): string {
  const clamped = Math.max(0, Number.isFinite(value) ? value : 0);
  return `${Number(clamped.toFixed(3))}px`;
}

function formatTrackList(
  columnWidthsPx: readonly number[],
  gutterWidthsPx: readonly number[],
  trailingTrackPx: number | null,
): string {
  const tracks: string[] = [];
  for (let index = 0; index < columnWidthsPx.length; index += 1) {
    if (index > 0) tracks.push(formatPx(gutterWidthsPx[index - 1] ?? 0));
    tracks.push(formatPx(columnWidthsPx[index] ?? 0));
  }
  if (trailingTrackPx !== null) {
    tracks.push(formatPx(trailingTrackPx));
  }
  return tracks.join(" ");
}

function hasSameColumnSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const leftSet = new Set(left);
  if (leftSet.size !== left.length) return false;
  return right.every((id) => leftSet.has(id));
}

export function planMultiColumnLayoutTransition(
  prev: MultiColumnLayoutSnapshot,
  next: MultiColumnLayoutSnapshot,
  minimizedCardIds: ReadonlySet<string>,
): MultiColumnLayoutTransitionPlan | null {
  if (!prev.cardsActive || !next.cardsActive) return null;
  if (prev.threadKey === null || prev.threadKey !== next.threadKey) return null;
  if (next.containerWidthPx <= 0 || !Number.isFinite(next.containerWidthPx)) return null;
  if (prev.columnIds.length === 0 || next.columnIds.length === 0) return null;

  const sameColumns = hasSameColumnSet(prev.columnIds, next.columnIds);
  const shelfChanged = prev.shelfActive !== next.shelfActive;
  // Skip pure reorders, focus changes, and manual column resizes.
  if (sameColumns && !shelfChanged) return null;

  const prevLeftById = new Map<string, number>();
  const prevRightById = new Map<string, number>();
  let cursor = 0;
  for (let index = 0; index < prev.columnIds.length; index += 1) {
    const id = prev.columnIds[index]!;
    const width = Math.max(0, prev.columnWidthsPx[id] ?? 0);
    prevLeftById.set(id, cursor);
    prevRightById.set(id, cursor + width);
    if (index < prev.columnIds.length - 1) {
      cursor += width + Math.max(0, prev.gutterWidthsPx[index] ?? 0);
    }
  }

  const nextCount = next.columnIds.length;
  const nextGutterCount = Math.max(0, nextCount - 1);
  const endColumnWidthsPx = next.columnIds.map((id) => Math.max(0, next.columnWidthsPx[id] ?? 0));
  const endGutterWidthsPx = Array.from({ length: nextGutterCount }, (_, index) =>
    Math.max(0, next.gutterWidthsPx[index] ?? 0),
  );

  const startColumnWidthsPx = new Array<number>(nextCount).fill(0);
  const startGutterWidthsPx = new Array<number>(nextGutterCount).fill(0);
  const survivingIndices: number[] = [];
  const enteringCardIds: string[] = [];

  for (let index = 0; index < nextCount; index += 1) {
    const id = next.columnIds[index]!;
    if (prevLeftById.has(id)) {
      startColumnWidthsPx[index] = Math.max(0, prev.columnWidthsPx[id] ?? 0);
      survivingIndices.push(index);
    } else {
      startColumnWidthsPx[index] = 0;
      if (id !== MULTI_COLUMN_CHAT_COLUMN_ID) enteringCardIds.push(id);
    }
  }

  for (let position = 0; position < survivingIndices.length - 1; position += 1) {
    const leftIndex = survivingIndices[position]!;
    const rightIndex = survivingIndices[position + 1]!;
    const leftId = next.columnIds[leftIndex]!;
    const rightId = next.columnIds[rightIndex]!;
    const prevSpan = (prevLeftById.get(rightId) ?? 0) - (prevRightById.get(leftId) ?? 0);
    const span = Math.max(0, prevSpan);
    const gutterSlots = rightIndex - leftIndex;
    const perGutter = gutterSlots > 0 ? span / gutterSlots : 0;
    for (let gap = leftIndex; gap < rightIndex; gap += 1) {
      startGutterWidthsPx[gap] = perGutter;
    }
  }

  // Keep the explicit grid width pinned to the full container width at every frame so
  // col-span-full children (such as MultiColumnTopShelf) never shrink when rightmost cards close.
  const startTotalPx =
    startColumnWidthsPx.reduce((sum, width) => sum + width, 0) +
    startGutterWidthsPx.reduce((sum, gutter) => sum + gutter, 0);
  const trailingStartPx = Math.max(0, next.containerWidthPx - startTotalPx);
  const needsTrailingTrack = trailingStartPx > TRAILING_TRACK_EPSILON_PX;

  const nextIdSet = new Set(next.columnIds);
  const ghostTopPx = Math.max(0, prev.paddingTopPx + prev.shelfHeightPx);
  const ghostHeightPx = Math.max(0, prev.containerHeightPx - ghostTopPx - prev.paddingBottomPx);
  const exitingGhosts: MultiColumnExitGhost[] = [];
  for (let index = 0; index < prev.columnIds.length; index += 1) {
    const id = prev.columnIds[index]!;
    if (nextIdSet.has(id)) continue;
    const widthPx = Math.max(0, prev.columnWidthsPx[id] ?? 0);
    const leftPx = Math.max(0, prev.paddingLeftPx + (prevLeftById.get(id) ?? 0));
    if (widthPx > 0 && ghostHeightPx > 0) {
      exitingGhosts.push({
        id,
        leftPx,
        topPx: ghostTopPx,
        widthPx,
        heightPx: ghostHeightPx,
        kind: minimizedCardIds.has(id) ? "minimize" : "close",
      });
    }
  }

  const shelfTransition: "enter" | "exit" | "none" =
    !prev.shelfActive && next.shelfActive
      ? "enter"
      : prev.shelfActive && !next.shelfActive
        ? "exit"
        : "none";

  return {
    fromGridTemplateColumns: formatTrackList(
      startColumnWidthsPx,
      startGutterWidthsPx,
      needsTrailingTrack ? trailingStartPx : null,
    ),
    toGridTemplateColumns: formatTrackList(
      endColumnWidthsPx,
      endGutterWidthsPx,
      needsTrailingTrack ? 0 : null,
    ),
    fromGridTemplateRows: `${formatPx(prev.shelfHeightPx)} minmax(0, 1fr)`,
    toGridTemplateRows: `${formatPx(next.shelfHeightPx)} minmax(0, 1fr)`,
    fromPaddingTop: formatPx(prev.paddingTopPx),
    toPaddingTop: formatPx(next.paddingTopPx),
    shelfTransition,
    enteringCardIds,
    exitingGhosts,
  };
}

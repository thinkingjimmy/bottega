/**
 * [INPUT]: Ordered visible column IDs, persisted per-thread or group column weights, drag deltas, and container dimensions.
 * [OUTPUT]: Proportional column fractions, adjacent-pair resize clamping, weight key remapping, CSS Grid template/track helpers, and a bounded localStorage-backed column weights store.
 * [POS]: Pure layout math and lightweight persistence for dragging gaps between Labs Multi-column cards.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";

export const MULTI_COLUMN_CHAT_COLUMN_ID = "chat";
const MULTI_COLUMN_GUTTER_PX = 6;
const MULTI_COLUMN_GUTTER_CSS = "0.375rem";
const MULTI_COLUMN_MIN_WIDTH_PX = 240;
export const MULTI_COLUMN_KEYBOARD_STEP_PX = 32;

// Always keyed per thread; `settings.sharedPanelWidth` applies only to the standard single-column ChatRightPanel.
const STORAGE_KEY = "bottega.multiColumnColumnWeights";
const MAX_STORED_THREADS = 40;
const MAX_STORED_COLUMNS_PER_THREAD = 24;
const EMPTY_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({});

const ColumnWeightsMapSchema = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.Finite),
);

type WeightsByThreadKey = Record<string, Readonly<Record<string, number>>>;

let loaded = false;
let weightsByThread: WeightsByThreadKey = {};
const listeners = new Set<() => void>();

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  if (typeof window === "undefined") return;
  try {
    const stored = getLocalStorageItem(STORAGE_KEY, ColumnWeightsMapSchema);
    if (stored) {
      weightsByThread = { ...stored };
    }
  } catch {
    weightsByThread = {};
  }
}

function persistWeights(): void {
  if (typeof window === "undefined") return;
  try {
    setLocalStorageItem(STORAGE_KEY, weightsByThread, ColumnWeightsMapSchema);
  } catch {
    // Keep session resizing working when browser storage is unavailable.
  }
}

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

export function subscribeMultiColumnWeights(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMultiColumnWeightsSnapshot(
  threadKey: string | null,
): Readonly<Record<string, number>> {
  if (threadKey === null) return EMPTY_WEIGHTS;
  ensureLoaded();
  return weightsByThread[threadKey] ?? EMPTY_WEIGHTS;
}

export function setMultiColumnWeights(
  threadKey: string,
  nextWeights: Readonly<Record<string, number>>,
  retainColumnIds?: readonly string[],
): void {
  ensureLoaded();
  const retainSet = retainColumnIds ? new Set(retainColumnIds) : null;
  const merged: Record<string, number> = {};
  const existing = weightsByThread[threadKey];
  if (existing) {
    for (const [id, weight] of Object.entries(existing)) {
      if (retainSet === null || retainSet.has(id)) {
        merged[id] = weight;
      }
    }
  }
  for (const [id, weight] of Object.entries(nextWeights)) {
    if (Number.isFinite(weight) && weight > 0 && (retainSet === null || retainSet.has(id))) {
      // Refresh insertion order so recently resized columns survive per-thread eviction.
      delete merged[id];
      merged[id] = Number(weight.toFixed(6));
    }
  }
  const columnKeys = Object.keys(merged);
  while (columnKeys.length > MAX_STORED_COLUMNS_PER_THREAD) {
    const oldestColumn = columnKeys.shift();
    if (oldestColumn !== undefined) delete merged[oldestColumn];
  }
  const nextByThread: WeightsByThreadKey = { ...weightsByThread };
  delete nextByThread[threadKey];
  if (Object.keys(merged).length > 0) {
    nextByThread[threadKey] = merged;
  }
  const keys = Object.keys(nextByThread);
  while (keys.length > MAX_STORED_THREADS) {
    const oldest = keys.shift();
    if (oldest !== undefined) delete nextByThread[oldest];
  }
  weightsByThread = nextByThread;
  persistWeights();
  notifyListeners();
}

export function resetMultiColumnWeights(threadKey: string, columnIds?: readonly string[]): void {
  ensureLoaded();
  const existing = weightsByThread[threadKey];
  if (!existing) return;
  if (!columnIds) {
    const nextByThread: WeightsByThreadKey = { ...weightsByThread };
    delete nextByThread[threadKey];
    weightsByThread = nextByThread;
  } else {
    const remaining: Record<string, number> = { ...existing };
    for (const id of columnIds) delete remaining[id];
    const nextByThread: WeightsByThreadKey = { ...weightsByThread };
    if (Object.keys(remaining).length === 0) delete nextByThread[threadKey];
    else nextByThread[threadKey] = remaining;
    weightsByThread = nextByThread;
  }
  persistWeights();
  notifyListeners();
}

export function __resetMultiColumnWeightsStoreForTests(): void {
  loaded = true;
  weightsByThread = {};
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }
  notifyListeners();
}

export function resolveMultiColumnFractions(
  columnIds: readonly string[],
  weightsById: Readonly<Record<string, number>>,
): readonly number[] {
  if (columnIds.length === 0) return [];
  if (columnIds.length === 1) return [1];
  const raw = columnIds.map((id) => {
    const candidate = weightsById[id];
    return typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0
      ? candidate
      : 1;
  });
  const total = raw.reduce((sum, value) => sum + value, 0);
  if (total <= 0 || !Number.isFinite(total)) {
    return columnIds.map(() => 1 / columnIds.length);
  }
  return raw.map((value) => value / total);
}

export function computeMultiColumnContentWidth(
  container: {
    readonly clientWidth: number;
    readonly paddingLeft: number;
    readonly paddingRight: number;
  },
  columnCount: number,
): number {
  const gutterTotal = Math.max(0, columnCount - 1) * MULTI_COLUMN_GUTTER_PX;
  return Math.max(
    0,
    container.clientWidth - container.paddingLeft - container.paddingRight - gutterTotal,
  );
}

export function computeAdjacentMultiColumnBounds(
  leftStartPx: number,
  rightStartPx: number,
  minColumnWidthPx: number = MULTI_COLUMN_MIN_WIDTH_PX,
): { readonly minLeftPx: number; readonly maxLeftPx: number } {
  const pairPx = leftStartPx + rightStartPx;
  const effectiveMinPx = Math.min(minColumnWidthPx, pairPx * 0.45);
  // Preserve an already-undersized pane's starting width so dragging or arrow keys never jump backward.
  return {
    minLeftPx: Math.min(effectiveMinPx, leftStartPx),
    maxLeftPx: Math.max(pairPx - effectiveMinPx, leftStartPx),
  };
}

export function resizeAdjacentMultiColumns(input: {
  readonly columnIds: readonly string[];
  readonly startFractions: readonly number[];
  readonly gapIndex: number;
  readonly deltaPx: number;
  readonly totalContentWidth: number;
  readonly minColumnWidthPx?: number;
}): {
  readonly fractions: readonly number[];
  readonly nextWeights: Record<string, number>;
} {
  const { columnIds, startFractions, gapIndex, deltaPx, totalContentWidth } = input;
  const count = columnIds.length;
  const minColumnWidthPx = input.minColumnWidthPx ?? MULTI_COLUMN_MIN_WIDTH_PX;
  if (
    count < 2 ||
    gapIndex < 0 ||
    gapIndex >= count - 1 ||
    startFractions.length !== count ||
    totalContentWidth <= 0 ||
    !Number.isFinite(totalContentWidth)
  ) {
    const fallbackWeights: Record<string, number> = {};
    for (let index = 0; index < count; index += 1) {
      const id = columnIds[index];
      const fraction = startFractions[index] ?? 1 / Math.max(1, count);
      if (id !== undefined) fallbackWeights[id] = fraction * count;
    }
    return { fractions: startFractions, nextWeights: fallbackWeights };
  }

  const leftStartPx = startFractions[gapIndex]! * totalContentWidth;
  const rightStartPx = startFractions[gapIndex + 1]! * totalContentWidth;
  const pairPx = leftStartPx + rightStartPx;
  const { minLeftPx, maxLeftPx } = computeAdjacentMultiColumnBounds(
    leftStartPx,
    rightStartPx,
    minColumnWidthPx,
  );
  const clampedLeftPx = Math.max(minLeftPx, Math.min(maxLeftPx, leftStartPx + deltaPx));
  const clampedRightPx = pairPx - clampedLeftPx;

  const nextFractions = [...startFractions];
  nextFractions[gapIndex] = clampedLeftPx / totalContentWidth;
  nextFractions[gapIndex + 1] = clampedRightPx / totalContentWidth;

  const nextWeights: Record<string, number> = {};
  for (let index = 0; index < count; index += 1) {
    nextWeights[columnIds[index]!] = nextFractions[index]! * count;
  }

  return { fractions: nextFractions, nextWeights };
}

export function buildMultiColumnGridTemplateColumns(fractions: readonly number[]): string {
  if (fractions.length <= 1) return "minmax(0, 1fr)";
  return fractions
    .map((fraction) => `minmax(0, ${Number(fraction.toFixed(6))}fr)`)
    .join(` ${MULTI_COLUMN_GUTTER_CSS} `);
}

export function multiColumnCardGridColumn(visualOrder: number): number {
  return visualOrder * 2 + 1;
}

export function multiColumnGutterGridColumn(gapIndex: number): number {
  return (gapIndex + 1) * 2;
}

/**
 * Remaps a column-weight record through a key transform (for mapping between local `"chat"`/card IDs
 * and canonical group-level column keys when switching between members of a thread group).
 */
export function remapMultiColumnWeights(
  weightsById: Readonly<Record<string, number>>,
  mapKey: (key: string) => string,
): Record<string, number> {
  const mapped: Record<string, number> = {};
  for (const [key, value] of Object.entries(weightsById)) {
    if (Number.isFinite(value) && value > 0) {
      mapped[mapKey(key)] = Number(value.toFixed(6));
    }
  }
  return mapped;
}

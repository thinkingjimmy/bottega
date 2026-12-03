/**
 * [INPUT]: Completed sidebar drag widths in CSS pixels, release times, pointer positions and the local storage hook.
 * [OUTPUT]: Provides the learned width preference (recorder, parser, hook) and the dwell snap used during a drag.
 * [POS]: apps/web/src/bottega/sidebar's resize model; ui/sidebar's rail applies it and AppSidebarLayout persists it.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export const SIDEBAR_SNAP_DISTANCE = 10;

const SPREAD = 8;
const HALF_LIFE = 5;
const MIN_SUPPORT = 2.5;
const CORRECTION_MS = 2_000;
const SAMPLE_LIMIT = 40;
const MAX_WIDTH = 10_000;
const SNAP_DWELL_MS = 300;
const SNAP_STILL_DISTANCE = 1;
const STORAGE_KEY = "bottega_sidebar_width_preference";

type WidthSample = { readonly width: number; readonly at: number };

export type SidebarWidthPreference = Readonly<{
  samples: readonly WidthSample[];
  snapPoint: number | null;
}>;

export const EMPTY_SIDEBAR_WIDTH_PREFERENCE: SidebarWidthPreference = {
  samples: [],
  snapPoint: null,
};

function isWidth(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_WIDTH;
}

function isWidthSample(value: unknown): value is WidthSample {
  if (!value || typeof value !== "object") return false;
  const { width, at } = value as Partial<WidthSample>;
  return isWidth(width) && typeof at === "number" && Number.isSafeInteger(at) && at >= 0;
}

export function parseSidebarWidthPreference(value: unknown): SidebarWidthPreference {
  if (!value || typeof value !== "object") return EMPTY_SIDEBAR_WIDTH_PREFERENCE;
  const { samples, snapPoint } = value as Partial<SidebarWidthPreference>;
  if (!Array.isArray(samples) || samples.length > SAMPLE_LIMIT || !samples.every(isWidthSample)) {
    return EMPTY_SIDEBAR_WIDTH_PREFERENCE;
  }
  if (snapPoint !== null && (!isWidth(snapPoint) || samples.length < 3)) {
    return EMPTY_SIDEBAR_WIDTH_PREFERENCE;
  }
  return { samples, snapPoint };
}

// Each release adds a Gaussian peak. Recent releases have more weight.
function strongestWidth(samples: readonly WidthSample[]) {
  if (samples.length < 3) return null;
  const weighted = samples.map(({ width }, index) => ({
    width,
    weight: 0.5 ** ((samples.length - 1 - index) / HALF_LIFE),
  }));
  const widths = samples.map(({ width }) => width);
  const maximum = Math.max(...widths);
  let peak = Math.min(...widths);
  let maxDensity = 0;
  for (let width = peak; width <= maximum; width++) {
    const density = weighted.reduce((sum, sample) => {
      const distance = (width - sample.width) / SPREAD;
      return sum + sample.weight * Math.exp(-(distance ** 2) / 2);
    }, 0);
    if (density > maxDensity) {
      maxDensity = density;
      peak = width;
    }
  }
  const support = weighted.reduce(
    (sum, sample) => (Math.abs(sample.width - peak) <= 2 * SPREAD ? sum + sample.weight : sum),
    0,
  );
  return support >= MIN_SUPPORT ? peak : null;
}

/** Adds one release. A release within two seconds of the last one corrects it instead. */
export function recordSidebarWidth(
  preference: SidebarWidthPreference,
  width: number,
  at: number,
): SidebarWidthPreference {
  const { samples, snapPoint } = preference;
  const last = samples.at(-1);
  const elapsed = last ? at - last.at : Infinity;
  const recent =
    elapsed >= 0 && elapsed < CORRECTION_MS
      ? samples.slice(0, -1)
      : samples.slice(1 - SAMPLE_LIMIT);
  const next = [...recent, { width: Math.round(width), at }];
  const peak = strongestWidth(next);
  const stays =
    snapPoint !== null && peak !== null && Math.abs(peak - snapPoint) <= SIDEBAR_SNAP_DISTANCE;
  return { samples: next, snapPoint: stays ? snapPoint : peak };
}

/**
 * Holds the edge on the learned width while the hand is near it. After the hand rests for
 * a moment the edge lets go and keeps the same offset from the hand, so it never jumps.
 */
export function createSidebarSnap(point: number, distance: number, minWidth: number) {
  let anchor: number | null = null;
  let since = 0;
  let offset: number | null = null;
  return {
    resolve(hand: number, now: number): { width: number; snapped: boolean } {
      if (offset !== null) return { width: hand + offset, snapped: false };
      if (anchor !== null && now - since >= SNAP_DWELL_MS) {
        offset = point - anchor;
        return { width: hand + offset, snapped: false };
      }
      if (hand < minWidth || Math.abs(hand - point) > distance) {
        anchor = null;
        return { width: hand, snapped: false };
      }
      if (anchor === null || Math.abs(hand - anchor) > SNAP_STILL_DISTANCE) {
        anchor = hand;
        since = now;
      }
      return { width: point, snapped: true };
    },
  };
}

const StoredPreference = Schema.Unknown;

/** The learned width and the recorder for completed drags, persisted on this device. */
export function useSidebarWidthPreference() {
  const [stored, setStored] = useLocalStorage<unknown, unknown>(
    STORAGE_KEY,
    EMPTY_SIDEBAR_WIDTH_PREFERENCE,
    StoredPreference,
  );
  return {
    snapPoint: parseSidebarWidthPreference(stored).snapPoint,
    record: (width: number) =>
      setStored((current: unknown) =>
        recordSidebarWidth(parseSidebarWidthPreference(current), width, Date.now()),
      ),
  };
}

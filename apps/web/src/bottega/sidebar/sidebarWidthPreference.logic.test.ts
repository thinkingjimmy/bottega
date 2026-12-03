/**
 * [INPUT]: sidebarWidthPreference's recorder, parser and snap resolver.
 * [OUTPUT]: Failure cases for the learned sidebar width and the dwell snap.
 * [POS]: Isolated tests of apps/web/src/bottega/sidebar; the sidebar E2E covers the real drag.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import {
  createSidebarSnap,
  EMPTY_SIDEBAR_WIDTH_PREFERENCE,
  parseSidebarWidthPreference,
  recordSidebarWidth,
  SIDEBAR_SNAP_DISTANCE,
  type SidebarWidthPreference,
} from "./sidebarWidthPreference";

function releases(widths: readonly number[], start = 0, gap = 10_000): SidebarWidthPreference {
  return widths.reduce(
    (preference, width, index) => recordSidebarWidth(preference, width, start + index * gap),
    EMPTY_SIDEBAR_WIDTH_PREFERENCE,
  );
}

describe("recordSidebarWidth", () => {
  it("learns no width from fewer than three releases", () => {
    expect(releases([280, 280]).snapPoint).toBeNull();
  });

  it("learns the width that releases keep returning to", () => {
    const { snapPoint } = releases([300, 302, 298]);
    expect(snapPoint).not.toBeNull();
    expect(Math.abs(snapPoint! - 300)).toBeLessThanOrEqual(2);
  });

  it("learns nothing from scattered releases", () => {
    expect(releases([220, 300, 380]).snapPoint).toBeNull();
  });

  it("replaces a release corrected within two seconds", () => {
    const first = releases([260, 260]);
    const corrected = recordSidebarWidth(recordSidebarWidth(first, 360, 100_000), 262, 101_000);
    expect(corrected.samples.map((sample) => sample.width)).toEqual([260, 260, 262]);
  });

  it("follows a new habit over an old one", () => {
    const { snapPoint } = releases([240, 240, 240, 240, 340, 340, 340, 340, 340, 340, 340, 340]);
    expect(snapPoint).not.toBeNull();
    expect(Math.abs(snapPoint! - 340)).toBeLessThanOrEqual(2);
  });

  it("keeps the learned width while the habit moves less than the snap distance", () => {
    const learned = releases([300, 300, 300]);
    const drifted = recordSidebarWidth(learned, 300 + SIDEBAR_SNAP_DISTANCE - 2, 1_000_000);
    expect(drifted.snapPoint).toBe(learned.snapPoint);
  });

  it("keeps at most forty releases", () => {
    const preference = releases(Array.from({ length: 50 }, () => 280));
    expect(preference.samples).toHaveLength(40);
  });
});

describe("parseSidebarWidthPreference", () => {
  it.each([
    ["no value", null],
    ["a non-object", "wide"],
    ["samples that are not a list", { samples: 3, snapPoint: null }],
    ["a fractional width", { samples: [{ width: 280.5, at: 1 }], snapPoint: null }],
    ["a negative time", { samples: [{ width: 280, at: -1 }], snapPoint: null }],
    ["a snap point without three samples", { samples: [{ width: 280, at: 1 }], snapPoint: 280 }],
  ])("drops %s", (_name, value) => {
    expect(parseSidebarWidthPreference(value)).toEqual(EMPTY_SIDEBAR_WIDTH_PREFERENCE);
  });

  it("keeps a valid preference", () => {
    const preference = releases([300, 300, 300]);
    expect(parseSidebarWidthPreference(JSON.parse(JSON.stringify(preference)))).toEqual(preference);
  });
});

describe("createSidebarSnap", () => {
  const minWidth = 208;

  it("holds the edge on the learned width while the hand is near it", () => {
    const snap = createSidebarSnap(300, SIDEBAR_SNAP_DISTANCE, minWidth);
    expect(snap.resolve(294, 0)).toEqual({ width: 300, snapped: true });
    expect(snap.resolve(306, 16)).toEqual({ width: 300, snapped: true });
  });

  it("lets the edge follow the hand away from the learned width", () => {
    const snap = createSidebarSnap(300, SIDEBAR_SNAP_DISTANCE, minWidth);
    expect(snap.resolve(250, 0)).toEqual({ width: 250, snapped: false });
    snap.resolve(300, 16);
    expect(snap.resolve(330, 32)).toEqual({ width: 330, snapped: false });
  });

  it("releases after the hand rests, and keeps the edge from jumping", () => {
    const snap = createSidebarSnap(300, SIDEBAR_SNAP_DISTANCE, minWidth);
    snap.resolve(296, 0);
    snap.resolve(296, 200);
    expect(snap.resolve(297, 320)).toEqual({ width: 301, snapped: false });
    expect(snap.resolve(330, 340)).toEqual({ width: 334, snapped: false });
  });

  it("restarts the rest when the hand moves inside the snap range", () => {
    const snap = createSidebarSnap(300, SIDEBAR_SNAP_DISTANCE, minWidth);
    snap.resolve(292, 0);
    snap.resolve(298, 250);
    expect(snap.resolve(298, 400)).toEqual({ width: 300, snapped: true });
  });

  it("never snaps a hand below the minimum width, so the sidebar can collapse", () => {
    const snap = createSidebarSnap(minWidth + 4, SIDEBAR_SNAP_DISTANCE, minWidth);
    expect(snap.resolve(minWidth - 2, 0)).toEqual({ width: minWidth - 2, snapped: false });
  });
});

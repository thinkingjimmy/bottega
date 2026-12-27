/**
 * [INPUT]: Pure multiColumnMotion.logic planners, track parsers, rem metric resolvers, and duration resolvers.
 * [OUTPUT]: Checks anchored column changes, full-width shelves, exit geometry, rem scaling and motion guards.
 * [POS]: Unit tests beside apps/web/src/bottega/panel/multiColumnMotion.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  computeColumnWidthsFromFractions,
  MULTI_COLUMN_TRANSITION_MS,
  parseGridTrackPixels,
  planMultiColumnLayoutTransition,
  resolveMultiColumnTransitionDurationMs,
  resolveRemLayoutMetrics,
  type MultiColumnLayoutSnapshot,
} from "./multiColumnMotion.logic";

function makeSnapshot(
  overrides: Partial<MultiColumnLayoutSnapshot> & {
    readonly columnIds: readonly string[];
    readonly fractions?: readonly number[];
    readonly gutterPx?: number;
  },
): MultiColumnLayoutSnapshot {
  const containerWidthPx = overrides.containerWidthPx ?? 1200;
  const fractions =
    overrides.fractions ?? overrides.columnIds.map(() => 1 / overrides.columnIds.length);
  const computed = computeColumnWidthsFromFractions(
    overrides.columnIds,
    fractions,
    containerWidthPx,
    overrides.gutterPx,
  );
  return {
    threadKey: overrides.threadKey ?? "env:thread-1",
    cardsActive: overrides.cardsActive ?? true,
    shelfActive: overrides.shelfActive ?? overrides.columnIds.length > 1,
    shelfHeightPx: overrides.shelfHeightPx ?? (overrides.columnIds.length > 1 ? 44 : 0),
    paddingTopPx: overrides.paddingTopPx ?? (overrides.columnIds.length > 1 ? 0 : 4),
    paddingLeftPx: overrides.paddingLeftPx ?? 0,
    paddingBottomPx: overrides.paddingBottomPx ?? 4,
    containerWidthPx,
    containerHeightPx: overrides.containerHeightPx ?? 900,
    columnIds: overrides.columnIds,
    columnOffsetPx: overrides.columnOffsetPx ?? 0,
    columnWidthsPx: overrides.columnWidthsPx ?? computed.columnWidthsPx,
    gutterWidthsPx: overrides.gutterWidthsPx ?? computed.gutterWidthsPx,
  };
}

describe("multiColumnMotion.logic", () => {
  it("resolves transition duration respecting reduced motion, suppression, and explicit panel animation duration", () => {
    expect(
      resolveMultiColumnTransitionDurationMs({
        prefersReducedMotion: true,
        suppressed: false,
        panelAnimationDurationMs: 250,
      }),
    ).toBe(0);
    expect(
      resolveMultiColumnTransitionDurationMs({
        prefersReducedMotion: false,
        suppressed: true,
        panelAnimationDurationMs: 250,
      }),
    ).toBe(0);
    expect(
      resolveMultiColumnTransitionDurationMs({
        prefersReducedMotion: false,
        suppressed: false,
        panelAnimationDurationMs: 0,
      }),
    ).toBe(MULTI_COLUMN_TRANSITION_MS);
    expect(
      resolveMultiColumnTransitionDurationMs({
        prefersReducedMotion: false,
        suppressed: false,
        panelAnimationDurationMs: 180,
      }),
    ).toBe(180);
  });

  it("computes rem-scaled gutter, idle padding, and shelf height for non-default font sizes and WCO", () => {
    expect(resolveRemLayoutMetrics({ rootFontSizePx: 16, windowTopbarHeightPx: 52 })).toEqual({
      gutterPx: 6,
      idlePaddingTopPx: 4,
      shelfHeightPx: 50,
    });
    expect(resolveRemLayoutMetrics({ rootFontSizePx: 20, windowTopbarHeightPx: 52 })).toEqual({
      gutterPx: 7.5,
      idlePaddingTopPx: 5,
      shelfHeightPx: 56,
    });
    expect(resolveRemLayoutMetrics({ rootFontSizePx: 20, windowTopbarHeightPx: 40 })).toEqual({
      gutterPx: 7.5,
      idlePaddingTopPx: 5,
      shelfHeightPx: 50,
    });
  });

  it("parses computed pixel grid track templates and rejects non-pixel values", () => {
    expect(parseGridTrackPixels("597px 6px 597px")).toEqual([597, 6, 597]);
    expect(parseGridTrackPixels("44px 852.5px")).toEqual([44, 852.5]);
    expect(parseGridTrackPixels("none")).toEqual([]);
    expect(parseGridTrackPixels("1fr 6px 1fr")).toEqual([]);
  });

  it("plans a shrink transition from single column idle to two columns active", () => {
    const prev = makeSnapshot({ columnIds: ["chat"], shelfActive: false });
    const next = makeSnapshot({ columnIds: ["chat", "card-a"], shelfActive: true });
    const plan = planMultiColumnLayoutTransition(prev, next, new Set());

    expect(plan).toEqual({
      fromGridTemplateColumns: "0px 1200px 0px 0px 0px",
      toGridTemplateColumns: "0px 597px 6px 597px 0px",
      fromGridTemplateRows: "0px minmax(0, 1fr)",
      toGridTemplateRows: "44px minmax(0, 1fr)",
      fromPaddingTop: "4px",
      toPaddingTop: "0px",
      shelfTransition: "enter",
      enteringCardIds: ["card-a"],
      exitingGhosts: [],
    });
  });

  it("plans an expand transition from three columns back to single column idle while preserving full explicit grid width", () => {
    const prev = makeSnapshot({
      columnIds: ["chat", "card-a", "card-b"],
      paddingLeftPx: 4,
    });
    const next = makeSnapshot({
      columnIds: ["chat"],
      shelfActive: false,
      paddingLeftPx: 4,
    });
    const plan = planMultiColumnLayoutTransition(prev, next, new Set());

    expect(plan).toEqual({
      fromGridTemplateColumns: "0px 396px 804px",
      toGridTemplateColumns: "0px 1200px 0px",
      fromGridTemplateRows: "44px minmax(0, 1fr)",
      toGridTemplateRows: "0px minmax(0, 1fr)",
      fromPaddingTop: "0px",
      toPaddingTop: "4px",
      shelfTransition: "exit",
      enteringCardIds: [],
      exitingGhosts: [
        { id: "card-a", leftPx: 406, topPx: 44, widthPx: 396, heightPx: 852, kind: "close" },
        { id: "card-b", leftPx: 808, topPx: 44, widthPx: 396, heightPx: 852, kind: "close" },
      ],
    });
  });

  it("keeps the top shelf at full container width when minimizing the last visible card or removing the rightmost card", () => {
    const prev = makeSnapshot({ columnIds: ["chat", "card-a"], fractions: [0.65, 0.35] });
    const next = makeSnapshot({
      columnIds: ["chat"],
      shelfActive: true,
      shelfHeightPx: 44,
      paddingTopPx: 0,
    });
    const minimizeLast = planMultiColumnLayoutTransition(prev, next, new Set(["card-a"]));

    expect(minimizeLast).toEqual({
      fromGridTemplateColumns: "0px 776.1px 423.9px",
      toGridTemplateColumns: "0px 1200px 0px",
      fromGridTemplateRows: "44px minmax(0, 1fr)",
      toGridTemplateRows: "44px minmax(0, 1fr)",
      fromPaddingTop: "0px",
      toPaddingTop: "0px",
      shelfTransition: "none",
      enteringCardIds: [],
      exitingGhosts: [
        { id: "card-a", leftPx: 782.1, topPx: 44, widthPx: 417.9, heightPx: 852, kind: "minimize" },
      ],
    });

    const threeCols = makeSnapshot({ columnIds: ["chat", "card-a", "card-b"] });
    const removeRightmost = planMultiColumnLayoutTransition(
      threeCols,
      makeSnapshot({ columnIds: ["chat", "card-a"] }),
      new Set(),
    );
    expect(removeRightmost?.fromGridTemplateColumns).toBe("0px 396px 6px 396px 402px");
    expect(removeRightmost?.toGridTemplateColumns).toBe("0px 597px 6px 597px 0px");
  });

  it("keeps the right thread at its current position when the left thread leaves", () => {
    const plan = planMultiColumnLayoutTransition(
      makeSnapshot({ columnIds: ["left", "right"], fractions: [0.35, 0.65] }),
      makeSnapshot({ columnIds: ["right"] }),
      new Set(),
    );
    expect(plan?.fromGridTemplateColumns).toBe("423.9px 776.1px 0px");
    expect(plan?.toGridTemplateColumns).toBe("0px 1200px 0px");

    const resumed = planMultiColumnLayoutTransition(
      makeSnapshot({ columnIds: ["right"], columnOffsetPx: 150, columnWidthsPx: { right: 1050 } }),
      makeSnapshot({ columnIds: ["left", "right"] }),
      new Set(),
    );
    expect(resumed?.fromGridTemplateColumns).toBe("150px 0px 0px 1050px 0px");
  });

  it("keeps surviving columns anchored when removing or inserting a middle card", () => {
    const threeCols = makeSnapshot({ columnIds: ["chat", "card-a", "card-b"] });
    const removeMiddle = planMultiColumnLayoutTransition(
      threeCols,
      makeSnapshot({ columnIds: ["chat", "card-b"] }),
      new Set(["card-a"]),
    );
    expect(removeMiddle?.fromGridTemplateColumns).toBe("0px 396px 408px 396px 0px");
    expect(removeMiddle?.toGridTemplateColumns).toBe("0px 597px 6px 597px 0px");
    expect(removeMiddle?.exitingGhosts).toEqual([
      { id: "card-a", leftPx: 402, topPx: 44, widthPx: 396, heightPx: 852, kind: "minimize" },
    ]);

    const twoCols = makeSnapshot({ columnIds: ["chat", "card-b"] });
    const insertMiddle = planMultiColumnLayoutTransition(
      twoCols,
      makeSnapshot({ columnIds: ["chat", "card-a", "card-b"] }),
      new Set(),
    );
    expect(insertMiddle?.fromGridTemplateColumns).toBe("0px 597px 3px 0px 3px 597px 0px");
    expect(insertMiddle?.toGridTemplateColumns).toBe("0px 396px 6px 396px 6px 396px 0px");
    expect(insertMiddle?.enteringCardIds).toEqual(["card-a"]);
  });

  it("returns null on thread switch, compact sheet switch, reorder, and resize weight changes", () => {
    const prev = makeSnapshot({ columnIds: ["chat", "card-a", "card-b"] });

    expect(
      planMultiColumnLayoutTransition(
        prev,
        makeSnapshot({ columnIds: ["chat", "card-b", "card-a"] }),
        new Set(),
      ),
    ).toBeNull();
    expect(
      planMultiColumnLayoutTransition(
        prev,
        makeSnapshot({ columnIds: ["chat", "card-a", "card-b"], fractions: [0.5, 0.25, 0.25] }),
        new Set(),
      ),
    ).toBeNull();
    expect(
      planMultiColumnLayoutTransition(
        prev,
        makeSnapshot({ threadKey: "env:thread-2", columnIds: ["chat"], shelfActive: false }),
        new Set(),
      ),
    ).toBeNull();
    expect(
      planMultiColumnLayoutTransition(
        prev,
        makeSnapshot({ cardsActive: false, columnIds: ["chat"], shelfActive: false }),
        new Set(),
      ),
    ).toBeNull();
  });
});

/**
 * [INPUT]: Pure layout functions and weight store helpers from multiColumnResize.logic.
 * [OUTPUT]: Unit tests covering equal defaults, adjacent resize bounds (including initially undersized panes), untouched sibling preservation, column add/reorder ratios, and bounded weight storage.
 * [POS]: Unit test suite for apps/web/src/bottega/panel/multiColumnResize.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  __resetMultiColumnWeightsStoreForTests,
  computeAdjacentMultiColumnBounds,
  getMultiColumnWeightsSnapshot,
  remapMultiColumnWeights,
  resetMultiColumnWeights,
  resizeAdjacentMultiColumns,
  resolveMultiColumnFractions,
  setMultiColumnWeights,
} from "./multiColumnResize.logic";

describe("multiColumnResize.logic", () => {
  it("defaults to equal fractions, preserves custom ratios when a new card enters, and preserves direction/position for undersized panes", () => {
    expect(resolveMultiColumnFractions(["chat", "diff"], {})).toEqual([0.5, 0.5]);

    const resizedTwo = resizeAdjacentMultiColumns({
      columnIds: ["chat", "diff"],
      startFractions: [0.5, 0.5],
      gapIndex: 0,
      deltaPx: 150,
      totalContentWidth: 1000,
    });
    expect(resizedTwo.fractions[0]).toBeCloseTo(0.65, 5);
    expect(resizedTwo.fractions[1]).toBeCloseTo(0.35, 5);
    expect(resizedTwo.nextWeights.chat).toBeCloseTo(1.3, 5);
    expect(resizedTwo.nextWeights.diff).toBeCloseTo(0.7, 5);

    // Adding a third card gives it default weight 1 while preserving the chat:diff ratio.
    const threeFractions = resolveMultiColumnFractions(
      ["chat", "diff", "files"],
      resizedTwo.nextWeights,
    );
    expect(threeFractions[0]! / threeFractions[1]!).toBeCloseTo(1.3 / 0.7, 5);
    expect(threeFractions[2]).toBeCloseTo(1 / 3, 5);

    // Resizing gap 0 in 3 columns leaves column 2 unchanged and clamps to minColumnWidthPx.
    const clampedThree = resizeAdjacentMultiColumns({
      columnIds: ["chat", "diff", "files"],
      startFractions: threeFractions,
      gapIndex: 0,
      deltaPx: 500,
      totalContentWidth: 1200,
      minColumnWidthPx: 240,
    });
    expect(clampedThree.fractions[1]! * 1200).toBeCloseTo(240, 5);
    expect(clampedThree.fractions[2]).toBeCloseTo(threeFractions[2]!, 6);

    // When a newly added column leaves a pane below minColumnWidthPx (640 / 160 / 400 px),
    // a zero-delta click and ArrowRight (+32 px) keep the divider in place instead of jumping left,
    // while ArrowLeft (-32 px) grows the undersized pane smoothly.
    const undersizedFractions = [640 / 1200, 160 / 1200, 400 / 1200];
    expect(computeAdjacentMultiColumnBounds(640, 160, 240)).toEqual({
      minLeftPx: 240,
      maxLeftPx: 640,
    });
    const zeroDelta = resizeAdjacentMultiColumns({
      columnIds: ["chat", "diff", "files"],
      startFractions: undersizedFractions,
      gapIndex: 0,
      deltaPx: 0,
      totalContentWidth: 1200,
      minColumnWidthPx: 240,
    });
    expect(zeroDelta.fractions[0]! * 1200).toBeCloseTo(640, 5);
    expect(zeroDelta.fractions[1]! * 1200).toBeCloseTo(160, 5);

    const arrowRight = resizeAdjacentMultiColumns({
      columnIds: ["chat", "diff", "files"],
      startFractions: undersizedFractions,
      gapIndex: 0,
      deltaPx: 32,
      totalContentWidth: 1200,
      minColumnWidthPx: 240,
    });
    expect(arrowRight.fractions[0]! * 1200).toBeCloseTo(640, 5);
    expect(arrowRight.fractions[1]! * 1200).toBeCloseTo(160, 5);

    const arrowLeft = resizeAdjacentMultiColumns({
      columnIds: ["chat", "diff", "files"],
      startFractions: undersizedFractions,
      gapIndex: 0,
      deltaPx: -32,
      totalContentWidth: 1200,
      minColumnWidthPx: 240,
    });
    expect(arrowLeft.fractions[0]! * 1200).toBeCloseTo(608, 5);
    expect(arrowLeft.fractions[1]! * 1200).toBeCloseTo(192, 5);
  });

  it("handles narrow viewports where pair width is smaller than twice minColumnWidthPx without inverting", () => {
    const result = resizeAdjacentMultiColumns({
      columnIds: ["chat", "a", "b", "c"],
      startFractions: [0.25, 0.25, 0.25, 0.25],
      gapIndex: 1,
      deltaPx: -400,
      totalContentWidth: 800,
      minColumnWidthPx: 240,
    });
    expect(result.fractions[1]).toBeGreaterThan(0);
    expect(result.fractions[2]).toBeGreaterThan(0);
    expect(result.fractions[1]! + result.fractions[2]!).toBeCloseTo(0.5, 6);
  });

  it("stores, prunes closed cards while preserving minimized cards, caps entries per thread, and resets cleanly", () => {
    __resetMultiColumnWeightsStoreForTests();
    setMultiColumnWeights("env:thread-1", { chat: 1.4, diff: 0.6 });
    expect(getMultiColumnWeightsSnapshot("env:thread-1")).toEqual({ chat: 1.4, diff: 0.6 });

    // Retaining active + minimized cards preserves minimized "diff" while pruning closed "browser:old".
    setMultiColumnWeights("env:thread-1", { chat: 1.2, "browser:old": 0.8 }, [
      "chat",
      "diff",
      "browser:old",
    ]);
    setMultiColumnWeights("env:thread-1", { chat: 1.3, "browser:new": 0.7 }, [
      "chat",
      "diff",
      "browser:new",
    ]);
    expect(getMultiColumnWeightsSnapshot("env:thread-1")).toEqual({
      diff: 0.6,
      chat: 1.3,
      "browser:new": 0.7,
    });

    // Repeated card replacement without retainColumnIds remains strictly bounded per thread.
    for (let index = 0; index < 100; index += 1) {
      setMultiColumnWeights("env:thread-1", { chat: 1.25, [`browser:tab-${index}`]: 0.75 });
    }
    const bounded = getMultiColumnWeightsSnapshot("env:thread-1");
    expect(Object.keys(bounded).length).toBeLessThanOrEqual(24);
    expect(bounded["browser:tab-99"]).toBe(0.75);

    resetMultiColumnWeights("env:thread-1");
    expect(getMultiColumnWeightsSnapshot("env:thread-1")).toEqual({});

    expect(
      remapMultiColumnWeights(
        { "group-thread:env:a": 1.4, "group-thread:env:b": 0.6, diff: 1 },
        (key) =>
          key === "group-thread:env:a" ? "chat" : key === "group-thread:env:b" ? "thread:b" : key,
      ),
    ).toEqual({
      chat: 1.4,
      "thread:b": 0.6,
      diff: 1,
    });
  });
});

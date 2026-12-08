/**
 * [INPUT]: Synthetic trigger rectangles, viewports, drag coordinates, and release states.
 * [OUTPUT]: Unit coverage for send-mode rail ordering, placement clamping, drag hit-testing, and release outcomes.
 * [POS]: Verifies the pure logic behind ComposerSendModeRail on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  computeSendRailLayout,
  hitTestSendRailDrag,
  orderSendRailOptions,
  resolveSendRailRelease,
  type SendRailOption,
} from "./composerSendModeRail.logic";

const SAMPLE_OPTIONS: ReadonlyArray<SendRailOption> = [
  { id: "queue", title: "Queue", subtitle: "Run after the current turn", isDefault: true },
  {
    id: "steer",
    title: "Steer now",
    subtitle: "Interrupt what the agent is doing",
    isDefault: false,
  },
];

describe("orderSendRailOptions", () => {
  it("places steer above safe queue regardless of default order", () => {
    const ordered = orderSendRailOptions(SAMPLE_OPTIONS);
    expect(ordered.map((item) => item.id)).toEqual(["steer", "queue"]);
    expect(ordered.find((item) => item.id === "queue")?.isDefault).toBe(true);
  });
});

describe("computeSendRailLayout", () => {
  it("aligns the vertical rail over a bottom-right Send button and places labels to its left", () => {
    const layout = computeSendRailLayout({
      anchor: { x: 328, y: 776, width: 44, height: 44 },
      overlay: { width: 390, height: 844 },
      topInset: 54,
      optionCount: 2,
      isRTL: false,
      isAndroid: false,
      scale: 1,
    });

    expect(layout.anchorCenterX).toBe(350);
    expect(layout.anchorCenterY).toBe(798);
    expect(layout.railLeft + layout.railWidth / 2).toBe(350);
    expect(layout.railTop + layout.railHeight).toBeLessThan(layout.anchorCenterY);
    expect(layout.labelsOnLeft).toBe(true);
    expect(layout.showHeader).toBe(true);
    expect(layout.anchorHitSize).toBeGreaterThanOrEqual(44);
    expect(layout.stops).toHaveLength(2);
    expect(layout.stops[0]!.centerY).toBe(layout.railTop + layout.railWidth / 2);
    expect(layout.stops[1]!.centerY).toBe(
      layout.railTop + layout.railHeight - layout.railWidth / 2,
    );
  });

  it("fits both stops above cancel on short layouts, respects Android 48dp touch targets, and mirrors labels on left-side anchors", () => {
    const ordered = orderSendRailOptions(SAMPLE_OPTIONS);
    const layout = computeSendRailLayout({
      anchor: { x: 4, y: 180, width: 48, height: 48 },
      overlay: { width: 390, height: 600 },
      topInset: 40,
      optionCount: ordered.length,
      isRTL: true,
      isAndroid: true,
      scale: 1,
    });

    expect(layout.railLeft).toBeGreaterThanOrEqual(layout.horizontalMargin);
    expect(layout.railTop).toBeGreaterThanOrEqual(40 + 8);
    expect(layout.railTop + layout.railHeight).toBeLessThan(
      layout.anchorCenterY - layout.anchorVisualSize / 2,
    );
    expect(layout.showHeader).toBe(false);
    expect(layout.anchorHitSize).toBeGreaterThanOrEqual(48);
    expect(layout.labelsOnLeft).toBe(false);
    expect(layout.anchorCenterX).toBe(layout.railLeft + layout.railWidth / 2);
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[0]!.centerY, layout, options: ordered }),
    ).toBe("steer");
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[1]!.centerY, layout, options: ordered }),
    ).toBe("queue");
    expect(
      hitTestSendRailDrag({ pointerY: layout.anchorCenterY, layout, options: ordered }),
    ).toBeNull();
  });

  it("scales concentric stops down cleanly when landscape keyboard clearance is tighter than two full stops", () => {
    const ordered = orderSendRailOptions(SAMPLE_OPTIONS);
    const layout = computeSendRailLayout({
      anchor: { x: 740, y: 150, width: 44, height: 44 },
      overlay: { width: 844, height: 390 },
      topInset: 20,
      optionCount: ordered.length,
      isRTL: false,
      isAndroid: false,
      scale: 1,
    });

    expect(layout.railTop).toBeGreaterThanOrEqual(20 + 8);
    expect(layout.railTop + layout.railHeight).toBeLessThan(
      layout.anchorCenterY - layout.anchorVisualSize / 2,
    );
    expect(layout.stops[0]!.height).toBe(layout.railWidth);
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[0]!.centerY, layout, options: ordered }),
    ).toBe("steer");
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[1]!.centerY, layout, options: ordered }),
    ).toBe("queue");
    expect(
      hitTestSendRailDrag({ pointerY: layout.anchorCenterY, layout, options: ordered }),
    ).toBeNull();
  });

  it("flips the rail below cancel when the anchor sits too close to the top inset to fit stops above", () => {
    const ordered = orderSendRailOptions(SAMPLE_OPTIONS);
    const layout = computeSendRailLayout({
      anchor: { x: 328, y: 78, width: 44, height: 44 },
      overlay: { width: 390, height: 600 },
      topInset: 40,
      optionCount: ordered.length,
      isRTL: false,
      isAndroid: false,
      scale: 1,
    });

    expect(layout.placement).toBe("below");
    expect(layout.showHeader).toBe(false);
    expect(layout.railTop).toBeGreaterThan(layout.anchorCenterY + layout.anchorVisualSize / 2);
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[0]!.centerY, layout, options: ordered }),
    ).toBe("steer");
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[1]!.centerY, layout, options: ordered }),
    ).toBe("queue");
    expect(
      hitTestSendRailDrag({ pointerY: layout.anchorCenterY, layout, options: ordered }),
    ).toBeNull();
  });
});

describe("hitTestSendRailDrag", () => {
  const ordered = orderSendRailOptions(SAMPLE_OPTIONS);
  const layout = computeSendRailLayout({
    anchor: { x: 328, y: 776, width: 44, height: 44 },
    overlay: { width: 390, height: 844 },
    topInset: 54,
    optionCount: ordered.length,
    isRTL: false,
    isAndroid: false,
    scale: 1,
  });

  it("returns null in the cancel anchor zone and maps upper/lower stops including upward overshoot", () => {
    expect(hitTestSendRailDrag({ pointerY: layout.anchorCenterY, layout, options: ordered })).toBe(
      null,
    );
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[1]!.centerY, layout, options: ordered }),
    ).toBe("queue");
    expect(
      hitTestSendRailDrag({ pointerY: layout.stops[0]!.centerY, layout, options: ordered }),
    ).toBe("steer");
    expect(hitTestSendRailDrag({ pointerY: layout.railTop - 60, layout, options: ordered })).toBe(
      "steer",
    );
  });
});

describe("resolveSendRailRelease", () => {
  it.each([
    [
      "commits focused action on release",
      { focusedAction: "queue" as const, didDragIntoRail: true, cancelled: false },
      { kind: "select", action: "queue" },
    ],
    [
      "keeps rail pinned open when user releases on anchor without dragging",
      { focusedAction: null, didDragIntoRail: false, cancelled: false },
      { kind: "keep-open" },
    ],
    [
      "cancels when user drags into rail then returns to cancel anchor",
      { focusedAction: null, didDragIntoRail: true, cancelled: false },
      { kind: "cancel" },
    ],
    [
      "cancels when gesture is interrupted by the system even if a stop was focused",
      { focusedAction: "steer" as const, didDragIntoRail: true, cancelled: true },
      { kind: "cancel" },
    ],
  ])("%s", (_label, input, expected) => {
    expect(resolveSendRailRelease(input)).toEqual(expected);
  });
});

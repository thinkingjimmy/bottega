/**
 * [INPUT]: A fake track with a fixed bounding box.
 * [OUTPUT]: Checks pointer positions map to the nearest stop with clamping and hover hysteresis.
 * [POS]: Unit tests for the shared slider hit-test math.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import { sliderStopAt, sliderStopAtWithHysteresis } from "./SteppedSliderTrack";

function track(left: number, width: number, height: number): HTMLElement {
  return { getBoundingClientRect: () => ({ left, width, height }) } as HTMLElement;
}

it("maps pointer positions to the nearest stop and clamps past the ends", () => {
  // 100px wide, 20px tall track starting at x=0, 3 stops at 0, 40, 80 of the usable width.
  const t = track(0, 100, 20);
  expect(sliderStopAt(t, -50, 3)).toBe(0);
  expect(sliderStopAt(t, 10, 3)).toBe(0);
  expect(sliderStopAt(t, 50, 3)).toBe(1);
  // x=42 gives fraction 0.4, stop 0.8: nearest is 1, floor would give 0.
  expect(sliderStopAt(t, 42, 3)).toBe(1);
  expect(sliderStopAt(t, 95, 3)).toBe(2);
  expect(sliderStopAt(t, 500, 3)).toBe(2);
});

it("never divides by zero on a degenerate track or a single stop", () => {
  expect(sliderStopAt(track(0, 0, 20), 10, 3)).toBe(0);
  expect(sliderStopAt(track(0, 100, 20), 99, 1)).toBe(0);
});

it("holds the current stop inside the boundary deadband to prevent hover jitter", () => {
  // 100px wide, 20px tall -> usable width 80px; 3 stops at raw 0 (x=10), 1 (x=50), 2 (x=90).
  // Midpoint between 0 and 1 is x=30 (raw=0.5). Deadband extends to raw=0.62 (x=34.8).
  const t = track(0, 100, 20);
  expect(sliderStopAtWithHysteresis(t, 33, 3, 0)).toBe(0);
  expect(sliderStopAtWithHysteresis(t, 36, 3, 0)).toBe(1);
  // Moving back across the midpoint stays on 1 until raw < 0.38 (x=25.2).
  expect(sliderStopAtWithHysteresis(t, 27, 3, 1)).toBe(1);
  expect(sliderStopAtWithHysteresis(t, 24, 3, 1)).toBe(0);
  // Without a current stop, falls back to exact nearest stop.
  expect(sliderStopAtWithHysteresis(t, 33, 3, null)).toBe(1);
});

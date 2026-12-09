/**
 * [INPUT]: Bounds, integer/fractional steps, touch positions, and RTL flags.
 * [OUTPUT]: Unit tests for IosStyleSlider snapping, clamping, coordinate mapping, and RTL geometry.
 * [POS]: Verifies Android iOS-style slider math without rendering native gesture views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  sliderPositionToFraction,
  sliderPositionToValue,
  sliderValueToFraction,
  snapSliderValue,
} from "./iosSlider.logic";

describe("iosSlider.logic", () => {
  it("clamps and snaps integer and fractional steps without floating-point drift", () => {
    expect(snapSliderValue(15.6, 11, 22, 1)).toBe(16);
    expect(snapSliderValue(5, 11, 22, 1)).toBe(11);
    expect(snapSliderValue(30, 11, 22, 1)).toBe(22);
    expect(snapSliderValue(10.3, 6, 14, 0.5)).toBe(10.5);
    expect(snapSliderValue(10.74, 6, 14, 0.5)).toBe(10.5);
    expect(snapSliderValue(10.76, 6, 14, 0.5)).toBe(11);
  });

  it("maps touch coordinates across the usable thumb travel range in LTR and RTL", () => {
    // Track width 226 with thumb size 26 gives 200px usable travel from x=13 to x=213.
    expect(sliderPositionToFraction(0, 226, 26)).toBe(0);
    expect(sliderPositionToFraction(13, 226, 26)).toBe(0);
    expect(sliderPositionToFraction(113, 226, 26)).toBe(0.5);
    expect(sliderPositionToFraction(213, 226, 26)).toBe(1);
    expect(sliderPositionToFraction(300, 226, 26)).toBe(1);
    expect(sliderPositionToFraction(63, 226, 26, true)).toBe(0.75);

    expect(
      sliderPositionToValue({
        x: 113,
        trackWidth: 226,
        thumbSize: 26,
        min: 6,
        max: 14,
        step: 0.5,
      }),
    ).toBe(10);
    expect(
      sliderPositionToValue({
        x: 13,
        trackWidth: 226,
        thumbSize: 26,
        min: 11,
        max: 22,
        step: 1,
        isRTL: true,
      }),
    ).toBe(22);
  });

  it("handles degenerate bounds safely", () => {
    expect(sliderValueToFraction(16, 16, 16)).toBe(0);
    expect(sliderPositionToFraction(50, 20, 26)).toBe(0);
  });
});

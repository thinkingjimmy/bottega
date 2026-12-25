/**
 * [INPUT]: Start/target offsets and initial velocity cases for spring trajectory solving.
 * [OUTPUT]: Unit tests covering convergence, mid-flight sampling, velocity handoff, and WAAPI keyframes.
 * [POS]: Unit suite beside springKeyframes.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  evaluateSpringAt,
  solveSpringTrajectory,
  springTranslateXKeyframes,
} from "./springKeyframes.logic";

function parseTranslateX(keyframe: Keyframe): number {
  const match = /translate3d\(([-\d.]+)px/.exec(String(keyframe.transform ?? ""));
  if (!match) throw new Error(`Missing translate3d in ${String(keyframe.transform)}`);
  return Number(match[1]);
}

describe("springKeyframes.logic", () => {
  it("settles on the target position with zero duration when already at rest", () => {
    const rest = solveSpringTrajectory({ from: 40, to: 40 });
    expect(rest.durationMs).toBe(0);
    expect(rest.samples.at(-1)).toEqual({ timeMs: 0, value: 40, velocity: 0 });
  });

  it("preserves rendered velocity and turning point across a mid-flight reversal", () => {
    const forward = solveSpringTrajectory({ from: 39, to: 95 });
    expect(forward.durationMs).toBeGreaterThan(150);
    expect(forward.durationMs).toBeLessThanOrEqual(500);
    expect(forward.samples[0]!.value).toBe(39);
    expect(forward.samples.at(-1)!.value).toBe(95);
    expect(forward.samples.at(-1)!.velocity).toBe(0);

    const mid = evaluateSpringAt(forward, 90);
    expect(mid.value).toBeGreaterThan(39);
    expect(mid.value).toBeLessThan(95);
    expect(mid.velocity).toBeGreaterThan(200);

    const retargeted = solveSpringTrajectory({
      from: mid.value,
      to: 2,
      initialVelocity: mid.velocity,
    });
    expect(retargeted.samples[0]!.value).toBeCloseTo(mid.value, 5);
    expect(retargeted.samples[0]!.velocity).toBeCloseTo(mid.velocity, 5);
    expect(retargeted.samples.at(-1)!.value).toBe(2);

    const keyframes = springTranslateXKeyframes(retargeted);
    expect(keyframes[0]!.offset).toBe(0);
    expect(keyframes.at(-1)!.offset).toBe(1);
    expect(keyframes.at(-1)!.transform).toBe("translate3d(2px, 0, 0)");

    // First linear WAAPI segment must keep moving in the incoming velocity's direction before turning.
    const x0 = parseTranslateX(keyframes[0]!);
    const x1 = parseTranslateX(keyframes[1]!);
    const dtSeconds = ((keyframes[1]!.offset ?? 0) * retargeted.durationMs) / 1000;
    const firstRenderedVelocity = (x1 - x0) / dtSeconds;
    expect(x1).toBeGreaterThan(x0);
    expect(firstRenderedVelocity).toBeGreaterThan(mid.velocity * 0.7);

    // Peak overshoot occurs strictly past the interruption point before settling on 2px.
    const peakX = Math.max(...keyframes.map(parseTranslateX));
    expect(peakX).toBeGreaterThan(x1);
  });
});

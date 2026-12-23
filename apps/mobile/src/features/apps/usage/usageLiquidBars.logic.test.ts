/**
 * [INPUT]: Pure helpers from usageLiquidBars.logic and synthetic provider usage windows.
 * [OUTPUT]: Unit tests for window header splitting, projected run-out/reset subtitles, wave periodicity & calibration, tone/palette selection, and balanced row partitioning.
 * [POS]: Unit test suite for apps/mobile/src/features/apps/usage/usageLiquidBars.logic.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import {
  buildLiquidWaveGeometry,
  compactDurationText,
  derivePoolWindowSubtitle,
  deriveWindowSubtitle,
  partitionLiquidColumns,
  resolveLiquidTone,
  splitUsageWindowHeader,
} from "./usageLiquidBars.logic";

const NOW = Date.parse("2026-12-14T10:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("usageLiquidBars.logic", () => {
  it("splits provider window headers into compact duration tokens and secondary scopes", () => {
    expect(
      splitUsageWindowHeader({
        label: "Gemini Models · 5-hour",
        kind: "session",
        windowDurationMins: 300,
      }),
    ).toEqual({ primary: "5h", secondary: "Gemini Models" });

    expect(
      splitUsageWindowHeader({
        label: "Gemini Models · Weekly",
        kind: "weekly",
        windowDurationMins: 10080,
      }),
    ).toEqual({ primary: "7d", secondary: "Gemini Models" });

    expect(
      splitUsageWindowHeader({
        label: "Claude and GPT models · 5-hour",
        kind: "session",
        windowDurationMins: 300,
      }),
    ).toEqual({ primary: "5h", secondary: "Claude and GPT models" });

    expect(
      splitUsageWindowHeader({
        label: "Go · Session",
        kind: "session",
        windowDurationMins: 300,
      }),
    ).toEqual({ primary: "5h", secondary: "Go" });

    expect(
      splitUsageWindowHeader({
        label: "Go · Monthly",
        kind: "monthly",
      }),
    ).toEqual({ primary: "Monthly", secondary: "Go" });

    expect(
      splitUsageWindowHeader({
        label: "Monthly",
        kind: "monthly",
        windowDurationMins: 31 * 24 * 60,
      }),
    ).toEqual({ primary: "31d", secondary: null });

    expect(
      splitUsageWindowHeader({
        label: "5-hour",
        kind: "session",
        windowDurationMins: 300,
      }),
    ).toEqual({ primary: "5h", secondary: null });

    expect(
      splitUsageWindowHeader({
        label: "Weekly",
        kind: "weekly",
        windowDurationMins: 10080,
      }),
    ).toEqual({ primary: "7d", secondary: null });

    expect(
      splitUsageWindowHeader({
        label: "Cursor Models",
        kind: "monthly",
      }),
    ).toEqual({ primary: "Cursor Models", secondary: null });

    expect(
      splitUsageWindowHeader({
        label: "Credits",
        kind: "other",
      }),
    ).toEqual({ primary: "Credits", secondary: null });

    // Separator-only labels must fall back cleanly instead of throwing on missing segments.
    expect(
      splitUsageWindowHeader({
        label: "·",
        kind: "other",
      }),
    ).toEqual({ primary: "·", secondary: null });
  });

  it("derives projected run-out time when burning ahead of pace, reset countdown otherwise, and blank at 100%", () => {
    // 100% untouched bucket -> blank subtitle.
    const fullWindow: ServerProviderUsageWindow = {
      id: "3p-5h",
      kind: "session",
      label: "Claude and GPT models · 5-hour",
      usedPercent: 0,
      windowDurationMins: 300,
      resetsAt: new Date(NOW + 5 * HOUR).toISOString(),
    };
    expect(deriveWindowSubtitle(fullWindow, NOW)).toBeNull();

    // 5h window with 110m elapsed and 68% used (32% left) -> projected run-out ~51.8m (< 190m left).
    const fastBurnWindow: ServerProviderUsageWindow = {
      id: "gemini-5h",
      kind: "session",
      label: "Gemini Models · 5-hour",
      usedPercent: 68,
      windowDurationMins: 300,
      resetsAt: new Date(NOW + 190 * MINUTE).toISOString(),
    };
    const fastSub = deriveWindowSubtitle(fastBurnWindow, NOW);
    expect(fastSub).toMatchObject({ kind: "runs-out", tone: "warning" });
    if (fastSub?.kind === "runs-out") {
      expect(Math.round(fastSub.ms / MINUTE)).toBe(52);
    }

    // Under-pace window -> shows calm reset countdown instead of run-out warning.
    const calmWindow: ServerProviderUsageWindow = {
      id: "codex-weekly",
      kind: "weekly",
      label: "Weekly",
      usedPercent: 20,
      windowDurationMins: 7 * 24 * 60,
      resetsAt: new Date(NOW + 2 * 24 * HOUR).toISOString(),
    };
    expect(deriveWindowSubtitle(calmWindow, NOW)).toEqual({
      kind: "resets",
      countdown: { kind: "in", ms: 2 * 24 * HOUR },
      tone: "muted",
    });

    // Exhausted 0% window -> danger-toned reset countdown.
    const exhaustedWindow: ServerProviderUsageWindow = {
      id: "codex-5h",
      kind: "session",
      label: "5-hour",
      usedPercent: 100,
      windowDurationMins: 300,
      resetsAt: new Date(NOW + 45 * MINUTE).toISOString(),
    };
    expect(deriveWindowSubtitle(exhaustedWindow, NOW)).toEqual({
      kind: "resets",
      countdown: { kind: "in", ms: 45 * MINUTE },
      tone: "danger",
    });
  });

  it("derives single-account pooled run-out estimates and shows next restoring reset for multi-account pools", () => {
    const window: ServerProviderUsageWindow = {
      id: "gemini-weekly",
      kind: "weekly",
      label: "Gemini Models · Weekly",
      usedPercent: 17,
      windowDurationMins: 7 * 24 * 60,
      // 108m elapsed out of 10080m -> 17% used is far ahead of ~1.07% elapsed; runs out in ~527m (8h47m)
      resetsAt: new Date(NOW + (10080 - 108) * MINUTE).toISOString(),
    };
    const singlePoolWindow = {
      id: "gemini-weekly",
      kind: "weekly",
      label: "Gemini Models · Weekly",
      usedPercent: 17,
      remainingPercent: 83,
      pace: "ahead",
      paceRemainingPercent: 99,
      members: [{ account: {} as never, window, refillPercent: 17 }],
      columns: [],
      resets: [
        {
          member: { account: {} as never, window, refillPercent: 17 },
          at: Date.parse(window.resetsAt!),
          restoresPercent: 17,
        },
      ],
    } as unknown as LimitPoolWindow;

    const sub = derivePoolWindowSubtitle(singlePoolWindow, NOW);
    expect(sub).toMatchObject({ kind: "runs-out", tone: "warning" });
    if (sub?.kind === "runs-out") {
      expect(Math.round(sub.ms / MINUTE)).toBe(527);
    }

    // Two equal 5h accounts at 100% (resets in 1m) and 90% (resets in 295m):
    // must report the upcoming 1m refill instead of forecasting a bogus run-out after the refill.
    const accountA: ServerProviderUsageWindow = {
      id: "primary",
      kind: "session",
      label: "5-hour",
      usedPercent: 100,
      windowDurationMins: 300,
      resetsAt: new Date(NOW + 1 * MINUTE).toISOString(),
    };
    const accountB: ServerProviderUsageWindow = {
      id: "primary",
      kind: "session",
      label: "5-hour",
      usedPercent: 90,
      windowDurationMins: 300,
      resetsAt: new Date(NOW + 295 * MINUTE).toISOString(),
    };
    const multiPoolWindow = {
      id: "session",
      kind: "session",
      label: "5-hour",
      usedPercent: 95,
      remainingPercent: 5,
      pace: "ahead",
      paceRemainingPercent: 49,
      members: [
        { account: {} as never, window: accountA, refillPercent: 100 },
        { account: {} as never, window: accountB, refillPercent: 90 },
      ],
      columns: [],
      resets: [
        {
          member: { account: {} as never, window: accountA, refillPercent: 100 },
          at: Date.parse(accountA.resetsAt!),
          restoresPercent: 50,
        },
        {
          member: { account: {} as never, window: accountB, refillPercent: 90 },
          at: Date.parse(accountB.resetsAt!),
          restoresPercent: 45,
        },
      ],
    } as unknown as LimitPoolWindow;

    expect(derivePoolWindowSubtitle(multiPoolWindow, NOW)).toEqual({
      kind: "resets",
      countdown: { kind: "in", ms: 1 * MINUTE },
      tone: "muted",
    });

    expect(compactDurationText("8h 47m")).toBe("8h47m");
    expect(compactDurationText("5d 2h")).toBe("5d2h");
    expect(compactDurationText("52m")).toBe("52m");
  });

  it("generates calibrated, seamless periodic dual-harmonic SVG wave paths", () => {
    const empty = buildLiquidWaveGeometry({ width: 80, height: 116, fillPercent: 0 });
    expect(empty.frontFillPath).toBe("");
    expect(empty.backFillPath).toBe("");
    expect(empty.gridLinesY).toEqual([29, 58, 87]);

    const mid = buildLiquidWaveGeometry({ width: 80, height: 116, fillPercent: 50 });
    expect(mid.period).toBe(80);
    expect(mid.svgWidth).toBe(160);
    expect(mid.surfaceY).toBe(58);
    // Start y at x=0 must match end y at x=2*period for a seamless horizontal scroll loop.
    const startY = Number(mid.frontStrokePath.match(/^M 0 ([\d.-]+)/)?.[1]);
    const endMatch = mid.frontStrokePath.match(/160 ([\d.-]+)$/);
    expect(endMatch).not.toBeNull();
    expect(Math.abs(startY - Number(endMatch![1]))).toBeLessThan(0.02);

    const full = buildLiquidWaveGeometry({ width: 80, height: 116, fillPercent: 100 });
    // 100% leaves top headroom so the liquid surface crest remains visible beneath the rim.
    expect(full.surfaceY).toBeGreaterThanOrEqual(6);
    expect(full.surfaceY).toBeLessThanOrEqual(11);
  });

  it("classifies tones and balanced column rows cleanly", () => {
    expect(resolveLiquidTone(83)).toBe("normal");
    expect(resolveLiquidTone(32)).toBe("normal");
    expect(resolveLiquidTone(30)).toBe("warning");
    expect(resolveLiquidTone(10)).toBe("danger");

    expect(partitionLiquidColumns([1, 2, 3, 4], 4)).toEqual([[1, 2, 3, 4]]);
    expect(partitionLiquidColumns([1, 2, 3, 4, 5], 4)).toEqual([
      [1, 2, 3],
      [4, 5],
    ]);
    expect(partitionLiquidColumns([1, 2, 3, 4, 5, 6], 4)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });
});

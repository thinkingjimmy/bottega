/**
 * [INPUT]: Synthetic model totals and daily/hourly usage snapshots.
 * [OUTPUT]: Unit test coverage for workbench partitioning, selection fallback, filtering, and sparkbars.
 * [POS]: Fast unit tests beside usageBreakdownWorkbench.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import type { DailyTotals, ModelTotals } from "@t3tools/shared/usageMerge";
import { describe, expect, it } from "vite-plus/test";

import {
  buildSparkbarSeries,
  modelBreakdownKey,
  partitionModelsForWorkbench,
  providerCountsForModels,
  resolveProviderFilter,
  resolveSelectedModel,
  resolveSelectedPeriod,
  rowMagnitudePercent,
} from "./usageBreakdownWorkbench.logic";

function makeModel(
  overrides: Partial<ModelTotals> & {
    readonly model: string;
    readonly provider?: UsageProviderKind;
  },
): ModelTotals {
  const costUsd = overrides.costUsd ?? 10;
  const totalTokens = overrides.totalTokens ?? 1_000_000;
  return {
    model: overrides.model,
    provider: overrides.provider ?? "codex",
    costUsd,
    totalTokens,
    tokens: overrides.tokens ?? {
      uncachedInputTokens: totalTokens * 0.2,
      cachedInputTokens: totalTokens * 0.7,
      cacheCreationTokens: 0,
      outputTokens: totalTokens * 0.1,
      reasoningTokens: 0,
    },
    records: overrides.records ?? 10,
    unpricedRecords: overrides.unpricedRecords ?? 0,
    unpricedTokens: overrides.unpricedTokens ?? 0,
    costShare: overrides.costShare ?? 0.5,
    tokenShare: overrides.tokenShare ?? 0.5,
  };
}

describe("partitionModelsForWorkbench", () => {
  it("folds sub-0.5% long-tail models when at least 2 models are in the tail", () => {
    const models = [
      makeModel({
        model: "gpt-6-astra",
        costUsd: 12714.56,
        costShare: 0.411,
        totalTokens: 8_800,
        tokenShare: 0.124,
      }),
      makeModel({
        model: "gpt-6.1-sol",
        costUsd: 7995.23,
        costShare: 0.258,
        totalTokens: 33_700,
        tokenShare: 0.475,
      }),
      makeModel({
        model: "gemini-4-neon",
        provider: "antigravity",
        costUsd: 4323.58,
        costShare: 0.14,
        totalTokens: 15_800,
        tokenShare: 0.222,
      }),
      makeModel({
        model: "gpt-6.2-astra",
        costUsd: 2526.12,
        costShare: 0.082,
        totalTokens: 3_070,
        tokenShare: 0.043,
      }),
      makeModel({
        model: "gpt-6.2-sol",
        costUsd: 2050.42,
        costShare: 0.066,
        totalTokens: 7_550,
        tokenShare: 0.106,
      }),
      makeModel({
        model: "gpt-6.3-astra",
        costUsd: 1299.42,
        costShare: 0.042,
        totalTokens: 2_020,
        tokenShare: 0.028,
      }),
      makeModel({
        model: "gemini-4-carbon",
        provider: "antigravity",
        costUsd: 32.48,
        costShare: 0.001,
        totalTokens: 61,
        tokenShare: 0.0009,
      }),
      makeModel({
        model: "gpt-5.6-sol",
        costUsd: 12.28,
        costShare: 0.0004,
        totalTokens: 8,
        tokenShare: 0.0001,
      }),
    ];

    const byCost = partitionModelsForWorkbench(models, "cost", "all");
    expect(byCost.primary.map((m) => m.model)).toEqual([
      "gpt-6-astra",
      "gpt-6.1-sol",
      "gemini-4-neon",
      "gpt-6.2-astra",
      "gpt-6.2-sol",
      "gpt-6.3-astra",
    ]);
    expect(byCost.tail.map((m) => m.model)).toEqual(["gemini-4-carbon", "gpt-5.6-sol"]);
    expect(byCost.tailSummary).toEqual({
      count: 2,
      costUsd: 44.76,
      totalTokens: 69,
      costShare: 0.0014,
      tokenShare: 0.001,
    });

    const byTokens = partitionModelsForWorkbench(models, "tokens", "all");
    expect(byTokens.primary[0]?.model).toBe("gpt-6.1-sol");
    expect(byTokens.peakValue).toBe(33_700);
  });

  it("does not fold single-item tails or when every row would be folded", () => {
    const oneTail = [
      ...Array.from({ length: 3 }, (_, index) =>
        makeModel({ model: `core-${index}`, costUsd: 100, costShare: 0.33 }),
      ),
      makeModel({ model: "tiny", costUsd: 0.1, costShare: 0.0001 }),
    ];
    expect(partitionModelsForWorkbench(oneTail, "cost", "all").tail).toEqual([]);

    const allTiny = Array.from({ length: 4 }, (_, index) =>
      makeModel({ model: `tiny-${index}`, costUsd: 0.01, costShare: 0.001 }),
    );
    const result = partitionModelsForWorkbench(allTiny, "cost", "all");
    expect(result.primary).toHaveLength(4);
    expect(result.tail).toEqual([]);
  });

  it("keeps unknown-cost models visible in primary rather than hiding them as zero-share tail", () => {
    const models = [
      ...Array.from({ length: 5 }, (_, index) =>
        makeModel({ model: `priced-${index}`, costUsd: 100, costShare: 0.2 }),
      ),
      makeModel({
        model: "unpriced-custom",
        costUsd: 0,
        costShare: 0,
        records: 4,
        unpricedRecords: 4,
        unpricedTokens: 500_000,
      }),
      makeModel({ model: "tail-a", costUsd: 0.1, costShare: 0.0002 }),
      makeModel({ model: "tail-b", costUsd: 0.05, costShare: 0.0001 }),
    ];

    const result = partitionModelsForWorkbench(models, "cost", "all");
    expect(result.primary.some((m) => m.model === "unpriced-custom")).toBe(true);
    expect(result.tail.map((m) => m.model)).toEqual(["tail-a", "tail-b"]);
  });
});

describe("selection, filters, and sparkbars", () => {
  it("falls back cleanly when the selected model or provider filter disappears", () => {
    const codex = makeModel({ model: "gpt-6", provider: "codex", costUsd: 50 });
    const anti = makeModel({ model: "gemini-4", provider: "antigravity", costUsd: 20 });

    expect(resolveSelectedModel([codex, anti], modelBreakdownKey(anti))?.model).toBe("gemini-4");
    expect(resolveSelectedModel([codex], modelBreakdownKey(anti))?.model).toBe("gpt-6");
    expect(resolveSelectedModel([], "codex:gpt-6")).toBeNull();

    const counts = providerCountsForModels([codex], ["codex", "antigravity"]);
    expect(counts).toEqual([{ provider: "codex", count: 1 }]);
    expect(resolveProviderFilter("antigravity", counts)).toBe("all");
  });

  it("resolves selected periods and builds normalized sparkbar series with peak detection", () => {
    const d1: DailyTotals = {
      day: "2026-12-18",
      costUsd: 100,
      totalTokens: 5_000,
      byProvider: new Map(),
    };
    const d2: DailyTotals = {
      day: "2026-12-19",
      costUsd: 250,
      totalTokens: 2_000,
      byProvider: new Map(),
    };
    expect(resolveSelectedPeriod([d2, d1], "2026-12-18")?.day).toBe("2026-12-18");
    expect(resolveSelectedPeriod([d2, d1], "2026-12-01")?.day).toBe("2026-12-19");

    const series = buildSparkbarSeries({
      periods: ["2026-12-17", "2026-12-18", "2026-12-19"],
      totals: [d1, d2],
      metric: "cost",
    });
    expect(series.peak).toEqual({ period: "2026-12-19", value: 250 });
    expect(
      series.points.map((p) => ({ period: p.period, isPeak: p.isPeak, h: p.heightPercent })),
    ).toEqual([
      { period: "2026-12-17", isPeak: false, h: 0 },
      { period: "2026-12-18", isPeak: false, h: 40 },
      { period: "2026-12-19", isPeak: true, h: 100 },
    ]);
    expect(rowMagnitudePercent(1, 1000)).toBe(2);
    expect(rowMagnitudePercent(0, 100)).toBe(0);
  });
});

/**
 * [INPUT]: Merged usage models, periods, active providers, and workbench selection/filter state.
 * [OUTPUT]: Pure helpers for model/period keys, sorting, long-tail folding, selection fallback, and sparkbars.
 * [POS]: Logic layer for UsageBreakdownWorkbench; tested without rendering.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import {
  isModelCostUnknown,
  type DailyTotals,
  type HourlyTotals,
  type ModelTotals,
} from "@t3tools/shared/usageMerge";
import { modelShare, sortModelsByTokens } from "~/components/usage/usageBreakdown";

export type BreakdownSortMetric = "cost" | "tokens";
export type BreakdownProviderFilter = "all" | UsageProviderKind;

/** Only fold low-usage models (<0.5% share) when at least two rows collapse into one. */
const WORKBENCH_TAIL_MIN_GROUP = 2;
const WORKBENCH_TAIL_SHARE_THRESHOLD = 0.005;

export interface WorkbenchTailSummary {
  readonly count: number;
  readonly costUsd: number;
  readonly totalTokens: number;
  readonly costShare: number;
  readonly tokenShare: number;
}

export interface PartitionedWorkbenchModels {
  readonly all: readonly ModelTotals[];
  readonly primary: readonly ModelTotals[];
  readonly tail: readonly ModelTotals[];
  readonly tailSummary: WorkbenchTailSummary | null;
  readonly peakValue: number;
}

export interface WorkbenchProviderCount {
  readonly provider: UsageProviderKind;
  readonly count: number;
}

export interface SparkbarPoint {
  readonly period: string;
  readonly value: number;
  readonly heightPercent: number;
  readonly isPeak: boolean;
}

export interface SparkbarSeries {
  readonly points: readonly SparkbarPoint[];
  readonly peak: { readonly period: string; readonly value: number } | null;
}

export function modelBreakdownKey(model: Pick<ModelTotals, "provider" | "model">): string {
  return `${model.provider}:${model.model}`;
}

export function periodBreakdownKey(period: DailyTotals | HourlyTotals): string {
  return "hourStart" in period ? period.hourStart : period.day;
}

export function providerCountsForModels(
  models: readonly ModelTotals[],
  providerOrder: readonly UsageProviderKind[],
): readonly WorkbenchProviderCount[] {
  const counts = new Map<UsageProviderKind, number>();
  for (const model of models) {
    counts.set(model.provider, (counts.get(model.provider) ?? 0) + 1);
  }
  return providerOrder
    .filter((provider) => (counts.get(provider) ?? 0) > 0)
    .map((provider) => ({ provider, count: counts.get(provider) ?? 0 }));
}

export function resolveProviderFilter(
  filter: BreakdownProviderFilter,
  providerCounts: readonly WorkbenchProviderCount[],
): BreakdownProviderFilter {
  if (filter === "all" || providerCounts.length <= 1) return "all";
  return providerCounts.some((entry) => entry.provider === filter) ? filter : "all";
}

function modelMetricValue(model: ModelTotals, sortBy: BreakdownSortMetric): number {
  if (sortBy === "tokens") return model.totalTokens;
  return isModelCostUnknown(model) ? 0 : model.costUsd;
}

/**
 * Filters, orders, and partitions models into primary rows and an optional folded long tail.
 * Never folds when fewer than two models would collapse or when every row would be folded away.
 * Expects cost-sorted input from `mergeUsage`.
 */
export function partitionModelsForWorkbench(
  models: readonly ModelTotals[],
  sortBy: BreakdownSortMetric,
  providerFilter: BreakdownProviderFilter,
): PartitionedWorkbenchModels {
  const filtered =
    providerFilter === "all" ? models : models.filter((model) => model.provider === providerFilter);
  const sorted = sortBy === "tokens" ? sortModelsByTokens(filtered) : filtered;
  const peakValue = sorted.reduce(
    (peak, model) => Math.max(peak, modelMetricValue(model, sortBy)),
    0,
  );

  const primary: ModelTotals[] = [];
  const tail: ModelTotals[] = [];
  for (const model of sorted) {
    const share = modelShare(model, sortBy);
    const isTail = share !== null && share < WORKBENCH_TAIL_SHARE_THRESHOLD;
    if (isTail) {
      tail.push(model);
    } else {
      primary.push(model);
    }
  }

  if (primary.length === 0 || tail.length < WORKBENCH_TAIL_MIN_GROUP) {
    return { all: sorted, primary: sorted, tail: [], tailSummary: null, peakValue };
  }

  const tailSummary: WorkbenchTailSummary = {
    count: tail.length,
    costUsd: tail.reduce((sum, model) => sum + model.costUsd, 0),
    totalTokens: tail.reduce((sum, model) => sum + model.totalTokens, 0),
    costShare: tail.reduce(
      (sum, model) => sum + (isModelCostUnknown(model) ? 0 : model.costShare),
      0,
    ),
    tokenShare: tail.reduce((sum, model) => sum + model.tokenShare, 0),
  };

  return { all: sorted, primary, tail, tailSummary, peakValue };
}

export function resolveSelectedModel(
  models: readonly ModelTotals[],
  selectedKey: string | null,
): ModelTotals | null {
  if (models.length === 0) return null;
  if (selectedKey !== null) {
    const match = models.find((model) => modelBreakdownKey(model) === selectedKey);
    if (match !== undefined) return match;
  }
  return models[0] ?? null;
}

export function resolveSelectedPeriod<T extends DailyTotals | HourlyTotals>(
  periods: readonly T[],
  selectedKey: string | null,
): T | null {
  if (periods.length === 0) return null;
  if (selectedKey !== null) {
    const match = periods.find((period) => periodBreakdownKey(period) === selectedKey);
    if (match !== undefined) return match;
  }
  return periods[0] ?? null;
}

export function rowMagnitudePercent(value: number, peak: number): number {
  if (value <= 0 || peak <= 0) return 0;
  return Math.min(100, Math.max(2, (value / peak) * 100));
}

export function buildSparkbarSeries(input: {
  readonly periods: readonly string[];
  readonly totals: readonly (DailyTotals | HourlyTotals)[];
  readonly metric: BreakdownSortMetric;
}): SparkbarSeries {
  const byPeriod = new Map<string, DailyTotals | HourlyTotals>();
  for (const entry of input.totals) {
    byPeriod.set(periodBreakdownKey(entry), entry);
  }

  const rawValues = input.periods.map((period) => {
    const entry = byPeriod.get(period);
    if (entry === undefined) return { period, value: 0 };
    return {
      period,
      value: input.metric === "tokens" ? entry.totalTokens : entry.costUsd,
    };
  });

  let peakIndex = -1;
  let peakValue = 0;
  for (let index = 0; index < rawValues.length; index += 1) {
    const item = rawValues[index];
    if (item !== undefined && item.value > peakValue) {
      peakValue = item.value;
      peakIndex = index;
    }
  }

  const points: SparkbarPoint[] = rawValues.map((item, index) => ({
    period: item.period,
    value: item.value,
    heightPercent:
      peakValue <= 0 || item.value <= 0
        ? 0
        : Math.min(100, Math.max(8, (item.value / peakValue) * 100)),
    isPeak: peakIndex === index && peakValue > 0,
  }));

  const peakItem = peakIndex >= 0 ? rawValues[peakIndex] : undefined;
  return {
    points,
    peak: peakItem !== undefined && peakValue > 0 ? peakItem : null,
  };
}

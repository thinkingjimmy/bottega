/**
 * [INPUT]: Merged usage models and periods, answered environments, chart window, and price-edit callback.
 * [OUTPUT]: UsageBreakdownWorkbench, a master-detail split workbench for Model and Day/Hour usage breakdowns.
 * [POS]: Replaces the flat Breakdown table and blocking model dialog on Settings → Usage.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import {
  mergeAnsweredUsage,
  type EnvironmentUsageStatus,
} from "@t3tools/client-runtime/state/usage-selection";
import {
  formatDayShort,
  formatHourShort,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@t3tools/shared/usageFormat";
import { formatRelativeHourShort } from "@t3tools/shared/usageFormatCopy";
import {
  isModelCostUnknown,
  type DailyTotals,
  type HourlyTotals,
  type MergedUsage,
  type ModelTotals,
} from "@t3tools/shared/usageMerge";
import { T, part, plural, useGT, useLocale, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, Maximize2Icon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import {
  breakdownHourLabel,
  cacheHitRate,
  costPerMillionTokens,
  costTypeSegments,
  modelShare,
  sortModelsByTokens,
  speedCostSegments,
  tokenTypeSegments,
} from "~/components/usage/usageBreakdown";
import {
  SpeedPremium,
  UsageModelDialog,
  type UsageChartWindow,
} from "~/components/usage/UsageModelDialog";
import { PROVIDER_ORDER, PROVIDER_PRESENTATION } from "~/components/usage/usageProviders";
import { UsageShareBar, type ShareSegment } from "~/components/usage/UsageShareBar";
import { cn } from "~/lib/utils";
import {
  buildSparkbarSeries,
  modelBreakdownKey,
  partitionModelsForWorkbench,
  periodBreakdownKey,
  providerCountsForModels,
  resolveProviderFilter,
  resolveSelectedModel,
  resolveSelectedPeriod,
  rowMagnitudePercent,
  type BreakdownProviderFilter,
  type BreakdownSortMetric,
  type SparkbarSeries,
} from "./usageBreakdownWorkbench.logic";

export interface UsageBreakdownWorkbenchProps {
  readonly merged: MergedUsage;
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly activeProviders: readonly UsageProviderKind[];
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly loadingProviders: ReadonlySet<UsageProviderKind>;
  readonly loadingPartial: boolean;
  readonly metric: BreakdownSortMetric;
  readonly chartWindow: UsageChartWindow;
  readonly onSetPrice: (model: string) => void;
}

function figureOpacityClass(loading: boolean): string {
  return cn("transition-opacity", loading && "opacity-40 delay-150");
}

function ProviderMark({
  provider,
  className,
}: {
  readonly provider: UsageProviderKind;
  readonly className: string;
}) {
  const presentation = PROVIDER_PRESENTATION[provider];
  return (
    <ProviderInstanceIcon
      driverKind={presentation.driverKind}
      displayName={presentation.label}
      iconClassName={className}
    />
  );
}

function WorkbenchSparkbars({
  title,
  series,
  color,
  loading,
  formatValue,
  formatPeriod,
  formatTooltipPeriod,
  onExpand,
}: {
  readonly title: string;
  readonly series: SparkbarSeries;
  readonly color: string;
  readonly loading: boolean;
  readonly formatValue: (value: number) => string;
  readonly formatPeriod: (period: string) => string;
  readonly formatTooltipPeriod: (period: string) => string;
  readonly onExpand?: () => void;
}) {
  const gt = useGT();
  const points = series.points;
  if (points.length === 0) return null;
  const dense = points.length > 35;
  const firstPeriod = points[0]?.period;
  const middlePeriod = points[Math.floor(points.length / 2)]?.period;
  const lastPeriod = points.at(-1)?.period;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", figureOpacityClass(loading))}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">{title}</span>
        <div className="ms-auto flex items-center gap-1.5">
          {series.peak !== null ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {gt`Peak ${{ value: formatValue(series.peak.value) }} · ${{ period: formatPeriod(series.peak.period) }}`}
            </span>
          ) : null}
          {onExpand ? (
            <SharedTooltipTrigger
              label={gt`Open detailed chart`}
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Open detailed chart`}
                  onClick={onExpand}
                >
                  <Maximize2Icon className="size-3" aria-hidden />
                </Button>
              }
            />
          ) : null}
        </div>
      </div>
      <div
        className={cn(
          "flex h-16 min-w-0 items-end border-b border-border/60 pb-1",
          dense ? "gap-px" : "gap-1",
        )}
      >
        {points.map((point) => (
          <SharedTooltipTrigger
            key={point.period}
            label={`${formatTooltipPeriod(point.period)} · ${formatValue(point.value)}`}
            render={
              <div className="flex h-full min-w-0 flex-1 items-end">
                <span
                  aria-hidden
                  className={cn("block w-full", dense ? "rounded-t-none" : "rounded-t-xs")}
                  style={{
                    height: point.heightPercent > 0 ? `${point.heightPercent}%` : "2px",
                    backgroundColor: point.isPeak
                      ? color
                      : point.heightPercent > 0
                        ? `color-mix(in oklab, ${color} 34%, var(--background))`
                        : "color-mix(in oklab, var(--muted-foreground) 16%, transparent)",
                  }}
                />
              </div>
            }
          />
        ))}
      </div>
      <div
        aria-hidden
        className="flex justify-between gap-2 text-2xs text-muted-foreground tabular-nums"
      >
        <span>{firstPeriod === undefined ? "" : formatPeriod(firstPeriod)}</span>
        <span>
          {middlePeriod === undefined || points.length < 3 ? "" : formatPeriod(middlePeriod)}
        </span>
        <span>{lastPeriod === undefined || points.length < 2 ? "" : formatPeriod(lastPeriod)}</span>
      </div>
    </div>
  );
}

function ModelInspector({
  model,
  environments,
  sortBy,
  chartWindow,
  loading,
  onExpandChart,
  onSetPrice,
}: {
  readonly model: ModelTotals;
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly sortBy: BreakdownSortMetric;
  readonly chartWindow: UsageChartWindow;
  readonly loading: boolean;
  readonly onExpandChart: () => void;
  readonly onSetPrice: (model: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();
  const usage = mergeAnsweredUsage(
    environments,
    (bucket) => bucket.provider === model.provider && bucket.model === model.model,
  );
  const presentation = PROVIDER_PRESENTATION[model.provider];
  const costUnknown = isModelCostUnknown(model);
  const hitRate = cacheHitRate(model);
  const perMillion = costPerMillionTokens(model);
  const trendMetric: BreakdownSortMetric = costUnknown ? "tokens" : sortBy;
  const shownHourly = chartWindow.resolution === "hour";
  const sparkbars = buildSparkbarSeries({
    periods: shownHourly ? chartWindow.hours : chartWindow.days,
    totals: shownHourly ? usage.hourly : usage.daily,
    metric: trendMetric,
  });

  const formatPeriod = (period: string) =>
    shownHourly
      ? formatHourShort(period, chartWindow.timeZone, chartWindow.hour12, locale)
      : formatDayShort(period, locale);
  const formatTooltipPeriod = (period: string) =>
    shownHourly && chartWindow.referenceTime !== undefined
      ? formatRelativeHourShort(
          period,
          chartWindow.referenceTime,
          chartWindow.timeZone,
          chartWindow.hour12,
          m,
          locale,
        )
      : formatPeriod(period);
  const formatTrendValue = (value: number) =>
    trendMetric === "tokens" ? formatTokens(value, locale) : formatUsd(value, locale);
  const trendTitle = shownHourly
    ? trendMetric === "tokens"
      ? gt`Hourly processed tokens`
      : gt`Hourly cost`
    : trendMetric === "tokens"
      ? gt`Daily processed tokens`
      : gt`Daily cost`;

  return (
    <div
      aria-label={gt`Selected model details`}
      className="flex min-w-0 flex-col gap-4 bg-muted/15 p-4 sm:p-5"
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <ProviderMark provider={model.provider} className="size-4 shrink-0" />
          <h3 className="min-w-0 truncate font-mono text-base font-semibold text-foreground">
            {model.model}
          </h3>
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          {presentation.label}
          {costUnknown
            ? ""
            : ` · ${gt`${{ share: formatPercent(model.costShare, undefined, locale) }} of cost`}`}
        </p>
      </div>

      <dl className={cn("grid grid-cols-2 border-y border-border/60", figureOpacityClass(loading))}>
        <div className="flex min-w-0 flex-col gap-0.5 border-e border-b border-border/60 py-2.5 pe-3">
          <dt className="text-xs text-muted-foreground">
            <T>Cost</T>
          </dt>
          <dd className="truncate font-mono text-base font-semibold text-foreground tabular-nums @sm/usage:text-lg">
            {costUnknown ? (
              <span className="font-sans text-sm font-medium text-muted-foreground">
                <T>Unpriced</T>
              </span>
            ) : (
              formatUsd(model.costUsd, locale)
            )}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-b border-border/60 py-2.5 ps-3.5">
          <dt className="text-xs text-muted-foreground">
            <T>Tokens</T>
          </dt>
          <dd className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 tabular-nums">
            <span className="font-mono text-base font-semibold text-foreground @sm/usage:text-lg">
              {formatTokens(model.totalTokens, locale)}
            </span>
            <span className="text-xs text-muted-foreground">
              {formatPercent(model.tokenShare, undefined, locale)}
            </span>
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-e border-border/60 py-2.5 pe-3">
          <dt className="text-xs text-muted-foreground">
            <T>Per 1M tokens</T>
          </dt>
          <dd className="truncate font-mono text-base font-semibold text-foreground tabular-nums">
            {perMillion === null ? "-" : formatUsd(perMillion, locale)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 py-2.5 ps-3.5">
          <dt className="text-xs text-muted-foreground">
            <T>Cache hit</T>
          </dt>
          <dd className="truncate font-mono text-base font-semibold text-foreground tabular-nums">
            {hitRate === null ? "-" : formatPercent(hitRate, undefined, locale)}
          </dd>
        </div>
      </dl>

      <WorkbenchSparkbars
        title={trendTitle}
        series={sparkbars}
        color={presentation.color}
        loading={loading}
        formatValue={formatTrendValue}
        formatPeriod={formatPeriod}
        formatTooltipPeriod={formatTooltipPeriod}
        onExpand={onExpandChart}
      />

      <div className={cn("flex flex-col gap-4", figureOpacityClass(loading))}>
        {costUnknown ? null : (
          <UsageShareBar
            label={gt`Cost by type`}
            segments={costTypeSegments(usage.categoryCost)}
            format={(value: number) => formatUsd(value, locale)}
          />
        )}
        <UsageShareBar
          label={gt`Tokens by type`}
          segments={tokenTypeSegments(model.tokens)}
          format={(value) => formatTokens(value, locale)}
        />
        {usage.speedCost.fast + usage.speedCost.ultrafast > 0 ? (
          <UsageShareBar
            label={gt`Cost by speed`}
            segments={speedCostSegments(usage.speedCost)}
            format={(value: number) => formatUsd(value, locale)}
            aside={<SpeedPremium premiumUsd={usage.speedCost.premium} />}
          />
        ) : null}
      </div>

      {/* Match existing UsageModelDialog condition: only show Set price when tokens lack known prices. */}
      {model.unpricedTokens > 0 ? (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <span className="min-w-0 flex-1 text-xs text-muted-foreground">
            {gt`${plural(
              { n: Math.round(model.unpricedTokens) },
              {
                one: part`${{ tokens: formatTokens(model.unpricedTokens, locale) }} token has no known price`,
                other: part`${{ tokens: formatTokens(model.unpricedTokens, locale) }} tokens have no known price`,
              },
            )}`}
          </span>
          <Button size="sm" variant="outline" onClick={() => onSetPrice(model.model)}>
            <T>Set price</T>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function PeriodInspector({
  period,
  periodLabel,
  environments,
  activeProviders,
  hiddenProviders,
  metric,
  loading,
  onSelectModel,
}: {
  readonly period: DailyTotals | HourlyTotals;
  readonly periodLabel: string;
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly activeProviders: readonly UsageProviderKind[];
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly metric: BreakdownSortMetric;
  readonly loading: boolean;
  readonly onSelectModel: (key: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const isHourly = "hourStart" in period;
  const periodUsage = mergeAnsweredUsage(environments, (bucket) => {
    if (hiddenProviders.has(bucket.provider)) return false;
    return isHourly ? bucket.hourStart === period.hourStart : bucket.day === period.day;
  });

  const providerSegments: ShareSegment[] = activeProviders
    .map((provider) => {
      const totals = period.byProvider.get(provider);
      const value =
        totals === undefined ? 0 : metric === "tokens" ? totals.totalTokens : totals.costUsd;
      return {
        label: PROVIDER_PRESENTATION[provider].label,
        value,
        color: PROVIDER_PRESENTATION[provider].color,
      };
    })
    .filter((segment) => segment.value > 0);

  const topModels = (
    metric === "tokens" ? sortModelsByTokens(periodUsage.models) : periodUsage.models
  ).slice(0, 5);
  const formatMetric = (value: number) =>
    metric === "tokens" ? formatTokens(value, locale) : formatUsd(value, locale);

  return (
    <div
      aria-label={gt`Selected period details`}
      className="flex min-w-0 flex-col gap-4 bg-muted/15 p-4 sm:p-5"
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="text-base font-semibold text-foreground">{periodLabel}</h3>
        <p className="text-xs text-muted-foreground">
          <T>Provider mix and top models</T>
        </p>
      </div>

      <dl className={cn("grid grid-cols-2 border-y border-border/60", figureOpacityClass(loading))}>
        <div className="flex min-w-0 flex-col gap-0.5 border-e border-border/60 py-2.5 pe-3">
          <dt className="text-xs text-muted-foreground">
            <T>Total</T>
          </dt>
          <dd className="truncate font-mono text-base font-semibold text-foreground tabular-nums @sm/usage:text-lg">
            {formatUsd(period.costUsd, locale)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 py-2.5 ps-3.5">
          <dt className="text-xs text-muted-foreground">
            <T>Tokens</T>
          </dt>
          <dd className="truncate font-mono text-base font-semibold text-foreground tabular-nums @sm/usage:text-lg">
            {formatTokens(period.totalTokens, locale)}
          </dd>
        </div>
      </dl>

      {providerSegments.length > 0 ? (
        <div className={figureOpacityClass(loading)}>
          <UsageShareBar
            label={gt`By provider`}
            segments={providerSegments}
            format={formatMetric}
          />
        </div>
      ) : null}

      {topModels.length > 0 ? (
        <div className={cn("flex min-w-0 flex-col gap-2", figureOpacityClass(loading))}>
          <h4 className="text-sm font-medium text-foreground">
            <T>Top models</T>
          </h4>
          <div className="flex flex-col divide-y divide-border/50 border-t border-border/60">
            {topModels.map((model) => {
              const key = modelBreakdownKey(model);
              const unknown = isModelCostUnknown(model);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectModel(key)}
                  className="flex min-w-0 items-center justify-between gap-3 py-2 text-start transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ProviderMark provider={model.provider} className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate font-mono text-xs text-foreground">
                      {model.model}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-baseline gap-2.5 font-mono text-xs tabular-nums">
                    <span className="text-foreground">
                      {unknown ? (
                        <span className="font-sans text-muted-foreground">
                          <T>Unpriced</T>
                        </span>
                      ) : (
                        formatUsd(model.costUsd, locale)
                      )}
                    </span>
                    <span className="w-12 text-end text-muted-foreground">
                      {formatTokens(model.totalTokens, locale)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {periodUsage.totalTokens > 0 ? (
        <div className={figureOpacityClass(loading)}>
          {metric === "tokens" ? (
            <UsageShareBar
              label={gt`Tokens by type`}
              segments={tokenTypeSegments(periodUsage)}
              format={(value) => formatTokens(value, locale)}
            />
          ) : (
            <UsageShareBar
              label={gt`Cost by type`}
              segments={costTypeSegments(periodUsage.categoryCost)}
              format={(value: number) => formatUsd(value, locale)}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

function ModelRailRow({
  model,
  rank,
  sortBy,
  peakValue,
  isSelected,
  loading,
  muted,
  onSelect,
}: {
  readonly model: ModelTotals;
  readonly rank: number;
  readonly sortBy: BreakdownSortMetric;
  readonly peakValue: number;
  readonly isSelected: boolean;
  readonly loading: boolean;
  readonly muted: boolean;
  readonly onSelect: () => void;
}) {
  const locale = useLocale();
  const costUnknown = isModelCostUnknown(model);
  const rawValue = sortBy === "tokens" ? model.totalTokens : costUnknown ? 0 : model.costUsd;
  const magnitude = rowMagnitudePercent(rawValue, peakValue);
  const share = modelShare(model, sortBy);
  const providerColor = PROVIDER_PRESENTATION[model.provider].color;
  const primaryText =
    sortBy === "tokens"
      ? formatTokens(model.totalTokens, locale)
      : costUnknown
        ? null
        : formatUsd(model.costUsd, locale);
  const secondaryText =
    sortBy === "tokens"
      ? costUnknown
        ? null
        : formatUsd(model.costUsd, locale)
      : formatTokens(model.totalTokens, locale);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={cn(
        "relative flex min-w-0 shrink-0 items-center justify-between gap-3 overflow-hidden px-3.5 py-2.5 text-start transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
        isSelected ? "bg-muted/80" : "hover:bg-muted/45",
      )}
    >
      {magnitude > 0 ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 start-0 transition-[width] duration-150 ease-out",
            figureOpacityClass(loading),
          )}
          style={{
            width: `${magnitude}%`,
            backgroundColor: providerColor,
            opacity: isSelected ? 0.12 : 0.065,
          }}
        />
      ) : null}

      <span className="relative z-10 flex min-w-0 flex-1 items-center gap-2">
        <span className="w-4 shrink-0 text-xs text-muted-foreground tabular-nums">{rank}</span>
        <ProviderMark provider={model.provider} className="size-3.5 shrink-0" />
        <span
          className={cn(
            "min-w-0 truncate font-mono text-sm",
            muted ? "font-normal text-muted-foreground" : "font-medium text-foreground",
          )}
        >
          {model.model}
        </span>
      </span>

      <span
        className={cn(
          "relative z-10 flex shrink-0 items-baseline gap-3 font-mono tabular-nums",
          figureOpacityClass(loading),
        )}
      >
        <span
          className={cn(
            "text-end text-sm",
            muted ? "font-normal text-muted-foreground" : "font-medium text-foreground",
          )}
        >
          {primaryText ?? (
            <span className="font-sans text-xs text-muted-foreground">
              <T>Unpriced</T>
            </span>
          )}
        </span>
        <span className="hidden w-11 text-end text-xs text-muted-foreground @md/usage:inline">
          {share === null ? "" : formatPercent(share, undefined, locale)}
        </span>
        <span className="hidden w-16 text-end text-xs text-muted-foreground @sm/usage:inline">
          {secondaryText ?? (
            <span className="font-sans text-muted-foreground">
              <T>Unpriced</T>
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

export function UsageBreakdownWorkbench({
  merged,
  environments,
  activeProviders,
  hiddenProviders,
  loadingProviders,
  loadingPartial,
  metric,
  chartWindow,
  onSetPrice,
}: UsageBreakdownWorkbenchProps) {
  const gt = useGT();
  const locale = useLocale();
  const [breakdown, setBreakdown] = useState<"model" | "time">("model");
  const [providerFilterState, setProviderFilterState] = useState<BreakdownProviderFilter>("all");
  const [sortOverride, setSortOverride] = useState<{
    readonly forMetric: BreakdownSortMetric;
    readonly value: BreakdownSortMetric;
  } | null>(null);
  const [selectedModelKey, setSelectedModelKey] = useState<string | null>(null);
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(null);
  const [expandedModelKey, setExpandedModelKey] = useState<string | null>(null);
  const [tailExpanded, setTailExpanded] = useState(false);
  const pendingPriceModel = useRef<string | null>(null);

  const expandedModel =
    expandedModelKey === null
      ? undefined
      : merged.models.find((model) => modelBreakdownKey(model) === expandedModelKey);
  if (expandedModelKey !== null && expandedModel === undefined) {
    setExpandedModelKey(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the price editor after the detail dialog releases focus
  useLayoutEffect(() => {
    if (expandedModel !== undefined || pendingPriceModel.current === null) return;
    const target = pendingPriceModel.current;
    pendingPriceModel.current = null;
    onSetPrice(target);
  }, [expandedModel, onSetPrice]);

  const shownHourly = chartWindow.resolution === "hour";
  const effectiveSort = sortOverride?.forMetric === metric ? sortOverride.value : metric;
  const providerCounts = providerCountsForModels(merged.models, PROVIDER_ORDER);
  const activeProviderFilter = resolveProviderFilter(providerFilterState, providerCounts);

  const partitioned = partitionModelsForWorkbench(
    merged.models,
    effectiveSort,
    activeProviderFilter,
  );
  const visibleModels = tailExpanded ? partitioned.all : partitioned.primary;
  const selectedModel = resolveSelectedModel(visibleModels, selectedModelKey);
  const selectedModelId = selectedModel === null ? null : modelBreakdownKey(selectedModel);

  const breakdownPeriods: readonly (DailyTotals | HourlyTotals)[] = (
    shownHourly ? merged.hourly : merged.daily
  ).toReversed();
  const selectedPeriod = resolveSelectedPeriod(breakdownPeriods, selectedPeriodKey);
  const selectedPeriodId = selectedPeriod === null ? null : periodBreakdownKey(selectedPeriod);
  const periodPeak = breakdownPeriods.reduce(
    (peak, period) => Math.max(peak, metric === "tokens" ? period.totalTokens : period.costUsd),
    0,
  );

  const formatPeriodLabel = (period: DailyTotals | HourlyTotals) =>
    "hourStart" in period
      ? breakdownHourLabel(
          period.hourStart,
          chartWindow.hours,
          chartWindow.timeZone,
          chartWindow.hour12,
          locale,
        )
      : formatDayShort(period.day, locale);

  const tailSummary = partitioned.tailSummary;
  const tailSummaryLabel =
    tailSummary === null
      ? ""
      : tailExpanded
        ? gt`${plural(
            { count: tailSummary.count },
            {
              one: part`Hide ${{ count: tailSummary.count }} low-usage model`,
              other: part`Hide ${{ count: tailSummary.count }} low-usage models`,
            },
          )}`
        : gt`${plural(
            { count: tailSummary.count },
            {
              one: part`Show ${{ count: tailSummary.count }} more low-usage model`,
              other: part`Show ${{ count: tailSummary.count }} more low-usage models`,
            },
          )}`;

  const periodCountLabel = shownHourly
    ? gt`${plural(
        { count: breakdownPeriods.length },
        {
          one: part`${{ count: breakdownPeriods.length }} hour`,
          other: part`${{ count: breakdownPeriods.length }} hours`,
        },
      )}`
    : gt`${plural(
        { count: breakdownPeriods.length },
        {
          one: part`${{ count: breakdownPeriods.length }} day`,
          other: part`${{ count: breakdownPeriods.length }} days`,
        },
      )}`;

  const isEmpty =
    breakdown === "model" ? partitioned.all.length === 0 : breakdownPeriods.length === 0;

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-foreground">
          <T>Breakdown</T>
        </h2>
        <ToggleGroup
          aria-label={gt`Usage breakdown`}
          variant="segmented"
          value={[breakdown]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "model" || value === "time") setBreakdown(value);
          }}
        >
          {(
            [
              { value: "model", label: gt`Model` },
              { value: "time", label: shownHourly ? gt`Hour` : gt`Day` },
            ] as const
          ).map((option) => (
            <Toggle key={option.value} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>

      {isEmpty ? (
        <div className="rounded-xl border border-border/60 bg-card/40 py-8 text-center text-sm text-muted-foreground">
          <T>No activity in this window.</T>
        </div>
      ) : (
        <div className="grid min-w-0 grid-cols-1 overflow-hidden rounded-xl border border-border/60 bg-card/40 @3xl/usage:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          {/* Left Rail: Ranked Selector List */}
          <div className="flex min-w-0 flex-col border-b border-border/60 @3xl/usage:border-e @3xl/usage:border-b-0">
            {breakdown === "model" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-2">
                {providerCounts.length > 1 ? (
                  <div
                    role="group"
                    aria-label={gt`Filter models by provider`}
                    className="flex flex-wrap items-center gap-1"
                  >
                    <button
                      type="button"
                      aria-pressed={activeProviderFilter === "all"}
                      onClick={() => setProviderFilterState("all")}
                      className={cn(
                        "rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                        activeProviderFilter === "all"
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      {gt`All ${{ count: merged.models.length }}`}
                    </button>
                    {providerCounts.map(({ provider, count }) => (
                      <button
                        key={provider}
                        type="button"
                        aria-pressed={activeProviderFilter === provider}
                        onClick={() => setProviderFilterState(provider)}
                        className={cn(
                          "rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                          activeProviderFilter === provider
                            ? "bg-accent text-foreground"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                        )}
                      >
                        {`${PROVIDER_PRESENTATION[provider].label} ${count}`}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {gt`${plural(
                      { count: partitioned.all.length },
                      {
                        one: part`${{ count: partitioned.all.length }} model`,
                        other: part`${{ count: partitioned.all.length }} models`,
                      },
                    )}`}
                  </span>
                )}

                <div
                  role="group"
                  aria-label={gt`Sort models`}
                  className="ms-auto flex items-center gap-1 text-xs"
                >
                  <button
                    type="button"
                    aria-pressed={effectiveSort === "cost"}
                    onClick={() => setSortOverride({ forMetric: metric, value: "cost" })}
                    className={cn(
                      "rounded-sm px-1.5 py-0.5 transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                      effectiveSort === "cost"
                        ? "font-medium text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <T>By cost</T>
                  </button>
                  <span aria-hidden className="text-border">
                    /
                  </span>
                  <button
                    type="button"
                    aria-pressed={effectiveSort === "tokens"}
                    onClick={() => setSortOverride({ forMetric: metric, value: "tokens" })}
                    className={cn(
                      "rounded-sm px-1.5 py-0.5 transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                      effectiveSort === "tokens"
                        ? "font-medium text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <T>By tokens</T>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3.5 py-2 text-xs text-muted-foreground">
                <span className="tabular-nums">{periodCountLabel}</span>
                <span>
                  <T>Total</T> · <T>Tokens</T>
                </span>
              </div>
            )}

            <div className="flex max-h-72 min-w-0 flex-1 flex-col divide-y divide-border/50 overflow-y-auto @3xl/usage:max-h-136">
              {breakdown === "model" ? (
                <>
                  {partitioned.primary.map((model, index) => {
                    const key = modelBreakdownKey(model);
                    return (
                      <ModelRailRow
                        key={key}
                        model={model}
                        rank={index + 1}
                        sortBy={effectiveSort}
                        peakValue={partitioned.peakValue}
                        isSelected={selectedModelId === key}
                        loading={loadingProviders.has(model.provider)}
                        muted={false}
                        onSelect={() => setSelectedModelKey(key)}
                      />
                    );
                  })}

                  {tailSummary !== null ? (
                    <>
                      <button
                        type="button"
                        aria-expanded={tailExpanded}
                        onClick={() => {
                          if (
                            tailExpanded &&
                            selectedModelId !== null &&
                            partitioned.tail.some(
                              (model) => modelBreakdownKey(model) === selectedModelId,
                            )
                          ) {
                            setSelectedModelKey(null);
                          }
                          setTailExpanded((value) => !value);
                        }}
                        className="flex min-w-0 shrink-0 items-center justify-between gap-3 bg-muted/25 px-3.5 py-2.5 text-start text-xs transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                          {tailExpanded ? (
                            <ChevronDownIcon
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                          ) : (
                            <ChevronRightIcon
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                          )}
                          <span className="truncate">{tailSummaryLabel}</span>
                        </span>
                        <span className="flex shrink-0 items-baseline gap-2.5 font-mono text-muted-foreground tabular-nums">
                          <span>
                            {effectiveSort === "tokens"
                              ? `${formatTokens(tailSummary.totalTokens, locale)} · ${formatPercent(
                                  tailSummary.tokenShare,
                                  undefined,
                                  locale,
                                )}`
                              : `${formatUsd(tailSummary.costUsd, locale)} · ${formatPercent(
                                  tailSummary.costShare,
                                  undefined,
                                  locale,
                                )}`}
                          </span>
                        </span>
                      </button>

                      {tailExpanded
                        ? partitioned.tail.map((model, index) => {
                            const key = modelBreakdownKey(model);
                            return (
                              <ModelRailRow
                                key={key}
                                model={model}
                                rank={partitioned.primary.length + index + 1}
                                sortBy={effectiveSort}
                                peakValue={partitioned.peakValue}
                                isSelected={selectedModelId === key}
                                loading={loadingProviders.has(model.provider)}
                                muted
                                onSelect={() => setSelectedModelKey(key)}
                              />
                            );
                          })
                        : null}
                    </>
                  ) : null}
                </>
              ) : (
                breakdownPeriods.map((period) => {
                  const key = periodBreakdownKey(period);
                  const isSelected = selectedPeriodId === key;
                  const value = metric === "tokens" ? period.totalTokens : period.costUsd;
                  const magnitude = rowMagnitudePercent(value, periodPeak);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedPeriodKey(key)}
                      className={cn(
                        "relative flex min-w-0 shrink-0 items-center justify-between gap-3 overflow-hidden px-3.5 py-2.5 text-start transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                        isSelected ? "bg-muted/80" : "hover:bg-muted/45",
                      )}
                    >
                      {magnitude > 0 ? (
                        <span
                          aria-hidden
                          className={cn(
                            "pointer-events-none absolute inset-y-0 start-0 bg-foreground transition-[width] duration-150 ease-out",
                            figureOpacityClass(loadingPartial),
                          )}
                          style={{
                            width: `${magnitude}%`,
                            opacity: isSelected ? 0.1 : 0.055,
                          }}
                        />
                      ) : null}
                      <span className="relative z-10 text-sm font-medium text-foreground">
                        {formatPeriodLabel(period)}
                      </span>
                      <span
                        className={cn(
                          "relative z-10 flex shrink-0 items-baseline gap-3 font-mono tabular-nums",
                          figureOpacityClass(loadingPartial),
                        )}
                      >
                        <span className="text-sm font-medium text-foreground">
                          {formatUsd(period.costUsd, locale)}
                        </span>
                        <span className="w-14 text-end text-xs text-muted-foreground">
                          {formatTokens(period.totalTokens, locale)}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Live Inspector */}
          {breakdown === "model" && selectedModel !== null ? (
            <ModelInspector
              model={selectedModel}
              environments={environments}
              sortBy={effectiveSort}
              chartWindow={chartWindow}
              loading={loadingProviders.has(selectedModel.provider)}
              onExpandChart={() => setExpandedModelKey(modelBreakdownKey(selectedModel))}
              onSetPrice={onSetPrice}
            />
          ) : breakdown === "time" && selectedPeriod !== null ? (
            <PeriodInspector
              period={selectedPeriod}
              periodLabel={formatPeriodLabel(selectedPeriod)}
              environments={environments}
              activeProviders={activeProviders}
              hiddenProviders={hiddenProviders}
              metric={metric}
              loading={loadingPartial}
              onSelectModel={(key) => {
                const nextPartition = partitionModelsForWorkbench(
                  merged.models,
                  effectiveSort,
                  "all",
                );
                if (nextPartition.tail.some((model) => modelBreakdownKey(model) === key)) {
                  setTailExpanded(true);
                }
                setSelectedModelKey(key);
                setProviderFilterState("all");
                setBreakdown("model");
              }}
            />
          ) : null}
        </div>
      )}

      {expandedModel !== undefined ? (
        <UsageModelDialog
          model={expandedModel}
          environments={environments}
          metric={effectiveSort}
          chartWindow={chartWindow}
          onSetPrice={() => {
            pendingPriceModel.current = expandedModel.model;
            setExpandedModelKey(null);
          }}
          onClose={() => setExpandedModelKey(null)}
        />
      ) : null}
    </section>
  );
}

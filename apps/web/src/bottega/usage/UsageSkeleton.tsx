/**
 * [INPUT]: The Usage page's metric and resolution, and its shared layouts.
 * [OUTPUT]: UsageSkeleton for the whole report and UsageChartSkeleton for its chart alone.
 * [POS]: Placeholders that keep the Usage report's real shapes and labels while figures load.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT } from "gt-react";

import { Skeleton } from "~/components/ui/skeleton";
import { PROVIDER_ORDER } from "~/components/usage/usageProviders";
import { cn } from "~/lib/utils";
import {
  USAGE_CHART_LAYOUT,
  USAGE_OVERVIEW_LAYOUT,
  USAGE_SUMMARY_LAYOUT,
  USAGE_TOTALS_LAYOUT,
} from "./usageLayout";

type UsageSkeletonMetric = "cost" | "tokens";

// A fixed outline, so the placeholder never shifts between renders.
const AREA_HEIGHTS = [
  0.32, 0.4, 0.36, 0.52, 0.47, 0.58, 0.44, 0.38, 0.5, 0.62, 0.55, 0.7, 0.6, 0.48, 0.42, 0.56, 0.66,
  0.74, 0.63, 0.5, 0.46, 0.58, 0.68, 0.6, 0.52, 0.64, 0.72, 0.66, 0.57, 0.62,
];
const AREA_PATH = (() => {
  const step = 960 / (AREA_HEIGHTS.length - 1);
  const points = AREA_HEIGHTS.map((height, index) => `${index * step},${260 - height * 240}`);
  return `M0,260 L${points.join(" L")} L960,260 Z`;
})();
// Name and share-bar placeholders of falling length, like a ranked list.
const MODEL_ROWS = [
  {
    rank: 1,
    name: <Skeleton className="h-3.5 w-32" />,
    bar: <Skeleton shape="pill" className="mt-1.5 h-0.5 w-48" />,
  },
  {
    rank: 2,
    name: <Skeleton className="h-3.5 w-40" />,
    bar: <Skeleton shape="pill" className="mt-1.5 h-0.5 w-36" />,
  },
  {
    rank: 3,
    name: <Skeleton className="h-3.5 w-24" />,
    bar: <Skeleton shape="pill" className="mt-1.5 h-0.5 w-28" />,
  },
  {
    rank: 4,
    name: <Skeleton className="h-3.5 w-36" />,
    bar: <Skeleton shape="pill" className="mt-1.5 h-0.5 w-20" />,
  },
  {
    rank: 5,
    name: <Skeleton className="h-3.5 w-28" />,
    bar: <Skeleton shape="pill" className="mt-1.5 h-0.5 w-12" />,
  },
];

function useChartTitle(metric: UsageSkeletonMetric, hourly: boolean) {
  const gt = useGT();
  if (hourly) return metric === "tokens" ? gt`Hourly processed tokens` : gt`Hourly cost`;
  return metric === "tokens" ? gt`Daily processed tokens` : gt`Daily cost`;
}

/** The chart's frame: title, tick gutter, gridlines and an area outline. `still` stops the pulse while nothing loads. */
export function UsageChartSkeleton({
  metric,
  hourly,
  still = false,
}: {
  readonly metric: UsageSkeletonMetric;
  readonly hourly: boolean;
  readonly still?: boolean;
}) {
  const title = useChartTitle(metric, hourly);
  const motion = still ? "still" : "pulse";
  return (
    <div aria-hidden className={USAGE_CHART_LAYOUT}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">{title}</h2>
        <Skeleton motion={motion} className="h-3 w-28" />
      </div>
      <div className="grid grid-cols-[fit-content(50%)_minmax(0,1fr)] gap-x-2 gap-y-1">
        <div className="flex h-56 min-w-14 flex-col items-end justify-between">
          <Skeleton motion={motion} className="h-2 w-8" />
          <Skeleton motion={motion} className="h-2 w-7" />
          <Skeleton motion={motion} className="h-2 w-8" />
          <Skeleton motion={motion} className="h-2 w-6" />
          <Skeleton motion={motion} className="h-2 w-2" />
        </div>
        <div className="relative h-56 min-w-0">
          {[0, 25, 50, 75, 100].map((top) => (
            <div
              key={top}
              className="absolute inset-x-0 border-t border-border"
              style={{ top: `${top}%` }}
            />
          ))}
          <svg
            className="absolute inset-0 size-full"
            viewBox="0 0 960 260"
            preserveAspectRatio="none"
          >
            <path
              d={AREA_PATH}
              className={cn(
                "fill-muted-foreground/15",
                still ? undefined : "motion-safe:animate-skeleton",
              )}
            />
          </svg>
        </div>
        <div className="col-start-2 flex justify-between gap-2">
          <Skeleton motion={motion} className="h-2 w-10" />
          <Skeleton motion={motion} className="h-2 w-10" />
          <Skeleton motion={motion} className="h-2 w-10" />
        </div>
      </div>
    </div>
  );
}

/** The whole report while its first figures load. Only the figures are placeholders; labels are real. */
export function UsageSkeleton({
  metric,
  hourly,
}: {
  readonly metric: UsageSkeletonMetric;
  readonly hourly: boolean;
}) {
  const gt = useGT();
  const totals = [
    gt`Processed tokens`,
    gt`Cached input`,
    gt`Uncached input`,
    gt({ context: "output tokens" })`Output`,
    gt`Cache savings`,
  ];
  return (
    <div aria-busy className="flex flex-col gap-6">
      <section className={USAGE_OVERVIEW_LAYOUT}>
        <div className={USAGE_SUMMARY_LAYOUT}>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-3 w-32" />
          </div>
          {PROVIDER_ORDER.slice(0, 3).map((provider) => (
            <div key={provider} className="flex flex-col gap-1.5">
              <div className="flex min-h-5 items-center justify-between gap-4">
                <span className="flex items-center gap-2">
                  <Skeleton shape="pill" className="size-4 shrink-0" />
                  <Skeleton className="h-3.5 w-20" />
                </span>
                <Skeleton className="h-3.5 w-14" />
              </div>
              <Skeleton className="h-3 w-40" />
            </div>
          ))}
        </div>
        <UsageChartSkeleton metric={metric} hourly={hourly} />
      </section>

      <section>
        <h2 className="sr-only">
          <T>Totals</T>
        </h2>
        <dl className={USAGE_TOTALS_LAYOUT}>
          {totals.map((label) => (
            <div key={label} className="flex min-w-0 flex-col gap-0.5 px-3 py-2.5">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="flex h-6 items-center">
                <Skeleton className="h-4 w-16" />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2.5">
          <h3 className="text-sm font-medium text-foreground">
            {metric === "tokens" ? gt`Tokens by type` : gt`Cost by type`}
          </h3>
          <Skeleton shape="pill" className="h-2" />
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-foreground">
            <T>Breakdown</T>
          </h2>
          <Skeleton shape="card" className="h-7 w-28" />
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-right text-xs text-muted-foreground">
              <th className="py-2 pr-3 pl-2 text-left font-normal">#</th>
              <th className="w-full py-2 text-left font-normal">
                <T>Model</T>
              </th>
              <th className="py-2 pl-6 font-normal">
                <T>Cost</T>
              </th>
              <th className="hidden py-2 pl-6 font-normal sm:table-cell">
                <T context="column heading, percentage share">Share</T>
              </th>
              <th className="py-2 pr-2 pl-6 font-normal">
                <T>Tokens</T>
              </th>
            </tr>
          </thead>
          <tbody>
            {MODEL_ROWS.map((row) => (
              <tr key={row.rank} className="border-b border-border/50 text-muted-foreground">
                <td className="py-2.5 pr-3 pl-2 text-left text-xs">{row.rank}</td>
                <td className="py-2.5">
                  <div className="flex items-center gap-2">
                    <Skeleton shape="pill" className="size-3.5 shrink-0" />
                    {row.name}
                  </div>
                  {row.bar}
                </td>
                <td className="py-2.5 pl-6">
                  <Skeleton className="ms-auto h-3.5 w-14" />
                </td>
                <td className="hidden py-2.5 pl-6 sm:table-cell">
                  <Skeleton className="ms-auto h-3.5 w-9" />
                </td>
                <td className="py-2.5 pr-2 pl-6">
                  <Skeleton className="ms-auto h-3.5 w-12" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

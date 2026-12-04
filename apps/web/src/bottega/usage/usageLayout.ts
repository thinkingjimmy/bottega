/**
 * [INPUT]: Tailwind classes for the Usage page's container queries.
 * [OUTPUT]: The overview, summary, chart and totals layouts shared by the report and its skeletons.
 * [POS]: Layout contract between the Usage page, its skeleton and its access question.
 * [PROTOCOL]: Update this header when making changes.
 */

// Let long totals widen the summary while reserving room for the chart.
export const USAGE_OVERVIEW_LAYOUT =
  "grid min-w-0 gap-6 rounded-xl border border-border/60 bg-card/40 p-4 @2xl/usage:grid-cols-[fit-content(45%)_minmax(0,1fr)]";
export const USAGE_SUMMARY_LAYOUT = "flex min-w-0 flex-col gap-5 @2xl/usage:min-w-56";
// Align the chart with the bottom of a taller provider summary in the two-column layout.
export const USAGE_CHART_LAYOUT = "flex min-w-0 flex-col gap-3 @2xl/usage:self-end";
export const USAGE_TOTALS_LAYOUT =
  "grid grid-cols-2 overflow-hidden rounded-xl border border-border/60 bg-card/40 @3xl/usage:grid-cols-5 @3xl/usage:[&>*+*]:border-s @3xl/usage:[&>*+*]:border-border/60";

/**
 * [INPUT]: A fraction of a circle, or null for ongoing work with unknown progress.
 * [OUTPUT]: A decorative ring sized by the surrounding icon.
 * [POS]: Shared geometry for sidebar usage and software update indicators.
 * [PROTOCOL]: Update this header when making changes.
 */
import { cn } from "~/lib/utils";

export function SidebarProgressRing({
  ratio,
  arcClassName = "stroke-current",
}: {
  readonly ratio: number | null;
  readonly arcClassName?: string;
}) {
  const indeterminate = ratio === null;
  const fraction = indeterminate ? 0.3 : Math.min(1, Math.max(0, ratio));
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      strokeWidth="1.5"
      className={cn(
        "pointer-events-none absolute inset-0 size-full -rotate-90",
        indeterminate && "motion-safe:animate-spin",
      )}
    >
      <circle cx="10" cy="10" r="8.45" className="stroke-muted-foreground/20" />
      {fraction > 0 ? (
        <circle
          cx="10"
          cy="10"
          r="8.45"
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset={1 - fraction}
          strokeLinecap="round"
          className={cn(
            "motion-safe:transition-[stroke-dashoffset,stroke] motion-safe:duration-200",
            arcClassName,
          )}
        />
      ) : null}
    </svg>
  );
}

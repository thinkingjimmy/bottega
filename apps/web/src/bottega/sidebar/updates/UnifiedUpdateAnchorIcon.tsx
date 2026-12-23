/**
 * [INPUT]: Unified update anchor glyph, determinate/indeterminate progress ratio, countdown seconds, failure count, and button placement.
 * [OUTPUT]: Fixed-geometry 32x32 / 28x28 expressive anchor icon and semantic button surface classes.
 * [POS]: L0 visual grammar for the unified Bottega sidebar and top-bar update control.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ArrowUpIcon, TriangleAlertIcon } from "lucide-react";
import { CircleArrowUpIcon, CheckIcon, ClockIcon, DownloadIcon } from "~/bottega/icons";
import type { AnimationEventHandler } from "react";

import { DesktopUpdateStatusIcon } from "~/components/sidebar/DesktopUpdateStatusIcon";
import { cn } from "~/lib/utils";
import type { UnifiedUpdateGlyph } from "./unifiedUpdateStatus.logic";

const RING_RADIUS = 13.4;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const INDETERMINATE_ARC_LENGTH = RING_CIRCUMFERENCE * 0.3;

function clampRatio(ratio: number | null): number {
  if (ratio === null || !Number.isFinite(ratio)) return 0;
  return Math.min(1, Math.max(0, ratio));
}

export function unifiedUpdateAnchorSurfaceClass({
  glyph,
  isTopBar,
  isDisabled,
  isActive,
}: {
  readonly glyph: UnifiedUpdateGlyph;
  readonly isTopBar: boolean;
  readonly isDisabled: boolean;
  readonly isActive: boolean;
}): string {
  const base = cn(
    "relative inline-flex shrink-0 items-center justify-center outline-hidden ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset",
    isTopBar ? "size-7 rounded-md" : "size-8 rounded-(--control-radius)",
    isDisabled ? "cursor-not-allowed" : "cursor-pointer",
  );

  if (glyph === "failed") {
    return cn(
      base,
      "border border-destructive/30 bg-error-surface text-destructive",
      !isDisabled && "hover:border-destructive/45 hover:bg-destructive/15",
      isActive && "ring-1 ring-destructive/35",
    );
  }

  if (glyph === "slow" || glyph === "unchanged" || glyph === "manual") {
    return cn(
      base,
      "border border-warning/30 bg-warning-surface text-warning-foreground",
      !isDisabled && "hover:border-warning/45 hover:bg-warning/16",
      isActive && "ring-1 ring-warning/35",
    );
  }

  if (glyph === "success") {
    return cn(
      base,
      "border border-success/35 bg-background text-success-foreground dark:bg-success/15",
      !isDisabled && "hover:bg-success/10 dark:hover:bg-success/20",
    );
  }

  if (glyph === "countdown") {
    return cn(
      base,
      "border border-border bg-background text-foreground shadow-2xs dark:bg-sidebar-control-surface",
      !isDisabled && "hover:bg-sidebar-row-hover",
      isActive && "ring-1 ring-foreground/20",
    );
  }

  if (
    glyph === "available" ||
    glyph === "everything" ||
    glyph === "downloaded" ||
    glyph === "downloading" ||
    glyph === "updating"
  ) {
    return cn(
      base,
      "bg-sidebar-control-surface text-sidebar-foreground",
      !isDisabled && "hover:bg-sidebar-row-hover",
      isActive && "bg-sidebar-row-selected ring-1 ring-border",
    );
  }

  return cn(
    base,
    isTopBar
      ? cn(
          "text-muted-foreground",
          !isDisabled && "hover:bg-foreground/[0.06] hover:text-foreground",
        )
      : cn(
          "text-(--sidebar-icon-color)",
          !isDisabled && "hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
        ),
    isDisabled && "opacity-60",
  );
}

function ProgressRing({
  ratio,
  trackClassName,
  arcClassName,
  indeterminate,
  prefersReducedMotion,
}: {
  readonly ratio: number | null;
  readonly trackClassName: string;
  readonly arcClassName: string;
  readonly indeterminate: boolean;
  readonly prefersReducedMotion: boolean;
}) {
  const dashOffset = RING_CIRCUMFERENCE * (1 - clampRatio(ratio));
  return (
    <svg
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 size-full -rotate-90",
        indeterminate && !prefersReducedMotion && "animate-spin",
      )}
      viewBox="0 0 32 32"
    >
      <circle
        cx="16"
        cy="16"
        r={RING_RADIUS}
        fill="none"
        strokeWidth="1.7"
        className={trackClassName}
      />
      <circle
        cx="16"
        cy="16"
        r={RING_RADIUS}
        fill="none"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeDasharray={
          indeterminate ? `${INDETERMINATE_ARC_LENGTH} ${RING_CIRCUMFERENCE}` : RING_CIRCUMFERENCE
        }
        strokeDashoffset={indeterminate ? 0 : dashOffset}
        className={cn(
          !indeterminate &&
            "transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none",
          arcClassName,
        )}
      />
    </svg>
  );
}

export function UnifiedUpdateAnchorIcon({
  glyph,
  progressRatio,
  countdownSeconds,
  failureCount,
  isTopBar,
  isCheckAnimating,
  prefersReducedMotion,
  onCheckAnimationIteration,
}: {
  readonly glyph: UnifiedUpdateGlyph;
  readonly progressRatio: number | null;
  readonly countdownSeconds: number | null;
  readonly failureCount: number;
  readonly isTopBar: boolean;
  readonly isCheckAnimating: boolean;
  readonly prefersReducedMotion: boolean;
  readonly onCheckAnimationIteration?: AnimationEventHandler<SVGSVGElement>;
}) {
  if (glyph === "countdown") {
    return (
      <span data-update-glyph="countdown" className="relative grid size-full place-items-center">
        <ProgressRing
          ratio={progressRatio ?? 0.5}
          indeterminate={false}
          prefersReducedMotion={prefersReducedMotion}
          trackClassName="stroke-current/16"
          arcClassName="stroke-current"
        />
        <span
          data-update-countdown-number="true"
          className={cn(
            "relative leading-none font-semibold tabular-nums",
            isTopBar ? "text-4xs" : "text-3xs",
          )}
        >
          {countdownSeconds ?? 0}
        </span>
      </span>
    );
  }

  if (glyph === "failed") {
    const cutoutRing = isTopBar ? "ring-muted dark:ring-sidebar" : "ring-sidebar";
    return (
      <span data-update-glyph="failed" className="relative grid size-full place-items-center">
        <TriangleAlertIcon aria-hidden="true" className={isTopBar ? "size-3.5" : "size-[15px]"} />
        {failureCount > 1 ? (
          <span
            aria-hidden="true"
            data-update-failure-count={failureCount}
            className={cn(
              "pointer-events-none absolute -top-1 -right-1 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-0.5 text-4xs leading-none font-bold text-background tabular-nums ring-2",
              cutoutRing,
            )}
          >
            {failureCount > 9 ? "9+" : failureCount}
          </span>
        ) : (
          <span
            aria-hidden="true"
            data-update-failure-dot="true"
            className={cn(
              "pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full bg-destructive ring-2",
              cutoutRing,
            )}
          />
        )}
      </span>
    );
  }

  if (glyph === "slow") {
    return (
      <span data-update-glyph="slow" className="relative grid size-full place-items-center">
        <ProgressRing
          ratio={progressRatio}
          indeterminate={progressRatio === null}
          prefersReducedMotion={prefersReducedMotion}
          trackClassName="stroke-warning/25"
          arcClassName="stroke-warning-foreground"
        />
        <ClockIcon aria-hidden="true" className="relative size-3" />
      </span>
    );
  }

  if (glyph === "downloading" || glyph === "updating") {
    const determinate = progressRatio !== null;
    return (
      <span data-update-glyph={glyph} className="relative grid size-full place-items-center">
        <ProgressRing
          ratio={progressRatio}
          indeterminate={!determinate}
          prefersReducedMotion={prefersReducedMotion}
          trackClassName="stroke-current/20"
          arcClassName="stroke-current"
        />
        {glyph === "downloading" ? (
          <DownloadIcon aria-hidden="true" className="relative size-3" />
        ) : (
          <ArrowUpIcon aria-hidden="true" className="relative size-3" />
        )}
      </span>
    );
  }

  if (glyph === "manual") {
    return (
      <span data-update-glyph="manual" className="relative grid size-full place-items-center">
        <CircleArrowUpIcon aria-hidden="true" className={isTopBar ? "size-3.5" : "size-[15px]"} />
      </span>
    );
  }

  if (glyph === "unchanged") {
    return (
      <span data-update-glyph="unchanged" className="relative grid size-full place-items-center">
        <DownloadIcon aria-hidden="true" className={isTopBar ? "size-3.5" : "size-[15px]"} />
        <span
          aria-hidden="true"
          data-update-unchanged-dot="true"
          className={cn(
            "pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full bg-warning ring-2",
            isTopBar ? "ring-muted dark:ring-sidebar" : "ring-sidebar",
          )}
        />
      </span>
    );
  }

  if (glyph === "success") {
    return (
      <span data-update-glyph="success" className="relative grid size-4 place-items-center">
        <CheckIcon aria-hidden="true" className="size-4" strokeWidth={2.4} />
      </span>
    );
  }

  if (glyph === "downloaded" || glyph === "available" || glyph === "everything") {
    return (
      <span data-update-glyph={glyph} className="relative grid size-4 place-items-center">
        <DesktopUpdateStatusIcon status={glyph} />
      </span>
    );
  }

  return (
    <DesktopUpdateStatusIcon
      status={glyph === "checking" ? "checking" : "idle"}
      isCheckAnimating={glyph === "checking" && isCheckAnimating}
      {...(onCheckAnimationIteration ? { onCheckAnimationIteration } : {})}
    />
  );
}

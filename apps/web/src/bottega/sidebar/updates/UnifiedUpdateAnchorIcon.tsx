/**
 * [INPUT]: Update status, optional progress, countdown, failure count and button placement.
 * [OUTPUT]: A compact status glyph inside a fixed 32px sidebar or 28px top-bar button.
 * [POS]: Software update feedback alongside settings and agent usage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ArrowUpIcon, TriangleAlertIcon } from "lucide-react";
import type { AnimationEventHandler } from "react";

import { CircleArrowUpIcon, CheckIcon, ClockIcon, DownloadIcon } from "~/bottega/icons";
import { SidebarProgressRing } from "~/bottega/sidebar/SidebarProgressRing";
import { DesktopUpdateStatusIcon } from "~/components/sidebar/DesktopUpdateStatusIcon";
import { cn } from "~/lib/utils";
import type { UnifiedUpdateGlyph } from "./unifiedUpdateStatus.logic";

const progressIcons = {
  downloading: DownloadIcon,
  updating: ArrowUpIcon,
  slow: ClockIcon,
  success: CheckIcon,
};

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
  const idle = glyph === "idle" || glyph === "checking";
  return cn(
    "relative inline-flex shrink-0 items-center justify-center text-sidebar-foreground/80 outline-hidden ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset",
    isTopBar ? "size-7 rounded-md" : "size-8 rounded-(--control-radius)",
    isDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
    !isDisabled && (isTopBar ? "hover:bg-foreground/[0.06]" : "hover:bg-sidebar-row-hover"),
    isActive && "bg-sidebar-row-selected",
    idle && (isTopBar ? "text-muted-foreground" : "text-(--sidebar-icon-color)"),
    idle && !isDisabled && "hover:text-sidebar-foreground",
    glyph === "failed" && "text-destructive",
    (glyph === "slow" || glyph === "unchanged" || glyph === "manual") && "text-warning-foreground",
    glyph === "success" && "text-success-foreground",
  );
}

export function UnifiedUpdateAnchorIcon({
  glyph,
  progressRatio,
  countdownSeconds,
  failureCount,
  isTopBar,
  isCheckAnimating,
  onCheckAnimationIteration,
}: {
  readonly glyph: UnifiedUpdateGlyph;
  readonly progressRatio: number | null;
  readonly countdownSeconds: number | null;
  readonly failureCount: number;
  readonly isTopBar: boolean;
  readonly isCheckAnimating: boolean;
  readonly onCheckAnimationIteration?: AnimationEventHandler<SVGSVGElement>;
}) {
  const ringClass = cn("relative grid place-items-center", isTopBar ? "size-4.5" : "size-5");
  if (glyph === "countdown") {
    return (
      <span data-update-glyph={glyph} className={ringClass}>
        <SidebarProgressRing ratio={progressRatio ?? 0.5} />
        <span
          data-update-countdown-number="true"
          className="relative text-3xs leading-none font-semibold tabular-nums"
        >
          {countdownSeconds ?? 0}
        </span>
      </span>
    );
  }

  if (glyph === "downloading" || glyph === "updating" || glyph === "slow" || glyph === "success") {
    const Icon = progressIcons[glyph];
    return (
      <span data-update-glyph={glyph} className={ringClass}>
        <SidebarProgressRing ratio={glyph === "success" ? 1 : progressRatio} />
        <Icon
          aria-hidden="true"
          className="relative size-3"
          strokeWidth={glyph === "success" ? 3 : 2.25}
        />
      </span>
    );
  }

  if (glyph === "failed" || glyph === "unchanged") {
    const Icon = glyph === "failed" ? TriangleAlertIcon : DownloadIcon;
    const cutoutRing = isTopBar ? "ring-muted dark:ring-sidebar" : "ring-sidebar";
    return (
      <span data-update-glyph={glyph} className="relative grid size-4 place-items-center">
        <Icon aria-hidden="true" className="size-4" />
        {glyph === "failed" && failureCount > 1 ? (
          <span
            aria-hidden="true"
            data-update-failure-count={failureCount}
            className={cn(
              "pointer-events-none absolute -top-1.5 -right-1.5 inline-flex h-3 min-w-3 items-center justify-center rounded-full bg-destructive px-0.5 text-4xs leading-none font-semibold text-background tabular-nums ring-1",
              cutoutRing,
            )}
          >
            {failureCount > 9 ? "9+" : failureCount}
          </span>
        ) : glyph === "unchanged" ? (
          <span
            aria-hidden="true"
            data-update-unchanged-dot="true"
            className={cn(
              "pointer-events-none absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-warning ring-2",
              cutoutRing,
            )}
          />
        ) : null}
      </span>
    );
  }

  if (glyph === "manual") {
    return <CircleArrowUpIcon aria-hidden="true" className="size-4" />;
  }

  return (
    <DesktopUpdateStatusIcon
      status={glyph}
      isCheckAnimating={glyph === "checking" && isCheckAnimating}
      {...(onCheckAnimationIteration ? { onCheckAnimationIteration } : {})}
    />
  );
}

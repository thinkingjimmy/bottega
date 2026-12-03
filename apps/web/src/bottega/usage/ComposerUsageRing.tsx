/**
 * [INPUT]: Active thread usage limits, context window snapshot, and compact action.
 * [OUTPUT]: ComposerUsageRing, the adaptive ring trigger beside the model selector and its verdict-first popover.
 * [POS]: Composer-embedded entry point for checking context fill and provider usage limits at a glance.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ServerProviderUsageWindow, ThreadId } from "@t3tools/contracts";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import { ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import type { ThreadDetailsUsageInput } from "~/components/chat/ThreadDetailsUsage";
import { nextPoolReset, poolSources } from "~/components/chat/ThreadDetailsUsage.logic";
import { composerFloatingLayerProps } from "~/components/chat/composerEventScope";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useNowMinute } from "~/hooks/useNowMinute";
import { formatContextWindowTokens as tokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import {
  CompactSessionButton,
  ContextAutoCompactNote,
  ContextBreakdownList,
  ContextWindowMeter,
  useThreadContextMetrics,
} from "./ThreadContextWindow";
import {
  type ComposerUsageLimitsDisplay,
  type ComposerUsageRingState,
  type UsageRingTone,
  deriveComposerUsageRingState,
  usageRemainingTone,
} from "./contextUsageRing.logic";
import { USAGE_SETTINGS_PATH } from "./settings";

const RING_RADIUS = 5.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

function ringArcToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "stroke-error";
  if (tone === "warning") return "stroke-warning";
  return "stroke-foreground/75";
}

function verdictDotToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "bg-error";
  if (tone === "warning") return "bg-warning";
  return "bg-success";
}

function usageBarToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "bg-error";
  if (tone === "warning") return "bg-warning";
  return "bg-foreground/80";
}

function usageValueToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "text-error-foreground";
  if (tone === "warning") return "text-warning-foreground";
  return "text-foreground";
}

function RingGlyph({
  fillPercent,
  tone,
}: {
  readonly fillPercent: number;
  readonly tone: UsageRingTone;
}) {
  const ratio = fillPercent > 0 ? Math.max(0.04, Math.min(1, fillPercent / 100)) : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
  return (
    <svg aria-hidden="true" viewBox="0 0 14 14" className="size-3.5 -rotate-90">
      <circle
        cx="7"
        cy="7"
        r={RING_RADIUS}
        fill="none"
        strokeWidth="2.2"
        className="stroke-muted-foreground/25"
      />
      {ratio > 0 ? (
        <circle
          cx="7"
          cy="7"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          className={cn("transition-[stroke-dashoffset] duration-200", ringArcToneClass(tone))}
        />
      ) : null}
    </svg>
  );
}

function useVerdictCopy(
  state: ComposerUsageRingState,
  contextWindow: ContextWindowSnapshot | null,
): { readonly title: string; readonly subtitle: string } {
  const gt = useGT();
  const untilCompact =
    contextWindow?.autoCompactThreshold != null
      ? Math.max(0, contextWindow.autoCompactThreshold - contextWindow.usedTokens)
      : null;

  switch (state.verdict.kind) {
    case "error-both":
      return {
        title: gt("Context and usage critical"),
        subtitle: gt("Context is near auto-compact and your usage limit is nearly exhausted."),
      };
    case "error-context":
      return {
        title: gt("Context nearly full"),
        subtitle: gt("Auto-compact will trigger soon. Compact now or start a new thread."),
      };
    case "error-usage":
      return {
        title: gt("Usage almost exhausted"),
        subtitle: gt("The most constrained window is nearly empty until it resets."),
      };
    case "warning-both":
      return {
        title: gt("Context high and usage low"),
        subtitle: gt("Consider compacting soon and watch your usage pace."),
      };
    case "warning-context":
      return {
        title: gt("Context is running high"),
        subtitle:
          untilCompact !== null
            ? gt("{tokens} until auto-compact. Consider compacting before long tasks.", {
                tokens: tokens(untilCompact),
              })
            : gt("Consider compacting before long tasks."),
      };
    case "warning-usage":
      return {
        title: gt("Usage is running low"),
        subtitle: gt("At the current pace, the window may not last until it resets."),
      };
    case "healthy-both":
      return {
        title: gt("Looking good"),
        subtitle: gt("Context and usage are both in a healthy range."),
      };
    case "healthy-context-only":
      return {
        title: gt("Looking good"),
        subtitle: gt("Context window is in a healthy range."),
      };
    case "healthy-usage-only":
      return {
        title: gt("Looking good"),
        subtitle: gt("Usage limits are in a healthy range."),
      };
  }
}

function PopoverContextSection({
  metrics,
}: {
  readonly metrics: ReturnType<typeof useThreadContextMetrics>;
}) {
  const { breakdown, used, max, fill, threshold } = metrics;
  return (
    <div className="border-t border-border/70 px-1 py-1.5" data-composer-usage-context="true">
      <ContextWindowMeter used={used} max={max} fill={fill} breakdown={breakdown} />
      {breakdown ? (
        <div data-thread-context-breakdown className="px-2.5 pt-1.5">
          <ContextBreakdownList breakdown={breakdown} />
        </div>
      ) : null}
      {threshold ? (
        <div className="px-2.5 pt-2 pb-1">
          <ContextAutoCompactNote threshold={threshold} used={used} />
        </div>
      ) : null}
    </div>
  );
}

function PopoverUsageWindowRow({
  label,
  left,
  tick = null,
  meta,
}: {
  readonly label: string;
  readonly left: number;
  readonly tick?: number | null;
  readonly meta: string | null;
}) {
  const gt = useGT();
  const tone = usageRemainingTone(left);
  return (
    <div className="flex flex-col gap-0.5">
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] items-center gap-x-2.5 text-xs">
        <span className="max-w-28 truncate font-medium text-foreground">{label}</span>
        <span className="relative h-[3px] rounded-full bg-muted-foreground/25 dark:bg-muted-foreground/20">
          {left > 0 ? (
            <span
              className={cn("absolute inset-y-0 left-0 rounded-full", usageBarToneClass(tone))}
              style={{ width: `max(${left}%, 6px)` }}
            />
          ) : null}
          {tick !== null ? (
            <span
              aria-hidden
              className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
              style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
            />
          ) : null}
        </span>
        <span className={cn("text-end font-semibold tabular-nums", usageValueToneClass(tone))}>
          {gt("{left}% left", { left })}
        </span>
      </div>
      {meta ? <span className="text-2xs text-muted-foreground tabular-nums">{meta}</span> : null}
    </div>
  );
}

function InstanceWindowItem({
  window,
  now,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const left = remainingPercent(window);
  const pace = paceOf(window, now);
  const tick = paceRemainingPercent(window, now);
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  const parts: string[] = [];
  if (window.resetsAt && resetsAt > now) {
    parts.push(gt("Resets in {duration}", { duration: formatDuration(resetsAt - now, m) }));
  }
  if (pace) {
    parts.push(m(PACE_LABEL[pace]));
  }
  return (
    <PopoverUsageWindowRow
      label={window.label}
      left={left}
      tick={tick}
      meta={parts.length > 0 ? parts.join(" · ") : null}
    />
  );
}

function PoolWindowItem({
  window,
  now,
}: {
  readonly window: LimitPoolWindow;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const left = window.remainingPercent;
  const accounts = window.members.length;
  const next = nextPoolReset(window, now);
  const from = poolSources(window);
  const sourceLabels = [...from.hubs, ...(from.signedIn ? [gt("Signed-in accounts")] : [])];
  const parts: string[] = [];
  if (next) {
    const duration = formatDuration(next.at - now, m);
    parts.push(
      accounts > 1
        ? gt("+{percent}% in {duration}", { percent: next.restoresPercent, duration })
        : gt("Resets in {duration}", { duration }),
    );
  }
  if (window.pace) {
    parts.push(m(PACE_LABEL[window.pace]));
  }
  if (sourceLabels.length > 0) {
    parts.push(gt("From {sources}", { sources: sourceLabels.join(", ") }));
  }
  return (
    <PopoverUsageWindowRow
      label={window.label}
      left={left}
      meta={parts.length > 0 ? parts.join(" · ") : null}
    />
  );
}

function PopoverUsageSection({
  display,
  now,
  onClose,
}: {
  readonly display: ComposerUsageLimitsDisplay;
  readonly now: number;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div className="border-t border-border/70 px-3.5 py-2.5" data-composer-usage-limits="true">
      <div className="flex items-center justify-between gap-2 pb-1">
        <span className="text-xs font-medium text-muted-foreground">{gt("Usage")}</span>
        <Link
          to={USAGE_SETTINGS_PATH}
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>{gt("Open usage")}</span>
          <ArrowRightIcon className="size-3" aria-hidden />
        </Link>
      </div>
      {display.kind === "unavailable" ? (
        <p className="pt-1 text-xs text-muted-foreground">{limitsNotice(display.limits, m)}</p>
      ) : (
        <div className="mt-1.5 flex flex-col gap-2.5">
          {display.kind === "pool"
            ? display.windows.map((window) => (
                <PoolWindowItem key={window.id} window={window} now={now} />
              ))
            : display.windows.map((window) => (
                <InstanceWindowItem key={window.id} window={window} now={now} />
              ))}
        </div>
      )}
    </div>
  );
}

function ComposerUsagePopoverBody({
  state,
  usage,
  contextSnapshot,
  contextMetrics,
  now,
  onClose,
}: {
  readonly state: ComposerUsageRingState;
  readonly usage: ThreadDetailsUsageInput;
  readonly contextSnapshot: ContextWindowSnapshot | null;
  readonly contextMetrics: ReturnType<typeof useThreadContextMetrics>;
  readonly now: number;
  readonly onClose: () => void;
}) {
  const verdict = useVerdictCopy(state, contextSnapshot);
  return (
    <div className="flex flex-col text-xs" data-composer-usage-popover="true">
      <div className="flex flex-col gap-1 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className={cn("size-2 shrink-0 rounded-full", verdictDotToneClass(state.verdict.tone))}
          />
          <div className="text-sm font-semibold leading-tight text-foreground">{verdict.title}</div>
        </div>
        <p className="text-xs leading-snug text-muted-foreground">{verdict.subtitle}</p>
      </div>

      {contextSnapshot ? <PopoverContextSection metrics={contextMetrics} /> : null}

      {state.usage ? (
        <PopoverUsageSection display={state.usage} now={now} onClose={onClose} />
      ) : null}

      {usage.contextDetails ? (
        <div className="border-t border-border/70 px-3.5 py-2.5">
          <CompactSessionButton details={usage.contextDetails} onAfterCompact={onClose} />
        </div>
      ) : null}
    </div>
  );
}

export function ComposerUsageRing({
  environmentId,
  threadId,
  usage,
  size = "sm",
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | null;
  readonly usage: ThreadDetailsUsageInput;
  readonly size?: "sm" | "xs";
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const contextMetrics = useThreadContextMetrics({
    usage: usage.contextWindow,
    details: usage.contextDetails,
    environmentId,
    threadId,
  });
  const contextSnapshot: ContextWindowSnapshot | null = usage.contextWindow
    ? {
        ...usage.contextWindow,
        usedTokens: contextMetrics.used,
        maxTokens: contextMetrics.max,
        autoCompactThreshold: contextMetrics.threshold ?? null,
      }
    : null;
  const state = deriveComposerUsageRingState({
    providerInstanceId: usage.providerInstanceId,
    model: usage.model,
    providers: usage.providers,
    sources: usage.sources,
    contextWindow: contextSnapshot,
    now,
  });

  if (!state) return null;

  const contextSummary =
    state.contextPercent !== null
      ? gt("Context {percent}% used", { percent: Math.round(state.contextPercent) })
      : contextSnapshot
        ? gt("Context {tokens} tokens used", { tokens: tokens(contextSnapshot.usedTokens) })
        : null;
  const usageSummary =
    state.minUsageRemainingPercent !== null
      ? gt("Usage {left}% left", { left: Math.round(state.minUsageRemainingPercent) })
      : null;

  const primaryLine =
    state.ring.driver === "context"
      ? (contextSummary ?? usageSummary)
      : (usageSummary ?? contextSummary);
  const secondaryMetric = state.ring.driver === "context" ? usageSummary : contextSummary;
  const secondaryLine = secondaryMetric
    ? gt("{summary} · Click for details", { summary: secondaryMetric })
    : gt("Click for details");
  const ariaLabel = primaryLine
    ? gt("Context and usage: {summary}", { summary: primaryLine })
    : gt("Context and usage");

  const triggerButton = (
    <Button
      type="button"
      variant="ghost"
      size={size === "xs" ? "icon-xs" : "icon-sm"}
      aria-label={ariaLabel}
      data-composer-usage-ring="true"
      data-usage-ring-driver={state.ring.driver}
      data-usage-ring-tone={state.ring.tone ?? "neutral"}
      className="shrink-0"
    />
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger render={<PopoverTrigger render={triggerButton} />}>
          <RingGlyph fillPercent={state.ring.fillPercent} tone={state.ring.tone} />
        </TooltipTrigger>
        <TooltipPopup side="top">
          <div className="flex flex-col gap-0.5">
            {primaryLine ? <span className="text-foreground">{primaryLine}</span> : null}
            <span className="text-muted-foreground">{secondaryLine}</span>
          </div>
        </TooltipPopup>
      </Tooltip>
      <PopoverPopup
        {...composerFloatingLayerProps}
        side="top"
        align="end"
        sideOffset={8}
        padding="none"
        width="md"
        touchBackdrop
      >
        <ComposerUsagePopoverBody
          state={state}
          usage={usage}
          contextSnapshot={contextSnapshot}
          contextMetrics={contextMetrics}
          now={now}
          onClose={() => setOpen(false)}
        />
      </PopoverPopup>
    </Popover>
  );
}

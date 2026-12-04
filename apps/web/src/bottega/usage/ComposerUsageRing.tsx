/**
 * [INPUT]: Active thread usage limits, context window snapshot, compact action, and usage access prompt.
 * [OUTPUT]: ComposerUsageRing: the ring trigger and its context, usage and access popover.
 * [POS]: Composer-embedded entry point for checking context fill and provider usage limits at a glance.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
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
import { AuthProvidersManageScope } from "@t3tools/contracts";
import { ArrowUpRightIcon, ChevronDownIcon, LoaderCircleIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import type { ThreadDetailsUsageInput } from "~/components/chat/ThreadDetailsUsage";
import { nextPoolReset, poolSources } from "~/components/chat/ThreadDetailsUsage.logic";
import { composerFloatingLayerProps } from "~/components/chat/composerEventScope";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { UsageAccessDialog } from "~/components/usage/UsageAccessDialog";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useEnvironmentScope } from "~/state/session";
import { formatContextWindowTokens as tokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import {
  ContextBreakdownList,
  ContextWindowBar,
  type ThreadCompaction,
  type ThreadContextDetails,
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
        title: gt`Context and usage critical`,
        subtitle: gt`Context is near auto-compact and your usage limit is nearly exhausted.`,
      };
    case "error-context":
      return {
        title: gt`Context nearly full`,
        subtitle: gt`Auto-compact will trigger soon. Compact now or start a new thread.`,
      };
    case "error-usage":
      return {
        title: gt`Usage almost exhausted`,
        subtitle: gt`The most constrained window is nearly empty until it resets.`,
      };
    case "warning-both":
      return {
        title: gt`Context high and usage low`,
        subtitle: gt`Consider compacting soon and watch your usage pace.`,
      };
    case "warning-context":
      return {
        title: gt`Context is running high`,
        subtitle:
          untilCompact !== null
            ? gt`${{ tokens: tokens(untilCompact) }} until auto-compact. Consider compacting before long tasks.`
            : gt`Consider compacting before long tasks.`,
      };
    case "warning-usage":
      return {
        title: gt`Usage is running low`,
        subtitle: gt`At the current pace, the window may not last until it resets.`,
      };
    case "healthy-both":
      return {
        title: gt`Looking good`,
        subtitle: gt`Context and usage are both in a healthy range.`,
      };
    case "healthy-context-only":
      return {
        title: gt`Looking good`,
        subtitle: gt`Context window is in a healthy range.`,
      };
    case "healthy-usage-only":
      return {
        title: gt`Looking good`,
        subtitle: gt`Usage limits are in a healthy range.`,
      };
    case "usage-access":
      return {
        title: gt`Usage needs your permission`,
        subtitle: contextWindow
          ? gt`Context window is in a healthy range.`
          : gt`Allow usage access to show this agent's limits.`,
      };
  }
}

/** Compacting runs in place: the link turns into progress, then reports the space it freed. */
function useCompactLink(details: ThreadCompaction | null, used: number) {
  const [usedBefore, setUsedBefore] = useState<number | null>(null);
  const compacting = details?.isCompacting ?? false;
  const freed = usedBefore !== null && !compacting && used < usedBefore ? usedBefore - used : null;
  const start =
    details?.onCompact && !compacting
      ? () => {
          setUsedBefore(used);
          details.onCompact?.();
        }
      : null;
  return {
    compacting,
    freed,
    start,
    available: details !== null && (start !== null || compacting),
  };
}

function PopoverContextSection({
  metrics,
  details,
  compaction,
}: {
  readonly metrics: ReturnType<typeof useThreadContextMetrics>;
  readonly details: ThreadContextDetails | null;
  readonly compaction: ThreadCompaction | null;
}) {
  const gt = useGT();
  const detailsId = useId();
  const [showDetails, setShowDetails] = useState(false);
  const { breakdown, used, max, fill, threshold } = metrics;
  const compact = useCompactLink(compaction ?? details, used);
  const label =
    fill !== null
      ? gt`${{ used: Math.round(fill) }}% used`
      : gt`${{ usedTokens: tokens(used) }} tokens used`;
  return (
    <div className="border-t border-border/70 px-3.5 py-2.5" data-composer-usage-context="true">
      <div className="flex items-center justify-between gap-2 pb-1.5 text-xs font-medium text-muted-foreground">
        <span>{gt`Context`}</span>
        {max != null && max > 0 ? (
          <span className="tabular-nums">
            {tokens(used)} / {tokens(max)}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
          <span className="font-medium text-foreground">{label}</span>
          <span className="flex min-w-0 items-baseline gap-1.5 text-muted-foreground">
            {threshold ? (
              <span className="truncate">
                {gt`${{ tokens: tokens(Math.max(0, threshold - used)) }} until auto-compact`}
              </span>
            ) : null}
            {compact.available ? (
              <>
                {threshold ? <span aria-hidden>·</span> : null}
                <button
                  type="button"
                  data-composer-usage-compact="true"
                  disabled={compact.start === null}
                  onClick={() => compact.start?.()}
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground/80 underline-offset-2 hover:text-foreground hover:underline disabled:cursor-default disabled:text-muted-foreground disabled:no-underline"
                >
                  {compact.compacting ? (
                    <LoaderCircleIcon className="size-3 animate-spin" aria-hidden />
                  ) : null}
                  {compact.compacting ? gt`Compacting…` : gt`Compact now`}
                </button>
              </>
            ) : null}
          </span>
        </div>
        <ContextWindowBar used={used} fill={fill} breakdown={breakdown} label={label} />
        {compact.compacting ? (
          <span className="text-2xs text-muted-foreground">
            {gt`Summarizing earlier messages to free up space…`}
          </span>
        ) : compact.freed !== null ? (
          <span className="text-2xs text-success-foreground">
            {gt`Compacted. Freed ${{ tokens: tokens(compact.freed) }}.`}
          </span>
        ) : null}
        {breakdown ? (
          <>
            <button
              type="button"
              aria-expanded={showDetails}
              aria-controls={showDetails ? detailsId : undefined}
              onClick={() => setShowDetails((value) => !value)}
              className="inline-flex items-center gap-1 self-start text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {showDetails ? gt`Hide details` : gt`Show details`}
              <ChevronDownIcon
                aria-hidden
                className={cn("size-3 transition-transform", showDetails && "rotate-180")}
              />
            </button>
            {showDetails ? (
              <div id={detailsId} data-thread-context-breakdown className="pt-0.5">
                <ContextBreakdownList breakdown={breakdown} />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** One limit window: its room left and next reset above a full-width bar, notes below. */
function PopoverUsageWindowRow({
  label,
  left,
  tick = null,
  reset,
  notes,
}: {
  readonly label: string;
  readonly left: number;
  readonly tick?: number | null;
  readonly reset: string | null;
  readonly notes: string | null;
}) {
  const gt = useGT();
  const tone = usageRemainingTone(left);
  return (
    <div className="flex flex-col gap-1.5" data-composer-usage-window="true">
      <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
        <span className={cn("min-w-0 truncate font-medium", usageValueToneClass(tone))}>
          {gt`${{ label }} · ${{ left }}% left`}
        </span>
        {reset ? <span className="shrink-0 text-muted-foreground">{reset}</span> : null}
      </div>
      <span className="relative h-1 w-full rounded-full bg-muted-foreground/15">
        {left > 0 ? (
          <span
            className={cn("absolute inset-y-0 left-0 rounded-full", usageBarToneClass(tone))}
            style={{ width: `max(${left}%, 4px)` }}
          />
        ) : null}
        {tick !== null ? (
          <span
            aria-hidden
            className="absolute -top-[3px] h-2.5 w-px -translate-x-1/2 bg-foreground/75"
            style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
          />
        ) : null}
      </span>
      {notes ? <span className="text-2xs text-muted-foreground">{notes}</span> : null}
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
  return (
    <PopoverUsageWindowRow
      label={window.label}
      left={left}
      tick={tick}
      reset={
        window.resetsAt && resetsAt > now
          ? gt`Resets in ${{ duration: formatDuration(resetsAt - now, m) }}`
          : null
      }
      notes={pace ? m(PACE_LABEL[pace]) : null}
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
  const sourceLabels = [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])];
  const duration = next ? formatDuration(next.at - now, m) : null;
  const notes = [
    ...(window.pace ? [m(PACE_LABEL[window.pace])] : []),
    ...(sourceLabels.length > 0 ? [gt`From ${{ sources: sourceLabels.join(", ") }}`] : []),
  ];
  return (
    <PopoverUsageWindowRow
      label={window.label}
      left={left}
      reset={
        next && duration
          ? accounts > 1
            ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration }}`
            : gt`Resets in ${{ duration }}`
          : null
      }
      notes={notes.length > 0 ? notes.join(" · ") : null}
    />
  );
}

function PopoverUsageSection({
  display,
  plan,
  now,
  onClose,
}: {
  readonly display: ComposerUsageLimitsDisplay;
  readonly plan: string | null;
  readonly now: number;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div className="border-t border-border/70 px-3.5 py-2.5" data-composer-usage-limits="true">
      <div className="flex items-center justify-between gap-2 pb-1.5">
        <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">
          {plan ? gt`Usage · ${{ plan }}` : gt`Usage`}
        </span>
        <Link
          to={USAGE_SETTINGS_PATH}
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>{gt`Open usage`}</span>
          <ArrowUpRightIcon className="size-3" aria-hidden />
        </Link>
      </div>
      {display.kind === "access" ? null : display.kind === "unavailable" ? (
        <p className="pt-1 text-xs text-muted-foreground">{limitsNotice(display.limits, m)}</p>
      ) : (
        <div className="flex flex-col gap-3">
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

/** The agent's limits wait for the user's answer; the skeleton shows where they will appear. */
function PopoverUsageAccessSection({
  environmentId,
  usage,
  onAsk,
}: {
  readonly environmentId: EnvironmentId;
  readonly usage: ThreadDetailsUsageInput;
  readonly onAsk: () => void;
}) {
  const gt = useGT();
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = usage.providers.find((entry) => entry.instanceId === usage.providerInstanceId);
  return (
    <div className="border-t border-border/70 px-3.5 py-2.5" data-composer-usage-access="true">
      <div className="flex items-center justify-between gap-2 pb-2 text-xs font-medium">
        <span className="text-muted-foreground">{gt`Usage`}</span>
        <span className="inline-flex items-center gap-1.5 text-info-foreground">
          <span aria-hidden className="size-1.5 rounded-full bg-info" />
          {gt`Needs permission`}
        </span>
      </div>
      <div aria-hidden className="flex flex-col gap-2.5 pb-3">
        {[62, 38].map((width) => (
          <div key={width} className="flex flex-col gap-1.5">
            <div className="flex justify-between">
              <span className="h-2 w-20 rounded-sm bg-muted-foreground/15" />
              <span className="h-2 w-16 rounded-sm bg-muted-foreground/15" />
            </div>
            <span className="relative h-[3px] rounded-full bg-muted-foreground/15">
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/20"
                style={{ width: `${width}%` }}
              />
            </span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs leading-snug text-muted-foreground">
          {provider
            ? gt`Allow Bottega to read ${{ agent: resolveProviderInstanceDisplayName(provider) }}'s limits on this device.`
            : gt`Allow usage access to show this agent's limits.`}
        </p>
        {canAnswer && provider ? (
          <Button size="xs" className="shrink-0" onClick={onAsk}>
            {gt({ context: "open the usage access request" })`Allow…`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function ComposerUsagePopoverBody({
  environmentId,
  state,
  usage,
  contextSnapshot,
  contextMetrics,
  now,
  onClose,
  onAskAccess,
}: {
  readonly environmentId: EnvironmentId;
  readonly state: ComposerUsageRingState;
  readonly usage: ThreadDetailsUsageInput;
  readonly contextSnapshot: ContextWindowSnapshot | null;
  readonly contextMetrics: ReturnType<typeof useThreadContextMetrics>;
  readonly now: number;
  readonly onClose: () => void;
  readonly onAskAccess: () => void;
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

      {contextSnapshot ? (
        <PopoverContextSection
          metrics={contextMetrics}
          details={usage.contextDetails}
          compaction={usage.compact ?? null}
        />
      ) : null}

      {state.usage?.kind === "access" ? (
        <PopoverUsageAccessSection
          environmentId={environmentId}
          usage={usage}
          onAsk={onAskAccess}
        />
      ) : state.usage ? (
        <PopoverUsageSection
          display={state.usage}
          plan={
            state.usage.kind === "pool"
              ? null
              : (usage.providers.find(
                  (provider) => provider.instanceId === usage.providerInstanceId,
                )?.auth.label ?? null)
          }
          now={now}
          onClose={onClose}
        />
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
  const [askingAccess, setAskingAccess] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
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
  const accessProvider = state.needsUsageAccess
    ? usage.providers.find((entry) => entry.instanceId === usage.providerInstanceId)
    : undefined;
  const usageAccessPrompt = accessProvider
    ? {
        environmentId,
        environmentLabel: "",
        instanceId: accessProvider.instanceId,
        driver: accessProvider.driver,
      }
    : null;

  const contextSummary =
    state.contextPercent !== null
      ? gt`Context ${{ percent: Math.round(state.contextPercent) }}% used`
      : contextSnapshot
        ? gt`Context ${{ tokens: tokens(contextSnapshot.usedTokens) }} tokens used`
        : null;
  const usageSummary =
    state.minUsageRemainingPercent !== null
      ? gt`Usage ${{ left: Math.round(state.minUsageRemainingPercent) }}% left`
      : null;

  const primaryLine =
    state.ring.driver === "context"
      ? (contextSummary ?? usageSummary)
      : (usageSummary ?? contextSummary);
  const secondaryMetric = state.ring.driver === "context" ? usageSummary : contextSummary;
  const secondaryLine = secondaryMetric
    ? gt`${{ summary: secondaryMetric }} · Click for details`
    : gt`Click for details`;
  const ariaLabel = primaryLine
    ? gt`Context and usage: ${{ summary: primaryLine }}`
    : gt`Context and usage`;

  const triggerButton = (
    <Button
      type="button"
      variant="ghost"
      size={size === "xs" ? "icon-xs" : "icon-sm"}
      aria-label={ariaLabel}
      data-composer-usage-ring="true"
      data-usage-ring-driver={state.ring.driver}
      data-usage-ring-tone={state.ring.tone ?? "neutral"}
      data-usage-ring-access={state.needsUsageAccess ? "pending" : undefined}
      className="relative shrink-0"
    />
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger render={<PopoverTrigger render={triggerButton} />}>
          <RingGlyph fillPercent={state.ring.fillPercent} tone={state.ring.tone} />
          {state.needsUsageAccess ? (
            <span
              aria-hidden
              className="absolute top-1 right-1 size-1.5 rounded-full bg-info ring-2 ring-background"
            />
          ) : null}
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
        ref={popupRef}
        // A click opens it on the popup itself, so its first link shows no focus ring.
        initialFocus={(openType) => (openType === "keyboard" ? true : popupRef.current)}
        side="top"
        align="end"
        sideOffset={8}
        padding="none"
        width="md"
        touchBackdrop
      >
        <ComposerUsagePopoverBody
          environmentId={environmentId}
          state={state}
          usage={usage}
          contextSnapshot={contextSnapshot}
          contextMetrics={contextMetrics}
          now={now}
          onClose={() => setOpen(false)}
          onAskAccess={() => {
            setOpen(false);
            setAskingAccess(true);
          }}
        />
      </PopoverPopup>
      {askingAccess && usageAccessPrompt ? (
        <UsageAccessDialog prompts={[usageAccessPrompt]} onOpenChange={setAskingAccess} />
      ) : null}
    </Popover>
  );
}

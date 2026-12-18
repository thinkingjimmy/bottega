/**
 * [INPUT]: Active thread usage limits, context window snapshot, compact action, and usage access prompt.
 * [OUTPUT]: ComposerUsageRing: the ring trigger and its context, usage and access popover.
 * [POS]: Composer-embedded entry point for checking context fill and provider usage limits at a glance.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useGT } from "gt-react";
import { useRef, useState } from "react";

import type { ThreadDetailsUsageInput } from "~/components/chat/ThreadDetailsUsage";
import { composerFloatingLayerProps } from "~/components/chat/composerEventScope";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { UsageAccessDialog } from "~/components/usage/UsageAccessDialog";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens as tokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { useThreadContextMetrics } from "./ThreadContextWindow";
import {
  type ComposerUsageRingState,
  type UsageRingTone,
  deriveComposerUsageRingState,
} from "./contextUsageRing.logic";
import { ContextSection, UsageAccessSection, UsageLimitsSection } from "./UsageSections";

const RING_RADIUS = 5.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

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
  const locale = useFormattingLocale();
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
            ? gt`${{ tokens: tokens(untilCompact, locale) }} until auto-compact. Consider compacting before long tasks.`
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

function ComposerUsagePopoverBody({
  environmentId,
  state,
  usage,
  providers,
  contextSnapshot,
  contextMetrics,
  now,
  onClose,
  onAskAccess,
}: {
  readonly environmentId: EnvironmentId;
  readonly state: ComposerUsageRingState;
  readonly usage: ThreadDetailsUsageInput;
  readonly providers: readonly ServerProvider[];
  readonly contextSnapshot: ContextWindowSnapshot | null;
  readonly contextMetrics: ReturnType<typeof useThreadContextMetrics>;
  readonly now: number;
  readonly onClose: () => void;
  readonly onAskAccess: () => void;
}) {
  const verdict = useVerdictCopy(state, contextSnapshot);
  const provider = providers.find((entry) => entry.instanceId === usage.providerInstanceId);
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
        <ContextSection
          metrics={contextMetrics}
          details={usage.contextDetails}
          compaction={usage.compact ?? null}
        />
      ) : null}

      {state.usage?.kind === "access" ? (
        <UsageAccessSection environmentId={environmentId} onAsk={onAskAccess} />
      ) : state.usage ? (
        <UsageLimitsSection
          display={state.usage}
          agentName={provider ? resolveProviderInstanceDisplayName(provider) : null}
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
  const locale = useFormattingLocale();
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
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const state = deriveComposerUsageRingState({
    providerInstanceId: usage.providerInstanceId,
    model: usage.model,
    providers,
    sources: usage.sources,
    contextWindow: contextSnapshot,
    now,
  });

  if (!state) return null;
  const accessProvider = state.needsUsageAccess
    ? providers.find((entry) => entry.instanceId === usage.providerInstanceId)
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
        ? gt`Context ${{ tokens: tokens(contextSnapshot.usedTokens, locale) }} tokens used`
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
          providers={providers}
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

/**
 * [INPUT]: Context metrics, compaction, normalized usage limits, independent quota rows, and the usage access request.
 * [OUTPUT]: ContextSection, UsageLimitsSection, UsageAccessSection, PoolWindowItem, MeterRow, usage tone helpers, ThreadContextWindow, and ThreadDetailsUsageSection.
 * [POS]: The context and usage sections shared by the composer ring popover, sidebar usage popover, and thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ServerProviderUsageWindow, ThreadId } from "@t3tools/contracts";
import { AuthProvidersManageScope } from "@t3tools/contracts";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  GaugeIcon,
  LayersIcon,
  LoaderCircleIcon,
  Minimize2Icon,
} from "lucide-react";
import { type ReactElement, type ReactNode, useId, useState } from "react";

import { ThreadDetailsCollapsibleSection } from "~/bottega/composer/ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "~/bottega/composer/threadDetailsCollapseStore";
import { nextPoolReset, poolSources } from "~/components/chat/ThreadDetailsUsage.logic";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useClientSettings } from "~/hooks/useSettings";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens as tokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { useEnvironmentScope } from "~/state/session";
import {
  ContextBreakdownList,
  ContextWindowBar,
  type ThreadCompaction,
  type ThreadContextDetails,
  useThreadContextMetrics,
} from "./ThreadContextWindow";
import {
  type ComposerUsageLimitsDisplay,
  type UsageRingTone,
  usageRemainingTone,
} from "./contextUsageRing.logic";
import { USAGE_SETTINGS_PATH } from "./settings";

/** The popover divides its sections; thread details frames each block itself. */
const POPOVER_FRAME = "border-t border-border/70 px-3.5 py-2.5";
const DETAILS_FRAME = "px-2.5 py-1";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

export function usageBarToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "bg-error";
  if (tone === "warning") return "bg-warning";
  return "bg-foreground/80";
}

export function usageValueToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "text-error-foreground";
  if (tone === "warning") return "text-warning-foreground";
  return "text-foreground";
}

function SectionAction({
  label,
  icon,
  render,
}: {
  readonly label: string;
  readonly icon: ReactNode;
  readonly render: (props: { className: string; "aria-label": string }) => ReactElement;
}) {
  return (
    <SharedTooltipTrigger
      label={label}
      render={render({
        "aria-label": label,
        // The icon stays in the visible line when the whole label needs a second line.
        className:
          "inline-flex h-5 min-w-6 cursor-pointer flex-row-reverse flex-wrap content-start items-center gap-x-1 overflow-hidden rounded-sm text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:text-muted-foreground",
      })}
    >
      <span aria-hidden className="flex h-5 shrink-0 items-center [&_svg]:size-3">
        {icon}
      </span>
      <span aria-hidden className="shrink-0 leading-5 whitespace-nowrap">
        {label}
      </span>
    </SharedTooltipTrigger>
  );
}

/** Compacting runs in place and reports the space it frees. */
function useCompactAction(details: ThreadCompaction | null, used: number) {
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

export function ContextSection({
  metrics,
  details,
  compaction,
  className = POPOVER_FRAME,
  showHeader = true,
  expanded,
  onToggle,
}: {
  readonly className?: string;
  readonly showHeader?: boolean;
  /** Thread details keeps the breakdown open across re-renders of its card. */
  readonly expanded?: boolean;
  readonly onToggle?: () => void;
  readonly metrics: ReturnType<typeof useThreadContextMetrics>;
  readonly details: ThreadContextDetails | null;
  readonly compaction: ThreadCompaction | null;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const detailsId = useId();
  const [ownExpanded, setOwnExpanded] = useState(false);
  const showDetails = expanded ?? ownExpanded;
  const toggleDetails = onToggle ?? (() => setOwnExpanded((value) => !value));
  const { breakdown, used, max, fill, threshold, inputTokens, cachedInputTokens, outputTokens } =
    metrics;
  const compact = useCompactAction(compaction ?? details, used);
  const label =
    fill !== null
      ? gt`${{ used: Math.round(fill) }}% used`
      : gt`${{ usedTokens: tokens(used, locale) }} tokens used`;
  return (
    <div className={className} data-composer-usage-context="true">
      {showHeader ? (
        <div className="flex items-center justify-between gap-2 pb-1.5 text-xs font-medium text-muted-foreground">
          <span>{gt`Context`}</span>
          {max != null && max > 0 ? (
            <span className="tabular-nums">
              {tokens(used, locale)} / {tokens(max, locale)}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
          <span className="min-w-0 truncate font-medium text-foreground">{label}</span>
          <span
            className={cn(
              "flex min-w-0 items-center justify-end gap-1.5 text-muted-foreground",
              compact.available && "min-w-6",
            )}
          >
            {threshold ? (
              <span className="truncate">
                {gt`${{ tokens: tokens(Math.max(0, threshold - used), locale) }} until auto-compact`}
                {compact.available ? <span aria-hidden>{" ·"}</span> : null}
              </span>
            ) : null}
            {compact.available ? (
              <SectionAction
                label={compact.compacting ? gt`Compacting…` : gt`Compact now`}
                icon={
                  compact.compacting ? (
                    <LoaderCircleIcon className="animate-spin" />
                  ) : (
                    <Minimize2Icon />
                  )
                }
                render={(props) => (
                  <button
                    type="button"
                    data-composer-usage-compact="true"
                    disabled={compact.start === null}
                    onClick={compact.start ?? undefined}
                    {...props}
                  />
                )}
              />
            ) : null}
          </span>
        </div>
        <ContextWindowBar used={used} fill={fill} breakdown={breakdown} label={label} />
        {inputTokens !== null || outputTokens !== null ? (
          <div
            data-composer-usage-tokens="true"
            className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-2xs text-muted-foreground tabular-nums"
          >
            {inputTokens !== null ? (
              <span>
                {cachedInputTokens !== null && cachedInputTokens > 0
                  ? gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}, ${{ cached: cachedInputTokens.toLocaleString(locale) }} cached`
                  : gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}`}
              </span>
            ) : null}
            {outputTokens !== null ? (
              <span>{gt`Output: ${{ tokens: outputTokens.toLocaleString(locale) }}`}</span>
            ) : null}
          </div>
        ) : null}
        {compact.compacting ? (
          <span className="text-2xs text-muted-foreground">
            {gt`Summarizing earlier messages to free up space…`}
          </span>
        ) : compact.freed !== null ? (
          <span className="text-2xs text-success-foreground">
            {gt`Compacted. Freed ${{ tokens: tokens(compact.freed, locale) }}.`}
          </span>
        ) : null}
        {breakdown ? (
          <>
            <button
              type="button"
              aria-expanded={showDetails}
              aria-controls={showDetails ? detailsId : undefined}
              onClick={toggleDetails}
              className="inline-flex items-center gap-1 self-start text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {showDetails ? gt`Hide details` : gt`Show details`}
              {showHeader ? (
                <ChevronDownIcon
                  aria-hidden
                  className={cn("size-3 transition-transform", showDetails && "rotate-180")}
                />
              ) : (
                <ChevronRightIcon
                  aria-hidden
                  className={cn(
                    "size-3 transition-transform duration-150 ease-out motion-reduce:transition-none",
                    showDetails ? "rotate-90" : "rtl:rotate-180",
                  )}
                />
              )}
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

/** A meter in the sections' shape: a title and an aside above a full-width bar, notes below. */
export function MeterRow({
  title,
  aside,
  fill,
  tick = null,
  barClassName,
  titleClassName = "text-foreground",
  asideClassName = "text-muted-foreground",
  notes,
  notesAside = null,
  ...props
}: {
  readonly title: string;
  readonly aside: string | null;
  /** From 0 to 100. */
  readonly fill: number;
  readonly tick?: number | null;
  readonly barClassName: string;
  readonly titleClassName?: string;
  readonly asideClassName?: string;
  readonly notes: string | null;
  readonly notesAside?: string | null;
} & { readonly [data: `data-${string}`]: string }) {
  return (
    <div className="flex flex-col gap-1.5" {...props}>
      <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
        <span className={cn("min-w-0 truncate font-medium", titleClassName)}>{title}</span>
        {aside ? (
          <span className={cn("shrink-0 whitespace-nowrap", asideClassName)}>{aside}</span>
        ) : null}
      </div>
      <span className="relative h-1 w-full rounded-full bg-muted-foreground/15 forced-colors:outline">
        {fill > 0 ? (
          <span
            className={cn(
              "absolute inset-y-0 left-0 rounded-full forced-colors:bg-[Highlight]",
              barClassName,
            )}
            style={{ width: `max(${Math.min(100, fill)}%, 4px)` }}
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
      {notes || notesAside ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-2xs tabular-nums text-muted-foreground">
          {notes ? <span>{notes}</span> : null}
          {notesAside ? <span>{notesAside}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** One limit window: its label and room left above a full-width bar, reset and notes below. */
function UsageWindowRow({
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
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const tone = usageRemainingTone(left);
  return (
    <MeterRow
      data-composer-usage-window="true"
      title={label}
      aside={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ remaining: left }}% left`}
      asideClassName={cn("font-medium", usageValueToneClass(tone))}
      fill={displayed}
      tick={tick === null ? null : usageLimitDisplayPercent(tick, showUsed)}
      barClassName={usageBarToneClass(tone)}
      notes={reset}
      notesAside={notes}
    />
  );
}

function InstanceWindowItem({
  window,
  now,
  label,
}: {
  readonly label?: string;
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
    <UsageWindowRow
      label={label ?? window.label}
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

export function PoolWindowItem({
  window,
  now,
  label,
}: {
  readonly window: LimitPoolWindow;
  readonly now: number;
  readonly label?: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const left = window.remainingPercent;
  const accounts = window.members.length;
  const next = nextPoolReset(window, now);
  const from = poolSources(window);
  const duration = next ? formatDuration(next.at - now, m) : null;
  const notes = [
    ...(window.pace ? [m(PACE_LABEL[window.pace])] : []),
    ...(from.hubs.length > 0 ? [gt`From ${{ sources: from.hubs.join(", ") }}`] : []),
  ];
  return (
    <UsageWindowRow
      label={label ?? window.label}
      left={left}
      tick={window.paceRemainingPercent}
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

export function UsageLimitsSection({
  display,
  agentName,
  now,
  onClose,
  className = POPOVER_FRAME,
  showHeader = true,
  children,
}: {
  readonly className?: string;
  readonly showHeader?: boolean;
  /** Rows after the agent's own, such as quotas reported by another source. */
  readonly children?: ReactNode;
  readonly display: ComposerUsageLimitsDisplay;
  readonly agentName: string | null;
  readonly now: number;
  readonly onClose?: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div className={className} data-composer-usage-limits="true">
      {showHeader ? (
        <div className="flex items-center justify-between gap-2 pb-1.5">
          <span className="min-w-0 max-w-[calc(100%-2rem)] shrink-0 truncate text-xs font-medium text-muted-foreground">
            {agentName ? gt`Usage · ${{ agent: agentName }}` : gt`Usage`}
          </span>
          <SectionAction
            label={gt`Open usage`}
            icon={<ArrowUpRightIcon />}
            render={(props) => <Link to={USAGE_SETTINGS_PATH} onClick={onClose} {...props} />}
          />
        </div>
      ) : null}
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
          {children}
        </div>
      )}
    </div>
  );
}

/** The agent's limits wait for the user's answer; "Needs permission" asks for it. */
export function UsageAccessSection({
  environmentId,
  onAsk,
  className = POPOVER_FRAME,
  variant = "popover",
  children,
}: {
  readonly className?: string;
  readonly variant?: "popover" | "details";
  readonly children?: ReactNode;
  readonly environmentId: EnvironmentId;
  readonly onAsk: () => void;
}) {
  const gt = useGT();
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const status = (
    <>
      <span aria-hidden className="size-1.5 rounded-full bg-info" />
      {gt`Needs permission`}
    </>
  );
  if (variant === "details") {
    return (
      <div className={className} data-composer-usage-access="true">
        <div className="flex items-center justify-between gap-2 py-0.5 text-xs">
          <span className="min-w-0 truncate text-muted-foreground">
            {gt`Authorize to read usage limits`}
          </span>
          {canAnswer ? (
            <button
              type="button"
              onClick={onAsk}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm font-medium text-info-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {gt`Needs permission`}
              <ArrowUpRightIcon aria-hidden className="size-3" />
            </button>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-info-foreground">
              {status}
            </span>
          )}
        </div>
        {children ? <div className="mt-2 flex flex-col gap-3">{children}</div> : null}
      </div>
    );
  }
  return (
    <div className={className} data-composer-usage-access="true">
      <div className="flex items-center justify-between gap-2 pb-2 text-xs font-medium">
        <span className="text-muted-foreground">{gt`Usage`}</span>
        {canAnswer ? (
          <button
            type="button"
            onClick={onAsk}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-info-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            {status}
            <ArrowUpRightIcon aria-hidden className="size-3" />
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-info-foreground">{status}</span>
        )}
      </div>
      {children ? (
        <div className="flex flex-col gap-3">{children}</div>
      ) : (
        <div aria-hidden className="flex flex-col gap-2.5 pb-1">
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
      )}
    </div>
  );
}

/** The context block of thread details, drawn as a unified collapsible section. */
export function ThreadContextWindow({
  usage,
  details,
  compaction,
  expanded,
  onToggle,
  environmentId,
  threadId,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly details: ThreadContextDetails | null;
  readonly compaction: ThreadCompaction | null;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const headingId = useId();
  const bodyId = useId();
  const [sectionExpanded, toggleSection] = useThreadDetailsSectionExpanded("context", true);
  const metrics = useThreadContextMetrics({ usage, details, environmentId, threadId });
  const summary =
    metrics.max != null && metrics.max > 0
      ? `${tokens(metrics.used, locale)} / ${tokens(metrics.max, locale)}`
      : metrics.fill !== null
        ? `${Math.round(metrics.fill)}%`
        : null;
  return (
    <ThreadDetailsCollapsibleSection
      headingId={headingId}
      bodyId={bodyId}
      title={gt`Context`}
      accessibleTitle={gt`Context window`}
      icon={<LayersIcon aria-hidden />}
      summary={summary ? <span>{summary}</span> : null}
      expanded={sectionExpanded}
      onToggle={toggleSection}
      data-thread-details-compact-rows
    >
      <ContextSection
        className={DETAILS_FRAME}
        showHeader={false}
        metrics={metrics}
        details={details}
        compaction={compaction}
        expanded={expanded}
        onToggle={onToggle}
      />
    </ThreadDetailsCollapsibleSection>
  );
}

interface ThreadUsageQuotaWindow {
  readonly key: string;
  readonly accountLabel: string | null;
  readonly window: ServerProviderUsageWindow;
}

function lowestRemainingPercent(
  limits: ComposerUsageLimitsDisplay,
  quotas: ReadonlyArray<ThreadUsageQuotaWindow>,
): number | null {
  const remainingPercents = [
    ...(limits.kind === "pool"
      ? limits.windows.map((window) => window.remainingPercent)
      : limits.kind === "instance"
        ? limits.windows.map((window) => remainingPercent(window))
        : []),
    ...quotas.map(({ window }) => remainingPercent(window)),
  ];
  return remainingPercents.length > 0 ? Math.min(...remainingPercents) : null;
}

/** Unified collapsible Usage section for ThreadDetailsPanel, keeping header/summary logic in Bottega. */
export function ThreadDetailsUsageSection({
  limits,
  quotas,
  agentName,
  now,
  environmentId,
  onAskAccess,
  accessDialog,
}: {
  readonly limits: ComposerUsageLimitsDisplay;
  readonly quotas: ReadonlyArray<ThreadUsageQuotaWindow>;
  readonly agentName: string | null;
  readonly now: number;
  readonly environmentId: EnvironmentId;
  readonly onAskAccess: () => void;
  readonly accessDialog: ReactNode;
}) {
  const gt = useGT();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const [expanded, toggleExpanded] = useThreadDetailsSectionExpanded("usage", true);
  const lowestRemaining = lowestRemainingPercent(limits, quotas);
  const quotaRows = quotas.map(({ key, accountLabel, window }) => (
    <InstanceWindowItem
      key={key}
      window={window}
      now={now}
      label={accountLabel ? `${accountLabel} · ${window.label}` : window.label}
    />
  ));
  const title =
    limits.kind === "access"
      ? gt`Usage`
      : agentName
        ? gt`Usage · ${{ agent: agentName }}`
        : gt`Usage`;
  const summary =
    limits.kind === "access" ? (
      <span className="inline-flex items-center gap-1.5 font-medium text-info-foreground">
        <span aria-hidden className="size-1.5 rounded-full bg-info" />
        {gt`Needs permission`}
      </span>
    ) : !expanded && lowestRemaining !== null ? (
      <span>
        {showUsed
          ? gt`${{ used: usageLimitDisplayPercent(lowestRemaining, true) }}% used`
          : gt`${{ remaining: lowestRemaining }}% left`}
      </span>
    ) : null;
  const openUsageAction =
    limits.kind !== "access" ? (
      <SectionAction
        label={gt`Open usage`}
        icon={<ArrowUpRightIcon />}
        render={(props) => <Link to={USAGE_SETTINGS_PATH} {...props} />}
      />
    ) : null;

  return (
    <ThreadDetailsCollapsibleSection
      headingId="thread-details-usage-heading"
      bodyId="thread-details-usage-body"
      title={title}
      accessibleTitle={gt`Usage limits`}
      icon={<GaugeIcon aria-hidden />}
      summary={summary}
      actions={openUsageAction}
      expanded={expanded}
      onToggle={toggleExpanded}
      data-thread-details-compact-rows
    >
      {limits.kind === "access" ? (
        <>
          {/* Bound HTTP sources can report quotas before this provider has usage access. */}
          <UsageAccessSection
            className={DETAILS_FRAME}
            variant="details"
            environmentId={environmentId}
            onAsk={onAskAccess}
          >
            {quotaRows.length > 0 ? quotaRows : null}
          </UsageAccessSection>
          {accessDialog}
        </>
      ) : (
        <UsageLimitsSection
          className={DETAILS_FRAME}
          showHeader={false}
          display={limits}
          agentName={agentName}
          now={now}
        >
          {quotaRows}
        </UsageLimitsSection>
      )}
    </ThreadDetailsCollapsibleSection>
  );
}

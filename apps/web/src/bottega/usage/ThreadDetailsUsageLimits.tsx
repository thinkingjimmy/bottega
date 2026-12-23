/**
 * [INPUT]: Normalized usage limits, independent HTTP quotas, provider metadata, current timestamp, and access dialog wiring.
 * [OUTPUT]: ThreadDetailsUsageSection, rendering grouped provider-logo collapsible usage limits with 2-column slim-rail meters and dotted collapsed summaries.
 * [POS]: Bottega's thread details usage section, separating multi-group limits UI from shared popover/sidebar usage sections.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { LimitPace } from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, GaugeIcon } from "~/bottega/icons";
import { Fragment, type ReactNode, useId } from "react";

import {
  ThreadDetailsCollapsibleHeader,
  ThreadDetailsCollapsibleSection,
} from "~/bottega/composer/ThreadDetailsCollapsibleSection";
import { useThreadDetailsScopedSectionExpanded } from "~/bottega/composer/threadDetailsCollapseStore";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { poolSources } from "~/components/chat/ThreadDetailsUsage.logic";
import { Collapsible, CollapsiblePanel } from "~/components/ui/collapsible";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
} from "~/components/usage/usagePagePreferences";
import { useClientSettings, usePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import type { ComposerUsageLimitsDisplay, UsageRingTone } from "./contextUsageRing.logic";
import { USAGE_SETTINGS_PATH } from "./settings";
import {
  type ThreadUsageLimitGroup,
  type ThreadUsageLimitReading,
  type ThreadUsageQuotaWindow,
  buildThreadUsageGroups,
  resolveUsageGroupLabel,
  summarizeCollapsedUsageGroup,
} from "./threadDetailsUsageLimits.logic";
import {
  SectionAction,
  UsageAccessSection,
  usageBarToneClass,
  usageValueToneClass,
} from "./UsageSections";

const DETAILS_FRAME = "px-2.5 py-1";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

function openUsageLimits() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

function usageOverflowToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "font-semibold text-error-foreground";
  if (tone === "warning") return "font-semibold text-warning-foreground";
  return "font-medium text-muted-foreground";
}

function GroupLogo({
  driver,
  label,
  isPool,
  provider,
}: {
  readonly driver: ThreadUsageLimitGroup["driver"];
  readonly label: string;
  readonly isPool: boolean;
  readonly provider: ServerProvider | undefined;
}) {
  if (!driver) return <GaugeIcon aria-hidden />;
  const isOwnInstance = !isPool && provider && driver === provider.driver;
  return (
    <ProviderInstanceIcon
      driverKind={driver}
      displayName={label}
      {...(isOwnInstance
        ? {
            accentColor: provider.accentColor,
            ...(provider.driver === "acpRegistry" && provider.iconUrl
              ? { acpRegistryIconUrl: provider.iconUrl }
              : {}),
          }
        : {})}
      iconClassName="size-4"
    />
  );
}

function formatResetDetail(
  reading: ThreadUsageLimitReading,
  now: number,
  timestampFormat: ReturnType<typeof usePrimarySettings<string>>,
  m: ReturnType<typeof useMessages>,
  gt: ReturnType<typeof useGT>,
): { readonly short: string | null; readonly full: string | null } {
  if (reading.resetsAt === null || reading.resetAtMs === null) {
    return { short: null, full: null };
  }
  const duration = formatDuration(reading.resetAtMs - now, m);
  const time = formatUpcomingTimestamp(
    reading.resetsAt,
    timestampFormat as Parameters<typeof formatUpcomingTimestamp>[1],
    now,
    undefined,
    m,
  );
  if (reading.accounts > 1 && reading.next) {
    return {
      short: `+${reading.next.restoresPercent}% · ${duration}`,
      full: gt`+${{ percent: reading.next.restoresPercent }}% in ${{ duration }} · ${{ time }}`,
    };
  }
  return {
    short: reading.left === 0 ? gt`Resets in ${{ duration }}` : duration,
    full: gt`Resets in ${{ duration }} · ${{ time }}`,
  };
}

function CollapsedGroupTooltip({
  group,
  now,
  showUsed,
}: {
  readonly group: ThreadUsageLimitGroup;
  readonly now: number;
  readonly showUsed: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const heading =
    group.accountCount > 1
      ? `${group.label} · ${m(
          msg`${plural(
            { count: group.accountCount },
            {
              one: part`${{ count: group.accountCount }} account`,
              other: part`${{ count: group.accountCount }} accounts`,
            },
          )}`,
        )}`
      : group.accountLabel
        ? `${group.label} · ${group.accountLabel}`
        : group.label;

  return (
    <div className="flex max-w-64 flex-col gap-1.5 text-xs tabular-nums">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-foreground">{heading}</span>
        <span className="text-2xs text-muted-foreground">
          {showUsed
            ? gt({ context: "consumed usage" })`Used`
            : gt({ context: "remaining usage" })`Left`}
        </span>
      </div>
      <div className="flex flex-col gap-1.5 border-t border-border/60 pt-1.5">
        {group.readings.map((reading) => {
          const reset = formatResetDetail(reading, now, timestampFormat, m, gt);
          const subtitle = [reset.full, reading.pace ? m(PACE_LABEL[reading.pace]) : null]
            .filter((part): part is string => part !== null)
            .join(" · ");
          const valueLabel = showUsed
            ? gt`${{ used: reading.displayed }}% used`
            : gt`${{ remaining: reading.left }}% left`;
          return (
            <div key={reading.key} className="flex flex-col gap-0.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate font-medium text-foreground">{reading.window.label}</span>
                <span className={cn("shrink-0 font-medium", usageValueToneClass(reading.tone))}>
                  {valueLabel}
                </span>
              </div>
              {subtitle ? <span className="text-2xs text-muted-foreground">{subtitle}</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function UsageLimitRailRow({
  reading,
  accountLabel,
  now,
  showUsed,
}: {
  readonly reading: ThreadUsageLimitReading;
  readonly accountLabel: string | null;
  readonly now: number;
  readonly showUsed: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const descriptionId = useId();

  const { window, pool, accounts, left, displayed, pace, timeLeft, tick, ahead, tone, wide } =
    reading;
  const from = pool ? poolSources(pool) : null;
  const sourceLabels = from
    ? [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])]
    : [];
  const reset = formatResetDetail(reading, now, timestampFormat, m, gt);
  const details = [
    accountLabel || null,
    pace && timeLeft !== null
      ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
      : null,
    reset.full,
    sourceLabels.length > 0 ? gt`From ${{ sources: sourceLabels.join(", ") }}` : null,
  ].filter((detail): detail is string => detail !== null);

  const title = showUsed
    ? accounts > 1
      ? gt`${{ label: window.label }}: ${{ used: displayed }}% used across ${{ accounts }} accounts`
      : gt`${{ label: window.label }}: ${{ used: displayed }}% used`
    : accounts > 1
      ? gt`${{ label: window.label }}: ${{ remaining: left }}% left across ${{ accounts }} accounts`
      : gt`${{ label: window.label }}: ${{ remaining: left }}% left`;
  const ariaValue = showUsed ? gt`${{ used: displayed }}% used` : gt`${{ remaining: left }}% left`;

  const tooltip = (
    <div className="flex max-w-64 flex-col gap-0.5 text-muted-foreground tabular-nums">
      <span className="font-medium text-foreground">{title}</span>
      {details.map((detail) => (
        <span key={detail}>{detail}</span>
      ))}
    </div>
  );

  const inlinePace = wide && pace ? m(PACE_LABEL[pace]) : null;

  return (
    <SharedTooltipTrigger
      side="left"
      sideOffset={16}
      label={tooltip}
      render={
        <Link
          to={USAGE_SETTINGS_PATH}
          onClick={openUsageLimits}
          data-composer-usage-window="true"
          aria-label={
            accounts > 1 ? title : gt`${{ label: window.label }}: ${{ value: ariaValue }}`
          }
          aria-describedby={details.length > 0 ? descriptionId : undefined}
          className={cn(
            "group/limit flex min-w-[min(6.75rem,100%)] grow flex-col gap-1 rounded-md px-2 py-1.5 text-left outline-none transition-colors hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-black/[0.06] dark:hover:bg-white/[0.08] dark:active:bg-white/[0.12]",
            wide ? "basis-full" : "basis-[45%]",
          )}
        />
      }
    >
      <div className="flex items-baseline justify-between gap-1.5 text-xs tabular-nums">
        <span className="min-w-0 truncate font-medium text-foreground/85 group-hover/limit:text-foreground">
          {window.label}
        </span>
        <span className={cn("shrink-0 font-medium", usageValueToneClass(tone))}>{displayed}%</span>
      </div>
      <span className="relative h-1 w-full rounded-full bg-muted-foreground/15 forced-colors:outline">
        {displayed > 0 ? (
          <span
            className={cn(
              "absolute inset-y-0 start-0 rounded-full forced-colors:bg-[Highlight]",
              usageBarToneClass(tone),
            )}
            style={{ width: `max(${Math.min(100, displayed)}%, 4px)` }}
          />
        ) : null}
        {tick !== null ? (
          <span
            aria-hidden
            className={cn(
              "absolute -top-[3px] h-2.5 -translate-x-1/2",
              ahead ? "w-[1.5px] bg-warning" : "w-px bg-foreground/65",
            )}
            style={{ insetInlineStart: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
          />
        ) : null}
      </span>
      {reset.short || inlinePace ? (
        <div
          className={cn(
            "flex items-baseline justify-between gap-1.5 text-2xs tabular-nums",
            left === 0 ? "font-medium text-error-foreground" : "text-muted-foreground",
          )}
        >
          {reset.short ? <span className="min-w-0 truncate">{reset.short}</span> : <span />}
          {inlinePace ? <span className="shrink-0">{inlinePace}</span> : null}
        </div>
      ) : null}
      {details.length > 0 ? (
        <span id={descriptionId} hidden>
          {details.join(". ")}
        </span>
      ) : null}
    </SharedTooltipTrigger>
  );
}

function UsageLimitGroupBlock({
  group,
  environmentId,
  providerInstanceId,
  provider,
  now,
  showUsed,
  headingId,
}: {
  readonly group: ThreadUsageLimitGroup;
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly provider: ServerProvider | undefined;
  readonly now: number;
  readonly showUsed: boolean;
  readonly headingId?: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const bodyId = useId();
  const scopeKey = JSON.stringify([environmentId, providerInstanceId, group.key]);
  const [expanded, toggleExpanded, setExpanded] = useThreadDetailsScopedSectionExpanded(
    "usage",
    scopeKey,
    true,
  );
  const summary = summarizeCollapsedUsageGroup(group.readings);

  const title = (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <span className="truncate">{group.label}</span>
      {group.accountLabel ? (
        <span className="truncate text-xs font-normal text-muted-foreground">
          {group.accountLabel}
        </span>
      ) : expanded && group.accountCount > 1 ? (
        <span className="truncate text-xs font-normal text-muted-foreground">
          {m(
            msg`${plural(
              { count: group.accountCount },
              {
                one: part`${{ count: group.accountCount }} account`,
                other: part`${{ count: group.accountCount }} accounts`,
              },
            )}`,
          )}
        </span>
      ) : null}
    </span>
  );

  const collapsedSummary =
    !expanded && summary.visible.length > 0 ? (
      <span className="inline-flex items-center gap-1 text-xs tabular-nums">
        {summary.visible.map((reading, index) => (
          <Fragment key={reading.key}>
            {index > 0 ? (
              <span aria-hidden className="text-muted-foreground/60">
                ·
              </span>
            ) : null}
            <span className={cn("font-medium", usageValueToneClass(reading.tone))}>
              <span className="sr-only">{reading.window.label} </span>
              {reading.displayed}%
            </span>
          </Fragment>
        ))}
        {summary.hiddenCount > 0 ? (
          <>
            <span aria-hidden className="text-muted-foreground/60">
              ·
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1",
                usageOverflowToneClass(summary.hiddenWorstTone),
              )}
            >
              +{summary.hiddenCount}
              {summary.hiddenWorstTone ? (
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    summary.hiddenWorstTone === "error" ? "bg-error" : "bg-warning",
                  )}
                />
              ) : null}
            </span>
          </>
        ) : null}
        <span className="sr-only">
          {showUsed
            ? gt({ context: "consumed usage" })`Used`
            : gt({ context: "remaining usage" })`Left`}
        </span>
      </span>
    ) : null;

  const openUsageAction = expanded ? (
    <SectionAction
      label={gt`Open usage`}
      icon={<ArrowUpRightIcon />}
      render={(props) => <Link to={USAGE_SETTINGS_PATH} onClick={openUsageLimits} {...props} />}
    />
  ) : undefined;

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} className="min-w-0">
      <ThreadDetailsCollapsibleHeader
        headingId={headingId}
        accessibleTitle={gt`Usage limits`}
        bodyId={bodyId}
        icon={
          <GroupLogo
            driver={group.driver}
            label={group.label}
            isPool={group.isPool}
            provider={provider}
          />
        }
        title={title}
        summary={collapsedSummary}
        actions={openUsageAction}
        tooltip={
          !expanded ? (
            <CollapsedGroupTooltip group={group} now={now} showUsed={showUsed} />
          ) : undefined
        }
        expanded={expanded}
        onToggle={toggleExpanded}
      />
      <CollapsiblePanel id={bodyId}>
        <div
          className="flex flex-wrap gap-x-2.5 gap-y-1.5 px-1 pt-1 pb-0.5"
          data-composer-usage-limits="true"
        >
          {group.readings.map((reading) => (
            <UsageLimitRailRow
              key={reading.key}
              reading={reading}
              accountLabel={group.accountLabel}
              now={now}
              showUsed={showUsed}
            />
          ))}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** Unified collapsible Usage limits section for ThreadDetailsPanel with brand logos, 2-column slim rails, and dotted collapsed summaries. */
export function ThreadDetailsUsageSection({
  limits,
  quotas,
  agentName,
  provider,
  providerInstanceId = null,
  now,
  environmentId,
  onAskAccess,
  accessDialog,
}: {
  readonly limits: ComposerUsageLimitsDisplay;
  readonly quotas: ReadonlyArray<ThreadUsageQuotaWindow>;
  readonly agentName: string | null;
  readonly provider?: ServerProvider | undefined;
  readonly providerInstanceId?: ProviderInstanceId | null | undefined;
  readonly now: number;
  readonly environmentId: EnvironmentId;
  readonly onAskAccess: () => void;
  readonly accessDialog: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const fallbackScopeKey = JSON.stringify([
    environmentId,
    providerInstanceId,
    JSON.stringify([provider?.driver ?? null, null]),
  ]);
  const [fallbackExpanded, toggleFallbackExpanded] = useThreadDetailsScopedSectionExpanded(
    "usage",
    fallbackScopeKey,
    true,
  );

  const groups = buildThreadUsageGroups({
    limits,
    quotas,
    provider,
    agentName,
    fallbackLabel: gt`Usage`,
    now,
    showUsed,
  });

  if (limits.kind === "access") {
    const accessLabel = resolveUsageGroupLabel({
      driver: provider?.driver ?? null,
      isPool: false,
      accountLabel: null,
      provider,
      agentName,
      fallbackLabel: gt`Usage`,
    });
    return (
      <ThreadDetailsSection
        headingId="thread-details-usage-heading"
        title={gt`Usage limits`}
        showHeading={false}
        data-thread-details-compact-rows
      >
        <div className="flex flex-col">
          <ThreadDetailsCollapsibleHeader
            headingId="thread-details-usage-heading"
            accessibleTitle={gt`Usage limits`}
            bodyId="thread-details-usage-body"
            icon={
              <GroupLogo
                driver={provider?.driver ?? null}
                label={accessLabel}
                isPool={false}
                provider={provider}
              />
            }
            title={accessLabel}
            summary={
              <span className="inline-flex items-center gap-1.5 font-medium text-info-foreground">
                <span aria-hidden className="size-1.5 rounded-full bg-info" />
                {gt`Needs permission`}
              </span>
            }
            expanded={fallbackExpanded}
            onToggle={toggleFallbackExpanded}
          />
          {fallbackExpanded ? (
            <div id="thread-details-usage-body" className="flex flex-col pt-0.5">
              <UsageAccessSection
                className={DETAILS_FRAME}
                variant="details"
                environmentId={environmentId}
                onAsk={onAskAccess}
              />
              {accessDialog}
            </div>
          ) : (
            accessDialog
          )}
          {groups.map((group) => (
            <div key={group.key} className="mt-1 border-t border-dashed border-border/65 pt-1">
              <UsageLimitGroupBlock
                group={group}
                environmentId={environmentId}
                providerInstanceId={providerInstanceId}
                provider={provider}
                now={now}
                showUsed={showUsed}
              />
            </div>
          ))}
        </div>
      </ThreadDetailsSection>
    );
  }

  if (limits.kind === "unavailable" && groups.length === 0) {
    const unavailableLabel = resolveUsageGroupLabel({
      driver: provider?.driver ?? null,
      isPool: false,
      accountLabel: null,
      provider,
      agentName,
      fallbackLabel: gt`Usage`,
    });
    return (
      <ThreadDetailsCollapsibleSection
        headingId="thread-details-usage-heading"
        bodyId="thread-details-usage-body"
        title={unavailableLabel}
        accessibleTitle={gt`Usage limits`}
        icon={
          <GroupLogo
            driver={provider?.driver ?? null}
            label={unavailableLabel}
            isPool={false}
            provider={provider}
          />
        }
        actions={
          fallbackExpanded ? (
            <SectionAction
              label={gt`Open usage`}
              icon={<ArrowUpRightIcon />}
              render={(props) => (
                <Link to={USAGE_SETTINGS_PATH} onClick={openUsageLimits} {...props} />
              )}
            />
          ) : undefined
        }
        expanded={fallbackExpanded}
        onToggle={toggleFallbackExpanded}
        data-thread-details-compact-rows
      >
        <div className={DETAILS_FRAME} data-composer-usage-limits="true">
          <p className="pt-1 text-xs text-muted-foreground">{limitsNotice(limits.limits, m)}</p>
        </div>
      </ThreadDetailsCollapsibleSection>
    );
  }

  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="flex flex-col">
        {groups.map((group, index) => (
          <div
            key={group.key}
            className={index > 0 ? "mt-1 border-t border-dashed border-border/65 pt-1" : undefined}
          >
            <UsageLimitGroupBlock
              group={group}
              environmentId={environmentId}
              providerInstanceId={providerInstanceId}
              provider={provider}
              now={now}
              showUsed={showUsed}
              headingId={index === 0 ? "thread-details-usage-heading" : undefined}
            />
          </div>
        ))}
      </div>
    </ThreadDetailsSection>
  );
}

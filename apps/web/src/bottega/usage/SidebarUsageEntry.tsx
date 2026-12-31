/**
 * [INPUT]: Environment usage limits, pending access prompts, session permissions, sidebarUsageStyle, shared sidebar progress ring, and navigation callback.
 * [OUTPUT]: SidebarUsageEntry, showing a usage shortcut or per-agent rings with one scrollable quota panel and scoped access prompts, and SidebarAgentRingGlyph.
 * [POS]: Sidebar footer usage shortcut mounted inside SidebarChromeFooter and previewed in SidebarPreviewStage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { ServerProvider } from "@t3tools/contracts/server";
import { cursorUsageWindowDetails, formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link, useNavigate } from "@tanstack/react-router";
import { part, plural, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, GaugeIcon } from "~/bottega/icons";
import { memo, type ReactNode, useRef, useState } from "react";

import { SidebarProgressRing } from "~/bottega/sidebar/SidebarProgressRing";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "~/components/ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { UsageAccessDialog } from "~/components/usage/UsageAccessDialog";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { environmentPresentations } from "~/state/presentation";
import { useEnvironmentsWithScope } from "~/state/session";
import type { UsageRingTone } from "./contextUsageRing.logic";
import { USAGE_SETTINGS_PATH } from "./settings";
import {
  deriveCheckedAtAge,
  derivePendingSidebarUsageAccess,
  deriveSidebarUsageAgents,
  maxVisibleSidebarRings,
  partitionSidebarUsageRings,
  type SidebarPendingUsagePrompt,
  type SidebarUsageAgentEntry,
} from "./sidebarUsageRings.logic";
import { PoolWindowItem } from "./UsageSections";

function ringArcToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "stroke-error";
  if (tone === "warning") return "stroke-warning";
  return "stroke-foreground/65 group-hover/ring:stroke-foreground/85 group-data-[active=true]/ring:stroke-foreground/85";
}

function resolveAgentName(entry: Pick<SidebarUsageAgentEntry, "driver" | "label">): string {
  return entry.label ?? providerClients.get(entry.driver)?.label ?? String(entry.driver);
}

function pendingPromptKey(prompt: SidebarPendingUsagePrompt): string {
  return `${prompt.environmentId}\0${prompt.instanceId}`;
}

function PendingAccessDot({ className }: { readonly className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-sidebar-usage-pending-dot="true"
      className={cn(
        "pointer-events-none absolute size-1.5 rounded-full bg-info ring-2 ring-sidebar",
        className,
      )}
    />
  );
}

/** Circular remaining-quota ring wrapping the centered agent logo (S2 20px optical match beside 16px footer icons). */
export function SidebarAgentRingGlyph({
  driver,
  displayName,
  accentColor,
  remainingPercent,
  tone,
  size = "default",
}: {
  readonly driver: ServerProvider["driver"];
  readonly displayName: string;
  readonly accentColor?: string | undefined;
  readonly remainingPercent: number;
  readonly tone: UsageRingTone;
  readonly size?: "default" | "preview";
}) {
  const ratio = remainingPercent > 0 ? Math.max(0.04, remainingPercent / 100) : 0;
  const svgSizeClass = size === "preview" ? "size-4.5" : "size-5";
  const logoSizeClass = size === "preview" ? "size-2.25" : "size-2.5";

  return (
    <span
      data-sidebar-agent-ring={driver}
      className={cn(
        "relative isolate inline-flex shrink-0 items-center justify-center",
        svgSizeClass,
      )}
    >
      <SidebarProgressRing ratio={ratio} arcClassName={ringArcToneClass(tone)} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-foreground/82 transition-colors group-hover/ring:text-foreground group-data-[active=true]/ring:text-foreground"
      >
        <ProviderInstanceIcon
          driverKind={driver}
          displayName={displayName}
          accentColor={accentColor}
          iconClassName={logoSizeClass}
        />
      </span>
    </span>
  );
}

function SidebarUsageHeader({
  title,
  onViewAll,
  children,
}: {
  readonly title: string;
  readonly onViewAll: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  return (
    <div className="flex min-h-9.5 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3.5 text-2xs tabular-nums text-muted-foreground pointer-coarse:min-h-11">
      <Link
        to={USAGE_SETTINGS_PATH}
        onClick={onViewAll}
        data-sidebar-usage-view-all="true"
        aria-description={gt`View all`}
        className="-ms-1 inline-flex min-w-0 items-center rounded-md px-1 py-1.5 text-sm font-semibold text-foreground outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        <SharedTooltipTrigger
          label={gt`View all`}
          render={<span className="inline-flex min-w-0 items-center gap-1" />}
        >
          <span className="truncate">{title}</span>
          <ArrowUpRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </SharedTooltipTrigger>
      </Link>
      {children}
    </div>
  );
}

/** Keep the permission action available while the authorized limits scroll. */
function SidebarPendingAccessStrip({
  pendingCount,
  canAnswer,
  onAskAccess,
}: {
  readonly pendingCount: number;
  readonly canAnswer: boolean;
  readonly onAskAccess: () => void;
}) {
  const gt = useGT();
  return (
    <div
      data-sidebar-usage-pending-strip="true"
      className="flex shrink-0 items-center justify-between gap-2 border-t border-border/50 bg-info/8 px-3.5 py-2 text-2xs"
    >
      <span className="flex min-w-0 items-center gap-1.5 text-foreground">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-info" />
        <span className="truncate">
          {gt`${plural(
            { count: pendingCount },
            {
              one: part`${{ count: pendingCount }} more agent needs permission`,
              other: part`${{ count: pendingCount }} more agents need permission`,
            },
          )}`}
        </span>
      </span>
      {canAnswer ? (
        <button
          type="button"
          data-sidebar-usage-allow="true"
          onClick={onAskAccess}
          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-sm font-medium text-info-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span>{gt`Allow`}</span>
          <ArrowUpRightIcon aria-hidden="true" className="size-2.75" />
        </button>
      ) : null}
    </div>
  );
}

function revealUsageGroup(group: HTMLElement | null) {
  if (!group) return;
  // The popover positioner sets the list's available height after mounting the groups.
  const frame = requestAnimationFrame(() => group.scrollIntoView({ block: "nearest" }));
  return () => cancelAnimationFrame(frame);
}

function SidebarUsageGroup({
  entry,
  updated,
  now,
  active,
}: {
  readonly entry: SidebarUsageAgentEntry;
  readonly updated: string | null;
  readonly now: number;
  readonly active: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const name = resolveAgentName(entry);
  const windowLabel = (window: SidebarUsageAgentEntry["windows"][number]) => {
    if (entry.driver === "cursor") {
      return cursorUsageWindowDetails(window.id, entry.pool, m)?.label ?? window.label;
    }
    switch (window.label) {
      case "Session":
        return gt({ context: "usage limit period" })`Session`;
      case "Weekly":
        return gt({ context: "usage limit period" })`Weekly`;
      case "Monthly":
        return gt({ context: "usage limit period" })`Monthly`;
      case "Claude and GPT session":
        return gt`Claude and GPT · Session`;
      case "Claude and GPT weekly":
        return gt`Claude and GPT · Weekly`;
      default:
        return window.label;
    }
  };

  return (
    <section
      aria-label={name}
      data-sidebar-usage-detail={entry.driver}
      ref={active ? revealUsageGroup : undefined}
      className="flex scroll-my-2 flex-col gap-0.5 border-t border-border/60 pt-1.5 not-last:pb-2 first:border-0 first:pt-0"
    >
      <div className="sticky top-0 z-10 flex min-h-7 items-center gap-1.5 bg-popover">
        <ProviderInstanceIcon
          driverKind={entry.driver}
          displayName={name}
          accentColor={entry.accentColor}
          iconClassName="size-4"
        />
        <span className="min-w-0 truncate text-xs font-semibold text-foreground">{name}</span>
        {entry.plan ? (
          <span className="min-w-0 truncate text-2xs text-muted-foreground">{entry.plan}</span>
        ) : null}
        {updated ? (
          <span className="ms-auto shrink-0 text-2xs tabular-nums text-muted-foreground">
            {updated}
          </span>
        ) : null}
      </div>
      {entry.windows.map((window) => (
        <PoolWindowItem
          key={`${window.kind}:${window.id}`}
          compact
          window={window}
          now={now}
          label={windowLabel(window)}
        />
      ))}
    </section>
  );
}

function SidebarUsageLimits({
  entries,
  selectedDriver,
  now,
  onViewAll,
}: {
  readonly entries: readonly SidebarUsageAgentEntry[];
  readonly selectedDriver: ServerProvider["driver"] | null;
  readonly now: number;
  readonly onViewAll: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const updates = entries.map(({ checkedAtMs }) => {
    const age = deriveCheckedAtAge(checkedAtMs, now);
    if (!age) return null;
    return age.kind === "just-now"
      ? gt`Updated just now`
      : gt`Updated ${{ duration: formatDuration(age.ms, m) }} ago`;
  });
  const sharedUpdate = updates.every((time) => time === updates[0]) ? updates[0] : null;
  return (
    <>
      <SidebarUsageHeader
        title={showUsed ? gt`Used quota` : gt`Remaining quota`}
        onViewAll={onViewAll}
      >
        {sharedUpdate ? <span className="shrink-0">{sharedUpdate}</span> : null}
      </SidebarUsageHeader>
      <div
        data-sidebar-usage-windows="true"
        tabIndex={0}
        className="min-h-0 overflow-y-auto overscroll-contain px-3.5 pt-1.5 pb-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {entries.map((entry, index) => (
          <SidebarUsageGroup
            key={entry.driver}
            entry={entry}
            updated={sharedUpdate ? null : (updates[index] ?? null)}
            now={now}
            active={entry.driver === selectedDriver}
          />
        ))}
      </div>
    </>
  );
}

/** The same panel links to Usage when all connected agents still need permission. */
function SidebarAllPendingAccessCard({
  pendingPrompts,
  canAnswer,
  onAskAccess,
  onViewAll,
}: {
  readonly pendingPrompts: readonly SidebarPendingUsagePrompt[];
  readonly canAnswer: boolean;
  readonly onAskAccess: () => void;
  readonly onViewAll: () => void;
}) {
  const gt = useGT();
  const uniqueNames = [...new Set(pendingPrompts.map((prompt) => prompt.label))];
  const agentList = uniqueNames.join(", ");
  const status = (
    <>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-info" />
      <span>{gt`Needs permission`}</span>
    </>
  );

  return (
    <section
      aria-label={gt`Usage`}
      data-sidebar-usage-pending-card="true"
      className="flex min-h-0 flex-col"
    >
      <SidebarUsageHeader title={gt`Usage`} onViewAll={onViewAll}>
        {canAnswer ? (
          <button
            type="button"
            data-sidebar-usage-allow="true"
            onClick={onAskAccess}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-info-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {status}
            <ArrowUpRightIcon aria-hidden="true" className="size-3" />
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-info-foreground">{status}</span>
        )}
      </SidebarUsageHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3.5 py-3">
        <p className="text-xs leading-snug wrap-break-word text-muted-foreground">
          {gt`${plural(
            { count: uniqueNames.length },
            {
              one: part`${{ agents: agentList }} needs permission to show quota.`,
              other: part`${{ agents: agentList }} need permission to show quota.`,
            },
          )}`}
        </p>
        <div aria-hidden="true" className="flex shrink-0 flex-col gap-1.5 pb-0.5">
          <div className="flex justify-between">
            <span className="h-1.5 w-20 rounded-sm bg-muted-foreground/15" />
            <span className="h-1.5 w-14 rounded-sm bg-muted-foreground/15" />
          </div>
          <span className="relative h-0.75 rounded-full bg-muted-foreground/15">
            <span className="absolute inset-y-0 left-0 w-3/5 rounded-full bg-muted-foreground/20" />
          </span>
        </div>
      </div>
    </section>
  );
}

/**
 * Interactive child owning popup & usage-access dialog state so switching to the classic button
 * (or losing all quota/pending data) unmounts it cleanly and never reopens a stale popover.
 */
function SidebarUsageRings({
  entries,
  pendingPrompts,
  now,
  onNavigate,
}: {
  readonly entries: readonly SidebarUsageAgentEntry[];
  readonly pendingPrompts: readonly SidebarPendingUsagePrompt[];
  readonly now: number;
  readonly onNavigate: () => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [askedPromptKeys, setAskedPromptKeys] = useState<ReadonlySet<string> | null>(null);
  const [selectedDriver, setSelectedDriver] = useState<ServerProvider["driver"] | null>(null);
  const [footerWidth, setFooterWidth] = useState<number | null>(null);
  const anchorRef = useRef<HTMLElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const pendingEnvironments = [
    ...new Set(pendingPrompts.map((prompt) => prompt.environmentId)),
  ].map((environmentId) => ({ environmentId }));
  const manageableEnvironments = useEnvironmentsWithScope(
    pendingEnvironments,
    AuthProvidersManageScope,
  );
  const answerablePrompts = pendingPrompts.filter((prompt) =>
    manageableEnvironments.has(prompt.environmentId),
  );
  const canAnswerPending = answerablePrompts.length > 0;
  const hasPending = pendingPrompts.length > 0;
  const dialogPrompts =
    askedPromptKeys === null
      ? []
      : answerablePrompts.filter((prompt) => askedPromptKeys.has(pendingPromptKey(prompt)));

  if (askedPromptKeys !== null && dialogPrompts.length === 0) {
    setAskedPromptKeys(null);
  }
  const pendingSummaryText = hasPending
    ? gt`${plural(
        { count: pendingPrompts.length },
        {
          one: part`${{ count: pendingPrompts.length }} more agent needs permission`,
          other: part`${{ count: pendingPrompts.length }} more agents need permission`,
        },
      )}`
    : null;

  const observeFooterWidth = (item: HTMLLIElement | null) => {
    const row = item?.parentElement;
    anchorRef.current = row ?? null;
    if (!row) return;
    if (row.clientWidth > 0) setFooterWidth(row.clientWidth);
    return observeResize(row, ([entry]) => {
      const next = Math.round(entry?.contentBoxSize[0]?.inlineSize ?? row.clientWidth);
      setFooterWidth(next > 0 ? next : null);
    });
  };

  const visibleLimit = maxVisibleSidebarRings(footerWidth, entries.length);
  const { visible, overflowCount } = partitionSidebarUsageRings(entries, visibleLimit);
  const firstHiddenDriver = entries[visible.length]?.driver;
  const isAllPending = entries.length === 0 && hasPending;
  const isOverflowActive =
    open && selectedDriver !== null && !visible.some((entry) => entry.driver === selectedDriver);

  const driverForTrigger = (trigger: Element | undefined): ServerProvider["driver"] | null => {
    const raw = trigger?.getAttribute("data-sidebar-usage-trigger");
    if (!raw) return null;
    return entries.find((entry) => String(entry.driver) === raw)?.driver ?? null;
  };

  const handleAskAccess = () => {
    if (!canAnswerPending) return;
    setSelectedDriver(null);
    setOpen(false);
    setAskedPromptKeys(new Set(answerablePrompts.map(pendingPromptKey)));
  };

  const handleViewAll = () => {
    setSelectedDriver(null);
    setOpen(false);
    onNavigate();
  };

  return (
    <SidebarMenuItem ref={observeFooterWidth} className="flex min-w-0 shrink-0 items-center">
      <Popover
        open={open}
        onOpenChange={(nextOpen, details) => {
          setSelectedDriver(nextOpen ? driverForTrigger(details.trigger) : null);
          setOpen(nextOpen);
        }}
      >
        <div
          data-sidebar-usage-rings={entries.length > 0 ? "true" : undefined}
          className="relative flex items-center gap-0.5"
        >
          {isAllPending ? (
            <>
              <Tooltip disabled={open}>
                <TooltipTrigger
                  render={
                    <PopoverTrigger
                      render={
                        <SidebarMenuButton
                          aria-label={gt`Usage · Needs permission`}
                          size="icon"
                          isActive={open}
                          data-sidebar-usage-button="true"
                          data-sidebar-usage-pending="true"
                        />
                      }
                    />
                  }
                >
                  <GaugeIcon />
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-foreground">{gt`Usage`}</span>
                    <span className="text-muted-foreground">{gt`Needs permission`}</span>
                  </div>
                </TooltipPopup>
              </Tooltip>
              <PendingAccessDot className="top-1 right-1" />
            </>
          ) : (
            <>
              {visible.map((entry, index) => {
                const name = resolveAgentName(entry);
                const isActiveRing =
                  open && (entries.length === 1 || selectedDriver === entry.driver);
                const showPendingDot =
                  hasPending && overflowCount === 0 && index === visible.length - 1;
                const baseLabel = gt`${{ agent: name }} usage: ${{ left: entry.minRemainingPercent }}% left`;
                const label =
                  showPendingDot && pendingSummaryText
                    ? `${baseLabel} · ${pendingSummaryText}`
                    : baseLabel;
                return (
                  <Tooltip key={entry.driver} disabled={open}>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          render={
                            <button
                              type="button"
                              aria-label={label}
                              data-sidebar-usage-ring={entry.driver}
                              data-sidebar-usage-trigger={entry.driver}
                              data-active={isActiveRing ? "true" : undefined}
                              className={cn(
                                "group/ring relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius) outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                isActiveRing
                                  ? "bg-sidebar-row-selected ring-1 ring-border"
                                  : "hover:bg-sidebar-row-hover active:bg-sidebar-row-active",
                              )}
                            />
                          }
                        />
                      }
                    >
                      <SidebarAgentRingGlyph
                        driver={entry.driver}
                        displayName={name}
                        accentColor={entry.accentColor}
                        remainingPercent={entry.minRemainingPercent}
                        tone={entry.tone}
                      />
                      {showPendingDot ? <PendingAccessDot className="top-0.5 right-0.5" /> : null}
                    </TooltipTrigger>
                    <TooltipPopup side="top">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-foreground">
                          {gt`${{ agent: name }} · ${{ left: entry.minRemainingPercent }}% left`}
                        </span>
                        <span className="text-muted-foreground">
                          {showPendingDot && pendingSummaryText
                            ? pendingSummaryText
                            : gt`Click for details`}
                        </span>
                      </div>
                    </TooltipPopup>
                  </Tooltip>
                );
              })}
              {overflowCount > 0 && firstHiddenDriver !== undefined ? (
                <Tooltip disabled={open}>
                  <TooltipTrigger
                    render={
                      <PopoverTrigger
                        render={
                          <button
                            type="button"
                            aria-label={
                              pendingSummaryText
                                ? `${gt`Show ${{ count: overflowCount }} more agents' usage`} · ${pendingSummaryText}`
                                : gt`Show ${{ count: overflowCount }} more agents' usage`
                            }
                            data-sidebar-usage-overflow="true"
                            data-sidebar-usage-trigger={firstHiddenDriver}
                            className={cn(
                              "relative inline-flex h-7 min-w-6 shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius) px-1 text-2xs font-medium tabular-nums text-sidebar-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                              isOverflowActive
                                ? "bg-sidebar-row-selected text-sidebar-foreground"
                                : "hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                            )}
                          />
                        }
                      />
                    }
                  >
                    +{overflowCount}
                    {hasPending ? <PendingAccessDot className="top-0.5 right-0.5" /> : null}
                  </TooltipTrigger>
                  <TooltipPopup side="top">
                    {pendingSummaryText ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="text-foreground">{gt`More agents' usage`}</span>
                        <span className="text-muted-foreground">{pendingSummaryText}</span>
                      </div>
                    ) : (
                      gt`More agents' usage`
                    )}
                  </TooltipPopup>
                </Tooltip>
              ) : null}
            </>
          )}
        </div>

        <PopoverPopup
          ref={popupRef}
          anchor={anchorRef}
          aria-label={gt`Agent usage`}
          initialFocus={(openType) => {
            const popup = popupRef.current;
            if (openType !== "keyboard") return popup;
            const list = popup?.querySelector<HTMLElement>("[data-sidebar-usage-windows]");
            if (list && list.scrollHeight > list.clientHeight) return list;
            return (
              popup?.querySelector<HTMLElement>("[data-sidebar-usage-allow]") ??
              popup?.querySelector<HTMLElement>("[data-sidebar-usage-view-all]") ??
              popup
            );
          }}
          side="top"
          align="start"
          sideOffset={8}
          padding="none"
          animateContentResize={false}
          touchBackdrop
        >
          <div
            data-sidebar-usage-popover="true"
            className="flex max-h-[calc(min(24rem,var(--available-height,24rem))-2px)] w-[min(21rem,calc(100vw-1rem))] flex-col overflow-hidden"
          >
            {isAllPending ? (
              <SidebarAllPendingAccessCard
                pendingPrompts={pendingPrompts}
                canAnswer={canAnswerPending}
                onAskAccess={handleAskAccess}
                onViewAll={handleViewAll}
              />
            ) : (
              <>
                <SidebarUsageLimits
                  entries={entries}
                  selectedDriver={selectedDriver}
                  now={now}
                  onViewAll={handleViewAll}
                />
                {hasPending ? (
                  <SidebarPendingAccessStrip
                    pendingCount={pendingPrompts.length}
                    canAnswer={canAnswerPending}
                    onAskAccess={handleAskAccess}
                  />
                ) : null}
              </>
            )}
          </div>
        </PopoverPopup>
      </Popover>

      {dialogPrompts.length > 0 ? (
        <UsageAccessDialog
          prompts={dialogPrompts}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setAskedPromptKeys(null);
          }}
        />
      ) : null}
    </SidebarMenuItem>
  );
}

/**
 * Sidebar footer usage control: switches between the classic icon button (direct link to
 * /settings/usage) and a row of agent rings sharing a single scrollable usage panel.
 */
export const SidebarUsageEntry = memo(function SidebarUsageEntry({
  onNavigate,
}: {
  readonly onNavigate: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const usageStyle = useClientSettings((settings) => settings.sidebarUsageStyle);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);

  const entries = deriveSidebarUsageAgents(presentations, now);
  const pendingPrompts = derivePendingSidebarUsageAccess(presentations);

  if (usageStyle === "button" || (entries.length === 0 && pendingPrompts.length === 0)) {
    return (
      // Shrinks only when the footer row runs out of room.
      <SidebarMenuItem className="min-w-0 *:max-w-full">
        <Tooltip>
          <TooltipTrigger
            render={
              <SidebarMenuButton
                aria-label={gt`Usage`}
                onClick={() => {
                  onNavigate();
                  void navigate({ to: USAGE_SETTINGS_PATH });
                }}
                size="icon"
                data-sidebar-usage-button="true"
              >
                <GaugeIcon />
              </SidebarMenuButton>
            }
          />
          <TooltipPopup side="top">{gt`Usage`}</TooltipPopup>
        </Tooltip>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarUsageRings
      entries={entries}
      pendingPrompts={pendingPrompts}
      now={now}
      onNavigate={onNavigate}
    />
  );
});

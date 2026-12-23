/**
 * [INPUT]: Connected environment usage limits, pending usage-access prompts, session permissions, client sidebarUsageStyle preference, and router navigation callback.
 * [OUTPUT]: SidebarUsageEntry (classic button, S2 agent usage rings with adaptive single-card or two-level cascade popover opening Level 2 on demand, and P2 pending-access flow opening UsageAccessDialog) and SidebarAgentRingGlyph.
 * [POS]: Sidebar footer usage shortcut mounted inside SidebarChromeFooter and previewed in SidebarPreviewStage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { ServerProvider } from "@t3tools/contracts/server";
import { cursorUsageWindowDetails, formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link, useNavigate } from "@tanstack/react-router";
import { part, plural, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, GaugeIcon, ChevronRightIcon } from "~/bottega/icons";
import { memo, type ReactNode, useId, useRef, useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SidebarMenuButton, SidebarMenuItem } from "~/components/ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { UsageAccessDialog } from "~/components/usage/UsageAccessDialog";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { environmentPresentations } from "~/state/presentation";
import { useEnvironmentsWithScope } from "~/state/session";
import { type UsageRingTone } from "./contextUsageRing.logic";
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
import { PoolWindowItem, usageBarToneClass, usageValueToneClass } from "./UsageSections";

const RING_RADIUS = 8.45;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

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
  const ratio = remainingPercent > 0 ? Math.max(0.04, Math.min(1, remainingPercent / 100)) : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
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
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-full -rotate-90">
        <circle
          cx="10"
          cy="10"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="1.5"
          className="stroke-muted-foreground/20"
        />
        {ratio > 0 ? (
          <circle
            cx="10"
            cy="10"
            r={RING_RADIUS}
            fill="none"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className={cn(
              "transition-[stroke-dashoffset,stroke] duration-200",
              ringArcToneClass(tone),
            )}
          />
        ) : null}
      </svg>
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

function SidebarUsageViewAllFooter({ onViewAll }: { readonly onViewAll: () => void }) {
  const gt = useGT();
  return (
    <div className="shrink-0 border-t border-border/50 px-2.5 py-1.5">
      <Link
        to={USAGE_SETTINGS_PATH}
        onClick={onViewAll}
        data-sidebar-usage-view-all="true"
        className="inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-2xs font-normal text-muted-foreground/75 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span>{gt`View all`}</span>
        <ArrowUpRightIcon aria-hidden="true" className="size-2.75" />
      </Link>
    </div>
  );
}

/** P2 pending-access footer strip rendered inside single-agent or multi-agent popovers. */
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

/** Shared agent quota detail card used standalone for 1 agent and as Level 2 in multi-agent cascade. */
function SidebarUsageDetailCard({
  entry,
  now,
  footer,
  className,
}: {
  readonly entry: SidebarUsageAgentEntry;
  readonly now: number;
  readonly footer?: ReactNode;
  readonly className?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const detailHeadingId = useId();
  const activeName = resolveAgentName(entry);
  const checkedAge = deriveCheckedAtAge(entry.checkedAtMs, now);
  const updatedText =
    checkedAge === null
      ? null
      : checkedAge.kind === "just-now"
        ? gt`Updated just now`
        : gt`Updated ${{ duration: formatDuration(checkedAge.ms, m) }} ago`;

  return (
    <div
      role="region"
      aria-labelledby={detailHeadingId}
      data-sidebar-usage-detail={entry.driver}
      className={cn(
        "dropdown-glass flex min-h-0 w-[min(18.75rem,calc(100vw-1rem))] shrink-0 flex-col overflow-hidden rounded-lg shadow-dropdown dark:shadow-dropdown-dark",
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <ProviderInstanceIcon
            driverKind={entry.driver}
            displayName={activeName}
            accentColor={entry.accentColor}
            iconClassName="size-3.75"
          />
          <span id={detailHeadingId} className="truncate text-xs font-semibold text-foreground">
            {activeName}
          </span>
          {entry.plan ? (
            <span className="shrink-0 text-2xs text-muted-foreground">· {entry.plan}</span>
          ) : null}
        </div>
        {updatedText ? (
          <span className="shrink-0 text-2xs text-muted-foreground">{updatedText}</span>
        ) : null}
      </div>
      <div
        key={entry.driver}
        data-sidebar-usage-windows="true"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-3"
      >
        {entry.windows.map((window) => (
          <PoolWindowItem
            key={`${window.kind}:${window.id}`}
            window={window}
            now={now}
            label={
              entry.driver === "cursor"
                ? (cursorUsageWindowDetails(window.id, entry.pool, m)?.label ?? undefined)
                : undefined
            }
          />
        ))}
      </div>
      {footer}
    </div>
  );
}

/** Single-card P2 popover when all connected agents are still waiting for usage permission. */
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
  const headingId = useId();
  const uniqueNames = [...new Set(pendingPrompts.map((prompt) => prompt.label))];
  const agentList = uniqueNames.join(", ");
  const status = (
    <>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-info" />
      <span>{gt`Needs permission`}</span>
    </>
  );

  return (
    <div
      role="region"
      aria-labelledby={headingId}
      data-sidebar-usage-popover="true"
      data-sidebar-usage-pending-card="true"
      className="dropdown-glass flex max-h-[min(24rem,var(--available-height))] w-[min(18.75rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg shadow-dropdown dark:shadow-dropdown-dark"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5 text-xs font-medium">
        <span id={headingId} className="font-semibold text-foreground">
          {gt`Usage`}
        </span>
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
      </div>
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
      <SidebarUsageViewAllFooter onViewAll={onViewAll} />
    </div>
  );
}

function SidebarUsageCascadePanel({
  entries,
  activeEntry,
  activeIndex,
  pendingCount,
  canAnswerPending,
  now,
  onSelectDriver,
  onAskAccess,
  onViewAll,
}: {
  readonly entries: readonly SidebarUsageAgentEntry[];
  readonly activeEntry: SidebarUsageAgentEntry | null;
  readonly activeIndex: number;
  readonly pendingCount: number;
  readonly canAnswerPending: boolean;
  readonly now: number;
  readonly onSelectDriver: (driver: ServerProvider["driver"] | null) => void;
  readonly onAskAccess: () => void;
  readonly onViewAll: () => void;
}) {
  const gt = useGT();
  const m = useMessages();

  return (
    <div
      data-sidebar-usage-popover="true"
      className="flex max-h-(--available-height) max-w-[calc(100vw-1rem)] flex-col-reverse items-stretch gap-1.5 md:flex-row md:items-end"
    >
      {/* Level 1: Unified agent overview list + optional P2 pending strip + quiet "View all" link */}
      <div
        className={cn(
          "dropdown-glass flex min-h-0 w-[min(19.5rem,calc(100vw-1rem))] shrink-0 flex-col overflow-hidden rounded-lg shadow-dropdown dark:shadow-dropdown-dark md:max-h-[min(24rem,var(--available-height))]",
          activeEntry
            ? "max-h-[calc((var(--available-height)-0.375rem)/2)]"
            : "max-h-[min(24rem,var(--available-height))]",
        )}
      >
        <div
          role="listbox"
          aria-label={gt`Agent usage`}
          onKeyDown={(event) => {
            if (entries.length <= 1) return;
            const focusedRow = (event.target as Element | null)?.closest<HTMLElement>(
              "[data-sidebar-usage-row]",
            );
            const focusedDriver = focusedRow?.getAttribute("data-sidebar-usage-row") ?? null;
            const focusedIndex =
              focusedDriver === null
                ? activeIndex
                : entries.findIndex((entry) => String(entry.driver) === focusedDriver);

            if (event.key === "ArrowRight") {
              const targetEntry = focusedIndex >= 0 ? entries[focusedIndex] : entries[0];
              if (!targetEntry) return;
              event.preventDefault();
              onSelectDriver(targetEntry.driver);
              return;
            }
            if (event.key === "ArrowLeft") {
              if (activeEntry === null) return;
              event.preventDefault();
              onSelectDriver(null);
              return;
            }

            let nextIndex: number | null = null;
            if (event.key === "ArrowDown") {
              nextIndex = focusedIndex < 0 ? 0 : (focusedIndex + 1) % entries.length;
            } else if (event.key === "ArrowUp") {
              nextIndex =
                focusedIndex < 0
                  ? entries.length - 1
                  : (focusedIndex - 1 + entries.length) % entries.length;
            } else if (event.key === "Home") {
              nextIndex = 0;
            } else if (event.key === "End") {
              nextIndex = entries.length - 1;
            }
            if (nextIndex === null) return;
            const nextEntry = entries[nextIndex];
            if (!nextEntry) return;
            event.preventDefault();
            if (activeEntry !== null) {
              onSelectDriver(nextEntry.driver);
            }
            const nextButton = event.currentTarget.querySelector<HTMLButtonElement>(
              `[data-sidebar-usage-row="${CSS.escape(nextEntry.driver)}"]`,
            );
            nextButton?.focus();
          }}
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5"
        >
          {entries.map((entry) => {
            const name = resolveAgentName(entry);
            const selected = entry.driver === activeEntry?.driver;
            const shortReset =
              entry.primaryResetAt !== null && entry.primaryResetAt > now
                ? formatDuration(entry.primaryResetAt - now, m)
                : null;
            return (
              <button
                key={entry.driver}
                type="button"
                role="option"
                aria-selected={selected}
                data-sidebar-usage-row={entry.driver}
                onMouseEnter={() => onSelectDriver(entry.driver)}
                onClick={() => onSelectDriver(entry.driver)}
                className={cn(
                  "flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  selected
                    ? "bg-sidebar-row-selected text-foreground"
                    : "text-foreground hover:bg-sidebar-row-hover",
                )}
              >
                <span className="flex size-4 shrink-0 items-center justify-center">
                  <ProviderInstanceIcon
                    driverKind={entry.driver}
                    displayName={name}
                    accentColor={entry.accentColor}
                    iconClassName="size-3.5"
                  />
                </span>
                <span className="flex min-w-0 flex-1 items-baseline gap-1 overflow-hidden">
                  <span className="shrink-0 font-medium text-foreground">{name}</span>
                  {entry.plan ? (
                    <span className="min-w-0 truncate text-2xs text-muted-foreground">
                      · {entry.plan}
                    </span>
                  ) : null}
                </span>
                {shortReset ? (
                  <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                    {shortReset}
                  </span>
                ) : null}
                <span
                  aria-hidden="true"
                  className="h-1 w-6.5 shrink-0 overflow-hidden rounded-full bg-muted-foreground/15"
                >
                  <span
                    className={cn("block h-full rounded-full", usageBarToneClass(entry.tone))}
                    style={{ width: `${Math.max(entry.minRemainingPercent, 4)}%` }}
                  />
                </span>
                <span
                  className={cn(
                    "w-7.5 shrink-0 text-right text-xs font-medium tabular-nums",
                    usageValueToneClass(entry.tone),
                  )}
                >
                  {entry.minRemainingPercent}%
                </span>
                <ChevronRightIcon
                  aria-hidden="true"
                  className="size-3 shrink-0 text-muted-foreground/70"
                />
              </button>
            );
          })}
        </div>

        {pendingCount > 0 ? (
          <SidebarPendingAccessStrip
            pendingCount={pendingCount}
            canAnswer={canAnswerPending}
            onAskAccess={onAskAccess}
          />
        ) : null}
        <SidebarUsageViewAllFooter onViewAll={onViewAll} />
      </div>

      {/* Level 2: Detached floating cascade detail card measured inside the popup's collision box */}
      {activeEntry ? (
        <SidebarUsageDetailCard
          entry={activeEntry}
          now={now}
          className="max-h-[calc((var(--available-height)-0.375rem)/2)] md:max-h-[min(24rem,var(--available-height))]"
        />
      ) : null}
    </div>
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
  const anchorRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const openedTriggerDriverRef = useRef<ServerProvider["driver"] | null>(null);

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
    if (!row) return;
    if (row.clientWidth > 0) setFooterWidth(row.clientWidth);
    return observeResize(row, ([entry]) => {
      const next = Math.round(entry?.contentBoxSize[0]?.inlineSize ?? row.clientWidth);
      setFooterWidth(next > 0 ? next : null);
    });
  };

  const visibleLimit = maxVisibleSidebarRings(footerWidth, entries.length);
  const { visible, overflowCount } = partitionSidebarUsageRings(entries, visibleLimit);
  const singleEntry = entries.length === 1 ? entries[0] : undefined;
  const activeIndex =
    selectedDriver === null ? -1 : entries.findIndex((entry) => entry.driver === selectedDriver);
  const activeEntry = activeIndex >= 0 ? (entries[activeIndex] ?? null) : null;
  const firstHiddenDriver = entries[visible.length]?.driver ?? entries[0]?.driver;
  const isSingleAgent = singleEntry !== undefined;
  const isAllPending = entries.length === 0 && hasPending;
  const isOverflowActive =
    open && activeEntry !== null && !visible.some((entry) => entry.driver === activeEntry.driver);

  const driverForTrigger = (trigger: Element | undefined): ServerProvider["driver"] | null => {
    const raw = trigger?.getAttribute("data-sidebar-usage-trigger");
    if (!raw) return null;
    return entries.find((entry) => String(entry.driver) === raw)?.driver ?? null;
  };

  const handleAskAccess = () => {
    if (!canAnswerPending) return;
    openedTriggerDriverRef.current = null;
    setSelectedDriver(null);
    setOpen(false);
    setAskedPromptKeys(new Set(answerablePrompts.map(pendingPromptKey)));
  };

  const handleViewAll = () => {
    openedTriggerDriverRef.current = null;
    setSelectedDriver(null);
    setOpen(false);
    onNavigate();
  };

  return (
    <SidebarMenuItem ref={observeFooterWidth} className="flex min-w-0 shrink-0 items-center">
      <Popover
        open={open}
        onOpenChange={(nextOpen, details) => {
          const triggerDriver = driverForTrigger(details.trigger);
          if (details.reason === "trigger-press") {
            if (open) {
              if (nextOpen) {
                details.cancel();
              }
              openedTriggerDriverRef.current = null;
              setSelectedDriver(null);
              setOpen(false);
              return;
            }
            openedTriggerDriverRef.current = triggerDriver;
            setSelectedDriver(null);
            setOpen(true);
            return;
          }
          openedTriggerDriverRef.current = nextOpen ? triggerDriver : null;
          setSelectedDriver(null);
          setOpen(nextOpen);
        }}
      >
        <div
          ref={anchorRef}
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
                  open && (isSingleAgent || activeEntry?.driver === entry.driver);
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
          variant="cascade"
          initialFocus={(openType) => {
            if (openType !== "keyboard") return popupRef.current;
            const preferredDriver = openedTriggerDriverRef.current;
            return (
              (preferredDriver
                ? popupRef.current?.querySelector<HTMLElement>(
                    `[data-sidebar-usage-row="${CSS.escape(preferredDriver)}"]`,
                  )
                : null) ??
              popupRef.current?.querySelector<HTMLElement>('[role="option"]') ??
              popupRef.current?.querySelector<HTMLElement>('[data-sidebar-usage-allow="true"]') ??
              popupRef.current?.querySelector<HTMLElement>(
                '[data-sidebar-usage-view-all="true"]',
              ) ??
              popupRef.current
            );
          }}
          side="top"
          align="start"
          sideOffset={8}
          padding="none"
          shadow={false}
          animateContentResize={false}
          touchBackdrop
        >
          {isAllPending ? (
            <SidebarAllPendingAccessCard
              pendingPrompts={pendingPrompts}
              canAnswer={canAnswerPending}
              onAskAccess={handleAskAccess}
              onViewAll={handleViewAll}
            />
          ) : isSingleAgent ? (
            <div data-sidebar-usage-popover="true" data-sidebar-usage-single="true">
              <SidebarUsageDetailCard
                entry={singleEntry}
                now={now}
                className="max-h-[min(24rem,var(--available-height))]"
                footer={
                  <>
                    {hasPending ? (
                      <SidebarPendingAccessStrip
                        pendingCount={pendingPrompts.length}
                        canAnswer={canAnswerPending}
                        onAskAccess={handleAskAccess}
                      />
                    ) : null}
                    <SidebarUsageViewAllFooter onViewAll={handleViewAll} />
                  </>
                }
              />
            </div>
          ) : entries.length > 0 ? (
            <SidebarUsageCascadePanel
              entries={entries}
              activeEntry={activeEntry}
              activeIndex={activeIndex}
              pendingCount={pendingPrompts.length}
              canAnswerPending={canAnswerPending}
              now={now}
              onSelectDriver={setSelectedDriver}
              onAskAccess={handleAskAccess}
              onViewAll={handleViewAll}
            />
          ) : null}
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
 * /settings/usage) and horizontally-arranged S2 agent logo rings with adaptive single/cascade
 * popovers and P2 pending-access prompts.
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
      <SidebarMenuItem className="shrink-0">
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

/**
 * [INPUT]: Connected environment usage limits, client sidebarUsageStyle preference, and router navigation callback.
 * [OUTPUT]: SidebarUsageEntry (classic icon button or horizontal agent logo rings with unified two-level cascade popover) and SidebarAgentRingGlyph.
 * [POS]: Sidebar footer usage shortcut mounted inside SidebarChromeFooter and previewed in SidebarPreviewStage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { ServerProvider } from "@t3tools/contracts";
import { cursorUsageWindowDetails, formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, ChartNoAxesColumnIcon, ChevronRightIcon } from "lucide-react";
import { memo, useId, useRef, useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SidebarMenuButton, SidebarMenuItem } from "~/components/ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { environmentPresentations } from "~/state/presentation";
import { type UsageRingTone } from "./contextUsageRing.logic";
import { USAGE_SETTINGS_PATH } from "./settings";
import {
  deriveCheckedAtAge,
  deriveSidebarUsageAgents,
  maxVisibleSidebarRings,
  partitionSidebarUsageRings,
  type SidebarUsageAgentEntry,
} from "./sidebarUsageRings.logic";
import { PoolWindowItem, usageBarToneClass, usageValueToneClass } from "./UsageSections";

const RING_RADIUS = 10.2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function ringArcToneClass(tone: UsageRingTone): string {
  if (tone === "error") return "stroke-error";
  if (tone === "warning") return "stroke-warning";
  return "stroke-foreground/78";
}

function resolveAgentName(entry: Pick<SidebarUsageAgentEntry, "driver" | "label">): string {
  return entry.label ?? providerClients.get(entry.driver)?.label ?? String(entry.driver);
}

/** Circular remaining-quota ring wrapping the centered agent logo (shared by footer and Settings preview). */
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
  const svgSizeClass = size === "preview" ? "size-5" : "size-6";
  const logoSizeClass = size === "preview" ? "size-2.5" : "size-3";

  return (
    <span
      data-sidebar-agent-ring={driver}
      className={cn(
        "relative isolate inline-flex shrink-0 items-center justify-center",
        svgSizeClass,
      )}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-full -rotate-90">
        <circle
          cx="12"
          cy="12"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="1.95"
          className="stroke-muted-foreground/22"
        />
        {ratio > 0 ? (
          <circle
            cx="12"
            cy="12"
            r={RING_RADIUS}
            fill="none"
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className={cn("transition-[stroke-dashoffset] duration-200", ringArcToneClass(tone))}
          />
        ) : null}
      </svg>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-foreground"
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

function SidebarUsageCascadePanel({
  entries,
  activeEntry,
  activeIndex,
  now,
  onSelectDriver,
  onViewAll,
}: {
  readonly entries: readonly SidebarUsageAgentEntry[];
  readonly activeEntry: SidebarUsageAgentEntry;
  readonly activeIndex: number;
  readonly now: number;
  readonly onSelectDriver: (driver: ServerProvider["driver"]) => void;
  readonly onViewAll: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const detailHeadingId = useId();
  const activeName = resolveAgentName(activeEntry);
  const checkedAge = deriveCheckedAtAge(activeEntry.checkedAtMs, now);
  const updatedText =
    checkedAge === null
      ? null
      : checkedAge.kind === "just-now"
        ? gt`Updated just now`
        : gt`Updated ${{ duration: formatDuration(checkedAge.ms, m) }} ago`;

  return (
    <div
      data-sidebar-usage-popover="true"
      className="flex max-h-(--available-height) max-w-[calc(100vw-1rem)] flex-col-reverse items-stretch gap-1.5 md:flex-row md:items-end"
    >
      {/* Level 1: Unified agent overview list + restrained "View all" link */}
      <div className="dropdown-glass flex min-h-0 max-h-[calc((var(--available-height)-0.375rem)/2)] w-[min(19.5rem,calc(100vw-1rem))] shrink-0 flex-col overflow-hidden rounded-lg shadow-dropdown dark:shadow-dropdown-dark md:max-h-[min(24rem,var(--available-height))]">
        <div
          role="listbox"
          aria-label={gt`Agent usage`}
          onKeyDown={(event) => {
            if (entries.length <= 1) return;
            let nextIndex: number | null = null;
            if (event.key === "ArrowDown") {
              nextIndex = (activeIndex + 1) % entries.length;
            } else if (event.key === "ArrowUp") {
              nextIndex = (activeIndex - 1 + entries.length) % entries.length;
            } else if (event.key === "Home") {
              nextIndex = 0;
            } else if (event.key === "End") {
              nextIndex = entries.length - 1;
            }
            if (nextIndex === null) return;
            const nextEntry = entries[nextIndex];
            if (!nextEntry) return;
            event.preventDefault();
            onSelectDriver(nextEntry.driver);
            const nextButton = event.currentTarget.querySelector<HTMLButtonElement>(
              `[data-sidebar-usage-row="${CSS.escape(nextEntry.driver)}"]`,
            );
            nextButton?.focus();
          }}
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5"
        >
          {entries.map((entry) => {
            const name = resolveAgentName(entry);
            const selected = entry.driver === activeEntry.driver;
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
                onFocus={(event) => {
                  if (event.currentTarget.matches(":focus-visible")) {
                    onSelectDriver(entry.driver);
                  }
                }}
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

        {/* Restrained Option 1 footer: subtle hairline + quiet 11px left-aligned link */}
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
      </div>

      {/* Level 2: Detached floating cascade detail card measured inside the popup's collision box */}
      <div
        role="region"
        aria-labelledby={detailHeadingId}
        data-sidebar-usage-detail={activeEntry.driver}
        className="dropdown-glass flex min-h-0 max-h-[calc((var(--available-height)-0.375rem)/2)] w-[min(18.75rem,calc(100vw-1rem))] shrink-0 flex-col overflow-hidden rounded-lg shadow-dropdown dark:shadow-dropdown-dark md:max-h-[min(24rem,var(--available-height))]"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <ProviderInstanceIcon
              driverKind={activeEntry.driver}
              displayName={activeName}
              accentColor={activeEntry.accentColor}
              iconClassName="size-3.75"
            />
            <span id={detailHeadingId} className="truncate text-xs font-semibold text-foreground">
              {activeName}
            </span>
            {activeEntry.plan ? (
              <span className="shrink-0 text-2xs text-muted-foreground">· {activeEntry.plan}</span>
            ) : null}
          </div>
          {updatedText ? (
            <span className="shrink-0 text-2xs text-muted-foreground">{updatedText}</span>
          ) : null}
        </div>
        <div
          key={activeEntry.driver}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-3"
        >
          {activeEntry.windows.map((window) => (
            <PoolWindowItem
              key={`${window.kind}:${window.id}`}
              window={window}
              now={now}
              label={
                activeEntry.driver === "cursor"
                  ? (cursorUsageWindowDetails(window.id, activeEntry.pool, m)?.label ?? undefined)
                  : undefined
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Rings-only child owning popup state so switching to the classic Usage button (or losing quota
 * data) unmounts it cleanly and never reopens a stale popover when limits return.
 */
function SidebarUsageRings({
  entries,
  now,
  onNavigate,
}: {
  readonly entries: readonly SidebarUsageAgentEntry[];
  readonly now: number;
  readonly onNavigate: () => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<ServerProvider["driver"] | null>(null);
  const [footerWidth, setFooterWidth] = useState<number | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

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
  const activeIndex = Math.max(
    0,
    entries.findIndex((entry) => entry.driver === selectedDriver),
  );
  const activeEntry = entries[activeIndex] ?? entries[0]!;
  const firstHiddenDriver = entries[visible.length]?.driver ?? entries[0]!.driver;

  const driverForTrigger = (trigger: Element | undefined): ServerProvider["driver"] | null => {
    const raw = trigger?.getAttribute("data-sidebar-usage-trigger");
    if (!raw) return null;
    return entries.find((entry) => String(entry.driver) === raw)?.driver ?? null;
  };

  return (
    <SidebarMenuItem ref={observeFooterWidth} className="flex min-w-0 shrink-0 items-center">
      <Popover
        open={open}
        onOpenChange={(nextOpen, details) => {
          const triggerDriver = driverForTrigger(details.trigger);
          if (details.reason === "trigger-press" && triggerDriver !== null) {
            if (open && activeEntry.driver === triggerDriver) {
              setOpen(false);
              return;
            }
            if (!nextOpen) {
              details.cancel();
            }
            setSelectedDriver(triggerDriver);
            setOpen(true);
            return;
          }
          if (nextOpen && triggerDriver !== null) {
            setSelectedDriver(triggerDriver);
          }
          setOpen(nextOpen);
        }}
      >
        <div ref={anchorRef} data-sidebar-usage-rings="true" className="flex items-center gap-0.5">
          {visible.map((entry) => {
            const name = resolveAgentName(entry);
            const isActiveRing = open && activeEntry.driver === entry.driver;
            const label = gt`${{ agent: name }} usage: ${{ left: entry.minRemainingPercent }}% left`;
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
                            "inline-flex size-7.5 shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius) outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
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
                </TooltipTrigger>
                <TooltipPopup side="top">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-foreground">
                      {gt`${{ agent: name }} · ${{ left: entry.minRemainingPercent }}% left`}
                    </span>
                    <span className="text-muted-foreground">{gt`Click for details`}</span>
                  </div>
                </TooltipPopup>
              </Tooltip>
            );
          })}
          {overflowCount > 0 ? (
            <Tooltip disabled={open}>
              <TooltipTrigger
                render={
                  <PopoverTrigger
                    render={
                      <button
                        type="button"
                        aria-label={gt`Show ${{ count: overflowCount }} more agents' usage`}
                        data-sidebar-usage-overflow="true"
                        data-sidebar-usage-trigger={firstHiddenDriver}
                        className={cn(
                          "inline-flex h-7.5 min-w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius) px-1 text-2xs font-medium tabular-nums text-sidebar-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          open
                            ? "bg-sidebar-row-selected text-sidebar-foreground"
                            : "hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                        )}
                      />
                    }
                  />
                }
              >
                +{overflowCount}
              </TooltipTrigger>
              <TooltipPopup side="top">{gt`More agents' usage`}</TooltipPopup>
            </Tooltip>
          ) : null}
        </div>

        <PopoverPopup
          ref={popupRef}
          anchor={anchorRef}
          variant="cascade"
          initialFocus={(openType) =>
            openType === "keyboard"
              ? (popupRef.current?.querySelector<HTMLElement>(
                  '[role="option"][aria-selected="true"]',
                ) ?? popupRef.current)
              : popupRef.current
          }
          side="top"
          align="start"
          sideOffset={8}
          padding="none"
          shadow={false}
          animateContentResize={false}
          touchBackdrop
        >
          <SidebarUsageCascadePanel
            entries={entries}
            activeEntry={activeEntry}
            activeIndex={activeIndex}
            now={now}
            onSelectDriver={setSelectedDriver}
            onViewAll={() => {
              setOpen(false);
              onNavigate();
            }}
          />
        </PopoverPopup>
      </Popover>
    </SidebarMenuItem>
  );
}

/**
 * Sidebar footer usage control: switches between the classic icon button (direct link to
 * /settings/usage) and horizontally-arranged agent logo rings opening the unified cascade panel.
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

  if (usageStyle === "button" || entries.length === 0) {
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
                <ChartNoAxesColumnIcon />
              </SidebarMenuButton>
            }
          />
          <TooltipPopup side="top">{gt`Usage`}</TooltipPopup>
        </Tooltip>
      </SidebarMenuItem>
    );
  }

  return <SidebarUsageRings entries={entries} now={now} onNavigate={onNavigate} />;
});

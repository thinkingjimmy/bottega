/**
 * [INPUT]: Visible provider instances, the browsed tab, and the picker's provider actions.
 * [OUTPUT]: A fixed-slot provider icon rail with a spring-gliding active pill, beside-rail label, and overflow menu.
 * [POS]: The left side of the docked model picker's header.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Toolbar } from "@base-ui/react/toolbar";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT, useMessages } from "gt-react";
import { EllipsisIcon, StarIcon } from "~/bottega/icons";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import type { ProviderInstanceEntry } from "~/providerInstances";

import { modelPickerProviderStatus, type ModelPickerProviderProps } from "./modelPickerProviders";
import {
  evaluateSpringAt,
  solveSpringTrajectory,
  springTranslateXKeyframes,
  type SpringTrajectory,
} from "./springKeyframes.logic";

type TabId = ProviderInstanceId | "favorites";

interface StripSnapshot {
  readonly selected: TabId;
  readonly index: number;
  readonly label: string;
  readonly left: number | null;
}

interface ActivePillFlight {
  readonly animation: Animation;
  readonly trajectory: SpringTrajectory;
}

interface StripMotionInput {
  readonly selected: TabId;
  readonly index: number;
  readonly label: string;
}

const LABEL_ENTER_MS = 180;
const LABEL_EXIT_MS = 115;
const LABEL_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const REDUCED_MOTION_FADE_MS = 120;

// Geometry matches the Tailwind rem tokens below: size-7 slots (1.75rem), p-0.5 rail padding
// (0.25rem), mx-1 + w-px divider (0.5rem + 1px), gap-2 (0.5rem), plus 4.5rem reserved for the
// beside-rail active provider name so the rail never obscures the label or overlaps Search.
const SLOT_REM = 1.75;
const RAIL_BASE_REM = 0.25 + SLOT_REM + 0.5;
const DIVIDER_PX = 1;
const LABEL_RESERVE_REM = 5;
const MIN_VISIBLE_PROVIDERS = 1;
const MAX_VISIBLE_PROVIDERS = 6;
const DEFAULT_VISIBLE_PROVIDERS = 5;

function visibleProviderLimit(
  availableWidthPx: number,
  remPx: number,
  providerCount: number,
): number {
  if (providerCount <= 0) return 0;
  const slotPx = SLOT_REM * remPx;
  const baseOverheadPx = (RAIL_BASE_REM + LABEL_RESERVE_REM) * remPx + DIVIDER_PX;
  const maxWithoutOverflow = Math.floor((availableWidthPx - baseOverheadPx) / slotPx);
  if (providerCount <= Math.min(MAX_VISIBLE_PROVIDERS, maxWithoutOverflow)) {
    return providerCount;
  }
  const maxWithOverflow = Math.floor((availableWidthPx - baseOverheadPx - slotPx) / slotPx);
  return Math.max(MIN_VISIBLE_PROVIDERS, Math.min(MAX_VISIBLE_PROVIDERS, maxWithOverflow));
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isActiveAnimation(animation: Animation | null | undefined): boolean {
  return animation?.playState === "running" || animation?.playState === "paused";
}

function applyPillLeft(pill: HTMLElement, left: number | null) {
  if (left === null) {
    pill.style.opacity = "0";
    return;
  }
  pill.style.transform = `translate3d(${left}px, 0, 0)`;
  pill.style.opacity = "1";
}

// Keep imperative WAAPI state keyed by mounted strip element so React Compiler optimizes the strip cleanly.
function createStripMotionTracker() {
  let snapshot: StripSnapshot | null = null;
  let flight: ActivePillFlight | null = null;
  const activeAnimations = new Set<Animation>();

  const cancel = () => {
    for (const animation of activeAnimations) {
      animation.onfinish = null;
      animation.cancel();
    }
    activeAnimations.clear();
    flight = null;
  };

  const track = (animation: Animation, onComplete?: () => void) => {
    activeAnimations.add(animation);
    animation.onfinish = () => {
      if (flight?.animation === animation) flight = null;
      activeAnimations.delete(animation);
      onComplete?.();
    };
  };

  const sync = (root: HTMLElement, input: StripMotionInput) => {
    const toolbar = root.querySelector<HTMLElement>("[data-model-picker-sidebar]");
    const pill = root.querySelector<HTMLElement>("[data-model-picker-active-pill]");
    const activeLabelEl = root.querySelector<HTMLElement>("[data-model-picker-active-label]");
    const outgoingLabelEl = root.querySelector<HTMLElement>("[data-model-picker-outgoing-label]");
    const { selected, index, label } = input;
    if (!toolbar || !pill) return;

    const prev = snapshot;

    // 1. Sample live position and velocity before cancelling any active flight.
    let fromLeft = prev?.left ?? null;
    let initialVelocity = 0;
    if (flight && isActiveAnimation(flight.animation)) {
      const rawTime = flight.animation.currentTime;
      const elapsedMs = typeof rawTime === "number" ? rawTime : 0;
      const live = evaluateSpringAt(flight.trajectory, elapsedMs);
      fromLeft = live.value;
      initialVelocity = live.velocity;
    }

    // 2. Cancel running animations before placing resting styles.
    cancel();

    // 3. Read the selected tab's unscaled layout offset inside Toolbar.Root.
    const selectedTab = Array.from(
      toolbar.querySelectorAll<HTMLElement>("[data-model-picker-provider]"),
    ).find((tab) => tab.dataset.modelPickerProvider === selected);
    const targetLeft = selectedTab ? selectedTab.offsetLeft : null;

    // 4. Commit resting pill position immediately so WAAPI runs cleanly with fill: "none".
    applyPillLeft(pill, targetLeft);
    snapshot = {
      selected,
      index,
      label,
      left: targetLeft,
    };

    // 5. Never animate initial mount or layout-only updates without a tab switch.
    if (!prev || prev.selected === selected || targetLeft === null) return;

    if (prefersReducedMotion()) {
      if (typeof pill.animate === "function") {
        track(
          pill.animate([{ opacity: 0.72 }, { opacity: 1 }], {
            duration: REDUCED_MOTION_FADE_MS,
            easing: "ease-out",
          }),
        );
      }
      if (activeLabelEl && typeof activeLabelEl.animate === "function") {
        track(
          activeLabelEl.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: REDUCED_MOTION_FADE_MS,
            easing: "ease-out",
          }),
        );
      }
      return;
    }

    if (fromLeft !== null && typeof pill.animate === "function") {
      const trajectory = solveSpringTrajectory({
        from: fromLeft,
        to: targetLeft,
        initialVelocity,
      });
      if (trajectory.durationMs > 0) {
        const pillAnimation = pill.animate(springTranslateXKeyframes(trajectory), {
          duration: trajectory.durationMs,
          easing: "linear",
        });
        flight = { animation: pillAnimation, trajectory };
        track(pillAnimation);
      }
    }

    const isRtl = getComputedStyle(toolbar).direction === "rtl";
    const rawDir = index >= prev.index ? 1 : -1;
    const dir = isRtl ? -rawDir : rawDir;

    if (
      outgoingLabelEl &&
      prev.label &&
      prev.label !== label &&
      typeof outgoingLabelEl.animate === "function"
    ) {
      outgoingLabelEl.textContent = prev.label;
      track(
        outgoingLabelEl.animate(
          [
            { opacity: 1, transform: "translate3d(0px, 0, 0)", filter: "blur(0px)" },
            {
              opacity: 0,
              transform: `translate3d(${-dir * 6}px, 0, 0)`,
              filter: "blur(2px)",
            },
          ],
          { duration: LABEL_EXIT_MS, easing: "ease-out" },
        ),
        () => {
          outgoingLabelEl.textContent = "";
        },
      );
    }

    if (activeLabelEl && prev.label !== label && typeof activeLabelEl.animate === "function") {
      track(
        activeLabelEl.animate(
          [
            {
              opacity: 0,
              transform: `translate3d(${dir * 6}px, 0, 0)`,
              filter: "blur(2px)",
            },
            { opacity: 1, transform: "translate3d(0px, 0, 0)", filter: "blur(0px)" },
          ],
          { duration: LABEL_ENTER_MS, easing: LABEL_EASING },
        ),
      );
    }
  };

  return { cancel, sync };
}

const stripMotionTrackers = new WeakMap<HTMLElement, ReturnType<typeof createStripMotionTracker>>();

function syncStripMotion(root: HTMLElement | null, input: StripMotionInput) {
  if (!root) return;
  let tracker = stripMotionTrackers.get(root);
  if (!tracker) {
    tracker = createStripMotionTracker();
    stripMotionTrackers.set(root, tracker);
  }
  tracker.sync(root, input);
}

function disposeStripMotion(root: HTMLElement | null) {
  if (!root) return;
  stripMotionTrackers.get(root)?.cancel();
  stripMotionTrackers.delete(root);
}

function useStripLayout(strip: HTMLDivElement | null, providerCount: number) {
  const [space, setSpace] = useState<{ readonly width: number; readonly rem: number } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures available header space and root font size before paint and on resize
  useLayoutEffect(() => {
    if (!strip) return;
    const measure = () => {
      const width = strip.clientWidth;
      if (width <= 0) return;
      const rem = parseFloat(getComputedStyle(strip.ownerDocument.documentElement).fontSize) || 16;
      setSpace((prev) =>
        prev && prev.width === width && prev.rem === rem ? prev : { width, rem },
      );
    };
    measure();
    return observeResize(strip, measure);
  }, [strip]);

  return {
    limit: space
      ? visibleProviderLimit(space.width, space.rem, providerCount)
      : DEFAULT_VISIBLE_PROVIDERS,
    spaceKey: space ? `${space.width}:${space.rem}` : "",
  };
}

function useProviderStripMotion(
  strip: HTMLDivElement | null,
  selected: TabId,
  index: number,
  label: string,
  layoutKey: string,
) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels active DOM Web Animations on unmount
  useEffect(() => () => disposeStripMotion(strip), [strip]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the GPU spring pill and beside-rail label crossfade on selection changes
  useLayoutEffect(() => {
    syncStripMotion(strip, { selected, index, label });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- layoutKey re-syncs resting pill coordinates after resizes or visible-slot swaps without animating
  }, [strip, selected, index, label, layoutKey]);
}

function ProviderTab({
  label,
  tooltip = label,
  overflow,
  id,
  selected,
  disabled,
  onSelect,
  children,
}: {
  label: string;
  tooltip?: string;
  overflow?: boolean;
  id: TabId;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  if (overflow) {
    return (
      <MenuItem disabled={disabled} onClick={onSelect} aria-label={tooltip}>
        {children}
        <span className="min-w-0 wrap-anywhere">{disabled ? tooltip : label}</span>
      </MenuItem>
    );
  }
  const button = (
    <Toolbar.Button
      type="button"
      disabled={disabled}
      focusableWhenDisabled={false}
      aria-label={tooltip}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "relative z-10 grid size-7 cursor-pointer place-items-center rounded-full outline-none transition-[color,background-color,transform] duration-120 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-colors",
        selected
          ? "text-foreground"
          : "text-foreground/70 not-disabled:hover:bg-background/65 not-disabled:hover:text-foreground motion-safe:not-disabled:active:scale-[0.92] dark:not-disabled:hover:bg-white/8",
      )}
    >
      {children}
    </Toolbar.Button>
  );
  return (
    <div data-model-picker-provider={id} className="relative z-10 shrink-0">
      <Tooltip>
        <TooltipTrigger render={disabled ? <span className="block">{button}</span> : button} />
        <TooltipPopup side="top">{tooltip}</TooltipPopup>
      </Tooltip>
    </div>
  );
}

export function ModelPickerProviderStrip(props: ModelPickerProviderProps) {
  const {
    instanceEntries: entries,
    selectedInstanceId: selected,
    onSelectInstance: onSelect,
    onFocusSearch,
  } = props;
  const resolve = useMessages();
  const gt = useGT();
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const { limit, spaceKey } = useStripLayout(strip, entries.length);
  const active = entries.findIndex((entry) => entry.instanceId === selected);
  // Keep the selected instance in the last slot when it came from the overflow menu.
  const visible = entries.slice(0, limit);
  if (active >= limit && limit > 0) visible[limit - 1] = entries[active]!;
  const overflow = entries.filter((entry) => !visible.includes(entry));
  const favoritesLabel = gt`Favorites`;
  // Use the full provider order for label direction so Previous/Next between overflow items stays directional.
  const activeOrderIndex = selected === "favorites" ? 0 : active >= 0 ? active + 1 : 0;
  const activeLabel =
    selected === "favorites"
      ? favoritesLabel
      : (visible.find((entry) => entry.instanceId === selected)?.displayName ?? "");
  const layoutKey = `${spaceKey}\0${visible.map((entry) => entry.instanceId).join("\0")}`;
  useProviderStripMotion(strip, selected, activeOrderIndex, activeLabel, layoutKey);

  const renderProvider = (entry: ProviderInstanceEntry, inMenu: boolean) => {
    const { isDisabled, tooltip } = modelPickerProviderStatus(entry, props, resolve);
    const badge = props.badgeTextByInstanceId.get(entry.instanceId);
    return (
      <ProviderTab
        key={entry.instanceId}
        id={entry.instanceId}
        label={entry.displayName}
        tooltip={tooltip}
        selected={selected === entry.instanceId}
        disabled={isDisabled}
        overflow={inMenu}
        onSelect={() => onSelect(entry.instanceId)}
      >
        <ProviderInstanceIcon
          driverKind={entry.driverKind}
          displayName={entry.displayName}
          accentColor={entry.accentColor}
          acpRegistryAgentId={entry.acpRegistryAgentId}
          acpRegistryIconUrl={entry.acpRegistryIconUrl}
          showBadge={Boolean(badge)}
          badgeText={badge}
          size="compact"
          className="size-3.5"
        />
      </ProviderTab>
    );
  };
  return (
    <div ref={setStrip} className="flex min-w-0 flex-1 items-center gap-2">
      <Toolbar.Root
        data-model-picker-sidebar="true"
        aria-label={gt`Providers`}
        orientation="horizontal"
        className="relative isolate flex h-8 shrink-0 items-center rounded-full bg-foreground/[0.055] p-0.5 text-foreground/75 dark:bg-foreground/10"
        onKeyDown={(event) => {
          if (!event.currentTarget.contains(event.target as Node)) return;
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            onFocusSearch();
          }
        }}
      >
        <span
          aria-hidden="true"
          data-model-picker-active-pill="true"
          className="pointer-events-none absolute top-0.5 left-0 z-1 size-7 rounded-full bg-popover opacity-0 shadow-xs will-change-transform dark:bg-white/15 forced-colors:outline"
        />
        <ProviderTab
          label={favoritesLabel}
          id="favorites"
          selected={selected === "favorites"}
          onSelect={() => onSelect("favorites")}
        >
          <StarIcon
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 fill-current transition-colors duration-150 ease-out",
              selected === "favorites" && "text-warning",
            )}
          />
        </ProviderTab>
        {visible.length > 0 ? (
          <span
            aria-hidden="true"
            className="relative z-0 mx-1 h-3.5 w-px shrink-0 bg-foreground/15"
          />
        ) : null}
        {visible.map((entry) => renderProvider(entry, false))}
        {overflow.length ? (
          <Menu modal={false}>
            <MenuTrigger
              render={<Toolbar.Button />}
              aria-label={gt`More providers`}
              className="relative z-10 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full outline-none transition-[color,background-color,transform] duration-120 ease-out hover:bg-background/65 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-safe:active:scale-[0.92] data-popup-open:bg-popover dark:hover:bg-white/8 motion-reduce:transition-colors"
            >
              <EllipsisIcon aria-hidden="true" className="size-4" />
            </MenuTrigger>
            <MenuPopup
              data-model-picker-option-menu
              align="end"
              className="max-w-68 [&>div]:max-h-[min(18rem,var(--available-height))]"
            >
              {overflow.map((entry) => renderProvider(entry, true))}
            </MenuPopup>
          </Menu>
        ) : null}
      </Toolbar.Root>
      <div className="relative flex h-7 min-w-0 flex-1 items-center overflow-hidden">
        <span
          data-model-picker-outgoing-label="true"
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 start-0 flex max-w-full items-center truncate text-sm font-medium text-foreground opacity-0 select-none"
        />
        <span
          data-model-picker-active-label="true"
          aria-hidden="true"
          className="min-w-0 truncate text-sm font-medium text-foreground select-none"
        >
          {activeLabel}
        </span>
      </div>
    </div>
  );
}

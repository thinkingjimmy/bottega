/**
 * [INPUT]: The panel animation settings, multi-column shelf and card-header heights, and top-tab-bar state that AppSidebarLayout reads.
 * [OUTPUT]: Workspace frame props, card/sidebar/backdrop motion classes, top-tab and multi-column fixed control offsets/insets, shared sidebar and multi-column divider highlights, wordmark alignment class, and sidebar scroll-top divider classes.
 * [POS]: apps/web/src/bottega/sidebar's window frame: the sidebar or top tab bar sits on the window and the page is a rounded card beside or below it.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { CSSProperties } from "react";

import {
  MULTI_COLUMN_CARD_HEADER_HEIGHT,
  MULTI_COLUMN_TOP_SHELF_HEIGHT,
} from "~/bottega/panel/multiColumnMotion.logic";

const SLIDE_MS = 200;

/**
 * Centers the bottom-aligned `h-7 mb-1` tab row (center = height - 1.125rem) on macOS's
 * traffic-light centerline (`--workspace-window-topbar-height / 2`) across font sizes and zoom.
 */
function resolveTopTabBarHeight(topTabBar: {
  readonly isElectron: boolean;
  readonly isMacosDesktop?: boolean;
}): string {
  if (topTabBar.isMacosDesktop) {
    return "calc(var(--workspace-window-topbar-height) / 2 + 1.125rem)";
  }
  return topTabBar.isElectron ? "var(--workspace-window-topbar-height)" : "max(40px, 2.5rem)";
}

/**
 * Wrapper attributes. The slide always runs (unless the system asks for reduced motion); when
 * panel animations are on, it uses their duration and easing so both rules agree.
 */
export function workspaceFrameProps(
  panelAnimations: {
    readonly active: boolean;
    readonly durationMs: number;
  },
  topTabBar?: {
    readonly active: boolean;
    readonly isElectron: boolean;
    readonly isMacosDesktop?: boolean;
    readonly settingsOpen: boolean;
  },
) {
  const topTabsActive = topTabBar?.active === true;
  return {
    "data-workspace-frame": "card",
    "data-sidebar-motion": "true",
    ...(topTabsActive ? { "data-workspace-top-tabs": "true" } : {}),
    ...(topTabsActive && topTabBar?.settingsOpen ? { "data-top-tabs-settings": "true" } : {}),
    style: {
      "--sidebar-motion-duration": `${panelAnimations.active ? panelAnimations.durationMs : SLIDE_MS}ms`,
      "--sidebar-motion-easing": panelAnimations.active ? "ease-out" : "linear",
      "--multi-column-top-shelf-height": MULTI_COLUMN_TOP_SHELF_HEIGHT,
      "--multi-column-card-header-height": MULTI_COLUMN_CARD_HEADER_HEIGHT,
      ...(topTabsActive && topTabBar
        ? {
            "--workspace-top-tabs-height": resolveTopTabBarHeight(topTabBar),
          }
        : {}),
    } as CSSProperties,
  } as const;
}

export const WORKSPACE_WRAPPER_CLASS =
  "md:data-[workspace-frame=card]:bg-sidebar motion-reduce:data-[workspace-frame=card]:[--sidebar-motion-duration:0ms]!";

/**
 * Page card beside the sidebar (or below the top tab bar). Subtracts 4 px margin + 1 px border
 * from `--workspace-topbar-height` to stay centered on window controls; unwraps onto the sidebar
 * canvas while Labs Multi-column cards are active (both idle and multi-column) so the main thread
 * card can shrink and expand smoothly without card-in-card nesting.
 */
export const WORKSPACE_CARD_CLASS =
  "md:[[data-workspace-frame=card]_&]:m-1 md:[[data-workspace-frame=card]_&]:ms-0 md:[[data-workspace-frame=card][data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:ms-1 md:[[data-workspace-frame=card][data-sidebar-drag-state=collapsed]_&]:ms-1 md:[[data-workspace-frame=card]_&]:h-[calc(100dvh-0.5rem)]! md:[[data-workspace-frame=card]_&]:min-h-0 md:[[data-workspace-frame=card]_&]:overflow-hidden md:[[data-workspace-frame=card]_&]:rounded-xl md:[[data-workspace-frame=card]_&]:border md:[[data-workspace-frame=card]_&]:border-border/80 md:[[data-workspace-frame=card]_&]:shadow-sm/5 md:[[data-workspace-frame=card]_&]:[--workspace-topbar-height:calc(var(--workspace-window-topbar-height)_-_0.5rem_-_2px)] md:[[data-workspace-top-tabs=true]_&]:m-1 md:[[data-workspace-top-tabs=true]_&]:mt-0 md:[[data-workspace-top-tabs=true][data-top-tabs-settings=true]_&]:ms-0 md:[[data-workspace-top-tabs=true]_&]:h-[calc(100dvh-var(--workspace-top-tabs-height)-0.25rem)]! md:[[data-workspace-frame=card]_&]:has-[[data-multi-column-canvas=true]]:m-0! md:[[data-workspace-frame=card]_&]:has-[[data-multi-column-canvas=true]]:h-dvh! md:[[data-workspace-frame=card]_&]:has-[[data-multi-column-canvas=true]]:rounded-none md:[[data-workspace-frame=card]_&]:has-[[data-multi-column-canvas=true]]:border-0 md:[[data-workspace-frame=card]_&]:has-[[data-multi-column-canvas=true]]:bg-sidebar md:[[data-workspace-frame=card]_&]:has-[[data-multi-column-canvas=true]]:shadow-none md:[[data-workspace-frame=card]_&]:has-[[data-multi-column-canvas=true]]:[--workspace-topbar-height:var(--workspace-window-topbar-height)] motion-safe:[[data-sidebar-motion=true]_&]:transition-[margin] motion-safe:[[data-sidebar-motion=true]_&]:duration-(--sidebar-motion-duration) motion-safe:[[data-sidebar-motion=true]_&]:ease-(--sidebar-motion-easing) [[data-sidebar-drag-state]_&]:transition-none!";

/**
 * Shifts fixed top-right titlebar controls below the top tab bar so they remain centered on the
 * rounded workspace card's own header row without covering the top tab bar.
 */
export const TOP_TABS_FIXED_TITLEBAR_CONTROLS_CLASS =
  "md:[[data-workspace-top-tabs=true]_&]:top-[calc(var(--workspace-controls-top)+var(--workspace-top-tabs-height))] md:[[data-workspace-top-tabs=true]_&]:right-[calc(env(safe-area-inset-right)+1rem+1px)] md:[[data-workspace-top-tabs=true]_&]:h-[var(--workspace-topbar-height)]";

/**
 * Aligns the Electron header no-drag overlay with WorkspaceTitlebarControls's 1px right margin
 * and expands it to match Multi-column's live right-controls width so Restore, Closed, Thread
 * details, and + Add stay clickable over the header drag-region.
 */
export const MULTI_COLUMN_CONTROLS_NO_DRAG_CLASS = "[[data-multi-column-canvas=true]_&]:mr-px";

export function multiColumnControlsNoDragProps(cardsActive: boolean): {
  readonly "data-multi-column-controls-no-drag"?: "";
  readonly style?: CSSProperties;
} {
  if (!cardsActive) return {};
  return {
    "data-multi-column-controls-no-drag": "",
    style: { width: "max(7rem, calc(var(--multi-column-add-width, 7rem) + 2px))" },
  };
}

/**
 * Grows ChatHeader's idle right inset when Multi-column Closed or Restore controls widen past pr-24.
 */
export function multiColumnIdleHeaderPaddingStyle(
  reserveOverlay: boolean,
): CSSProperties | undefined {
  return reserveOverlay
    ? { paddingRight: "max(6rem, var(--multi-column-add-width, 0px))" }
    : undefined;
}

export const WORKSPACE_DIVIDER_HIGHLIGHT_CLASS = [
  "after:w-[2px] after:transition-colors after:duration-150 hover:after:bg-sidebar-border",
  "[[data-workspace-frame=card]_&]:after:inset-y-[calc(--spacing(1)_+_var(--radius-xl)_*_2)]",
  "[[data-workspace-frame=card]:has([data-slot=sidebar-inset]:not([inert])_[data-multi-column-workspace=active])_&]:after:top-[calc(var(--multi-column-top-shelf-height,3.125rem)_+_var(--radius-xl)_*_2)]",
  "[[data-workspace-frame=card]_&]:after:[mask-image:linear-gradient(to_bottom,transparent,#000_40px,#000_calc(100%-40px),transparent)]",
].join(" ");

export const MULTI_COLUMN_DIVIDER_HIGHLIGHT_CLASS = [
  "after:pointer-events-none after:absolute after:inset-y-[calc(var(--radius-xl)_*_2)] after:left-1/2 after:w-[2px] after:-translate-x-1/2 after:bg-transparent after:transition-colors after:duration-150",
  "after:[mask-image:linear-gradient(to_bottom,transparent,#000_40px,#000_calc(100%-40px),transparent)]",
  "hover:after:bg-sidebar-border focus-visible:after:bg-ring/35 data-[resizing=true]:after:bg-ring/35 data-[resizing=true]:hover:after:bg-ring/35",
].join(" ");

/**
 * Aligns the desktop h-8 (2rem) sidebar wordmark row centerline with the multi-column card header
 * centerline across titlebar heights (macOS 52px, Windows WCO 40px) and interface font scaling.
 */
export const SIDEBAR_WORDMARK_ALIGN_CLASS =
  "md:mt-[calc(var(--multi-column-top-shelf-height,calc(var(--workspace-controls-top)_+_var(--workspace-window-topbar-height)_/_2_+_1.5rem))_+_1px_+_var(--multi-column-card-header-height,2.375rem)_/_2_-_var(--workspace-topbar-height)_-_var(--sidebar-content-inset)_-_1rem)]";

export const SIDEBAR_FIXED_HEADER_CLASS = "w-full shrink-0 [&>[data-sidebar=group]]:pb-1";

/**
 * Top edge hairline on the sidebar scroll area: visible only once scrolled away from the top
 * (`data-overflow-y-start`), replacing the top scroll fade so scrolled rows clip cleanly beneath it.
 */
export const SIDEBAR_SCROLL_TOP_DIVIDER_CLASS =
  "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-10 before:h-px before:bg-sidebar-border/80 dark:before:bg-sidebar-border before:opacity-0 before:transition-opacity before:duration-100 before:content-[''] data-overflow-y-start:before:opacity-100 motion-reduce:before:transition-none forced-colors:before:bg-[CanvasText] [&>[data-slot=scroll-area-viewport]]:mask-t-from-100%";

/**
 * Parks the desktop offcanvas sidebar in place under the sliding card.
 * Stacking drops on collapse (step-start) and returns once clear (step-end); visibility reverses.
 */
export const WORKSPACE_SIDEBAR_CONTAINER_CLASS = [
  "[[data-workspace-frame=card]_&]:border-transparent",
  "[[data-workspace-frame=card]_[data-collapsible-mode=offcanvas][data-side=left]_&]:left-0!",
  "[[data-workspace-frame=card]_[data-collapsible-mode=offcanvas][data-side=right]_&]:right-0!",
  "[[data-workspace-frame=card][data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_[data-collapsible-mode=offcanvas]_&]:z-0",
  "[[data-workspace-frame=card][data-sidebar-drag-state=collapsed]_[data-collapsible-mode=offcanvas]_&]:z-0",
  "[[data-workspace-frame=card][data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_[data-collapsible-mode=offcanvas]_&]:invisible",
  "[[data-workspace-frame=card][data-sidebar-drag-state=collapsed]_[data-collapsible-mode=offcanvas]_&]:invisible",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true]_[data-collapsible-mode=offcanvas]_&]:[transition-property:width,z-index,visibility]",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true]_[data-collapsible-mode=offcanvas]_&]:[transition-duration:var(--sidebar-motion-duration)]",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true]_[data-collapsible-mode=offcanvas]_&]:[transition-timing-function:var(--sidebar-motion-easing),step-end,step-start]",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true][data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_[data-collapsible-mode=offcanvas]_&]:[transition-timing-function:var(--sidebar-motion-easing),step-start,step-end]",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true][data-sidebar-drag-state=collapsed]_[data-collapsible-mode=offcanvas]_&]:[transition-timing-function:var(--sidebar-motion-easing),step-start,step-end]",
].join(" ");

/**
 * Wipes the sidebar's top stage artwork in lockstep with the sliding card so no 4 px strip
 * overhangs the card's top margin while it covers or uncovers the sidebar.
 */
export const WORKSPACE_SIDEBAR_STAGE_BACKDROP_CLASS = [
  "[[data-workspace-frame=card]_[data-collapsible-mode=offcanvas]_&]:[clip-path:inset(0_0%_0_0)]",
  "[[data-workspace-frame=card][data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_[data-collapsible-mode=offcanvas]_&]:[clip-path:inset(0_100%_0_0)]",
  "[[data-workspace-frame=card][data-sidebar-drag-state=collapsed]_[data-collapsible-mode=offcanvas]_&]:[clip-path:inset(0_100%_0_0)]",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true]_[data-collapsible-mode=offcanvas]_&]:[transition-property:clip-path]",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true]_[data-collapsible-mode=offcanvas]_&]:[transition-duration:var(--sidebar-motion-duration)]",
  "motion-safe:[[data-workspace-frame=card][data-sidebar-motion=true]_[data-collapsible-mode=offcanvas]_&]:[transition-timing-function:var(--sidebar-motion-easing)]",
  "[[data-workspace-frame=card][data-sidebar-state=collapsed][data-sidebar-drag-state]_[data-collapsible-mode=offcanvas]_&]:transition-none!",
].join(" ");

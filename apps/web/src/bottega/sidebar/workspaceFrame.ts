/**
 * [INPUT]: The panel animation settings that AppSidebarLayout reads.
 * [OUTPUT]: Workspace frame props, the main card class, and the shared divider highlight.
 * [POS]: apps/web/src/bottega/sidebar's window frame: the sidebar sits on the window and the page is a rounded card beside it, and the sidebar slides when it opens or closes.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { CSSProperties } from "react";

const SLIDE_MS = 200;

/**
 * Wrapper attributes. The slide always runs (unless the system asks for reduced motion); when
 * panel animations are on, it uses their duration and easing so both rules agree.
 */
export function workspaceFrameProps(panelAnimations: {
  readonly active: boolean;
  readonly durationMs: number;
}) {
  return {
    "data-workspace-frame": "card",
    "data-sidebar-motion": "true",
    style: {
      "--sidebar-motion-duration": `${panelAnimations.active ? panelAnimations.durationMs : SLIDE_MS}ms`,
      "--sidebar-motion-easing": panelAnimations.active ? "ease-out" : "linear",
    } as CSSProperties,
  } as const;
}

/**
 * The page card beside the sidebar on desktop widths. It touches the sidebar while the sidebar is
 * open, keeps a margin on every side while it is collapsed, and moves with the slide. Its inner
 * topbar height subtracts twice the 4 px margin + 1 px border so headers stay centered on the same
 * horizontal line as the window traffic lights and sidebar toggle.
 */
export const WORKSPACE_CARD_CLASS =
  "md:[[data-workspace-frame=card]_&]:m-1 md:[[data-workspace-frame=card]_&]:ms-0 md:[[data-workspace-frame=card][data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:ms-1 md:[[data-workspace-frame=card][data-sidebar-drag-state=collapsed]_&]:ms-1 md:[[data-workspace-frame=card]_&]:h-[calc(100dvh-0.5rem)]! md:[[data-workspace-frame=card]_&]:min-h-0 md:[[data-workspace-frame=card]_&]:overflow-hidden md:[[data-workspace-frame=card]_&]:rounded-xl md:[[data-workspace-frame=card]_&]:border md:[[data-workspace-frame=card]_&]:border-border/80 md:[[data-workspace-frame=card]_&]:shadow-sm/5 md:[[data-workspace-frame=card]_&]:[--workspace-topbar-height:calc(var(--workspace-window-topbar-height)_-_0.5rem_-_2px)] motion-safe:[[data-sidebar-motion=true]_&]:transition-[margin] [[data-sidebar-motion=true]_&]:duration-(--sidebar-motion-duration) [[data-sidebar-motion=true]_&]:ease-(--sidebar-motion-easing) [[data-sidebar-drag-state]_&]:transition-none!";

export const WORKSPACE_DIVIDER_HIGHLIGHT_CLASS =
  "after:w-[2px] hover:after:bg-sidebar-border [[data-workspace-frame=card]_&]:after:inset-y-[calc(--spacing(1)+var(--radius-xl)*2)] [[data-workspace-frame=card]_&]:after:[mask-image:linear-gradient(to_bottom,transparent,#000_40px,#000_calc(100%-40px),transparent)]";

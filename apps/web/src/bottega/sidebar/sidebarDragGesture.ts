/**
 * [INPUT]: The sidebar rail, gap and container elements of one drag, its bounds, and sidebarWidthPreference's snap.
 * [OUTPUT]: Provides startSidebarDragGesture: per-move width with the learned snap, and the collapse preview below the minimum width.
 * [POS]: apps/web/src/bottega/sidebar's drag adapter; ui/sidebar's SidebarRail opens one per pointer drag.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createSidebarSnap, SIDEBAR_SNAP_DISTANCE } from "./sidebarWidthPreference";

type DragElements = {
  readonly rail: HTMLElement;
  readonly gap: HTMLElement | null;
  readonly container: HTMLElement;
  readonly wrapper: HTMLElement;
  readonly side: "left" | "right";
};

// Read before the drag zeroes it: the slide the sidebar uses for its toggle, or 0 without one.
function slideDurationMs(container: HTMLElement) {
  const seconds = Number.parseFloat(
    getComputedStyle(container).transitionDuration.split(",")[0] ?? "",
  );
  return Number.isFinite(seconds) ? seconds * 1000 : 0;
}

/**
 * Below the minimum width the sidebar slides away, and it comes back when the hand returns.
 * The collapse commits only on release, so one drag can change its mind.
 */
export function startSidebarDragGesture(
  elements: DragElements,
  bounds: { readonly width: number; readonly minWidth: number; readonly maxWidth: number },
  snapPoint: number | null,
) {
  const { rail, gap, container, wrapper, side } = elements;
  const snap =
    snapPoint !== null && snapPoint >= bounds.minWidth && snapPoint <= bounds.maxWidth
      ? createSidebarSnap(snapPoint, SIDEBAR_SNAP_DISTANCE, bounds.minWidth)
      : null;
  const duration = slideDurationMs(container);
  const targets = [gap, container].filter((element): element is HTMLElement => element !== null);
  const offsetProperty = side === "left" ? "left" : "right";
  let width = bounds.width;
  let collapsed = false;
  let animateUntil = 0;

  const setSnapped = (snapped: boolean) => rail.toggleAttribute("data-snapped", snapped);
  const setCollapsed = (next: boolean, now: number) => {
    collapsed = next;
    animateUntil = now + duration;
    for (const element of targets) {
      element.style.setProperty("transition-duration", `${duration}ms`);
    }
    // Page headers inset their titles for the window controls while the sidebar is away.
    wrapper.setAttribute("data-sidebar-state", next ? "collapsed" : "expanded");
    gap?.style.setProperty("width", next ? "0px" : `${width}px`);
    if (next) container.style.setProperty(offsetProperty, `-${width}px`);
    else container.style.removeProperty(offsetProperty);
  };

  return {
    get collapsed() {
      return collapsed;
    },
    /** The width to show for a hand position, or null while the sidebar previews collapsed. */
    resolve(hand: number): number | null {
      const now = performance.now();
      const target = snap ? snap.resolve(hand, now) : { width: hand, snapped: false };
      setSnapped(target.snapped);
      if (target.width < bounds.minWidth) {
        if (!collapsed) setCollapsed(true, now);
        return null;
      }
      if (collapsed) setCollapsed(false, now);
      else if (now >= animateUntil) {
        for (const element of targets) element.style.setProperty("transition-duration", "0ms");
      }
      width = Math.min(bounds.maxWidth, target.width);
      return width;
    },
    dispose() {
      setSnapped(false);
      // React owns the attribute again; a committed collapse sets it on the same render.
      if (collapsed) wrapper.setAttribute("data-sidebar-state", "expanded");
      container.style.removeProperty(offsetProperty);
    },
  };
}

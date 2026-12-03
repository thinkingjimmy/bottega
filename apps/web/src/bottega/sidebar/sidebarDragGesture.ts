/**
 * [INPUT]: Sidebar drag elements, width bounds, and the learned snap point.
 * [OUTPUT]: Resolves the visible width from pointer input and animates collapse or reversal.
 * [POS]: Adapts sidebarWidthPreference to the workspace SidebarRail.
 * [PROTOCOL]: Update this header when making changes.
 */
import { createSidebarSnap, SIDEBAR_SNAP_DISTANCE } from "./sidebarWidthPreference";

type DragElements = {
  readonly rail: HTMLElement;
  readonly container: HTMLElement;
  readonly widthTargets: readonly HTMLElement[];
};

// Read before the drag zeroes it: the slide the sidebar uses for its toggle, or 0 without one.
function slideDurationMs(container: HTMLElement) {
  const seconds = Number.parseFloat(
    getComputedStyle(container).transitionDuration.split(",")[0] ?? "",
  );
  return Number.isFinite(seconds) ? seconds * 1000 : 0;
}

export function startSidebarDragGesture(
  { rail, container, widthTargets }: DragElements,
  bounds: { readonly minWidth: number; readonly maxWidth: number },
  snapPoint: number | null,
) {
  const snap =
    snapPoint !== null && snapPoint >= bounds.minWidth && snapPoint <= bounds.maxWidth
      ? createSidebarSnap(snapPoint, SIDEBAR_SNAP_DISTANCE, bounds.minWidth)
      : null;
  const duration = slideDurationMs(container);
  let animateUntil = 0;

  return {
    animateToggle() {
      animateUntil = performance.now() + duration;
      for (const element of widthTargets) element.style.transitionDuration = `${duration}ms`;
    },
    resolve(hand: number) {
      const now = performance.now();
      if (animateUntil > 0 && now >= animateUntil) {
        for (const element of widthTargets) element.style.transitionDuration = "0ms";
        animateUntil = 0;
      }
      const target = snap?.resolve(hand, now);
      rail.toggleAttribute("data-snapped", target?.snapped === true);
      return Math.max(bounds.minWidth, Math.min(bounds.maxWidth, target?.width ?? hand));
    },
    dispose() {
      rail.removeAttribute("data-snapped");
    },
  };
}

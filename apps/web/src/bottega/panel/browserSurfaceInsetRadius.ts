/**
 * [INPUT]: A BrowserSurfaceSlot DOM element and its bounding rectangle.
 * [OUTPUT]: Inner CSS border-radius matching any enclosing workspace inset corners the slot touches.
 * [POS]: Used by BrowserSurfaceSlot when clipping unframed full-page Desktop Electron webviews.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BrowserSurfaceCornerRadius } from "~/browser/browserSurfaceStore";

export function resolveInsetCornerRadius(
  element: HTMLElement,
  slotRect: DOMRect,
): BrowserSurfaceCornerRadius {
  const inset = element.closest<HTMLElement>('[data-slot="sidebar-inset"]');
  if (!inset) return 0;
  const insetRect = inset.getBoundingClientRect();
  const style = getComputedStyle(inset);
  const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
  const borderRight = Number.parseFloat(style.borderRightWidth) || 0;
  const borderBottom = Number.parseFloat(style.borderBottomWidth) || 0;
  const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0;
  const touchTop = Math.abs(slotRect.top - (insetRect.top + borderTop)) <= 2;
  const touchRight = Math.abs(slotRect.right - (insetRect.right - borderRight)) <= 2;
  const touchBottom = Math.abs(slotRect.bottom - (insetRect.bottom - borderBottom)) <= 2;
  const touchLeft = Math.abs(slotRect.left - (insetRect.left + borderLeft)) <= 2;
  const corner = (
    touchA: boolean,
    touchB: boolean,
    radius: string,
    borderA: number,
    borderB: number,
  ) =>
    touchA && touchB
      ? Math.max(0, (Number.parseFloat(radius) || 0) - Math.max(borderA, borderB))
      : 0;
  const tl = corner(touchTop, touchLeft, style.borderTopLeftRadius, borderTop, borderLeft);
  const tr = corner(touchTop, touchRight, style.borderTopRightRadius, borderTop, borderRight);
  const br = corner(
    touchBottom,
    touchRight,
    style.borderBottomRightRadius,
    borderBottom,
    borderRight,
  );
  const bl = corner(touchBottom, touchLeft, style.borderBottomLeftRadius, borderBottom, borderLeft);
  if (tl === 0 && tr === 0 && br === 0 && bl === 0) return 0;
  return `${tl}px ${tr}px ${br}px ${bl}px`;
}

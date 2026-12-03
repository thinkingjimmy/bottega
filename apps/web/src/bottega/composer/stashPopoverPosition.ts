/**
 * [INPUT]: The composer card, optional Stash button, and visual viewport bounds.
 * [OUTPUT]: The Stash popover's fixed position and scroll height.
 * [POS]: ComposerCommandMenuLayer uses this placement for the Stash popover.
 * [PROTOCOL]: Update this header when making changes.
 */

type ViewportBounds = { left: number; top: number; width: number; height: number };

const MAX_WIDTH = 520;
const MAX_HEIGHT = 240;
const VIEWPORT_MARGIN = 8;
const BUTTON_GAP = 4;
const MIN_ANCHORED_HEIGHT = 96;

export function stashPopoverPosition(
  composer: Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom" | "width">,
  button: Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom"> | undefined,
  viewport: ViewportBounds,
  windowHeight: number,
  rtl: boolean,
) {
  const inset = composer.width <= 420 ? 0 : 16;
  const width = Math.min(MAX_WIDTH, composer.width - inset * 2, viewport.width);
  if (width <= 0 || viewport.height <= VIEWPORT_MARGIN * 2) return null;

  const cardEdge = rtl ? composer.left + inset : composer.right - inset;
  const buttonEdge = rtl ? button?.left : button?.right;
  const edge = inset > 0 ? (buttonEdge ?? cardEdge) : cardEdge;
  const left = Math.max(
    viewport.left,
    Math.min(rtl ? edge : edge - width, viewport.left + viewport.width - width),
  );
  const visibleTop = viewport.top + VIEWPORT_MARGIN;
  const visibleBottom = viewport.top + viewport.height - VIEWPORT_MARGIN;
  const anchor = button ?? composer;
  const gap = button ? BUTTON_GAP : VIEWPORT_MARGIN;
  const above = Math.min(anchor.top - gap, visibleBottom);
  const below = Math.max(anchor.bottom + gap, visibleTop);

  if (above - visibleTop >= MIN_ANCHORED_HEIGHT) {
    return {
      left,
      width,
      bottom: windowHeight - above,
      maxHeight: Math.min(MAX_HEIGHT, above - visibleTop),
    };
  }

  const top = visibleBottom - below >= MIN_ANCHORED_HEIGHT ? below : visibleTop;
  return { left, width, top, maxHeight: Math.min(MAX_HEIGHT, visibleBottom - top) };
}

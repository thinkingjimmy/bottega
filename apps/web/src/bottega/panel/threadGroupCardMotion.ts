/**
 * [INPUT]: The grabbed column's screen rectangles and each crossed column's displacement.
 * [OUTPUT]: Card pickup and landing with independent, reversible slides for live neighbors.
 * [POS]: Shared motion for sidebar pickup, column swaps and their reverse paths.
 * [PROTOCOL]: Update this header when making changes.
 */

import { followColumnWebviews } from "./browserSurfaceShelfMotion";

export const MORPH = "cubic-bezier(0.645, 0.045, 0.355, 1)";
export const translate = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0)`;

export function compactCardHeight(width: number) {
  return Math.min(224, width * 0.56, window.innerHeight * 0.35);
}

export function cardBounds(card: HTMLElement) {
  return card.querySelector<HTMLElement>("[data-drag-surface]")!.getBoundingClientRect();
}

export const COLUMN_PICKUP_MS = 180;
export const COLUMN_LANDING_MS = 300;

export function columnCardPosition(
  point: { x: number; y: number },
  width: number,
  height: number,
  grip?: DOMRect | null,
  origin?: DOMRect,
) {
  // Centering the card would first pull a left-hand grip back into the sidebar.
  const grabX = grip && origin ? grip.left + grip.width / 2 - origin.left : width / 2;
  const grabY = grip && origin ? grip.top + grip.height / 2 - origin.top : 34;
  return {
    x: Math.min(window.innerWidth - width - 8, Math.max(8, point.x - grabX)),
    y: Math.min(window.innerHeight - height - 8, Math.max(8, point.y - grabY)),
  };
}

export function morphThreadCard(
  card: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  size: { width: number; height: number },
  duration: number,
) {
  const { width, height } = size;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const surface = card.querySelector<HTMLElement>("[data-drag-surface]")!;
  const content = card.querySelector<HTMLElement>("[data-drag-content]")!;
  for (const node of [card, surface, content]) {
    for (const animation of node.getAnimations()) animation.cancel();
  }
  card.style.width = `${to.width}px`;
  card.style.height = `${to.height}px`;
  card.style.transform = translate(to.x, to.y);
  // Keep the line breaks fixed. The frame reveals the conversation as it opens.
  const clip = (rect: DOMRect) =>
    `inset(0 ${Math.max(0, width - rect.width)}px ${Math.max(0, height - rect.height)}px 0)`;
  content.style.width = `${width}px`;
  content.style.height = `${height}px`;
  content.style.clipPath = clip(to);
  if (reduced) return card.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 100 });
  const offset = translate(from.x - to.x, from.y - to.y);
  const options = { duration, easing: MORPH };
  content.animate(
    [
      { transform: offset, clipPath: clip(from) },
      { transform: translate(0, 0), clipPath: clip(to) },
    ],
    options,
  );
  // Shrinking a column to a row must not stretch a row-sized shadow over the sidebar.
  const frameWidth = Math.max(from.width, to.width);
  const frameHeight = Math.max(from.height, to.height);
  const scale = (rect: DOMRect) =>
    `scale(${rect.width / frameWidth}, ${rect.height / frameHeight})`;
  surface.style.width = `${frameWidth}px`;
  surface.style.height = `${frameHeight}px`;
  surface.style.transform = scale(to);
  return surface.animate(
    [{ transform: `${offset} ${scale(from)}` }, { transform: `${translate(0, 0)} ${scale(to)}` }],
    options,
  );
}

export function createColumnSlide(node: HTMLElement, distance: number) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const effect = new KeyframeEffect(node, [{ translate: "0px" }, { translate: `${distance}px` }], {
    duration: reduced ? 0 : COLUMN_LANDING_MS,
    easing: MORPH,
    fill: "forwards",
  });
  const slide = new Animation(effect, node.ownerDocument.timeline);
  let shifted = false;
  let release: (() => void) | undefined;
  const finish = () => {
    release?.();
    release = undefined;
  };
  slide.onfinish = () => {
    if (!shifted || effect.getTiming().fill === "none") finish();
  };
  slide.oncancel = finish;

  return {
    move(across: boolean) {
      if (across === shifted) return;
      shifted = across;
      if (across) release ??= followColumnWebviews(node, false);
      if (!across && (reduced || !slide.currentTime)) return slide.cancel();
      slide.playbackRate = across ? 1 : -1;
      slide.play();
    },
    commit() {
      if (!shifted) return;
      if (slide.playState === "finished" || reduced) return slide.cancel();
      // The grid now owns the new position. Rebase the same animation so an early
      // release keeps its current speed and finishes without a second slide.
      effect.setKeyframes([{ translate: `${-distance}px` }, { translate: "0px" }]);
      effect.updateTiming({ fill: "none" });
    },
  };
}

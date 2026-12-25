/**
 * [INPUT]: A mounted tool column, the original grid track and pointer coordinates.
 * [OUTPUT]: A compact, live card that follows the grip and expands into its final track.
 * [POS]: Shares pickup geometry and timing with thread drags without remounting embedded pages.
 * [PROTOCOL]: Update this header when making changes.
 */
import { followColumnWebviews } from "./browserSurfaceShelfMotion";
import {
  COLUMN_LANDING_MS,
  COLUMN_PICKUP_MS,
  columnCardPosition,
  compactCardHeight,
  MORPH,
  translate,
} from "./threadGroupCardMotion";

export function liftToolColumn(card: HTMLElement, origin: DOMRect) {
  const grip = card.querySelector("[data-multi-column-drag-handle]")?.getBoundingClientRect();
  const body = card.querySelector<HTMLElement>("[data-multi-column-card-body]")!;
  const height = Math.min(origin.height, compactCardHeight(origin.width));
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const release = followColumnWebviews(card, true);
  // Crop the frame only. A new viewport height would reflow editors and resize streams.
  body.style.flex = `0 0 ${body.getBoundingClientRect().height}px`;
  card.dataset.columnDrag = "";
  card.style.height = `${height}px`;
  let pickup: Animation | undefined;
  return {
    follow(point: { x: number; y: number }) {
      const { x, y } = columnCardPosition(point, origin.width, height, grip, origin);
      card.style.translate = `${x - origin.x}px ${y - origin.y}px`;
      if (!reduced && !pickup) {
        pickup = card.animate(
          [
            { transform: translate(origin.x - x, origin.y - y), height: `${origin.height}px` },
            { transform: translate(0, 0), height: `${height}px` },
          ],
          { duration: COLUMN_PICKUP_MS, easing: MORPH },
        );
      }
    },
    land(commit?: () => void) {
      const from = card.getBoundingClientRect();
      pickup?.cancel();
      card.style.translate = "";
      commit?.();
      const to = card.getBoundingClientRect();
      const finish = () => {
        card.style.height = "";
        body.style.flex = "";
        delete card.dataset.columnDrag;
        release?.();
      };
      if (reduced || !card.isConnected) return finish();
      const landing = card.animate(
        [
          { transform: translate(from.x - to.x, from.y - to.y), height: `${from.height}px` },
          { transform: translate(0, 0), height: `${origin.height}px` },
        ],
        { duration: COLUMN_LANDING_MS, easing: MORPH, fill: "forwards" },
      );
      landing.onfinish = landing.oncancel = () => {
        landing.oncancel = null;
        landing.cancel();
        finish();
      };
    },
  };
}

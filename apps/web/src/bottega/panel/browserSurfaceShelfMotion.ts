/**
 * [INPUT]: A card's expanded layout, drag or shelf motion and the browser slots it contains.
 * [OUTPUT]: Synchronized webview motion and stable layout sizes for native and streamed pages.
 * [POS]: Connects multi-column motion to the browser surface renderers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { browserSurfaceElementId } from "~/browser/browserSurfaceStore";

export function browserStreamLayoutSize(element: HTMLElement) {
  return element.closest("[data-shelf-flight]")
    ? { width: element.offsetWidth, height: element.offsetHeight }
    : element.getBoundingClientRect();
}

// Resize and scroll observers must keep presenting the page at its full layout size.
const slots = new WeakMap<HTMLElement, { rect: DOMRect | null; update: () => void }>();

export function bindBrowserSurfaceLayout(element: HTMLElement, present: (rect: DOMRect) => void) {
  const update = () => present(slots.get(element)?.rect ?? element.getBoundingClientRect());
  slots.set(element, { rect: slots.get(element)?.rect ?? null, update });
  return update;
}

function holdColumnWebviews(card: HTMLElement) {
  const views = [];
  for (const slot of card.querySelectorAll<HTMLElement>("[data-browser-surface-slot]")) {
    const binding = slots.get(slot);
    const id = browserSurfaceElementId(slot.dataset.browserSurfaceSlot!);
    const layer = card.ownerDocument.getElementById(id);
    if (!layer || !binding) continue;
    const rect = slot.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    // The slot's layout effect can see a hidden card before the parent lifts it out of the grid.
    binding.rect = rect;
    binding.update();
    views.push({
      layer,
      rect,
      slot,
      release: () => {
        const current = slots.get(slot);
        if (!current) return;
        current.rect = null;
        if (slot.isConnected) current.update();
      },
    });
  }
  return views;
}

// Desktop guests are fixed siblings of the workspace. Only those guests need to
// follow the moving slots; streamed pages and embedded apps travel with the card.
export function followColumnWebviews(card: HTMLElement, lifted: boolean) {
  const views = holdColumnWebviews(card);
  if (!views.length) return;
  const header = card.querySelector<HTMLElement>('[data-multi-column-merged-header="artifact"]');
  const overlays = views.map(({ layer, rect }) => {
    const { translate, clipPath, pointerEvents, zIndex } = layer.style;
    layer.style.pointerEvents = "none";
    if (lifted) layer.style.zIndex = "101";
    // A transformed card stacks below its guest. Keep the merged toolbar above it.
    const copy = header?.cloneNode(true) as HTMLElement | undefined;
    if (copy && header) {
      const box = header.getBoundingClientRect();
      copy.inert = true;
      copy.setAttribute("aria-hidden", "true");
      Object.assign(copy.style, {
        left: `${box.left - rect.left}px`,
        top: `${box.top - rect.top}px`,
        width: `${box.width}px`,
      });
      layer.appendChild(copy);
    }
    return () => {
      copy?.remove();
      Object.assign(layer.style, { translate, clipPath, pointerEvents, zIndex });
    };
  });
  let frame: number | null = null;
  const update = () => {
    if (!card.isConnected) return stop();
    const bottom = lifted ? card.getBoundingClientRect().bottom : 0;
    for (const { slot, layer, rect } of views) {
      const current = slot.getBoundingClientRect();
      layer.style.translate = `${current.x - rect.x}px ${current.y - rect.y}px`;
      if (lifted) {
        const crop = Math.max(0, current.bottom - bottom + 1);
        layer.style.clipPath = `inset(0 0 ${crop}px 0 round 0 0 var(--radius-xl) var(--radius-xl))`;
      }
    }
    frame = requestAnimationFrame(update);
  };
  const stop = () => {
    if (frame === null) return;
    cancelAnimationFrame(frame);
    frame = null;
    for (const restore of overlays) restore();
    for (const view of views) view.release();
  };
  update();
  return stop;
}

export function animateShelfWebviews(
  card: HTMLElement,
  full: DOMRect,
  frames: Keyframe[],
  timing: KeyframeAnimationOptions,
) {
  const cleanups: Array<() => void> = [];
  for (const { layer, rect, release } of holdColumnWebviews(card)) {
    // The guest lives outside the card. Give both transforms the same center in the window.
    const originX = full.left + full.width / 2 - rect.left;
    const originY = full.top + full.height / 2 - rect.top;
    const animation = layer.animate(
      frames.map((frame) => ({
        ...frame,
        transformOrigin: `${originX}px ${originY}px`,
        pointerEvents: "none",
        zIndex: 41,
      })),
      timing,
    );
    cleanups.push(() => {
      animation.cancel();
      release();
    });
  }
  return () => cleanups.forEach((cleanup) => cleanup());
}

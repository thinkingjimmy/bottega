/**
 * [INPUT]: A live selection range or comment button, the chat viewport and the popover size.
 * [OUTPUT]: Inline question coordinates and a resize and scroll subscription for the open popover.
 * [POS]: Layout shared by new questions, highlighted excerpts and paragraph comments.
 * [PROTOCOL]: Update this header when making changes.
 */
import { observeResize } from "~/lib/observeResize";

const WIDTH = 380;
const MIN_HEIGHT = 192;
const MAX_HEIGHT = 460;
const GAP = 8;
const MARGIN = 12;

type Bounds = Pick<DOMRectReadOnly, "top" | "bottom" | "left" | "right">;

export interface InlineQuestionAnchorRect extends Bounds {
  readonly viewport?: HTMLElement;
  readonly range?: Range;
  readonly trigger?: HTMLElement;
}

export function measureDomRangeRect(range: Range): InlineQuestionAnchorRect | null {
  const box = range.getBoundingClientRect();
  if (!box.width && !box.height) return null;
  return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, range };
}

export function computeInlineQuestionOverlayPlacement(input: {
  readonly anchorRect: Bounds;
  readonly overlayWidth: number;
  readonly overlayHeight: number;
  readonly bounds: Bounds;
  readonly mode?: "draft" | "question";
  readonly fromEdge?: boolean;
}) {
  const { anchorRect: anchor, overlayWidth, overlayHeight, bounds, fromEdge } = input;
  const minLeft = bounds.left + MARGIN;
  const maxLeft = bounds.right - MARGIN - overlayWidth;
  const minTop = bounds.top + MARGIN;
  const bottom = bounds.bottom - MARGIN;
  const limit = Math.max(0, Math.min(MAX_HEIGHT, bottom - minTop));

  // Choose the side before history arrives. A growing draft or streaming reply must not flip it.
  const reserved = Math.min(input.mode === "question" ? 300 : MIN_HEIGHT, limit);
  const below = bottom - anchor.bottom - GAP;
  const above = anchor.top - GAP - minTop;
  const beside = anchor.right + GAP;
  const fitsRight = beside >= minLeft && beside <= maxLeft;
  // In a short card, give the conversation room without covering its toggle.
  const before = Math.min(anchor.left - GAP, bounds.right - MARGIN);
  const leftWidth = Math.min(overlayWidth, before - minLeft);
  const useLeft = Math.max(above, below) < reserved && leftWidth >= 280;
  if (fromEdge && (fitsRight || useLeft)) {
    const top = Math.max(minTop, Math.min(anchor.top, bottom - reserved));
    return {
      placement: fitsRight ? "right" : "left",
      left: fitsRight ? beside : before - leftWidth,
      width: fitsRight ? overlayWidth : leftWidth,
      top,
      maxHeight: Math.min(limit, bottom - top),
    };
  }

  const left = Math.max(
    minLeft,
    Math.min(fromEdge ? anchor.right - overlayWidth : anchor.left, maxLeft),
  );
  const down = below >= reserved || below >= above;
  const space = down ? below : above;
  // Keep the button clickable when the composer and a scrollable reply fit together.
  const minimum = fromEdge ? 240 : reserved;
  const maxHeight = Math.min(limit, space >= minimum ? space : reserved);
  const height = Math.min(overlayHeight, maxHeight);
  const top = down ? anchor.bottom + GAP : anchor.top - GAP - height;
  return {
    placement: down ? "below" : "above",
    left,
    width: overlayWidth,
    top: Math.max(minTop, Math.min(top, bottom - height)),
    maxHeight,
  };
}

// Details and floating previews share the timeline's full-width canvas.
export function inlineQuestionRightEdge(source: HTMLElement, right: number) {
  const canvas = source.closest("[data-chat-canvas]");
  if (!canvas) return right;
  const lane = source.closest("[data-timeline-root]")?.getBoundingClientRect();
  for (const panel of canvas.querySelectorAll(
    '[data-thread-details-panel="inline"], [data-preview-mini-player]',
  )) {
    const box = panel.getBoundingClientRect();
    if (box.width && (!lane || box.left >= lane.right)) right = Math.min(right, box.left);
  }
  return right;
}

export function trackInlineQuestionPlacement(
  node: HTMLElement,
  anchor: InlineQuestionAnchorRect,
  mode: "draft" | "question",
  portal: HTMLElement | undefined,
  view: Window,
) {
  const { range, trigger } = anchor;
  const source = trigger ?? range?.startContainer.parentElement;
  const viewport =
    anchor.viewport ?? source?.closest<HTMLElement>("[data-assistant-citation-viewport]");
  const composer = viewport
    ?.closest("[data-chat-canvas]")
    ?.querySelector<HTMLElement>("[data-chat-composer-overlay]");
  const boundaries = [viewport, portal].filter(
    (el): el is HTMLElement => !!el && el !== view.document.body,
  );

  const place = () => {
    const bounds = { top: 0, left: 0, right: view.innerWidth, bottom: view.innerHeight };
    for (const boundary of boundaries) {
      const box = boundary.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      bounds.top = Math.max(bounds.top, box.top);
      bounds.bottom = Math.min(bounds.bottom, box.bottom);
      bounds.left = Math.max(bounds.left, box.left);
      bounds.right = Math.min(bounds.right, box.right);
    }

    if (source) bounds.right = inlineQuestionRightEdge(source, bounds.right);
    const composerBox = composer?.getBoundingClientRect();
    if (composerBox?.height && composerBox.top - bounds.top > MIN_HEIGHT + 2 * MARGIN) {
      bounds.bottom = Math.min(bounds.bottom, composerBox.top);
    }
    const anchorRect = trigger?.isConnected
      ? trigger.getBoundingClientRect()
      : ((range && measureDomRangeRect(range)) ?? anchor);
    const overlayWidth = Math.max(0, Math.min(WIDTH, bounds.right - bounds.left - MARGIN * 2));
    const placed = computeInlineQuestionOverlayPlacement({
      anchorRect,
      mode,
      fromEdge: !!trigger,
      overlayWidth,
      overlayHeight: node.offsetHeight,
      bounds,
    });
    node.style.width = placed.width + "px";
    node.style.left = placed.left + "px";
    node.style.top = placed.top + "px";
    node.style.setProperty("--inline-question-height", placed.maxHeight + "px");
    node.dataset.placement = placed.placement;
  };

  place();
  // A centered lane moves when the details card changes, even if its own width stays fixed.
  const row = source?.closest<HTMLElement>(".messages-timeline-row-frame");
  const observed = [node, ...boundaries];
  if (row) observed.push(row);
  if (source) observed.push(source);
  if (composer) observed.push(composer);
  const stop = observeResize(observed, place);
  // The edge button can move from the row to the gutter without changing size.
  const movement = new MutationObserver(place);
  if (trigger) movement.observe(trigger, { attributeFilter: ["class", "style"] });
  if (row?.parentElement) movement.observe(row.parentElement, { attributeFilter: ["style"] });
  viewport?.addEventListener("scroll", place, true);
  view.addEventListener("resize", place);
  return () => {
    stop();
    movement.disconnect();
    viewport?.removeEventListener("scroll", place, true);
    view.removeEventListener("resize", place);
  };
}

/**
 * [INPUT]: Artifact type, visible element bounding boxes, and headless capture viewport dimensions.
 * [OUTPUT]: Clean Figma-style clip rectangles and chrome-hiding CSS for Space card thumbnails.
 * [POS]: Pure geometry and screenshot styling helpers shared by ThumbnailCapture and its unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";

export interface CaptureBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CaptureViewport {
  readonly width: number;
  readonly height: number;
}

export const THUMBNAIL_TARGET_ASPECT = 16 / 10;
const SHEETS_MAX_WIDTH = 600;
const SHEETS_MAX_HEIGHT = Math.round(SHEETS_MAX_WIDTH / THUMBNAIL_TARGET_ASPECT);
const DESIGN_SINGLE_COVER_MIN_ASPECT = 1.35;
const DESIGN_SINGLE_COVER_MAX_ASPECT = 2.1;
const DESIGN_CANVAS_PAD_RATIO = 0.08;
const DESIGN_CANVAS_MAX_PAD = 48;

export function thumbnailCaptureStyle(type: OpenArtifactTypeId): string | undefined {
  switch (type) {
    case "design":
      return '[data-design-overlays], [data-bottega-preview-toolbar], [data-bottega-design-topbar], [data-bottega-artifact-card], [data-focus-region]:not([data-focus-region="canvas"]) { visibility: hidden !important }';
    case "whiteboard":
      return '[data-wb-region="zoom"], [data-wb-region="toolbar"] { visibility: hidden !important }';
    default:
      return undefined;
  }
}

function clampRect(box: CaptureBox, viewport: CaptureViewport): CaptureBox | null {
  const x = Math.max(0, Math.min(viewport.width, Math.round(box.x)));
  const y = Math.max(0, Math.min(viewport.height, Math.round(box.y)));
  const right = Math.max(0, Math.min(viewport.width, Math.round(box.x + box.width)));
  const bottom = Math.max(0, Math.min(viewport.height, Math.round(box.y + box.height)));
  const width = right - x;
  const height = bottom - y;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function frameDesignCanvas(
  union: CaptureBox,
  boardCount: number,
  viewport: CaptureViewport,
): CaptureBox | null {
  const aspect = union.width / union.height;
  // A single wide landscape artboard acts as a clean cover without extra canvas margin.
  if (
    boardCount === 1 &&
    aspect >= DESIGN_SINGLE_COVER_MIN_ASPECT &&
    aspect <= DESIGN_SINGLE_COVER_MAX_ASPECT
  ) {
    return clampRect(union, viewport);
  }

  // Multi-artboard and portrait designs get balanced canvas breathing room framed toward 16:10.
  const pad = Math.round(
    Math.min(Math.max(union.width, union.height) * DESIGN_CANVAS_PAD_RATIO, DESIGN_CANVAS_MAX_PAD),
  );
  const px0 = Math.max(0, union.x - pad);
  const py0 = Math.max(0, union.y - pad);
  const px1 = Math.min(viewport.width, union.x + union.width + pad);
  const py1 = Math.min(viewport.height, union.y + union.height + pad);
  const pw = px1 - px0;
  const ph = py1 - py0;
  if (pw <= 0 || ph <= 0) return null;

  const cx = (px0 + px1) / 2;
  const cy = (py0 + py1) / 2;

  if (pw / ph < THUMBNAIL_TARGET_ASPECT) {
    const targetW = Math.min(viewport.width, ph * THUMBNAIL_TARGET_ASPECT);
    const x = Math.max(0, Math.min(viewport.width - targetW, cx - targetW / 2));
    return clampRect({ x, y: py0, width: targetW, height: ph }, viewport);
  }

  if (pw / ph > THUMBNAIL_TARGET_ASPECT) {
    const targetH = Math.min(viewport.height, pw / THUMBNAIL_TARGET_ASPECT);
    const y = Math.max(0, Math.min(viewport.height - targetH, cy - targetH / 2));
    return clampRect({ x: px0, y, width: pw, height: targetH }, viewport);
  }

  return clampRect({ x: px0, y: py0, width: pw, height: ph }, viewport);
}

export function computeThumbnailClip(
  type: OpenArtifactTypeId,
  boxes: ReadonlyArray<CaptureBox>,
  viewport: CaptureViewport,
): CaptureBox | null {
  if (boxes.length === 0) return null;
  const x = Math.max(0, Math.min(...boxes.map((box) => box.x)));
  const y = Math.max(0, Math.min(...boxes.map((box) => box.y)));
  const right = Math.min(viewport.width, Math.max(...boxes.map((box) => box.x + box.width)));
  const bottom = Math.min(viewport.height, Math.max(...boxes.map((box) => box.y + box.height)));
  if (right <= x || bottom <= y) return null;

  const union: CaptureBox = { x, y, width: right - x, height: bottom - y };
  if (type === "design") {
    return frameDesignCanvas(union, boxes.length, viewport);
  }
  if (type === "sheets") {
    return clampRect(
      {
        x: union.x,
        y: union.y,
        width: Math.min(SHEETS_MAX_WIDTH, union.width),
        height: Math.min(SHEETS_MAX_HEIGHT, union.height),
      },
      viewport,
    );
  }
  return clampRect(union, viewport);
}

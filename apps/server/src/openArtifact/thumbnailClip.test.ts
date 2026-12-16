/**
 * [INPUT]: Representative bounding boxes for single covers, multi-board designs, mobile screens, and sheets.
 * [OUTPUT]: Unit tests for Figma-style 16:10 thumbnail clip calculation.
 * [POS]: Verifies pure capture geometry without launching headless Chromium.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  computeThumbnailClip,
  THUMBNAIL_TARGET_ASPECT,
  type CaptureViewport,
} from "./thumbnailClip.ts";

const VIEWPORT: CaptureViewport = { width: 1280, height: 800 };

it("keeps a single landscape design cover tightly cropped", () => {
  const clip = computeThumbnailClip(
    "design",
    [{ x: 160, y: 160, width: 960, height: 480 }],
    VIEWPORT,
  );
  expect(clip).toEqual({ x: 160, y: 160, width: 960, height: 480 });
});

it("frames a multi-board design canvas with neutral breathing room at 16:10", () => {
  const clip = computeThumbnailClip(
    "design",
    [
      { x: 240, y: 60, width: 380, height: 300 },
      { x: 660, y: 60, width: 380, height: 300 },
      { x: 240, y: 420, width: 380, height: 300 },
      { x: 660, y: 420, width: 380, height: 300 },
    ],
    VIEWPORT,
  );
  expect(clip).not.toBeNull();
  expect(clip!.y).toBeLessThan(60);
  expect(clip!.y + clip!.height).toBeGreaterThan(720);
  expect(clip!.width / clip!.height).toBeCloseTo(THUMBNAIL_TARGET_ASPECT, 1);
  expect(clip!.x).toBeGreaterThanOrEqual(0);
  expect(clip!.x + clip!.width).toBeLessThanOrEqual(VIEWPORT.width);
});

it("frames a single portrait design artboard on a centered 16:10 canvas", () => {
  const clip = computeThumbnailClip(
    "design",
    [{ x: 490, y: 80, width: 300, height: 640 }],
    VIEWPORT,
  );
  expect(clip).not.toBeNull();
  expect(clip!.width / clip!.height).toBeCloseTo(THUMBNAIL_TARGET_ASPECT, 1);
  // Content stays centered inside the widened canvas clip.
  const clipCenter = clip!.x + clip!.width / 2;
  expect(clipCenter).toBeCloseTo(640, 0);
});

it("frames a wide horizontal strip of artboards vertically toward 16:10", () => {
  const clip = computeThumbnailClip(
    "design",
    [
      { x: 100, y: 300, width: 500, height: 200 },
      { x: 680, y: 300, width: 500, height: 200 },
    ],
    VIEWPORT,
  );
  expect(clip).not.toBeNull();
  expect(clip!.width / clip!.height).toBeCloseTo(THUMBNAIL_TARGET_ASPECT, 1);
  expect(clip!.y).toBeLessThan(300);
  expect(clip!.y + clip!.height).toBeGreaterThan(500);
});

it("includes all nine horizontally arranged artboards inside the framed clip", () => {
  const boards = Array.from({ length: 9 }, (_, index) => ({
    x: 70 + index * 127,
    y: 320,
    width: 115,
    height: 153,
  }));
  const clip = computeThumbnailClip("design", boards, VIEWPORT);
  const lastBoard = boards[boards.length - 1]!;
  expect(clip).not.toBeNull();
  expect(clip!.x).toBeLessThanOrEqual(boards[0]!.x);
  expect(clip!.x + clip!.width).toBeGreaterThanOrEqual(lastBoard.x + lastBoard.width);
  expect(clip!.width / clip!.height).toBeCloseTo(THUMBNAIL_TARGET_ASPECT, 1);
});

it("crops sheets at 16:10 (600x375) and returns null for empty or out-of-bounds boxes", () => {
  expect(
    computeThumbnailClip("sheets", [{ x: 40, y: 80, width: 1200, height: 700 }], VIEWPORT),
  ).toEqual({ x: 40, y: 80, width: 600, height: 375 });
  expect(computeThumbnailClip("design", [], VIEWPORT)).toBeNull();
  expect(
    computeThumbnailClip("docs", [{ x: 1400, y: 100, width: 200, height: 200 }], VIEWPORT),
  ).toBeNull();
});

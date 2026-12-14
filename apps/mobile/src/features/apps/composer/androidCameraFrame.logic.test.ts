/**
 * [INPUT]: Synthetic Android sensor photo dimensions, screen sizes, preview aspect ratios, and resize preference flags.
 * [OUTPUT]: Zero-mock unit coverage for Android camera preview cropping and conditional attachment resizing.
 * [POS]: Logic unit tests beside androidCameraFrame.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveAndroidCameraFramePlan } from "./androidCameraFrame.logic";

describe("resolveAndroidCameraFramePlan", () => {
  it("crops to the preview aspect ratio and resizes oversized captures when resizeImages is true", () => {
    expect(
      resolveAndroidCameraFramePlan({
        photoWidth: 3000,
        photoHeight: 4000,
        screenWidth: 1080,
        screenHeight: 2400,
        previewRatio: 0.5,
        resizeImages: true,
      }),
    ).toEqual({
      crop: { originX: 500, originY: 0, width: 2000, height: 4000 },
      resize: { width: 1000, height: 2000 },
    });
  });

  it("keeps full cropped dimensions over 2000px when resizeImages is false", () => {
    expect(
      resolveAndroidCameraFramePlan({
        photoWidth: 3000,
        photoHeight: 4000,
        screenWidth: 1080,
        screenHeight: 2400,
        previewRatio: 0.5,
        resizeImages: false,
      }),
    ).toEqual({
      crop: { originX: 500, originY: 0, width: 2000, height: 4000 },
      resize: null,
    });
  });

  it("inverts the preview ratio when CameraX rotates a landscape photo on a portrait screen", () => {
    expect(
      resolveAndroidCameraFramePlan({
        photoWidth: 4000,
        photoHeight: 3000,
        screenWidth: 1080,
        screenHeight: 2400,
        previewRatio: 0.5,
        resizeImages: false,
      }),
    ).toEqual({
      crop: { originX: 0, originY: 500, width: 4000, height: 2000 },
      resize: null,
    });
  });
});

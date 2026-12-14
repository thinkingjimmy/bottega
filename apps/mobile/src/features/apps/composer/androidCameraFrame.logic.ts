/**
 * [INPUT]: Android sensor photo dimensions, screen dimensions, preview aspect ratio, and the resize image attachments preference.
 * [OUTPUT]: Pure crop rectangle and optional post-crop resize dimensions for Android camera captures.
 * [POS]: Pure logic helper invoked by ComposerCamera.tsx so Android capture framing and resizing are unit-tested without mocks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { fitImageAttachmentSize } from "@t3tools/client-runtime/image-attachment-size";

export interface AndroidCameraFramePlan {
  readonly crop: {
    readonly originX: number;
    readonly originY: number;
    readonly width: number;
    readonly height: number;
  };
  readonly resize: { readonly width: number; readonly height: number } | null;
}

export function resolveAndroidCameraFramePlan(input: {
  readonly photoWidth: number;
  readonly photoHeight: number;
  readonly screenWidth: number;
  readonly screenHeight: number;
  readonly previewRatio: number;
  readonly resizeImages: boolean;
}): AndroidCameraFramePlan {
  // CameraX rotates the photo with the phone even when the display is locked.
  const landscapeScreen = input.screenWidth > input.screenHeight;
  const landscapePhoto = input.photoWidth > input.photoHeight;
  const ratio = landscapePhoto === landscapeScreen ? input.previewRatio : 1 / input.previewRatio;
  const width = Math.min(input.photoWidth, Math.round(input.photoHeight * ratio));
  const height = Math.min(input.photoHeight, Math.round(input.photoWidth / ratio));
  return {
    crop: {
      originX: Math.floor((input.photoWidth - width) / 2),
      originY: Math.floor((input.photoHeight - height) / 2),
      width,
      height,
    },
    resize: input.resizeImages ? fitImageAttachmentSize({ width, height }) : null,
  };
}

/**
 * [INPUT]: Active ThreadDevicePreview list, window width, embedded flag, and selected slot keys.
 * [OUTPUT]: Pure adaptive layout rules for mobile single-screen quick switching vs iPad/foldable fullscreen dual-screen preview.
 * [POS]: Logic module under apps/mobile/src/features/apps/devices for DevicePreviewRouteScreen.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadDevicePreview } from "../../devices/threadDevicePreviews";

/** Minimum fullscreen viewport width (pt) to unlock side-by-side dual device streams on iPad / unfolded foldables. */
export const MOBILE_DUAL_PREVIEW_MIN_WIDTH = 840;

export function canShowMobileDualPreview(input: {
  readonly embedded: boolean;
  readonly windowWidth: number;
  readonly previewCount: number;
}): boolean {
  return (
    !input.embedded && input.windowWidth >= MOBILE_DUAL_PREVIEW_MIN_WIDTH && input.previewCount >= 2
  );
}

export interface MobileDualPreviewPair {
  readonly primary: ThreadDevicePreview | null;
  readonly secondary: ThreadDevicePreview | null;
}

/**
 * Resolves two distinct device previews for wide dual-screen mode, falling back cleanly
 * when devices are added or shut down.
 */
export function resolveMobileDualPreviews(
  previews: ReadonlyArray<ThreadDevicePreview>,
  primaryKey: string | null,
  secondaryKey: string | null,
): MobileDualPreviewPair {
  const primary = previews.find((entry) => entry.key === primaryKey) ?? previews[0] ?? null;
  if (!primary || previews.length < 2) {
    return { primary, secondary: null };
  }
  const secondary =
    previews.find((entry) => entry.key === secondaryKey && entry.key !== primary.key) ??
    previews.find((entry) => entry.key !== primary.key) ??
    null;
  return { primary, secondary };
}

/** Cycles the right-hand dual slot through any remaining open devices on the thread. */
export function nextMobileSecondaryPreviewKey(
  previews: ReadonlyArray<ThreadDevicePreview>,
  primaryKey: string | null,
  currentSecondaryKey: string | null,
): string | null {
  const candidates = previews.filter((entry) => entry.key !== primaryKey);
  if (candidates.length === 0) return null;
  const currentIndex = candidates.findIndex((entry) => entry.key === currentSecondaryKey);
  const next = candidates[(currentIndex + 1) % candidates.length];
  return next?.key ?? null;
}

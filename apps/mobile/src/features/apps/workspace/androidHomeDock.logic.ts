/**
 * [INPUT]: Android API levels, native module capability flags, and workspace navigation tab values.
 * [OUTPUT]: Shared Android dock geometry constants, primary tab guard, and glass tier resolution (AGSL / BlurView / translucent).
 * [POS]: Pure logic shared by AndroidHomeDock, AndroidLiquidGlass, AndroidFrostedGlassCapsule, and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

const ANDROID_HOME_PRIMARY_TABS = ["threads", "pullRequests", "issues", "space"] as const;
export type AndroidHomePrimaryTab = (typeof ANDROID_HOME_PRIMARY_TABS)[number];
export type AndroidHomeDockTab = AndroidHomePrimaryTab | "settings";
export type AndroidGlassTier = "liquid-glass" | "blur" | "translucent";

export function isAndroidHomePrimaryTab(value: unknown): value is AndroidHomePrimaryTab {
  return ANDROID_HOME_PRIMARY_TABS.some((tab) => tab === value);
}

export const ANDROID_HOME_DOCK_HEIGHT = 56;
export const ANDROID_HOME_DOCK_BOTTOM_GAP = 10;
export const ANDROID_HOME_DOCK_CLEARANCE =
  ANDROID_HOME_DOCK_HEIGHT + ANDROID_HOME_DOCK_BOTTOM_GAP + 16;

export const ANDROID_HOME_DOCK_BLUR_MIN_API = 31;

/**
 * Android 13+ (API 33+) runs the native AGSL Liquid Glass RenderNode capsule when the native view
 * is linked in the client binary. Android 12–12L (API 31–32) — or API 33+ dev clients before a
 * native rebuild — automatically falls back to expo-blur's BlurView, and older versions use a
 * crisp translucent surface card.
 */
export function resolveAndroidGlassTier(
  apiLevel: number,
  nativeLiquidGlassAvailable: boolean,
): AndroidGlassTier {
  if (!Number.isFinite(apiLevel)) return "translucent";
  if (apiLevel >= 33 && nativeLiquidGlassAvailable) return "liquid-glass";
  if (apiLevel >= ANDROID_HOME_DOCK_BLUR_MIN_API) return "blur";
  return "translucent";
}

export function supportsAndroidHomeDockLiveBlur(apiLevel: number): boolean {
  return Number.isFinite(apiLevel) && apiLevel >= ANDROID_HOME_DOCK_BLUR_MIN_API;
}

/**
 * Fixed-height capsules (bottom dock pill, compose circle) fill their explicit container via
 * `flex: 1`. Intrinsic content-sized capsules (long-press menus) must omit `flex: 1` so Yoga
 * does not collapse them to a zero flex-basis and clip their rows with `overflow: "hidden"`.
 */
export function resolveAndroidGlassInnerStyle(
  contentSized: boolean,
): { readonly flex: 1 } | { readonly flexShrink: 1 } {
  return contentSized ? { flexShrink: 1 } : { flex: 1 };
}

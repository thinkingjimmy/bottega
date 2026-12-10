/**
 * [INPUT]: Glass backdrop handle, optional opaque surface role, and container props on non-Android platforms.
 * [OUTPUT]: Plain View passthrough so iOS keeps native Liquid Glass untouched.
 * [POS]: Pairs with AndroidBlurTargetView.android.tsx for Android Liquid Glass and live blur backdrops.
 * [PROTOCOL]: Update this header when making changes.
 */

import { View, type ViewProps } from "react-native";

import type { AndroidGlassBackdropHandle } from "./AndroidLiquidGlass";

export type AndroidBlurBackdropSurface = "thread-canvas" | "screen";

export interface AndroidBlurTargetViewProps extends ViewProps {
  readonly backdrop: AndroidGlassBackdropHandle | null;
  readonly surface?: AndroidBlurBackdropSurface;
}

export function AndroidBlurTargetView({
  backdrop: _backdrop,
  surface: _surface,
  ...props
}: AndroidBlurTargetViewProps) {
  return <View {...props} />;
}

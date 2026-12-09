/**
 * [INPUT]: Glass backdrop handle and container view props on Android.
 * [OUTPUT]: AndroidLiquidGlassBackdropHost (AGSL RenderNode on API 33+, BlurTargetView on API 31–32) preserving inner view touch handlers.
 * [POS]: Exposes scrollable Android thread and issue content as a live backdrop for floating controls and composer surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { View } from "react-native";

import type { AndroidBlurTargetViewProps } from "./AndroidBlurTargetView";
import { AndroidLiquidGlassBackdropHost } from "./AndroidLiquidGlass";

export function AndroidBlurTargetView({
  backdrop,
  style,
  children,
  ...props
}: AndroidBlurTargetViewProps) {
  if (!backdrop?.backdropId || !backdrop.blurTargetRef) {
    return (
      <View style={style} {...props}>
        {children}
      </View>
    );
  }
  return (
    <AndroidLiquidGlassBackdropHost
      backdropId={backdrop.backdropId}
      blurTargetRef={backdrop.blurTargetRef}
    >
      <View style={[{ flex: 1 }, style]} {...props}>
        {children}
      </View>
    </AndroidLiquidGlassBackdropHost>
  );
}

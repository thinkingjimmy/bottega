/**
 * [INPUT]: Glass backdrop handle, optional opaque surface role, and container view props on Android.
 * [OUTPUT]: AndroidLiquidGlassBackdropHost (AGSL RenderNode on API 33+, BlurTargetView on API 31–32) preserving inner view touch handlers and filling transparent backdrop regions with the active theme surface.
 * [POS]: Exposes scrollable Android thread, draft, and issue content as a live backdrop for floating controls and composer surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { View } from "react-native";

import { cn } from "../../../lib/cn";
import type {
  AndroidBlurBackdropSurface,
  AndroidBlurTargetViewProps,
} from "./AndroidBlurTargetView";
import { AndroidLiquidGlassBackdropHost } from "./AndroidLiquidGlass";

const BACKDROP_SURFACE_CLASS: Record<AndroidBlurBackdropSurface, string> = {
  "thread-canvas": "bg-thread-canvas",
  screen: "bg-screen",
};

export function AndroidBlurTargetView({
  backdrop,
  surface,
  className,
  style,
  children,
  ...props
}: AndroidBlurTargetViewProps) {
  if (!backdrop?.backdropId || !backdrop.blurTargetRef) {
    return (
      <View className={className} style={style} {...props}>
        {children}
      </View>
    );
  }
  return (
    <AndroidLiquidGlassBackdropHost
      backdropId={backdrop.backdropId}
      blurTargetRef={backdrop.blurTargetRef}
    >
      <View
        className={cn(surface ? BACKDROP_SURFACE_CLASS[surface] : undefined, className)}
        style={[{ flex: 1 }, style]}
        {...props}
      >
        {children}
      </View>
    </AndroidLiquidGlassBackdropHost>
  );
}

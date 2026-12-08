/**
 * [INPUT]: Blur target view props and ref hook on Android.
 * [OUTPUT]: BlurTargetView wrapper on Android 12+ (API 31+) and ref hook for sibling frosted-glass surfaces.
 * [POS]: Exposes scrollable Android content as a live BlurTargetView for AndroidFrostedGlassCapsule overlays.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlurTargetView } from "expo-blur";
import { useRef, type ComponentRef } from "react";
import { Platform, View } from "react-native";

import { supportsAndroidHomeDockLiveBlur } from "./androidHomeDock.logic";
import type { AndroidBlurTargetRef } from "./AndroidFrostedGlassCapsule";
import type { AndroidBlurTargetViewProps } from "./AndroidBlurTargetView";

export function useAndroidBlurTargetRef(): AndroidBlurTargetRef | null {
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  return supportsAndroidHomeDockLiveBlur(Number(Platform.Version)) ? blurTargetRef : null;
}

export function AndroidBlurTargetView({ blurTargetRef, ...props }: AndroidBlurTargetViewProps) {
  if (!supportsAndroidHomeDockLiveBlur(Number(Platform.Version)) || blurTargetRef === null) {
    return <View {...props} />;
  }
  return <BlurTargetView ref={blurTargetRef} {...props} />;
}

/**
 * [INPUT]: App content and OverlayPortalHost overlay sibling on Android.
 * [OUTPUT]: BlurTargetView host on Android 12+ (API 31+) and blur-target context for overlay surfaces.
 * [POS]: Mirrors AndroidHomeDock's BlurTargetView pattern so OverlayPortal glass renders live blur on Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlurTargetView } from "expo-blur";
import { createContext, use, useRef, type ComponentRef } from "react";
import { Platform, type View } from "react-native";

import { supportsAndroidHomeDockLiveBlur } from "./androidHomeDock.logic";
import type { AndroidOverlayBlurHostProps, OverlayBlurTargetRef } from "./AndroidOverlayBlurHost";

const AndroidOverlayBlurTargetContext = createContext<OverlayBlurTargetRef | null>(null);

export function AndroidOverlayBlurHost(props: AndroidOverlayBlurHostProps) {
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  if (!supportsAndroidHomeDockLiveBlur(Number(Platform.Version))) {
    return (
      <>
        {props.children}
        {props.overlay}
      </>
    );
  }
  return (
    <AndroidOverlayBlurTargetContext value={blurTargetRef}>
      <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
        {props.children}
      </BlurTargetView>
      {props.overlay}
    </AndroidOverlayBlurTargetContext>
  );
}

export function useAndroidOverlayBlurTarget(): OverlayBlurTargetRef | null {
  return use(AndroidOverlayBlurTargetContext);
}

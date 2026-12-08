/**
 * [INPUT]: App content and OverlayPortalHost overlay sibling on non-Android platforms.
 * [OUTPUT]: Passthrough host and null blur-target hook so iOS keeps native blur/glass untouched.
 * [POS]: Pairs with AndroidOverlayBlurHost.android.tsx for Android 12+ live overlay blur.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use, type ComponentRef, type ReactNode, type RefObject } from "react";
import type { View } from "react-native";

export type OverlayBlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

const EmptyOverlayBlurTargetContext = createContext<OverlayBlurTargetRef | null>(null);

export interface AndroidOverlayBlurHostProps {
  readonly overlay: ReactNode;
  readonly children: ReactNode;
}

export function AndroidOverlayBlurHost(props: AndroidOverlayBlurHostProps) {
  return (
    <>
      {props.children}
      {props.overlay}
    </>
  );
}

export function useAndroidOverlayBlurTarget(): OverlayBlurTargetRef | null {
  return use(EmptyOverlayBlurTargetContext);
}

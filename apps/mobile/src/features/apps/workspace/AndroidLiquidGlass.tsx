/**
 * [INPUT]: Glass capsule props on non-Android platforms.
 * [OUTPUT]: Shared context types and passthrough stubs so iOS/web tests import AndroidLiquidGlass cleanly.
 * [POS]: Pairs with AndroidLiquidGlass.android.tsx for platform-scoped Android Liquid Glass rendering.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ComponentRef, ReactNode, RefObject } from "react";
import { View, type ViewStyle } from "react-native";

export type AndroidGlassBackdropHandle = {
  readonly backdropId: string | null;
  readonly blurTargetRef: RefObject<ComponentRef<typeof View> | null> | null;
};

export interface AndroidLiquidGlassCapsuleProps {
  readonly isDark: boolean;
  readonly backdrop: AndroidGlassBackdropHandle | null;
  readonly radius: number;
  readonly blurRadius?: number;
  readonly refractionStrength?: number;
  readonly contentSized?: boolean;
  readonly style?: ViewStyle;
  readonly children: ReactNode;
}

export function AndroidLiquidGlassBackdropHost(props: {
  readonly backdropId: string;
  readonly blurTargetRef: RefObject<ComponentRef<typeof View> | null>;
  readonly children: ReactNode;
}) {
  return <View style={{ flex: 1 }}>{props.children}</View>;
}

export function AndroidLiquidGlassCapsule(props: AndroidLiquidGlassCapsuleProps) {
  return <View style={props.style}>{props.children}</View>;
}

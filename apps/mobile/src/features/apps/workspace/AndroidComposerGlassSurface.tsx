/**
 * [INPUT]: Composer children, container style, optional tone, and edge-fade surface token on non-Android platforms.
 * [OUTPUT]: Shared prop type, regular composer padding default, iOS edge fade, and no-op Android glass stub.
 * [POS]: Pairs with AndroidComposerGlassSurface.android.tsx for floating Android Liquid Glass composers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";

export interface AndroidComposerGlassSurfaceProps {
  readonly children: ReactNode;
  readonly style: ViewStyle;
  readonly tone?: "warning";
}

export const COMPOSER_REGULAR_PADDING_VERTICAL = 2;

export function AndroidComposerGlassSurface(_props: AndroidComposerGlassSurfaceProps) {
  return null;
}

export function ComposerEdgeFade(_props: { readonly surface: "thread-canvas" | "screen" }) {
  return (
    <View
      pointerEvents="none"
      className="absolute inset-0 bg-linear-to-b from-screen/0 via-screen/60 to-screen/90"
    />
  );
}

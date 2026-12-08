/**
 * [INPUT]: Blur target view props and ref hook on non-Android platforms.
 * [OUTPUT]: Plain View passthrough and null ref hook so iOS keeps native Liquid Glass untouched.
 * [POS]: Pairs with AndroidBlurTargetView.android.tsx for Android 12+ live frosted-glass surfaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use } from "react";
import { View, type ViewProps } from "react-native";

import type { AndroidBlurTargetRef } from "./AndroidFrostedGlassCapsule";

const EmptyBlurTargetContext = createContext<AndroidBlurTargetRef | null>(null);

export interface AndroidBlurTargetViewProps extends ViewProps {
  readonly blurTargetRef: AndroidBlurTargetRef | null;
}

export function useAndroidBlurTargetRef(): AndroidBlurTargetRef | null {
  return use(EmptyBlurTargetContext);
}

export function AndroidBlurTargetView({
  blurTargetRef: _blurTargetRef,
  ...props
}: AndroidBlurTargetViewProps) {
  return <View {...props} />;
}

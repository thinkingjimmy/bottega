/**
 * [INPUT]: Theme polarity, backdrop handle, capsule radius, and optional optical tuning props on Android.
 * [OUTPUT]: Native AGSL Liquid Glass capsule on API 33+, BlurView fallback on API 31–32, translucent card below API 31, and screen-scoped backdrop context.
 * [POS]: Shared Android glass container used by AndroidHomeDock, floating thread controls, composer surfaces, and long-press menus.
 * [PROTOCOL]: Update this header when making changes.
 */

import { requireNativeView, requireOptionalNativeModule } from "expo";
import { BlurTargetView } from "expo-blur";
import {
  createContext,
  use,
  useId,
  useMemo,
  useRef,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { Platform, View, type ViewProps, type ViewStyle } from "react-native";

import { AndroidFrostedGlassCapsule } from "./AndroidFrostedGlassCapsule";
import type {
  AndroidGlassBackdropHandle,
  AndroidLiquidGlassCapsuleProps,
} from "./AndroidLiquidGlass";
import { resolveAndroidGlassInnerStyle, resolveAndroidGlassTier } from "./androidHomeDock.logic";

export const AndroidGlassBackdropContext = createContext<AndroidGlassBackdropHandle | null>(null);

export function useAndroidGlassBackdrop(): AndroidGlassBackdropHandle | null {
  return use(AndroidGlassBackdropContext);
}

export function useAndroidGlassBackdropHandle(): AndroidGlassBackdropHandle {
  const backdropId = useId();
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  return useMemo<AndroidGlassBackdropHandle>(() => ({ backdropId, blurTargetRef }), [backdropId]);
}

interface NativeLiquidGlassControlsModule {
  readonly supportsLiquidGlass?: boolean;
}

type NativeLiquidGlassBackdropProps = ViewProps & {
  backdropId: string;
};

type NativeLiquidGlassProps = ViewProps & {
  backdropId: string;
  cornerRadius: number;
  dark: boolean;
  blurRadius: number;
  refractionStrength: number;
};

const nativeControlsModule =
  requireOptionalNativeModule<NativeLiquidGlassControlsModule>("T3NativeControls");

const NATIVE_LIQUID_GLASS_AVAILABLE = nativeControlsModule?.supportsLiquidGlass === true;

const NativeLiquidGlassBackdrop = NATIVE_LIQUID_GLASS_AVAILABLE
  ? requireNativeView<NativeLiquidGlassBackdropProps>("T3NativeControls", "LiquidGlassBackdrop")
  : null;

const NativeLiquidGlass = NATIVE_LIQUID_GLASS_AVAILABLE
  ? requireNativeView<NativeLiquidGlassProps>("T3NativeControls", "LiquidGlass")
  : null;

const LIGHT_GLASS_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 2, blurRadius: 8, color: "rgba(0, 0, 0, 0.05)" },
    { offsetX: 0, offsetY: 8, blurRadius: 24, color: "rgba(0, 0, 0, 0.09)" },
  ],
} satisfies ViewStyle;

const DARK_GLASS_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 4, blurRadius: 14, color: "rgba(0, 0, 0, 0.36)" },
    { offsetX: 0, offsetY: 10, blurRadius: 26, color: "rgba(0, 0, 0, 0.26)" },
  ],
} satisfies ViewStyle;

export function getAndroidGlassTier() {
  const apiLevel = Number(Platform.Version);
  return resolveAndroidGlassTier(apiLevel, NATIVE_LIQUID_GLASS_AVAILABLE);
}

export function AndroidLiquidGlassBackdropHost({
  backdropId,
  blurTargetRef,
  children,
}: {
  readonly backdropId: string;
  readonly blurTargetRef: RefObject<ComponentRef<typeof View> | null>;
  readonly children: ReactNode;
}) {
  const tier = getAndroidGlassTier();
  if (tier === "liquid-glass" && NativeLiquidGlassBackdrop) {
    return (
      <NativeLiquidGlassBackdrop backdropId={backdropId} style={{ flex: 1 }}>
        {children}
      </NativeLiquidGlassBackdrop>
    );
  }
  if (tier === "blur") {
    return (
      <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
        {children}
      </BlurTargetView>
    );
  }
  return <View style={{ flex: 1 }}>{children}</View>;
}

export function AndroidLiquidGlassCapsule({
  isDark,
  backdrop,
  radius,
  blurRadius,
  refractionStrength,
  contentSized = false,
  pointerEvents,
  style,
  contentStyle,
  children,
}: AndroidLiquidGlassCapsuleProps) {
  const apiLevel = Number(Platform.Version);
  const tier = resolveAndroidGlassTier(apiLevel, NATIVE_LIQUID_GLASS_AVAILABLE);
  const supportsShadow = apiLevel >= 28;
  const shadowStyle = supportsShadow
    ? isDark
      ? DARK_GLASS_SHADOW
      : LIGHT_GLASS_SHADOW
    : undefined;
  const innerLayoutStyle = resolveAndroidGlassInnerStyle(contentSized);
  const outerContentStyle = contentSized ? ({ flexShrink: 1 } satisfies ViewStyle) : undefined;

  const canUseLiquidGlass =
    tier === "liquid-glass" &&
    NativeLiquidGlass !== null &&
    backdrop?.backdropId != null &&
    backdrop.backdropId.length > 0;

  if (canUseLiquidGlass && NativeLiquidGlass && backdrop?.backdropId) {
    return (
      <View
        pointerEvents={pointerEvents}
        style={[{ borderRadius: radius }, outerContentStyle, shadowStyle, style]}
      >
        <NativeLiquidGlass
          backdropId={backdrop.backdropId}
          cornerRadius={radius}
          dark={isDark}
          blurRadius={blurRadius ?? 14}
          refractionStrength={refractionStrength ?? 0.24}
          pointerEvents={pointerEvents}
          style={[innerLayoutStyle, { borderRadius: radius, overflow: "hidden" }, contentStyle]}
        >
          {children}
        </NativeLiquidGlass>
      </View>
    );
  }

  return (
    <AndroidFrostedGlassCapsule
      isDark={isDark}
      blurTarget={tier === "blur" ? (backdrop?.blurTargetRef ?? null) : null}
      radius={radius}
      contentSized={contentSized}
      pointerEvents={pointerEvents}
      style={[outerContentStyle, style]}
      contentStyle={contentStyle}
    >
      {children}
    </AndroidFrostedGlassCapsule>
  );
}

export type { AndroidGlassBackdropHandle, AndroidLiquidGlassCapsuleProps };

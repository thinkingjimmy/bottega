/**
 * [INPUT]: Composer children, container style, optional warning tone, theme polarity, and screen backdrop context on Android.
 * [OUTPUT]: Floating AGSL Liquid Glass composer capsule on API 33+, live BlurView on API 31–32, frosted card below API 31, shared regular padding, and SVG bottom edge fade.
 * [POS]: Backs ComposerSurface and composer dock scrims on Android so thread, draft, and issue composers match AndroidHomeDock's floating Liquid Glass.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { themeColorWithAlpha } from "../../../lib/mobileTheme";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import type { AndroidComposerGlassSurfaceProps } from "./AndroidComposerGlassSurface";
import { AndroidLiquidGlassCapsule, useAndroidGlassBackdrop } from "./AndroidLiquidGlass";

const DEFAULT_COMPOSER_RADIUS = 27;

export const COMPOSER_REGULAR_PADDING_VERTICAL = 5;

export function AndroidComposerGlassSurface(props: AndroidComposerGlassSurfaceProps) {
  const { themeAppearance, themeVariables } = useAppearancePreferences();
  const isDark = themeAppearance === "dark";
  const backdrop = useAndroidGlassBackdrop();
  const radius =
    typeof props.style.borderRadius === "number"
      ? props.style.borderRadius
      : DEFAULT_COMPOSER_RADIUS;
  const warningStyle =
    props.tone === "warning"
      ? {
          backgroundColor: themeColorWithAlpha(
            themeVariables["--color-warning"],
            isDark ? 0.52 : 0.62,
          ),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: themeVariables["--color-warning-border"],
        }
      : undefined;

  return (
    <AndroidLiquidGlassCapsule
      isDark={isDark}
      backdrop={backdrop}
      radius={radius}
      blurRadius={16}
      refractionStrength={0.22}
      contentSized
      style={{ width: "100%" }}
    >
      <View collapsable={false} style={[props.style, warningStyle, { borderRadius: radius }]}>
        {props.children}
      </View>
    </AndroidLiquidGlassCapsule>
  );
}

export function ComposerEdgeFade(props: { readonly surface: "thread-canvas" | "screen" }) {
  const gradientId = useId();
  const { themeVariables } = useAppearancePreferences();
  const color =
    themeVariables[props.surface === "thread-canvas" ? "--color-thread-canvas" : "--color-screen"];

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="0.55" stopColor={color} stopOpacity={0.55} />
            <Stop offset="1" stopColor={color} stopOpacity={0.92} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
      </Svg>
    </View>
  );
}

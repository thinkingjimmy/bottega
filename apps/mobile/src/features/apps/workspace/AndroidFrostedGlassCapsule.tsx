/**
 * [INPUT]: Theme scheme, Android live-blur target ref, corner radius, container/content styles, pointerEvents, and children.
 * [OUTPUT]: Shared frosted-glass capsule surface (live BlurView + light glaze + specular rim + layered boxShadow) for Android.
 * [POS]: Keeps AndroidHomeDock, ComposerSendModeRail, and floating thread controls visually identical.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlurView } from "expo-blur";
import type { ComponentRef, ReactNode, RefObject } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";

import {
  resolveAndroidGlassInnerStyle,
  supportsAndroidHomeDockLiveBlur,
} from "./androidHomeDock.logic";

export type AndroidBlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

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

export function AndroidFrostedGlassCapsule(props: {
  readonly isDark: boolean;
  readonly blurTarget: AndroidBlurTargetRef | null;
  readonly radius: number;
  readonly contentSized?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly contentStyle?: StyleProp<ViewStyle>;
  readonly pointerEvents?: ViewProps["pointerEvents"];
  readonly children?: ReactNode;
}) {
  const apiLevel = Number(Platform.Version);
  const supportsShadow = apiLevel >= 28;
  const liveBlur = supportsAndroidHomeDockLiveBlur(apiLevel) && props.blurTarget !== null;
  const shadowStyle = supportsShadow
    ? props.isDark
      ? DARK_GLASS_SHADOW
      : LIGHT_GLASS_SHADOW
    : undefined;
  const outerBorderColor = props.isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.07)";
  const fallbackFill = props.isDark ? "rgba(38, 38, 42, 0.92)" : "rgba(252, 252, 253, 0.92)";
  const liveGlazeFill = props.isDark ? "rgba(24, 24, 28, 0.18)" : "rgba(255, 255, 255, 0.16)";
  const specularRimStyle: ViewStyle = props.isDark
    ? {
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.10)",
        borderTopColor: "rgba(255, 255, 255, 0.26)",
        borderBottomColor: "rgba(255, 255, 255, 0.05)",
      }
    : {
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.72)",
        borderTopColor: "rgba(255, 255, 255, 0.98)",
        borderBottomColor: "rgba(255, 255, 255, 0.42)",
      };

  return (
    <View
      pointerEvents={props.pointerEvents}
      style={[
        {
          borderRadius: props.radius,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: outerBorderColor,
        },
        shadowStyle,
        props.style,
      ]}
    >
      <View
        pointerEvents={props.pointerEvents}
        style={[
          resolveAndroidGlassInnerStyle(Boolean(props.contentSized)),
          {
            borderRadius: props.radius,
            overflow: "hidden",
            backgroundColor: liveBlur ? "transparent" : fallbackFill,
          },
          props.contentStyle,
        ]}
      >
        {liveBlur ? (
          <BlurView
            pointerEvents="none"
            blurTarget={props.blurTarget ?? undefined}
            blurMethod="dimezisBlurViewSdk31Plus"
            intensity={props.isDark ? 62 : 56}
            blurReductionFactor={3}
            tint={props.isDark ? "systemUltraThinMaterialDark" : "default"}
            style={[StyleSheet.absoluteFill, { borderRadius: props.radius }]}
          />
        ) : null}
        {liveBlur ? (
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: liveGlazeFill }]}
          />
        ) : null}
        {props.children}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: props.radius }, specularRimStyle]}
        />
      </View>
    </View>
  );
}

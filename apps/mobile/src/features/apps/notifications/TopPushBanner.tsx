/**
 * [INPUT]: Notification content, icon/badge semantics, tap/action callbacks, and dismiss handler.
 * [OUTPUT]: TopPushOverlayHost (window-level iOS / absolute Android top slot) and TopPushBanner.
 * [POS]: Renders Bottega's unified Option D top system push banner and compact shortcut confirmation pill.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  FadeOut,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type EntryAnimationsValues,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import Svg, { Circle } from "react-native-svg";

import { T3Wordmark } from "../../../components/T3Wordmark";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { GlassSurface } from "../../../components/ui/GlassSurface";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { MOBILE_MOTION } from "../../../lib/designTokens";
import { useNativeLayoutMetrics } from "../../../native/native-layout-metrics";

export type TopPushIconKind = "brand" | "git" | "offline" | "host";

export type TopPushBadgeKind =
  | "success"
  | "snoozed"
  | "unpinned"
  | "warning"
  | "danger"
  | "working";

export interface TopPushBannerProps {
  readonly title: string;
  readonly description?: string;
  readonly meta?: string;
  readonly metaTone?: "muted" | "working";
  readonly variant?: "banner" | "compact";
  readonly iconKind?: TopPushIconKind;
  readonly badge?: {
    readonly kind: TopPushBadgeKind;
    readonly text?: string;
  };
  readonly action?: {
    readonly label: string;
    readonly onPress: () => void;
  };
  readonly onPress?: () => void;
  readonly onDismiss?: () => void;
  readonly testID?: string;
}

const ENTER_TIMING = {
  duration: MOBILE_MOTION.enter,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.System,
} as const;

const DISMISS_TIMING = {
  duration: 160,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.System,
} as const;

const EXITING = FadeOut.duration(MOBILE_MOTION.exit).reduceMotion(ReduceMotion.System);
const BANNER_RADIUS = 24;
const COMPACT_RADIUS = 999;
const MAX_BANNER_WIDTH = 460;

/**
 * Mounts a single top-edge notification slot above UIKit's native navigation bar on iOS via
 * FullWindowOverlay (with its own GestureHandlerRootView so swipe-up works) and as a top overlay
 * on Android. Only mount when a banner is actually visible.
 */
export function TopPushOverlayHost(props: { readonly children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const rootMetrics = useNativeLayoutMetrics();
  const top = (Platform.OS === "ios" ? (rootMetrics?.safeArea.top ?? insets.top) : insets.top) + 8;

  const content = (
    <View
      pointerEvents="box-none"
      collapsable={false}
      style={[
        styles.hostContainer,
        {
          top,
          paddingLeft: Math.max(10, insets.left + 10),
          paddingRight: Math.max(10, insets.right + 10),
        },
      ]}
    >
      <View pointerEvents="box-none" collapsable={false} style={styles.hostInner}>
        {props.children}
      </View>
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
        <GestureHandlerRootView
          collapsable={false}
          pointerEvents="box-none"
          style={[StyleSheet.absoluteFill, { zIndex: 100 }]}
        >
          {content}
        </GestureHandlerRootView>
      </FullWindowOverlay>
    );
  }

  return content;
}

function WorkingSpinnerGlyph() {
  const rotation = useSharedValue(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the continuous badge spinner and stops on unmount
  useEffect(() => {
    rotation.set(
      withRepeat(
        withTiming(360, {
          duration: 1000,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        -1,
      ),
    );
    return () => cancelAnimation(rotation);
  }, [rotation]);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));
  return (
    <Animated.View style={animatedStyle}>
      <Svg width={10} height={10} viewBox="0 0 24 24" fill="none">
        <Circle
          cx={12}
          cy={12}
          r={8}
          stroke="#ffffff"
          strokeWidth={3.2}
          strokeDasharray="16 10"
          strokeLinecap="round"
        />
      </Svg>
    </Animated.View>
  );
}

function LeadingIconTile(props: {
  readonly iconKind: TopPushIconKind;
  readonly badge?: TopPushBannerProps["badge"];
  readonly isDark: boolean;
}) {
  const neutralTileBg = props.isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(10, 10, 10, 0.06)";
  const badgeRingColor = props.isDark ? "#262629" : "#f8f8fa";

  const badgeBg = (() => {
    switch (props.badge?.kind) {
      case "success":
        return props.isDark ? "#34d399" : "#007a55";
      case "snoozed":
      case "unpinned":
        return "#525257";
      case "warning":
        return props.isDark ? "#ffb900" : "#bb4d00";
      case "danger":
        return props.isDark ? "#ff6467" : "#c10007";
      case "working":
        return props.isDark ? "#38bdf8" : "#0369a1";
      default:
        return null;
    }
  })();

  const isBrandBacked = props.iconKind === "brand" || props.iconKind === "git";

  return (
    <View style={styles.iconWrapper}>
      <View
        style={[styles.iconTile, { backgroundColor: isBrandBacked ? "#131c2b" : neutralTileBg }]}
      >
        {props.iconKind === "brand" ? (
          <T3Wordmark height={20} color="#ffffff" />
        ) : props.iconKind === "git" ? (
          <SymbolView name="arrow.triangle.branch" size={18} tintColor="#ffffff" />
        ) : props.iconKind === "offline" ? (
          <SymbolView
            name="wifi.slash"
            size={18}
            tintColorClassName="accent-foreground"
            type="monochrome"
          />
        ) : (
          <SymbolView
            name="desktopcomputer"
            size={18}
            tintColorClassName="accent-foreground"
            type="monochrome"
          />
        )}
      </View>

      {props.badge && badgeBg ? (
        <View
          style={[styles.cornerBadge, { backgroundColor: badgeBg, borderColor: badgeRingColor }]}
        >
          {props.badge.text ? (
            <AppText allowFontScaling={false} style={styles.cornerBadgeText} numberOfLines={1}>
              {props.badge.text}
            </AppText>
          ) : props.badge.kind === "success" ? (
            <SymbolView name="checkmark" size={9} weight="bold" tintColor="#ffffff" />
          ) : props.badge.kind === "snoozed" ? (
            <SymbolView name="clock" size={9} tintColor="#ffffff" />
          ) : props.badge.kind === "unpinned" ? (
            <SymbolView name="pin.slash" size={9} tintColor="#ffffff" />
          ) : props.badge.kind === "danger" ? (
            <SymbolView name="xmark" size={9} weight="bold" tintColor="#ffffff" />
          ) : props.badge.kind === "working" ? (
            <WorkingSpinnerGlyph />
          ) : (
            <AppText allowFontScaling={false} style={styles.cornerBadgeText}>
              !
            </AppText>
          )}
        </View>
      ) : null}
    </View>
  );
}

function BannerSurface(props: TopPushBannerProps & { readonly glassReady: boolean }) {
  const { colorScheme } = useControlTheme();
  const isDark = colorScheme === "dark";
  const compact = props.variant === "compact";
  const borderRadius = compact ? COMPACT_RADIUS : BANNER_RADIUS;

  const actionBg = isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(10, 10, 10, 0.07)";
  const grabberColor = isDark ? "rgba(255, 255, 255, 0.24)" : "rgba(10, 10, 10, 0.18)";
  const fallbackBg = isDark ? "rgba(38, 38, 41, 0.94)" : "rgba(248, 248, 250, 0.96)";
  const borderColor = isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(10, 10, 10, 0.08)";
  const doneTintBg = isDark ? "rgba(52, 211, 153, 0.18)" : "rgba(0, 122, 85, 0.12)";
  const doneColor = isDark ? "#34d399" : "#007a55";
  const workingColor = isDark ? "#38bdf8" : "#0369a1";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- announces top push banners to VoiceOver on mount or message change
  useEffect(() => {
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(
        props.description ? `${props.title}. ${props.description}` : props.title,
      );
    }
  }, [props.title, props.description]);

  const shadowWrapperStyle: ViewStyle = {
    borderRadius,
    alignSelf: compact ? "center" : "stretch",
    ...(Platform.OS === "ios"
      ? {
          boxShadow: [
            {
              offsetX: 0,
              offsetY: 10,
              blurRadius: 28,
              color: isDark ? "rgba(0, 0, 0, 0.48)" : "rgba(0, 0, 0, 0.12)",
            },
            {
              offsetX: 0,
              offsetY: 2,
              blurRadius: 6,
              color: isDark ? "rgba(0, 0, 0, 0.30)" : "rgba(0, 0, 0, 0.05)",
            },
          ],
        }
      : { elevation: 8 }),
  };

  if (compact) {
    const compactBody = (
      <View style={styles.compactRow}>
        <View style={[styles.compactBadge, { backgroundColor: doneTintBg }]}>
          <SymbolView name="checkmark" size={12} weight="bold" tintColor={doneColor} />
        </View>
        <AppText textRole="footnote" numberOfLines={1} className="font-t3-semibold text-foreground">
          {props.title}
        </AppText>
      </View>
    );

    return (
      <View style={shadowWrapperStyle} testID={props.testID}>
        <GlassSurface
          key={props.glassReady ? "settled" : "entering"}
          chrome={Platform.OS === "ios" && isDark ? "none" : undefined}
          tintColor={Platform.OS === "ios" ? null : undefined}
          fallbackColor={fallbackBg}
          style={{
            borderRadius: COMPACT_RADIUS,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor,
          }}
        >
          {props.onPress || props.onDismiss ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={props.title}
              onPress={props.onPress ?? props.onDismiss}
              className="active:opacity-75"
            >
              {compactBody}
            </Pressable>
          ) : (
            compactBody
          )}
        </GlassSurface>
      </View>
    );
  }

  const bodyContent = (
    <View style={styles.bodyPressableInner}>
      <LeadingIconTile iconKind={props.iconKind ?? "brand"} badge={props.badge} isDark={isDark} />
      <View className="min-w-0 flex-1 gap-0.5" accessibilityLiveRegion="polite">
        <View className="flex-row items-baseline justify-between gap-2">
          <AppText
            textRole="footnote"
            numberOfLines={1}
            className="shrink font-t3-semibold text-foreground"
          >
            {props.title}
          </AppText>
          {props.meta ? (
            <AppText
              textRole="caption"
              numberOfLines={1}
              className="shrink-0 tabular-nums"
              style={{
                color: props.metaTone === "working" ? workingColor : undefined,
                fontWeight: props.metaTone === "working" ? "600" : "400",
              }}
            >
              {props.meta}
            </AppText>
          ) : null}
        </View>
        {props.description ? (
          <AppText textRole="footnote" numberOfLines={1} className="text-foreground-muted">
            {props.description}
          </AppText>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={shadowWrapperStyle} testID={props.testID}>
      <GlassSurface
        key={props.glassReady ? "settled" : "entering"}
        chrome={Platform.OS === "ios" && isDark ? "none" : undefined}
        tintColor={Platform.OS === "ios" ? null : undefined}
        fallbackColor={fallbackBg}
        style={{
          borderRadius: BANNER_RADIUS,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor,
        }}
      >
        <View style={styles.bannerRow}>
          {props.onPress ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                props.description ? `${props.title}. ${props.description}` : props.title
              }
              onPress={props.onPress}
              className="min-w-0 flex-1 active:opacity-75"
            >
              {bodyContent}
            </Pressable>
          ) : (
            <View className="min-w-0 flex-1">{bodyContent}</View>
          )}

          {props.action ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={props.action.label}
              hitSlop={4}
              onPress={props.action.onPress}
              style={styles.actionHitArea}
              className="active:opacity-70"
            >
              <View style={[styles.actionPill, { backgroundColor: actionBg }]}>
                <AppText
                  textRole="footnote"
                  numberOfLines={1}
                  className="font-t3-semibold text-foreground"
                >
                  {props.action.label}
                </AppText>
              </View>
            </Pressable>
          ) : null}
        </View>

        {props.onDismiss ? (
          <View pointerEvents="none" style={styles.grabberTrack}>
            <View style={[styles.grabberPill, { backgroundColor: grabberColor }]} />
          </View>
        ) : null}
      </GlassSurface>
    </View>
  );
}

export function TopPushBanner(props: TopPushBannerProps) {
  const gt = useGT();
  const [glassReady, setGlassReady] = useState(Platform.OS !== "ios");
  const finishEntering = useCallback(() => setGlassReady(true), []);
  const { onDismiss } = props;
  const translationY = useSharedValue(0);
  const bannerHeight = useSharedValue(68);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels swipe-up translation on unmount
  useLayoutEffect(
    () => () => {
      cancelAnimation(translationY);
    },
    [translationY],
  );

  const entering = (values: EntryAnimationsValues) => {
    "worklet";
    return {
      initialValues: { originY: values.targetOriginY - values.targetHeight - 20 },
      animations: { originY: withTiming(values.targetOriginY, ENTER_TIMING) },
      callback: (finished: boolean) => {
        if (finished) runOnJS(finishEntering)();
      },
    };
  };

  const gesture = usePanGesture({
    enabled: onDismiss !== undefined,
    activeOffsetY: [-8, 8],
    failOffsetX: [-18, 18],
    onUpdate: (event) => {
      if (event.translationY <= 0) {
        translationY.set(event.translationY);
      } else {
        translationY.set(Math.min(18, event.translationY * 0.25));
      }
    },
    onDeactivate: (event) => {
      if (
        onDismiss !== undefined &&
        !event.canceled &&
        (event.translationY < -24 || (event.velocityY < -420 && event.translationY < 0))
      ) {
        translationY.set(
          withTiming(-(bannerHeight.value + 32), DISMISS_TIMING, (finished) => {
            if (finished) runOnJS(onDismiss)();
          }),
        );
      } else {
        translationY.set(withTiming(0, DISMISS_TIMING));
      }
    },
  });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translationY.value }],
  }));

  const inner = (
    <Animated.View
      collapsable={false}
      entering={entering}
      style={animatedStyle}
      onLayout={(event) => {
        bannerHeight.set(event.nativeEvent.layout.height);
      }}
    >
      {Platform.OS === "android" && onDismiss ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          accessibilityLabel={props.title}
          accessibilityActions={[{ name: "dismiss", label: gt`Dismiss message` }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === "dismiss") onDismiss();
          }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <BannerSurface {...props} glassReady={glassReady} />
    </Animated.View>
  );

  return (
    <Animated.View
      pointerEvents="box-none"
      exiting={EXITING}
      onAccessibilityEscape={onDismiss}
      style={styles.outerWrap}
    >
      {onDismiss ? <GestureDetector gesture={gesture}>{inner}</GestureDetector> : inner}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hostContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 100,
    alignItems: "center",
  },
  hostInner: {
    width: "100%",
    maxWidth: MAX_BANNER_WIDTH,
  },
  outerWrap: {
    width: "100%",
  },
  bannerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 11,
    paddingBottom: 14,
    paddingLeft: 13,
    paddingRight: 11,
  },
  bodyPressableInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 40,
  },
  iconWrapper: {
    position: "relative",
    width: 38,
    height: 38,
    flexShrink: 0,
  },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  cornerBadge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 17,
    height: 17,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  cornerBadgeText: {
    fontSize: 10,
    lineHeight: 11,
    fontWeight: "700",
    color: "#ffffff",
  },
  actionHitArea: {
    minHeight: 44,
    justifyContent: "center",
    flexShrink: 0,
  },
  actionPill: {
    height: 32,
    paddingHorizontal: 13,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  grabberTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 5,
    alignItems: "center",
  },
  grabberPill: {
    width: 34,
    height: 3.5,
    borderRadius: 999,
  },
  compactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minHeight: 46,
    paddingLeft: 11,
    paddingRight: 16,
  },
  compactBadge: {
    width: 26,
    height: 26,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
});

/**
 * [INPUT]: Thread screen outlet children, registered ThreadSwipeBackTriageDescriptor, safe-area insets, and appearance theme.
 * [OUTPUT]: Android compact-phone horizontal swipe-back container with tight bottom-trailing radial Liquid Glass icon orbs and animated Style C inward pill morph.
 * [POS]: Brings the shared swipe-back radial triage gesture to Android phones inside ThreadScreenHost without touching inherited navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Haptics from "expo-haptics";
import {
  useCallback,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
} from "react";
import { I18nManager, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import {
  AndroidLiquidGlassBackdropHost,
  AndroidLiquidGlassCapsule,
  type AndroidGlassBackdropHandle,
} from "./AndroidLiquidGlass";
import {
  computeSwipeBackOrbLayout,
  evaluateSwipeBackTriage,
  SWIPE_BACK_ORB_ARMED_HEIGHT,
  SWIPE_BACK_ORB_SIZE,
  type SwipeBackOrbPoint,
  type SwipeBackTriageSlot,
} from "./threadSwipeBackTriage.logic";
import {
  createThreadSwipeBackTriageStore,
  ThreadSwipeBackTriageContext,
  type ThreadSwipeBackTriageDescriptor,
} from "./ThreadSwipeBackTriageContext";

const PILL_SPRING = {
  damping: 22,
  stiffness: 340,
  mass: 0.7,
  reduceMotion: ReduceMotion.System,
};

const MORPH_SPRING = {
  damping: 20,
  stiffness: 320,
  mass: 0.72,
  reduceMotion: ReduceMotion.System,
};

const LABEL_LEADING_PAD = 18;
const LABEL_TRAILING_INSET = 48;
const MIN_EXPANDED_WIDTH = 96;
const MAX_EXPANDED_WIDTH = 260;

function AndroidSwipeBackOrb(props: {
  readonly isDark: boolean;
  readonly backdrop: AndroidGlassBackdropHandle;
  readonly center: SwipeBackOrbPoint;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly screenWidth: number;
  readonly reveal: SharedValue<number>;
  readonly armedCode: SharedValue<number>;
  readonly slotCode: 1 | 2;
  readonly symbol: AppSymbolName;
  readonly tone: "snooze" | "settle" | "unsettle" | "unsnooze";
  readonly label: string;
  readonly isRTL: boolean;
  readonly reduceMotion: boolean;
}) {
  const [measuredLabelWidth, setMeasuredLabelWidth] = useState(0);

  const accentBg = props.isDark ? "#fafafa" : "#141416";
  const accentFg = props.isDark ? "#111111" : "#fafafa";
  const idleSky = props.isDark ? "#38bdf8" : "#0284c7";
  const armedSky = props.isDark ? "#0284c7" : "#38bdf8";
  const idleSuccess = props.isDark ? "#00d492" : "#007a55";
  const armedSuccess = props.isDark ? "#007a55" : "#00d492";
  const idleNeutral = props.isDark ? "#e4e4e7" : "#3f3f46";
  const armedNeutral = props.isDark ? "#3f3f46" : "#e4e4e7";

  const idleTint =
    props.tone === "snooze" || props.tone === "unsnooze"
      ? idleSky
      : props.tone === "settle"
        ? idleSuccess
        : idleNeutral;
  const armedTint =
    props.tone === "snooze" || props.tone === "unsnooze"
      ? armedSky
      : props.tone === "settle"
        ? armedSuccess
        : armedNeutral;

  const halfOrb = SWIPE_BACK_ORB_SIZE / 2;
  // Use logical `end` inset (distance from the trailing screen edge in both LTR and RTL) because
  // React Native swaps physical `left`/`right` automatically when I18nManager.isRTL is enabled.
  const trailingInset = props.isRTL
    ? props.center.x - halfOrb
    : props.screenWidth - (props.center.x + halfOrb);
  const maxWidth = Math.min(
    MAX_EXPANDED_WIDTH,
    Math.max(MIN_EXPANDED_WIDTH, props.screenWidth - trailingInset - 16),
  );
  const estimatedTextWidth = measuredLabelWidth > 0 ? measuredLabelWidth : props.label.length * 10;
  const expandedWidth = Math.min(
    maxWidth,
    Math.max(MIN_EXPANDED_WIDTH, estimatedTextWidth + LABEL_LEADING_PAD + LABEL_TRAILING_INSET + 4),
  );
  const labelSlotWidth = Math.max(1, expandedWidth - LABEL_LEADING_PAD - LABEL_TRAILING_INSET);

  const offsetX = props.center.x - props.pivotX;
  const offsetY = props.center.y - props.pivotY;
  const slotCode = props.slotCode;
  const isSnooze = props.tone === "snooze";
  const reduceMotion = props.reduceMotion;

  const armedProgress = useDerivedValue(() => {
    const target = props.armedCode.value === slotCode ? 1 : 0;
    return reduceMotion ? target : withSpring(target, MORPH_SPRING);
  });

  const dimProgress = useDerivedValue(() => {
    const code = props.armedCode.value;
    const target = code !== 0 && code !== slotCode ? 1 : 0;
    return reduceMotion ? target : withSpring(target, MORPH_SPRING);
  });

  const orbMotionStyle = useAnimatedStyle(() => {
    const armed = Math.max(0, Math.min(1, armedProgress.value));
    const dim = Math.max(0, Math.min(1, dimProgress.value));
    const r = Math.max(props.reveal.value, armed);
    const progress = 1 - r;
    const tx = reduceMotion ? 0 : -offsetX * 0.45 * progress;
    const ty = reduceMotion ? 0 : -offsetY * 0.45 * progress;
    const scale = reduceMotion ? 1 : (0.58 + 0.42 * r) * (1 - 0.16 * dim);
    return {
      opacity: r * (1 - 0.6 * dim),
      zIndex: armed > 0.1 ? 2 : 1,
      transform: [{ translateX: tx }, { translateY: ty }, { scale }],
    };
  });

  const pillContainerStyle = useAnimatedStyle(() => {
    const raw = armedProgress.value;
    const clamped = Math.max(0, Math.min(1, raw));
    const width = Math.max(
      SWIPE_BACK_ORB_SIZE,
      SWIPE_BACK_ORB_SIZE + (expandedWidth - SWIPE_BACK_ORB_SIZE) * raw,
    );
    const height =
      SWIPE_BACK_ORB_SIZE + (SWIPE_BACK_ORB_ARMED_HEIGHT - SWIPE_BACK_ORB_SIZE) * clamped;
    return {
      width,
      height,
      borderRadius: height / 2,
      elevation: 10 * clamped,
    };
  });

  const glassLayerStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.max(0, Math.min(1, armedProgress.value)),
  }));

  const solidLayerStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, armedProgress.value)),
  }));

  const labelAnimatedStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, armedProgress.value)),
  }));

  const idleIconStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.max(0, Math.min(1, armedProgress.value)),
  }));

  const armedIconStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, armedProgress.value)),
  }));

  const iconMotionStyle = useAnimatedStyle(() => {
    if (reduceMotion) return {};
    const p = Math.max(0, Math.min(1, armedProgress.value));
    const scale = 1 + 0.06 * p;
    return {
      transform: isSnooze ? [{ scale }, { rotate: `${-8 * p}deg` }] : [{ scale }],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.orbAnchor,
        {
          top: props.center.y - SWIPE_BACK_ORB_ARMED_HEIGHT / 2,
          end: trailingInset,
        },
        orbMotionStyle,
      ]}
    >
      {/* Hidden text node measures natural localized label width without clipping to the 56dp idle orb. */}
      <View pointerEvents="none" style={[styles.measureBox, { width: maxWidth }]}>
        <AppText
          numberOfLines={1}
          accessibilityElementsHidden
          importantForAccessibility="no"
          onLayout={(event) => {
            const measured = Math.ceil(event.nativeEvent.layout.width);
            if (measured > 0 && measured !== measuredLabelWidth) {
              setMeasuredLabelWidth(measured);
            }
          }}
          style={styles.hiddenLabelMeasure}
        >
          {props.label}
        </AppText>
      </View>

      <Animated.View style={[styles.morphShell, pillContainerStyle]}>
        <Animated.View style={[styles.glassOrbSlot, glassLayerStyle]}>
          <AndroidLiquidGlassCapsule
            isDark={props.isDark}
            backdrop={props.backdrop}
            radius={halfOrb}
            style={styles.orbCapsule}
            contentStyle={styles.orbCapsuleContent}
          >
            <View />
          </AndroidLiquidGlassCapsule>
        </Animated.View>

        <Animated.View
          style={[styles.solidFillLayer, { backgroundColor: accentBg }, solidLayerStyle]}
        />

        <Animated.View style={[styles.labelSlot, { width: labelSlotWidth }, labelAnimatedStyle]}>
          <AppText numberOfLines={1} style={[styles.armedLabel, { color: accentFg }]}>
            {props.label}
          </AppText>
        </Animated.View>

        <Animated.View style={[styles.iconSlot, iconMotionStyle]}>
          <Animated.View style={[styles.iconOverlay, idleIconStyle]}>
            <SymbolView name={props.symbol} size={22} tintColor={idleTint} type="monochrome" />
          </Animated.View>
          <Animated.View style={[styles.iconOverlay, armedIconStyle]}>
            <SymbolView name={props.symbol} size={22} tintColor={armedTint} type="monochrome" />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

export function AndroidThreadSwipeBackTriageHost(props: { readonly children: ReactNode }) {
  const [store] = useState(createThreadSwipeBackTriageStore);
  const descriptor = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { themeAppearance } = useAppearancePreferences();
  const reduceMotion = useReduceMotionEnabled();
  const isDark = themeAppearance === "dark";
  const isRTL = I18nManager.isRTL;
  const backdropId = useId();
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const backdrop: AndroidGlassBackdropHandle = { backdropId, blurTargetRef };

  const [overlayMounted, setOverlayMounted] = useState(false);

  const translateX = useSharedValue(0);
  const reveal = useSharedValue(0);
  const gestureActive = useSharedValue(false);
  const startY = useSharedValue(0);
  const armedCode = useSharedValue(0); // 0 = none, 1 = snooze, 2 = primary

  const enabled =
    descriptor !== null &&
    descriptor.enabled &&
    (descriptor.snoozeEnabled || descriptor.primaryEnabled);
  const hasSnooze = descriptor?.snoozeEnabled ?? false;
  const hasPrimary = descriptor?.primaryEnabled ?? false;
  const safeBottom = insets.bottom;
  const edgeWidth = Math.max(1, Math.round(width * 0.55));
  const orbLayout = computeSwipeBackOrbLayout({
    width,
    height,
    safeBottom,
    isRTL,
    hasSnooze,
    hasPrimary,
  });

  const mountOverlayJs = useCallback(() => {
    setOverlayMounted(true);
  }, []);

  const triggerArmedHapticJs = useCallback((nextCode: number, prevCode: number) => {
    if (nextCode === prevCode) return;
    if (nextCode !== 0 && prevCode !== 0) {
      void Haptics.selectionAsync().catch(() => undefined);
    } else if (nextCode !== 0) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    } else {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    }
  }, []);

  const handleReleaseJs = useCallback(
    (code: number, shouldNormalBack: boolean) => {
      setOverlayMounted(false);
      const current: ThreadSwipeBackTriageDescriptor | null = store.getSnapshot();
      if (!current) return;
      if (code === 1) {
        void Haptics.selectionAsync().catch(() => undefined);
        current.onCommit({ action: "snooze", popped: false });
        return;
      }
      if (code === 2) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
        current.onCommit({ action: "primary", popped: false });
        return;
      }
      if (shouldNormalBack) {
        current.onNormalBack();
      }
    },
    [store],
  );

  const panGesture = usePanGesture({
    enabled,
    // Restrict recognition to the leading 55% before activation so trailing horizontal scrollers stay free.
    hitSlop: isRTL ? { right: 0, width: edgeWidth } : { left: 0, width: edgeWidth },
    activeOffsetX: isRTL ? -18 : 18,
    failOffsetY: [-14, 14],
    onBegin: (event) => {
      "worklet";
      startY.set(event.absoluteY);
      armedCode.set(0);
    },
    onActivate: () => {
      "worklet";
      gestureActive.set(true);
      armedCode.set(0);
      runOnJS(mountOverlayJs)();
    },
    onUpdate: (event) => {
      "worklet";
      const dx = Math.max(0, isRTL ? -event.translationX : event.translationX);
      const prevCode = armedCode.value;
      const previousArmed: SwipeBackTriageSlot | null =
        prevCode === 1 ? "snooze" : prevCode === 2 ? "primary" : null;

      const evaluated = evaluateSwipeBackTriage({
        x: event.absoluteX,
        y: event.absoluteY,
        startY: startY.value,
        dx,
        width,
        height,
        safeBottom,
        isRTL,
        hasSnooze,
        hasPrimary,
        previousArmed,
      });

      reveal.set(evaluated.reveal);
      const nextCode = evaluated.armed === "snooze" ? 1 : evaluated.armed === "primary" ? 2 : 0;
      const cappedTx = nextCode !== 0 ? Math.min(dx, width * 0.34) : Math.min(dx, width * 0.85);
      translateX.set(isRTL ? -cappedTx : cappedTx);

      if (nextCode !== prevCode) {
        armedCode.set(nextCode);
        runOnJS(triggerArmedHapticJs)(nextCode, prevCode);
      }
    },
    onDeactivate: (event) => {
      "worklet";
      if (!gestureActive.value) return;
      gestureActive.set(false);
      const completed = !event.canceled;
      const finalCode = completed ? armedCode.value : 0;
      const dx = Math.max(0, isRTL ? -event.translationX : event.translationX);
      const vx = isRTL ? -event.velocityX : event.velocityX;
      const shouldNormalBack =
        completed && finalCode === 0 && (dx > width * 0.32 || (dx > 52 && vx > 550));

      armedCode.set(0);
      reveal.set(
        withTiming(0, {
          duration: 160,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      );
      translateX.set(withSpring(0, PILL_SPRING));
      runOnJS(handleReleaseJs)(finalCode, shouldNormalBack);
    },
    onFinalize: () => {
      "worklet";
      if (!gestureActive.value) return;
      gestureActive.set(false);
      armedCode.set(0);
      reveal.set(
        withTiming(0, {
          duration: 160,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      );
      translateX.set(withSpring(0, PILL_SPRING));
      runOnJS(handleReleaseJs)(0, false);
    },
  });

  const contentAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reduceMotion ? 0 : translateX.value }],
  }));

  return (
    <ThreadSwipeBackTriageContext.Provider value={store}>
      <GestureDetector gesture={panGesture}>
        <View style={styles.root}>
          <AndroidLiquidGlassBackdropHost backdropId={backdropId} blurTargetRef={blurTargetRef}>
            <Animated.View style={[styles.root, contentAnimatedStyle]}>
              {props.children}
            </Animated.View>
          </AndroidLiquidGlassBackdropHost>
          {overlayMounted && descriptor ? (
            <View pointerEvents="none" style={styles.overlayLayer}>
              {orbLayout.snooze !== null ? (
                <AndroidSwipeBackOrb
                  isDark={isDark}
                  backdrop={backdrop}
                  center={orbLayout.snooze}
                  pivotX={orbLayout.pivotX}
                  pivotY={orbLayout.pivotY}
                  screenWidth={width}
                  reveal={reveal}
                  armedCode={armedCode}
                  slotCode={1}
                  symbol="clock"
                  tone="snooze"
                  label={descriptor.snoozeLabel}
                  isRTL={isRTL}
                  reduceMotion={reduceMotion}
                />
              ) : null}
              {orbLayout.primary !== null ? (
                <AndroidSwipeBackOrb
                  isDark={isDark}
                  backdrop={backdrop}
                  center={orbLayout.primary}
                  pivotX={orbLayout.pivotX}
                  pivotY={orbLayout.pivotY}
                  screenWidth={width}
                  reveal={reveal}
                  armedCode={armedCode}
                  slotCode={2}
                  symbol={descriptor.primarySymbol}
                  tone={descriptor.primaryTone}
                  label={descriptor.primaryLabel}
                  isRTL={isRTL}
                  reduceMotion={reduceMotion}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      </GestureDetector>
    </ThreadSwipeBackTriageContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlayLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
  },
  orbAnchor: {
    position: "absolute",
    height: SWIPE_BACK_ORB_ARMED_HEIGHT,
    justifyContent: "center",
    alignItems: "flex-end",
  },
  measureBox: {
    position: "absolute",
    opacity: 0,
    alignItems: "flex-start",
  },
  hiddenLabelMeasure: {
    fontSize: 15,
    fontWeight: "600",
  },
  morphShell: {
    overflow: "hidden",
    justifyContent: "center",
  },
  glassOrbSlot: {
    position: "absolute",
    end: 0,
    top: 0,
    bottom: 0,
    width: SWIPE_BACK_ORB_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  orbCapsule: {
    width: SWIPE_BACK_ORB_SIZE,
    height: SWIPE_BACK_ORB_SIZE,
  },
  orbCapsuleContent: {
    width: SWIPE_BACK_ORB_SIZE,
    height: SWIPE_BACK_ORB_SIZE,
  },
  solidFillLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  labelSlot: {
    position: "absolute",
    end: LABEL_TRAILING_INSET,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "flex-end",
  },
  armedLabel: {
    fontSize: 15,
    fontWeight: "600",
  },
  iconSlot: {
    position: "absolute",
    end: 0,
    top: 0,
    bottom: 0,
    width: SWIPE_BACK_ORB_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  iconOverlay: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
});

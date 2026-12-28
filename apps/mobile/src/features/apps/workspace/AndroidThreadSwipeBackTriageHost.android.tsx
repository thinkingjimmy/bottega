/**
 * [INPUT]: Thread screen outlet children, registered ThreadSwipeBackTriageDescriptor, safe-area insets, and appearance theme.
 * [OUTPUT]: Android compact-phone horizontal swipe-back container with bottom-trailing Liquid Glass Snooze / Settle stacked pills.
 * [POS]: Brings the shared swipe-back triage gesture to Android phones inside ThreadScreenHost without touching inherited navigation.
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
  useSharedValue,
  withSpring,
  withTiming,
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
  evaluateSwipeBackTriage,
  SWIPE_BACK_BOTTOM_OFFSET,
  SWIPE_BACK_PILL_GAP,
  SWIPE_BACK_PILL_HEIGHT,
  SWIPE_BACK_TRAILING_OFFSET,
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

function AndroidSwipeBackPill(props: {
  readonly isDark: boolean;
  readonly backdrop: AndroidGlassBackdropHandle;
  readonly maxWidth: number;
  readonly symbol: AppSymbolName;
  readonly tone: "snooze" | "settle" | "unsettle" | "unsnooze";
  readonly idleLabel: string;
  readonly armedLabel: string;
  readonly armed: boolean;
  readonly dimmed: boolean;
  readonly isRTL: boolean;
  readonly reduceMotion: boolean;
}) {
  const accentBg = props.isDark ? "#fafafa" : "#171717";
  const accentFg = props.isDark ? "#111111" : "#fafafa";
  const normalFg = props.isDark ? "#fafafa" : "#0a0a0a";
  const onDarkSurface = props.armed ? !props.isDark : props.isDark;
  const sky = onDarkSurface ? "#38bdf8" : "#0284c7";
  const success = onDarkSurface ? "#00d492" : "#007a55";
  const neutral = onDarkSurface ? "#d9d9d9" : "#404040";
  const semanticTint =
    props.tone === "snooze" || props.tone === "unsnooze"
      ? sky
      : props.tone === "settle"
        ? success
        : neutral;
  const badgeBg =
    props.tone === "snooze" || props.tone === "unsnooze"
      ? onDarkSurface
        ? props.armed
          ? "rgba(56, 189, 248, 0.22)"
          : "rgba(56, 189, 248, 0.18)"
        : props.armed
          ? "rgba(2, 132, 199, 0.14)"
          : "rgba(2, 132, 199, 0.11)"
      : props.tone === "settle"
        ? onDarkSurface
          ? props.armed
            ? "rgba(0, 212, 146, 0.22)"
            : "rgba(0, 212, 146, 0.18)"
          : props.armed
            ? "rgba(0, 122, 85, 0.14)"
            : "rgba(0, 122, 85, 0.11)"
        : onDarkSurface
          ? "rgba(255, 255, 255, 0.14)"
          : "rgba(10, 10, 10, 0.08)";

  const shiftX = props.reduceMotion
    ? 0
    : props.armed
      ? props.isRTL
        ? 6
        : -6
      : props.dimmed
        ? props.isRTL
          ? -2
          : 2
        : 0;
  const scale = props.reduceMotion ? 1 : props.armed ? 1.06 : props.dimmed ? 0.95 : 1;

  const content = (
    <View style={styles.pillRow}>
      <View style={[styles.iconBadge, { backgroundColor: badgeBg }]}>
        <SymbolView name={props.symbol} size={15} tintColor={semanticTint} type="monochrome" />
      </View>
      <View style={styles.labelSlot}>
        {/* Reserve widest label width so switching idle <-> armed causes zero shift. */}
        <AppText
          numberOfLines={1}
          style={[styles.pillLabel, styles.labelMeasure]}
          accessibilityElementsHidden
        >
          {props.armedLabel.length >= props.idleLabel.length ? props.armedLabel : props.idleLabel}
        </AppText>
        <AppText
          numberOfLines={1}
          style={[
            styles.pillLabel,
            styles.labelOverlay,
            { color: props.armed ? accentFg : normalFg },
          ]}
        >
          {props.armed ? props.armedLabel : props.idleLabel}
        </AppText>
      </View>
    </View>
  );

  return (
    <View
      pointerEvents="none"
      style={{
        opacity: props.dimmed ? 0.56 : 1,
        transform: [{ translateX: shiftX }, { scale }],
      }}
    >
      {props.armed ? (
        <View
          style={[
            styles.armedPill,
            {
              maxWidth: props.maxWidth,
              backgroundColor: accentBg,
              shadowColor: "#000000",
            },
          ]}
        >
          {content}
        </View>
      ) : (
        <AndroidLiquidGlassCapsule
          isDark={props.isDark}
          backdrop={props.backdrop}
          radius={SWIPE_BACK_PILL_HEIGHT / 2}
          style={[styles.pillCapsule, { maxWidth: props.maxWidth }]}
          contentStyle={styles.pillCapsuleContent}
        >
          {content}
        </AndroidLiquidGlassCapsule>
      )}
    </View>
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

  const [armedUi, setArmedUi] = useState<SwipeBackTriageSlot | null>(null);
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
  const maxPillWidth = Math.min(280, Math.max(152, width - SWIPE_BACK_TRAILING_OFFSET * 2 - 48));

  const mountOverlayJs = useCallback(() => {
    setOverlayMounted(true);
    setArmedUi(null);
  }, []);

  const syncArmedJs = useCallback((nextCode: number, prevCode: number) => {
    const nextSlot: SwipeBackTriageSlot | null =
      nextCode === 1 ? "snooze" : nextCode === 2 ? "primary" : null;
    setArmedUi(nextSlot);
    if (nextCode !== prevCode) {
      if (nextCode !== 0 && prevCode !== 0) {
        void Haptics.selectionAsync().catch(() => undefined);
      } else if (nextCode !== 0) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      } else {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
    }
  }, []);

  const handleReleaseJs = useCallback(
    (code: number, shouldNormalBack: boolean) => {
      setArmedUi(null);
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
        runOnJS(syncArmedJs)(nextCode, prevCode);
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

  const overlayAnimatedStyle = useAnimatedStyle(() => {
    const r = reveal.value;
    const shiftX = reduceMotion ? 0 : (1 - r) * (isRTL ? -24 : 24);
    const shiftY = reduceMotion ? 0 : (1 - r) * 18;
    const scale = reduceMotion ? 1 : 0.86 + 0.14 * r;
    return {
      opacity: r,
      transform: [{ translateX: shiftX }, { translateY: shiftY }, { scale }],
    };
  });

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
            <Animated.View
              pointerEvents="none"
              style={[
                styles.overlay,
                {
                  bottom: insets.bottom + SWIPE_BACK_BOTTOM_OFFSET,
                  ...(isRTL
                    ? { left: SWIPE_BACK_TRAILING_OFFSET }
                    : { right: SWIPE_BACK_TRAILING_OFFSET }),
                },
                overlayAnimatedStyle,
              ]}
            >
              {descriptor.snoozeEnabled ? (
                <AndroidSwipeBackPill
                  isDark={isDark}
                  backdrop={backdrop}
                  maxWidth={maxPillWidth}
                  symbol="clock"
                  tone="snooze"
                  idleLabel={descriptor.snoozeLabel}
                  armedLabel={descriptor.snoozeArmedLabel}
                  armed={armedUi === "snooze"}
                  dimmed={armedUi === "primary"}
                  isRTL={isRTL}
                  reduceMotion={reduceMotion}
                />
              ) : null}
              {descriptor.primaryEnabled ? (
                <AndroidSwipeBackPill
                  isDark={isDark}
                  backdrop={backdrop}
                  maxWidth={maxPillWidth}
                  symbol={descriptor.primarySymbol}
                  tone={descriptor.primaryTone}
                  idleLabel={descriptor.primaryLabel}
                  armedLabel={descriptor.primaryArmedLabel}
                  armed={armedUi === "primary"}
                  dimmed={armedUi === "snooze"}
                  isRTL={isRTL}
                  reduceMotion={reduceMotion}
                />
              ) : null}
            </Animated.View>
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
  overlay: {
    position: "absolute",
    alignItems: "flex-end",
    gap: SWIPE_BACK_PILL_GAP,
    zIndex: 50,
  },
  pillCapsule: {
    minWidth: 152,
    height: SWIPE_BACK_PILL_HEIGHT,
  },
  pillCapsuleContent: {
    height: SWIPE_BACK_PILL_HEIGHT,
    justifyContent: "center",
  },
  armedPill: {
    minWidth: 152,
    height: SWIPE_BACK_PILL_HEIGHT,
    borderRadius: SWIPE_BACK_PILL_HEIGHT / 2,
    justifyContent: "center",
    elevation: 10,
  },
  pillRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingLeft: 10,
    paddingRight: 16,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  labelSlot: {
    flexShrink: 1,
    justifyContent: "center",
  },
  pillLabel: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  labelMeasure: {
    opacity: 0,
  },
  labelOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
  },
});

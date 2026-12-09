/**
 * [INPUT]: Numeric bounds, step, active value, theme colors, color scheme, and change callback.
 * [OUTPUT]: An iOS-style thin-track slider with circular shadowed thumb, tap-to-seek, drag-to-scrub, and step haptics.
 * [POS]: Replaces Android's bulky Material 3 Compose Slider inside SliderRow for visual parity with iOS.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Haptics from "expo-haptics";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { I18nManager, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import type { MobileThemeAppearance } from "../../../lib/mobileTheme";
import {
  sliderPositionToFraction,
  sliderPositionToValue,
  sliderValueToFraction,
} from "./iosSlider.logic";

const TRACK_HEIGHT = 4;
const THUMB_SIZE = 26;
const SLIDER_HEIGHT = 44;

export interface IosStyleSliderProps {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly disabled?: boolean;
  readonly activeTrackColor: string;
  readonly colorScheme: MobileThemeAppearance;
  readonly onChange: (value: number) => void;
}

export function IosStyleSlider(props: IosStyleSliderProps) {
  const isRTL = I18nManager.isRTL;
  const reduceMotion = useReducedMotion();
  const trackWidth = useSharedValue(0);
  const trackWidthRef = useRef(0);
  const fraction = useSharedValue(sliderValueToFraction(props.value, props.min, props.max));
  const pressed = useSharedValue(0);
  const draggingRef = useRef(false);
  const draftValueRef = useRef<number | null>(null);
  const lastHapticStepRef = useRef(props.value);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the Reanimated UI-thread thumb synced with external value updates
  useEffect(() => {
    if (draggingRef.current) return;
    lastHapticStepRef.current = props.value;
    const target = sliderValueToFraction(props.value, props.min, props.max);
    fraction.set(reduceMotion ? target : withTiming(target, { duration: 140 }));
  }, [fraction, props.max, props.min, props.value, reduceMotion]);

  const valueAtX = (x: number) =>
    sliderPositionToValue({
      x,
      trackWidth: trackWidthRef.current,
      thumbSize: THUMB_SIZE,
      min: props.min,
      max: props.max,
      step: props.step,
      isRTL,
    });

  const handleDragStart = useEffectEvent((x: number) => {
    if (props.disabled || trackWidthRef.current <= THUMB_SIZE) return;
    draggingRef.current = true;
    pressed.set(reduceMotion ? 1 : withTiming(1, { duration: 110 }));
    fraction.set(sliderPositionToFraction(x, trackWidthRef.current, THUMB_SIZE, isRTL));
    const next = valueAtX(x);
    draftValueRef.current = next;
    if (next !== lastHapticStepRef.current) {
      lastHapticStepRef.current = next;
      void Haptics.selectionAsync().catch(() => undefined);
    }
  });

  const handleDragUpdate = useEffectEvent((x: number) => {
    if (props.disabled || !draggingRef.current || trackWidthRef.current <= THUMB_SIZE) return;
    fraction.set(sliderPositionToFraction(x, trackWidthRef.current, THUMB_SIZE, isRTL));
    const next = valueAtX(x);
    draftValueRef.current = next;
    if (next !== lastHapticStepRef.current) {
      lastHapticStepRef.current = next;
      void Haptics.selectionAsync().catch(() => undefined);
    }
  });

  const handleDragFinalize = useEffectEvent((success: boolean) => {
    const committed = draftValueRef.current;
    draggingRef.current = false;
    draftValueRef.current = null;
    pressed.set(reduceMotion ? 0 : withTiming(0, { duration: 140 }));
    if (success && !props.disabled && committed !== null && committed !== props.value) {
      const target = sliderValueToFraction(committed, props.min, props.max);
      fraction.set(reduceMotion ? target : withTiming(target, { duration: 110 }));
      props.onChange(committed);
      return;
    }
    lastHapticStepRef.current = props.value;
    const restored = sliderValueToFraction(props.value, props.min, props.max);
    fraction.set(reduceMotion ? restored : withTiming(restored, { duration: 110 }));
  });

  const handleTapEnd = useEffectEvent((x: number) => {
    if (props.disabled || trackWidthRef.current <= THUMB_SIZE) return;
    const next = valueAtX(x);
    const target = sliderValueToFraction(next, props.min, props.max);
    fraction.set(reduceMotion ? target : withTiming(target, { duration: 150 }));
    if (next !== props.value) {
      lastHapticStepRef.current = next;
      void Haptics.selectionAsync().catch(() => undefined);
      props.onChange(next);
    }
  });

  const [gesture] = useState(() => {
    const pan = Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-4, 4])
      .failOffsetY([-20, 20])
      .onStart((event) => {
        handleDragStart(event.x);
      })
      .onUpdate((event) => {
        handleDragUpdate(event.x);
      })
      .onFinalize((_event, success) => {
        handleDragFinalize(success);
      });

    const tap = Gesture.Tap()
      .runOnJS(true)
      .maxDuration(250)
      .onEnd((event, success) => {
        if (success) handleTapEnd(event.x);
      });

    return Gesture.Race(pan, tap);
  });

  const activeTrackStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, trackWidth.value - THUMB_SIZE);
    const fillWidth = trackWidth.value > 0 ? THUMB_SIZE / 2 + fraction.value * usable : 0;
    return {
      width: fillWidth,
      ...(isRTL ? { right: 0 } : { left: 0 }),
    };
  });

  const thumbStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, trackWidth.value - THUMB_SIZE);
    const offset = (isRTL ? 1 - fraction.value : fraction.value) * usable;
    return {
      transform: [{ translateX: offset }, { scale: 1 + pressed.value * 0.1 }],
    };
  });

  const inactiveTrackColor =
    props.colorScheme === "dark" ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.12)";
  const thumbBorderColor =
    props.colorScheme === "dark" ? "rgba(0, 0, 0, 0.25)" : "rgba(0, 0, 0, 0.1)";

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        style={styles.container}
        onLayout={(event) => {
          const width = event.nativeEvent.layout.width;
          trackWidthRef.current = width;
          trackWidth.set(width);
        }}
      >
        <View style={[styles.track, { backgroundColor: inactiveTrackColor }]}>
          <Animated.View
            style={[
              styles.activeTrack,
              { backgroundColor: props.activeTrackColor },
              activeTrackStyle,
            ]}
          />
        </View>
        <Animated.View
          pointerEvents="none"
          style={[styles.thumb, { borderColor: thumbBorderColor }, thumbStyle]}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    height: SLIDER_HEIGHT,
    justifyContent: "center",
  },
  track: {
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    overflow: "hidden",
    width: "100%",
  },
  activeTrack: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderRadius: TRACK_HEIGHT / 2,
  },
  thumb: {
    position: "absolute",
    left: 0,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: "#ffffff",
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000000",
    shadowOpacity: 0.22,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
});

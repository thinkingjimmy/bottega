/**
 * [INPUT]: Live Reanimated pull distance shared value, top inset, optional gap-centering mode, and active theme foreground color.
 * [OUTPUT]: Three minimalist monochrome dots that fade in, spread apart, and pulse subtly when crossing the open threshold.
 * [POS]: Non-intrusive pull-down feedback above the Threads list (inline below UIKit's nav bar on iOS, behind the sliding sheet on Android) with zero idle text or hint chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import { useControlTheme } from "../../../components/ui/useControlTheme";
import {
  PINNED_PULL_DOTS_REVEAL_OFFSET,
  PINNED_PULL_OPEN_THRESHOLD,
  resolveIosPullDotsCenterY,
} from "./pinnedFloor.logic";

const DOT_SIZE = 5;

export function PinnedPullDots(props: {
  readonly pullDistance: SharedValue<number>;
  readonly topInset: number;
  readonly centerInGap?: boolean | undefined;
}) {
  const { colors } = useControlTheme();
  const dotColor = colors["--color-foreground"];
  const { pullDistance, topInset, centerInGap = false } = props;
  const topInsetValue = useSharedValue(topInset);
  const centerInGapValue = useSharedValue(centerInGap);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps worklet dot positioning aligned with header inset changes
  useEffect(() => {
    topInsetValue.set(topInset);
    centerInGapValue.set(centerInGap);
  }, [centerInGap, centerInGapValue, topInset, topInsetValue]);

  const hostAnimatedStyle = useAnimatedStyle(() => {
    if (!centerInGapValue.value) {
      return { transform: [{ translateY: topInsetValue.value + 4 }] };
    }
    return {
      transform: [
        { translateY: resolveIosPullDotsCenterY(pullDistance.value, topInsetValue.value) },
      ],
    };
  });

  const containerStyle = useAnimatedStyle(() => {
    const d = pullDistance.value;
    if (d <= PINNED_PULL_DOTS_REVEAL_OFFSET) {
      return { opacity: 0, transform: [{ scale: 0.7 }] };
    }
    const progress = interpolate(
      d,
      [PINNED_PULL_DOTS_REVEAL_OFFSET, PINNED_PULL_OPEN_THRESHOLD],
      [0, 1],
      Extrapolation.CLAMP,
    );
    const armed = d >= PINNED_PULL_OPEN_THRESHOLD;
    return {
      opacity: armed ? 0.92 : interpolate(progress, [0, 1], [0, 0.58], Extrapolation.CLAMP),
      transform: [{ scale: armed ? 1.16 : interpolate(progress, [0, 1], [0.72, 1]) }],
    };
  });

  const leftDotStyle = useAnimatedStyle(() => {
    const spread = interpolate(
      pullDistance.value,
      [PINNED_PULL_DOTS_REVEAL_OFFSET, PINNED_PULL_OPEN_THRESHOLD],
      [0, -13],
      Extrapolation.CLAMP,
    );
    return { transform: [{ translateX: spread }] };
  });

  const rightDotStyle = useAnimatedStyle(() => {
    const spread = interpolate(
      pullDistance.value,
      [PINNED_PULL_DOTS_REVEAL_OFFSET, PINNED_PULL_OPEN_THRESHOLD],
      [0, 13],
      Extrapolation.CLAMP,
    );
    return { transform: [{ translateX: spread }] };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.host, hostAnimatedStyle]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[styles.dotsRow, containerStyle]}>
        <Animated.View style={[styles.dot, { backgroundColor: dotColor }, leftDotStyle]} />
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Animated.View style={[styles.dot, { backgroundColor: dotColor }, rightDotStyle]} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 12,
  },
  dotsRow: {
    width: 48,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
  },
});

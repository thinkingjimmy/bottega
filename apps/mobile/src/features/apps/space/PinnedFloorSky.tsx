/**
 * [INPUT]: The mobile onboarding sky texture, exposed height, and motion preference.
 * [OUTPUT]: A dark, gently drifting dot matrix behind the Pinned grid.
 * [POS]: Shared backdrop for the Threads pull gesture on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Image } from "expo-image";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

const sky = require("../../../../assets/android-launch/sky-dark.png");
export const PINNED_SKY_COLOR = "#0a0a0a";

export function PinnedFloorSky({
  distance,
  reduceMotion,
}: {
  readonly distance: SharedValue<number>;
  readonly reduceMotion: boolean;
}) {
  const drift = useSharedValue(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only animate while the pull surface is mounted
  useEffect(() => {
    if (reduceMotion) return;
    drift.set(
      withRepeat(withTiming(1, { duration: 11000, easing: Easing.inOut(Easing.sin) }), -1, true),
    );
    return () => cancelAnimation(drift);
  }, [drift, reduceMotion]);

  const textureStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: reduceMotion ? 0 : drift.value * 24 },
      { translateY: reduceMotion ? 0 : -Math.min(16, distance.value * 0.032) - drift.value * 14 },
    ],
  }));

  return (
    <View
      pointerEvents="none"
      style={styles.sky}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[styles.texture, textureStyle]}>
        <Image source={sky} contentFit="fill" style={StyleSheet.absoluteFill} accessible={false} />
      </Animated.View>
      <View style={styles.shade} />
    </View>
  );
}

const styles = StyleSheet.create({
  sky: {
    ...StyleSheet.absoluteFill,
    backgroundColor: PINNED_SKY_COLOR,
    overflow: "hidden",
  },
  texture: {
    position: "absolute",
    width: "110%",
    left: "-9%",
    height: 442,
    top: -32,
    opacity: 0.58,
  },
  shade: {
    ...StyleSheet.absoluteFill,
    height: 410,
    experimental_backgroundImage:
      "linear-gradient(to bottom, #0a0a0a 0%, #0a0a0aba 10%, #0a0a0a22 24%, #0a0a0a44 44%, #0a0a0add 78%, #0a0a0a 100%)",
  },
});

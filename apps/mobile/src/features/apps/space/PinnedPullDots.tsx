/**
 * [INPUT]: The live pull distance and the top of the revealed space below the status bar.
 * [OUTPUT]: Three dots centered above the moving Threads header, fading as the pin grid appears.
 * [POS]: Shared iOS and Android pull feedback inside the Pinned backdrop.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import { PINNED_PULL_OPEN_THRESHOLD, resolvePullDotsCenterY } from "./pinnedFloor.logic";

export function PinnedPullDots({
  pullDistance,
  restTop,
}: {
  readonly pullDistance: SharedValue<number>;
  readonly restTop: number;
}) {
  const rowStyle = useAnimatedStyle(() => {
    const pull = pullDistance.value;
    return {
      opacity: interpolate(
        pull,
        [20, PINNED_PULL_OPEN_THRESHOLD, 185, 269],
        [0, 1, 1, 0],
        Extrapolation.CLAMP,
      ),
      transform: [{ translateY: resolvePullDotsCenterY(pull, restTop) }],
    };
  });
  return (
    <Animated.View
      style={[styles.row, rowStyle]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <SideDot distance={pullDistance} direction={-1} />
      <View style={styles.center} />
      <SideDot distance={pullDistance} direction={1} />
    </Animated.View>
  );
}

function SideDot({
  distance,
  direction,
}: {
  readonly distance: SharedValue<number>;
  readonly direction: -1 | 1;
}) {
  const style = useAnimatedStyle(() => {
    const spread = interpolate(distance.value, [20, 154], [0, 1], Extrapolation.CLAMP);
    return {
      opacity: 0.37 + 0.42 * spread,
      transform: [{ translateX: direction * (4 + 9 * spread) }, { scale: 0.57 + 0.43 * spread }],
    };
  });
  return <Animated.View style={[styles.dot, style]} />;
}

const styles = StyleSheet.create({
  row: {
    position: "absolute",
    top: -4,
    left: 0,
    right: 0,
    height: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    width: 6,
    height: 6,
    backgroundColor: "#fff",
    borderRadius: 3,
  },
  center: {
    position: "absolute",
    width: 7.5,
    height: 7.5,
    borderRadius: 4,
    backgroundColor: "#fff",
    boxShadow: "0 0 10px #ffffff66",
  },
});

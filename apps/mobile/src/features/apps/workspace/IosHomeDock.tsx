/**
 * [INPUT]: Whether the compact iPhone workspace has returned to its root.
 * [OUTPUT]: A home dock that rises into place when the return completes.
 * [POS]: Unmounts while hidden so UIKit never attaches the native tab bar at zero opacity.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useEffect, useState } from "react";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useReduceMotionEnabled } from "../../../lib/appState";
import {
  IOS_WORKSPACE_DOCK_HEIGHT,
  WorkspaceTabDock,
} from "../../layout/workspace/WorkspaceTabDock.ios";

function VisibleIosHomeDock({ animate }: { readonly animate: boolean }) {
  const translateY = useSharedValue(animate ? 28 : 0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the mount rise animation on return from a pushed route
  useEffect(() => {
    if (!animate) return;
    translateY.set(withTiming(0, { duration: 180, easing: Easing.out(Easing.ease) }));
  }, [animate, translateY]);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        {
          position: "absolute",
          start: 0,
          end: 0,
          bottom: 0,
          height: IOS_WORKSPACE_DOCK_HEIGHT,
        },
        animatedStyle,
      ]}
    >
      <WorkspaceTabDock placement="window" />
    </Animated.View>
  );
}

export function IosHomeDock({ visible }: { readonly visible: boolean }) {
  const reducedMotion = useReduceMotionEnabled();
  const [hasHidden, setHasHidden] = useState(!visible);
  if (!visible && !hasHidden) setHasHidden(true);
  // Unmount while hidden: keeping UITabBar mounted at opacity 0 breaks its iOS Liquid Glass
  // platter on cold-launch detail routes and after full-screen modals reattach the window.
  if (!visible) return null;
  return <VisibleIosHomeDock animate={hasHidden && !reducedMotion} />;
}

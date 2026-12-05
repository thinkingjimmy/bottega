/**
 * [INPUT]: Whether the compact iPhone workspace has returned to its root.
 * [OUTPUT]: A home dock that rises into place when the return completes.
 * [POS]: Keeps the native tabs and compose button together across card transitions.
 * [PROTOCOL]: Update this header when making changes.
 */
import Animated from "react-native-reanimated";
import { useReduceMotionEnabled } from "../../../lib/appState";
import {
  IOS_WORKSPACE_DOCK_HEIGHT,
  WorkspaceTabDock,
} from "../../layout/workspace/WorkspaceTabDock.ios";

export function IosHomeDock({ visible }: { readonly visible: boolean }) {
  const reducedMotion = useReduceMotionEnabled();
  return (
    <Animated.View
      pointerEvents={visible ? "box-none" : "none"}
      accessibilityElementsHidden={!visible}
      style={{
        position: "absolute",
        start: 0,
        end: 0,
        bottom: 0,
        height: IOS_WORKSPACE_DOCK_HEIGHT,
        opacity: visible ? 1 : 0,
        transform: [{ translateY: visible || reducedMotion ? 0 : 28 }],
        transitionProperty: ["opacity", "transform"],
        transitionDuration: visible && !reducedMotion ? 180 : 0,
        transitionTimingFunction: "ease-out",
      }}
    >
      <WorkspaceTabDock placement="window" />
    </Animated.View>
  );
}

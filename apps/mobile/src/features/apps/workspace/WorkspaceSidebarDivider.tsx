/**
 * [INPUT]: Split-sidebar seam position, resize callbacks, and toolbar metrics.
 * [OUTPUT]: A non-blocking GestureDetector host and visual/accessible divider for Android split sidebars.
 * [POS]: Lets users drag the Android sidebar border without swallowing taps on adjacent toolbar or list items.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { createContext, use, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import {
  I18nManager,
  Platform,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS, useSharedValue } from "react-native-reanimated";

import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { cn } from "../../../lib/cn";
import { WORKSPACE_PANEL_GUTTER } from "../../../lib/designTokens";

const ACCESSIBILITY_RESIZE_STEP = 24;
const BORDER_HIT_HALF_WIDTH = 22;
const PAN_ACTIVE_OFFSET_X = 4;
const PAN_FAIL_OFFSET_Y = 24;

const SidebarDividerDraggingContext = createContext(false);

export interface WorkspaceSidebarResizeHostProps {
  readonly enabled: boolean;
  readonly dividerX: number;
  readonly onResizeStart?: () => void;
  readonly onResizeBy?: (delta: number) => void;
  readonly onResizeEnd?: () => void;
  readonly children: ReactNode;
}

export interface WorkspaceSidebarDividerProps {
  readonly currentWidth: number;
  readonly onResizeStart?: () => void;
  readonly onResizeBy: (delta: number) => void;
  readonly onResizeEnd?: () => void;
}

/**
 * Attaches a manually-activated horizontal pan gesture to the split row so single taps anywhere
 * near the border pass straight through to underlying rows and buttons, while horizontal drags
 * starting within 22pt of the seam below the toolbar resize the sidebar.
 */
export function WorkspaceSidebarResizeHost(props: WorkspaceSidebarResizeHostProps) {
  const { height: toolbarHeight, paddingTop, paddingBottom } = useToolbarLayout();
  const [dragging, setDragging] = useState(false);
  const resizeDirection = I18nManager.isRTL ? -1 : 1;
  const topClearance = paddingTop + WORKSPACE_PANEL_GUTTER + toolbarHeight + paddingBottom;

  const enabledValue = useSharedValue(props.enabled);
  const dividerXValue = useSharedValue(props.dividerX);
  const topClearanceValue = useSharedValue(topClearance);
  const armedValue = useSharedValue(false);
  const startXValue = useSharedValue(0);
  const startYValue = useSharedValue(0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs Reanimated shared values for UI-thread border hit-testing
  useEffect(() => {
    enabledValue.set(props.enabled);
    dividerXValue.set(props.dividerX);
    topClearanceValue.set(topClearance);
  }, [dividerXValue, enabledValue, props.dividerX, props.enabled, topClearance, topClearanceValue]);

  const handleResizeStart = useEffectEvent(() => {
    setDragging(true);
    props.onResizeStart?.();
  });
  const handleResize = useEffectEvent((translationX: number) => {
    props.onResizeBy?.(translationX * resizeDirection);
  });
  const handleResizeEnd = useEffectEvent(() => {
    setDragging(false);
    props.onResizeEnd?.();
  });

  const [resizeGesture] = useState(() =>
    Gesture.Pan()
      .manualActivation(true)
      .onTouchesDown((event, stateManager) => {
        if (!enabledValue.value || event.numberOfTouches !== 1) {
          armedValue.value = false;
          stateManager.fail();
          return;
        }
        const touch = event.changedTouches[0];
        if (
          touch &&
          Math.abs(touch.x - dividerXValue.value) <= BORDER_HIT_HALF_WIDTH &&
          touch.y >= topClearanceValue.value
        ) {
          startXValue.value = touch.x;
          startYValue.value = touch.y;
          armedValue.value = true;
        } else {
          armedValue.value = false;
          stateManager.fail();
        }
      })
      .onTouchesMove((event, stateManager) => {
        if (!armedValue.value) return;
        const touch = event.changedTouches[0];
        if (!touch) return;
        const dx = Math.abs(touch.x - startXValue.value);
        const dy = Math.abs(touch.y - startYValue.value);
        if (dy > PAN_FAIL_OFFSET_Y && dx < PAN_ACTIVE_OFFSET_X) {
          armedValue.value = false;
          stateManager.fail();
        } else if (dx >= PAN_ACTIVE_OFFSET_X && dx > dy) {
          armedValue.value = false;
          stateManager.activate();
        }
      })
      .onTouchesUp((_event, stateManager) => {
        if (armedValue.value) {
          armedValue.value = false;
          stateManager.fail();
        }
      })
      .onTouchesCancelled((_event, stateManager) => {
        if (armedValue.value) {
          armedValue.value = false;
          stateManager.fail();
        }
      })
      .onStart(() => {
        runOnJS(handleResizeStart)();
      })
      .onUpdate((event) => {
        runOnJS(handleResize)(event.translationX);
      })
      .onFinalize(() => {
        runOnJS(handleResizeEnd)();
      }),
  );

  return (
    <SidebarDividerDraggingContext value={dragging}>
      <GestureDetector gesture={resizeGesture}>{props.children}</GestureDetector>
    </SidebarDividerDraggingContext>
  );
}

/** Draws the non-blocking drag highlight line and exposes TalkBack resize actions on the seam. */
export function WorkspaceSidebarDivider(props: WorkspaceSidebarDividerProps) {
  const gt = useGT();
  const dragging = use(SidebarDividerDraggingContext);

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    props.onResizeStart?.();
    if (event.nativeEvent.actionName === "increment") {
      props.onResizeBy(ACCESSIBILITY_RESIZE_STEP);
    } else if (event.nativeEvent.actionName === "decrement") {
      props.onResizeBy(-ACCESSIBILITY_RESIZE_STEP);
    }
    props.onResizeEnd?.();
  };

  return (
    <View
      accessible
      pointerEvents="none"
      className="relative z-[100] -mx-px w-[2px] self-stretch justify-center"
      accessibilityActions={[
        { name: "increment", label: gt`Make pane wider` },
        { name: "decrement", label: gt`Make pane narrower` },
      ]}
      accessibilityLabel={gt`Resize sidebar`}
      accessibilityRole="adjustable"
      accessibilityValue={{
        now: Math.round(props.currentWidth),
        text: gt`${{ width: Math.round(props.currentWidth) }} points wide`,
      }}
      onAccessibilityAction={handleAccessibilityAction}
    >
      <View
        className={cn(
          "h-full self-center bg-border opacity-70",
          dragging ? "w-0.5 bg-primary opacity-100" : "w-px",
          Platform.OS === "android" && !dragging && "opacity-0",
        )}
        style={[styles.line, dragging && styles.activeLine]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    alignSelf: "center",
    height: "100%",
    width: StyleSheet.hairlineWidth,
  },
  activeLine: {
    width: 2,
  },
});

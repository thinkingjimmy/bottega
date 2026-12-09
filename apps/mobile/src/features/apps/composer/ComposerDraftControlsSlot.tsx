/**
 * [INPUT]: Composer max width, optional New Chat draft controls, optional popover anchor node, footer content, surface height callback, and composer surface children.
 * [OUTPUT]: Layout wrapper that anchors inline trigger popovers directly to the composer surface and fades/disables draft controls while covered.
 * [POS]: Keeps New Chat draft-control overlap handling and surface height measurement outside inherited `ThreadComposer`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { useComposerPopoverHost } from "../../threads/ComposerPopoverHost";

export function ComposerTriggerSurfaceLayout(props: {
  readonly maxWidth: number | undefined;
  readonly draftControls?: ReactNode;
  readonly popover?: ReactNode;
  readonly footer?: ReactNode;
  readonly onComposerHeightChange: (height: number) => void;
  readonly children: ReactNode;
}) {
  const popoverHeight = useComposerPopoverHost()?.popoverHeight;
  const draftControlsStyle = useAnimatedStyle(() => {
    const covered = (popoverHeight?.value ?? 0) > 0;
    return {
      opacity: covered ? 0 : 1,
      pointerEvents: covered ? "none" : "auto",
    };
  });

  return (
    <Animated.View className="relative w-full self-center" style={{ maxWidth: props.maxWidth }}>
      {props.draftControls ? (
        <Animated.View style={draftControlsStyle}>{props.draftControls}</Animated.View>
      ) : null}
      <View
        className="relative z-10"
        onLayout={(event) => {
          props.onComposerHeightChange(Math.round(event.nativeEvent.layout.height));
        }}
      >
        {props.popover}
        {props.children}
      </View>
      {props.footer}
    </Animated.View>
  );
}

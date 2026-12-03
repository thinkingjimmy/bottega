/**
 * [INPUT]: A delayed thread status and optional native title anchor.
 * [OUTPUT]: A short status label below the header that fades out in place.
 * [POS]: Shares transient status presentation across mobile thread headers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type RefObject } from "react";
import { Platform, View, type ViewInstance } from "react-native";
import Animated, { Easing, FadeOut, ReduceMotion } from "react-native-reanimated";

import { AppText } from "../../../components/ui/AppText";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { MOBILE_MOTION } from "../../../lib/designTokens";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";

const STATUS_GAP = 4;
const STATUS_INSET = 16;
const STATUS_PADDING = 8;
const STATUS_EXITING = FadeOut.duration(MOBILE_MOTION.exit)
  .easing(Easing.out(Easing.cubic))
  .reduceMotion(ReduceMotion.System);

export function ThreadHeaderStatus(props: {
  readonly label: string;
  readonly anchor?: {
    readonly headerRef: RefObject<ViewInstance | null>;
    readonly titleRef: RefObject<ViewInstance | null>;
  };
}) {
  const barOverlap = useBarOverlap();
  const top = Platform.OS === "android" ? "100%" : NATIVE_LIQUID_GLASS_SUPPORTED ? barOverlap : 0;
  const [left, setLeft] = useState<number | null>(props.anchor ? null : STATUS_INSET);
  const alignToTitle = () => {
    const header = props.anchor?.headerRef.current;
    const title = props.anchor?.titleRef.current;
    if (!header || !title) {
      setLeft(STATUS_INSET);
      return;
    }
    header.measureInWindow((headerX, _headerY, headerWidth) => {
      title.measureInWindow((titleX, _titleY, titleWidth) => {
        const inset = Math.round(titleX - headerX) - STATUS_PADDING;
        setLeft(
          titleWidth > 0 && inset >= 0 && inset + STATUS_INSET < headerWidth ? inset : STATUS_INSET,
        );
      });
    });
  };

  return (
    <Animated.View
      className="absolute flex-row"
      style={{
        left: left ?? STATUS_INSET,
        right: STATUS_INSET,
        top,
        marginTop: STATUS_GAP,
        opacity: left === null ? 0 : 1,
      }}
      pointerEvents="none"
      accessibilityElementsHidden={left === null}
      importantForAccessibility={left === null ? "no-hide-descendants" : "auto"}
      onLayout={props.anchor ? alignToTitle : undefined}
      exiting={left === null ? undefined : STATUS_EXITING}
    >
      <View
        className="min-w-0 shrink rounded-lg bg-sheet py-0.5"
        style={{ paddingHorizontal: STATUS_PADDING }}
      >
        <AppText
          className="text-xs text-foreground-muted"
          numberOfLines={1}
          accessibilityLiveRegion="polite"
        >
          {props.label}
        </AppText>
      </View>
    </Animated.View>
  );
}

/**
 * [INPUT]: Floating thread capsule content, color scheme, scroll-to-end visibility, and Android glass backdrop handle.
 * [OUTPUT]: A 44dp glass capsule with vertically centered controls, a matching scroll-to-end button, and Android offset metrics.
 * [POS]: Renders FloatingWorkingControl's Android surface with API 33+ AGSL Liquid Glass and API 31–32 BlurView fallback matching AndroidHomeDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import type { AndroidFloatingWorkingRowProps } from "./AndroidFloatingWorkingControl";
import { AndroidLiquidGlassCapsule } from "./AndroidLiquidGlass";

export const ANDROID_FLOATING_CONTROL_HEIGHT = 44;

const ANDROID_FLOATING_CONTROL_GAP = 12;

const ANDROID_FLOATING_CONTROL_RADIUS = ANDROID_FLOATING_CONTROL_HEIGHT / 2;
const ANDROID_FLOATING_SCROLL_ICON_SIZE = 20;

export function resolveFloatingControlMetrics(ios: {
  readonly height: number;
  readonly gap: number;
  readonly composerInset: number;
}) {
  const overlayOffset =
    ANDROID_FLOATING_CONTROL_HEIGHT + ANDROID_FLOATING_CONTROL_GAP - ios.composerInset;
  return {
    overlayOffset,
    coverage: overlayOffset + ANDROID_FLOATING_CONTROL_GAP,
  };
}

export function AndroidFloatingWorkingRow(props: AndroidFloatingWorkingRowProps) {
  const isDark = props.colorScheme === "dark";

  return (
    <View pointerEvents="box-none" className="flex-row items-center gap-3">
      {props.hasCapsule ? (
        <AndroidLiquidGlassCapsule
          isDark={isDark}
          backdrop={props.backdrop}
          radius={ANDROID_FLOATING_CONTROL_RADIUS}
          pointerEvents={props.capsuleInteractive ? "box-none" : "none"}
          style={{ height: ANDROID_FLOATING_CONTROL_HEIGHT }}
        >
          {/* Keep centering inside a full-height React Native view. The native glass host can
              lay out its direct child at the top when a thread remounts. */}
          <View
            collapsable={false}
            pointerEvents="box-none"
            className="flex-1 items-center justify-center"
          >
            {props.capsuleContent}
          </View>
        </AndroidLiquidGlassCapsule>
      ) : null}

      {props.showScrollToEnd ? (
        <AndroidLiquidGlassCapsule
          isDark={isDark}
          backdrop={props.backdrop}
          radius={ANDROID_FLOATING_CONTROL_RADIUS}
          style={{
            width: ANDROID_FLOATING_CONTROL_HEIGHT,
            height: ANDROID_FLOATING_CONTROL_HEIGHT,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={props.scrollLabel}
            onPress={props.onScrollToEnd}
            className="flex-1 items-center justify-center rounded-full active:bg-foreground/[0.06]"
          >
            <SymbolView
              name="chevron.down"
              size={ANDROID_FLOATING_SCROLL_ICON_SIZE}
              tintColorClassName="accent-icon"
              type="monochrome"
            />
          </Pressable>
        </AndroidLiquidGlassCapsule>
      ) : null}
    </View>
  );
}

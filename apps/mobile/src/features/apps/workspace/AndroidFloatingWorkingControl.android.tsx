/**
 * [INPUT]: Floating thread capsule content, color scheme, scroll-to-end visibility, and Android blur target ref.
 * [OUTPUT]: Matching 44dp frosted-glass status/preview capsule and circular icon-only scroll-to-end button on Android.
 * [POS]: Renders FloatingWorkingControl's Android surface with live expo-blur frosted glass matching AndroidHomeDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import type { AndroidFloatingWorkingRowProps } from "./AndroidFloatingWorkingControl";
import { AndroidFrostedGlassCapsule } from "./AndroidFrostedGlassCapsule";

export const ANDROID_FLOATING_CONTROL_HEIGHT = 44;

const ANDROID_FLOATING_CONTROL_RADIUS = ANDROID_FLOATING_CONTROL_HEIGHT / 2;
const ANDROID_FLOATING_SCROLL_ICON_SIZE = 20;

export function AndroidFloatingWorkingRow(props: AndroidFloatingWorkingRowProps) {
  const isDark = props.colorScheme === "dark";

  return (
    <View pointerEvents="box-none" className="flex-row items-center gap-3">
      {props.hasCapsule ? (
        <AndroidFrostedGlassCapsule
          isDark={isDark}
          blurTarget={props.blurTarget}
          radius={ANDROID_FLOATING_CONTROL_RADIUS}
          pointerEvents={props.capsuleInteractive ? "box-none" : "none"}
          style={{ height: ANDROID_FLOATING_CONTROL_HEIGHT }}
          contentStyle={{ alignItems: "center", justifyContent: "center" }}
        >
          {props.capsuleContent}
        </AndroidFrostedGlassCapsule>
      ) : null}

      {props.showScrollToEnd ? (
        <AndroidFrostedGlassCapsule
          isDark={isDark}
          blurTarget={props.blurTarget}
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
        </AndroidFrostedGlassCapsule>
      ) : null}
    </View>
  );
}

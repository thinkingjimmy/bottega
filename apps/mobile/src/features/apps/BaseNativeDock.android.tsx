/**
 * [INPUT]: Active Base dock state, keyboard visibility, safe-area inset, action callback, and Base WebView content.
 * [OUTPUT]: Android Liquid Glass floating bottom dock matching AndroidHomeDock's translucent glass capsule and Add circle over Base content.
 * [POS]: Replaces Base's WebView action dock on narrow Android screens with home-dock visual parity.
 * [PROTOCOL]: Update this header when making changes.
 */

import IconArrowsUpDown from "@tabler/icons-react-native/IconArrowsUpDown";
import IconColumns3 from "@tabler/icons-react-native/IconColumns3";
import IconColumns3Filled from "@tabler/icons-react-native/IconColumns3Filled";
import IconListTree from "@tabler/icons-react-native/IconListTree";
import IconSquareCheck from "@tabler/icons-react-native/IconSquareCheck";
import type { BaseDockItem } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import { useId, useMemo, useRef, type ComponentRef } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";
import { useSoftKeyboardShowing } from "../keyboard/useSoftKeyboardShowing";
import type { BaseNativeDockHostProps } from "./BaseNativeDock";
import { resolveBaseDockItemLabel, resolveBaseDockSelectionLabel } from "./BaseNativeDock.labels";
import { resolveBaseDockPillMaxWidth, resolveVisibleBaseDock } from "./BaseNativeDock.logic";
import {
  AndroidLiquidGlassBackdropHost,
  AndroidLiquidGlassCapsule,
  type AndroidGlassBackdropHandle,
} from "./workspace/AndroidLiquidGlass";
import {
  ANDROID_HOME_DOCK_BOTTOM_GAP,
  ANDROID_HOME_DOCK_HEIGHT,
} from "./workspace/androidHomeDock.logic";

const DOCK_RADIUS = ANDROID_HOME_DOCK_HEIGHT / 2;
const DOCK_INNER_PADDING = 4;
const DOCK_ICON_SIZE = 21;
const DOCK_ICON_STROKE_WIDTH = 1.75;

function BaseDockAndroidGlyph(props: {
  readonly item: BaseDockItem;
  readonly active: boolean;
  readonly color: string;
}) {
  const { item, active, color } = props;
  switch (item.id) {
    case "find":
      return (
        <SymbolView
          name="magnifyingglass"
          size={DOCK_ICON_SIZE}
          tintColorClassName={active ? "accent-foreground" : "accent-icon-muted"}
          type="monochrome"
        />
      );
    case "filter":
      return (
        <SymbolView
          name={active ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"}
          size={DOCK_ICON_SIZE}
          tintColorClassName={active ? "accent-foreground" : "accent-icon-muted"}
          type="monochrome"
        />
      );
    case "group":
      return (
        <IconListTree color={color} size={DOCK_ICON_SIZE} strokeWidth={DOCK_ICON_STROKE_WIDTH} />
      );
    case "sort":
      return (
        <IconArrowsUpDown
          color={color}
          size={DOCK_ICON_SIZE}
          strokeWidth={DOCK_ICON_STROKE_WIDTH}
        />
      );
    case "fields":
      return active ? (
        <IconColumns3Filled
          color={color}
          size={DOCK_ICON_SIZE}
          strokeWidth={DOCK_ICON_STROKE_WIDTH}
        />
      ) : (
        <IconColumns3 color={color} size={DOCK_ICON_SIZE} strokeWidth={DOCK_ICON_STROKE_WIDTH} />
      );
    case "select":
      return (
        <IconSquareCheck color={color} size={DOCK_ICON_SIZE} strokeWidth={DOCK_ICON_STROKE_WIDTH} />
      );
  }
}

export function BaseNativeDockHost(props: BaseNativeDockHostProps) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const keyboardVisible = useSoftKeyboardShowing();
  const backdropId = useId();
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const backdrop = useMemo<AndroidGlassBackdropHandle>(
    () => ({ backdropId, blurTargetRef }),
    [backdropId],
  );
  const visibleDock = resolveVisibleBaseDock({
    enabled: props.enabled,
    dock: props.dock,
    keyboardVisible,
  });
  const isDark = colorScheme === "dark";

  return (
    <View className="flex-1">
      <AndroidLiquidGlassBackdropHost backdropId={backdropId} blurTargetRef={blurTargetRef}>
        {props.children}
      </AndroidLiquidGlassBackdropHost>

      {visibleDock ? (
        <View
          pointerEvents="box-none"
          className="absolute inset-x-0 z-10 flex-row items-center justify-between gap-3 px-5"
          style={{ bottom: Math.max(props.bottomInset, 4) + ANDROID_HOME_DOCK_BOTTOM_GAP }}
        >
          {visibleDock.mode === "actions" ? (
            <>
              <View
                style={{
                  flex: 1,
                  height: ANDROID_HOME_DOCK_HEIGHT,
                  maxWidth: resolveBaseDockPillMaxWidth(visibleDock.items.length),
                }}
              >
                <AndroidLiquidGlassCapsule
                  isDark={isDark}
                  backdrop={backdrop}
                  radius={DOCK_RADIUS}
                  style={{ flex: 1, height: ANDROID_HOME_DOCK_HEIGHT }}
                >
                  <View
                    accessibilityRole="toolbar"
                    className="h-full flex-1 flex-row items-center"
                    style={{ padding: DOCK_INNER_PADDING }}
                  >
                    {visibleDock.items.map((item) => {
                      const disabled = Boolean(item.disabled);
                      const active = Boolean(item.active);
                      const glyphColor = active
                        ? colors["--color-foreground"]
                        : colors["--color-icon-muted"];
                      return (
                        <Pressable
                          key={item.id}
                          testID={`android-base-dock-${item.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={resolveBaseDockItemLabel(item, gt)}
                          accessibilityState={{ disabled, selected: active }}
                          disabled={disabled}
                          onPress={() => props.onAction(item.id)}
                          className={cn(
                            "h-full flex-1 items-center justify-center rounded-full active:bg-foreground/[0.06]",
                            disabled && "opacity-45",
                          )}
                        >
                          <View className="relative items-center justify-center">
                            <BaseDockAndroidGlyph item={item} active={active} color={glyphColor} />
                            {active ? (
                              <View
                                pointerEvents="none"
                                className="absolute -right-1.5 -top-1 size-1.5 rounded-full bg-foreground"
                              />
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </AndroidLiquidGlassCapsule>
              </View>

              <AndroidLiquidGlassCapsule
                isDark={isDark}
                backdrop={backdrop}
                radius={DOCK_RADIUS}
                style={{
                  width: ANDROID_HOME_DOCK_HEIGHT,
                  height: ANDROID_HOME_DOCK_HEIGHT,
                  opacity: visibleDock.canAdd ? 1 : 0.45,
                }}
              >
                <Pressable
                  testID="android-base-dock-add"
                  accessibilityRole="button"
                  accessibilityLabel={gt`Add row`}
                  accessibilityState={{ disabled: !visibleDock.canAdd }}
                  disabled={!visibleDock.canAdd}
                  onPress={() => props.onAction("add")}
                  className="flex-1 items-center justify-center rounded-full active:bg-foreground/[0.06]"
                >
                  <SymbolView
                    name="plus"
                    size={22}
                    tintColorClassName="accent-foreground"
                    type="monochrome"
                  />
                </Pressable>
              </AndroidLiquidGlassCapsule>
            </>
          ) : (
            <AndroidLiquidGlassCapsule
              isDark={isDark}
              backdrop={backdrop}
              radius={DOCK_RADIUS}
              style={{ flex: 1, height: ANDROID_HOME_DOCK_HEIGHT }}
            >
              <View
                accessibilityRole="toolbar"
                className="h-full flex-1 flex-row items-center justify-between gap-2 pl-4 pr-2"
              >
                <AppText
                  numberOfLines={1}
                  className="flex-1 font-t3-medium text-sm text-foreground"
                >
                  {resolveBaseDockSelectionLabel(visibleDock.count, gt)}
                </AppText>
                <View className="flex-row items-center gap-1.5">
                  <Pressable
                    testID="android-base-dock-selection-clear"
                    accessibilityRole="button"
                    accessibilityLabel={gt`Clear`}
                    onPress={() => props.onAction("selection-clear")}
                    className="h-10 items-center justify-center rounded-full bg-foreground/[0.08] px-3.5 active:bg-foreground/[0.14]"
                  >
                    <AppText className="font-t3-medium text-sm text-foreground">
                      {gt`Clear`}
                    </AppText>
                  </Pressable>
                  <Pressable
                    testID="android-base-dock-selection-delete"
                    accessibilityRole="button"
                    accessibilityLabel={gt`Delete`}
                    accessibilityState={{ disabled: visibleDock.count === 0 }}
                    disabled={visibleDock.count === 0}
                    onPress={() => props.onAction("selection-delete")}
                    className={cn(
                      "h-10 items-center justify-center rounded-full bg-danger px-3.5 active:opacity-80",
                      visibleDock.count === 0 && "opacity-45",
                    )}
                  >
                    <AppText className="font-t3-semibold text-sm text-danger-foreground">
                      {gt`Delete`}
                    </AppText>
                  </Pressable>
                </View>
              </View>
            </AndroidLiquidGlassCapsule>
          )}
        </View>
      ) : null}
    </View>
  );
}

/**
 * [INPUT]: Active menu mode, anchor geometry, refreshable dock options, and glass backdrop handle.
 * [OUTPUT]: Minimal floating Liquid Glass menus rendered via OverlayPortal on both iOS and Android.
 * [POS]: Shared long-press bottom dock menu UI with zero header chrome, native iOS GlassSurface, and Android AGSL Liquid Glass.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  ZoomIn,
  ZoomOut,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { GlassSurface } from "../../../components/ui/GlassSurface";
import { OverlayPortal } from "../../../components/ui/OverlayPortal";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { useHardwareBack } from "../../../lib/backHandler";
import { AndroidLiquidGlassCapsule, type AndroidGlassBackdropHandle } from "./AndroidLiquidGlass";
import type { HomeDockMenuOption, HomeDockSlotTarget } from "./homeDockSlots.logic";
import { useHomeDockMenuRefresh } from "./useHomeDockSlots";

export interface HomeDockAnchorRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const SCREEN_EDGE_MARGIN = 14;
const REPLACE_POPOVER_WIDTH = 236;
const REPLACE_POPOVER_GAP = 10;
const OVERFLOW_MENU_MAX_LIST_HEIGHT = 256;
const REPLACE_MENU_MAX_LIST_HEIGHT = 280;

function GlassMenuContainer(props: {
  readonly isDark: boolean;
  readonly radius: number;
  readonly backdrop: AndroidGlassBackdropHandle | null;
  readonly style?: ViewStyle;
  readonly children: React.ReactNode;
}) {
  useHomeDockMenuRefresh();
  if (Platform.OS === "android") {
    return (
      <AndroidLiquidGlassCapsule
        isDark={props.isDark}
        backdrop={props.backdrop}
        radius={props.radius}
        blurRadius={16}
        refractionStrength={0.22}
        contentSized
        style={props.style}
      >
        {props.children}
      </AndroidLiquidGlassCapsule>
    );
  }
  return (
    <GlassSurface
      glassEffectStyle="regular"
      style={[{ borderRadius: props.radius, flexShrink: 1 }, props.style]}
    >
      {props.children}
    </GlassSurface>
  );
}

function MenuOptionRow(props: {
  readonly option: HomeDockMenuOption;
  readonly isDark: boolean;
  readonly rowHeight: number;
  readonly borderRadius: number;
  readonly onPress: () => void;
}) {
  const { option, isDark, rowHeight, borderRadius } = props;
  const selectedBg = isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.065)";
  const pressedBg = isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.09)";

  return (
    <Pressable
      testID={`home-dock-menu-item-${option.key}`}
      accessibilityRole="menuitem"
      accessibilityLabel={option.label}
      accessibilityState={{ selected: option.isSelected }}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.menuRow,
        {
          height: rowHeight,
          borderRadius,
          backgroundColor: pressed ? pressedBg : option.isSelected ? selectedBg : "transparent",
        },
      ]}
    >
      <View style={styles.menuRowIcon}>
        <SymbolView
          name={option.icon}
          size={19}
          tintColorClassName={option.isSelected ? "accent-foreground" : "accent-icon"}
          type="monochrome"
        />
      </View>
      <View style={styles.menuRowText}>
        <Text
          numberOfLines={1}
          className={
            option.isSelected
              ? "text-[14.5px] font-t3-semibold text-foreground"
              : "text-[14.5px] font-t3-medium text-foreground"
          }
        >
          {option.label}
        </Text>
        {option.subtitle ? (
          <Text numberOfLines={1} className="text-[11px] text-foreground-muted">
            {option.subtitle}
          </Text>
        ) : null}
      </View>
      {option.isSelected ? (
        <SymbolView
          name="checkmark"
          size={15}
          tintColorClassName="accent-foreground"
          type="monochrome"
        />
      ) : null}
    </Pressable>
  );
}

/** E2 Slot 4 long-press grown Liquid Glass capsule switcher (minimal, zero header chrome). */
export function HomeDockOverflowMenu(props: {
  readonly open: boolean;
  readonly barRect: HomeDockAnchorRect | null;
  readonly items: readonly HomeDockMenuOption[];
  readonly settingsItem: HomeDockMenuOption;
  readonly backdrop: AndroidGlassBackdropHandle | null;
  readonly onSelect: (target: HomeDockSlotTarget) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const reduceMotion = useReduceMotionEnabled();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();

  useHardwareBack(props.open, () => {
    props.onClose();
    return true;
  });

  if (!props.open) return null;

  const isDark = colorScheme === "dark";
  const barWidth = Math.min(
    Math.max(props.barRect?.width ?? 288, 224),
    window.width - SCREEN_EDGE_MARGIN * 2,
  );
  const left = Math.min(
    Math.max(props.barRect?.x ?? 20, SCREEN_EDGE_MARGIN),
    Math.max(SCREEN_EDGE_MARGIN, window.width - barWidth - SCREEN_EDGE_MARGIN),
  );
  const bottom = props.barRect
    ? Math.max(
        Platform.OS === "ios" ? 12 : insets.bottom + 8,
        window.height - (props.barRect.y + props.barRect.height),
      )
    : Math.max(insets.bottom + 14, 24);
  const availableMenuHeight = Math.max(0, window.height - bottom - insets.top - 8);
  // Reserve room for the bottom Settings row, hairline, and vertical chrome padding so the menu never crosses the top safe area.
  const maxListHeight = Math.min(
    OVERFLOW_MENU_MAX_LIST_HEIGHT,
    Math.max(0, availableMenuHeight - 76),
  );
  const hairlineColor = isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(15, 23, 42, 0.08)";

  const entering = reduceMotion
    ? FadeIn.duration(120).reduceMotion(ReduceMotion.System)
    : ZoomIn.duration(200)
        .easing(Easing.out(Easing.cubic))
        .withInitialValues({ transform: [{ scale: 0.9 }] });
  const exiting = reduceMotion
    ? FadeOut.duration(100).reduceMotion(ReduceMotion.System)
    : ZoomOut.duration(140)
        .easing(Easing.in(Easing.cubic))
        .withInitialValues({ transform: [{ scale: 1 }] });

  const handleSelect = (target: HomeDockSlotTarget) => {
    void Haptics.selectionAsync().catch(() => undefined);
    props.onClose();
    props.onSelect(target);
  };

  return (
    <OverlayPortal>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Pressable
          testID="home-dock-overflow-dismiss"
          accessibilityRole="button"
          accessibilityLabel={gt`Dismiss menu`}
          onPress={props.onClose}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          entering={entering}
          exiting={exiting}
          style={[
            styles.anchoredContainer,
            {
              left,
              bottom,
              width: barWidth,
              maxHeight: availableMenuHeight,
            },
          ]}
        >
          <GlassMenuContainer isDark={isDark} radius={28} backdrop={props.backdrop}>
            <View accessibilityRole="menu" style={styles.overflowInner}>
              {props.items.length > 0 ? (
                <>
                  <ScrollView
                    bounces={false}
                    showsVerticalScrollIndicator={false}
                    style={{ maxHeight: maxListHeight }}
                    contentContainerStyle={styles.listGap}
                  >
                    {props.items.map((item) => (
                      <MenuOptionRow
                        key={item.key}
                        option={item}
                        isDark={isDark}
                        rowHeight={48}
                        borderRadius={20}
                        onPress={() => handleSelect(item.target)}
                      />
                    ))}
                  </ScrollView>
                  <View style={[styles.hairline, { backgroundColor: hairlineColor }]} />
                </>
              ) : null}
              <MenuOptionRow
                option={props.settingsItem}
                isDark={isDark}
                rowHeight={48}
                borderRadius={20}
                onPress={() => handleSelect(props.settingsItem.target)}
              />
            </View>
          </GlassMenuContainer>
        </Animated.View>
      </View>
    </OverlayPortal>
  );
}

/** Slot 2/3 long-press pure replacement popover (zero header chrome, zero extra entries). */
export function HomeDockSlotReplaceMenu(props: {
  readonly open: boolean;
  readonly anchorRect: HomeDockAnchorRect | null;
  readonly options: readonly HomeDockMenuOption[];
  readonly backdrop: AndroidGlassBackdropHandle | null;
  readonly onSelect: (target: HomeDockSlotTarget) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const reduceMotion = useReduceMotionEnabled();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();

  useHardwareBack(props.open, () => {
    props.onClose();
    return true;
  });

  if (!props.open || props.options.length === 0) return null;

  const isDark = colorScheme === "dark";
  const width = Math.min(REPLACE_POPOVER_WIDTH, window.width - SCREEN_EDGE_MARGIN * 2);
  const anchorCenterX = props.anchorRect
    ? props.anchorRect.x + props.anchorRect.width / 2
    : window.width / 2;
  const left = Math.min(
    Math.max(anchorCenterX - width / 2, SCREEN_EDGE_MARGIN),
    Math.max(SCREEN_EDGE_MARGIN, window.width - width - SCREEN_EDGE_MARGIN),
  );
  const bottom = props.anchorRect
    ? Math.max(
        Platform.OS === "ios" ? 72 : insets.bottom + 76,
        window.height - props.anchorRect.y + REPLACE_POPOVER_GAP,
      )
    : Math.max(insets.bottom + 84, 96);
  const availableMenuHeight = Math.max(0, window.height - bottom - insets.top - 8);
  // Cap scroll height to the space between the anchor and the top safe area in short landscape windows.
  const maxListHeight = Math.min(
    REPLACE_MENU_MAX_LIST_HEIGHT,
    Math.max(0, availableMenuHeight - 16),
  );

  const entering = reduceMotion
    ? FadeIn.duration(110).reduceMotion(ReduceMotion.System)
    : ZoomIn.duration(160)
        .easing(Easing.out(Easing.cubic))
        .withInitialValues({ transform: [{ scale: 0.94 }] });
  const exiting = reduceMotion
    ? FadeOut.duration(90).reduceMotion(ReduceMotion.System)
    : FadeOut.duration(110);

  const handleSelect = (target: HomeDockSlotTarget) => {
    void Haptics.selectionAsync().catch(() => undefined);
    props.onClose();
    props.onSelect(target);
  };

  return (
    <OverlayPortal>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Pressable
          testID="home-dock-replace-dismiss"
          accessibilityRole="button"
          accessibilityLabel={gt`Dismiss menu`}
          onPress={props.onClose}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isDark ? "rgba(0, 0, 0, 0.24)" : "rgba(10, 10, 10, 0.05)" },
          ]}
        />
        <Animated.View
          entering={entering}
          exiting={exiting}
          style={[
            styles.anchoredContainer,
            {
              left,
              bottom,
              width,
              maxHeight: availableMenuHeight,
            },
          ]}
        >
          <GlassMenuContainer isDark={isDark} radius={22} backdrop={props.backdrop}>
            <View accessibilityRole="menu" style={styles.replaceInner}>
              <ScrollView
                bounces={false}
                showsVerticalScrollIndicator={false}
                style={{ maxHeight: maxListHeight }}
                contentContainerStyle={styles.listGap}
              >
                {props.options.map((option) => (
                  <MenuOptionRow
                    key={option.key}
                    option={option}
                    isDark={isDark}
                    rowHeight={46}
                    borderRadius={15}
                    onPress={() => handleSelect(option.target)}
                  />
                ))}
              </ScrollView>
            </View>
          </GlassMenuContainer>
        </Animated.View>
      </View>
    </OverlayPortal>
  );
}

const styles = StyleSheet.create({
  anchoredContainer: {
    position: "absolute",
  },
  overflowInner: {
    padding: 8,
    gap: 2,
  },
  replaceInner: {
    padding: 6,
    gap: 2,
  },
  listGap: {
    gap: 2,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
    marginVertical: 3,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 11,
  },
  menuRowIcon: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  menuRowText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
});

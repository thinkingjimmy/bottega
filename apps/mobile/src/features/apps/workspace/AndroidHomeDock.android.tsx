/**
 * [INPUT]: Active home destination, safe area inset, enabled tabs, and compose/navigation handlers.
 * [OUTPUT]: Floating iOS-style bottom dock (Chats/Settings capsule pill + separate New chat circle) on Android.
 * [POS]: Unifies Android Chats and Settings home bottom tabs with the iOS WorkspaceTabDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Platform, Pressable, View, type ViewStyle } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { cn } from "../../../lib/cn";
import { useWorkspaceConnectionState } from "../../../state/workspace";
import { useSoftKeyboardShowing } from "../../keyboard/useSoftKeyboardShowing";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";
import {
  ANDROID_HOME_DOCK_BOTTOM_GAP,
  ANDROID_HOME_DOCK_HEIGHT,
  ANDROID_HOME_TAB_ICONS,
  resolveAndroidHomeDockState,
} from "./androidHomeDock.logic";
import type { AndroidHomeDockProps } from "./AndroidHomeDock";

const LIGHT_DOCK_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 2, blurRadius: 6, color: "rgba(0, 0, 0, 0.06)" },
    { offsetX: 0, offsetY: 6, blurRadius: 18, color: "rgba(0, 0, 0, 0.1)" },
  ],
} satisfies ViewStyle;

const DARK_DOCK_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 4, blurRadius: 14, color: "rgba(0, 0, 0, 0.32)" },
    { offsetX: 0, offsetY: 8, blurRadius: 24, color: "rgba(0, 0, 0, 0.24)" },
  ],
} satisfies ViewStyle;

export function AndroidHomeDock(props: AndroidHomeDockProps) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const enabledTabs = useEnabledNavigationTabs();
  const keyboardVisible = useSoftKeyboardShowing();
  const connectionState = useWorkspaceConnectionState();

  if (props.hidden || keyboardVisible) return null;

  const dock = resolveAndroidHomeDockState({
    enabledTabs,
    selectedTab: props.selectedTab,
  });
  const canCompose = props.canCompose ?? connectionState.hasReadyEnvironment;
  const isDark = colorScheme === "dark";
  const supportsShadow = Number(Platform.Version) >= 28;
  const surfaceClassName = isDark
    ? "border border-foreground/[0.14] bg-glass-fallback"
    : "border border-foreground/[0.08] bg-card-alt";
  const surfaceShadow = supportsShadow
    ? isDark
      ? DARK_DOCK_SHADOW
      : LIGHT_DOCK_SHADOW
    : undefined;
  const activeTabClassName = isDark ? "bg-foreground/[0.14]" : "bg-foreground/[0.08]";

  return (
    <View
      pointerEvents="box-none"
      className="absolute inset-x-0 z-10 flex-row items-center justify-between gap-3 px-4"
      style={{ bottom: Math.max(props.bottom, 4) + ANDROID_HOME_DOCK_BOTTOM_GAP }}
    >
      <View
        accessibilityRole="tablist"
        className={cn("flex-1 flex-row items-center rounded-full p-1", surfaceClassName)}
        style={[
          {
            height: ANDROID_HOME_DOCK_HEIGHT,
            maxWidth: dock.tabPillMaxWidth,
          },
          surfaceShadow,
        ]}
      >
        {dock.tabs.map((tab) => {
          const selected = dock.selected === tab;
          const icon = selected
            ? ANDROID_HOME_TAB_ICONS[tab].selected
            : ANDROID_HOME_TAB_ICONS[tab].default;
          const label =
            tab === "threads"
              ? gt({ context: "navigation tab, list of chat threads" })`Chats`
              : gt`Settings`;
          return (
            <Pressable
              key={tab}
              testID={tab === "threads" ? "android-home-chats" : "android-home-settings"}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => {
                if (!selected) props.onSelectTab(tab);
              }}
              className={cn(
                "h-full flex-1 items-center justify-center rounded-full",
                selected ? activeTabClassName : "active:bg-foreground/[0.05]",
              )}
            >
              <SymbolView
                name={icon}
                size={23}
                tintColorClassName={selected ? "accent-foreground" : "accent-icon-muted"}
                type="monochrome"
              />
            </Pressable>
          );
        })}
      </View>

      {dock.showCompose ? (
        <Pressable
          testID="thread-home-new-thread"
          accessibilityRole="button"
          accessibilityLabel={gt`New chat`}
          accessibilityState={{ disabled: !canCompose }}
          disabled={!canCompose}
          onPress={props.onNewThread}
          className={cn(
            "items-center justify-center rounded-full active:opacity-70",
            surfaceClassName,
            !canCompose && "opacity-45",
          )}
          style={[
            {
              width: ANDROID_HOME_DOCK_HEIGHT,
              height: ANDROID_HOME_DOCK_HEIGHT,
            },
            surfaceShadow,
          ]}
        >
          <SymbolView
            name="square.and.pencil"
            size={22}
            tintColorClassName="accent-icon"
            type="monochrome"
          />
        </Pressable>
      ) : null}
    </View>
  );
}

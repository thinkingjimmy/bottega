/**
 * [INPUT]: Active home destination, safe area inset, enabled tabs, blur target context, and compose/navigation handlers.
 * [OUTPUT]: Frosted-glass floating bottom dock (Chats, Pull requests, Issues, Settings capsule pill with sliding indicator + New chat circle) on Android.
 * [POS]: Unifies Android home bottom tabs across Chats, Pull requests, Issues, and Settings with the iOS Liquid Glass WorkspaceTabDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlurTargetView, BlurView } from "expo-blur";
import { useGT } from "gt-react-native";
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import { I18nManager, Platform, Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { cn } from "../../../lib/cn";
import { useWorkspaceConnectionState } from "../../../state/workspace";
import { useSoftKeyboardShowing } from "../../keyboard/useSoftKeyboardShowing";
import { useAndroidWorkspaceRoot } from "../../layout/workspace/AndroidWorkspaceTabsProvider";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";
import { useWorkspaceTabsSelector } from "../../layout/workspace/WorkspaceTabsContext";
import {
  ANDROID_HOME_DOCK_BOTTOM_GAP,
  ANDROID_HOME_DOCK_HEIGHT,
  ANDROID_HOME_TAB_ICONS,
  isAndroidHomePrimaryTab,
  resolveAndroidHomeDockState,
  supportsAndroidHomeDockLiveBlur,
  type AndroidHomeDockTab,
} from "./androidHomeDock.logic";
import type { AndroidHomeDockHostProps, AndroidHomeDockProps } from "./AndroidHomeDock";

type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

const AndroidHomeDockBlurTargetContext = createContext<BlurTargetRef | null>(null);

const DOCK_RADIUS = ANDROID_HOME_DOCK_HEIGHT / 2;
const DOCK_INNER_PADDING = 4;
const INDICATOR_RADIUS = (ANDROID_HOME_DOCK_HEIGHT - DOCK_INNER_PADDING * 2) / 2;
const SPRING_CONFIG = { damping: 24, stiffness: 300, mass: 0.72 } as const;

let lastSelectedHomeDockTab: AndroidHomeDockTab | null = null;

function readLastSelectedHomeDockTab(): AndroidHomeDockTab | null {
  return lastSelectedHomeDockTab;
}

function swapSelectedHomeDockTab(next: AndroidHomeDockTab): AndroidHomeDockTab | null {
  const previous = lastSelectedHomeDockTab;
  lastSelectedHomeDockTab = next;
  return previous;
}

const LIGHT_DOCK_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 2, blurRadius: 8, color: "rgba(0, 0, 0, 0.05)" },
    { offsetX: 0, offsetY: 8, blurRadius: 24, color: "rgba(0, 0, 0, 0.09)" },
  ],
} satisfies ViewStyle;

const DARK_DOCK_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 4, blurRadius: 14, color: "rgba(0, 0, 0, 0.36)" },
    { offsetX: 0, offsetY: 10, blurRadius: 26, color: "rgba(0, 0, 0, 0.26)" },
  ],
} satisfies ViewStyle;

function FrostedGlassCapsule(props: {
  readonly isDark: boolean;
  readonly blurTarget: BlurTargetRef | null;
  readonly radius: number;
  readonly style?: ViewStyle;
  readonly children: ReactNode;
}) {
  const apiLevel = Number(Platform.Version);
  const supportsShadow = apiLevel >= 28;
  const liveBlur = supportsAndroidHomeDockLiveBlur(apiLevel) && props.blurTarget !== null;
  const shadowStyle = supportsShadow
    ? props.isDark
      ? DARK_DOCK_SHADOW
      : LIGHT_DOCK_SHADOW
    : undefined;
  const outerBorderColor = props.isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.07)";
  const fallbackFill = props.isDark ? "rgba(38, 38, 42, 0.92)" : "rgba(252, 252, 253, 0.92)";
  const liveGlazeFill = props.isDark ? "rgba(24, 24, 28, 0.18)" : "rgba(255, 255, 255, 0.16)";
  const specularRimStyle: ViewStyle = props.isDark
    ? {
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.10)",
        borderTopColor: "rgba(255, 255, 255, 0.26)",
        borderBottomColor: "rgba(255, 255, 255, 0.05)",
      }
    : {
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.72)",
        borderTopColor: "rgba(255, 255, 255, 0.98)",
        borderBottomColor: "rgba(255, 255, 255, 0.42)",
      };

  return (
    <View
      style={[
        {
          borderRadius: props.radius,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: outerBorderColor,
        },
        shadowStyle,
        props.style,
      ]}
    >
      <View
        style={{
          flex: 1,
          borderRadius: props.radius,
          overflow: "hidden",
          backgroundColor: liveBlur ? "transparent" : fallbackFill,
        }}
      >
        {liveBlur ? (
          <BlurView
            pointerEvents="none"
            blurTarget={props.blurTarget ?? undefined}
            blurMethod="dimezisBlurViewSdk31Plus"
            intensity={props.isDark ? 62 : 56}
            blurReductionFactor={3}
            tint={props.isDark ? "systemUltraThinMaterialDark" : "default"}
            style={[StyleSheet.absoluteFill, { borderRadius: props.radius }]}
          />
        ) : null}
        {liveBlur ? (
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: liveGlazeFill }]}
          />
        ) : null}
        {props.children}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: props.radius }, specularRimStyle]}
        />
      </View>
    </View>
  );
}

export function AndroidHomeDockHost(props: AndroidHomeDockHostProps) {
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  return (
    <View testID={props.testID} className={cn("flex-1", props.className)}>
      <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
        {props.children}
      </BlurTargetView>
      <AndroidHomeDockBlurTargetContext value={blurTargetRef}>
        {props.dock}
      </AndroidHomeDockBlurTargetContext>
      {props.overlay}
    </View>
  );
}

export function AndroidHomeDock(props: AndroidHomeDockProps) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const enabledTabs = useEnabledNavigationTabs();
  const keyboardVisible = useSoftKeyboardShowing();
  const connectionState = useWorkspaceConnectionState();
  const reduceMotion = useReduceMotionEnabled();
  const blurTarget = use(AndroidHomeDockBlurTargetContext);
  const workspaceRoot = useAndroidWorkspaceRoot();
  const selectedWorkspaceTab = useWorkspaceTabsSelector((state) => state.selectedTab);

  const dock = resolveAndroidHomeDockState({
    enabledTabs,
    selectedTab: props.selectedTab,
  });
  const activeIndex = Math.max(0, dock.tabs.indexOf(dock.selected));
  const workspaceSelectedTab: AndroidHomeDockTab = workspaceRoot
    ? workspaceRoot.settingsOpen
      ? "settings"
      : isAndroidHomePrimaryTab(selectedWorkspaceTab)
        ? selectedWorkspaceTab
        : "threads"
    : dock.selected;
  const workspaceIndex = dock.tabs.indexOf(workspaceSelectedTab);
  const targetIndex = workspaceIndex >= 0 ? workspaceIndex : activeIndex;
  const isActiveDock = workspaceSelectedTab === dock.selected;
  const [pillTrackWidth, setPillTrackWidth] = useState(0);
  const tabCount = dock.tabs.length;
  const tabSlotWidth = pillTrackWidth > 0 ? pillTrackWidth / tabCount : 0;
  const direction = I18nManager.isRTL ? -1 : 1;

  const initialIndex = (() => {
    const previousTab = readLastSelectedHomeDockTab();
    if (reduceMotion || previousTab === null) return targetIndex;
    const previousIndex = dock.tabs.indexOf(previousTab);
    return previousIndex >= 0 ? previousIndex : targetIndex;
  })();
  const indicatorProgress = useSharedValue(initialIndex);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the sliding active glass pill across Chats/Settings switches and retained docks
  useEffect(() => {
    if (props.hidden || keyboardVisible) return;
    if (!isActiveDock) {
      // Keep a retained background dock aligned with the active workspace destination so returning slides back.
      indicatorProgress.set(targetIndex);
      return;
    }
    const previousTab = swapSelectedHomeDockTab(dock.selected);
    if (reduceMotion) {
      indicatorProgress.set(activeIndex);
      return;
    }
    const previousIndex = previousTab === null ? -1 : dock.tabs.indexOf(previousTab);
    if (previousIndex >= 0 && previousIndex !== activeIndex) {
      indicatorProgress.set(previousIndex);
    }
    indicatorProgress.set(withSpring(activeIndex, SPRING_CONFIG));
  }, [
    activeIndex,
    dock.selected,
    dock.tabs,
    indicatorProgress,
    isActiveDock,
    keyboardVisible,
    props.hidden,
    reduceMotion,
    targetIndex,
  ]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorProgress.value * tabSlotWidth * direction }],
  }));

  if (props.hidden || keyboardVisible) return null;

  const canCompose = props.canCompose ?? connectionState.hasReadyEnvironment;
  const isDark = colorScheme === "dark";
  const indicatorSurfaceStyle: ViewStyle = isDark
    ? {
        backgroundColor: "rgba(255, 255, 255, 0.17)",
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: "rgba(255, 255, 255, 0.14)",
        borderTopColor: "rgba(255, 255, 255, 0.24)",
      }
    : {
        backgroundColor: "rgba(15, 23, 42, 0.085)",
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: "rgba(255, 255, 255, 0.58)",
      };

  return (
    <View
      pointerEvents="box-none"
      className="absolute inset-x-0 z-10 flex-row items-center justify-between gap-3 px-5"
      style={{ bottom: Math.max(props.bottom, 4) + ANDROID_HOME_DOCK_BOTTOM_GAP }}
    >
      <FrostedGlassCapsule
        isDark={isDark}
        blurTarget={blurTarget}
        radius={DOCK_RADIUS}
        style={{
          flex: 1,
          height: ANDROID_HOME_DOCK_HEIGHT,
          maxWidth: dock.tabPillMaxWidth,
        }}
      >
        <View
          accessibilityRole="tablist"
          className="h-full flex-1 flex-row items-center"
          style={{ padding: DOCK_INNER_PADDING }}
          onLayout={(event) => {
            const nextWidth = Math.max(0, event.nativeEvent.layout.width - DOCK_INNER_PADDING * 2);
            if (nextWidth > 0 && Math.abs(nextWidth - pillTrackWidth) > 0.5) {
              setPillTrackWidth(nextWidth);
            }
          }}
        >
          {tabSlotWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                {
                  position: "absolute",
                  top: DOCK_INNER_PADDING,
                  bottom: DOCK_INNER_PADDING,
                  start: DOCK_INNER_PADDING,
                  width: tabSlotWidth,
                  borderRadius: INDICATOR_RADIUS,
                },
                indicatorSurfaceStyle,
                indicatorStyle,
              ]}
            />
          ) : null}
          {dock.tabs.map((tab) => {
            const selected = dock.selected === tab;
            const icon = selected
              ? ANDROID_HOME_TAB_ICONS[tab].selected
              : ANDROID_HOME_TAB_ICONS[tab].default;
            const label =
              tab === "threads"
                ? gt({ context: "navigation tab, list of chat threads" })`Chats`
                : tab === "pullRequests"
                  ? gt`Pull requests`
                  : tab === "issues"
                    ? gt({ context: "navigation tab, issues from an issue tracker" })`Issues`
                    : gt`Settings`;
            const testID =
              tab === "threads"
                ? "android-home-chats"
                : tab === "pullRequests"
                  ? "android-home-pull-requests"
                  : tab === "issues"
                    ? "android-home-issues"
                    : "android-home-settings";
            return (
              <Pressable
                key={tab}
                testID={testID}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
                onPress={() => {
                  if (!selected) props.onSelectTab(tab);
                }}
                className={cn(
                  "h-full flex-1 items-center justify-center rounded-full",
                  !selected && "active:bg-foreground/[0.04]",
                )}
              >
                <SymbolView
                  name={icon}
                  size={22}
                  tintColorClassName={selected ? "accent-foreground" : "accent-icon-muted"}
                  type="monochrome"
                />
              </Pressable>
            );
          })}
        </View>
      </FrostedGlassCapsule>

      {dock.showCompose ? (
        <FrostedGlassCapsule
          isDark={isDark}
          blurTarget={blurTarget}
          radius={DOCK_RADIUS}
          style={{
            width: ANDROID_HOME_DOCK_HEIGHT,
            height: ANDROID_HOME_DOCK_HEIGHT,
            opacity: canCompose ? 1 : 0.45,
          }}
        >
          <Pressable
            testID="thread-home-new-thread"
            accessibilityRole="button"
            accessibilityLabel={gt`New chat`}
            accessibilityState={{ disabled: !canCompose }}
            disabled={!canCompose}
            onPress={props.onNewThread}
            className="flex-1 items-center justify-center rounded-full active:bg-foreground/[0.06]"
          >
            <SymbolView
              name="square.and.pencil"
              size={21}
              tintColorClassName="accent-foreground"
              type="monochrome"
            />
          </Pressable>
        </FrostedGlassCapsule>
      ) : null}
    </View>
  );
}

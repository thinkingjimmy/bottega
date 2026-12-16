/**
 * [INPUT]: Active home destination, safe area inset, enabled tabs, glass backdrop context, and compose/navigation handlers.
 * [OUTPUT]: Liquid Glass floating bottom dock (1 fixed Chats + 2 replaceable direct slots + E2 Slot 4 long-press switcher + New chat circle) on Android.
 * [POS]: Unifies Android home bottom tabs across Chats, Pull requests, Issues, and Settings with API 33+ AGSL Liquid Glass and iOS parity.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import {
  createContext,
  use,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import { I18nManager, Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type AnimatedStyle,
} from "react-native-reanimated";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { cn } from "../../../lib/cn";
import { useWorkspaceConnectionState } from "../../../state/workspace";
import { useSoftKeyboardShowing } from "../../keyboard/useSoftKeyboardShowing";
import { useAndroidWorkspaceRoot } from "../../layout/workspace/AndroidWorkspaceTabsProvider";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";
import { useWorkspaceTabsSelector } from "../../layout/workspace/WorkspaceTabsContext";
import type { AndroidHomeDockHostProps, AndroidHomeDockProps } from "./AndroidHomeDock";
import {
  AndroidLiquidGlassBackdropHost,
  AndroidLiquidGlassCapsule,
  type AndroidGlassBackdropHandle,
} from "./AndroidLiquidGlass";
import {
  ANDROID_HOME_DOCK_BOTTOM_GAP,
  ANDROID_HOME_DOCK_HEIGHT,
  isAndroidHomePrimaryTab,
  type AndroidHomeDockTab,
} from "./androidHomeDock.logic";
import {
  HomeDockOverflowMenu,
  HomeDockSlotReplaceMenu,
  type HomeDockAnchorRect,
} from "./HomeDockMenus";
import { useHomeDockSlots } from "./useHomeDockSlots";
import { triggerSpaceCreate } from "../space/spaceCreateTrigger";

const AndroidHomeDockBackdropContext = createContext<AndroidGlassBackdropHandle | null>(null);

const DOCK_RADIUS = ANDROID_HOME_DOCK_HEIGHT / 2;
const DOCK_INNER_PADDING = 4;
const INDICATOR_RADIUS = (ANDROID_HOME_DOCK_HEIGHT - DOCK_INNER_PADDING * 2) / 2;
const SPRING_CONFIG = { damping: 24, stiffness: 300, mass: 0.72 } as const;
const LONG_PRESS_DELAY_MS = 280;

let lastSelectedHomeDockKey: string | null = null;

function readLastSelectedHomeDockKey(): string | null {
  return lastSelectedHomeDockKey;
}

function swapSelectedHomeDockKey(next: string): string | null {
  const previous = lastSelectedHomeDockKey;
  lastSelectedHomeDockKey = next;
  return previous;
}

function measureViewRect(
  ref: RefObject<ComponentRef<typeof View> | null>,
  onMeasured: (rect: HomeDockAnchorRect) => void,
) {
  const node = ref.current;
  if (!node || typeof node.measureInWindow !== "function") {
    onMeasured({ x: 20, y: 720, width: 288, height: ANDROID_HOME_DOCK_HEIGHT });
    return;
  }
  node.measureInWindow((x, y, width, height) => {
    if (width > 0 && height > 0) {
      onMeasured({ x, y, width, height });
    } else {
      onMeasured({ x: 20, y: 720, width: 288, height: ANDROID_HOME_DOCK_HEIGHT });
    }
  });
}

export function AndroidHomeDockHost(props: AndroidHomeDockHostProps) {
  const backdropId = useId();
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const backdropHandle = useMemo<AndroidGlassBackdropHandle>(
    () => ({ backdropId, blurTargetRef }),
    [backdropId],
  );
  return (
    <View testID={props.testID} className={cn("flex-1", props.className)}>
      <AndroidLiquidGlassBackdropHost backdropId={backdropId} blurTargetRef={blurTargetRef}>
        {props.children}
      </AndroidLiquidGlassBackdropHost>
      <AndroidHomeDockBackdropContext value={backdropHandle}>
        {props.dock}
      </AndroidHomeDockBackdropContext>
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
  const backdrop = use(AndroidHomeDockBackdropContext);
  const workspaceRoot = useAndroidWorkspaceRoot();
  const selectedWorkspaceTab = useWorkspaceTabsSelector((state) => state.selectedTab);

  const {
    dock,
    overflowOptions,
    getReplaceOptions,
    openTarget,
    replaceSlot,
    selectOverflowOption,
  } = useHomeDockSlots({
    enabledTabs,
    selectedTab: props.selectedTab,
    settingsOpen: props.selectedTab === "settings",
    onSelectTab: props.onSelectTab,
  });

  const activeIndex = dock.activeIndex;
  const activeKey = dock.slots[activeIndex]?.key ?? "tab:settings";
  const workspaceSelectedTab: AndroidHomeDockTab = workspaceRoot
    ? workspaceRoot.settingsOpen
      ? "settings"
      : isAndroidHomePrimaryTab(selectedWorkspaceTab)
        ? selectedWorkspaceTab
        : "threads"
    : props.selectedTab;
  const workspaceTargetKey = `tab:${workspaceSelectedTab}`;
  const workspaceSlotIndex = dock.slots.findIndex((slot) => slot.key === workspaceTargetKey);
  const targetIndex = workspaceSlotIndex >= 0 ? workspaceSlotIndex : dock.slots.length - 1;
  const isActiveDock = workspaceSelectedTab === props.selectedTab;

  const [pillTrackWidth, setPillTrackWidth] = useState(0);
  const tabCount = dock.slots.length;
  const tabSlotWidth = pillTrackWidth > 0 ? pillTrackWidth / tabCount : 0;
  const direction = I18nManager.isRTL ? -1 : 1;

  const initialIndex = (() => {
    const previousKey = readLastSelectedHomeDockKey();
    if (reduceMotion || previousKey === null) return targetIndex;
    const previousIndex = dock.slots.findIndex((slot) => slot.key === previousKey);
    return previousIndex >= 0 ? previousIndex : targetIndex;
  })();
  const indicatorProgress = useSharedValue(initialIndex);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the sliding active glass pill across Chats/Settings switches and retained docks
  useEffect(() => {
    if (props.hidden || keyboardVisible) return;
    if (!isActiveDock) {
      indicatorProgress.set(targetIndex);
      return;
    }
    const previousKey = swapSelectedHomeDockKey(activeKey);
    if (reduceMotion) {
      indicatorProgress.set(activeIndex);
      return;
    }
    const previousIndex =
      previousKey === null ? -1 : dock.slots.findIndex((slot) => slot.key === previousKey);
    if (previousIndex >= 0 && previousIndex !== activeIndex) {
      indicatorProgress.set(previousIndex);
    }
    indicatorProgress.set(withSpring(activeIndex, SPRING_CONFIG));
  }, [
    activeIndex,
    activeKey,
    dock.slots,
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

  return (
    <AndroidHomeDockSurface
      selectedTab={props.selectedTab}
      bottom={props.bottom}
      canCompose={canCompose}
      isDark={isDark}
      backdrop={backdrop}
      dock={dock}
      overflowOptions={overflowOptions}
      getReplaceOptions={getReplaceOptions}
      openTarget={openTarget}
      replaceSlot={replaceSlot}
      selectOverflowOption={selectOverflowOption}
      onNewThread={props.onNewThread}
      tabSlotWidth={tabSlotWidth}
      pillTrackWidth={pillTrackWidth}
      onMeasurePillTrackWidth={setPillTrackWidth}
      indicatorStyle={indicatorStyle}
      newChatLabel={gt`New chat`}
      createSpaceLabel={gt`Create`}
    />
  );
}

function AndroidHomeDockSurface(props: {
  readonly selectedTab: AndroidHomeDockTab;
  readonly bottom: number;
  readonly canCompose: boolean;
  readonly isDark: boolean;
  readonly backdrop: AndroidGlassBackdropHandle | null;
  readonly dock: ReturnType<typeof useHomeDockSlots>["dock"];
  readonly overflowOptions: ReturnType<typeof useHomeDockSlots>["overflowOptions"];
  readonly getReplaceOptions: ReturnType<typeof useHomeDockSlots>["getReplaceOptions"];
  readonly openTarget: ReturnType<typeof useHomeDockSlots>["openTarget"];
  readonly replaceSlot: ReturnType<typeof useHomeDockSlots>["replaceSlot"];
  readonly selectOverflowOption: ReturnType<typeof useHomeDockSlots>["selectOverflowOption"];
  readonly onNewThread: () => void;
  readonly tabSlotWidth: number;
  readonly pillTrackWidth: number;
  readonly onMeasurePillTrackWidth: (width: number) => void;
  readonly indicatorStyle: AnimatedStyle<ViewStyle>;
  readonly newChatLabel: string;
  readonly createSpaceLabel: string;
}) {
  const dockBarRef = useRef<ComponentRef<typeof View> | null>(null);
  const direct0Ref = useRef<ComponentRef<typeof View> | null>(null);
  const direct1Ref = useRef<ComponentRef<typeof View> | null>(null);

  const [overflowOpen, setOverflowOpen] = useState(false);
  const [overflowBarRect, setOverflowBarRect] = useState<HomeDockAnchorRect | null>(null);
  const [replaceState, setReplaceState] = useState<{
    readonly slotIndex: 0 | 1;
    readonly anchorRect: HomeDockAnchorRect;
  } | null>(null);

  const {
    backdrop,
    canCompose,
    createSpaceLabel,
    dock,
    getReplaceOptions,
    indicatorStyle,
    isDark,
    newChatLabel,
    onMeasurePillTrackWidth,
    onNewThread,
    openTarget,
    overflowOptions,
    pillTrackWidth,
    replaceSlot,
    selectedTab,
    selectOverflowOption,
    tabSlotWidth,
  } = props;
  const isSpaceTab = selectedTab === "space";
  const showTrailingAction = dock.showCompose || isSpaceTab;
  const trailingActionEnabled = isSpaceTab ? true : canCompose;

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

  const openOverflowSwitcher = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    setReplaceState(null);
    measureViewRect(dockBarRef, (rect) => {
      setOverflowBarRect(rect);
      setOverflowOpen(true);
    });
  };

  const openSlotReplace = (slotIndex: 0 | 1) => {
    const options = getReplaceOptions(slotIndex);
    if (options.length === 0) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    setOverflowOpen(false);
    measureViewRect(slotIndex === 0 ? direct0Ref : direct1Ref, (rect) => {
      setReplaceState({ slotIndex, anchorRect: rect });
    });
  };

  return (
    <>
      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 z-10 flex-row items-center justify-between gap-3 px-5"
        style={{ bottom: Math.max(props.bottom, 4) + ANDROID_HOME_DOCK_BOTTOM_GAP }}
      >
        <View
          ref={dockBarRef}
          collapsable={false}
          style={{
            flex: 1,
            height: ANDROID_HOME_DOCK_HEIGHT,
            maxWidth: dock.tabPillMaxWidth,
            opacity: overflowOpen ? 0 : 1,
          }}
        >
          <AndroidLiquidGlassCapsule
            isDark={isDark}
            backdrop={backdrop}
            radius={DOCK_RADIUS}
            style={{ flex: 1, height: ANDROID_HOME_DOCK_HEIGHT }}
          >
            <View
              accessibilityRole="tablist"
              className="h-full flex-1 flex-row items-center"
              style={{ padding: DOCK_INNER_PADDING }}
              onLayout={(event) => {
                const nextWidth = Math.max(
                  0,
                  event.nativeEvent.layout.width - DOCK_INNER_PADDING * 2,
                );
                if (nextWidth > 0 && Math.abs(nextWidth - pillTrackWidth) > 0.5) {
                  onMeasurePillTrackWidth(nextWidth);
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
              {dock.slots.map((slot) => {
                const selected = slot.active;
                const icon = selected ? slot.selectedIcon : slot.icon;
                const slotRef =
                  slot.slotRole === "direct-0"
                    ? direct0Ref
                    : slot.slotRole === "direct-1"
                      ? direct1Ref
                      : undefined;
                const testID =
                  slot.slotRole === "chats"
                    ? "android-home-chats"
                    : slot.slotRole === "overflow"
                      ? "android-home-settings"
                      : slot.target.kind === "tab" && slot.target.tab === "pullRequests"
                        ? "android-home-pull-requests"
                        : slot.target.kind === "tab" && slot.target.tab === "issues"
                          ? "android-home-issues"
                          : slot.target.kind === "tab" && slot.target.tab === "space"
                            ? "android-home-space"
                            : slot.target.kind === "screen" && slot.target.screen === "apps"
                              ? "android-home-apps"
                              : `android-home-${slot.slotRole}`;
                const isReplacingThisSlot =
                  replaceState !== null &&
                  ((slot.slotRole === "direct-0" && replaceState.slotIndex === 0) ||
                    (slot.slotRole === "direct-1" && replaceState.slotIndex === 1));

                return (
                  <View
                    key={`${slot.slotRole}:${slot.key}`}
                    ref={slotRef}
                    collapsable={false}
                    className="h-full flex-1"
                  >
                    <Pressable
                      testID={testID}
                      accessibilityRole="tab"
                      accessibilityLabel={slot.label}
                      accessibilityState={{ selected }}
                      delayLongPress={LONG_PRESS_DELAY_MS}
                      onPress={() => {
                        if (slot.target.kind === "tab" && slot.target.tab === props.selectedTab) {
                          return;
                        }
                        openTarget(slot.target);
                      }}
                      onLongPress={
                        slot.slotRole === "overflow"
                          ? openOverflowSwitcher
                          : slot.slotRole === "direct-0"
                            ? () => openSlotReplace(0)
                            : slot.slotRole === "direct-1"
                              ? () => openSlotReplace(1)
                              : undefined
                      }
                      className={cn(
                        "h-full flex-1 flex-row items-center justify-center rounded-full",
                        !selected && "active:bg-foreground/[0.04]",
                        isReplacingThisSlot && "bg-foreground/[0.09]",
                      )}
                      style={slot.showSwitcherChevron ? { gap: 2 } : undefined}
                    >
                      <SymbolView
                        name={icon}
                        size={slot.showSwitcherChevron ? 20 : 22}
                        tintColorClassName={selected ? "accent-foreground" : "accent-icon-muted"}
                        type="monochrome"
                      />
                      {slot.showSwitcherChevron ? (
                        <View style={{ opacity: 0.48 }}>
                          <SymbolView
                            name="chevron.up.chevron.down"
                            size={11}
                            tintColorClassName={
                              selected ? "accent-foreground" : "accent-icon-muted"
                            }
                            type="monochrome"
                          />
                        </View>
                      ) : null}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </AndroidLiquidGlassCapsule>
        </View>

        {showTrailingAction ? (
          <AndroidLiquidGlassCapsule
            isDark={isDark}
            backdrop={backdrop}
            radius={DOCK_RADIUS}
            style={{
              width: ANDROID_HOME_DOCK_HEIGHT,
              height: ANDROID_HOME_DOCK_HEIGHT,
              opacity: trailingActionEnabled ? 1 : 0.45,
            }}
          >
            <Pressable
              testID={isSpaceTab ? "space-home-create" : "thread-home-new-thread"}
              accessibilityRole="button"
              accessibilityLabel={isSpaceTab ? createSpaceLabel : newChatLabel}
              accessibilityState={{ disabled: !trailingActionEnabled }}
              disabled={!trailingActionEnabled}
              onPress={isSpaceTab ? triggerSpaceCreate : onNewThread}
              className="flex-1 items-center justify-center rounded-full active:bg-foreground/[0.06]"
            >
              <SymbolView
                name={isSpaceTab ? "plus" : "square.and.pencil"}
                size={isSpaceTab ? 22 : 21}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
            </Pressable>
          </AndroidLiquidGlassCapsule>
        ) : null}
      </View>

      <HomeDockOverflowMenu
        open={overflowOpen}
        barRect={overflowBarRect}
        items={overflowOptions.items}
        settingsItem={overflowOptions.settingsItem}
        backdrop={backdrop}
        onSelect={selectOverflowOption}
        onClose={() => setOverflowOpen(false)}
      />

      <HomeDockSlotReplaceMenu
        open={replaceState !== null}
        anchorRect={replaceState?.anchorRect ?? null}
        options={replaceState ? getReplaceOptions(replaceState.slotIndex) : []}
        backdrop={backdrop}
        onSelect={(target) => {
          if (replaceState) replaceSlot(replaceState.slotIndex, target);
        }}
        onClose={() => setReplaceState(null)}
      />
    </>
  );
}

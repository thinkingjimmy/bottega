/**
 * [INPUT]: Android Threads sidebar state, native scroll gesture, scroll-gate handlers, route visibility, and list empty state.
 * [OUTPUT]: Continuous pull-down controller and surface wrapper that slides the real Android Threads header and list down to reveal the dot-matrix Pinned grid in both compact phones and split-view foldables/tablets.
 * [POS]: Isolates Android pull-down Pinned launcher physics, hardware Back handling, and card opening outside inherited ThreadNavigationSidebar.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useIsFocused } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { GestureDetector, usePanGesture, type NativeGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usePaneRole } from "../../../components/ui/Pane";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { useHardwareBack } from "../../../lib/backHandler";
import { WORKSPACE_PANEL_GUTTER } from "../../../lib/designTokens";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { PINNED_SKY_COLOR, PinnedFloorSky } from "./PinnedFloorSky";
import { PinnedPullDots } from "./PinnedPullDots";
import {
  PINNED_CURTAIN_SHADOW_DARK,
  PINNED_CURTAIN_SHADOW_LIGHT,
  PinnedSecondFloorBody,
  usePinnedCurtainMotion,
} from "./PinnedSecondFloorOverlay";
import {
  PINNED_PARKED_HEADER_HEIGHT,
  rubberBandPullDistance,
  shouldArmPinnedPull,
} from "./pinnedFloor.logic";
import { usePinnedFloorWorkspaceNavigation } from "./pinnedFloorNavigationContext";
import { useOpenPinnedFloorItem } from "./useOpenPinnedFloorItem";

interface AndroidScrollGateHandlers {
  readonly onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

export function useAndroidThreadsPinnedPull<
  TScrollHandlers extends AndroidScrollGateHandlers,
>(options: {
  readonly enabled: boolean;
  readonly visible: boolean;
  readonly isEmpty: boolean;
  readonly scrollGesture: NativeGesture;
  readonly scrollGateHandlers: TScrollHandlers;
}) {
  const { layout } = useAdaptiveWorkspaceLayout();
  const paneRole = usePaneRole();
  const inSidebar = paneRole === "sidebar";
  const isFocused = useIsFocused();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const { hasWorkspaceOverlay } = usePinnedFloorWorkspaceNavigation();

  const [open, setOpen] = useState(false);

  const allowed = tabActive && options.enabled && (!layout.usesSplitView || inSidebar);
  const canStayOpen = allowed && options.visible;
  const [previousCanStayOpen, setPreviousCanStayOpen] = useState(canStayOpen);
  if (previousCanStayOpen !== canStayOpen) {
    setPreviousCanStayOpen(canStayOpen);
    if (!canStayOpen && open) {
      setOpen(false);
    }
  }

  // In Android split view, the sidebar copy of Home is never React Navigation's focused route.
  const surfaceVisible = canStayOpen && !hasWorkspaceOverlay && (inSidebar ? true : isFocused);
  const active = Platform.OS === "android" && surfaceVisible && !open;

  const { openingKey, openError, openCard, resetOpenState } = useOpenPinnedFloorItem(
    open && surfaceVisible,
  );

  const isAtTop = useSharedValue(true);
  const startedAtTop = useSharedValue(false);
  const openingFloor = useSharedValue(false);
  const sheetY = useSharedValue(0);
  const armed = useSharedValue(false);
  const dismissRef = useRef<(() => void) | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps top-of-list state synchronized when the thread list clears to empty
  useEffect(() => {
    if (options.isEmpty) {
      isAtTop.set(true);
    }
  }, [isAtTop, options.isEmpty]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resets Reanimated shared pull values when leaving Threads or closing the second floor
  useEffect(() => {
    if (!allowed || !options.visible) {
      openingFloor.set(false);
      sheetY.set(0);
      armed.set(false);
    } else if (!open) {
      openingFloor.set(false);
    }
  }, [allowed, armed, open, openingFloor, options.visible, sheetY]);

  const triggerArmedHaptic = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  }, []);

  const openFloor = useCallback(() => {
    setOpen(true);
  }, []);

  const finishClose = useCallback(() => {
    resetOpenState();
    setOpen(false);
  }, [resetOpenState]);

  const registerDismiss = useCallback((fn: (() => void) | null) => {
    dismissRef.current = fn;
  }, []);

  useHardwareBack(open && surfaceVisible, () => {
    if (dismissRef.current) {
      dismissRef.current();
    } else {
      finishClose();
    }
    return true;
  });

  const { scrollGateHandlers } = options;
  const scrollHandlers = useMemo(
    () => ({
      ...scrollGateHandlers,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
        scrollGateHandlers.onScroll(event);
        isAtTop.set(event.nativeEvent.contentOffset.y <= 2);
      },
    }),
    [isAtTop, scrollGateHandlers],
  );

  const pullPan = usePanGesture({
    enabled: active,
    activeOffsetY: 14,
    failOffsetY: -6,
    failOffsetX: [-12, 12],
    simultaneousWith: options.scrollGesture,
    onBegin: () => {
      startedAtTop.set(isAtTop.value);
      openingFloor.set(false);
      armed.set(false);
    },
    onUpdate: (event) => {
      if (!startedAtTop.value || !isAtTop.value) {
        if (sheetY.value !== 0) sheetY.set(0);
        return;
      }
      const distance = rubberBandPullDistance(event.translationY);
      sheetY.set(distance);
      if (shouldArmPinnedPull(distance) && !armed.value) {
        armed.set(true);
        runOnJS(triggerArmedHaptic)();
      } else if (!shouldArmPinnedPull(distance) && armed.value) {
        armed.set(false);
      }
    },
    onDeactivate: (event) => {
      const finalPull = sheetY.value;
      const shouldOpen =
        !event.canceled && startedAtTop.value && isAtTop.value && shouldArmPinnedPull(finalPull);
      armed.set(false);
      startedAtTop.set(false);
      if (shouldOpen) {
        openingFloor.set(true);
        runOnJS(openFloor)();
      } else if (finalPull > 0) {
        sheetY.set(withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }));
      }
    },
    onFinalize: () => {
      armed.set(false);
      startedAtTop.set(false);
      if (!openingFloor.value && sheetY.value > 0) {
        sheetY.set(withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }));
      }
    },
  });

  return {
    open,
    surfaceVisible,
    active,
    sheetY,
    pullPan,
    scrollHandlers,
    openingKey,
    openError,
    openCard,
    onDismissStart: resetOpenState,
    finishClose,
    registerDismiss,
  } as const;
}

export type AndroidThreadsPinnedPull = ReturnType<typeof useAndroidThreadsPinnedPull>;

export function AndroidPinnedPullSurface(props: {
  readonly controller: AndroidThreadsPinnedPull;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const { layout } = useAdaptiveWorkspaceLayout();
  const insets = useSafeAreaInsets();
  const { height: toolbarHeight, paddingTop: toolbarPaddingTop } = useToolbarLayout();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReduceMotionEnabled();
  const {
    open,
    surfaceVisible,
    sheetY,
    pullPan,
    openingKey,
    openError,
    openCard,
    onDismissStart,
    finishClose,
    registerDismiss,
  } = props.controller;

  const [measuredSurface, setMeasuredSurface] = useState<{
    readonly width: number;
    readonly height: number;
  }>({ width: 0, height: 0 });

  const surfaceWidth = measuredSurface.width > 0 ? measuredSurface.width : windowWidth;
  const surfaceHeight = measuredSurface.height > 0 ? measuredSurface.height : windowHeight;
  const headerTopPadding = toolbarPaddingTop + (layout.usesSplitView ? WORKSPACE_PANEL_GUTTER : 0);
  const headerRowHeight = Math.max(48, toolbarHeight);
  const parkedHeight = Math.min(
    Math.max(
      headerTopPadding + headerRowHeight + Math.max(insets.bottom, 12),
      PINNED_PARKED_HEADER_HEIGHT + Math.max(insets.bottom, 12),
    ),
    Math.floor(surfaceHeight * 0.34),
  );
  const openOffset = Math.max(200, surfaceHeight - parkedHeight);

  const {
    dismissAnimated,
    panToClose,
    scrollProps,
    floorAnimatedStyle,
    titleAnimatedStyle,
    curtainAnimatedStyle: sheetAnimatedStyle,
  } = usePinnedCurtainMotion({
    open,
    panEnabled: open && surfaceVisible,
    translateY: sheetY,
    openOffset,
    surfaceHeight,
    parkedHeight,
    radiusRange: 40,
    reduceMotion,
    onDismissStart,
    onFinishClose: finishClose,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the animated dismiss handler for Android's hardware Back button
  useEffect(() => {
    registerDismiss(open && surfaceVisible ? dismissAnimated : null);
    return () => registerDismiss(null);
  }, [dismissAnimated, open, registerDismiss, surfaceVisible]);

  const isDark = colorScheme === "dark";
  const [previewing, setPreviewing] = useState(false);
  useAnimatedReaction(
    () => sheetY.value > 0,
    (pulled, previous) => {
      if (pulled !== (previous ?? false)) runOnJS(setPreviewing)(pulled);
    },
  );
  const cardBorder = colors["--color-border"];

  return (
    <GestureDetector gesture={panToClose}>
      <View
        testID={open && surfaceVisible ? "pinned-second-floor" : undefined}
        onLayout={(event) => {
          const nextWidth = Math.floor(event.nativeEvent.layout.width);
          const nextHeight = Math.floor(event.nativeEvent.layout.height);
          if (
            nextWidth > 0 &&
            nextHeight > 0 &&
            (nextWidth !== measuredSurface.width || nextHeight !== measuredSurface.height)
          ) {
            setMeasuredSurface({ width: nextWidth, height: nextHeight });
          }
        }}
        style={[styles.container, { backgroundColor: PINNED_SKY_COLOR }]}
      >
        {(open || previewing) && surfaceVisible ? (
          <View
            style={StyleSheet.absoluteFill}
            pointerEvents={open ? "auto" : "none"}
            importantForAccessibility={open ? "auto" : "no-hide-descendants"}
          >
            <StatusBar barStyle="light-content" />
            <PinnedFloorSky distance={sheetY} reduceMotion={reduceMotion} />
            <PinnedSecondFloorBody
              scrollProps={scrollProps}
              titleAnimatedStyle={titleAnimatedStyle}
              surfaceWidth={surfaceWidth}
              parkedHeight={parkedHeight}
              floorAnimatedStyle={floorAnimatedStyle}
              openingKey={openingKey}
              openError={openError}
              openCard={openCard}
            />
            {!open ? <PinnedPullDots pullDistance={sheetY} restTop={insets.top / 2} /> : null}
          </View>
        ) : null}

        <GestureDetector gesture={pullPan}>
          <Animated.View
            style={[
              styles.sheet,
              open && (isDark ? PINNED_CURTAIN_SHADOW_DARK : PINNED_CURTAIN_SHADOW_LIGHT),
              sheetAnimatedStyle,
            ]}
          >
            {props.children}
            {open && surfaceVisible ? (
              <>
                <View
                  pointerEvents="none"
                  style={[styles.parkedSheetBorder, { backgroundColor: cardBorder }]}
                />
                <Pressable
                  testID="pinned-floor-return-header"
                  accessibilityRole="button"
                  accessibilityLabel={gt`Return to threads`}
                  onPress={dismissAnimated}
                  style={StyleSheet.absoluteFill}
                >
                  <View
                    pointerEvents="none"
                    style={[styles.grabPill, { backgroundColor: colors["--color-foreground"] }]}
                  />
                </Pressable>
              </>
            ) : null}
          </Animated.View>
        </GestureDetector>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: "hidden",
  },
  sheet: {
    flex: 1,
    overflow: "hidden",
  },
  parkedSheetBorder: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
  },
  grabPill: {
    position: "absolute",
    top: 8,
    alignSelf: "center",
    width: 34,
    height: 3.5,
    borderRadius: 999,
    opacity: 0.2,
  },
});

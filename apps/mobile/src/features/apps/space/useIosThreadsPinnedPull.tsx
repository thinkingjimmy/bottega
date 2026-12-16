/**
 * [INPUT]: iOS Threads list scroll lifecycle handlers, top content inset, split-view column width, route visibility, and real header filter state.
 * [OUTPUT]: Composed overscroll pull handlers, active-pull header transition portal, and the Variant A Pinned second-floor overlay for compact phones and split-view iPad/Duo sidebars.
 * [POS]: Isolates Bottega's iOS Threads pull-down Pinned launcher logic outside inherited HomeScreen.tsx and ThreadNavigationSidebar.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useIsFocused } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { use, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from "react-native";
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { OverlayPortal } from "../../../components/ui/OverlayPortal";
import { usePaneRole } from "../../../components/ui/Pane";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { nativeSidebarColumnWidth } from "../../../lib/layout";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { useNativeColumnLayoutMetrics } from "../../../native/native-layout-metrics";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { PinnedPullDots } from "./PinnedPullDots";
import {
  IosPinnedHeaderBar,
  PINNED_CURTAIN_RADIUS,
  PinnedSecondFloorOverlay,
} from "./PinnedSecondFloorOverlay";
import {
  PINNED_PARKED_HEADER_HEIGHT,
  iosPullOverscrollDistance,
  resolveIosScrollTopInset,
  shouldArmPinnedPull,
  type PinnedFloorBounds,
  type PinnedHeaderFilterState,
} from "./pinnedFloor.logic";
import { usePinnedFloorWorkspaceNavigation } from "./pinnedFloorNavigationContext";

const PULL_OVERLAY_REVEAL_MIN = 2;
const PULL_BOUNCE_SETTLE_TIMEOUT_MS = 360;

interface IosScrollGateHandlers {
  readonly onScrollBeginDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  readonly onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  readonly onScrollEndDrag: () => void;
}

/** Keeps vertical overscroll enabled in fallback iOS split sidebars so short lists can pull down into Pinned. */
export function renderIosPinnedSidebarScrollView(props: ScrollViewProps) {
  return <NativeScrollView {...props} alwaysBounceVertical />;
}

export function useIosThreadsPinnedPull<
  TScrollHandlers extends IosScrollGateHandlers = IosScrollGateHandlers,
>(options: {
  readonly enabled: boolean;
  readonly contentTopInset: number;
  readonly visible: boolean;
  readonly headerFilter: PinnedHeaderFilterState;
  /** Explicit sidebar column width when mounted inside an iPad/Duo split sidebar. */
  readonly columnWidth?: number | undefined;
  /** True when mounted in a split-view sidebar (iPadOS 26 native column or iPadOS 18–25 JS column). */
  readonly inSidebar?: boolean | undefined;
  /** Upstream scroll handlers to compose with the pull controller so inherited files stay minimal. */
  readonly scrollGateHandlers: TScrollHandlers;
  /** Optional upstream host ref callback to compose with bounds measurement. */
  readonly upstreamHostRef?: ((node: ComponentRef<typeof View> | null) => void) | undefined;
}) {
  const { layout } = useAdaptiveWorkspaceLayout();
  const columnMetrics = useNativeColumnLayoutMetrics();
  const { height: windowHeight } = useWindowDimensions();
  const paneRole = usePaneRole();
  const inSidebar = options.inSidebar === true || paneRole === "sidebar";
  const isFocused = useIsFocused();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const { hasWorkspaceOverlay } = usePinnedFloorWorkspaceNavigation();

  const allowed = tabActive && options.enabled && (!layout.usesSplitView || inSidebar);
  const surfaceVisible =
    allowed && !hasWorkspaceOverlay && options.visible && (inSidebar ? true : isFocused);
  const active = Platform.OS === "ios" && surfaceVisible;

  const pullDistance = useSharedValue(0);
  const draggingRef = useRef(false);
  const bouncingBackRef = useRef(false);
  const startedAtTopRef = useRef(false);
  const armedHapticFiredRef = useRef(false);
  const latestPullRef = useRef(0);
  const latestTopInsetRef = useRef(options.contentTopInset);
  const bounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hostViewRef = useRef<ComponentRef<typeof View> | null>(null);
  const [measuredLeft, setMeasuredLeft] = useState<number | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const [pullActive, setPullActive] = useState(false);
  const [floorState, setFloorState] = useState<{
    readonly open: boolean;
    readonly initialOffset: number;
  }>({ open: false, initialOffset: 0 });
  const [previousAllowed, setPreviousAllowed] = useState(allowed);

  if (previousAllowed !== allowed) {
    setPreviousAllowed(allowed);
    if (!allowed) {
      if (floorState.open) setFloorState({ open: false, initialOffset: 0 });
      if (pullActive) setPullActive(false);
    }
  }

  const clearBounceTimeout = useCallback(() => {
    if (bounceTimeoutRef.current !== null) {
      clearTimeout(bounceTimeoutRef.current);
      bounceTimeoutRef.current = null;
    }
  }, []);

  const measureHostBounds = useCallback(() => {
    if (!layout.usesSplitView) return;
    const node = hostViewRef.current;
    if (!node || typeof node.measureInWindow !== "function") return;
    node.measureInWindow((x, _y, width) => {
      if (Number.isFinite(x) && width > 0) {
        setMeasuredLeft(Math.max(0, Math.round(x)));
        setMeasuredWidth(Math.round(width));
      }
    });
  }, [layout.usesSplitView]);

  const { upstreamHostRef } = options;
  const bindHost = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      hostViewRef.current = node;
      upstreamHostRef?.(node);
    },
    [upstreamHostRef],
  );

  const resetPull = useCallback(() => {
    clearBounceTimeout();
    draggingRef.current = false;
    bouncingBackRef.current = false;
    startedAtTopRef.current = false;
    armedHapticFiredRef.current = false;
    latestPullRef.current = 0;
    pullDistance.set(withTiming(0, { duration: 140, easing: Easing.out(Easing.cubic) }));
    setPullActive(false);
  }, [clearBounceTimeout, pullDistance]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pull refs, bounce timeout, and Reanimated value when leaving Threads or unmounting
  useEffect(() => {
    if (!allowed || !options.visible) {
      clearBounceTimeout();
      draggingRef.current = false;
      bouncingBackRef.current = false;
      startedAtTopRef.current = false;
      armedHapticFiredRef.current = false;
      latestPullRef.current = 0;
      pullDistance.set(0);
    }
    return () => {
      clearBounceTimeout();
    };
  }, [allowed, clearBounceTimeout, options.visible, pullDistance]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pre-measures split-column window bounds so the first pull portal aligns immediately
  useEffect(() => {
    if (Platform.OS !== "ios" || !layout.usesSplitView || !surfaceVisible) return;
    measureHostBounds();
  }, [layout.usesSplitView, measureHostBounds, surfaceVisible]);

  const pullHeaderStartY = Math.max(0, options.contentTopInset - PINNED_PARKED_HEADER_HEIGHT);

  const beginPullDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>, zeroInset: boolean) => {
      if (!active || floorState.open) return;
      clearBounceTimeout();
      measureHostBounds();
      const topInset = zeroInset
        ? 0
        : resolveIosScrollTopInset(event.nativeEvent.contentInset?.top, options.contentTopInset);
      latestTopInsetRef.current = topInset;
      const offsetFromTop = event.nativeEvent.contentOffset.y + topInset;
      draggingRef.current = true;
      bouncingBackRef.current = false;
      startedAtTopRef.current = offsetFromTop <= 4;
      armedHapticFiredRef.current = false;
      latestPullRef.current = 0;
    },
    [active, clearBounceTimeout, floorState.open, measureHostBounds, options.contentTopInset],
  );

  const updatePullScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>, zeroInset: boolean) => {
      if (!active || floorState.open) {
        if (pullDistance.value !== 0) pullDistance.set(0);
        return;
      }
      if (!draggingRef.current && !bouncingBackRef.current) {
        if (pullDistance.value !== 0) pullDistance.set(0);
        return;
      }
      if (draggingRef.current && !startedAtTopRef.current) {
        if (pullDistance.value !== 0) pullDistance.set(0);
        return;
      }
      const topInset = zeroInset
        ? 0
        : resolveIosScrollTopInset(event.nativeEvent.contentInset?.top, latestTopInsetRef.current);
      latestTopInsetRef.current = topInset;
      const distance = iosPullOverscrollDistance(event.nativeEvent.contentOffset.y, topInset);
      latestPullRef.current = distance;
      pullDistance.set(distance);

      if (bouncingBackRef.current) {
        if (distance <= 1) {
          resetPull();
        }
        return;
      }

      if (distance > PULL_OVERLAY_REVEAL_MIN) {
        setPullActive(true);
      }
      if (shouldArmPinnedPull(distance) && !armedHapticFiredRef.current) {
        armedHapticFiredRef.current = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      } else if (!shouldArmPinnedPull(distance) && armedHapticFiredRef.current) {
        armedHapticFiredRef.current = false;
      }
    },
    [active, floorState.open, pullDistance, resetPull],
  );

  const endPullDrag = useCallback(() => {
    if (!draggingRef.current) return;
    const finalPull = latestPullRef.current;
    const shouldOpen = active && startedAtTopRef.current && shouldArmPinnedPull(finalPull);
    draggingRef.current = false;
    startedAtTopRef.current = false;
    armedHapticFiredRef.current = false;
    if (shouldOpen) {
      clearBounceTimeout();
      bouncingBackRef.current = false;
      latestPullRef.current = 0;
      pullDistance.set(0);
      setPullActive(false);
      setFloorState({ open: true, initialOffset: pullHeaderStartY + finalPull });
      return;
    }
    if (finalPull > PULL_OVERLAY_REVEAL_MIN) {
      bouncingBackRef.current = true;
      clearBounceTimeout();
      bounceTimeoutRef.current = setTimeout(() => {
        resetPull();
      }, PULL_BOUNCE_SETTLE_TIMEOUT_MS);
    } else {
      resetPull();
    }
  }, [active, clearBounceTimeout, pullDistance, pullHeaderStartY, resetPull]);

  const closeFloor = useCallback(() => {
    setFloorState({ open: false, initialOffset: 0 });
  }, []);

  const { scrollGateHandlers } = options;
  const scrollHandlers = useMemo(
    () => ({
      ...scrollGateHandlers,
      onScrollBeginDrag: (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
        scrollGateHandlers.onScrollBeginDrag(event);
        beginPullDrag(event, false);
      },
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
        scrollGateHandlers.onScroll(event);
        updatePullScroll(event, false);
      },
      onScrollEndDrag: (): void => {
        scrollGateHandlers.onScrollEndDrag();
        endPullDrag();
      },
    }),
    [beginPullDrag, endPullDrag, scrollGateHandlers, updatePullScroll],
  );

  const emptyScrollHandlers = useMemo(
    () => ({
      onScrollBeginDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        beginPullDrag(event, true);
      },
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        updatePullScroll(event, true);
      },
      onScrollEndDrag: () => {
        endPullDrag();
      },
    }),
    [beginPullDrag, endPullDrag, updatePullScroll],
  );

  const fallbackColumnWidth =
    options.columnWidth ?? columnMetrics?.width ?? nativeSidebarColumnWidth(layout);
  const columnWidth =
    options.columnWidth ?? columnMetrics?.width ?? measuredWidth ?? fallbackColumnWidth;
  const bounds: PinnedFloorBounds | null = layout.usesSplitView
    ? {
        left: measuredLeft ?? 0,
        top: 0,
        width: columnWidth,
        height: windowHeight,
      }
    : null;

  const overlay = (
    <>
      {active && pullActive && !floorState.open ? (
        <IosPullChromePortal
          pullDistance={pullDistance}
          pullHeaderStartY={pullHeaderStartY}
          headerFilter={options.headerFilter}
          inSidebar={inSidebar}
          bounds={bounds}
        />
      ) : null}
      <PinnedSecondFloorOverlay
        open={floorState.open}
        visible={surfaceVisible}
        initialOffset={floorState.initialOffset}
        restOffset={pullHeaderStartY}
        headerFilter={options.headerFilter}
        inSidebar={inSidebar}
        bounds={bounds}
        onClose={closeFloor}
      />
    </>
  );

  return {
    bindHost,
    scrollHandlers,
    emptyScrollHandlers,
    overlay,
  } as const;
}

function IosPullChromePortal(props: {
  readonly pullDistance: SharedValue<number>;
  readonly pullHeaderStartY: number;
  readonly headerFilter: PinnedHeaderFilterState;
  readonly inSidebar: boolean;
  readonly bounds: PinnedFloorBounds | null;
}) {
  const { pullDistance, pullHeaderStartY, headerFilter, inSidebar, bounds } = props;
  const { colorScheme, colors } = useControlTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();

  const isDark = colorScheme === "dark";
  const floorBackground = isDark ? colors["--color-screen"] : colors["--color-grouped-card"];
  const curtainBackground = inSidebar ? colors["--color-drawer"] : colors["--color-screen"];
  const cardBackground = colors["--color-card"];
  const cardBorder = colors["--color-border"];
  const surfaceWidth = bounds ? bounds.width : windowWidth;

  const containerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      pullDistance.value,
      [PULL_OVERLAY_REVEAL_MIN, 14],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    height: pullHeaderStartY + pullDistance.value + PINNED_CURTAIN_RADIUS,
  }));

  const headerBandAnimatedStyle = useAnimatedStyle(() => {
    const d = pullDistance.value;
    const radius = interpolate(d, [0, 40], [0, PINNED_CURTAIN_RADIUS], Extrapolation.CLAMP);
    return {
      transform: [{ translateY: pullHeaderStartY + d }],
      borderTopLeftRadius: radius,
      borderTopRightRadius: radius,
    };
  });

  const frameStyle = bounds
    ? {
        position: "absolute" as const,
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
        overflow: "hidden" as const,
        zIndex: 40,
      }
    : [StyleSheet.absoluteFill, styles.fullScreenPullFrame];

  return (
    <OverlayPortal>
      <Animated.View pointerEvents="none" style={[frameStyle, containerAnimatedStyle]}>
        <Animated.View
          style={[styles.pullBackdrop, { backgroundColor: floorBackground }, backdropAnimatedStyle]}
        >
          <PinnedPullDots pullDistance={pullDistance} topInset={insets.top} />
        </Animated.View>
        <Animated.View
          style={[
            styles.pullHeaderBand,
            {
              backgroundColor: curtainBackground,
              borderColor: cardBorder,
            },
            headerBandAnimatedStyle,
          ]}
        >
          <IosPinnedHeaderBar
            surfaceWidth={surfaceWidth}
            headerFilter={headerFilter}
            isDark={isDark}
            cardBackground={cardBackground}
            cardBorder={cardBorder}
            foregroundColor={colors["--color-foreground"]}
            grabPillOpacity={0.18}
          />
        </Animated.View>
      </Animated.View>
    </OverlayPortal>
  );
}

const styles = StyleSheet.create({
  fullScreenPullFrame: {
    overflow: "hidden",
    zIndex: 40,
  },
  pullBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
  },
  pullHeaderBand: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: PINNED_PARKED_HEADER_HEIGHT,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
});

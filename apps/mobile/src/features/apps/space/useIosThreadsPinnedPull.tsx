/**
 * [INPUT]: iOS Threads list scroll lifecycle handlers, top content inset, measured real UIKit header brand anchor, split-view column width, route visibility, and real header filter state.
 * [OUTPUT]: Composed overscroll pull handlers, inline pull-dot feedback below the real UIKit navigation bar, synchronized list-slide style, and the Variant A Pinned second-floor overlay for phones and split-view iPad/Duo sidebars.
 * [POS]: Isolates Bottega's iOS Threads pull-down Pinned launcher logic outside inherited HomeScreen.tsx and ThreadNavigationSidebar.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useIsFocused } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import {
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
  type ScrollViewProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type AnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import { usePaneRole } from "../../../components/ui/Pane";
import { nativeSidebarColumnWidth } from "../../../lib/layout";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { useNativeColumnLayoutMetrics } from "../../../native/native-layout-metrics";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { PinnedPullDots } from "./PinnedPullDots";
import { PinnedSecondFloorOverlay } from "./PinnedSecondFloorOverlay";
import {
  iosPullOverscrollDistance,
  resolveIosCurtainSync,
  resolveIosScrollTopInset,
  shouldArmPinnedPull,
  type IosPinnedHeaderAnchor,
  type PinnedFloorBounds,
  type PinnedHeaderFilterState,
} from "./pinnedFloor.logic";
import { useIosPinnedDockProgress } from "./pinnedFloorDockMotion";
import { usePinnedFloorWorkspaceNavigation } from "./pinnedFloorNavigationContext";
import { measureIosThreadsHeaderBrand } from "./pinnedHeaderAnchor";

const PULL_BOUNCE_SETTLE_TIMEOUT_MS = 420;

interface IosScrollGateHandlers {
  readonly onScrollBeginDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  readonly onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  readonly onScrollEndDrag: () => void;
}

/** Keeps vertical overscroll enabled in fallback iOS split sidebars so short lists can pull down into Pinned. */
export function renderIosPinnedSidebarScrollView(props: ScrollViewProps) {
  return <NativeScrollView {...props} alwaysBounceVertical />;
}

/** Attaches Reanimated's native UI-thread scroll offset listener only while the empty ScrollView is mounted. */
function IosScrollOffsetTracker(props: {
  readonly animatedScrollRef: AnimatedRef<ComponentRef<typeof ScrollView>>;
  readonly scrollOffset: SharedValue<number>;
}) {
  useScrollOffset(props.animatedScrollRef, props.scrollOffset);
  return null;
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
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const paneRole = usePaneRole();
  const inSidebar = options.inSidebar === true || paneRole === "sidebar";
  const isFocused = useIsFocused();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const { hasWorkspaceOverlay } = usePinnedFloorWorkspaceNavigation();
  const dockProgress = useIosPinnedDockProgress();

  const allowed = tabActive && options.enabled && (!layout.usesSplitView || inSidebar);
  const surfaceVisible =
    allowed && !hasWorkspaceOverlay && options.visible && (inSidebar ? true : isFocused);
  const active = Platform.OS === "ios" && surfaceVisible;

  const pullDistance = useSharedValue(0);
  const nativeScrollOffset = useSharedValue(0);
  const entryTopInset = useSharedValue(0);
  const entryOverscrollActive = useSharedValue(false);
  const entryOverscrollWeight = useSharedValue(0);
  const curtainY = useSharedValue(0);
  const curtainActive = useSharedValue(false);
  const curtainRestTop = useSharedValue(0);
  const curtainOpenOffset = useSharedValue(1);
  const curtainRestBarHeight = useSharedValue(44);
  const curtainParkedHeight = useSharedValue(44);
  const emptyScrollRef = useAnimatedRef<ComponentRef<typeof ScrollView>>();
  const [emptyScrollAttached, setEmptyScrollAttached] = useState(false);
  const draggingRef = useRef(false);
  const bouncingBackRef = useRef(false);
  const startedAtTopRef = useRef(false);
  const armedHapticFiredRef = useRef(false);
  const latestPullRef = useRef(0);
  const latestTopInsetRef = useRef(options.contentTopInset);
  const pullBounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const entryOverscrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hostViewRef = useRef<ComponentRef<typeof View> | null>(null);
  const [measuredLeft, setMeasuredLeft] = useState<number | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const [measuredBrandAnchor, setMeasuredBrandAnchor] = useState<IosPinnedHeaderAnchor | null>(
    null,
  );
  const [floorOpen, setFloorOpen] = useState(false);
  const [previousAllowed, setPreviousAllowed] = useState(allowed);

  const fallbackColumnWidth =
    options.columnWidth ?? columnMetrics?.width ?? nativeSidebarColumnWidth(layout);
  const columnWidth =
    options.columnWidth ?? columnMetrics?.width ?? measuredWidth ?? fallbackColumnWidth;
  const activeSurfaceWidth = layout.usesSplitView ? columnWidth : windowWidth;

  if (previousAllowed !== allowed) {
    setPreviousAllowed(allowed);
    if (!allowed && floorOpen) {
      setFloorOpen(false);
    }
  }

  const clearPullBounceTimeout = useCallback(() => {
    if (pullBounceTimeoutRef.current !== null) {
      clearTimeout(pullBounceTimeoutRef.current);
      pullBounceTimeoutRef.current = null;
    }
  }, []);

  const clearEntryOverscrollTimeout = useCallback(() => {
    if (entryOverscrollTimeoutRef.current !== null) {
      clearTimeout(entryOverscrollTimeoutRef.current);
      entryOverscrollTimeoutRef.current = null;
    }
  }, []);

  const bindEmptyScroll = useCallback(
    (node: ComponentRef<typeof ScrollView> | null) => {
      emptyScrollRef(node);
      const attached = node !== null;
      setEmptyScrollAttached((current) => (current === attached ? current : attached));
    },
    [emptyScrollRef],
  );

  const measureHeaderAnchor = useCallback((boundsLeft: number, surfaceWidth: number) => {
    if (Platform.OS !== "ios") return;
    measureIosThreadsHeaderBrand({
      boundsLeft,
      surfaceWidth,
      onMeasured: (next) => {
        setMeasuredBrandAnchor((prev) =>
          prev !== null &&
          Math.abs(prev.x - next.x) < 0.25 &&
          Math.abs(prev.y - next.y) < 0.25 &&
          Math.abs(prev.width - next.width) < 0.25 &&
          Math.abs(prev.height - next.height) < 0.25
            ? prev
            : next,
        );
      },
    });
  }, []);

  const measureHostBounds = useCallback(() => {
    if (!layout.usesSplitView) {
      measureHeaderAnchor(0, windowWidth);
      return;
    }
    const node = hostViewRef.current;
    if (!node || typeof node.measureInWindow !== "function") {
      measureHeaderAnchor(measuredLeft ?? 0, activeSurfaceWidth);
      return;
    }
    node.measureInWindow((x, _y, width) => {
      if (Number.isFinite(x) && width > 0) {
        const nextLeft = Math.max(0, Math.round(x));
        const nextWidth = Math.round(width);
        setMeasuredLeft(nextLeft);
        setMeasuredWidth(nextWidth);
        measureHeaderAnchor(nextLeft, nextWidth);
      } else {
        measureHeaderAnchor(measuredLeft ?? 0, activeSurfaceWidth);
      }
    });
  }, [activeSurfaceWidth, layout.usesSplitView, measureHeaderAnchor, measuredLeft, windowWidth]);

  const { upstreamHostRef } = options;
  const bindHost = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      hostViewRef.current = node;
      upstreamHostRef?.(node);
    },
    [upstreamHostRef],
  );

  const settlePullDots = useCallback(() => {
    clearPullBounceTimeout();
    draggingRef.current = false;
    bouncingBackRef.current = false;
    startedAtTopRef.current = false;
    armedHapticFiredRef.current = false;
    latestPullRef.current = 0;
    if (pullDistance.value > 0) {
      pullDistance.set(withTiming(0, { duration: 140, easing: Easing.out(Easing.cubic) }));
    }
  }, [clearPullBounceTimeout, pullDistance]);

  const settleEntryOverscroll = useCallback(() => {
    clearEntryOverscrollTimeout();
    if (!entryOverscrollActive.value) return;
    entryOverscrollWeight.set(
      withTiming(0, { duration: 120, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) {
          entryOverscrollActive.set(false);
        }
      }),
    );
  }, [clearEntryOverscrollTimeout, entryOverscrollActive, entryOverscrollWeight]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pull refs, timeouts, and Reanimated offsets when leaving Threads or closing the overlay without cancelling the entry fallback timeout on open
  useEffect(() => {
    if (!allowed || !options.visible) {
      clearPullBounceTimeout();
      clearEntryOverscrollTimeout();
      draggingRef.current = false;
      bouncingBackRef.current = false;
      startedAtTopRef.current = false;
      armedHapticFiredRef.current = false;
      latestPullRef.current = 0;
      pullDistance.set(0);
      entryOverscrollActive.set(false);
      entryOverscrollWeight.set(0);
    }
    if (!floorOpen || !surfaceVisible) {
      clearEntryOverscrollTimeout();
      entryOverscrollActive.set(false);
      entryOverscrollWeight.set(0);
      curtainActive.set(false);
      dockProgress?.set(0);
    }
  }, [
    allowed,
    clearEntryOverscrollTimeout,
    clearPullBounceTimeout,
    curtainActive,
    dockProgress,
    entryOverscrollActive,
    entryOverscrollWeight,
    floorOpen,
    options.visible,
    pullDistance,
    surfaceVisible,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- guarantees timers and list/dock transforms reset on unmount
  useEffect(
    () => () => {
      clearPullBounceTimeout();
      clearEntryOverscrollTimeout();
      entryOverscrollActive.set(false);
      entryOverscrollWeight.set(0);
      curtainActive.set(false);
      dockProgress?.set(0);
    },
    [
      clearEntryOverscrollTimeout,
      clearPullBounceTimeout,
      curtainActive,
      dockProgress,
      entryOverscrollActive,
      entryOverscrollWeight,
    ],
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pre-measures real UIKit brand anchor and split-column window bounds so the overlay aligns immediately
  useEffect(() => {
    if (
      Platform.OS !== "ios" ||
      !surfaceVisible ||
      windowHeight <= 0 ||
      options.contentTopInset < 0
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      measureHostBounds();
    });
    return () => cancelAnimationFrame(frame);
  }, [measureHostBounds, options.contentTopInset, surfaceVisible, windowHeight]);

  const beginPullDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>, zeroInset: boolean) => {
      if (!active || floorOpen) return;
      clearPullBounceTimeout();
      clearEntryOverscrollTimeout();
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
      if (startedAtTopRef.current) {
        measureHostBounds();
      }
    },
    [
      active,
      clearEntryOverscrollTimeout,
      clearPullBounceTimeout,
      floorOpen,
      measureHostBounds,
      options.contentTopInset,
    ],
  );

  const updatePullScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>, zeroInset: boolean) => {
      if (!active || floorOpen) {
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
        if (distance <= 0.5) {
          clearPullBounceTimeout();
          bouncingBackRef.current = false;
          latestPullRef.current = 0;
          pullDistance.set(0);
        }
        return;
      }

      if (shouldArmPinnedPull(distance) && !armedHapticFiredRef.current) {
        armedHapticFiredRef.current = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      } else if (!shouldArmPinnedPull(distance) && armedHapticFiredRef.current) {
        armedHapticFiredRef.current = false;
      }
    },
    [active, clearPullBounceTimeout, floorOpen, pullDistance],
  );

  const endPullDrag = useCallback(() => {
    if (!draggingRef.current) return;
    const finalPull = latestPullRef.current;
    const shouldOpen = active && startedAtTopRef.current && shouldArmPinnedPull(finalPull);
    draggingRef.current = false;
    startedAtTopRef.current = false;
    armedHapticFiredRef.current = false;
    if (shouldOpen) {
      clearPullBounceTimeout();
      clearEntryOverscrollTimeout();
      bouncingBackRef.current = false;
      latestPullRef.current = 0;
      pullDistance.set(0);
      const livePull = finalPull > 0.5 ? finalPull : 0;
      entryTopInset.set(latestTopInsetRef.current);
      entryOverscrollWeight.set(livePull > 0 ? 1 : 0);
      entryOverscrollActive.set(livePull > 0);
      if (livePull > 0) {
        entryOverscrollTimeoutRef.current = setTimeout(() => {
          settleEntryOverscroll();
        }, PULL_BOUNCE_SETTLE_TIMEOUT_MS);
      }
      setFloorOpen(true);
      return;
    }
    if (finalPull > 0.5) {
      bouncingBackRef.current = true;
      clearPullBounceTimeout();
      pullBounceTimeoutRef.current = setTimeout(() => {
        settlePullDots();
      }, PULL_BOUNCE_SETTLE_TIMEOUT_MS);
    } else {
      settlePullDots();
    }
  }, [
    active,
    clearEntryOverscrollTimeout,
    clearPullBounceTimeout,
    entryOverscrollActive,
    entryOverscrollWeight,
    entryTopInset,
    pullDistance,
    settleEntryOverscroll,
    settlePullDots,
  ]);

  const closeFloor = useCallback(() => {
    setFloorOpen(false);
  }, []);

  const listSharedValues = useMemo(
    () => ({ scrollOffset: nativeScrollOffset }),
    [nativeScrollOffset],
  );

  const { scrollGateHandlers } = options;
  const scrollHandlers = useMemo(
    () => ({
      ...scrollGateHandlers,
      ...(Platform.OS === "ios" ? { sharedValues: listSharedValues } : {}),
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
    [beginPullDrag, endPullDrag, listSharedValues, scrollGateHandlers, updatePullScroll],
  );

  const emptyScrollHandlers = useMemo(
    () => ({
      ...(Platform.OS === "ios" ? { ref: bindEmptyScroll, scrollEventThrottle: 1 } : {}),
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
    [beginPullDrag, bindEmptyScroll, endPullDrag, updatePullScroll],
  );

  const bounds: PinnedFloorBounds | null = layout.usesSplitView
    ? {
        left: measuredLeft ?? 0,
        top: 0,
        width: columnWidth,
        height: windowHeight,
      }
    : null;

  const contentAnimatedStyle = useAnimatedStyle(() => {
    if (!curtainActive.value) {
      return { transform: [{ translateY: 0 }] };
    }
    const liveOverscroll = entryOverscrollActive.value
      ? iosPullOverscrollDistance(nativeScrollOffset.value, entryTopInset.value) *
        entryOverscrollWeight.value
      : 0;
    const sync = resolveIosCurtainSync({
      curtainY: curtainY.value,
      restTop: curtainRestTop.value,
      openOffset: curtainOpenOffset.value,
      restBarHeight: curtainRestBarHeight.value,
      parkedHeight: curtainParkedHeight.value,
      overscroll: liveOverscroll,
    });
    return {
      transform: [{ translateY: sync.listTranslateY }],
    };
  });

  const pullIndicator =
    active && !floorOpen ? (
      <PinnedPullDots pullDistance={pullDistance} topInset={options.contentTopInset} centerInGap />
    ) : null;

  const overlay = (
    <>
      {Platform.OS === "ios" && emptyScrollAttached ? (
        <IosScrollOffsetTracker
          animatedScrollRef={emptyScrollRef}
          scrollOffset={nativeScrollOffset}
        />
      ) : null}
      <PinnedSecondFloorOverlay
        open={floorOpen}
        visible={surfaceVisible}
        contentTopInset={options.contentTopInset}
        measuredBrandAnchor={measuredBrandAnchor}
        curtainMotion={{
          curtainY,
          active: curtainActive,
          restTop: curtainRestTop,
          openOffset: curtainOpenOffset,
          restBarHeight: curtainRestBarHeight,
          parkedHeight: curtainParkedHeight,
        }}
        dockProgress={dockProgress}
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
    contentAnimatedStyle,
    pullIndicator,
    overlay,
  } as const;
}

export function IosPinnedPullHost(props: {
  readonly contentAnimatedStyle: AnimatedStyle<ViewStyle>;
  readonly pullIndicator: ReactNode;
  readonly overlay: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <View style={styles.host}>
      <Animated.View style={[styles.host, props.contentAnimatedStyle]}>
        {props.children}
      </Animated.View>
      {props.pullIndicator}
      {props.overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
  },
});

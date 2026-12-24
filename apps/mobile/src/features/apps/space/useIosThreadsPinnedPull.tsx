/**
 * [INPUT]: iOS Threads list scroll lifecycle handlers, top content inset, measured real UIKit header brand anchor, split-view column width, route visibility, and real header filter state.
 * [OUTPUT]: Native overscroll tracking, one continuous header and list transition, and the iOS Pinned overlay on phones and split-view sidebars.
 * [POS]: Isolates Bottega's iOS Threads pull-down Pinned launcher logic outside inherited HomeScreen.tsx and ThreadNavigationSidebar.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useIsFocused, useNavigation, useTheme } from "@react-navigation/native";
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
  StatusBar,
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
  runOnJS,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  type AnimatedRef,
  type AnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import { usePaneRole } from "../../../components/ui/Pane";
import { nativeSidebarColumnWidth } from "../../../lib/layout";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { useNativeColumnLayoutMetrics } from "../../../native/native-layout-metrics";
import {
  NativePrimaryColumnContext,
  NativeWorkspaceTabActivityContext,
} from "../../../native/v5-workspace-context";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import {
  PinnedSecondFloorOverlay,
  type IosPinnedCurtainGeometry,
} from "./PinnedSecondFloorOverlay";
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
  const nativePrimary = use(NativePrimaryColumnContext) !== null;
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
  const scrollTopInset = useSharedValue(0);
  const tracking = useSharedValue(false);
  const geometry = useSharedValue<IosPinnedCurtainGeometry | null>(null);
  const emptyScrollRef = useAnimatedRef<ComponentRef<typeof ScrollView>>();
  const [emptyScrollAttached, setEmptyScrollAttached] = useState(false);
  const draggingRef = useRef(false);
  const bouncingBackRef = useRef(false);
  const armedHapticFiredRef = useRef(false);
  const latestTopInsetRef = useRef(options.contentTopInset);
  const pullBounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hostViewRef = useRef<ComponentRef<typeof View> | null>(null);
  const [measuredLeft, setMeasuredLeft] = useState<number | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const [measuredBrandAnchor, setMeasuredBrandAnchor] = useState<IosPinnedHeaderAnchor | null>(
    null,
  );
  const [phase, setPhase] = useState<"idle" | "pull" | "open">("idle");
  const floorOpen = phase === "open";
  const previewing = phase === "pull";

  const fallbackColumnWidth =
    options.columnWidth ?? columnMetrics?.width ?? nativeSidebarColumnWidth(layout);
  const columnWidth =
    options.columnWidth ?? columnMetrics?.width ?? measuredWidth ?? fallbackColumnWidth;
  const activeSurfaceWidth = layout.usesSplitView ? columnWidth : windowWidth;

  // A card can cover the open floor, but never resume an unfinished gesture.
  if ((previewing && !active) || (floorOpen && !allowed)) setPhase("idle");

  const clearPullBounceTimeout = useCallback(() => {
    if (pullBounceTimeoutRef.current !== null) {
      clearTimeout(pullBounceTimeoutRef.current);
      pullBounceTimeoutRef.current = null;
    }
  }, []);

  // The scroll view supplies the drag and bounce on the UI thread. On release the same
  // distance becomes the animation target, so a late JS scroll event cannot rewind the header.
  useAnimatedReaction(
    () =>
      tracking.value
        ? iosPullOverscrollDistance(nativeScrollOffset.value, scrollTopInset.value)
        : null,
    (distance) => {
      if (distance !== null) pullDistance.set(distance);
    },
  );

  const navigation = useNavigation();
  const { dark } = useTheme();
  const [revealed, setRevealed] = useState(false);
  const lightStatus = active && !inSidebar && !dark && revealed;
  useAnimatedReaction(
    () => active && pullDistance.value > 44,
    (next, previous) => {
      if (next !== (previous ?? false)) runOnJS(setRevealed)(next);
    },
  );

  // The native primary keeps the compact route's override after a resize. The separate JS sidebar
  // does not own that route, so only the primary should restore the app's explicit theme.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronize the native workspace's status bar with the pull
  useEffect(() => {
    if (Platform.OS !== "ios" || (inSidebar && !nativePrimary)) return;
    navigation.setOptions({ statusBarStyle: dark || lightStatus ? "light" : "dark" });
  }, [dark, inSidebar, lightStatus, nativePrimary, navigation]);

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

  const resetPull = useCallback(() => {
    clearPullBounceTimeout();
    draggingRef.current = false;
    bouncingBackRef.current = false;
    armedHapticFiredRef.current = false;
    tracking.set(false);
    pullDistance.set(0);
  }, [clearPullBounceTimeout, pullDistance, tracking]);

  const finishPreview = useCallback(() => {
    resetPull();
    setPhase("idle");
  }, [resetPull]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an interrupted pull may never receive a native end-drag event
  useEffect(() => {
    if (!active && !floorOpen) resetPull();
  }, [active, floorOpen, resetPull]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the shared dock outlives each Threads list
  useEffect(
    () => () => {
      clearPullBounceTimeout();
      dockProgress?.set(0);
    },
    [clearPullBounceTimeout, dockProgress],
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
      const topInset = zeroInset
        ? 0
        : resolveIosScrollTopInset(event.nativeEvent.contentInset?.top, options.contentTopInset);
      latestTopInsetRef.current = topInset;
      if (event.nativeEvent.contentOffset.y + topInset > 4) {
        finishPreview();
        return;
      }

      // Prepare the header at touch-down. Mount the grid only once the pull reveals the sky.
      draggingRef.current = true;
      bouncingBackRef.current = false;
      armedHapticFiredRef.current = false;
      scrollTopInset.set(topInset);
      tracking.set(true);
      setPhase("pull");
      measureHostBounds();
    },
    [
      active,
      finishPreview,
      scrollTopInset,
      tracking,
      clearPullBounceTimeout,
      floorOpen,
      measureHostBounds,
      options.contentTopInset,
    ],
  );

  const updatePullScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>, zeroInset: boolean) => {
      if (!active || floorOpen || (!bouncingBackRef.current && !draggingRef.current)) return;
      const topInset = zeroInset
        ? 0
        : resolveIosScrollTopInset(event.nativeEvent.contentInset?.top, latestTopInsetRef.current);
      if (latestTopInsetRef.current !== topInset) {
        latestTopInsetRef.current = topInset;
        scrollTopInset.set(topInset);
      }
      const distance = iosPullOverscrollDistance(event.nativeEvent.contentOffset.y, topInset);

      if (bouncingBackRef.current) {
        if (distance <= 0.5) finishPreview();
        return;
      }

      if (shouldArmPinnedPull(distance) && !armedHapticFiredRef.current) {
        armedHapticFiredRef.current = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      } else if (!shouldArmPinnedPull(distance) && armedHapticFiredRef.current) {
        armedHapticFiredRef.current = false;
      }
    },
    [active, finishPreview, floorOpen, scrollTopInset],
  );

  const endPullDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!draggingRef.current) return;
      // The last onScroll callback can trail a fast release by a frame.
      const finalPull = iosPullOverscrollDistance(
        event.nativeEvent.contentOffset.y,
        latestTopInsetRef.current,
      );
      const shouldOpen = active && shouldArmPinnedPull(finalPull);
      draggingRef.current = false;
      armedHapticFiredRef.current = false;
      if (shouldOpen) {
        tracking.set(false);
        pullDistance.set(finalPull);
        setPhase("open");
      } else if (finalPull > 0.5) {
        bouncingBackRef.current = true;
        pullBounceTimeoutRef.current = setTimeout(finishPreview, PULL_BOUNCE_SETTLE_TIMEOUT_MS);
      } else {
        finishPreview();
      }
    },
    [active, finishPreview, pullDistance, tracking],
  );

  const closeFloor = useCallback(() => {
    setPhase("idle");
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
      onScrollEndDrag: (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
        scrollGateHandlers.onScrollEndDrag();
        endPullDrag(event);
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
      onScrollEndDrag: endPullDrag,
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
    const frame = geometry.value;
    if (!frame) return { transform: [{ translateY: 0 }] };
    const sync = resolveIosCurtainSync({
      ...frame,
      curtainY: frame.restTop + pullDistance.value,
      overscroll: iosPullOverscrollDistance(nativeScrollOffset.value, scrollTopInset.value),
    });
    return { transform: [{ translateY: sync.listTranslateY }] };
  });

  const overlay = (
    <>
      {lightStatus ? <StatusBar barStyle="light-content" /> : null}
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
        preview={previewing ? (revealed ? "grid" : "header") : null}
        geometry={geometry}
        pullDistance={pullDistance}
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
    overlay,
  } as const;
}

export function IosPinnedPullHost(props: {
  readonly contentAnimatedStyle: AnimatedStyle<ViewStyle>;
  readonly overlay: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <View style={styles.host}>
      <Animated.View style={[styles.host, props.contentAnimatedStyle]}>
        {props.children}
      </Animated.View>
      {props.overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
  },
});

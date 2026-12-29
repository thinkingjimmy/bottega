/**
 * [INPUT]: Open/visibility state, top content inset, measured real UIKit header brand anchor, shared UI-thread curtain/dock handles, live Space Base/Artifact catalogs, split-column bounds, and real Threads header filter state.
 * [OUTPUT]: Shared Pinned grid, continuous reveal and dismissal, and a moving iOS header aligned to the original UIKit bar.
 * [POS]: Renders Pinned on both iOS (via OverlayPortal) and Android (behind AndroidPinnedPullSurface's real Threads sheet).
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { GlassView } from "expo-glass-effect";
import { useGT } from "gt-react-native";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ScrollViewProps,
  type ViewStyle,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  Extrapolation,
  ReduceMotion,
  interpolate,
  interpolateColor,
  useDerivedValue,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type AnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon } from "../AppIcon";
import { CompactBrandTitle } from "../../../components/CompactBrandTitle";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { OverlayPortal } from "../../../components/ui/OverlayPortal";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { useHardwareBack } from "../../../lib/backHandler";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { useNativeWorkspaceColumnsSupported } from "../../../native/NativeWorkspaceColumns";
import { useSavedEnvironmentLabels } from "../../../state/use-remote-environment-registry";
import { workspaceListFilterIcon } from "../../layout/workspace/WorkspaceListHeader.types";
import { buildPinnedFloorCardsWithPersistedFallback } from "../projectMove/mobileProjectMove.logic";
import { persistedPinnedAppEntriesAtom } from "../projectMove/persistedPinnedShortcuts";
import { WorkspaceWordmark } from "../workspace/WorkspaceWordmark";
import { PINNED_SKY_COLOR, PinnedFloorSky } from "./PinnedFloorSky";
import { PinnedPullDots } from "./PinnedPullDots";
import {
  PINNED_IOS_CURTAIN_RADIUS,
  PINNED_IOS_NAV_ROW_HEIGHT,
  PINNED_IOS_PARKED_HEADER_HEIGHT,
  PINNED_ICON_COLORS,
  resolveIosCurtainSync,
  resolveIosPinnedHeaderMetrics,
  resolvePinnedGridMetrics,
  resolvePinnedScrollGestures,
  shouldClosePinnedFloor,
  type IosPinnedHeaderAnchor,
  type IosPinnedHeaderMetrics,
  type PinnedFloorBounds,
  type PinnedFloorCard,
  type PinnedFloorLabels,
  type PinnedHeaderFilterState,
} from "./pinnedFloor.logic";
import { useSpaceLabels } from "./SpaceLabels";
import {
  spaceArtifactsCatalogAtom,
  spaceBaseCatalogAtom,
  spaceOpenedAtAtom,
  spaceOptimisticTrashedKeysAtom,
} from "./spaceAdapter";
import { useOpenPinnedFloorItem } from "./useOpenPinnedFloorItem";

export const PINNED_CURTAIN_RADIUS = 26;
const PINNED_DISMISS_DURATION_MS = 340;
const PINNED_OPEN_DURATION_MS = 450;
const PINNED_SPRING_SETTLE = { damping: 26, stiffness: 320, mass: 0.78 } as const;

export function usePinnedCurtainMotion(options: {
  readonly open: boolean;
  readonly panEnabled: boolean;
  readonly animateEntry?: boolean;
  readonly translateY: SharedValue<number>;
  readonly openOffset: number;
  readonly surfaceHeight: number;
  readonly parkedHeight: number;
  readonly radiusRange: number;
  readonly reduceMotion: boolean;
  readonly onEntered?: (() => void) | undefined;
  readonly onDismissStart: () => void;
  readonly onFinishClose: () => void;
}) {
  const {
    open,
    panEnabled,
    animateEntry = true,
    translateY,
    openOffset,
    radiusRange,
    reduceMotion,
    onEntered,
    onDismissStart,
    onFinishClose,
  } = options;
  const closing = useSharedValue(false);
  const [contentHeight, setContentHeight] = useState(0);
  const { scrollEnabled, dismissHitSlop } = resolvePinnedScrollGestures(
    contentHeight,
    options.surfaceHeight,
    options.parkedHeight,
  );
  const panOrigin = useSharedValue(0);
  const openOffsetValue = useSharedValue(openOffset);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs curtain parking offset on metrics changes and animates entry when opening
  useLayoutEffect(() => {
    openOffsetValue.set(openOffset);
    if (!open) {
      closing.set(false);
      return;
    }
    // Resizing or returning from a card must not cancel an in-flight dismissal.
    if (closing.value) return;
    if (!animateEntry || reduceMotion || Math.abs(translateY.value - openOffset) < 1) {
      translateY.set(openOffset);
      if (animateEntry) onEntered?.();
      return;
    }
    translateY.set(
      withTiming(
        openOffset,
        {
          duration: PINNED_OPEN_DURATION_MS,
          easing: Easing.bezier(0.32, 0.72, 0, 1),
          reduceMotion: ReduceMotion.System,
        },
        (finished) => {
          if (finished && onEntered) runOnJS(onEntered)();
        },
      ),
    );
  }, [
    animateEntry,
    closing,
    onEntered,
    open,
    openOffset,
    openOffsetValue,
    reduceMotion,
    translateY,
  ]);

  const dismissAnimated = useCallback(() => {
    "worklet";
    if (closing.value) return;
    closing.set(true);
    runOnJS(onDismissStart)();
    if (reduceMotion || Math.abs(translateY.value) < 0.5) {
      translateY.set(0);
      runOnJS(onFinishClose)();
      return;
    }
    translateY.set(
      withTiming(
        0,
        {
          duration: PINNED_DISMISS_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        },
        (finished) => {
          if (finished) runOnJS(onFinishClose)();
        },
      ),
    );
  }, [closing, onDismissStart, onFinishClose, reduceMotion, translateY]);

  const panToClose = usePanGesture({
    enabled: panEnabled,
    hitSlop: dismissHitSlop,
    activeOffsetY: [-8, 16],
    onActivate: () => {
      panOrigin.set(translateY.value);
    },
    onUpdate: (event) => {
      if (closing.value) return;
      translateY.set(
        Math.max(0, Math.min(openOffsetValue.value, panOrigin.value + event.translationY)),
      );
    },
    onDeactivate: (event) => {
      if (closing.value) return;
      const target = openOffsetValue.value;
      if (!event.canceled && shouldClosePinnedFloor(event.translationY, event.velocityY)) {
        dismissAnimated();
      } else {
        translateY.set(withSpring(target, PINNED_SPRING_SETTLE));
      }
    },
  });

  const floorAnimatedStyle = useAnimatedStyle(() => {
    // Short windows have less travel. Keep the preview and fully revealed positions distinct.
    const pull = translateY.value;
    const travel = Math.max(1, openOffsetValue.value);
    const peek = Math.min(182, travel * 0.55);
    const reveal = Math.min(445, travel);
    const amount = interpolate(pull, [peek, reveal], [0, 1], Extrapolation.CLAMP);
    return {
      opacity: interpolate(pull, [peek * 0.45, peek, reveal], [0, 0.38, 1], Extrapolation.CLAMP),
      transform: [
        { translateY: reduceMotion ? 0 : (1 - amount) * 54 },
        { scale: reduceMotion ? 1 : 0.96 + 0.04 * amount },
      ],
    };
  });

  const titleAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      translateY.value,
      [Math.min(222, openOffsetValue.value * 0.6), Math.min(360, openOffsetValue.value)],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  const curtainAnimatedStyle = useAnimatedStyle(() => {
    const radius = interpolate(
      translateY.value,
      [0, radiusRange],
      [0, PINNED_CURTAIN_RADIUS],
      Extrapolation.CLAMP,
    );
    return {
      transform: [{ translateY: translateY.value }],
      borderTopLeftRadius: radius,
      borderTopRightRadius: radius,
    };
  });

  return {
    dismissAnimated,
    panToClose,
    scrollProps: {
      scrollEnabled,
      onContentSizeChange: (_width: number, height: number) => setContentHeight(height),
    },
    floorAnimatedStyle,
    titleAnimatedStyle,
    curtainAnimatedStyle,
  } as const;
}

const IOS_ACTION_PILL_HEIGHT = 44;
const IOS_TWO_ACTION_PILL_WIDTH = 105;
const IOS_SINGLE_ACTION_PILL_WIDTH = 44;

export const PINNED_CURTAIN_SHADOW_LIGHT: ViewStyle = {
  boxShadow: [{ offsetX: 0, offsetY: -8, blurRadius: 24, color: "rgba(0, 0, 0, 0.11)" }],
};

export const PINNED_CURTAIN_SHADOW_DARK: ViewStyle = {
  boxShadow: [{ offsetX: 0, offsetY: -8, blurRadius: 24, color: "rgba(0, 0, 0, 0.45)" }],
};

const DEFAULT_HEADER_FILTER: PinnedHeaderFilterState = {
  hasChoices: false,
  activeCount: 0,
};

export interface IosPinnedCurtainGeometry {
  readonly restTop: number;
  readonly openOffset: number;
  readonly restBarHeight: number;
  readonly parkedHeight: number;
}

export interface PinnedSecondFloorOverlayProps {
  readonly open: boolean;
  readonly visible: boolean;
  /** Top content inset below the real UIKit navigation bar (status bar + navigation bar height). */
  readonly contentTopInset: number;
  /** Measured window frame of the real UIKit Threads header brand so rest alignment matches to the pixel. */
  readonly measuredBrandAnchor?: IosPinnedHeaderAnchor | null | undefined;
  readonly preview: "header" | "grid" | null;
  readonly pullDistance: SharedValue<number>;
  readonly geometry: SharedValue<IosPinnedCurtainGeometry | null>;
  readonly dockProgress?: SharedValue<number> | null | undefined;
  readonly headerFilter?: PinnedHeaderFilterState | undefined;
  readonly inSidebar?: boolean | undefined;
  /** Optional window bounds when confined to a split-view sidebar column (iPad). */
  readonly bounds?: PinnedFloorBounds | null;
  readonly onClose: () => void;
}

export function IosPinnedHeaderBar(props: {
  readonly headerMetrics: IosPinnedHeaderMetrics;
  readonly headerFilter: PinnedHeaderFilterState;
  readonly useFallbackSidebarBrand: boolean;
  readonly isDark: boolean;
  readonly foregroundColor: string;
  readonly topPaddingStyle?: AnimatedStyle<ViewStyle> | undefined;
  readonly grabPillAnimatedStyle?: AnimatedStyle<ViewStyle> | undefined;
}) {
  const {
    headerMetrics,
    headerFilter,
    useFallbackSidebarBrand,
    isDark,
    foregroundColor,
    topPaddingStyle,
    grabPillAnimatedStyle,
  } = props;
  const filterIcon = NATIVE_LIQUID_GLASS_SUPPORTED
    ? "line.3.horizontal.decrease"
    : workspaceListFilterIcon(headerFilter.activeCount > 0);
  const pillWidth = headerFilter.hasChoices
    ? IOS_TWO_ACTION_PILL_WIDTH
    : IOS_SINGLE_ACTION_PILL_WIDTH;
  const filterSymbolSize = NATIVE_LIQUID_GLASS_SUPPORTED ? 27 : 22;
  const searchSymbolSize = NATIVE_LIQUID_GLASS_SUPPORTED ? 26 : 22;
  const symbolWeight = NATIVE_LIQUID_GLASS_SUPPORTED ? "medium" : "regular";
  const symbolScale = NATIVE_LIQUID_GLASS_SUPPORTED ? "large" : "default";
  const actionIcons = (
    <>
      {headerFilter.hasChoices ? (
        <View style={styles.iosActionSlot}>
          <SymbolView
            name={filterIcon}
            size={filterSymbolSize}
            weight={symbolWeight}
            scale={symbolScale}
            tintColor={foregroundColor}
            type="monochrome"
          />
        </View>
      ) : null}
      <View style={styles.iosActionSlot}>
        <SymbolView
          name="magnifyingglass"
          size={searchSymbolSize}
          weight={symbolWeight}
          scale={symbolScale}
          tintColor={foregroundColor}
          type="monochrome"
        />
      </View>
    </>
  );

  return (
    <Animated.View
      style={[
        {
          paddingStart: headerMetrics.paddingStart,
          paddingEnd: headerMetrics.paddingEnd,
        },
        topPaddingStyle,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.grabPill, { backgroundColor: foregroundColor }, grabPillAnimatedStyle]}
      />
      <View style={[styles.parkedHeaderRow, { height: headerMetrics.rowHeight }]}>
        {useFallbackSidebarBrand ? (
          <CompactBrandTitle />
        ) : (
          <WorkspaceWordmark tintColor={foregroundColor} />
        )}
        {NATIVE_LIQUID_GLASS_SUPPORTED ? (
          <GlassView
            glassEffectStyle="regular"
            isInteractive
            colorScheme={isDark ? "dark" : "light"}
            style={[
              styles.iosGlassActionsPill,
              headerFilter.hasChoices
                ? styles.iosGlassActionsPillPair
                : styles.iosGlassActionsPillSingle,
              {
                width: pillWidth,
                height: IOS_ACTION_PILL_HEIGHT,
                borderRadius: IOS_ACTION_PILL_HEIGHT / 2,
              },
            ]}
          >
            {actionIcons}
          </GlassView>
        ) : (
          <View style={styles.parkedActions}>{actionIcons}</View>
        )}
      </View>
    </Animated.View>
  );
}

export function PinnedSecondFloorBody(props: {
  readonly scrollProps: Pick<ScrollViewProps, "scrollEnabled" | "onContentSizeChange">;
  readonly surfaceWidth: number;
  readonly parkedHeight: number;
  readonly floorAnimatedStyle: AnimatedStyle<ViewStyle>;
  readonly titleAnimatedStyle: AnimatedStyle<ViewStyle>;
  readonly openingKey: string | null;
  readonly openError: string | null;
  readonly openCard: (card: PinnedFloorCard) => Promise<void>;
}) {
  const gt = useGT();
  const { kindLabel } = useSpaceLabels();
  const insets = useSafeAreaInsets();
  const baseCatalogState = useAtomValue(spaceBaseCatalogAtom);
  const artifactCatalogState = useAtomValue(spaceArtifactsCatalogAtom);
  const openedAtByKey = useAtomValue(spaceOpenedAtAtom);
  const trashedKeys = useAtomValue(spaceOptimisticTrashedKeysAtom);
  const persistedPinnedEntries = useAtomValue(persistedPinnedAppEntriesAtom);
  const environmentNames = useSavedEnvironmentLabels();
  const { surfaceWidth, parkedHeight, floorAnimatedStyle, openingKey, openError, openCard } = props;

  const [measuredGridWidth, setMeasuredGridWidth] = useState<number>(0);

  const gridMetrics = resolvePinnedGridMetrics(
    surfaceWidth,
    measuredGridWidth > 0 ? measuredGridWidth : undefined,
  );

  const labels: PinnedFloorLabels = useMemo(
    () => ({
      kindLabel,
      app: gt({ context: "pinned launcher card type, project App" })`App`,
    }),
    [gt, kindLabel],
  );

  const cards = useMemo(
    () =>
      buildPinnedFloorCardsWithPersistedFallback({
        baseCatalogState,
        artifactItems: artifactCatalogState.items,
        trashedKeys,
        openedAtByKey,
        persistedEntries: persistedPinnedEntries,
        environmentNames,
        labels,
      }),
    [
      artifactCatalogState.items,
      baseCatalogState,
      environmentNames,
      labels,
      openedAtByKey,
      persistedPinnedEntries,
      trashedKeys,
    ],
  );
  const loading = baseCatalogState.isPending || artifactCatalogState.isPending;

  return (
    <Animated.View style={[styles.floorLayer, floorAnimatedStyle]}>
      <ScrollView
        {...props.scrollProps}
        testID="pinned-second-floor-scroll"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + 14,
          paddingHorizontal: gridMetrics.horizontalPadding,
          paddingBottom: parkedHeight + 28,
          flexGrow: 1,
        }}
      >
        <Animated.View style={[styles.headerRow, props.titleAnimatedStyle]}>
          <Text className="text-[26px] font-t3-bold" style={styles.headerTitle}>
            {gt({ context: "pull-down pinned launcher title" })`Pinned`}
          </Text>
          {cards.length > 0 ? (
            <Text className="text-[15px] font-t3-medium" style={styles.headerCount}>
              {cards.length}
            </Text>
          ) : null}
        </Animated.View>

        {openError ? (
          <View style={styles.errorBanner}>
            <SymbolView name="exclamationmark.triangle" size={15} tintColor="#bfbfbf" />
            <Text className="min-w-0 flex-1 text-xs" style={styles.secondary}>
              {openError}
            </Text>
          </View>
        ) : null}

        {loading && cards.length === 0 ? (
          <View style={styles.centerState}>
            <AppActivityIndicator color="#fafafa" />
          </View>
        ) : cards.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text className="text-[15px] font-t3-semibold" style={styles.primary}>
              {gt({ context: "empty state title in pull-down pinned launcher" })`No pinned items`}
            </Text>
            <Text className="text-center text-xs" style={[styles.emptySub, styles.secondary]}>
              {gt`Tables, Apps, and artifacts you pin on desktop or in Space appear here.`}
            </Text>
          </View>
        ) : (
          <View
            style={[styles.grid, { gap: gridMetrics.gap }]}
            onLayout={(event) => {
              const nextWidth = Math.floor(event.nativeEvent.layout.width);
              if (nextWidth > 0 && nextWidth !== measuredGridWidth) {
                setMeasuredGridWidth(nextWidth);
              }
            }}
          >
            {cards.map((card) => (
              <PinnedBentoCard
                key={card.key}
                card={card}
                width={gridMetrics.cardWidth}
                paddingHorizontal={gridMetrics.cardPaddingHorizontal}
                paddingTop={gridMetrics.cardPaddingTop}
                paddingBottom={gridMetrics.cardPaddingBottom}
                opening={openingKey === card.key}
                onPress={() => void openCard(card)}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </Animated.View>
  );
}

export function PinnedSecondFloorOverlay(props: PinnedSecondFloorOverlayProps) {
  const { open, visible, onClose } = props;
  const [hasEntered, setHasEntered] = useState(false);
  const dismissRef = useRef<(() => void) | null>(null);
  // Read workspace navigation outside OverlayPortal (OverlayPortalHost renders above NavigationContainer).
  const { openingKey, openError, openCard, resetOpenState } = useOpenPinnedFloorItem(
    open && visible,
  );

  if (!open && hasEntered) setHasEntered(false);

  const handleEntered = useCallback(() => {
    setHasEntered(true);
  }, []);

  const handleClose = useCallback(() => {
    resetOpenState();
    onClose();
  }, [onClose, resetOpenState]);

  const registerDismiss = useCallback((fn: (() => void) | null) => {
    dismissRef.current = fn;
  }, []);

  useHardwareBack(open && visible, () => {
    if (dismissRef.current) {
      dismissRef.current();
    } else {
      handleClose();
    }
    return true;
  });

  if ((!open && !props.preview) || !visible) return null;
  return (
    <OverlayPortal>
      <PinnedSecondFloorSurface
        contentTopInset={props.contentTopInset}
        measuredBrandAnchor={props.measuredBrandAnchor ?? null}
        preview={props.preview}
        pullDistance={props.pullDistance}
        geometry={props.geometry}
        dockProgress={props.dockProgress ?? null}
        animateEntry={!hasEntered}
        onEntered={handleEntered}
        onDismissStart={resetOpenState}
        registerDismiss={registerDismiss}
        headerFilter={props.headerFilter ?? DEFAULT_HEADER_FILTER}
        inSidebar={props.inSidebar === true}
        bounds={props.bounds ?? null}
        openingKey={openingKey}
        openError={openError}
        openCard={openCard}
        onClose={handleClose}
      />
    </OverlayPortal>
  );
}

function PinnedSecondFloorSurface(props: {
  readonly contentTopInset: number;
  readonly measuredBrandAnchor: IosPinnedHeaderAnchor | null;
  readonly preview: PinnedSecondFloorOverlayProps["preview"];
  readonly pullDistance: SharedValue<number>;
  readonly geometry: SharedValue<IosPinnedCurtainGeometry | null>;
  readonly dockProgress: SharedValue<number> | null;
  readonly animateEntry: boolean;
  readonly onEntered: () => void;
  readonly onDismissStart: () => void;
  readonly registerDismiss: (fn: (() => void) | null) => void;
  readonly headerFilter: PinnedHeaderFilterState;
  readonly inSidebar: boolean;
  readonly bounds: PinnedFloorBounds | null;
  readonly openingKey: string | null;
  readonly openError: string | null;
  readonly openCard: (card: PinnedFloorCard) => Promise<void>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReduceMotionEnabled();
  const usesNativeWorkspaceColumns = useNativeWorkspaceColumnsSupported();
  const {
    openingKey,
    openError,
    openCard,
    bounds,
    headerFilter,
    inSidebar,
    pullDistance,
    geometry,
    dockProgress,
  } = props;

  const [measuredSurface, setMeasuredSurface] = useState<{
    readonly width: number;
    readonly height: number;
  }>({ width: 0, height: 0 });

  const isDark = colorScheme === "dark";
  const cardBorder = colors["--color-border"];
  const curtainBackground = inSidebar ? colors["--color-drawer"] : colors["--color-screen"];

  const surfaceWidth =
    bounds !== null
      ? bounds.width
      : measuredSurface.width > 0
        ? measuredSurface.width
        : windowWidth;
  const surfaceHeight =
    bounds !== null
      ? bounds.height
      : measuredSurface.height > 0
        ? measuredSurface.height
        : windowHeight;

  // OverlayPortalHost sits under the root SafeAreaProvider, so insets.top is the true status-bar inset.
  const headerMetrics = resolveIosPinnedHeaderMetrics({
    safeAreaTop: insets.top,
    contentTopInset: props.contentTopInset,
    inSidebar,
    surfaceWidth,
    boundsLeft: bounds?.left,
    measuredBrandAnchor: props.measuredBrandAnchor,
  });
  const restTop = headerMetrics.restTop;
  const restBarHeight = headerMetrics.restBarHeight;
  const parkedBottomInset = Math.max(insets.bottom, 12);
  const parkedHeight = PINNED_IOS_PARKED_HEADER_HEIGHT + parkedBottomInset;
  const openOffset = Math.max(200, surfaceHeight - parkedHeight);

  const travel = Math.max(1, openOffset - restTop);
  const previewing = props.preview !== null;
  const [parked, setParked] = useState(!props.animateEntry);
  const useLightInk = parked || isDark;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the original list sits outside the portal and must use its measured header geometry
  useLayoutEffect(() => {
    geometry.set({ restTop, openOffset, restBarHeight, parkedHeight });
    return () => geometry.set(null);
  }, [geometry, openOffset, parkedHeight, restBarHeight, restTop]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the tab dock is outside the portal and survives navigation away from Pinned
  useLayoutEffect(() => () => dockProgress?.set(0), [dockProgress]);

  const sync = useDerivedValue(() =>
    resolveIosCurtainSync({
      curtainY: restTop + pullDistance.value,
      restTop,
      openOffset,
      restBarHeight,
      parkedHeight,
    }),
  );

  useAnimatedReaction(
    () => sync.value.dockProgress,
    (progress) => dockProgress?.set(progress),
  );

  const frost = useDerivedValue(() =>
    interpolate(
      pullDistance.value,
      [Math.max(0, travel - 165), travel],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  );
  useAnimatedReaction(
    () => frost.value > 0.52,
    (next, previous) => {
      if (next !== previous) runOnJS(setParked)(next);
    },
  );

  const { dismissAnimated, panToClose, scrollProps, floorAnimatedStyle, titleAnimatedStyle } =
    usePinnedCurtainMotion({
      open: !previewing,
      panEnabled: !previewing,
      animateEntry: props.animateEntry,
      translateY: pullDistance,
      openOffset: travel,
      surfaceHeight,
      parkedHeight,
      radiusRange: 96,
      reduceMotion,
      onEntered: props.onEntered,
      onDismissStart: props.onDismissStart,
      onFinishClose: props.onClose,
    });

  const surfaceReadyStyle = useAnimatedStyle(() => ({
    opacity: pullDistance.value > 0 ? 1 : 0,
  }));

  const topFloorClipStyle = useAnimatedStyle(() => ({
    height: restTop + pullDistance.value + sync.value.curtainRadius,
  }));

  const floorBackdropFadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pullDistance.value, [0, 88], [0, 1], Extrapolation.CLAMP),
  }));

  const headerCurtainOuterStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: restTop + pullDistance.value }],
    height: sync.value.headerBandHeight,
    shadowOpacity: interpolate(
      pullDistance.value,
      [0, 80],
      [0, isDark ? 0.36 : 0.11],
      Extrapolation.CLAMP,
    ),
  }));

  // Uniform borderRadius enables CALayer's continuous corner curve on iOS; extending below
  // the clipped header hides the bottom corners while keeping true continuous top corners.
  const headerCurtainSurfaceStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(frost.value, [0, 1], [curtainBackground, "#303030"]),
    borderRadius: sync.value.curtainRadius,
    borderCurve: "continuous" as const,
  }));

  const headerTopPaddingStyle = useAnimatedStyle(() => ({
    paddingTop: sync.value.headerTopPadding,
  }));

  const grabPillAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      pullDistance.value,
      [Math.min(48, travel * 0.3), Math.min(135, travel * 0.8), travel],
      [0, 0.22, 0.48],
      Extrapolation.CLAMP,
    ),
  }));

  const registerDismiss = props.registerDismiss;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the animated dismiss handler for the parent screen's hardware Back listener
  useEffect(() => {
    registerDismiss(dismissAnimated);
    return () => registerDismiss(null);
  }, [dismissAnimated, registerDismiss]);

  const containerFrameStyle = bounds
    ? {
        position: "absolute" as const,
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
        borderRightWidth: StyleSheet.hairlineWidth,
        borderRightColor: cardBorder,
        overflow: "hidden" as const,
        zIndex: 40,
      }
    : [StyleSheet.absoluteFill, styles.fullScreenFrame];

  return (
    <GestureDetector gesture={panToClose}>
      <Animated.View
        testID={previewing ? undefined : "pinned-second-floor"}
        pointerEvents={previewing ? "none" : "auto"}
        accessibilityElementsHidden={previewing}
        accessibilityViewIsModal={!previewing && !inSidebar}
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
        style={[containerFrameStyle, surfaceReadyStyle]}
      >
        <Animated.View style={[styles.topFloorClip, topFloorClipStyle]}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: curtainBackground }]} />
          <Animated.View
            style={[
              {
                width: surfaceWidth,
                height: surfaceHeight,
                backgroundColor: PINNED_SKY_COLOR,
              },
              floorBackdropFadeStyle,
            ]}
          >
            <PinnedFloorSky distance={pullDistance} reduceMotion={reduceMotion} />
            {props.preview !== "header" ? (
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
            ) : null}
            {previewing ? <PinnedPullDots pullDistance={pullDistance} restTop={restTop} /> : null}
          </Animated.View>
        </Animated.View>

        <Animated.View style={[styles.headerCurtainShadow, headerCurtainOuterStyle]}>
          <View style={styles.headerCurtainInner}>
            <Animated.View
              pointerEvents="none"
              style={[styles.headerCurtainSurface, headerCurtainSurfaceStyle]}
            />
            <Pressable
              testID="pinned-floor-return-header"
              accessibilityRole="button"
              accessibilityLabel={gt`Return to threads`}
              onPress={dismissAnimated}
              style={styles.headerReturnPressable}
            >
              <IosPinnedHeaderBar
                headerMetrics={headerMetrics}
                headerFilter={headerFilter}
                useFallbackSidebarBrand={inSidebar && !usesNativeWorkspaceColumns && !parked}
                isDark={useLightInk}
                foregroundColor={useLightInk ? "#fafafa" : colors["--color-foreground"]}
                topPaddingStyle={headerTopPaddingStyle}
                grabPillAnimatedStyle={grabPillAnimatedStyle}
              />
            </Pressable>
          </View>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

function PinnedBentoCard(props: {
  readonly card: PinnedFloorCard;
  readonly width: number | undefined;
  readonly paddingHorizontal: number;
  readonly paddingTop: number;
  readonly paddingBottom: number;
  readonly opening: boolean;
  readonly onPress: () => void;
}) {
  const { card, width, paddingHorizontal, paddingTop, paddingBottom, opening, onPress } = props;

  return (
    <Pressable
      testID={`pinned-floor-card-${card.key}`}
      accessibilityRole="button"
      accessibilityLabel={
        card.subtitle
          ? `${card.title}, ${card.kindLabel}, ${card.subtitle}`
          : `${card.title}, ${card.kindLabel}`
      }
      disabled={opening}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        width !== undefined ? { width } : styles.cardFallbackWidth,
        {
          paddingHorizontal,
          paddingTop,
          paddingBottom,
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
      ]}
    >
      <View style={styles.cardTopRow}>
        <View style={[styles.cardIconBox, { backgroundColor: PINNED_ICON_COLORS[card.tone] }]}>
          {opening ? (
            <AppActivityIndicator size="small" color="#fff" />
          ) : card.appIcon ? (
            <AppIcon icon={card.appIcon} size="pinned" />
          ) : (
            <SymbolView name={card.icon} size={21} tintColor="#ffffff" type="monochrome" />
          )}
        </View>
        <Text
          numberOfLines={1}
          className="text-xs font-t3-medium"
          style={[styles.cardKindLabel, styles.secondary]}
        >
          {card.kindLabel}
        </Text>
      </View>

      <View style={styles.cardCopy}>
        <Text
          numberOfLines={1}
          className="text-[16px] font-t3-semibold"
          style={[styles.cardTitle, styles.primary]}
        >
          {card.title}
        </Text>
        {card.subtitle ? (
          <Text numberOfLines={1} className="text-[13px]" style={styles.secondary}>
            {card.subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const cardSurface = {
  backgroundColor: "#1d1d1df2",
  borderColor: "#ffffff20",
  borderWidth: 1,
  experimental_backgroundImage: "linear-gradient(135deg, #ffffff0d, #ffffff00)",
} as const;

const styles = StyleSheet.create({
  primary: { color: "#fafafa" },
  secondary: { color: "#bfbfbf" },
  fullScreenFrame: {
    overflow: "hidden",
    zIndex: 40,
  },
  floorLayer: {
    flex: 1,
    transformOrigin: "top",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    paddingBottom: 14,
  },
  headerTitle: {
    color: "#fafafa",
    letterSpacing: -0.5,
  },
  headerCount: {
    color: "#d2d2d2",
    fontVariant: ["tabular-nums"],
  },
  errorBanner: {
    ...cardSurface,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 12,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
  },
  emptyCard: {
    ...cardSurface,
    marginTop: 40,
    marginHorizontal: 8,
    paddingHorizontal: 20,
    paddingVertical: 26,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    gap: 6,
  },
  emptySub: {
    maxWidth: 240,
    lineHeight: 18,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  card: {
    ...cardSurface,
    minHeight: 138,
    borderRadius: 20,
    justifyContent: "space-between",
    gap: 12,
  },
  cardFallbackWidth: {
    width: "48%",
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  cardIconBox: {
    width: 39,
    height: 39,
    borderRadius: 12,
    experimental_backgroundImage: "linear-gradient(145deg, #ffffff40, #ffffff00 64%, #00000014)",
    alignItems: "center",
    justifyContent: "center",
  },
  cardKindLabel: {
    flexShrink: 1,
  },
  cardCopy: {
    gap: 4,
  },
  cardTitle: {
    letterSpacing: -0.2,
  },
  topFloorClip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
  },
  headerCurtainShadow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -6 },
    shadowRadius: 18,
  },
  headerCurtainInner: {
    flex: 1,
    overflow: "hidden",
  },
  headerCurtainSurface: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: -PINNED_IOS_CURTAIN_RADIUS,
  },
  headerReturnPressable: {
    flex: 1,
  },
  grabPill: {
    position: "absolute",
    top: 7,
    alignSelf: "center",
    width: 34,
    height: 3.5,
    borderRadius: 999,
  },
  parkedHeaderRow: {
    height: PINNED_IOS_NAV_ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  parkedActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  iosGlassActionsPill: {
    flexDirection: "row",
    alignItems: "center",
  },
  iosGlassActionsPillPair: {
    paddingStart: 2.5,
    paddingEnd: 2,
    justifyContent: "space-between",
  },
  iosGlassActionsPillSingle: {
    justifyContent: "center",
  },
  iosActionSlot: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});

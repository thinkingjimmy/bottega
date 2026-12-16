/**
 * [INPUT]: Open/visibility state, initial pull offset, live Space Base/Artifact catalogs, split-column bounds, and real Threads header filter state.
 * [OUTPUT]: Shared Variant A two-column Pinned second-floor body, iOS header chrome matching real visibility rules, and the iOS pull-down Pinned overlay.
 * [POS]: Renders the Variant A Pinned grid on both iOS (via OverlayPortal) and Android (behind AndroidPinnedPullSurface's real Threads sheet).
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  Extrapolation,
  ReduceMotion,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type AnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CompactBrandTitle } from "../../../components/CompactBrandTitle";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { OverlayPortal } from "../../../components/ui/OverlayPortal";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { useHardwareBack } from "../../../lib/backHandler";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { useSavedEnvironmentLabels } from "../../../state/use-remote-environment-registry";
import { workspaceListFilterIcon } from "../../layout/workspace/WorkspaceListHeader.types";
import { threadFilterBadgeValue } from "../workspace/threadFilterSheet.logic";
import {
  PINNED_PARKED_HEADER_HEIGHT,
  buildPinnedFloorCards,
  pinnedCardPalette,
  resolvePinnedGridMetrics,
  shouldClosePinnedFloor,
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
import { buildBaseSpaceItems, mergeSpaceItems } from "./spaceScreen.logic";
import { useOpenPinnedFloorItem } from "./useOpenPinnedFloorItem";

export const PINNED_CURTAIN_RADIUS = 26;
const PINNED_DISMISS_DURATION_MS = 250;
const PINNED_OPEN_DURATION_MS = 300;
const PINNED_SPRING_SETTLE = { damping: 26, stiffness: 320, mass: 0.78 } as const;

export function usePinnedCurtainMotion(options: {
  readonly open: boolean;
  readonly panEnabled: boolean;
  readonly translateY: SharedValue<number>;
  readonly restOffset?: number | undefined;
  readonly openOffset: number;
  readonly radiusRange: number;
  readonly reduceMotion: boolean;
  readonly onEntered?: (() => void) | undefined;
  readonly onDismissStart: () => void;
  readonly onFinishClose: () => void;
}) {
  const {
    open,
    panEnabled,
    translateY,
    restOffset = 0,
    openOffset,
    radiusRange,
    reduceMotion,
    onEntered,
    onDismissStart,
    onFinishClose,
  } = options;
  const closing = useSharedValue(false);
  const restOffsetValue = useSharedValue(restOffset);
  const openOffsetValue = useSharedValue(openOffset);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs curtain parking offset on metrics changes and animates entry when opening
  useEffect(() => {
    restOffsetValue.set(restOffset);
    openOffsetValue.set(openOffset);
    if (!open) {
      closing.set(false);
      return;
    }
    if (closing.value) return;
    if (reduceMotion || Math.abs(translateY.value - openOffset) < 1) {
      translateY.set(openOffset);
      onEntered?.();
      return;
    }
    translateY.set(
      withTiming(
        openOffset,
        {
          duration: PINNED_OPEN_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        },
        (finished) => {
          if (finished && onEntered) runOnJS(onEntered)();
        },
      ),
    );
  }, [
    closing,
    onEntered,
    open,
    openOffset,
    openOffsetValue,
    reduceMotion,
    restOffset,
    restOffsetValue,
    translateY,
  ]);

  const dismissAnimated = useCallback(() => {
    if (closing.value) return;
    closing.set(true);
    onDismissStart();
    const targetRest = restOffsetValue.value;
    if (reduceMotion) {
      translateY.set(targetRest);
      onFinishClose();
      return;
    }
    translateY.set(
      withTiming(
        targetRest,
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
  }, [closing, onDismissStart, onFinishClose, reduceMotion, restOffsetValue, translateY]);

  const panToClose = usePanGesture({
    enabled: panEnabled,
    activeOffsetY: [-8, 16],
    onUpdate: (event) => {
      if (closing.value) return;
      const minY = restOffsetValue.value;
      const target = openOffsetValue.value;
      const next = Math.max(minY, Math.min(target + 20, target + event.translationY));
      translateY.set(next);
    },
    onDeactivate: (event) => {
      if (closing.value) return;
      const minY = restOffsetValue.value;
      const target = openOffsetValue.value;
      if (!event.canceled && shouldClosePinnedFloor(event.translationY, event.velocityY)) {
        closing.set(true);
        runOnJS(onDismissStart)();
        translateY.set(
          withTiming(
            minY,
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
      } else {
        translateY.set(withSpring(target, PINNED_SPRING_SETTLE));
      }
    },
  });

  const floorAnimatedStyle = useAnimatedStyle(() => {
    const minY = restOffsetValue.value;
    const ratio = interpolate(
      translateY.value,
      [minY, Math.max(minY + 1, openOffsetValue.value)],
      [0, 1],
      Extrapolation.CLAMP,
    );
    return {
      opacity: interpolate(ratio, [0, 0.12, 1], [0, 0.25, 1], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(ratio, [0, 1], [0.95, 1], Extrapolation.CLAMP) }],
    };
  });

  const curtainAnimatedStyle = useAnimatedStyle(() => {
    const minY = restOffsetValue.value;
    const radius = interpolate(
      translateY.value,
      [minY, minY + radiusRange],
      [0, PINNED_CURTAIN_RADIUS],
      Extrapolation.CLAMP,
    );
    return {
      transform: [{ translateY: translateY.value }],
      borderTopLeftRadius: radius,
      borderTopRightRadius: radius,
    };
  });

  const overlayAnimatedStyle = useAnimatedStyle(() => {
    const minY = restOffsetValue.value;
    return {
      opacity: interpolate(translateY.value, [minY, minY + 12], [0, 1], Extrapolation.CLAMP),
    };
  });

  return {
    dismissAnimated,
    panToClose,
    floorAnimatedStyle,
    curtainAnimatedStyle,
    overlayAnimatedStyle,
  } as const;
}

const LIGHT_CARD_SHADOW: ViewStyle = {
  boxShadow: [{ offsetX: 0, offsetY: 1, blurRadius: 3, color: "rgba(0, 0, 0, 0.05)" }],
};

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

export interface PinnedSecondFloorOverlayProps {
  readonly open: boolean;
  readonly visible: boolean;
  readonly initialOffset: number;
  /** Resting Y offset where the real UIKit navigation header sits so dismissal aligns without jumping. */
  readonly restOffset?: number | undefined;
  readonly headerFilter?: PinnedHeaderFilterState | undefined;
  readonly inSidebar?: boolean | undefined;
  /** Optional window bounds when confined to a split-view sidebar column (iPad). */
  readonly bounds?: PinnedFloorBounds | null;
  readonly onClose: () => void;
}

export function IosPinnedHeaderBar(props: {
  readonly surfaceWidth: number;
  readonly headerFilter: PinnedHeaderFilterState;
  readonly isDark: boolean;
  readonly cardBackground: string;
  readonly cardBorder: string;
  readonly foregroundColor: string;
  readonly grabPillOpacity?: number | undefined;
  readonly paddingBottom?: number | undefined;
}) {
  const {
    surfaceWidth,
    headerFilter,
    isDark,
    cardBackground,
    cardBorder,
    foregroundColor,
    grabPillOpacity = 0.2,
    paddingBottom = 0,
  } = props;
  const filterBadge = NATIVE_LIQUID_GLASS_SUPPORTED
    ? threadFilterBadgeValue(headerFilter.activeCount)
    : undefined;
  const filterIcon = NATIVE_LIQUID_GLASS_SUPPORTED
    ? "line.3.horizontal.decrease"
    : workspaceListFilterIcon(headerFilter.activeCount > 0);
  const narrowSidebar = surfaceWidth > 0 && surfaceWidth < 360;

  return (
    <View
      style={[
        styles.parkedHeaderContent,
        {
          paddingBottom,
          paddingStart: narrowSidebar ? 14 : 18,
          paddingEnd: narrowSidebar ? 10 : 12,
        },
      ]}
    >
      {grabPillOpacity > 0 ? (
        <View
          pointerEvents="none"
          style={[styles.grabPill, { backgroundColor: foregroundColor, opacity: grabPillOpacity }]}
        />
      ) : null}
      <View style={styles.parkedHeaderRow}>
        <CompactBrandTitle fit allowFontScaling />
        <View
          style={[
            styles.parkedActions,
            NATIVE_LIQUID_GLASS_SUPPORTED && [
              styles.iosParkedActionsPill,
              {
                backgroundColor: cardBackground,
                borderColor: cardBorder,
              },
              !isDark && LIGHT_CARD_SHADOW,
            ],
          ]}
        >
          {headerFilter.hasChoices ? (
            <View style={styles.parkedIconSlot}>
              <SymbolView
                name={filterIcon}
                size={19}
                tintColorClassName="accent-icon"
                type="monochrome"
              />
              {filterBadge ? (
                <View
                  pointerEvents="none"
                  className="absolute top-1.5 right-1.5 h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-drawer bg-primary px-1"
                >
                  <Text
                    allowFontScaling={false}
                    className="text-[10px] leading-3 font-t3-bold tabular-nums text-primary-foreground"
                  >
                    {filterBadge}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={styles.parkedIconSlot}>
            <SymbolView
              name="magnifyingglass"
              size={19}
              tintColorClassName="accent-icon"
              type="monochrome"
            />
          </View>
        </View>
      </View>
    </View>
  );
}

export function PinnedSecondFloorBody(props: {
  readonly surfaceWidth: number;
  readonly parkedHeight: number;
  readonly floorAnimatedStyle: AnimatedStyle<ViewStyle>;
  readonly openingKey: string | null;
  readonly openError: string | null;
  readonly openCard: (card: PinnedFloorCard) => Promise<void>;
}) {
  const gt = useGT();
  const { kindLabel } = useSpaceLabels();
  const { colorScheme, colors } = useControlTheme();
  const insets = useSafeAreaInsets();
  const baseCatalogState = useAtomValue(spaceBaseCatalogAtom);
  const artifactCatalogState = useAtomValue(spaceArtifactsCatalogAtom);
  const openedAtByKey = useAtomValue(spaceOpenedAtAtom);
  const trashedKeys = useAtomValue(spaceOptimisticTrashedKeysAtom);
  const environmentNames = useSavedEnvironmentLabels();
  const { surfaceWidth, parkedHeight, floorAnimatedStyle, openingKey, openError, openCard } = props;

  const [measuredGridWidth, setMeasuredGridWidth] = useState<number>(0);

  const isDark = colorScheme === "dark";
  const cardBackground = colors["--color-card"];
  const cardBorder = colors["--color-border"];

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

  const baseItems = useMemo(
    () => buildBaseSpaceItems(baseCatalogState.catalogs, openedAtByKey),
    [baseCatalogState.catalogs, openedAtByKey],
  );
  const spaceItems = useMemo(
    () => mergeSpaceItems(baseItems, artifactCatalogState.items, trashedKeys),
    [artifactCatalogState.items, baseItems, trashedKeys],
  );
  const cards = useMemo(
    () =>
      buildPinnedFloorCards({
        spaceItems,
        baseCatalogs: baseCatalogState.catalogs,
        openedAtByKey,
        environmentNames,
        labels,
      }),
    [baseCatalogState.catalogs, environmentNames, labels, openedAtByKey, spaceItems],
  );
  const loading = baseCatalogState.isPending || artifactCatalogState.isPending;

  return (
    <Animated.View style={[styles.floorLayer, floorAnimatedStyle]}>
      <ScrollView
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
        <View style={styles.headerRow}>
          <Text className="text-[22px] font-t3-bold text-foreground" style={styles.headerTitle}>
            {gt({ context: "pull-down pinned launcher title" })`Pinned`}
          </Text>
          {cards.length > 0 ? (
            <Text
              className="text-xs font-t3-medium text-foreground-muted"
              style={styles.headerCount}
            >
              {cards.length}
            </Text>
          ) : null}
        </View>

        {openError ? (
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: cardBackground, borderColor: cardBorder },
            ]}
          >
            <SymbolView
              name="exclamationmark.triangle"
              size={15}
              tintColorClassName="accent-icon-muted"
            />
            <Text className="min-w-0 flex-1 text-xs text-foreground-muted">{openError}</Text>
          </View>
        ) : null}

        {loading && cards.length === 0 ? (
          <View style={styles.centerState}>
            <AppActivityIndicator />
          </View>
        ) : cards.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: cardBackground, borderColor: cardBorder },
              !isDark && LIGHT_CARD_SHADOW,
            ]}
          >
            <Text className="text-[15px] font-t3-semibold text-foreground">
              {gt({ context: "empty state title in pull-down pinned launcher" })`No pinned items`}
            </Text>
            <Text className="text-center text-xs text-foreground-muted" style={styles.emptySub}>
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
                isDark={isDark}
                cardBackground={cardBackground}
                cardBorder={cardBorder}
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
  const [previousOpen, setPreviousOpen] = useState(open);
  const dismissRef = useRef<(() => void) | null>(null);
  // Read workspace navigation outside OverlayPortal (OverlayPortalHost renders above NavigationContainer).
  const { openingKey, openError, openCard, resetOpenState } = useOpenPinnedFloorItem(
    open && visible,
  );

  if (previousOpen !== open) {
    setPreviousOpen(open);
    if (!open && hasEntered) {
      setHasEntered(false);
    }
  }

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

  if (!open || !visible) return null;
  return (
    <OverlayPortal>
      <PinnedSecondFloorSurface
        initialOffset={hasEntered ? 0 : props.initialOffset}
        restOffset={props.restOffset ?? 0}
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
  readonly initialOffset: number;
  readonly restOffset: number;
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
  const { openingKey, openError, openCard, bounds, headerFilter, inSidebar } = props;

  const [measuredSurface, setMeasuredSurface] = useState<{
    readonly width: number;
    readonly height: number;
  }>({ width: 0, height: 0 });

  const isDark = colorScheme === "dark";
  const floorBackground = isDark ? colors["--color-screen"] : colors["--color-grouped-card"];
  const cardBackground = colors["--color-card"];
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

  const parkedBottomInset = Math.max(insets.bottom, 12);
  const parkedHeight = PINNED_PARKED_HEADER_HEIGHT + parkedBottomInset;
  const openOffset = Math.max(200, surfaceHeight - parkedHeight);

  const startOffset =
    !props.animateEntry || reduceMotion || props.initialOffset <= 0
      ? openOffset
      : Math.min(Math.max(props.initialOffset, props.restOffset), openOffset);

  const curtainY = useSharedValue(startOffset);
  const finishClose = useCallback(() => {
    props.onClose();
  }, [props]);

  const {
    dismissAnimated,
    panToClose,
    floorAnimatedStyle,
    curtainAnimatedStyle,
    overlayAnimatedStyle,
  } = usePinnedCurtainMotion({
    open: true,
    panEnabled: true,
    translateY: curtainY,
    restOffset: props.restOffset,
    openOffset,
    radiusRange: 48,
    reduceMotion,
    onEntered: props.onEntered,
    onDismissStart: props.onDismissStart,
    onFinishClose: finishClose,
  });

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
    <Animated.View
      testID="pinned-second-floor"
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
      style={[containerFrameStyle, { backgroundColor: floorBackground }, overlayAnimatedStyle]}
    >
      <PinnedSecondFloorBody
        surfaceWidth={surfaceWidth}
        parkedHeight={parkedHeight}
        floorAnimatedStyle={floorAnimatedStyle}
        openingKey={openingKey}
        openError={openError}
        openCard={openCard}
      />

      <GestureDetector gesture={panToClose}>
        <Animated.View
          style={[
            styles.curtain,
            {
              height: surfaceHeight + 48,
              backgroundColor: curtainBackground,
              borderColor: cardBorder,
            },
            isDark ? PINNED_CURTAIN_SHADOW_DARK : PINNED_CURTAIN_SHADOW_LIGHT,
            curtainAnimatedStyle,
          ]}
        >
          <Pressable
            testID="pinned-floor-return-header"
            accessibilityRole="button"
            accessibilityLabel={gt`Return to threads`}
            onPress={dismissAnimated}
          >
            <IosPinnedHeaderBar
              surfaceWidth={surfaceWidth}
              headerFilter={headerFilter}
              isDark={isDark}
              cardBackground={cardBackground}
              cardBorder={cardBorder}
              foregroundColor={colors["--color-foreground"]}
              paddingBottom={parkedBottomInset}
            />
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

function PinnedBentoCard(props: {
  readonly card: PinnedFloorCard;
  readonly width: number | undefined;
  readonly paddingHorizontal: number;
  readonly paddingTop: number;
  readonly paddingBottom: number;
  readonly isDark: boolean;
  readonly cardBackground: string;
  readonly cardBorder: string;
  readonly opening: boolean;
  readonly onPress: () => void;
}) {
  const {
    card,
    width,
    paddingHorizontal,
    paddingTop,
    paddingBottom,
    isDark,
    cardBackground,
    cardBorder,
    opening,
    onPress,
  } = props;
  const palette = pinnedCardPalette(card.tone, isDark ? "dark" : "light");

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
          backgroundColor: cardBackground,
          borderColor: cardBorder,
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
        !isDark && LIGHT_CARD_SHADOW,
      ]}
    >
      <View style={styles.cardTopRow}>
        <View style={[styles.cardIconBox, { backgroundColor: palette.backgroundColor }]}>
          {opening ? (
            <AppActivityIndicator size="small" />
          ) : (
            <SymbolView
              name={card.icon}
              size={17}
              tintColor={palette.iconColor}
              type="monochrome"
            />
          )}
        </View>
        <Text
          numberOfLines={1}
          className="text-[11px] font-t3-medium text-foreground-muted"
          style={styles.cardKindLabel}
        >
          {card.kindLabel}
        </Text>
      </View>

      <View style={styles.cardCopy}>
        <Text
          numberOfLines={1}
          className="text-[14.5px] font-t3-semibold text-foreground"
          style={styles.cardTitle}
        >
          {card.title}
        </Text>
        {card.subtitle ? (
          <Text numberOfLines={1} className="text-[12px] text-foreground-muted">
            {card.subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fullScreenFrame: {
    overflow: "hidden",
    zIndex: 40,
  },
  floorLayer: {
    flex: 1,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    paddingBottom: 14,
  },
  headerTitle: {
    letterSpacing: -0.5,
  },
  headerCount: {
    fontVariant: ["tabular-nums"],
  },
  errorBanner: {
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
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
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
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  cardKindLabel: {
    flexShrink: 1,
  },
  cardCopy: {
    gap: 2,
  },
  cardTitle: {
    letterSpacing: -0.2,
  },
  curtain: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  parkedHeaderContent: {
    paddingTop: 14,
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
    minHeight: 46,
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
  iosParkedActionsPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
    gap: 4,
  },
  parkedIconSlot: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
});

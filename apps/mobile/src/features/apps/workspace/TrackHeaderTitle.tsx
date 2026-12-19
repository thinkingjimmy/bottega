/**
 * [INPUT]: Active Track sub-tab (pullRequests or issues), enabled navigation tabs, theme tokens, window font scale, and native tab activity.
 * [OUTPUT]: Proposal A editorial dual-title header switcher (Pull requests / Issues) with a gliding hairline indicator and single-capability degradation.
 * [POS]: Rendered inside SharedSlotTitle across iOS and Android Track headers so PR/Issue switching lives cleanly in the top bar without stacked capsules.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { use, useLayoutEffect, useRef, useState } from "react";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { AppText as Text } from "../../../components/ui/AppText";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import type { SharedSlotTab } from "../../layout/workspace/navigation-tab-order";
import { useEnabledNavigationTabs } from "../../layout/workspace/navigation-tabs";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import {
  TRACK_HEADER_MAX_FONT_SCALE,
  computeTrackHeaderIndicator,
  resolveTrackHeaderMode,
  resolveTrackHeaderPullRequestsLabel,
  resolveTrackHeaderTransitionFrom,
  type TrackHeaderTabLayout,
} from "./trackHeader.logic";

const INDICATOR_DURATION_MS = 240;
const INDICATOR_EASING = Easing.out(Easing.cubic);
const MIN_TAB_TOUCH_WIDTH = 44;

// Tracks the most recently visible Track sub-tab so the hairline indicator glides smoothly
// across retained pullRequests and issues screens without firing when returning from other tabs.
let lastActiveTrackTab: SharedSlotTab | null = null;

export function TrackHeaderTitle(props: { readonly tab: SharedSlotTab }) {
  const gt = useGT();
  const { scale } = useAndroidControlSizing();
  const { fontScale } = useWindowDimensions();
  const { colors } = useControlTheme();
  const reduceMotion = useReduceMotionEnabled();
  const enabledTabs = useEnabledNavigationTabs();
  const selectTab = useSelectWorkspaceTab();
  const tabActivity = use(NativeWorkspaceTabActivityContext);
  const isVisible = (tabActivity?.active ?? true) && tabActivity?.headerOnly !== true;

  const mode = resolveTrackHeaderMode(enabledTabs);
  const pullRequestsFullLabel = gt`Pull requests`;
  const pullRequestsCompactLabel = gt({ context: "navigation tab, pull requests" })`PRs`;
  const issuesLabel = gt({ context: "screen title, list of issues" })`Issues`;

  const isIos = Platform.OS === "ios";
  const fontSize = 20 * scale;
  const lineHeight = Math.round(24 * scale);
  const letterSpacing = -0.4 * scale;
  const gap = 16 * scale;
  const rowHeight = isIos ? 44 : 40;

  const [availableWidth, setAvailableWidth] = useState(0);
  const pullRequestsLabel = resolveTrackHeaderPullRequestsLabel({
    fullLabel: pullRequestsFullLabel,
    compactLabel: pullRequestsCompactLabel,
    issuesLabel,
    availableWidth,
    fontSize,
    fontScale: isIos ? fontScale : 1,
    maxFontSizeMultiplier: TRACK_HEADER_MAX_FONT_SCALE,
    gap,
  });

  // Preserve each tab's measured bounds independently so a locale change that keeps one
  // label identical does not wait for a suppressed onLayout callback on the unchanged tab.
  const [measured, setMeasured] = useState<Partial<Record<SharedSlotTab, TrackHeaderTabLayout>>>(
    {},
  );

  const indicatorX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);
  const indicatorOpacity = useSharedValue(0);
  const wasVisibleRef = useRef(false);
  const previousTabRef = useRef<SharedSlotTab | null>(null);
  const pendingGlideFromRef = useRef<SharedSlotTab | null>(null);

  const activeIndicator = computeTrackHeaderIndicator(measured, props.tab);
  const activeIndicatorX = activeIndicator?.x ?? null;
  const activeIndicatorWidth = activeIndicator?.width ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives Reanimated UI-thread shared values for the active underline indicator across retained and shared Track headers.
  useLayoutEffect(() => {
    const transitionFrom = resolveTrackHeaderTransitionFrom({
      wasActive: wasVisibleRef.current,
      isActive: isVisible,
      previousTab: previousTabRef.current,
      tab: props.tab,
      lastActiveTrackTab,
    });
    wasVisibleRef.current = isVisible;
    previousTabRef.current = props.tab;

    if (transitionFrom !== null) {
      pendingGlideFromRef.current = transitionFrom;
    }

    if (isVisible) {
      lastActiveTrackTab = props.tab;
    }

    if (activeIndicatorX === null || activeIndicatorWidth === null) {
      return;
    }

    const glideFromTab = pendingGlideFromRef.current;
    const fromIndicator =
      glideFromTab !== null ? computeTrackHeaderIndicator(measured, glideFromTab) : null;

    if (!reduceMotion && isVisible && glideFromTab !== null) {
      if (fromIndicator === null) {
        return;
      }
      pendingGlideFromRef.current = null;
      indicatorX.value = fromIndicator.x;
      indicatorWidth.value = fromIndicator.width;
      indicatorOpacity.value = 1;
      indicatorX.value = withTiming(activeIndicatorX, {
        duration: INDICATOR_DURATION_MS,
        easing: INDICATOR_EASING,
      });
      indicatorWidth.value = withTiming(activeIndicatorWidth, {
        duration: INDICATOR_DURATION_MS,
        easing: INDICATOR_EASING,
      });
      return;
    }

    if (isVisible) {
      pendingGlideFromRef.current = null;
    }

    indicatorX.value = activeIndicatorX;
    indicatorWidth.value = activeIndicatorWidth;
    indicatorOpacity.value = 1;
  }, [
    activeIndicatorWidth,
    activeIndicatorX,
    indicatorOpacity,
    indicatorWidth,
    indicatorX,
    isVisible,
    measured,
    props.tab,
    reduceMotion,
  ]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: indicatorOpacity.value,
    width: indicatorWidth.value,
    transform: [{ translateX: indicatorX.value }],
  }));

  if (mode === "single") {
    return (
      <Text
        allowFontScaling={isIos}
        maxFontSizeMultiplier={TRACK_HEADER_MAX_FONT_SCALE}
        numberOfLines={1}
        className="font-t3-bold text-foreground"
        style={{ fontSize, lineHeight, letterSpacing }}
      >
        {props.tab === "issues" ? issuesLabel : pullRequestsFullLabel}
      </Text>
    );
  }

  const foreground = colors["--color-foreground"];
  const inactiveColor = colors["--color-foreground-muted"];

  const options: ReadonlyArray<{
    readonly value: SharedSlotTab;
    readonly label: string;
    readonly accessibilityLabel: string;
    readonly testID: string;
  }> = [
    {
      value: "pullRequests",
      label: pullRequestsLabel,
      accessibilityLabel: pullRequestsFullLabel,
      testID: "track-header-tab-pull-requests",
    },
    {
      value: "issues",
      label: issuesLabel,
      accessibilityLabel: issuesLabel,
      testID: "track-header-tab-issues",
    },
  ];

  return (
    <View
      testID="track-header-mode-tabs"
      onLayout={(event) => {
        const nextWidth = Math.floor(event.nativeEvent.layout.width);
        if (nextWidth > 0 && nextWidth !== availableWidth) {
          setAvailableWidth(nextWidth);
        }
      }}
      style={
        isIos
          ? { width: "100%", height: rowHeight, justifyContent: "center" }
          : { flex: 1, minWidth: 0, height: rowHeight, justifyContent: "center" }
      }
    >
      <View
        accessibilityRole="tablist"
        style={{
          position: "relative",
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap,
          maxWidth: "100%",
          height: rowHeight,
        }}
      >
        {options.map((option) => {
          const active = option.value === props.tab;
          return (
            <Pressable
              key={option.value}
              testID={option.testID}
              accessibilityRole="tab"
              accessibilityLabel={option.accessibilityLabel}
              accessibilityState={{ selected: active }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                setMeasured((current) => {
                  const prev = current[option.value];
                  if (prev && prev.x === x && prev.width === width) return current;
                  return { ...current, [option.value]: { x, width } };
                });
              }}
              onPress={() => {
                if (active) return;
                void Haptics.selectionAsync().catch(() => undefined);
                selectTab(option.value);
              }}
              style={({ pressed }) => ({
                minWidth: MIN_TAB_TOUCH_WIDTH,
                height: rowHeight,
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 1,
                opacity: pressed && !active ? 0.72 : 1,
                transform: [{ scale: pressed && !active ? 0.97 : 1 }],
              })}
            >
              <Text
                allowFontScaling={isIos}
                maxFontSizeMultiplier={TRACK_HEADER_MAX_FONT_SCALE}
                numberOfLines={1}
                className="font-t3-bold"
                style={{
                  fontSize,
                  lineHeight,
                  letterSpacing,
                  color: active ? foreground : inactiveColor,
                }}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: 0,
              bottom: isIos ? 5 : 3,
              height: 2,
              borderRadius: 999,
              backgroundColor: foreground,
            },
            indicatorStyle,
          ]}
        />
      </View>
    </View>
  );
}

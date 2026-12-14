/**
 * [INPUT]: Window header, remaining quota percentage, usageLimitsShowUsed preference, optional depletion/reset subtitle, column index, theme appearance, reduce-motion setting, and press handler.
 * [OUTPUT]: LiquidUsageColumn — an animated flowing-water vertical column gauge matching Bottega's light and dark themes.
 * [POS]: Shared liquid column primitive rendered by mobile Usage Limits and composer usage panels.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { usageLimitDisplayPercent } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useId, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { Defs, Line, LinearGradient, Path, Stop, Svg } from "react-native-svg";

import { AppText as Text } from "../../../components/ui/AppText";
import { useReduceMotionEnabled } from "../../../lib/appState";
import { cn } from "../../../lib/cn";
import { usageLimitsShowUsedAtom } from "../../../state/preferences";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import {
  buildLiquidWaveGeometry,
  compactDurationText,
  type LiquidWindowHeader,
  type LiquidWindowSubtitle,
  resolveLiquidPalette,
  resolveLiquidTone,
} from "./usageLiquidBars.logic";

const DEFAULT_TANK_HEIGHT = 116;
const COMPACT_TANK_HEIGHT = 86;

export interface LiquidUsageColumnProps {
  readonly header: LiquidWindowHeader;
  readonly fallbackLabel: string;
  readonly remainingPercent: number;
  readonly subtitle: LiquidWindowSubtitle | null;
  readonly columnIndex: number;
  readonly compact?: boolean;
  readonly height?: number;
  readonly selected?: boolean;
  readonly active?: boolean;
  readonly onPress?: (() => void) | undefined;
  readonly accessibilityHint?: string;
  readonly testID?: string;
}

export function LiquidUsageColumn({
  header,
  fallbackLabel,
  remainingPercent,
  subtitle,
  columnIndex,
  compact = false,
  height,
  selected = false,
  active = true,
  onPress,
  accessibilityHint,
  testID,
}: LiquidUsageColumnProps) {
  const gt = useGT();
  const m = useMessages();
  const reduceMotion = useReduceMotionEnabled();
  const showUsed = useAtomValue(usageLimitsShowUsedAtom) === true;
  const { themeAppearance } = useAppearancePreferences();
  const gradientId = useId().replace(/:/g, "");
  const [vesselWidth, setVesselWidth] = useState(0);

  const tankHeight = height ?? (compact ? COMPACT_TANK_HEIGHT : DEFAULT_TANK_HEIGHT);
  const clampedRemaining = Math.max(0, Math.min(100, Math.round(remainingPercent)));
  const displayedPercent = usageLimitDisplayPercent(clampedRemaining, showUsed);
  const tone = resolveLiquidTone(clampedRemaining);
  const palette = resolveLiquidPalette(themeAppearance, tone);
  const geometry =
    vesselWidth > 0
      ? buildLiquidWaveGeometry({
          width: vesselWidth,
          height: tankHeight,
          fillPercent: displayedPercent,
          columnIndex,
        })
      : null;

  const frontShift = useSharedValue(0);
  const backShift = useSharedValue(0);
  const period = geometry?.period ?? 0;
  const shouldAnimate = active && !reduceMotion && displayedPercent > 0 && period > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives dual UI-thread flowing-water loops and cancels on pause or unmount
  useEffect(() => {
    if (!shouldAnimate) {
      cancelAnimation(frontShift);
      cancelAnimation(backShift);
      frontShift.set(0);
      backShift.set(0);
      return;
    }

    const frontDuration = 3900 + (columnIndex % 3) * 480;
    const backDuration = 6100 + ((columnIndex + 1) % 3) * 620;

    frontShift.set(-period);
    frontShift.set(
      withRepeat(
        withTiming(0, {
          duration: frontDuration,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        false,
      ),
    );

    backShift.set(-period);
    backShift.set(
      withRepeat(
        withTiming(0, {
          duration: backDuration,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        false,
      ),
    );

    return () => {
      cancelAnimation(frontShift);
      cancelAnimation(backShift);
    };
  }, [backShift, columnIndex, frontShift, period, shouldAnimate]);

  const frontWaveStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: frontShift.value }],
  }));
  const backWaveStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: backShift.value }],
  }));

  const subtitleText =
    subtitle === null
      ? null
      : subtitle.kind === "runs-out"
        ? gt`Runs out in ~${{ duration: compactDurationText(formatDuration(subtitle.ms, m)) }}`
        : subtitle.countdown.kind === "now"
          ? gt({ context: "usage limit" })`Resets now`
          : subtitle.countdown.kind === "momentarily"
            ? gt`Resets momentarily`
            : gt`Resets in ${{ duration: compactDurationText(formatDuration(subtitle.countdown.ms, m)) }}`;

  const titleForA11y =
    [header.primary, header.secondary].filter(Boolean).join(" ") || fallbackLabel;
  const percentAccessibilityLabel = showUsed
    ? gt`${{ label: titleForA11y }}, ${{ used: displayedPercent }}% used`
    : gt`${{ label: titleForA11y }}, ${{ remaining: clampedRemaining }}% left`;
  const resolvedAccessibilityLabel = subtitleText
    ? `${percentAccessibilityLabel}, ${subtitleText}`
    : percentAccessibilityLabel;

  const selectedBorderColor = themeAppearance === "dark" ? "#e5e5e5" : "#171717";

  const content = (
    <View className="min-w-0 flex-1">
      {header.primary.length > 0 || header.secondary ? (
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          className={cn(
            "mb-1.5",
            compact ? "text-[11px] leading-[15px]" : "text-[12px] leading-[16px]",
          )}
        >
          {header.primary.length > 0 ? (
            <Text className="font-t3-semibold text-foreground">{header.primary}</Text>
          ) : null}
          {header.secondary ? (
            <Text className="text-foreground-muted">
              {header.primary.length > 0 ? ` ${header.secondary}` : header.secondary}
            </Text>
          ) : null}
        </Text>
      ) : null}

      <View
        collapsable={false}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.width);
          if (next > 0) {
            setVesselWidth((previous) => (previous === next ? previous : next));
          }
        }}
        style={{
          height: tankHeight,
          borderRadius: 8,
          borderWidth: selected ? 1.5 : 1,
          borderColor: selected ? selectedBorderColor : palette.vesselBorder,
          backgroundColor: palette.vesselBackground,
          overflow: "hidden",
        }}
      >
        {geometry ? (
          <>
            {displayedPercent > 0 ? (
              <>
                <Animated.View
                  pointerEvents="none"
                  style={[
                    {
                      position: "absolute",
                      left: 0,
                      top: 0,
                      width: geometry.svgWidth,
                      height: tankHeight,
                    },
                    backWaveStyle,
                  ]}
                >
                  <Svg width={geometry.svgWidth} height={tankHeight} accessible={false}>
                    <Path d={geometry.backFillPath} fill={palette.backFill} />
                    <Path
                      d={geometry.backStrokePath}
                      fill="none"
                      stroke={palette.backStroke}
                      strokeWidth={1.1}
                      strokeLinecap="round"
                    />
                  </Svg>
                </Animated.View>

                <Animated.View
                  pointerEvents="none"
                  style={[
                    {
                      position: "absolute",
                      left: 0,
                      top: 0,
                      width: geometry.svgWidth,
                      height: tankHeight,
                    },
                    frontWaveStyle,
                  ]}
                >
                  <Svg width={geometry.svgWidth} height={tankHeight} accessible={false}>
                    <Defs>
                      <LinearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
                        <Stop offset="0%" stopColor={palette.frontFillTop} />
                        <Stop offset="50%" stopColor={palette.frontFillMid} />
                        <Stop offset="100%" stopColor={palette.frontFillBottom} />
                      </LinearGradient>
                    </Defs>
                    <Path d={geometry.frontFillPath} fill={`url(#${gradientId})`} />
                    <Path
                      d={geometry.frontStrokePath}
                      fill="none"
                      stroke={palette.frontStroke}
                      strokeWidth={1.6}
                      strokeLinecap="round"
                    />
                  </Svg>
                </Animated.View>
              </>
            ) : null}

            {/* Quarter-height dashed ticks etched on the front glass so scale stays readable over liquid. */}
            <View pointerEvents="none" className="absolute inset-0">
              <Svg width={vesselWidth} height={tankHeight} accessible={false}>
                {geometry.gridLinesY.map((y) => (
                  <Line
                    key={y}
                    x1={0}
                    x2={vesselWidth}
                    y1={y}
                    y2={y}
                    stroke={palette.gridLine}
                    strokeWidth={1}
                    strokeDasharray="3,3"
                  />
                ))}
              </Svg>
            </View>
          </>
        ) : null}
      </View>

      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.72}
        className={cn(
          "mt-2 font-mono font-bold tabular-nums tracking-tight",
          compact ? "text-[18px] leading-[22px]" : "text-[22px] leading-[26px]",
          tone === "danger" ? "text-danger-foreground" : "text-foreground",
        )}
      >
        {displayedPercent}%
      </Text>

      {subtitleText ? (
        <Text
          numberOfLines={3}
          className={cn(
            "mt-0.5 font-mono tabular-nums",
            compact ? "text-[10px] leading-[14px]" : "text-[11px] leading-[15px]",
            subtitle?.tone === "warning"
              ? "text-warning-foreground"
              : subtitle?.tone === "danger"
                ? "text-danger-foreground"
                : "text-foreground-muted",
          )}
        >
          {subtitleText}
        </Text>
      ) : null}
    </View>
  );

  if (!onPress) {
    return (
      <View
        testID={testID}
        accessible
        accessibilityLabel={resolvedAccessibilityLabel}
        className="min-w-0 flex-1"
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={resolvedAccessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={selected ? { selected: true } : undefined}
      onPress={onPress}
      className="min-w-0 flex-1 active:opacity-75"
    >
      {content}
    </Pressable>
  );
}

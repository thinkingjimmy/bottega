/**
 * [INPUT]: The model's reasoning levels and selected option.
 * [OUTPUT]: A stepped slider for touch and accessibility, optionally with details above the track.
 * [POS]: The reasoning panel below the model list and the composer's permission panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Haptics from "expo-haptics";
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";

const THUMB_SIZE = 28;
const DOT_SIZE = 5;

export function AndroidReasoningSlider(props: {
  readonly label: string;
  readonly options: ReadonlyArray<{
    readonly value: string | boolean;
    readonly label: string;
    /** Shown under the title above the track; any detail switches to the stacked layout. */
    readonly detail?: string | undefined;
    readonly disabled?: boolean | undefined;
  }>;
  readonly selectedIndex: number;
  readonly lockedLabel: string | undefined;
  /** The top stop's gradient marks reasoning's maximum; other scales stay plain. */
  readonly highlightTop?: boolean;
  readonly onChange: (index: number) => void;
}) {
  const [width, setWidth] = useState(0);
  const [draft, setDraft] = useState<number | null>(null);
  const disabled = props.lockedLabel !== undefined;
  const index = draft ?? props.selectedIndex;
  const valueLabel = props.lockedLabel ?? props.options[index]?.label;
  const last = props.options.length - 1;
  const travel = Math.max(0, width - THUMB_SIZE);
  const atTop = props.highlightTop !== false && last >= 2 && index === last;
  const stacked = props.options.some((option) => option.detail !== undefined);
  const thumbLeft = (stop: number) => (travel * stop) / last;
  const stopAt = (x: number) =>
    Math.min(last, Math.max(0, Math.round(((x - THUMB_SIZE / 2) / Math.max(1, travel)) * last)));
  const commit = (next: number) => {
    if (disabled || next === props.selectedIndex || !props.options[next]) return;
    if (props.options[next]?.disabled) return;
    void Haptics.selectionAsync().catch(() => undefined);
    props.onChange(next);
  };

  return (
    <View className={stacked ? "px-4 pt-3 pb-2" : "border-t border-border-subtle px-3 pt-2 pb-1"}>
      {stacked ? (
        // Above the track, so the finger dragging it never covers the description.
        <View className="min-h-[64px] gap-0.5 pb-1">
          <AppText className="text-xs text-foreground-muted">{props.label}</AppText>
          <AppText className="text-base font-t3-semibold text-foreground" numberOfLines={1}>
            {valueLabel}
          </AppText>
          <AppText className="text-sm text-foreground-muted" numberOfLines={2}>
            {props.options[index]?.detail}
          </AppText>
        </View>
      ) : (
        <View className="flex-row items-baseline justify-between gap-2">
          <AppText className="shrink text-xs text-foreground-muted">{props.label}</AppText>
          <AppText
            className={cn("shrink text-xs font-t3-medium", atTop && "text-primary-text")}
            numberOfLines={1}
          >
            {valueLabel}
          </AppText>
        </View>
      )}
      <View
        accessible
        accessibilityLabel={props.label}
        accessibilityRole="adjustable"
        accessibilityState={{ disabled }}
        accessibilityValue={{
          min: 0,
          max: last,
          ...(index >= 0 ? { now: index } : {}),
          text: valueLabel,
        }}
        accessibilityActions={disabled ? [] : [{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === "increment") commit(index + 1);
          if (nativeEvent.actionName === "decrement") commit(index - 1);
        }}
        className={cn("h-[44px] justify-center", disabled && "opacity-50")}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onStartShouldSetResponder={() => !disabled && travel > 0}
        onResponderGrant={({ nativeEvent }) => setDraft(stopAt(nativeEvent.locationX))}
        onResponderMove={({ nativeEvent }) => setDraft(stopAt(nativeEvent.locationX))}
        onResponderRelease={({ nativeEvent }) => {
          setDraft(null);
          commit(stopAt(nativeEvent.locationX));
        }}
        onResponderTerminate={() => setDraft(null)}
      >
        <View
          pointerEvents="none"
          className="h-[28px] justify-center overflow-hidden rounded-[14px] bg-foreground/10"
        >
          {width > 0 ? (
            <>
              {index < 0 ? null : (
                <View
                  className={cn(
                    "absolute inset-y-0 left-0 rounded-[14px] bg-primary",
                    atTop && "bg-linear-to-r from-focus to-primary",
                  )}
                  style={{ width: thumbLeft(index) + THUMB_SIZE }}
                />
              )}
              {props.options.map((option, stop) => (
                <View
                  key={String(option.value)}
                  className={cn(
                    "absolute rounded-full",
                    atTop
                      ? "bg-white/70"
                      : stop <= index
                        ? "bg-primary-foreground/55"
                        : "bg-foreground-muted/40",
                  )}
                  style={{
                    height: DOT_SIZE,
                    width: DOT_SIZE,
                    left: thumbLeft(stop) + (THUMB_SIZE - DOT_SIZE) / 2,
                  }}
                />
              ))}
              {index < 0 ? null : (
                <View
                  className="absolute inset-y-0 rounded-[14px] border border-black/10 bg-white"
                  style={{ left: thumbLeft(index), width: THUMB_SIZE }}
                />
              )}
            </>
          ) : null}
        </View>
      </View>
    </View>
  );
}

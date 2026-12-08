import { Slider } from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";
import * as Haptics from "expo-haptics";
import { useRef } from "react";
import { View } from "react-native";

import { AppText as Text } from "./AppText";
import { SymbolView } from "./AppSymbol";
import { NativeThemeHost } from "./NativeThemeHost.android";
import { useControlTheme } from "./useControlTheme";
import type { SliderRowProps } from "./SliderRow.types";

export function SliderRow(props: SliderRowProps) {
  const { colors } = useControlTheme();
  // The value of the drag in progress; null between drags.
  const draft = useRef<number | null>(null);
  const commit = (value: number) => {
    if (props.disabled) return;
    const next = Math.min(
      props.max,
      Math.max(props.min, props.min + Math.round((value - props.min) / props.step) * props.step),
    );
    if (next === props.value) return;
    void Haptics.selectionAsync().catch(() => undefined);
    props.onChange(next);
  };
  return (
    <View className={props.disabled ? "gap-2 p-4 opacity-45" : "gap-2 p-4"}>
      <View className="flex-row items-center gap-3">
        {/* bottega: Render the leading symbol only when provided so Settings slider rows align flush-left. */}
        {props.icon ? (
          <SymbolView name={props.icon} size={20} tintColorClassName="accent-icon" />
        ) : null}
        <Text textRole="body" className="min-w-0 flex-1 text-foreground">
          {props.label}
        </Text>
        <Text
          textRole="footnote"
          className="font-t3-medium text-foreground-muted"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {props.valueLabel}
        </Text>
      </View>
      <View
        accessible
        accessibilityLabel={props.label}
        accessibilityRole="adjustable"
        accessibilityState={{ disabled: Boolean(props.disabled) }}
        accessibilityValue={{
          min: props.min,
          max: props.max,
          now: props.value,
          text: props.valueLabel,
        }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === "increment") commit(props.value + props.step);
          else if (nativeEvent.actionName === "decrement") commit(props.value - props.step);
        }}
      >
        {/* bottega: Match iOS by showing optional min/max scale icons beside the Android slider. */}
        <View
          className="flex-row items-center gap-3"
          importantForAccessibility="no-hide-descendants"
        >
          {props.minimumIcon ? (
            <SymbolView name={props.minimumIcon} size={15} tintColorClassName="accent-icon-muted" />
          ) : null}
          <NativeThemeHost style={{ flex: 1, height: 44 }}>
            <Slider
              min={props.min}
              max={props.max}
              value={props.value}
              steps={Math.max(0, Math.round((props.max - props.min) / props.step) - 1)}
              enabled={!props.disabled}
              modifiers={[fillMaxWidth()]}
              colors={{
                thumbColor: colors["--color-primary"],
                activeTrackColor: colors["--color-primary"],
                inactiveTrackColor: colors["--color-secondary"],
              }}
              onValueChange={(value) => {
                draft.current = value;
              }}
              onValueChangeFinished={() => {
                const value = draft.current;
                draft.current = null;
                if (value !== null) commit(value);
              }}
            />
          </NativeThemeHost>
          {props.maximumIcon ? (
            <SymbolView name={props.maximumIcon} size={22} tintColorClassName="accent-icon-muted" />
          ) : null}
        </View>
      </View>
    </View>
  );
}

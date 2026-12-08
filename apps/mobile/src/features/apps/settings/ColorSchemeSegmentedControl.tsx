/**
 * [INPUT]: Selected theme mode, disabled state, and mode-change callback from ThemeAppearanceSection.
 * [OUTPUT]: Option C's lightweight 3-segment Color scheme capsule (System / Light / Dark).
 * [POS]: Replaces bulky phone-preview cards in mobile Appearance settings with a compact HIG control.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, useGT, useMessages, type Msg } from "gt-react-native";
import { Platform, Pressable, View } from "react-native";

import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import type { MobileThemeMode } from "../../../lib/mobileTheme";
import { SETTINGS_NESTED_RADIUS, SETTINGS_SEGMENT_TRACK_RADIUS } from "./iosSettingsStyle";

const COLOR_SCHEME_SEGMENTS: ReadonlyArray<{
  readonly id: MobileThemeMode;
  readonly icon: AppSymbolName;
  readonly label: string | Msg;
}> = [
  {
    id: "system",
    icon: "circle.lefthalf.filled",
    label: msg({ context: "appearance follows the system" })`System`,
  },
  {
    id: "light",
    icon: "sun.max",
    label: msg({ context: "light appearance" })`Light`,
  },
  {
    id: "dark",
    icon: "moon",
    label: msg({ context: "dark appearance" })`Dark`,
  },
];

export function ColorSchemeSegmentedControl(props: {
  readonly disabled: boolean;
  readonly selected: MobileThemeMode;
  readonly onSelect: (mode: MobileThemeMode) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const label = gt`Color scheme`;

  return (
    <View className="gap-2">
      <Text textRole="footnote" className="px-2 font-t3-medium text-foreground-muted">
        {label}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{ borderRadius: SETTINGS_SEGMENT_TRACK_RADIUS }}
        className={cn(
          "flex-row gap-1 border-continuous bg-grouped-card p-1",
          props.disabled && "opacity-45",
        )}
      >
        {COLOR_SCHEME_SEGMENTS.map((segment) => {
          const isSelected = segment.id === props.selected;
          const segmentLabel = m(segment.label);
          return (
            <Pressable
              key={segment.id}
              accessibilityRole="radio"
              accessibilityLabel={gt`${{ mode: segmentLabel }} appearance`}
              accessibilityState={{ checked: isSelected, disabled: props.disabled }}
              disabled={props.disabled}
              onPress={() => props.onSelect(segment.id)}
              style={[
                { borderRadius: SETTINGS_NESTED_RADIUS },
                isSelected && Platform.OS === "ios"
                  ? {
                      shadowColor: "#000000",
                      shadowOpacity: 0.08,
                      shadowRadius: 3,
                      shadowOffset: { width: 0, height: 1 },
                    }
                  : undefined,
                isSelected && Platform.OS === "android" ? { elevation: 1 } : undefined,
              ]}
              className={cn(
                "min-h-10 flex-1 flex-row items-center justify-center gap-1.5 border-continuous px-2 py-2 active:opacity-75",
                isSelected ? "bg-card" : "bg-transparent",
              )}
            >
              <SymbolView
                name={segment.icon}
                size={15}
                tintColorClassName={isSelected ? "accent-icon" : "accent-icon-muted"}
                type="monochrome"
                weight={isSelected ? "semibold" : "regular"}
              />
              <Text
                textRole="footnote"
                numberOfLines={1}
                className={
                  isSelected
                    ? "font-t3-semibold text-foreground"
                    : "font-t3-medium text-foreground-muted"
                }
              >
                {segmentLabel}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

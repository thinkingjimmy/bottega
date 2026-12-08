/**
 * [INPUT]: A model option, its current value or selection, and the upstream change handler.
 * [OUTPUT]: A monochrome cross-platform toggle, disclosure or selectable settings row with an inset separator.
 * [POS]: Presents settings for the Android Agent sheet and its nested option pages without SwiftUI dependencies.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { useIosAgentSheetSurface } from "./iosAgentSheetTheme";

export type AgentSetting = {
  readonly label: string;
  readonly isLast?: boolean;
  readonly surfaceBg?: string;
  readonly separatorColor?: string;
} & (
  | { readonly value: boolean; readonly onValueChange: (value: boolean) => void }
  | {
      readonly onPress: () => void;
      readonly value?: string | undefined;
      readonly description?: string | undefined;
      readonly selected?: boolean;
      readonly disabled?: boolean | undefined;
    }
);

export function IosAgentSettingRow(props: AgentSetting) {
  const surface = useIosAgentSheetSurface();
  const surfaceBg = props.surfaceBg ?? surface.cardBg;
  const separatorColor = props.separatorColor ?? surface.separatorColor;
  return (
    <View style={{ backgroundColor: surfaceBg }}>
      {"onValueChange" in props ? (
        <View className="min-h-[50px] flex-row items-center px-4">
          <Pressable
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            onPress={() => props.onValueChange(!props.value)}
            className="min-h-[50px] flex-1 justify-center py-2 pr-3 active:opacity-60"
          >
            <AppText textRole="body">{props.label}</AppText>
          </Pressable>
          <ThemedSwitch
            accessibilityLabel={props.label}
            value={props.value}
            onValueChange={props.onValueChange}
          />
        </View>
      ) : (
        <Pressable
          accessibilityRole={props.selected !== undefined ? "radio" : "button"}
          accessibilityLabel={[props.label, props.value, props.description]
            .filter(Boolean)
            .join(", ")}
          accessibilityState={{
            ...(props.selected !== undefined ? { checked: props.selected } : {}),
            disabled: props.disabled === true,
          }}
          disabled={props.disabled === true}
          onPress={props.onPress}
          className="min-h-[50px] flex-row items-center justify-between gap-3 px-4 py-2.5 active:opacity-65"
          style={{ opacity: props.disabled ? 0.45 : 1 }}
        >
          <View className="min-w-0 flex-1">
            <AppText textRole="body" className="text-foreground">
              {props.label}
            </AppText>
            {props.description ? (
              <AppText className="mt-0.5 text-xs text-foreground-muted">
                {props.description}
              </AppText>
            ) : null}
          </View>
          {props.selected === false ? null : (
            <View className="min-w-0 shrink flex-row items-center gap-2">
              {props.value ? (
                <AppText textRole="body" numberOfLines={1} className="shrink text-foreground-muted">
                  {props.value}
                </AppText>
              ) : null}
              <SymbolView
                name={props.selected ? "checkmark" : "chevron.right"}
                size={props.selected ? 17 : 13}
                weight="semibold"
                tintColorClassName={props.selected ? "accent-icon" : "accent-chevron"}
                type="monochrome"
              />
            </View>
          )}
        </Pressable>
      )}
      {props.isLast ? null : (
        <View
          className="ml-4"
          style={{ height: StyleSheet.hairlineWidth, backgroundColor: separatorColor }}
        />
      )}
    </View>
  );
}

/**
 * [INPUT]: A model option, its current value or selection, and the upstream change handler.
 * [OUTPUT]: A monochrome iOS system toggle, disclosure or selectable settings row with an inset separator.
 * [POS]: Presents settings for the iOS Agent sheet and its nested option pages.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Host, ListItem } from "@expo/ui";
import {
  accessibilityAddTraits,
  accessibilityLabel,
  contentShape,
  disabled,
  frame,
  padding,
  shapes,
} from "@expo/ui/swift-ui/modifiers";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { useControlTheme } from "../../../components/ui/useControlTheme";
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
  const { colorScheme } = useControlTheme();
  const surface = useIosAgentSheetSurface();
  const surfaceBg = props.surfaceBg ?? surface.cardBg;
  const separatorColor = props.separatorColor ?? surface.separatorColor;
  return (
    <View style={{ backgroundColor: surfaceBg }}>
      {"onValueChange" in props ? (
        <View
          accessible
          accessibilityRole="switch"
          accessibilityLabel={props.label}
          accessibilityState={{ checked: props.value }}
          onAccessibilityTap={() => props.onValueChange(!props.value)}
          className="min-h-[50px] flex-row items-center px-4"
        >
          <Pressable
            accessible={false}
            onPress={() => props.onValueChange(!props.value)}
            className="min-h-[50px] flex-1 justify-center py-2 pr-3 active:opacity-60"
          >
            <AppText textRole="body">{props.label}</AppText>
          </Pressable>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <ThemedSwitch value={props.value} onValueChange={props.onValueChange} />
          </View>
        </View>
      ) : (
        <Host matchContents={{ vertical: true }} colorScheme={colorScheme}>
          <ListItem
            onPress={props.onPress}
            supportingText={props.description}
            modifiers={[
              padding({ horizontal: 16, vertical: 8 }),
              frame({ minHeight: 50 }),
              contentShape(shapes.rectangle()),
              disabled(props.disabled === true),
              accessibilityLabel(
                [props.label, props.value, props.description].filter(Boolean).join(", "),
              ),
              ...(props.selected ? [accessibilityAddTraits(["isSelected"])] : []),
            ]}
            trailing={
              props.selected === false ? null : (
                <View className="flex-row items-center gap-2">
                  {props.value ? (
                    <AppText textRole="body" className="text-foreground-muted">
                      {props.value}
                    </AppText>
                  ) : null}
                  <SymbolView
                    name={props.selected ? "checkmark" : "chevron.right"}
                    size={props.selected ? 17 : 13}
                    weight="semibold"
                    tintColorClassName={props.selected ? "accent-icon" : "accent-chevron"}
                  />
                </View>
              )
            }
          >
            {props.label}
          </ListItem>
        </Host>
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

/**
 * [INPUT]: Label, current value, menu actions, and selection callback for a Settings picker row.
 * [OUTPUT]: Bottega-styled mobile Settings select row opening a native menu or rendering static value text.
 * [POS]: Shared select row inside mobile Settings screens matching iOS-style grouped cards and Android ripple feedback.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MenuAction } from "@react-native-menu/menu";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import { useResolveClassNames } from "uniwind";

import { type AppSymbolName, SymbolView } from "../../../components/ui/AppSymbol";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { Menu } from "../../../components/ui/Menu";
import { RowPressable } from "../../../components/ui/RowPressable";
import { useIosSettingsStyle } from "./iosSettingsStyle";

/** A label and its value, opening a menu to pick another; plain text while `actions` is empty. */
export function SettingsSelectRow(props: {
  readonly icon?: AppSymbolName;
  readonly label: string;
  readonly value: string;
  readonly valueIcon?: ReactNode;
  readonly actions: MenuAction[];
  readonly onSelect: (id: string) => void;
  readonly borderTop?: boolean;
  /** Dims the row and keeps its menu closed, such as while a save is in flight. */
  readonly disabled?: boolean;
}) {
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const iosSettingsStyle = useIosSettingsStyle();
  const leadingIcon = iosSettingsStyle ? undefined : props.icon;
  const accessibilityLabel = [props.label, props.value].filter(Boolean).join(", ");
  const chevron = (
    <SymbolView
      name="chevron.up.chevron.down"
      size={15}
      tintColorClassName="accent-chevron"
      type="monochrome"
      weight="semibold"
    />
  );
  const trailing = props.valueIcon ? (
    <View className="flex-row items-center gap-2">
      {props.valueIcon}
      {chevron}
    </View>
  ) : (
    chevron
  );

  if (props.actions.length === 0 || props.disabled) {
    return (
      <ListRowLayout
        icon={leadingIcon}
        label={props.label}
        detail={props.value}
        separated={props.borderTop}
        disabled={props.disabled}
        accessory={props.actions.length === 0 ? props.valueIcon : trailing}
      />
    );
  }

  return (
    <Menu
      title={props.label}
      accessibilityLabel={accessibilityLabel}
      actions={props.actions}
      onPressAction={({ nativeEvent }) => props.onSelect(nativeEvent.event)}
    >
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => undefined}
        android_ripple={{ color: rippleStyle.backgroundColor }}
        unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
        className="bg-grouped-card"
      >
        <ListRowLayout
          icon={leadingIcon}
          label={props.label}
          detail={props.value}
          separated={props.borderTop}
          accessory={trailing}
        />
      </RowPressable>
    </Menu>
  );
}

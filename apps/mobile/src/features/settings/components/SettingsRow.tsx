/**
 * [INPUT]: Settings targets, sidebar selection, and the shared list row controls.
 * [OUTPUT]: A Settings row that opens its page or runs its action.
 * [POS]: Renders rows in the Settings sidebar, index, and detail pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation, useRoute } from "@react-navigation/native";
import { use, type ComponentProps } from "react";
import { Platform } from "react-native";

import { ListRow } from "../../../components/ui/ListRow";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
// bottega: Align flat split sidebar pill radius with Option C's concentric 14px nested radius.
import { SETTINGS_NESTED_RADIUS } from "../../apps/settings/iosSettingsStyle";
import type { SettingsLegalDocumentTarget, SettingsPageTarget } from "./settings-page-targets";
import { SettingsSidebarContext } from "./SettingsSection";
import { openSettings, pushSettingsPage } from "../settings-navigation";

export function SettingsRow(props: {
  readonly disabled?: boolean;
  readonly icon: ComponentProps<typeof ListRow>["icon"];
  readonly label: string;
  readonly value?: string;
  readonly valuePosition?: "below" | "trailing";
  readonly target?: SettingsPageTarget;
  readonly fullScreenTarget?: SettingsLegalDocumentTarget;
  readonly onPress?: () => void;
  // bottega: Show an inset hairline above non-first rows in card sections (omitted in sidebar).
  readonly separated?: boolean;
}) {
  const navigation = useNavigation();
  const sidebar = use(SettingsSidebarContext);
  // The Settings list opens pages in place of the detail column; a page's own rows push below.
  const inList = ["Home", "Settings"].includes(useRoute().name);
  // bottega: Keep row values inline on the trailing side in Android Settings, matching iOS.
  const valueBelow = props.valuePosition === "below";
  const content = {
    icon: props.icon,
    label: props.label,
    description: valueBelow ? props.value : undefined,
    detail: valueBelow ? undefined : props.value,
    disabled: props.disabled,
  };
  const onPress = () => {
    if (props.target) {
      if (inList) openSettings(navigation, props.target);
      else pushSettingsPage(navigation, props.target);
    } else if (props.fullScreenTarget) {
      navigation.navigate(props.fullScreenTarget);
    } else {
      props.onPress?.();
    }
  };
  if (sidebar) {
    const selected = props.target !== undefined && props.target === sidebar.selected;
    return (
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={[props.label, props.value].filter(Boolean).join(", ")}
        accessibilityState={{ disabled: Boolean(props.disabled), selected }}
        disabled={props.disabled}
        onPress={onPress}
        // bottega: The sidebar uses its own hover color over the drawer and 14px active pill radius.
        interactionClassName={Platform.OS === "android" ? "bg-thread-hover" : undefined}
        style={{ borderRadius: SETTINGS_NESTED_RADIUS }}
        className={cn("border-continuous", selected && "bg-thread-selected")}
      >
        <ListRowLayout {...content} />
      </RowPressable>
    );
  }
  return <ListRow {...content} separated={props.separated} onPress={onPress} />;
}

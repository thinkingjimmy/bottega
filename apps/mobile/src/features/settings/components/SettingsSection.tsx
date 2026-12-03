/**
 * [INPUT]: The active Settings list presentation and list section controls.
 * [OUTPUT]: Settings sections and their shared list presentation context.
 * [POS]: Selects the sidebar or card layout for Settings rows and groups.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use, type ComponentProps } from "react";
import { Platform, View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { ListSection } from "../../../components/ui/ListSection";
import { MOBILE_SHAPE } from "../../../lib/designTokens";

/**
 * Selects plain rows for the sidebar and the Android portrait list. The selected row marks the
 * page open beside the list in split view.
 */
export const SettingsSidebarContext = createContext<{ readonly selected: string | null } | null>(
  null,
);

export function SettingsSection(props: ComponentProps<typeof ListSection>) {
  // bottega: Use the Android workspace panel radius throughout Settings.
  if (!use(SettingsSidebarContext)) {
    return (
      <ListSection
        {...props}
        radius={Platform.OS === "android" ? MOBILE_SHAPE.workspacePanel : props.radius}
      />
    );
  }
  return (
    <View className="gap-1">
      {props.title ? (
        <View className="flex-row items-center justify-between gap-3 px-2">
          <View className="min-w-0 flex-1 flex-row items-center gap-2">
            {props.titleIcon}
            <Text textRole="footnote" className="shrink font-t3-medium text-foreground-muted">
              {props.title}
            </Text>
          </View>
          {props.trailing}
        </View>
      ) : null}
      <View>{props.children}</View>
      {props.footer ? (
        <Text textRole="footnote" className="px-2 text-foreground-muted">
          {props.footer}
        </Text>
      ) : null}
    </View>
  );
}

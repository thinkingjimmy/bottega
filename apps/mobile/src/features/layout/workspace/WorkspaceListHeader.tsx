import { useGT, useMessages } from "gt-react-native";
import { useRef } from "react";
import type { SearchBarCommands } from "react-native-screens";

import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { useHardwareKeyboardCommand } from "../../keyboard/hardwareKeyboardCommands";
import { getConnectionAwareBrandHeaderOptions } from "./brand-header-options";
import { createWorkspaceListHeaderItems } from "./workspace-list-header-items";
import {
  workspaceListFilterIcon,
  type WorkspaceListHeaderProps,
} from "./WorkspaceListHeader.types";

export function WorkspaceListHeader(props: WorkspaceListHeaderProps) {
  return props.sidebar ? <SidebarColumnHeader {...props} sidebar={props.sidebar} /> : null;
}

function SidebarColumnHeader(
  props: WorkspaceListHeaderProps & {
    readonly sidebar: NonNullable<WorkspaceListHeaderProps["sidebar"]>;
  },
) {
  const gt = useGT();
  const m = useMessages();
  const { search, sidebar } = props;
  const searchBarRef = useRef<SearchBarCommands>(null);
  useHardwareKeyboardCommand("focusSearch", () => {
    // bottega: Route ⌘F directly to ThreadSearchModal when the sidebar uses the shared modal search.
    if (search.onPress) {
      search.onPress();
      return true;
    }
    const focus = () => searchBarRef.current?.focus();
    if (!sidebar.visible) {
      sidebar.onRequestVisibility();
      // Focus once the revealed sidebar has slid in.
      setTimeout(focus, 240);
    } else {
      focus();
    }
    return true;
  });
  const items = createWorkspaceListHeaderItems({
    // bottega: Put a native magnifying-glass trigger in the sidebar header when ThreadSearchModal owns search.
    search: search.onPress
      ? {
          accessibilityLabel: search.accessibilityLabel,
          onPress: search.onPress,
        }
      : undefined,
    filter: {
      accessibilityLabel: gt`Filter threads`,
      icon: workspaceListFilterIcon(props.filter.customized),
      title: gt`Thread list options`,
      items: props.filter.items,
      // bottega: Allow the fallback iOS sidebar to open the unified ThreadFilterSheet.
      onPress: props.filter.onPress,
    },
    onOpenSettings: props.onOpenSettings,
    resolve: m,
  });

  return (
    <NativeStackScreenOptions
      optionsVersion={[items, sidebar.width]}
      options={{
        ...getConnectionAwareBrandHeaderOptions({
          headerWidth: sidebar.width,
          trailingItemCount: items.length,
          onOpenEnvironments: props.onOpenEnvironments,
          fallbackTitleStyle: { fontSize: 18, fontWeight: "800" },
          resolve: m,
        }),
        // bottega: Omit stacked UIKit search when the sidebar opens the shared ThreadSearchModal.
        headerSearchBarOptions: search.onPress
          ? undefined
          : {
              ref: searchBarRef,
              autoCapitalize: "none",
              hideNavigationBar: false,
              hideWhenScrolling: false,
              obscureBackground: false,
              placeholder: search.placeholder,
              placement: "stacked",
              onCancelButtonPress: () => search.onChangeText(""),
              onChangeText: (event) => search.onChangeText(event.nativeEvent.text),
            },
        unstable_headerRightItems: () => items,
      }}
    />
  );
}

// bottega: The dock groups Chats, configurable direct slots, Slot 4 E2 switcher, and New chat.
import {
  IosHomeDockMenus,
  useIosHomeDockController,
} from "../../apps/workspace/IosHomeDockController.ios";
import type {
  IosNativeTabDescriptor,
  IosTabLongPressEvent,
} from "../../apps/workspace/iosHomeDockDescriptors";
// bottega: Trigger Space's Create sheet from the trailing dock button while Space is active.
import { triggerSpaceCreate } from "../../apps/space/spaceCreateTrigger";
import { IosWorkspaceComposeButton } from "../../apps/workspace/IosWorkspaceComposeButton";
import {
  IOS_HOME_SELECTED_SYMBOLS,
  iosCompactTabBarStyle,
  useCachedIosTabRowLayout,
  useIosDockOwnsCompose,
  useIosWorkspaceTabBar,
  type IosTabRowLayout,
} from "../../apps/workspace/useIosWorkspaceTabBar";
import { requireNativeView } from "expo";
import { View, type ColorValue, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { nativeSidebarColumnWidth } from "../../../lib/layout";
import { useSelectWorkspaceTab } from "./useSelectWorkspaceTab";
import { useWorkspaceCompose } from "./useWorkspaceCompose";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";

// bottega: The animated container only needs the native dock's footprint.
export const IOS_WORKSPACE_DOCK_HEIGHT = 128;

const NativeSidebarTabBar = requireNativeView<
  ViewProps & {
    tabs: readonly string[];
    // bottega: Dynamic descriptors and long-press callbacks drive Slot 2/3 replacement and Slot 4 E2 memory.
    tabDescriptors?: readonly IosNativeTabDescriptor[];
    selectedTab: string;
    selectedColor: ColorValue;
    selectedSymbols: typeof IOS_HOME_SELECTED_SYMBOLS;
    appearance: string;
    onSelectionChange: (event: NativeSyntheticEvent<{ tab: string }>) => void;
    onTabLongPress?: (event: NativeSyntheticEvent<IosTabLongPressEvent>) => void;
    onTabRowLayout: (event: NativeSyntheticEvent<IosTabRowLayout>) => void;
  }
>("T3NativeControls", "SidebarTabBar");

/**
 * The workspace tab bar wherever it's drawn. A sidebar column hosts it so it slides with the
 * column; over a page the window hosts it at the column's width, so both draw the same bar.
 */
export function WorkspaceTabDock(props: { readonly placement: "column" | "window" }) {
  const { enabled, selected, selectedColor, selectedTab, settingsOpen } = useIosWorkspaceTabBar();
  const { layout } = useAdaptiveWorkspaceLayout();
  const insets = useSafeAreaInsets();
  // bottega: Remember native tab row metrics across dock remounts so compose stays aligned.
  const { row, onTabRowLayout } = useCachedIosTabRowLayout(props.placement, insets.bottom);
  const selectTab = useSelectWorkspaceTab();
  // bottega: Delegate 1+2+1 slot descriptors, long-press anchors, and menus to IosHomeDockController.
  const homeDock = useIosHomeDockController({
    enabled,
    fallbackSelected: selected,
    selectedTab,
    settingsOpen,
    selectTab,
  });
  const tabs = homeDock.tabs;
  // bottega: Fit 1–4 grouped native tabs cleanly beside New chat without crowding UIKit's glass side insets.
  const compactTabStyle = iosCompactTabBarStyle(tabs.length);
  const { colorScheme } = useControlTheme();
  const compose = useWorkspaceCompose();
  // bottega: Switch the trailing dock button to Space Create while the Space tab is active.
  const isSpaceTab = !settingsOpen && selectedTab === "space";
  const dockActionKind = isSpaceTab ? "space-create" : "compose";
  const dockActionPress = isSpaceTab ? triggerSpaceCreate : compose;
  // bottega: Phone, iPad, and portrait Duo docks pair tabs with New chat.
  const compact = useIosDockOwnsCompose();
  // bottega: Only a floating sidebar needs an explicit width. Phones use the full pane.
  const width =
    props.placement === "window" && layout.usesSplitView
      ? nativeSidebarColumnWidth(layout)
      : undefined;
  // Match the glass row's baseline while keeping the action large enough to tap in landscape.
  const composeSize = Math.max(44, (row?.height ?? 52) + 8);
  // UIKit loses accessible names when updating nil-titled items in place.
  const tabBarKey = tabs.join(":");
  return (
    <>
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          start: 0,
          bottom: 0,
          height: IOS_WORKSPACE_DOCK_HEIGHT,
          ...(width === undefined ? { end: 0 } : { width }),
          ...(compact && {
            flexDirection: "row",
            alignItems: "flex-end",
            justifyContent: "space-between",
            columnGap: tabs.length >= 3 ? 0 : 12,
            paddingLeft: insets.left,
            // bottega: A left sidebar dock ends at the split divider, not the window's trailing edge.
            paddingRight: width === undefined && props.placement === "window" ? insets.right : 0,
          }),
        }}
      >
        <NativeSidebarTabBar
          key={tabBarKey}
          tabs={tabs}
          tabDescriptors={homeDock.tabDescriptors}
          selectedTab={homeDock.selectedTab}
          selectedColor={selectedColor}
          selectedSymbols={IOS_HOME_SELECTED_SYMBOLS}
          appearance={colorScheme}
          onTabRowLayout={onTabRowLayout}
          onSelectionChange={homeDock.onSelectionChange}
          onTabLongPress={homeDock.onTabLongPress}
          style={
            compact
              ? {
                  ...compactTabStyle,
                  height: IOS_WORKSPACE_DOCK_HEIGHT,
                  marginStart: 8,
                  flexShrink: 1,
                  opacity: homeDock.overflowOpen ? 0 : 1,
                }
              : {
                  width: "100%",
                  height: IOS_WORKSPACE_DOCK_HEIGHT,
                  maxWidth:
                    layout.variant === "medium" ? (tabs.length >= 4 ? 320 : 280) : undefined,
                  opacity: homeDock.overflowOpen ? 0 : 1,
                }
          }
        />
        {compact && dockActionPress ? (
          <IosWorkspaceComposeButton
            size={composeSize}
            bottom={
              row ? row.bottom + (row.height - composeSize) / 2 : Math.max(8, insets.bottom - 12)
            }
            kind={dockActionKind}
            onPress={dockActionPress}
          />
        ) : null}
      </View>
      {/* bottega: Render Slot 4 E2 switcher and Slot 2/3 replacement glass menus via OverlayPortal. */}
      <IosHomeDockMenus state={homeDock.menuState} />
    </>
  );
}

// bottega: The dock groups fixed Chats, Space, Track, Settings tabs beside New chat / Space Create.
import { useIosHomeDockController } from "../../apps/workspace/IosHomeDockController.ios";
import type { IosNativeTabDescriptor } from "../../apps/workspace/iosHomeDockDescriptors";
// bottega: Trigger Space's Create sheet from the trailing dock button while Space is active.
import { triggerSpaceCreate } from "../../apps/space/spaceCreateTrigger";
// bottega: Glide all iOS dock placements out in sync with the Pinned second floor.
import { useIosPinnedDockAnimatedStyle } from "../../apps/space/pinnedFloorDockMotion";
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
import { type ColorValue, type NativeSyntheticEvent, type ViewProps } from "react-native";
// bottega: Animate the dock container on the UI thread when Pinned opens.
import Animated from "react-native-reanimated";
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
    // bottega: Fixed home dock descriptors provide Space, Track, PR, and Issue icons.
    tabDescriptors?: readonly IosNativeTabDescriptor[];
    selectedTab: string;
    tabLabels: Readonly<Record<string, string>>;
    selectedColor: ColorValue;
    selectedSymbols: typeof IOS_HOME_SELECTED_SYMBOLS;
    appearance: string;
    onSelectionChange: (event: NativeSyntheticEvent<{ tab: string }>) => void;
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
  // bottega: Delegate fixed Chats | Space | Track | Settings descriptors to IosHomeDockController.
  const homeDock = useIosHomeDockController({
    enabled,
    fallbackSelected: selected,
    selectedTab,
    settingsOpen,
    selectTab,
  });
  const tabs = homeDock.tabs;
  const tabLabels = Object.fromEntries(
    homeDock.tabDescriptors.map((descriptor) => [descriptor.id, descriptor.label]),
  );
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
  // bottega: Slide the entire dock out as Pinned opens in any placement.
  const pinnedDockStyle = useIosPinnedDockAnimatedStyle(IOS_WORKSPACE_DOCK_HEIGHT);
  // UIKit loses accessible names when updating nil-titled items in place.
  const tabBarKey = tabs.map((tab) => `${tab}=${tabLabels[tab]}`).join(":");
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        {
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
        },
        pinnedDockStyle,
      ]}
    >
      <NativeSidebarTabBar
        key={tabBarKey}
        tabs={tabs}
        tabDescriptors={homeDock.tabDescriptors}
        selectedTab={homeDock.selectedTab}
        tabLabels={tabLabels}
        selectedColor={selectedColor}
        selectedSymbols={IOS_HOME_SELECTED_SYMBOLS}
        appearance={colorScheme}
        onTabRowLayout={onTabRowLayout}
        onSelectionChange={homeDock.onSelectionChange}
        style={
          compact
            ? {
                ...compactTabStyle,
                height: IOS_WORKSPACE_DOCK_HEIGHT,
                marginStart: 8,
                flexShrink: 1,
              }
            : {
                width: "100%",
                height: IOS_WORKSPACE_DOCK_HEIGHT,
                maxWidth: layout.variant === "medium" ? (tabs.length >= 4 ? 320 : 280) : undefined,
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
    </Animated.View>
  );
}

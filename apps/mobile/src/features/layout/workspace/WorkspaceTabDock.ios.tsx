// bottega: The dock shows Chats and Settings; the brand menu opens developer sections.
import { IosWorkspaceComposeButton } from "../../apps/workspace/IosWorkspaceComposeButton";
import {
  IOS_HOME_SELECTED_SYMBOLS,
  useIosWorkspaceTabBar,
} from "../../apps/workspace/useIosWorkspaceTabBar";
import { requireNativeView } from "expo";
import { useState } from "react";
import { View, type ColorValue, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { nativeSidebarColumnWidth } from "../../../lib/layout";
import { useSelectWorkspaceTab } from "./useSelectWorkspaceTab";
import { useCompactWorkspaceDock } from "./useSystemWorkspaceTabBar";
import { useWorkspaceCompose } from "./useWorkspaceCompose";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";

type TabRowLayout = { height: number; bottom: number };

// bottega: Remember the last native tab row metrics so remounting the dock keeps compose aligned.
const cachedTabRowLayouts = new Map<string, TabRowLayout>();

// bottega: The animated container only needs the native dock's footprint.
export const IOS_WORKSPACE_DOCK_HEIGHT = 128;

const NativeSidebarTabBar = requireNativeView<
  ViewProps & {
    tabs: readonly string[];
    selectedTab: string;
    selectedColor: ColorValue;
    selectedSymbols: typeof IOS_HOME_SELECTED_SYMBOLS;
    appearance: string;
    onSelectionChange: (event: NativeSyntheticEvent<{ tab: string }>) => void;
    onTabRowLayout: (event: NativeSyntheticEvent<TabRowLayout>) => void;
  }
>("T3NativeControls", "SidebarTabBar");

/**
 * The workspace tab bar wherever it's drawn. A sidebar column hosts it so it slides with the
 * column; over a page the window hosts it at the column's width, so both draw the same bar.
 */
export function WorkspaceTabDock(props: { readonly placement: "column" | "window" }) {
  const { primary, selected, selectedColor } = useIosWorkspaceTabBar();
  const { layout } = useAdaptiveWorkspaceLayout();
  const insets = useSafeAreaInsets();
  const rowCacheKey = `${props.placement}:${insets.bottom}`;
  const [row, setRow] = useState<TabRowLayout | undefined>(() =>
    cachedTabRowLayouts.get(rowCacheKey),
  );
  const tabs = [...primary, "settings" as const];
  // bottega: Allow both tabs their full native spacing, including UIKit's side insets.
  const compactTabWidth = tabs.length === 1 ? 80 : 232;
  const selectTab = useSelectWorkspaceTab();
  const { colorScheme } = useControlTheme();
  const compose = useWorkspaceCompose();
  const compact = useCompactWorkspaceDock();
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
          columnGap: 12,
          paddingLeft: insets.left,
          // bottega: A left sidebar column ends at the split divider, not the window's trailing edge.
          paddingRight: props.placement === "window" ? insets.right : 0,
        }),
      }}
    >
      <NativeSidebarTabBar
        key={tabBarKey}
        tabs={tabs}
        selectedTab={selected}
        selectedColor={selectedColor}
        selectedSymbols={IOS_HOME_SELECTED_SYMBOLS}
        appearance={colorScheme}
        onTabRowLayout={({ nativeEvent: { height, bottom } }) => {
          const next = { height, bottom };
          cachedTabRowLayouts.set(rowCacheKey, next);
          setRow(next);
        }}
        onSelectionChange={({ nativeEvent }) => {
          const tab = tabs.find((candidate) => candidate === nativeEvent.tab);
          if (tab) selectTab(tab);
        }}
        style={
          compact
            ? {
                width: compactTabWidth,
                height: IOS_WORKSPACE_DOCK_HEIGHT,
                marginStart: 8,
                flexShrink: 1,
              }
            : {
                width: "100%",
                height: IOS_WORKSPACE_DOCK_HEIGHT,
                maxWidth: layout.variant === "medium" ? 280 : undefined,
              }
        }
      />
      {compact && compose ? (
        <IosWorkspaceComposeButton
          size={composeSize}
          bottom={
            row ? row.bottom + (row.height - composeSize) / 2 : Math.max(8, insets.bottom - 12)
          }
          onPress={compose}
        />
      ) : null}
    </View>
  );
}

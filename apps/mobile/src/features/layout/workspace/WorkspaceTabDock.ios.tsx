// bottega: The dock shows Chats and Settings; the brand menu opens developer sections.
import { useIosWorkspaceTabBar } from "../../apps/workspace/useIosWorkspaceTabBar";
import { requireNativeView } from "expo";
import {
  View,
  useWindowDimensions,
  type ColorValue,
  type NativeSyntheticEvent,
  type ViewProps,
} from "react-native";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { nativeSidebarColumnWidth } from "../../../lib/layout";
import { useSelectWorkspaceTab } from "./useSelectWorkspaceTab";
import { useCompactWorkspaceDock } from "./useSystemWorkspaceTabBar";
import { useWorkspaceCompose } from "./useWorkspaceCompose";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";

const NativeSidebarTabBar = requireNativeView<
  ViewProps & {
    tabs: readonly string[];
    selectedTab: string;
    selectedColor: ColorValue;
    appearance: string;
    showsCompose: boolean;
    compact?: boolean;
    onSelectionChange: (event: NativeSyntheticEvent<{ tab: string }>) => void;
    onCompose: () => void;
  }
>("T3NativeControls", "SidebarTabBar");

/**
 * The workspace tab bar wherever it's drawn. A sidebar column hosts it so it slides with the
 * column; over a page the window hosts it at the column's width, so both draw the same bar.
 */
export function WorkspaceTabDock(props: { readonly placement: "column" | "window" }) {
  const { primary, selected, selectedColor } = useIosWorkspaceTabBar();
  const { layout } = useAdaptiveWorkspaceLayout();
  const { width: windowWidth } = useWindowDimensions();
  const tabs = [...primary, "settings" as const];
  const selectTab = useSelectWorkspaceTab();
  const { colorScheme } = useControlTheme();
  const compose = useWorkspaceCompose();
  // bottega: The compact dock spans its pane so New chat can sit at the opposite edge.
  const compact = useCompactWorkspaceDock();
  const onCompose = compact ? compose : null;
  const width =
    props.placement === "column"
      ? undefined
      : layout.usesSplitView
        ? nativeSidebarColumnWidth(layout)
        : windowWidth;
  // UIKit loses accessible names when updating nil-titled items in place.
  const tabBarKey = tabs.join(":");
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 0,
        bottom: 0,
        height: 128,
        ...(width === undefined ? { right: 0 } : { width }),
      }}
    >
      <NativeSidebarTabBar
        key={tabBarKey}
        tabs={tabs}
        selectedTab={selected}
        selectedColor={selectedColor}
        appearance={colorScheme}
        showsCompose={onCompose !== null}
        compact={compact}
        onCompose={() => onCompose?.()}
        onSelectionChange={({ nativeEvent }) => {
          const tab = tabs.find((candidate) => candidate === nativeEvent.tab);
          if (tab) selectTab(tab);
        }}
        // Keep the host stable while UIKit updates the bars' intrinsic size and safe area together.
        style={{
          position: "absolute",
          bottom: 0,
          start: compact ? 8 : 0,
          maxWidth: !compact && layout.variant === "medium" ? 280 : undefined,
          end: compact ? 12 : 0,
          height: 128,
        }}
      />
    </View>
  );
}

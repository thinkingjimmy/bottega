/**
 * [INPUT]: The active Settings route, list presentation, workspace pane, and app bar controls.
 * [OUTPUT]: The Settings screen with its header and scroll surface.
 * [POS]: Wraps Settings pages and the Settings sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRoute } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { use, type ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";

import type { AppBarProps } from "../../../components/ui/AppBar.types";
import { AppBar } from "../../../components/ui/AppBar";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { usePaneRole } from "../../../components/ui/Pane";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { useAndroidWorkspaceRoot } from "../../layout/workspace/AndroidWorkspaceTabsProvider";
import { ScreenContent as SettingsScreenContent } from "../../../components/ui/ScreenContent";
import { useWorkspaceTabControls } from "../../layout/workspace/WorkspaceTabsContext";
import { useDeviceType } from "../../../native/native-layout-metrics";
import { useCompactWorkspaceTabs } from "../../layout/workspace/useSystemWorkspaceTabBar";
import { useSettingsPageBack } from "../useSettingsPageBack";
import {
  ScreenScrollViewBottomInset,
  ScreenScrollViewSurface,
} from "../../../components/ui/ScreenScrollView";
import { SettingsSidebarContext } from "./SettingsSection";

export { SettingsScreenContent };

export function SettingsScreen(
  props: Pick<
    AppBarProps,
    "title" | "actions" | "refresh" | "trailing" | "search" | "menus" | "guardBack"
  > & {
    readonly children: ReactNode;
    readonly workspaceRoot?: boolean;
    // bottega: The Android settings index has a labeled return to the workspace.
    readonly onReturnToWorkspace?: (() => void) | undefined;
  },
) {
  const gt = useGT();
  const route = useRoute();
  const workspace = useWorkspaceTabControls();
  const deviceType = useDeviceType();
  const compactTabs = useCompactWorkspaceTabs();
  const back = useSettingsPageBack();
  const cover = deviceType === "duo-folded";
  // Opened as a workspace tab, the Settings list has nothing to go back to.
  const workspaceRoot = props.workspaceRoot || (workspace !== null && route.name === "Settings");

  const pane = usePaneRole();
  const { paddingTop } = useToolbarLayout();
  const { layout } = useAdaptiveWorkspaceLayout();
  const androidSettingsOpen = useAndroidWorkspaceRoot()?.settingsOpen === true;
  const sidebarList = use(SettingsSidebarContext) !== null;
  const splitSettings = layout.usesSplitView && androidSettingsOpen && pane !== null;
  // bottega: Android's compact Settings list uses the same surface and bar as the split sidebar.
  const androidPanel =
    Platform.OS === "android" && (sidebarList || splitSettings)
      ? sidebarList || pane === "sidebar"
        ? "sidebar"
        : "content"
      : undefined;
  const compactSidebar = androidPanel === "sidebar" && pane !== "sidebar";
  const surfaceClassName =
    androidPanel === "sidebar"
      ? "bg-drawer"
      : workspaceRoot || cover || androidPanel
        ? "bg-screen"
        : "bg-sheet";

  return (
    <View
      collapsable={false}
      className={`flex-1 ${surfaceClassName}`}
      style={compactSidebar ? { paddingTop } : undefined}
    >
      <AppBar
        title={props.title}
        actions={props.actions}
        refresh={props.refresh}
        search={props.search}
        trailing={props.trailing}
        menus={props.menus}
        onBack={workspaceRoot || props.onReturnToWorkspace ? undefined : back}
        leading={
          props.onReturnToWorkspace ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Navigate up")}
              className="min-h-12 flex-row items-center gap-1.5 rounded-lg px-2"
              onPress={props.onReturnToWorkspace}
            >
              <SymbolView name="arrow.left" size={17} tintColorClassName="accent-icon" />
              <AppText className="text-sm font-t3-medium text-foreground">{gt("Back")}</AppText>
            </Pressable>
          ) : undefined
        }
        guardBack={props.guardBack}
        androidPanel={androidPanel}
        hideBottomBorder
      />
      <ScreenScrollViewBottomInset value={deviceType === "pad" || compactTabs ? 80 : 0}>
        <ScreenScrollViewSurface value={surfaceClassName}>
          {androidPanel ? (
            <View className="flex-1">{props.children}</View>
          ) : (
            <SettingsScreenContent>{props.children}</SettingsScreenContent>
          )}
        </ScreenScrollViewSurface>
      </ScreenScrollViewBottomInset>
    </View>
  );
}

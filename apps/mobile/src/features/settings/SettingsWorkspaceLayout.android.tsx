/**
 * [INPUT]: Android Settings routes, the default detail page, and the shared split detail surface.
 * [OUTPUT]: The Settings sidebar and its inset detail panel.
 * [POS]: Wraps the root workspace only while Android Settings is open in split view.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react-native";
import { NavigationRouteContext, useNavigation } from "@react-navigation/native";
import { Activity, useLayoutEffect, useState, type ReactNode } from "react";
import { View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { PaneContext } from "../../components/ui/Pane";
import { useToolbarLayout } from "../../components/ui/useToolbarLayout";
import { WORKSPACE_PANEL_GUTTER } from "../../lib/designTokens";
import { SETTINGS_DETAIL_PANEL_RADIUS } from "../apps/settings/iosSettingsStyle";
import { WorkspaceDetailPanel } from "../apps/workspace/WorkspaceDetailPanel";
// bottega: Reuse the shared Android split-sidebar resize hook and divider in Settings split view.
import { useSettingsSidebarResize } from "../apps/workspace/usePrimarySidebarResize";
import {
  WorkspaceSidebarDivider,
  WorkspaceSidebarResizeHost,
} from "../apps/workspace/WorkspaceSidebarDivider";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { useAndroidWorkspaceRoot } from "../layout/workspace/AndroidWorkspaceTabsProvider";
import { DEFAULT_SETTINGS_PAGE } from "../layout/workspace/workspace-tab-navigation";
import { SettingsListScreen } from "./SettingsRouteScreen";
import { openSettings } from "./settings-navigation";
import { SettingsScreen } from "./components/SettingsScreen";

const SETTINGS_LIST_ROUTE = { key: "settings-sidebar", name: "Settings" };

export function SettingsWorkspaceLayout(props: { readonly children: ReactNode }) {
  const gt = useGT();
  const navigation = useNavigation();
  const root = useAndroidWorkspaceRoot();
  const { layout } = useAdaptiveWorkspaceLayout();
  const { paddingTop } = useToolbarLayout();
  const split = root?.settingsOpen === true && layout.usesSplitView;
  // bottega: Share the resized sidebar width, gesture host, and divider props across Android split workspaces.
  const {
    sidebarWidth,
    hostProps: sidebarResizeHostProps,
    dividerProps: sidebarDividerProps,
  } = useSettingsSidebarResize(split);
  const [visited, setVisited] = useState(split);
  if (split && !visited) setVisited(true);
  const emptyDetail = split && root.settingsPage === null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the detail route when Android unfolds on the compact Settings index
  useLayoutEffect(() => {
    if (emptyDetail) openSettings(navigation, DEFAULT_SETTINGS_PAGE);
  }, [emptyDetail, navigation]);
  const route = root?.settingsRoute ?? SETTINGS_LIST_ROUTE;

  return (
    // bottega: Host the Settings sidebar border pan gesture on the row so taps near the border still activate rows.
    <WorkspaceSidebarResizeHost {...sidebarResizeHostProps}>
      <View
        className={split ? "flex-1 flex-row bg-drawer" : "flex-1 flex-row"}
        style={split ? { paddingTop } : undefined}
      >
        {visited ? (
          <Activity mode={split ? "visible" : "hidden"}>
            {/* bottega: The sidebar bar starts at the same height as the inset detail bar and tracks resized width. */}
            <View
              style={{
                width: sidebarWidth,
                marginRight: layout.listPaneGap ?? 0,
                paddingTop: WORKSPACE_PANEL_GUTTER,
              }}
            >
              <PaneContext value="sidebar">
                <NavigationRouteContext value={route}>
                  <SettingsListScreen sidebar selected={root?.settingsPage ?? null} />
                </NavigationRouteContext>
              </PaneContext>
            </View>
          </Activity>
        ) : null}
        {/* bottega: Allow dragging the border between the Settings sidebar and detail panel. */}
        {sidebarDividerProps ? <WorkspaceSidebarDivider {...sidebarDividerProps} /> : null}
        {/* The layout already insets both columns past the status bar. */}
        <WorkspaceDetailPanel
          topInset={split ? 0 : undefined}
          radius={split ? SETTINGS_DETAIL_PANEL_RADIUS : undefined}
        >
          <View
            className="flex-1"
            pointerEvents={emptyDetail ? "none" : "auto"}
            accessibilityElementsHidden={emptyDetail}
            importantForAccessibility={emptyDetail ? "no-hide-descendants" : "auto"}
            style={emptyDetail ? { opacity: 0 } : undefined}
          >
            {props.children}
          </View>
          {emptyDetail ? (
            <View className="absolute inset-0">
              <NavigationRouteContext value={route}>
                <SettingsScreen title={gt`Settings`} workspaceRoot>
                  <View className="flex-1 items-center justify-center p-6">
                    <AppText className="text-foreground-muted">
                      <T>Select a setting</T>
                    </AppText>
                  </View>
                </SettingsScreen>
              </NavigationRouteContext>
            </View>
          ) : null}
        </WorkspaceDetailPanel>
      </View>
    </WorkspaceSidebarResizeHost>
  );
}

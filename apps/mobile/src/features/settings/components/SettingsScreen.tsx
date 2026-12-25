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
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { usePaneRole } from "../../../components/ui/Pane";
// bottega: Use the shared iOS-style Settings layout and Android header inside Settings screens.
import {
  IosSettingsStyleContext,
  resolveSettingsScreenLayout,
} from "../../apps/settings/iosSettingsStyle";
import { SettingsAppBar } from "../../apps/settings/SettingsAppBar";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { useAndroidWorkspaceRoot } from "../../layout/workspace/AndroidWorkspaceTabsProvider";
import { ScreenContent as SettingsScreenContent } from "../../../components/ui/ScreenContent";
import { KeyboardPaddedBody } from "../../../components/ui/KeyboardPaddedBody";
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
    | "title"
    // bottega: Allow Settings screens like Usage (Option D) to embed an interactive segmented control in the header title slot.
    | "titleContent"
    | "optionsVersion"
    | "actions"
    | "refresh"
    | "trailing"
    | "search"
    | "menus"
    | "guardBack"
    | "confirm"
    | "onBack"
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
  // bottega: Route guarded internal back overrides through the same hardware Back listener.
  const back = useSettingsPageBack(props.guardBack ? props.onBack : undefined);
  const cover = deviceType === "duo-folded";
  // Opened as a workspace tab, the Settings list has nothing to go back to.
  const workspaceRoot = props.workspaceRoot || (workspace !== null && route.name === "Settings");

  const pane = usePaneRole();
  const { layout } = useAdaptiveWorkspaceLayout();
  const androidSettingsOpen = useAndroidWorkspaceRoot()?.settingsOpen === true;
  const sidebarList = use(SettingsSidebarContext) !== null;
  const splitSettings = layout.usesSplitView && androidSettingsOpen && pane !== null;
  // bottega: Android Settings uses a full-bleed iOS surface and centered bar; only the split sidebar stays a drawer.
  const screenLayout = resolveSettingsScreenLayout({
    platform: Platform.OS,
    sidebarList,
    splitSettings,
    pane,
    workspaceRoot,
    cover,
    hasReturnToWorkspace: props.onReturnToWorkspace !== undefined,
  });
  const backAction =
    // bottega: Allow a Settings screen with internal sub-navigation (e.g. Projects list -> detail) to override Back.
    props.onBack ??
    (screenLayout.backMode === "return"
      ? props.onReturnToWorkspace
      : screenLayout.backMode === "back"
        ? back
        : undefined);

  return (
    <IosSettingsStyleContext value={true}>
      <View collapsable={false} className={`flex-1 ${screenLayout.surfaceClassName}`}>
        <SettingsAppBar
          title={props.title}
          // bottega: Forward custom header title content and its options version to iOS and Android Settings bars.
          titleContent={props.titleContent}
          optionsVersion={props.optionsVersion}
          actions={props.actions}
          refresh={props.refresh}
          search={props.search}
          trailing={props.trailing}
          menus={props.menus}
          confirm={props.confirm}
          onBack={backAction}
          leading={
            screenLayout.backMode === "sidebar-return" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Navigate up`}
                className="min-h-12 flex-row items-center gap-1 rounded-full px-2 active:bg-thread-hover"
                onPress={props.onReturnToWorkspace}
              >
                <SymbolView name="chevron.left" size={18} tintColorClassName="accent-icon" />
                <AppText className="text-sm font-t3-medium text-foreground">{gt`Back`}</AppText>
              </Pressable>
            ) : undefined
          }
          guardBack={props.guardBack}
          androidPanel={screenLayout.androidPanel}
          hideBottomBorder
        />
        <ScreenScrollViewBottomInset value={deviceType === "pad" || compactTabs ? 80 : 0}>
          <ScreenScrollViewSurface value={screenLayout.surfaceClassName}>
            {screenLayout.wrapWithScreenContent ? (
              <SettingsScreenContent avoidsKeyboard={Boolean(props.search)}>
                {props.children}
              </SettingsScreenContent>
            ) : props.search ? (
              <KeyboardPaddedBody>{props.children}</KeyboardPaddedBody>
            ) : (
              <View className="flex-1">{props.children}</View>
            )}
          </ScreenScrollViewSurface>
        </ScreenScrollViewBottomInset>
      </View>
    </IosSettingsStyleContext>
  );
}

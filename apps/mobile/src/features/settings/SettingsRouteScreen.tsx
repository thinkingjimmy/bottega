/**
 * [INPUT]: Settings routes, sidebars, environment filters, and the shared search modal.
 * [OUTPUT]: The grouped Settings index, with Connections first in local and Connect builds.
 * [POS]: Builds Settings navigation for compact and split layouts on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Apply the shared feature policy to mobile entry points and share Connect account naming.
import { resolveConnectAccountIdentity } from "@t3tools/shared/bottega/connect";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { currentWorkspaceSelections } from "../layout/workspace/workspace-selection-store";
import { rememberedSettingsPage } from "../layout/workspace/workspace-tab-navigation";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useAuth, useUser } from "@clerk/expo";
import { useNavigation, useNavigationState } from "@react-navigation/native";
import { use, useState } from "react";
import { Platform, View } from "react-native";
import { useNativeColumnLayoutMetrics } from "../../native/native-layout-metrics";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { hasCloudPublicConfig } from "../cloud/publicConfig";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
// bottega: Local and Connect builds share the same connection settings.
import type { SettingsAccountAction } from "../apps/workspace/useConnectionSettingsRows";
// bottega: Share one Settings index row source between SettingsRouteScreen and WorkspaceSearchModal.
import { useSettingsIndexSections } from "../apps/workspace/useWorkspaceSettingsSearchSections";
// bottega: Top Account Hero Card replaces the old 3-row Connections section.
import { MobileSettingsAccountCard } from "../apps/connect/MobileSettingsAccountCard";
// bottega: Align Android compact Settings Home presentation and bottom dock with iOS.
import { resolveSettingsListPresentation } from "../apps/settings/iosSettingsStyle";
import { AndroidHomeDock, AndroidHomeDockHost } from "../apps/workspace/AndroidHomeDock";
import { ANDROID_HOME_DOCK_CLEARANCE } from "../apps/workspace/androidHomeDock.logic";
// bottega: Open the shared full-screen search modal from Settings headers, matching Home.
import { WorkspaceSearchModal } from "../apps/workspace/WorkspaceSearchModal";
import { useHardwareKeyboardCommand } from "../keyboard/hardwareKeyboardCommands";
import { useAndroidWorkspaceRoot } from "../layout/workspace/AndroidWorkspaceTabsProvider";
import { SettingsRow } from "./components/SettingsRow";
import { SettingsSection, SettingsSidebarContext } from "./components/SettingsSection";
import { SettingsScreen } from "./components/SettingsScreen";
import { useSettingsEnvironmentMenu } from "./components/SettingsEnvironmentFilterHeader";
import { usePaneRole } from "../../components/ui/Pane";
import { useGT } from "gt-react-native";

export function SettingsRouteScreen() {
  const list = useSettingsListPlacement();
  const { layout } = useAdaptiveWorkspaceLayout();
  // bottega: The split sidebar owns the list and its Back button during route transitions.
  if (Platform.OS === "android" && layout.usesSplitView && !list.sidebar) return null;
  return <SettingsListScreen sidebar={list.sidebar} selected={list.selected} />;
}

/** The Settings list inside a workspace shell that draws its bar, title and search itself. */
export function WorkspaceSettingsList() {
  const list = useSettingsListPlacement();
  const workspace = useWorkspaceTabControls();
  const settingsSearchMode = useWorkspaceTabsSelector((state) => state.tabs.settings.searchMode);
  // bottega: Render the shared full-screen search modal when Settings search opens on iOS.
  const iosSearchModal =
    Platform.OS === "ios" &&
    workspace !== null &&
    settingsSearchMode !== undefined &&
    settingsSearchMode !== "resting" ? (
      <WorkspaceSearchModal onClose={() => workspace.cancelSearch("settings")} />
    ) : null;
  return (
    <SettingsSidebarContext value={list.sidebar ? { selected: list.selected } : null}>
      <View className="flex-1 bg-screen">
        <SettingsListContent />
        {iosSearchModal}
      </View>
    </SettingsSidebarContext>
  );
}

function useSettingsListPlacement() {
  const sidebar = usePaneRole() === "sidebar";
  // The page open beside the list: the route right above the Settings tab's route. While
  // another tab is open this list stays mounted, hidden, and must keep showing the page Settings
  // reopens on; otherwise returning shows it unselected for a frame before the page arrives.
  const selected = useNavigationState((state) => {
    const list = state.routes.findIndex((route) => route.name === "Settings");
    return list < 0
      ? rememberedSettingsPage(currentWorkspaceSelections())
      : (state.routes[list + 1]?.name ?? null);
  });
  return { sidebar, selected };
}

function SettingsListContent() {
  // bottega: Only the configured build has a Clerk provider for the account action.
  return hasCloudPublicConfig() ? <ConfiguredSettingsRouteScreen /> : <SettingsList />;
}

export function SettingsListScreen(props: {
  readonly sidebar: boolean;
  readonly selected: string | null;
}) {
  const gt = useGT();
  const environmentMenu = useSettingsEnvironmentMenu();
  const { layout, startNewTask } = useAdaptiveWorkspaceLayout();
  const selectTab = useSelectWorkspaceTab();
  const insets = useSafeAreaInsets();
  const androidRoot = useAndroidWorkspaceRoot();
  const [searchOpen, setSearchOpen] = useState(false);
  // bottega: Only use the flat sidebar list in split view; compact Android Settings matches iOS cards.
  const presentation = resolveSettingsListPresentation({
    platform: Platform.OS,
    sidebar: props.sidebar,
    usesSplitView: layout.usesSplitView,
  });
  if (presentation.hideSearch && searchOpen) setSearchOpen(false);
  const openSettingsSearch = () => {
    if (presentation.hideSearch) return false;
    setSearchOpen(true);
    return true;
  };
  useHardwareKeyboardCommand("focusSearch", () => {
    if (
      Platform.OS !== "android" ||
      presentation.hideSearch ||
      !androidRoot?.settingsOpen ||
      (!props.sidebar && androidRoot.settingsPage !== null)
    ) {
      return false;
    }
    return openSettingsSearch();
  });
  return (
    <SettingsSidebarContext
      value={
        presentation.useSidebarList ? { selected: props.sidebar ? props.selected : null } : null
      }
    >
      {/* bottega: Match the iOS home bottom dock with frosted glass on Android Settings Home. */}
      <AndroidHomeDockHost
        dock={
          <AndroidHomeDock
            selectedTab="settings"
            bottom={insets.bottom}
            hidden={!presentation.showHomeDock}
            onSelectTab={(tab) => {
              if (tab !== "settings") selectTab(tab);
            }}
            onNewThread={startNewTask}
          />
        }
      >
        <SettingsScreen
          title={presentation.showTitle ? gt`Settings` : ""}
          workspaceRoot={props.sidebar}
          menus={[environmentMenu]}
          // bottega: Open the unified full-screen search modal from Settings, matching Home.
          search={
            !presentation.hideSearch
              ? {
                  mode: "trigger",
                  testID: "workspace-settings-search",
                  value: "",
                  onChangeText: () => {},
                  placeholder: gt`Search settings`,
                  accessibilityLabel: gt`Search settings`,
                  onOpen: openSettingsSearch,
                }
              : undefined
          }
        >
          <SettingsListContent />
        </SettingsScreen>
      </AndroidHomeDockHost>
      {searchOpen && !presentation.hideSearch ? (
        <WorkspaceSearchModal onClose={() => setSearchOpen(false)} />
      ) : null}
    </SettingsSidebarContext>
  );
}

function ConfiguredSettingsRouteScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const { isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const { user } = useUser();
  const accountLabel = !isLoaded
    ? gt`Checking`
    : !isSignedIn
      ? gt`Sign in`
      : // bottega: Prefer profile name or username over raw email for signed-in accounts.
        (resolveConnectAccountIdentity(user).displayName ?? gt`Signed in`);

  return (
    <SettingsList
      account={{
        value: accountLabel,
        disabled: !isLoaded,
        onPress: () => navigation.navigate("SettingsAuth"),
      }}
    />
  );
}

function SettingsList(props: { readonly account?: SettingsAccountAction }) {
  // UIKit's scroll-edge material takes the scroll view's own color; like the chat list, match
  // the sidebar's surface so the bar doesn't darken over content at rest.
  // Grouped cards only lift off the screen surface; the drawer is as dark as they are.
  const listSurface = use(SettingsSidebarContext) ? "bg-drawer" : "bg-screen";
  const insets = useSafeAreaInsets();
  // UIKit insets the scroll view by its column's safe area, which this context can report as 0.
  const bottomSafeArea = useNativeColumnLayoutMetrics()?.safeArea.bottom ?? insets.bottom;
  const workspace = useWorkspaceTabControls();
  // bottega: When the unified Connect flow is active, replace the 3-row Connections block with the top Account Hero Card.
  const unifiedConnect = isHidden("environments-page");
  // bottega: Share one Settings index source with the unified search modal; inline search moved to WorkspaceSearchModal.
  const sections = useSettingsIndexSections({ account: props.account });

  return (
    <View collapsable={false} className="flex-1">
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        className={`flex-1 ${listSurface}`}
        contentContainerClassName="gap-4 px-5 pt-4"
        contentContainerStyle={{
          // bottega: Keep Android Settings Home content clear of the floating home dock.
          paddingBottom:
            Platform.OS === "ios"
              ? Math.max(Math.max(bottomSafeArea, 18) + 18, workspace?.bottomClearance ?? 0) -
                bottomSafeArea
              : Math.max(
                  Math.max(insets.bottom, 18) + 18,
                  workspace?.bottomClearance ?? 0,
                  insets.bottom + ANDROID_HOME_DOCK_CLEARANCE,
                ),
        }}
      >
        {unifiedConnect ? <MobileSettingsAccountCard /> : null}
        {sections.map((section, index) => (
          <SettingsSection key={section.title ?? `untitled-${index}`} title={section.title}>
            {section.rows.map(({ id, ...row }, rowIndex) => (
              // bottega: Draw iOS-style inset hairlines between rows on Settings home.
              <SettingsRow key={id} separated={rowIndex > 0} {...row} />
            ))}
          </SettingsSection>
        ))}
      </ScrollView>
    </View>
  );
}

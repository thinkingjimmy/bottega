/**
 * [INPUT]: Settings routes, sidebars, and environment and search filters.
 * [OUTPUT]: The grouped Settings index, with Connections first in local and Connect builds.
 * [POS]: Builds Settings navigation for compact and split layouts on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Apply the shared feature policy to mobile entry points and share Connect account naming.
import { resolveConnectAccountIdentity } from "@t3tools/shared/bottega/connect";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import {
  navigationCustomizationAvailable,
  overflowNavigationTabs,
} from "../layout/workspace/navigation-tab-order";
import {
  NAVIGATION_TAB_ICONS,
  WORKSPACE_TAB_LABELS,
  useNavigationTabOrder,
  useHiddenNavigationTabs,
} from "../layout/workspace/navigation-tabs";
import { currentWorkspaceSelections } from "../layout/workspace/workspace-selection-store";
import { rememberedSettingsPage } from "../layout/workspace/workspace-tab-navigation";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { EmptyState } from "../../components/ui/EmptyState";
import { useAuth, useUser } from "@clerk/expo";
import { useNavigation, useNavigationState } from "@react-navigation/native";
import { use } from "react";
import { Platform, View } from "react-native";
import { useNativeColumnLayoutMetrics } from "../../native/native-layout-metrics";
import { deriveProjectGroupLabel } from "@t3tools/client-runtime/state/project-grouping";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { hasCloudPublicConfig } from "../cloud/publicConfig";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
// bottega: Local and Connect builds share the same connection settings.
import {
  useConnectionSettingsRows,
  type SettingsAccountAction,
  type SettingsListRow,
} from "../apps/workspace/useConnectionSettingsRows";
// bottega: Top Account Hero Card replaces the old 3-row Connections section.
import { MobileSettingsAccountCard } from "../apps/connect/MobileSettingsAccountCard";
// bottega: Align Android compact Settings Home presentation and bottom dock with iOS.
import { resolveSettingsListPresentation } from "../apps/settings/iosSettingsStyle";
import { AndroidHomeDock, AndroidHomeDockHost } from "../apps/workspace/AndroidHomeDock";
import { ANDROID_HOME_DOCK_CLEARANCE } from "../apps/workspace/androidHomeDock.logic";
import { SettingsRow } from "./components/SettingsRow";
import { SettingsSection, SettingsSidebarContext } from "./components/SettingsSection";
import { SettingsScreen } from "./components/SettingsScreen";
import type { SettingsPageTarget } from "./components/settings-page-targets";
import { useSettingsEnvironmentMenu } from "./components/SettingsEnvironmentFilterHeader";
import { useSettingsEnvironmentFilter } from "./settings-environment-filter";
import { filterSettingsSections } from "./settings-search";
import { usePaneRole } from "../../components/ui/Pane";
import { useGT, useMessages } from "gt-react-native";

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
  return (
    <SettingsSidebarContext value={list.sidebar ? { selected: list.selected } : null}>
      <View className="flex-1 bg-screen">
        <SettingsListContent />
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
  const workspace = useWorkspaceTabControls();
  const settingsQuery = useWorkspaceTabsSelector((state) => state.tabs.settings.query);
  const environmentMenu = useSettingsEnvironmentMenu();
  const { layout, startNewTask } = useAdaptiveWorkspaceLayout();
  const selectTab = useSelectWorkspaceTab();
  const insets = useSafeAreaInsets();
  // bottega: Only use the flat sidebar list in split view; compact Android Settings matches iOS cards.
  const presentation = resolveSettingsListPresentation({
    platform: Platform.OS,
    sidebar: props.sidebar,
    usesSplitView: layout.usesSplitView,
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
              if (tab === "threads") selectTab("threads");
            }}
            onNewThread={startNewTask}
          />
        }
      >
        <SettingsScreen
          title={presentation.showTitle ? gt`Settings` : ""}
          workspaceRoot={props.sidebar}
          menus={[environmentMenu]}
          search={
            workspace && !presentation.hideSearch
              ? {
                  value: settingsQuery ?? "",
                  onChangeText: (query) =>
                    workspace.dispatch({ type: "query", tab: "settings", query }),
                  placeholder: gt`Search settings`,
                }
              : undefined
          }
        >
          <SettingsListContent />
        </SettingsScreen>
      </AndroidHomeDockHost>
    </SettingsSidebarContext>
  );
}

interface SettingsListSection {
  readonly title?: string;
  readonly rows: readonly SettingsListRow[];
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
  const gt = useGT();
  const m = useMessages();
  // UIKit's scroll-edge material takes the scroll view's own color; like the chat list, match
  // the sidebar's surface so the bar doesn't darken over content at rest.
  // Grouped cards only lift off the screen surface; the drawer is as dark as they are.
  const listSurface = use(SettingsSidebarContext) ? "bg-drawer" : "bg-screen";
  const insets = useSafeAreaInsets();
  // UIKit insets the scroll view by its column's safe area, which this context can report as 0.
  const bottomSafeArea = useNativeColumnLayoutMetrics()?.safeArea.bottom ?? insets.bottom;
  const workspace = useWorkspaceTabControls();
  const query = useWorkspaceTabsSelector((state) => state.tabs.settings.query) ?? "";
  const overflowRows = useOverflowRows();
  // bottega: When the unified Connect flow is active, replace the 3-row Connections block with the top Account Hero Card.
  const unifiedConnect = isHidden("environments-page");
  const isSearching = query.trim().length > 0;
  const connections = useConnectionSettingsRows(props.account);
  const indexSections = useSettingsIndexSections(connections, unifiedConnect, isSearching);
  const sections = filterSettingsSections([{ rows: overflowRows }, ...indexSections], query, m);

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
        {unifiedConnect && !isSearching ? <MobileSettingsAccountCard /> : null}
        {sections.length ? (
          sections.map((section, index) => (
            <SettingsSection key={section.title ?? `untitled-${index}`} title={section.title}>
              {section.rows.map(({ id, ...row }, rowIndex) => (
                // bottega: Draw iOS-style inset hairlines between rows on Settings home.
                <SettingsRow key={id} separated={rowIndex > 0} {...row} />
              ))}
            </SettingsSection>
          ))
        ) : (
          <EmptyState
            variant="plain"
            title={gt`No results`}
            detail={gt`No settings match “${{ query: query.trim() }}”.`}
          />
        )}
      </ScrollView>
    </View>
  );
}

function useSettingsIndexSections(
  connections: readonly SettingsListRow[],
  unifiedConnect: boolean,
  isSearching: boolean,
): SettingsListSection[] {
  const gt = useGT();
  const { selectedTargets, projectGroups, selectedProjectKey } = useSettingsEnvironmentFilter();
  const noServerTargets = selectedTargets.length === 0;
  const selectedProject = projectGroups.find((group) => group.key === selectedProjectKey);
  const scopedProjectMembers =
    selectedProject?.members
      .map((member) => member.project)
      .filter((project) =>
        selectedTargets.some((target) => target.environmentId === project.environmentId),
      ) ?? [];
  // bottega: Keep the collision-disambiguated group label when showing the full project group.
  const projectLabel =
    selectedProject && scopedProjectMembers.length > 0
      ? scopedProjectMembers.length === selectedProject.members.length
        ? selectedProject.label
        : deriveProjectGroupLabel({
            groupKey: selectedProject.key,
            representative: scopedProjectMembers[0]!,
            members: scopedProjectMembers,
          })
      : (selectedProject?.label ?? gt`Unavailable project`);
  const page = (
    target: SettingsPageTarget,
    icon: SettingsListRow["icon"],
    label: string,
    extra?: Pick<SettingsListRow, "disabled" | "value">,
  ): SettingsListRow => ({ id: target, icon, label, target, ...extra });
  const serverPage = (target: SettingsPageTarget, icon: SettingsListRow["icon"], label: string) =>
    page(target, icon, label, { disabled: noServerTargets });
  // bottega: Keep Connections first on mobile, or surface Connect only during search when the top Account Hero Card is active.
  return [
    ...(unifiedConnect
      ? isSearching
        ? [
            {
              rows: [page("SettingsEnvironments", "desktopcomputer", gt`Connect`)],
            },
          ]
        : []
      : [
          {
            title: gt`Connections`,
            rows: connections,
          },
        ]),
    {
      rows: [
        page("SettingsOrganization", "gearshape", gt`General`),
        page("SettingsAppearance", { ios: "paintbrush", android: "brush" }, gt`Appearance`),
        page("SettingsFollowUp", "bubble.left.and.bubble.right", gt`Chat`),
        ...(navigationCustomizationAvailable()
          ? [page("SettingsNavigation", "line.3.horizontal", gt`Navigation tabs`)]
          : []),
        page("SettingsKeyboard", "keyboard", gt`Keyboard`),
        page("SettingsVoice", "mic", gt`Voice`),
      ],
    },
    {
      title: gt`Agents`,
      rows: [
        serverPage("SettingsProviderAccounts", "person.crop.circle", gt`Providers`),
        page("SettingsUsage", "chart.bar.xaxis", gt`Usage`),
        serverPage("SettingsThreads", "text.bubble", gt`Threads`),
      ],
    },
    {
      title: gt`Developer tools`,
      rows: [
        page(
          "SettingsProjectOverview",
          "folder",
          gt`Projects`,
          selectedProjectKey !== null ? { value: projectLabel } : undefined,
        ),
        ...(!isHidden("worktrees")
          ? [serverPage("SettingsWorktrees", "square.on.square", gt`Worktrees`)]
          : []),
        ...(!isHidden("scheduled-tasks")
          ? [page("SettingsScheduledTasks", "clock", gt`Scheduled tasks`)]
          : []),
        ...(!isHidden("pull-requests")
          ? [
              serverPage(
                "SettingsEnvironmentSourceControl",
                "arrow.triangle.branch",
                gt`Source control & issues`,
              ),
            ]
          : []),
      ],
    },
    {
      title: gt`Others`,
      rows: [
        serverPage("SettingsEnvironmentMaintenance", "arrow.clockwise", gt`Maintenance`),
        ...(!isHidden("linked-environments") || !isHidden("worktrees")
          ? [page("SettingsLabs", "flask", gt`Labs`)]
          : []),
        page("SettingsAbout", "info.circle", gt`About`),
        page("SettingsArchive", "archivebox", gt`Archive`),
      ],
    },
  ];
}

function useOverflowRows(): SettingsListRow[] {
  const m = useMessages();
  const order = useNavigationTabOrder();
  const hidden = useHiddenNavigationTabs();
  const { layout } = useAdaptiveWorkspaceLayout();
  const tabs =
    Platform.OS === "android" && layout.usesSplitView ? [] : overflowNavigationTabs(order, hidden);
  const selectTab = useSelectWorkspaceTab();
  return tabs.map((tab) => ({
    id: tab,
    icon: NAVIGATION_TAB_ICONS[tab],
    label: m(WORKSPACE_TAB_LABELS[tab]),
    onPress: () => selectTab(tab),
  }));
}

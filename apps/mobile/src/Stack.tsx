// bottega: Apply the shared feature policy to mobile entry points.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { isDraftThreadRoute } from "./features/threads/thread-route-state";
import { ComponentCatalogScreen } from "./features/development/ComponentCatalogScreen";
import { PullRequestGuideStopScreen } from "./features/pull-requests/guide/PullRequestGuideScreen";
import { PullRequestInlineCommentScreen } from "./features/pull-requests/PullRequestInlineCommentScreen";
import { PullRequestDiscussionScreen } from "./features/pull-requests/PullRequestDiscussionScreen";
// bottega: Register the full-screen project App, Apps directory, and Space routes.
import { AppRouteScreen } from "./features/apps/AppRouteScreen";
import { MobileAppsDirectoryScreen } from "./features/apps/space/MobileAppsDirectoryScreen";
import { SpaceAppDataRouteScreen } from "./features/apps/space/SpaceAppDataRouteScreen";
import { SpaceAppDetailScreen } from "./features/apps/space/SpaceAppDetailScreen";
// bottega: Share Pinned second floor progress between Threads and all iOS WorkspaceTabDock placements.
import { IosPinnedDockProgressProvider } from "./features/apps/space/pinnedFloorDockMotion";
import { createWorkspaceStackNavigator } from "./features/layout/createWorkspaceStackNavigator";
import {
  createPathConfigForStaticNavigation,
  getPathFromState,
  NavigationState,
  StackActions,
  useNavigation,
} from "@react-navigation/native";
import { createNativeStackScreen } from "@react-navigation/native-stack";
import { msg, T, useGT, useMessages, type Msg } from "gt-react-native";
import type { ReactNode } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { androidPickerRoute } from "./features/apps/workspace/AndroidPickerOverlay";
import { useResolveClassNames } from "uniwind";

import { AppText as Text } from "./components/ui/AppText";
import { androidWorkspaceDestinationAnimation } from "./lib/android-workspace-navigation";
import { FILE_PATH_LINK_PARAM } from "./lib/appLinking";
import { getCompactBrandHeaderOptions } from "./features/layout/workspace/brand-header-options";
import { WorkspaceConnectionStatusProvider } from "./features/home/WorkspaceConnectionTitle";
import { WorkspaceRootScreen } from "./features/layout/workspace/WorkspaceRootScreen";
import {
  recordHomeFocus,
  recordHomeTransitionEnd,
  recordHomeTransitionStart,
} from "./features/home/home-route-visibility";
import { AndroidWorkspaceTabsProvider } from "./features/layout/workspace/AndroidWorkspaceTabsProvider";
import {
  PullRequestRouteScreen,
  PullRequestFileRouteScreen,
} from "./features/pull-requests/PullRequestRouteScreen";
// bottega: Full-screen modal host for pull requests maximized from the third-column inspector.
import { PullRequestFullscreenRouteScreen } from "./features/apps/workspace/inspector/PullRequestInspectorPane";
import { PullRequestFilesSheet } from "./features/pull-requests/PullRequestFiles";
import { PullRequestReviewSheet } from "./features/pull-requests/PullRequestReviewSheet";
import { PullRequestReviewersScreen } from "./features/pull-requests/PullRequestReviewersScreen";
import { PullRequestLabelsScreen } from "./features/pull-requests/PullRequestLabelsScreen";
import { PullRequestEditScreen } from "./features/pull-requests/PullRequestEditScreen";
import { PullRequestFilterSearchScreen } from "./features/pull-requests/PullRequestFilterSearchScreen";
import { IssueAssigneesScreen } from "./features/issues/IssueAssigneesScreen";
import { IssueEditScreen } from "./features/issues/IssueEditScreen";
import { IssueLabelsScreen } from "./features/issues/IssueLabelsScreen";
import { IssueFilterSearchScreen } from "./features/issues/IssueFilterSearchScreen";
import { IssueRouteScreen } from "./features/issues/IssueRouteScreen";
import {
  RenderErrorBoundary,
  RenderFailureView,
  type RenderFailureProps,
} from "./components/RenderErrorBoundary";
import { ArchivedThreadsRouteScreen } from "./features/archive/ArchivedThreadsRouteScreen";
import { ConnectOnboardingRouteScreen } from "./features/cloud/ConnectOnboardingRouteScreen";
// bottega: Pair the first environment before mounting the workspace.
import { FirstEnvironmentGate } from "./features/connection/onboarding/FirstEnvironmentGate";
import { AttachmentFileScreen } from "./features/files/AttachmentFileScreen";
import { ThreadFilesTreeScreen, ThreadFileScreen } from "./features/files/ThreadFilesRouteScreen";
import { AdaptiveWorkspaceLayout } from "./features/layout/AdaptiveWorkspaceLayout";
import {
  HardwareKeyboardCommandOverlay,
  HardwareKeyboardCommandProvider,
} from "./features/keyboard/HardwareKeyboardCommandProvider";
import { ReviewCommentComposerSheet } from "./features/review/ReviewCommentComposerSheet";
import { ReviewSheet } from "./features/review/ReviewSheet";
import { ThreadTerminalRouteScreen } from "./features/terminal/ThreadTerminalRouteScreen";
import { DevicePreviewRouteScreen } from "./features/devices/DevicePreviewRouteScreen";
import { BrowserPreviewRouteScreen } from "./features/browser/BrowserPreviewRouteScreen";
import { LocalPreviewRouteScreen } from "./features/browser/LocalPreviewRouteScreen";
// bottega: Present cached editors without rebuilding the workspace navigator.
import { RecentArtifactHost } from "./features/apps/artifacts/RecentArtifactHost";
import { GitBranchesSheet } from "./features/threads/git/GitBranchesSheet";
import { GitCommitSheet } from "./features/threads/git/GitCommitSheet";
import { GitConfirmSheet } from "./features/threads/git/GitConfirmSheet";
import { GitOverviewSheet } from "./features/threads/git/GitOverviewSheet";
import { ThreadPullRequestsSheet } from "./features/threads/ThreadPullRequestsSheet";
import { ThreadGroupEditSheet } from "./features/threads/ThreadGroupEditSheet";
import { ThreadAgentsSheet } from "./features/threads/ThreadAgentsSheet";
import { LinkedThreadSheet } from "./features/threads/LinkedThreadSheet";
import { ThreadGuestShareSheet } from "./features/threads/ThreadGuestShareSheet";
import { ThreadWorkspaceSheet } from "./features/threads/ThreadWorkspaceSheet";
import { ThreadHandoffSheet } from "./features/threads/ThreadHandoffSheet";
import { ThreadBackgroundWorkSheet } from "./features/threads/ThreadBackgroundWorkSheet";
import { ThreadQueueSheet } from "./features/threads/ThreadQueueControl";
import {
  FullscreenThreadRouteScreen,
  ThreadRouteScreen,
} from "./features/threads/ThreadRouteScreen";
import { McpAppFullscreenScreen } from "./features/threads/McpAppFullscreenScreen";
import { ConnectionsRouteScreen } from "./features/connection/ConnectionsRouteScreen";
import { ConnectionsNewRouteScreen } from "./features/connection/ConnectionsNewRouteScreen";
import { AddProjectDestinationRoute } from "./features/projects/AddProjectDestinationRoute";
import {
  AddProjectLocalRoute,
  ThreadWorkspaceFolderRoute,
} from "./features/projects/AddProjectLocalRoute";
import { AddProjectNewRoute } from "./features/projects/AddProjectNewRoute";
import { AddProjectRepositoryRoute } from "./features/projects/AddProjectRepositoryRoute";
import { AddProjectSourceRoute } from "./features/projects/AddProjectSourceRoute";
import {
  NewTaskBranchPickerRouteScreen,
  NewTaskEnvironmentPickerRouteScreen,
  NewTaskRepositoriesPickerRouteScreen,
} from "./features/threads/NewTaskContextPickerScreens";
import {
  ExistingThreadSettingsRouteScreen,
  NewTaskThreadSettingsRouteScreen,
} from "./features/threads/ThreadSettingsSheet";
import { NewTaskFlowProvider } from "./features/threads/new-task-flow-provider";
import { newTaskFlowKey } from "./features/threads/new-task-flow-state";
import { NewTaskRouteScreen } from "./features/threads/NewTaskRouteScreen";
import { SettingsNavigationRouteScreen } from "./features/settings/SettingsNavigationRouteScreen";
// bottega: Keep the sidebar editor in the native settings navigation stack.
import {
  SidebarSettingsScreen,
  SidebarTemplateScreen,
} from "./features/apps/settings/SidebarSettingsScreen";
import { SettingsAppearanceRouteScreen } from "./features/settings/SettingsAppearanceRouteScreen";
// bottega: Dedicated Interface font & Monospace font sub-pages opened from Appearance → Typography.
import {
  SettingsInterfaceFontRouteScreen,
  SettingsMonospaceFontRouteScreen,
} from "./features/apps/settings/TypographyAppearanceSection";
import { SettingsClientStorageRouteScreen } from "./features/settings/SettingsClientStorageRouteScreen";
import { SettingsDiagnosticsRouteScreen } from "./features/diagnostics/SettingsDiagnosticsRouteScreen";
import { SettingsProviderEnvironmentsRouteScreen } from "./features/settings/SettingsProviderEnvironmentsRouteScreen";
import { SettingsProviderAccountsRouteScreen } from "./features/settings/SettingsProviderAccountsRouteScreen";
import { SettingsProviderModelsRouteScreen } from "./features/settings/SettingsProviderModelsRouteScreen";
import { SettingsProviderRouteScreen } from "./features/settings/SettingsProviderRouteScreen";
import { SettingsProviderSessionsRouteScreen } from "./features/settings/SettingsProviderSessionsRouteScreen";
import { AccountRouteScreen, AccountSheetHost } from "./features/layout/account-presentation";
import { SettingsEnvironmentDetailRouteScreen } from "./features/settings/SettingsEnvironmentDetailRouteScreen";
import {
  SettingsIssueTrackerOverviewRouteScreen,
  SettingsIssueTrackerRouteScreen,
  SettingsSourceControlHostRouteScreen,
  SettingsSourceControlProviderRouteScreen,
} from "./features/settings/SettingsSourceControlDetailRouteScreens";
import { SettingsEnvironmentsRouteScreen } from "./features/settings/SettingsEnvironmentsRouteScreen";
import { SettingsDiffsRouteScreen } from "./features/settings/SettingsDiffsRouteScreen";
import { SettingsFollowUpRouteScreen } from "./features/settings/SettingsFollowUpRouteScreen";
import { SettingsLanguageRouteScreen } from "./features/settings/SettingsLanguageRouteScreen";
import {
  SettingsEnvironmentMaintenanceRouteScreen,
  SettingsThreadsRouteScreen,
  SettingsWorktreesRouteScreen,
  SettingsEnvironmentSourceControlRouteScreen,
} from "./features/settings/SettingsServerControlsRouteScreen";
import {
  SettingsScheduledTasksRouteScreen,
  SettingsScheduledTaskNewRouteScreen,
  SettingsScheduledTaskEditRouteScreen,
} from "./features/settings/SettingsScheduledTasksRouteScreen";
import { SettingsTextGeneratorModelsRouteScreen } from "./features/settings/SettingsTextGeneratorModelsRouteScreen";
import { SettingsTextGeneratorRouteScreen } from "./features/settings/SettingsTextGeneratorRouteScreen";
import { SettingsUsageSourceRouteScreen } from "./features/settings/SettingsUsageSourceRouteScreen";
import { SettingsToolsServerRouteScreen } from "./features/settings/SettingsToolsServerRouteScreen";
import { SettingsToolsRouteScreen } from "./features/settings/SettingsToolsRouteScreen";
import {
  ScheduledTaskModelPickerRouteScreen,
  ScheduledTaskBranchPickerRouteScreen,
  ScheduledTaskThreadPickerRouteScreen,
} from "./features/settings/ScheduledTaskPickerScreens";
import { SettingsModelPickerRouteScreen } from "./features/settings/SettingsModelPickerRouteScreen";
import { SettingsModelRouteScreen } from "./features/settings/ModelSetting";
import { SettingsKeyboardRouteScreen } from "./features/settings/SettingsKeyboardRouteScreen";
import { SettingsLegalRouteScreen } from "./features/settings/SettingsLegalRouteScreen";
import {
  SettingsVoiceAdvancedRouteScreen,
  SettingsVoiceRouteScreen,
} from "./features/settings/SettingsVoiceRouteScreen";
import { SettingsVoiceModelsRouteScreen } from "./features/settings/SettingsVoiceModelsRouteScreen";
import {
  SettingsOpenSourceLicenseRouteScreen,
  SettingsOpenSourceLicensesRouteScreen,
} from "./features/settings/SettingsOpenSourceLicensesRouteScreen";
import { SettingsProjectGroupingRouteScreen } from "./features/settings/SettingsProjectGroupingRouteScreen";
import { SettingsProjectOverviewRouteScreen } from "./features/settings/SettingsProjectOverviewRouteScreen";
import { UsageLimitAccountScreen } from "./features/usage/UsageLimitsPooled";
import { UsageRouteScreen } from "./features/usage/UsageRouteScreen";
import { WorkflowRunRouteScreen } from "./features/workflows/WorkflowRunRouteScreen";
import { WorkflowStepSheet } from "./features/workflows/WorkflowStepSheet";
import { SettingsAboutRouteScreen } from "./features/settings/SettingsAboutRouteScreen";
import { SettingsNotificationsRouteScreen } from "./features/settings/SettingsNotificationsRouteScreen";
import { SettingsRouteScreen } from "./features/settings/SettingsRouteScreen";
import { SettingsLabsRouteScreen } from "./features/settings/ThreadSettingsSections";
import { SettingsEnvironmentFilterProvider } from "./features/settings/settings-environment-filter";
import { openSettings, settingsOpenIn } from "./features/settings/settings-navigation";
import { DEFAULT_SETTINGS_PAGE } from "./features/layout/workspace/workspace-tab-navigation";
import {
  isWorkspaceOverlayRoute,
  registerPresentedRoutes,
} from "./features/layout/workspace-overlay-routes";
import { ShowcaseReadyMarker } from "./features/showcase/ShowcaseCaptureCoordinator";
import { immersiveRoute, modalRoute, pageRoute, sheetRoute } from "./features/layout/route-options";
import { deriveLayout } from "./lib/layout";
import { useNativeLayoutMetrics } from "./native/native-layout-metrics";
import { isPresentedRoute } from "./native/workspace-stack-projection";
import { workspaceDetailRouter } from "./features/layout/workspace/workspace-detail-selection";

const settingsPage = () => pageRoute({ itemStyle: "standard" });

const { title: _compactBrandTitle, ...compactBrandHeaderOptions } = getCompactBrandHeaderOptions();

// Resolved in the rendered Navigator's screenOptions so each header title follows the UI language;
// route options stay plain objects because registerPresentedRoutes reads them at load.
const ROUTE_TITLES: Readonly<Record<string, string | Msg>> = {
  Settings: msg("Settings"),
  // bottega: Use plain-language Connect title when Environments page is unified.
  SettingsEnvironments: isHidden("environments-page") ? msg("Connect") : msg("Environments"),
  SettingsEnvironmentDetail: msg("Environment"),
  SettingsEnvironmentNewThreads: msg("Threads"),
  SettingsEnvironmentSourceControl: msg("Source control & issues"),
  SettingsSourceControlHost: msg({
    context: "settings page of one source control provider",
  })`Provider`,
  SettingsSourceControlProvider: msg({
    context: "settings page of one source control provider",
  })`Provider`,
  SettingsIssueTrackerOverview: msg("Issue tracker"),
  SettingsIssueTracker: msg("Issue tracker"),
  SettingsEnvironmentAgentBehavior: msg("Threads"),
  SettingsWorktrees: msg("Worktrees"),
  SettingsDiffs: msg("Diffs"),
  SettingsLabs: msg("Labs"),
  SettingsProviderAccounts: msg("Providers"),
  SettingsProviderEnvironments: msg("Account"),
  SettingsUsageSource: msg("Usage source"),
  SettingsTextGenerator: msg("Text generator"),
  SettingsProviderModels: msg("Models"),
  SettingsProviderSessions: msg("Native sessions"),
  SettingsProvider: msg({ context: "settings page of one coding agent provider" })`Provider`,
  SettingsEnvironmentMaintenance: msg("Maintenance"),
  SettingsNotifications: msg("Notifications"),
  SettingsThreads: msg("Threads"),
  SettingsAbout: msg("About"),
  SettingsEnvironmentNew: msg("Add Environment"),
  SettingsArchive: msg({ context: "noun, settings page of archived threads" })`Archive`,
  SettingsNavigation: msg("Navigation tabs"),
  SettingsAppearance: msg("Appearance"),
  // bottega: Both sidebar routes support native Back and swipe gestures.
  SettingsSidebar: msg("Customize sidebar"),
  SettingsSidebarTemplate: msg("Custom template"),
  // bottega: Dedicated Interface font & Monospace font sub-pages opened from Appearance → Typography.
  SettingsInterfaceFont: msg("Interface font"),
  SettingsMonospaceFont: msg({
    context: "settings row for the typeface of code, diffs, and the terminal",
  })`Monospace font`,
  SettingsProjectGrouping: msg("General"),
  SettingsOrganization: msg("General"),
  SettingsLanguage: msg("Language"),
  SettingsProjectOverview: msg("Projects"),
  SettingsKeyboard: msg("Keyboard"),
  SettingsVoice: msg("Voice"),
  SettingsVoiceAdvanced: msg("Advanced"),
  SettingsFollowUp: msg({ context: "noun, settings page title" })`Chat`,
  SettingsScheduledTasks: msg("Scheduled tasks"),
  SettingsTools: msg("Tools"),
  SettingsToolsServer: msg("MCP server"),
  SettingsScheduledTaskNew: msg("New scheduled task"),
  SettingsScheduledTaskEdit: msg("Edit scheduled task"),
  SettingsScheduledTaskBranch: msg("Base branch"),
  SettingsScheduledTaskThread: msg("Destination"),
  SettingsClientStorage: msg("Client Storage"),
  SettingsDiagnostics: msg("Diagnostics"),
  SettingsUsageAccount: msg("Account"),
  SettingsOpenSourceLicenses: msg("Open source licenses"),
  SettingsOpenSourceLicense: msg("License notice"),
  SettingsUsage: msg("Usage"),
  ComponentCatalog: msg("UI components"),
  NewTaskProject: msg("Choose project"),
  NewTaskEnvironment: msg("Environment"),
  NewTaskBranch: msg("Branch"),
  NewTaskRepositories: msg("Repositories"),
  AddProject: msg("Add project"),
  ThreadFiles: msg("Files"),
  // bottega: Give the full-page Agents, Apps directory, and Space routes upfront native titles.
  ThreadAgents: msg("Agents"),
  BottegaApps: msg("Apps"),
  BottegaSpaceDetail: msg("App details"),
  BottegaAppData: msg("App dataset"),
  WorkflowRun: msg({ context: "noun, page title for one workflow run" })`Run`,
  // bottega: The reader opens the privacy policy.
  SettingsLegal: msg("Privacy Policy"),
  ConnectOnboarding: msg`Set up ${{ product: "Bottega Connect" }}`,
  Connections: msg("Environments"),
  ConnectionsNew: msg("Add Environment"),
};

// Thread settings keep the Duo's vertical bar so cancel, search, filter and confirm sit in the
// rail. The picker stack spans the sheet so its header reaches the rail, and insets its content.
const THREAD_SETTINGS_ROUTE = sheetRoute({
  detent: "full",
  header: "none",
  android: "card",
  spansRail: true,
});

// bottega: Present the composer Agent sheet as a native Android formSheet too so both platforms share the rounded modal sheet experience.
const COMPOSER_AGENT_SHEET_ROUTE = sheetRoute({
  detent: Platform.OS === "android" ? 0.78 : "full",
  ...(Platform.OS === "android" ? { androidMaxDetent: 0.94 } : undefined),
  header: "none",
  spansRail: true,
});

// Search sheets push on Android like the branch picker; a formSheet there leaves the list's
// header peeking above it once the keyboard opens.
const SEARCH_SHEET_ROUTE = sheetRoute({ detent: 0.75, android: "card", itemStyle: "editor" });

const SETTINGS_SCREENS = {
  Settings: createNativeStackScreen({
    screen: SettingsRouteScreen,
    linking: "settings",
    options: {
      ...pageRoute({ itemStyle: "standard", root: true }),
      ...(Platform.OS === "android" ? { animation: "none" as const } : {}),
    },
  }),
  SettingsEnvironments: createNativeStackScreen({
    screen: SettingsEnvironmentsRouteScreen,
    linking: "settings/environments",
    options: settingsPage(),
  }),
  SettingsEnvironmentDetail: createNativeStackScreen({
    screen: SettingsEnvironmentDetailRouteScreen,
    linking: "settings/environments/:environmentId",
    options: settingsPage(),
  }),
  // Old links to New threads and Agent behavior open Threads, which absorbed them.
  SettingsEnvironmentNewThreads: createNativeStackScreen({
    screen: SettingsThreadsRouteScreen,
    linking: "settings/new-threads",
    options: settingsPage(),
  }),
  SettingsEnvironmentSourceControl: createNativeStackScreen({
    if: () => !isHidden("pull-requests"),
    screen: SettingsEnvironmentSourceControlRouteScreen,
    linking: "settings/source-control",
    options: settingsPage(),
  }),
  // bottega: Gate Source control & issues detail routes with pull-requests / issues feature flags.
  SettingsSourceControlHost: createNativeStackScreen({
    if: () => !isHidden("pull-requests"),
    screen: SettingsSourceControlHostRouteScreen,
    options: settingsPage(),
  }),
  SettingsSourceControlProvider: createNativeStackScreen({
    if: () => !isHidden("pull-requests"),
    screen: SettingsSourceControlProviderRouteScreen,
    options: settingsPage(),
  }),
  SettingsIssueTrackerOverview: createNativeStackScreen({
    if: () => !isHidden("issues"),
    screen: SettingsIssueTrackerOverviewRouteScreen,
    options: settingsPage(),
  }),
  SettingsIssueTracker: createNativeStackScreen({
    if: () => !isHidden("issues"),
    screen: SettingsIssueTrackerRouteScreen,
    options: settingsPage(),
  }),
  SettingsEnvironmentAgentBehavior: createNativeStackScreen({
    screen: SettingsThreadsRouteScreen,
    linking: "settings/agent-behavior",
    options: settingsPage(),
  }),
  SettingsWorktrees: createNativeStackScreen({
    if: () => !isHidden("worktrees"),
    screen: SettingsWorktreesRouteScreen,
    linking: "settings/worktrees",
    options: settingsPage(),
  }),
  SettingsDiffs: createNativeStackScreen({
    screen: SettingsDiffsRouteScreen,
    linking: "settings/diffs",
    options: settingsPage(),
  }),
  SettingsLabs: createNativeStackScreen({
    // bottega: Linked environments and fast worktree checkout graduated out of Labs; show Labs only when a Labs toggle is visible.
    if: () =>
      !isHidden("thread-groups") ||
      !isHidden("step-retention-labs") ||
      !isHidden("background-compaction"),
    screen: SettingsLabsRouteScreen,
    linking: "settings/labs",
    options: settingsPage(),
  }),
  SettingsProviderAccounts: createNativeStackScreen({
    screen: SettingsProviderAccountsRouteScreen,
    linking: "settings/provider-accounts",
    options: settingsPage(),
  }),
  SettingsProviderEnvironments: createNativeStackScreen({
    screen: SettingsProviderEnvironmentsRouteScreen,
    options: settingsPage(),
  }),
  SettingsTextGenerator: createNativeStackScreen({
    screen: SettingsTextGeneratorRouteScreen,
    options: settingsPage(),
  }),
  SettingsUsageSource: createNativeStackScreen({
    screen: SettingsUsageSourceRouteScreen,
    options: settingsPage(),
  }),
  SettingsProviderSessions: createNativeStackScreen({
    screen: SettingsProviderSessionsRouteScreen,
    options: settingsPage(),
  }),
  SettingsProvider: createNativeStackScreen({
    screen: SettingsProviderRouteScreen,
    options: settingsPage(),
  }),
  SettingsProviderModels: createNativeStackScreen({
    screen: SettingsProviderModelsRouteScreen,
    options: settingsPage(),
  }),
  SettingsEnvironmentMaintenance: createNativeStackScreen({
    screen: SettingsEnvironmentMaintenanceRouteScreen,
    linking: "settings/maintenance",
    options: settingsPage(),
  }),
  SettingsNotifications: createNativeStackScreen({
    screen: SettingsNotificationsRouteScreen,
    linking: "settings/notifications",
    options: settingsPage(),
  }),
  SettingsThreads: createNativeStackScreen({
    screen: SettingsThreadsRouteScreen,
    linking: "settings/thread-preferences",
    options: settingsPage(),
  }),
  SettingsAbout: createNativeStackScreen({
    screen: SettingsAboutRouteScreen,
    linking: "settings/about",
    options: settingsPage(),
  }),
  SettingsEnvironmentNew: createNativeStackScreen({
    screen: ConnectionsNewRouteScreen,
    linking: "settings/environment-new",
    options: settingsPage(),
  }),
  SettingsArchive: createNativeStackScreen({
    screen: ArchivedThreadsRouteScreen,
    linking: "settings/archive",
    options: settingsPage(),
  }),
  SettingsNavigation: createNativeStackScreen({
    screen: SettingsNavigationRouteScreen,
    linking: "settings/navigation-tabs",
    options: settingsPage(),
  }),
  SettingsAppearance: createNativeStackScreen({
    screen: SettingsAppearanceRouteScreen,
    linking: "settings/appearance",
    options: settingsPage(),
  }),
  // bottega: Use native navigation for both steps of sidebar customization.
  SettingsSidebar: createNativeStackScreen({
    screen: SidebarSettingsScreen,
    linking: "settings/appearance/sidebar",
    options: settingsPage(),
  }),
  SettingsSidebarTemplate: createNativeStackScreen({
    screen: SidebarTemplateScreen,
    options: settingsPage(),
  }),
  // bottega: Dedicated Interface font & Monospace font sub-pages opened from Appearance → Typography.
  SettingsInterfaceFont: createNativeStackScreen({
    screen: SettingsInterfaceFontRouteScreen,
    options: settingsPage(),
  }),
  SettingsMonospaceFont: createNativeStackScreen({
    screen: SettingsMonospaceFontRouteScreen,
    options: settingsPage(),
  }),
  SettingsProjectGrouping: createNativeStackScreen({
    screen: SettingsProjectGroupingRouteScreen,
    linking: "settings/project-grouping",
    options: settingsPage(),
  }),
  SettingsOrganization: createNativeStackScreen({
    screen: SettingsProjectGroupingRouteScreen,
    linking: "settings/organization",
    options: settingsPage(),
  }),
  SettingsLanguage: createNativeStackScreen({
    screen: SettingsLanguageRouteScreen,
    linking: "settings/language",
    options: settingsPage(),
  }),
  SettingsProjectOverview: createNativeStackScreen({
    screen: SettingsProjectOverviewRouteScreen,
    linking: "settings/project",
    options: settingsPage(),
  }),
  SettingsKeyboard: createNativeStackScreen({
    screen: SettingsKeyboardRouteScreen,
    linking: "settings/keyboard",
    options: settingsPage(),
  }),
  SettingsVoice: createNativeStackScreen({
    screen: SettingsVoiceRouteScreen,
    linking: { path: "settings/voice", alias: ["settings/microphone"] },
    options: settingsPage(),
  }),
  SettingsVoiceAdvanced: createNativeStackScreen({
    screen: SettingsVoiceAdvancedRouteScreen,
    linking: "settings/voice/advanced",
    options: settingsPage(),
  }),
  SettingsTextGeneratorModels: createNativeStackScreen({
    screen: SettingsTextGeneratorModelsRouteScreen,
    options: SEARCH_SHEET_ROUTE,
  }),
  SettingsVoiceModels: createNativeStackScreen({
    screen: SettingsVoiceModelsRouteScreen,
    options: SEARCH_SHEET_ROUTE,
  }),
  SettingsFollowUp: createNativeStackScreen({
    screen: SettingsFollowUpRouteScreen,
    linking: "settings/follow-ups",
    options: settingsPage(),
  }),
  // bottega: Keep mobile Settings -> Tools hidden until product decision.
  SettingsTools: createNativeStackScreen({
    if: () => !isHidden("mobile-tools-settings"),
    screen: SettingsToolsRouteScreen,
    linking: "settings/tools",
    options: settingsPage(),
  }),
  SettingsToolsServer: createNativeStackScreen({
    if: () => !isHidden("mobile-tools-settings"),
    screen: SettingsToolsServerRouteScreen,
    options: settingsPage(),
  }),
  SettingsScheduledTasks: createNativeStackScreen({
    if: () => !isHidden("scheduled-tasks"),
    screen: SettingsScheduledTasksRouteScreen,
    linking: "settings/scheduled-tasks",
    options: {
      ...settingsPage(),
      headerTitleStyle: { fontSize: 16, fontWeight: "800" },
    },
  }),
  SettingsScheduledTaskNew: createNativeStackScreen({
    if: () => !isHidden("scheduled-tasks"),
    screen: SettingsScheduledTaskNewRouteScreen,
    linking: "settings/scheduled-tasks/new",
    options: settingsPage(),
  }),
  SettingsScheduledTaskEdit: createNativeStackScreen({
    if: () => !isHidden("scheduled-tasks"),
    screen: SettingsScheduledTaskEditRouteScreen,
    options: settingsPage(),
  }),
  SettingsScheduledTaskBranch: createNativeStackScreen({
    if: () => !isHidden("scheduled-tasks"),
    screen: ScheduledTaskBranchPickerRouteScreen,
    options: settingsPage(),
  }),
  SettingsScheduledTaskThread: createNativeStackScreen({
    if: () => !isHidden("scheduled-tasks"),
    screen: ScheduledTaskThreadPickerRouteScreen,
    options: settingsPage(),
  }),
  SettingsModelPicker: createNativeStackScreen({
    screen: SettingsModelPickerRouteScreen,
    options: THREAD_SETTINGS_ROUTE,
  }),
  SettingsModel: createNativeStackScreen({
    screen: SettingsModelRouteScreen,
    options: THREAD_SETTINGS_ROUTE,
  }),
  SettingsScheduledTaskModel: createNativeStackScreen({
    if: () => !isHidden("scheduled-tasks"),
    screen: ScheduledTaskModelPickerRouteScreen,
    options: THREAD_SETTINGS_ROUTE,
  }),
  SettingsClientStorage: createNativeStackScreen({
    screen: SettingsClientStorageRouteScreen,
    linking: "settings/client-storage",
    options: settingsPage(),
  }),
  SettingsDiagnostics: createNativeStackScreen({
    screen: SettingsDiagnosticsRouteScreen,
    linking: "settings/diagnostics",
    options: settingsPage(),
  }),
  // These params snapshot the tap time, local filters, and freshly aggregated pools.
  // A linking path would round-trip them as URL query strings and preserve stale values.
  SettingsUsageAccount: createNativeStackScreen({
    screen: UsageLimitAccountScreen,
    options: settingsPage(),
  }),
  SettingsOpenSourceLicenses: createNativeStackScreen({
    screen: SettingsOpenSourceLicensesRouteScreen,
    linking: "settings/open-source-licenses",
    options: settingsPage(),
  }),
  SettingsOpenSourceLicense: createNativeStackScreen({
    screen: SettingsOpenSourceLicenseRouteScreen,
    linking: "settings/open-source-licenses/:entryKey",
    options: settingsPage(),
  }),
  SettingsUsage: createNativeStackScreen({
    screen: UsageRouteScreen,
    linking: "settings/usage",
    options: settingsPage(),
  }),
  SettingsAuth: createNativeStackScreen({
    screen: AccountRouteScreen,
    linking: "settings/auth",
    options: { headerShown: false, presentation: "modal" },
  }),
  SettingsWaitlist: createNativeStackScreen({
    screen: AccountRouteScreen,
    linking: "settings/waitlist",
    options: { headerShown: false, presentation: "modal" },
  }),
};

// iOS 26 header morphing requires one UINavigationBar; nested stacks make the whole screen slide.
const THREAD_LINKING_PREFIX = "threads/:environmentId/:threadId";

export function workspaceLocationFromState(state: NavigationState) {
  const routes = state.routes.filter((route) => !isWorkspaceOverlayRoute(route.name));
  const effectiveState =
    routes.length > 0 && routes.length !== state.routes.length
      ? ({ ...state, routes, index: routes.length - 1 } as NavigationState)
      : state;
  const path = getPathFromState(effectiveState, navigationPathConfig);
  const route = effectiveState.routes[effectiveState.index];
  return {
    pathname: path.startsWith("/") ? path : `/${path}`,
    routeKey: route?.key,
    routeName: route?.name,
  };
}

export function rootPathnameFromState(state: NavigationState): string {
  const path = getPathFromState(state, navigationPathConfig);
  return path.startsWith("/") ? path : `/${path}`;
}

function RootStackLayout(props: {
  readonly children: React.ReactNode;
  readonly state: NavigationState;
}) {
  const pathname = rootPathnameFromState(props.state);
  const workspaceLocation = workspaceLocationFromState(props.state);
  const settingsOpen = settingsOpenIn(
    props.state.routes
      .slice(0, props.state.index + 1)
      .filter((route) => !isWorkspaceOverlayRoute(route.name)),
  );
  // The flow follows the draft route even while a pushed Thread covers it, so
  // its state lives exactly as long as the route.
  const draftRoute = props.state.routes.findLast(isDraftThreadRoute);
  const draftRouteOnTop =
    draftRoute !== undefined &&
    props.state.routes.findLast((route) => route.name === "Thread") === draftRoute;
  const draftParams = (
    draftRoute?.params as { draft?: { draftId?: string | string[] } } | undefined
  )?.draft;
  const routeDraftId = Array.isArray(draftParams?.draftId)
    ? draftParams.draftId[0]
    : draftParams?.draftId;

  return (
    <NewTaskFlowProvider
      active={draftRouteOnTop}
      flowKey={draftRoute === undefined ? undefined : newTaskFlowKey(draftRoute)}
      routeDraftId={routeDraftId}
    >
      <HardwareKeyboardCommandProvider pathname={pathname}>
        <ShowcaseReadyMarker />
        <SettingsEnvironmentFilterProvider open={settingsOpen}>
          <WorkspaceConnectionStatusProvider>
            {/* bottega: Setup covers the window before the adaptive panes mount. */}
            <FirstEnvironmentGate routeName={props.state.routes[props.state.index]?.name}>
              <AndroidWorkspaceTabsProvider state={props.state}>
                {/* bottega: Share Pinned second floor progress across phone, native split column, and fallback window docks. */}
                <IosPinnedDockProgressProvider>
                  <AdaptiveWorkspaceLayout
                    pathname={workspaceLocation.pathname}
                    workspaceRouteKey={workspaceLocation.routeKey}
                    workspaceRouteName={workspaceLocation.routeName}
                  >
                    {/* bottega: Keep full-screen previews beside the navigator across opens. */}
                    <RecentArtifactHost state={props.state}>
                      {props.children}
                      <HardwareKeyboardCommandOverlay />
                    </RecentArtifactHost>
                  </AdaptiveWorkspaceLayout>
                </IosPinnedDockProgressProvider>
              </AndroidWorkspaceTabsProvider>
            </FirstEnvironmentGate>
          </WorkspaceConnectionStatusProvider>
        </SettingsEnvironmentFilterProvider>
      </HardwareKeyboardCommandProvider>
    </NewTaskFlowProvider>
  );
}

function NotFoundScreen() {
  const navigation = useNavigation();
  const screenBgStyle = StyleSheet.flatten(useResolveClassNames("bg-screen"));
  const primaryBgStyle = StyleSheet.flatten(useResolveClassNames("bg-primary"));
  const returnHomeButtonStyle = StyleSheet.flatten([
    {
      borderRadius: 999,
      paddingHorizontal: 20,
      paddingVertical: 14,
    },
    primaryBgStyle,
  ]);

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        paddingHorizontal: 24,
        paddingVertical: 32,
      }}
      style={[{ flex: 1 }, screenBgStyle]}
    >
      <Text className="text-3xl font-t3-bold text-foreground" selectable>
        <T>Route not found</T>
      </Text>
      <Pressable
        style={returnHomeButtonStyle}
        onPress={() => navigation.dispatch(StackActions.replace("Home"))}
      >
        <Text className="text-base font-t3-bold text-primary-foreground">
          <T>Return home</T>
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const RootStackConfig = createWorkspaceStackNavigator({
  initialRouteName: "Home",
  UNSTABLE_router: workspaceDetailRouter,
  // React Navigation calls layouts inline; compiled components would share the navigator's memo cache.
  layout: (props) => <RootStackLayout {...props} />,
  screenOptions: { headerShown: false },
  screens: {
    ...(__DEV__
      ? {
          ComponentCatalog: createNativeStackScreen({
            screen: ComponentCatalogScreen,
            linking: "dev/components",
          }),
        }
      : {}),
    Home: createNativeStackScreen({
      screen: WorkspaceRootScreen,
      linking: "",
      listeners: ({ navigation }) => ({
        transitionStart: ({ data }) => recordHomeTransitionStart(data.closing),
        transitionEnd: ({ data }) => recordHomeTransitionEnd(data.closing, navigation.isFocused()),
        focus: recordHomeFocus,
      }),
      options: {
        ...pageRoute({ duoMinimize: "never", root: true }),
        contentStyle: { backgroundColor: "transparent" },
        ...compactBrandHeaderOptions,
      },
    }),
    PullRequest: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestRouteScreen,
      linking: {
        path: "pull-requests/:environmentId/:projectId/:repository/:number",
        parse: { number: Number },
      },
      options: pageRoute({ duoMinimize: "never" }),
    }),
    // bottega: Maximized full-screen modal for a pull request opened from the third-column inspector.
    PullRequestFullscreen: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestFullscreenRouteScreen,
      options: modalRoute({ header: "glass", itemStyle: "editor", duoMinimize: "never" }),
    }),
    PullRequestGuideStop: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestGuideStopScreen,
      options: pageRoute(),
    }),
    PullRequestFile: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestFileRouteScreen,
      options: pageRoute(),
    }),
    PullRequestFiles: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestFilesSheet,
      options: sheetRoute({ detent: 0.6 }),
    }),
    PullRequestReviewers: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestReviewersScreen,
      options: sheetRoute({ detent: 0.75, itemStyle: "editor", duoMinimize: "never" }),
    }),
    PullRequestLabels: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestLabelsScreen,
      options: SEARCH_SHEET_ROUTE,
    }),
    PullRequestFilterSearch: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestFilterSearchScreen,
      options: SEARCH_SHEET_ROUTE,
    }),
    PullRequestDiscussion: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestDiscussionScreen,
      options: pageRoute(),
    }),
    PullRequestInlineComment: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestInlineCommentScreen,
      options: sheetRoute({ detent: 0.75, android: "fullScreen" }),
    }),
    PullRequestReview: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestReviewSheet,
      options: sheetRoute({ detent: 0.75, androidFit: true }),
    }),
    PullRequestEdit: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: PullRequestEditScreen,
      options: sheetRoute({ detent: 0.75, androidFit: true }),
    }),
    Issue: createNativeStackScreen({
      if: () => !isHidden("issues"),
      screen: IssueRouteScreen,
      linking: "issues/:environmentId/:projectId/:tracker/:scope/:issueKey",
      options: pageRoute({ duoMinimize: "never" }),
    }),
    IssueEdit: createNativeStackScreen({
      if: () => !isHidden("issues"),
      screen: IssueEditScreen,
      options: sheetRoute({ detent: 0.75, androidFit: true }),
    }),
    IssueLabels: createNativeStackScreen({
      if: () => !isHidden("issues"),
      screen: IssueLabelsScreen,
      options: SEARCH_SHEET_ROUTE,
    }),
    IssueAssignees: createNativeStackScreen({
      if: () => !isHidden("issues"),
      screen: IssueAssigneesScreen,
      options: SEARCH_SHEET_ROUTE,
    }),
    IssueFilterSearch: createNativeStackScreen({
      if: () => !isHidden("issues"),
      screen: IssueFilterSearchScreen,
      options: SEARCH_SHEET_ROUTE,
    }),
    Thread: createNativeStackScreen({
      screen: ThreadRouteScreen,
      linking: { path: "threads/:environmentId?/:threadId?", alias: ["new/draft"] },
      // bottega: Keep UIKit's native navigation title weight on thread screens instead of heavy 800.
      options: {
        ...pageRoute({ duoMinimize: "onScrollUp" }),
        headerTitleStyle: undefined,
      },
    }),
    NewTaskProject: createNativeStackScreen({
      screen: NewTaskRouteScreen,
      linking: { path: "new", alias: ["new/project"] },
      options: pageRoute(),
    }),
    NewTaskEnvironment: createNativeStackScreen({
      linking: "new/draft/environment",
      screen: NewTaskEnvironmentPickerRouteScreen,
      options: Platform.OS === "android" ? androidPickerRoute : pageRoute(),
    }),
    NewTaskBranch: createNativeStackScreen({
      linking: "new/draft/branch",
      screen: NewTaskBranchPickerRouteScreen,
      options: Platform.OS === "android" ? androidPickerRoute : pageRoute(),
    }),
    NewTaskRepositories: createNativeStackScreen({
      linking: "new/draft/repositories",
      screen: NewTaskRepositoriesPickerRouteScreen,
      options: pageRoute(),
    }),
    AddProject: createNativeStackScreen({
      linking: "new/add-project",
      screen: AddProjectSourceRoute,

      options: pageRoute(),
    }),
    AddProjectRepository: createNativeStackScreen({
      linking: "new/add-project/repository",
      screen: AddProjectRepositoryRoute,
      options: pageRoute(),
    }),
    AddProjectDestination: createNativeStackScreen({
      linking: "new/add-project/destination",
      screen: AddProjectDestinationRoute,
      options: pageRoute(),
    }),
    AddProjectLocal: createNativeStackScreen({
      linking: "new/add-project/local",
      screen: AddProjectLocalRoute,
      options: pageRoute(),
    }),
    AddProjectNew: createNativeStackScreen({
      linking: "new/add-project/new",
      screen: AddProjectNewRoute,
      options: pageRoute(),
    }),
    NewTaskFiles: createNativeStackScreen({
      linking: "new/draft/files",
      screen: ThreadFilesTreeScreen,
      options: pageRoute({ header: "solid" }),
    }),
    NewTaskFile: createNativeStackScreen({
      linking: `new/draft/files/${FILE_PATH_LINK_PARAM}`,
      screen: ThreadFileScreen,
      options: pageRoute({ header: "solid" }),
    }),
    NewTaskAttachment: createNativeStackScreen({
      screen: AttachmentFileScreen,
      linking: "new/draft/attachments/:attachmentId",
      options: pageRoute({ header: "solid" }),
    }),
    NewTaskThreadSettings: createNativeStackScreen({
      screen: NewTaskThreadSettingsRouteScreen,
      linking: "new/draft/settings",
      options: COMPOSER_AGENT_SHEET_ROUTE,
    }),
    ThreadTerminal: createNativeStackScreen({
      if: () => !isHidden("terminal"),
      screen: ThreadTerminalRouteScreen,
      linking: `${THREAD_LINKING_PREFIX}/terminal`,
      options: pageRoute({ header: "solid" }),
    }),
    ThreadInspectorFullscreen: createNativeStackScreen({
      screen: FullscreenThreadRouteScreen,
      options: modalRoute({ header: "glass", itemStyle: "editor", duoMinimize: "onScrollUp" }),
    }),
    ThreadDevicePreview: createNativeStackScreen({
      screen: DevicePreviewRouteScreen,
      linking: `${THREAD_LINKING_PREFIX}/devices`,
      options: immersiveRoute({ hideSystemBars: true }),
    }),
    ThreadBrowserPreview: createNativeStackScreen({
      screen: BrowserPreviewRouteScreen,
      linking: `${THREAD_LINKING_PREFIX}/browser`,
      options: immersiveRoute({ fullWidth: true }),
    }),
    ThreadLocalPreview: createNativeStackScreen({
      screen: LocalPreviewRouteScreen,
      linking: "environments/:environmentId/local-preview",
      options: immersiveRoute({ fullWidth: true }),
    }),
    ThreadReview: createNativeStackScreen({
      if: () => !isHidden("diff"),
      screen: ReviewSheet,
      linking: `${THREAD_LINKING_PREFIX}/review`,
      options: pageRoute(),
    }),
    ThreadReviewComment: createNativeStackScreen({
      if: () => !isHidden("diff"),
      screen: ReviewCommentComposerSheet,
      linking: `${THREAD_LINKING_PREFIX}/review-comment`,
      options: sheetRoute({ detent: 0.55, android: "fullScreen" }),
    }),
    ThreadFiles: createNativeStackScreen({
      screen: ThreadFilesTreeScreen,
      linking: `${THREAD_LINKING_PREFIX}/files`,
      options: pageRoute(),
    }),
    ThreadFile: createNativeStackScreen({
      screen: ThreadFileScreen,
      linking: `${THREAD_LINKING_PREFIX}/files/${FILE_PATH_LINK_PARAM}`,
      options: pageRoute(),
    }),
    // bottega: Base and project Apps fill the workspace on phones and tablets.
    BottegaApp: createNativeStackScreen({
      screen: AppRouteScreen,
      options: { ...modalRoute({ header: "solid" }), gestureEnabled: false },
    }),
    // bottega: Mobile Apps directory and Space app detail screens.
    BottegaApps: createNativeStackScreen({
      screen: MobileAppsDirectoryScreen,
      options: settingsPage(),
    }),
    BottegaSpaceDetail: createNativeStackScreen({
      screen: SpaceAppDetailScreen,
      options: settingsPage(),
    }),
    // bottega: Native built-in Space dataset viewer (and mobile fallback for installed Apps without running external scripts).
    BottegaAppData: createNativeStackScreen({
      screen: SpaceAppDataRouteScreen,
      options: settingsPage(),
    }),
    ThreadMcpApp: createNativeStackScreen({
      screen: McpAppFullscreenScreen,
      linking: `${THREAD_LINKING_PREFIX}/apps/:itemId`,
      options: { ...modalRoute({ header: "solid" }), gestureEnabled: false },
    }),
    ThreadAttachment: createNativeStackScreen({
      screen: AttachmentFileScreen,
      linking: `${THREAD_LINKING_PREFIX}/attachments/:attachmentId`,
      options: pageRoute({ header: "solid" }),
    }),
    ThreadSettingsSheet: createNativeStackScreen({
      screen: ExistingThreadSettingsRouteScreen,
      options: COMPOSER_AGENT_SHEET_ROUTE,
    }),
    ThreadQueue: createNativeStackScreen({
      screen: ThreadQueueSheet,
      options: sheetRoute({ detent: 0.65, androidMaxDetent: 0.95 }),
    }),
    WorkflowRun: createNativeStackScreen({
      screen: WorkflowRunRouteScreen,
      linking: { path: "workflows/:environmentId/:runId" },
      options: pageRoute(),
    }),
    WorkflowStep: createNativeStackScreen({
      screen: WorkflowStepSheet,
      options: sheetRoute({ detent: 0.6, androidMaxDetent: 0.95 }),
    }),
    ThreadBackgroundWork: createNativeStackScreen({
      screen: ThreadBackgroundWorkSheet,
      options: sheetRoute({ detent: 0.82, androidMaxDetent: 0.95 }),
    }),
    ThreadGroupEdit: createNativeStackScreen({
      screen: ThreadGroupEditSheet,
      options: sheetRoute({ detent: 0.82, itemStyle: "editor" }),
    }),
    ThreadAgents: createNativeStackScreen({
      screen: ThreadAgentsSheet,
      // bottega: Present Agents as a pushed full-screen page on phones.
      options: pageRoute(),
    }),
    LinkedThread: createNativeStackScreen({
      screen: LinkedThreadSheet,
      // bottega: Keep UIKit's native navigation title weight on thread screens instead of heavy 800.
      options: {
        ...sheetRoute({ detent: 0.9, android: "fullScreen" }),
        headerTitleStyle: undefined,
      },
    }),
    // Maximized from the inspector, like ThreadInspectorFullscreen.
    LinkedThreadFullscreen: createNativeStackScreen({
      screen: LinkedThreadSheet,
      // bottega: Keep UIKit's native navigation title weight on thread screens instead of heavy 800.
      options: {
        ...modalRoute({ header: "glass", itemStyle: "editor", duoMinimize: "onScrollUp" }),
        headerTitleStyle: undefined,
      },
    }),
    ThreadGuestShare: createNativeStackScreen({
      if: () => !isHidden("guest-links"),
      screen: ThreadGuestShareSheet,
      options: sheetRoute({ detent: 0.5 }),
    }),
    ThreadWorkspaceFolder: createNativeStackScreen({
      screen: ThreadWorkspaceFolderRoute,
      options: pageRoute(),
    }),
    ThreadWorkspace: createNativeStackScreen({
      screen: ThreadWorkspaceSheet,
      options: sheetRoute({ detent: 0.62, androidMaxDetent: 0.9 }),
    }),
    ThreadHandoff: createNativeStackScreen({
      screen: ThreadHandoffSheet,
      options: sheetRoute({ detent: 0.5, androidMaxDetent: 0.9 }),
    }),
    GitOverview: createNativeStackScreen({
      screen: GitOverviewSheet,
      linking: `${THREAD_LINKING_PREFIX}/git`,
      options: sheetRoute({ detent: 0.55 }),
    }),
    ThreadPullRequests: createNativeStackScreen({
      if: () => !isHidden("pull-requests"),
      screen: ThreadPullRequestsSheet,
      linking: `${THREAD_LINKING_PREFIX}/pull-requests`,
      options: sheetRoute({ detent: 0.55 }),
    }),
    GitCommit: createNativeStackScreen({
      screen: GitCommitSheet,
      linking: `${THREAD_LINKING_PREFIX}/git/commit`,
      options: sheetRoute({ detent: 0.8, androidFit: true }),
    }),
    GitBranches: createNativeStackScreen({
      screen: GitBranchesSheet,
      linking: `${THREAD_LINKING_PREFIX}/git/branches`,
      options: sheetRoute({ detent: 0.55, androidFit: true }),
    }),
    GitConfirm: createNativeStackScreen({
      screen: GitConfirmSheet,
      linking: `${THREAD_LINKING_PREFIX}/git-confirm`,
      options: sheetRoute({ detent: 0.55, maxDetent: 0.7, androidFit: true }),
    }),
    ...SETTINGS_SCREENS,
    SettingsLegal: createNativeStackScreen({
      screen: SettingsLegalRouteScreen,
      linking: "settings/legal",
      options: modalRoute({ header: "solid" }),
    }),
    ConnectOnboarding: createNativeStackScreen({
      screen: ConnectOnboardingRouteScreen,
      linking: "connect-onboarding",
      options: sheetRoute({
        header: "solid",
        detent: 0.6,
        androidMaxDetent: 0.95,
      }),
    }),
    Connections: createNativeStackScreen({
      screen: ConnectionsRouteScreen,
      linking: "connections",
      options: sheetRoute({ detent: 0.55, maxDetent: 0.7, android: "card" }),
    }),
    ConnectionsNew: createNativeStackScreen({
      screen: ConnectionsNewRouteScreen,
      linking: "connections/new",
      options: sheetRoute({ detent: 0.55, maxDetent: 0.7 }),
    }),
    NotFound: createNativeStackScreen({
      screen: NotFoundScreen,
      linking: "*",
    }),
  },
});

function GuardedScreenLayout(props: {
  readonly children: ReactNode;
  readonly route: { readonly name: string; readonly params?: object | undefined };
}) {
  return (
    <RenderErrorBoundary
      resetKeys={[props.route.params]}
      renderFallback={(fallback) => (
        <ScreenRenderFallback {...fallback} routeName={props.route.name} />
      )}
    >
      {props.children}
      {FULL_SCREEN_MODAL_ROUTES.has(props.route.name) ? <AccountSheetHost /> : null}
    </RenderErrorBoundary>
  );
}

function ScreenRenderFallback(props: RenderFailureProps & { readonly routeName: string }) {
  const navigation = useNavigation();
  const gt = useGT();
  const exit = navigation.canGoBack()
    ? { label: gt`Go back`, onPress: () => navigation.goBack() }
    : props.routeName === "Home"
      ? // Home itself failed, and the Settings list renders inside it; open a Settings page.
        {
          label: gt`Open settings`,
          onPress: () => openSettings(navigation, DEFAULT_SETTINGS_PAGE),
        }
      : {
          label: gt`Return home`,
          onPress: () => navigation.dispatch(StackActions.replace("Home")),
        };

  return <RenderFailureView {...props} exit={exit} />;
}

registerPresentedRoutes(
  Object.entries(RootStackConfig.config.screens ?? {}).flatMap(([name, screen]) => {
    const options = (screen as { readonly options?: unknown }).options;
    return options && typeof options === "object" && isPresentedRoute(options) ? [name] : [];
  }),
);

// A full-screen modal takes the root's views out of the window, so it hosts the account sheet.
const FULL_SCREEN_MODAL_ROUTES = new Set(
  Object.entries(RootStackConfig.config.screens ?? {}).flatMap(([name, screen]) => {
    const options = (screen as { readonly options?: { readonly presentation?: string } }).options;
    return options?.presentation === "fullScreenModal" ? [name] : [];
  }),
);

export const RootStack = RootStackConfig.with(function AdaptiveRootStack({ Navigator }) {
  const { width, height } = useWindowDimensions();
  const nativeMetrics = useNativeLayoutMetrics();
  const usesSplitView = deriveLayout({
    width,
    height,
    nativeMetrics,
    androidWorkspace: Platform.OS === "android",
  }).usesSplitView;
  const resolve = useMessages();

  /* oxlint-disable react/no-unstable-nested-components -- React Navigation invokes screenLayout as a render callback. */
  return (
    <Navigator
      screenLayout={(props) => <GuardedScreenLayout {...props} />}
      screenOptions={({ route, navigation, theme }) => {
        const title =
          route.name === "Home"
            ? getCompactBrandHeaderOptions(undefined, resolve).title
            : ROUTE_TITLES[route.name] === undefined
              ? undefined
              : resolve(ROUTE_TITLES[route.name]);
        return {
          ...(title === undefined ? {} : { title }),
          // In release builds react-native-screens decides the iOS status bar style, and its
          // "auto" style can follow the phone's appearance instead of the app's theme.
          ...(Platform.OS === "ios" ? { statusBarStyle: theme.dark ? "light" : "dark" } : {}),
          ...(Platform.OS === "android"
            ? {
                animation: androidWorkspaceDestinationAnimation(
                  route,
                  navigation.getState().routes,
                  usesSplitView,
                ),
              }
            : {}),
        };
      }}
    />
  );

  /* oxlint-enable react/no-unstable-nested-components */
});

type RootStackType = typeof RootStack;

const navigationPathConfig = {
  screens: createPathConfigForStaticNavigation(RootStack) ?? {},
};

declare module "@react-navigation/native" {
  interface RootNavigator extends RootStackType {}
}

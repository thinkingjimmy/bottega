/**
 * [INPUT]: Mobile Settings routes, feature visibility flags, environment filter scope, account action, and navigation actions.
 * [OUTPUT]: Shared Settings index sections and their searchable modal projection.
 * [POS]: Single source of truth for Settings index rows shared by SettingsRouteScreen and ThreadSearchModal across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { deriveProjectGroupLabel } from "@t3tools/client-runtime/state/project-grouping";
import { hasToolsSettings } from "@t3tools/client-runtime/tools-settings";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { Platform } from "react-native";

import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import {
  navigationCustomizationAvailable,
  overflowNavigationTabs,
} from "../../layout/workspace/navigation-tab-order";
import {
  NAVIGATION_TAB_ICONS,
  WORKSPACE_TAB_LABELS,
  useHiddenNavigationTabs,
  useNavigationTabOrder,
} from "../../layout/workspace/navigation-tabs";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import type { SettingsPageTarget } from "../../settings/components/settings-page-targets";
import { useSettingsEnvironmentFilter } from "../../settings/settings-environment-filter";
import { openAccount } from "../../layout/account-presentation";
import { openSettings } from "../../settings/settings-navigation";
import type { SettingsSearchSection } from "../../settings/settings-search";
import type { SettingsSearchResultItem } from "./threadSearchModal.logic";
import {
  useConnectionSettingsRows,
  type SettingsAccountAction,
  type SettingsListRow,
} from "./useConnectionSettingsRows";

export interface SettingsIndexSection {
  readonly title?: string;
  readonly rows: readonly SettingsListRow[];
}

export function useSettingsIndexSections(options?: {
  readonly account?: SettingsAccountAction;
  readonly includeConnectRow?: boolean;
}): readonly SettingsIndexSection[] {
  const gt = useGT();
  const m = useMessages();
  const selectTab = useSelectWorkspaceTab();
  const { layout } = useAdaptiveWorkspaceLayout();
  const order = useNavigationTabOrder();
  const hiddenTabs = useHiddenNavigationTabs();
  const connections = useConnectionSettingsRows(options?.account);
  const { selectedTargets, projectGroups, selectedProjectKey } = useSettingsEnvironmentFilter();

  const unifiedConnect = isHidden("environments-page");
  const noServerTargets = selectedTargets.length === 0;
  const selectedProject = projectGroups.find((group) => group.key === selectedProjectKey);
  const scopedProjectMembers =
    selectedProject?.members
      .map((member) => member.project)
      .filter((project) =>
        selectedTargets.some((target) => target.environmentId === project.environmentId),
      ) ?? [];
  // Keep the collision-disambiguated group label when showing the full project group.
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

  const overflowTabs =
    Platform.OS === "android" && layout.usesSplitView
      ? []
      : overflowNavigationTabs(order, hiddenTabs);
  const overflowRows: SettingsListRow[] = overflowTabs.map((tab) => ({
    id: tab,
    icon: NAVIGATION_TAB_ICONS[tab],
    label: m(WORKSPACE_TAB_LABELS[tab]),
    onPress: () => selectTab(tab),
  }));

  const page = (
    target: SettingsPageTarget,
    icon: SettingsListRow["icon"],
    label: string,
    extra?: Pick<SettingsListRow, "disabled" | "value">,
  ): SettingsListRow => ({ id: target, icon, label, target, ...extra });

  const serverPage = (target: SettingsPageTarget, icon: SettingsListRow["icon"], label: string) =>
    page(target, icon, label, { disabled: noServerTargets });

  return [
    ...(overflowRows.length > 0 ? [{ rows: overflowRows }] : []),
    ...(unifiedConnect
      ? options?.includeConnectRow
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
        // bottega: Keep mobile Settings -> Tools hidden until product decision.
        ...(!isHidden("mobile-tools-settings") &&
        selectedTargets.some((target) => hasToolsSettings(target.serverConfig.settings))
          ? [serverPage("SettingsTools", "wrench.and.screwdriver", gt`Tools`)]
          : []),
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
        // bottega: Linked environments graduated out of Labs into Connect; show Labs only when a Labs toggle is visible.
        ...(!isHidden("thread-groups") ||
        !isHidden("worktrees") ||
        !isHidden("background-compaction")
          ? [page("SettingsLabs", "flask", gt`Labs`)]
          : []),
        page("SettingsAbout", "info.circle", gt`About`),
        page("SettingsArchive", "archivebox", gt`Archive`),
      ],
    },
  ];
}

export function useWorkspaceSettingsSearchSections(): ReadonlyArray<
  SettingsSearchSection<SettingsSearchResultItem>
> {
  const navigation = useNavigation();
  const cloudConfigured = hasCloudPublicConfig();
  const sections = useSettingsIndexSections({
    includeConnectRow: true,
    account: cloudConfigured
      ? {
          value: "",
          disabled: false,
          onPress: openAccount,
        }
      : undefined,
  });

  return sections.map((section) => ({
    ...(section.title !== undefined ? { title: section.title } : {}),
    rows: section.rows.map((row): SettingsSearchResultItem => {
      const target = row.target;
      const onPress =
        target !== undefined ? () => openSettings(navigation, target) : (row.onPress ?? (() => {}));
      return {
        key: `setting:${row.id}`,
        id: row.id,
        icon: row.icon,
        label: row.label,
        ...(row.value && row.valuePosition !== "below" ? { value: row.value } : {}),
        ...(row.disabled !== undefined ? { disabled: row.disabled } : {}),
        onPress,
      };
    }),
  }));
}

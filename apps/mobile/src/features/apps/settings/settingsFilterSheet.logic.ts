/**
 * [INPUT]: Settings environment filter targets, selected environment ids, selectable project groups, and platform flags.
 * [OUTPUT]: Pure projection for the Settings filter sheet sections, active filter count badge, and header button icon.
 * [POS]: Aligns the Settings header filter trigger and bottom sheet with Home's ThreadFilterSheet across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectGroup } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";

import type { SettingsTarget } from "../../settings/settings-environment-filter";
import { workspaceListFilterIcon } from "../../layout/workspace/WorkspaceListHeader.types";
import { threadFilterBadgeValue } from "../workspace/threadFilterSheet.logic";

export interface SettingsFilterEnvironmentRow {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly kind: EnvironmentMachineKind;
  readonly selected: boolean;
}

export interface SettingsFilterProjectRow {
  readonly key: string;
  readonly title: string;
  readonly group: ProjectGroup;
  readonly archived: boolean;
  readonly selected: boolean;
}

export interface SettingsFilterState {
  readonly environments: ReadonlyArray<SettingsFilterEnvironmentRow>;
  readonly allEnvironmentsSelected: boolean;
  readonly showEnvironmentSection: boolean;
  readonly projects: ReadonlyArray<SettingsFilterProjectRow>;
  readonly selectedProjectKey: string | null;
  readonly activeCount: number;
  readonly badge: string | undefined;
  readonly hasChoices: boolean;
}

export function settingsFilterButtonIcon(input: {
  readonly platform: string;
  readonly nativeLiquidGlassSupported: boolean;
  readonly activeCount: number;
}): "line.3.horizontal.decrease" | "line.3.horizontal.decrease.circle.fill" {
  // Match Home's ThreadHomeChrome on Android and WorkspaceToolbar on iOS.
  if (input.platform === "ios" && !input.nativeLiquidGlassSupported) {
    return workspaceListFilterIcon(input.activeCount > 0);
  }
  return "line.3.horizontal.decrease";
}

export function buildSettingsFilterState(input: {
  readonly availableTargets: ReadonlyArray<SettingsTarget>;
  readonly selectedIds: ReadonlySet<EnvironmentId> | null;
  readonly selectableProjectGroups: ReadonlyArray<ProjectGroup>;
  readonly selectedProjectKey: string | null;
}): SettingsFilterState {
  const environments: SettingsFilterEnvironmentRow[] = input.availableTargets.map((target) => ({
    environmentId: target.environmentId,
    label: target.label,
    kind: resolveEnvironmentMachineKind(target.serverConfig),
    selected: input.selectedIds === null || input.selectedIds.has(target.environmentId),
  }));

  const projects: SettingsFilterProjectRow[] = input.selectableProjectGroups.map((group) => ({
    key: group.key,
    title: group.label,
    group,
    archived: group.archived,
    selected: input.selectedProjectKey === group.key,
  }));

  const allEnvironmentsSelected = input.selectedIds === null;
  const activeCount =
    (allEnvironmentsSelected ? 0 : 1) + (input.selectedProjectKey !== null ? 1 : 0);
  const showEnvironmentSection = environments.length > 1 || !allEnvironmentsSelected;

  return {
    environments,
    allEnvironmentsSelected,
    showEnvironmentSection,
    projects,
    selectedProjectKey: input.selectedProjectKey,
    activeCount,
    badge: threadFilterBadgeValue(activeCount),
    hasChoices: environments.length > 1 || projects.length > 0 || activeCount > 0,
  };
}

/**
 * [INPUT]: Global project filter key, local inspected project key, and selectable project groups.
 * [OUTPUT]: Pure resolution and subtitle formatting helpers for the mobile Projects Settings list.
 * [POS]: Backs SettingsProjectListSection and SettingsProjectOverviewRouteScreen drill-down state.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectGroup } from "@t3tools/client-runtime/state/project-grouping";

export interface ProjectListTargetSummary {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export function resolveEffectiveProjectKey(options: {
  readonly globalProjectKey: string | null;
  readonly inspectedProjectKey: string | null;
  readonly availableProjectKeys: ReadonlySet<string>;
}): string | null {
  if (options.globalProjectKey !== null) {
    return options.globalProjectKey;
  }
  if (
    options.inspectedProjectKey !== null &&
    options.availableProjectKeys.has(options.inspectedProjectKey)
  ) {
    return options.inspectedProjectKey;
  }
  return null;
}

export function formatProjectListSubtitle(options: {
  readonly group: ProjectGroup;
  readonly selectedTargets: ReadonlyArray<ProjectListTargetSummary>;
}): string {
  const labelByEnv = new Map(
    options.selectedTargets.map((target) => [target.environmentId, target.label]),
  );
  const matchingMembers = options.group.members.filter((member) =>
    labelByEnv.has(member.project.environmentId),
  );
  const members = matchingMembers.length > 0 ? matchingMembers : options.group.members;
  const machineNames: string[] = [];
  for (const member of members) {
    const label = labelByEnv.get(member.project.environmentId);
    if (label && !machineNames.includes(label)) {
      machineNames.push(label);
    }
  }
  const workspaceRoot = members[0]?.project.workspaceRoot ?? "";
  return [machineNames.join(", "), workspaceRoot].filter(Boolean).join(" · ");
}

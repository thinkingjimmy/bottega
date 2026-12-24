/**
 * [INPUT]: Settings environment filter targets, project groups, and active selection states.
 * [OUTPUT]: Unit coverage for Settings filter sheet projection, badge counting, and clearing an active scope.
 * [POS]: Guards Settings filter parity with Home's ThreadFilterSheet on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectGroup } from "@t3tools/client-runtime/state/project-grouping";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import type { SettingsTarget } from "../../settings/settings-environment-filter";
import { buildSettingsFilterState } from "./settingsFilterSheet.logic";

function makeTarget(
  id: string,
  label: string,
  machineKind: "laptop" | "desktop" = "laptop",
): SettingsTarget {
  return {
    environmentId: EnvironmentId.make(id),
    label,
    displayUrl: null,
    connection: { phase: "connected" },
    serverConfig: {
      environment: {
        platform: { machine: machineKind },
      },
    },
  } as unknown as SettingsTarget;
}

function makeProjectGroup(
  key: string,
  label: string,
  environmentId: EnvironmentId,
  archived = false,
): ProjectGroup {
  return {
    key,
    label,
    archived,
    pinned: false,
    members: [
      {
        project: {
          environmentId,
          id: ProjectId.make(key),
          title: label,
          workspaceRoot: `/workspaces/${key}`,
        },
      },
    ],
  } as unknown as ProjectGroup;
}

describe("buildSettingsFilterState", () => {
  const mbp = makeTarget("env-mbp", "MacBook Pro", "laptop");
  const studio = makeTarget("env-studio", "Mac Studio", "desktop");
  const bottega = makeProjectGroup("bottega", "bottega", mbp.environmentId);
  const archive = makeProjectGroup("legacy", "legacy", mbp.environmentId, true);

  it("hides the environment section for a single connected environment while keeping projects selectable", () => {
    const state = buildSettingsFilterState({
      availableTargets: [mbp],
      selectedIds: null,
      selectableProjectGroups: [bottega],
      selectedProjectKey: null,
    });

    expect(state.showEnvironmentSection).toBe(false);
    expect(state.allEnvironmentsSelected).toBe(true);
    expect(state.activeCount).toBe(0);
    expect(state.badge).toBeUndefined();
    expect(state.hasChoices).toBe(true);
    expect(state.projects.map((row) => [row.key, row.title, row.selected])).toEqual([
      ["bottega", "bottega", false],
    ]);
  });

  it("counts active environment and project filters and marks multi-select checkmarks accurately", () => {
    const state = buildSettingsFilterState({
      availableTargets: [mbp, studio],
      selectedIds: new Set([mbp.environmentId]),
      selectableProjectGroups: [bottega, archive],
      selectedProjectKey: "legacy",
    });

    expect(state.showEnvironmentSection).toBe(true);
    expect(state.allEnvironmentsSelected).toBe(false);
    expect(state.environments.map((row) => [row.label, row.kind, row.selected])).toEqual([
      ["MacBook Pro", "laptop", true],
      ["Mac Studio", "desktop", false],
    ]);
    expect(state.projects.map((row) => [row.title, row.archived, row.selected])).toEqual([
      ["bottega", false, false],
      ["legacy", true, true],
    ]);
    expect(state.activeCount).toBe(2);
    expect(state.badge).toBe("2");
    expect(state.hasChoices).toBe(true);
  });

  it("hides choices when only one environment and no projects exist, unless a filter is still active", () => {
    const empty = buildSettingsFilterState({
      availableTargets: [mbp],
      selectedIds: null,
      selectableProjectGroups: [],
      selectedProjectKey: null,
    });
    expect(empty.hasChoices).toBe(false);

    const activeResettable = buildSettingsFilterState({
      availableTargets: [mbp],
      selectedIds: new Set(),
      selectableProjectGroups: [],
      selectedProjectKey: null,
    });
    expect(activeResettable.showEnvironmentSection).toBe(true);
    expect(activeResettable.activeCount).toBe(1);
    expect(activeResettable.badge).toBe("1");
    expect(activeResettable.hasChoices).toBe(true);
  });
});

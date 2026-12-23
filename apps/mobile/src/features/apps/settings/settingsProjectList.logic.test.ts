/**
 * [INPUT]: Global filter keys, local inspected project keys, and multi-environment project groups.
 * [OUTPUT]: Unit tests for project drill-down resolution and subtitle formatting.
 * [POS]: Verifies SettingsProjectOverviewRouteScreen list-to-detail state transitions.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectGroup } from "@t3tools/client-runtime/state/project-grouping";
import { describe, expect, it } from "vite-plus/test";

import { formatProjectListSubtitle, resolveEffectiveProjectKey } from "./settingsProjectList.logic";

const ENV_MACBOOK = "env-macbook" as EnvironmentId;
const ENV_STUDIO = "env-studio" as EnvironmentId;

function makeProjectGroup(): ProjectGroup {
  const makeMember = (environmentId: EnvironmentId, id: string, workspaceRoot: string) => ({
    key: `${environmentId}:${id}`,
    project: {
      id: id as ProjectId,
      environmentId,
      title: "bottega",
      workspaceRoot,
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  });
  return {
    key: "repo:bottega",
    label: "bottega",
    pinned: false,
    archived: false,
    members: [
      makeMember(ENV_MACBOOK, "p1", "/workspace/bottega"),
      makeMember(ENV_STUDIO, "p2", "/repos/bottega"),
    ],
  } as unknown as ProjectGroup;
}

describe("settingsProjectList.logic", () => {
  it("prioritizes global project filter over local inspected key and clears unavailable inspected keys", () => {
    const available = new Set(["repo:bottega", "repo:rocket"]);

    expect(
      resolveEffectiveProjectKey({
        globalProjectKey: "repo:rocket",
        inspectedProjectKey: "repo:bottega",
        availableProjectKeys: available,
      }),
    ).toBe("repo:rocket");

    expect(
      resolveEffectiveProjectKey({
        globalProjectKey: null,
        inspectedProjectKey: "repo:bottega",
        availableProjectKeys: available,
      }),
    ).toBe("repo:bottega");

    expect(
      resolveEffectiveProjectKey({
        globalProjectKey: null,
        inspectedProjectKey: "repo:deleted",
        availableProjectKeys: available,
      }),
    ).toBeNull();
  });

  it("formats selected environment labels with the representative workspace path", () => {
    const group = makeProjectGroup();

    expect(
      formatProjectListSubtitle({
        group,
        selectedTargets: [
          { environmentId: ENV_MACBOOK, label: "MacBook Pro" },
          { environmentId: ENV_STUDIO, label: "Mac Studio" },
        ],
      }),
    ).toBe("MacBook Pro, Mac Studio · /workspace/bottega");

    expect(
      formatProjectListSubtitle({
        group,
        selectedTargets: [{ environmentId: ENV_STUDIO, label: "Mac Studio" }],
      }),
    ).toBe("Mac Studio · /repos/bottega");
  });
});

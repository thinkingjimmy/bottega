import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { buildHomeProjectScopes } from "./homeThreadList";
// bottega: Project pickers must reflect the sort setting used on Home.
import { homeProjectGroupOrder } from "@t3tools/client-runtime/state/home-project-scopes";
import {
  isMoveThreadTarget,
  sortProjectsByGroupOrder,
} from "@t3tools/client-runtime/state/project-grouping";
import { makeThreadShellFixture } from "../../test-fixtures";
// bottega: The home list and sidebar share the same computer subtitle.
import { threadRowEnvironmentLabel } from "../apps/workspace/threadRowEnvironmentLabel";
import { buildThreadListItems } from "../threads/threadList";

it("identifies a thread's computer on iOS even with a single saved environment", () => {
  const laptop = EnvironmentId.make("laptop");
  const desktop = EnvironmentId.make("desktop");
  const connections = { [laptop]: { environmentLabel: "Laptop" } };
  expect(threadRowEnvironmentLabel("ios", connections, laptop)).toBe("Laptop");
  expect(threadRowEnvironmentLabel("ios", connections, desktop)).toBeNull();
  expect(threadRowEnvironmentLabel("android", connections, laptop)).toBeNull();
  // bottega: A template can request the only saved computer explicitly.
  expect(threadRowEnvironmentLabel("android", connections, laptop, true)).toBe("Laptop");
  expect(threadRowEnvironmentLabel("android", new Map([[laptop, "Laptop"]]), laptop, true)).toBe(
    "Laptop",
  );
  const both = { ...connections, [desktop]: { environmentLabel: "Desktop" } };
  expect(threadRowEnvironmentLabel("ios", both, desktop)).toBe("Desktop");
  expect(threadRowEnvironmentLabel("android", both, desktop)).toBe("Desktop");
});

function makeProject(
  input: Partial<EnvironmentProject> & Pick<EnvironmentProject, "environmentId" | "id" | "title">,
): EnvironmentProject {
  return {
    workspaceRoot: `/workspaces/${input.id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...input,
  };
}

function makeThread(
  input: Partial<EnvironmentThreadShell> &
    Pick<EnvironmentThreadShell, "environmentId" | "id" | "projectId" | "title">,
): EnvironmentThreadShell {
  return makeThreadShellFixture({
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    archivedAt: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    ...input,
  });
}

describe("home project scopes", () => {
  // bottega: A recently updated project is not necessarily the newest one.
  it("orders the project picker by creation date when selected in the sidebar", () => {
    const environmentId = EnvironmentId.make("local");
    const active = makeProject({
      environmentId,
      id: ProjectId.make("active"),
      title: "Active",
      updatedAt: "2026-06-03T00:00:00.000Z",
    });
    const recent = makeProject({
      environmentId,
      id: ProjectId.make("recent"),
      title: "Recent",
      createdAt: "2026-06-02T00:00:00.000Z",
      updatedAt: "2026-06-02T00:00:00.000Z",
    });
    const order = homeProjectGroupOrder({
      projects: [active, recent],
      threads: [],
      projectGroupingMode: "separate",
      projectSortOrder: "created_at",
    });
    expect(order[0]?.memberProjectRefs[0]?.projectId).toBe(recent.id);
  });

  // bottega: Mobile ThreadWorkspaceSheet follows pinned-first and recent-activity order.
  it("orders move-thread targets with pinned projects ahead of recently used projects", () => {
    const environmentId = EnvironmentId.make("local");
    const current = makeProject({
      environmentId,
      id: ProjectId.make("current"),
      title: "Current",
      updatedAt: "2026-06-05T00:00:00.000Z",
    });
    const pinnedOlder = makeProject({
      environmentId,
      id: ProjectId.make("pinned-older"),
      title: "Pinned",
      pinnedAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z",
    });
    const recentUnpinned = makeProject({
      environmentId,
      id: ProjectId.make("recent-unpinned"),
      title: "Recent",
      updatedAt: "2026-06-04T00:00:00.000Z",
    });
    const olderUnpinned = makeProject({
      environmentId,
      id: ProjectId.make("older-unpinned"),
      title: "Older",
      updatedAt: "2026-06-02T00:00:00.000Z",
    });
    const scratch = makeProject({
      environmentId,
      id: ProjectId.make("scratch"),
      title: "No project",
      isScratch: true,
    });
    const projects = [current, olderUnpinned, recentUnpinned, pinnedOlder, scratch];
    const order = homeProjectGroupOrder({
      projects,
      threads: [],
      projectGroupingMode: "separate",
      projectSortOrder: "updated_at",
    });
    const targets = sortProjectsByGroupOrder(
      projects.filter(
        (project) =>
          !project.isScratch &&
          isMoveThreadTarget(project, environmentId, {
            projectId: current.id,
            worktreePath: null,
          }),
      ),
      order,
    );
    expect(targets.map((project) => project.id)).toEqual([
      pinnedOlder.id,
      recentUnpinned.id,
      olderUnpinned.id,
    ]);
  });

  it("filters threads across both scratch hosts while retaining the selected environment boundary", () => {
    const localEnvironmentId = EnvironmentId.make("local");
    const remoteEnvironmentId = EnvironmentId.make("remote");
    const projects = [
      makeProject({
        environmentId: localEnvironmentId,
        id: ProjectId.make("scratch-local"),
        title: "No project",
        workspaceRoot: "/local/scratch",
        isScratch: true,
      }),
      makeProject({
        environmentId: remoteEnvironmentId,
        id: ProjectId.make("scratch-remote"),
        title: "No project",
        workspaceRoot: "/remote/scratch",
        isScratch: true,
      }),
      makeProject({
        environmentId: remoteEnvironmentId,
        id: ProjectId.make("ordinary"),
        title: "No project",
      }),
    ];
    const threads = projects.map((project) =>
      makeThread({
        environmentId: project.environmentId,
        projectId: project.id,
        id: ThreadId.make(`thread-${project.id}`),
        title: project.id,
      }),
    );
    const scopes = buildHomeProjectScopes({
      projects,
      environmentId: null,
      projectGroupingMode: "separate",
    });
    expect(scopes).toHaveLength(2);
    const scratchScope = scopes.find((scope) => scope.representative.isScratch)!;
    const filtered = buildThreadListItems({
      threads,
      environmentId: null,
      projectRefs: scratchScope.projectRefs,
      searchQuery: "",
      now: "2026-06-01T00:00:00.000Z",
    });
    expect(filtered.items.map((item) => item.thread.id).sort()).toEqual(
      threads
        .slice(0, 2)
        .map((thread) => thread.id)
        .sort(),
    );
    const remoteScopes = buildHomeProjectScopes({
      projects,
      environmentId: remoteEnvironmentId,
      projectGroupingMode: "separate",
    });
    const remoteScratch = remoteScopes.find((scope) => scope.representative.isScratch)!;
    expect(remoteScratch.key).toBe(scratchScope.key);
    expect(remoteScratch.projectRefs).toEqual([
      { environmentId: remoteEnvironmentId, projectId: projects[1]!.id },
    ]);
    expect(
      buildThreadListItems({
        threads,
        environmentId: remoteEnvironmentId,
        projectRefs: remoteScratch.projectRefs,
        searchQuery: "",
        now: "2026-06-01T00:00:00.000Z",
      }).items.map((item) => item.thread.id),
    ).toEqual([threads[1]!.id]);
  });

  it("does not merge unrelated repositories that share a title", () => {
    const environmentId = EnvironmentId.make("environment-1");
    const projects = ["one", "two"].map((name) =>
      makeProject({
        environmentId,
        id: ProjectId.make(`project-${name}`),
        title: "app",
        repositoryIdentity: {
          canonicalKey: `github.com/example/${name}`,
          locator: {
            source: "git-remote" as const,
            remoteName: "origin",
            remoteUrl: `git@github.com:example/${name}.git`,
          },
        },
      }),
    );

    expect(
      buildHomeProjectScopes({
        projects,
        environmentId: null,
        projectGroupingMode: "repository",
      }),
    ).toHaveLength(2);
  });
});

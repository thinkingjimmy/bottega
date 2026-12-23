import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadShellFixture } from "../../../test-fixtures";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import { buildHomeProjectScopes } from "../../home/homeThreadList";
import {
  buildThreadFilterState,
  nextProjectKeyForEnvironmentChange,
  threadFilterBadgeValue,
} from "./threadFilterSheet.logic";

function makeProject(
  input: Partial<EnvironmentProject> & Pick<EnvironmentProject, "environmentId" | "id" | "title">,
): EnvironmentProject {
  return {
    workspaceRoot: `/workspaces/${input.id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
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
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    archivedAt: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    ...input,
  });
}

describe("buildThreadFilterState", () => {
  const mbp = EnvironmentId.make("env-mbp");
  const studio = EnvironmentId.make("env-studio");
  const repoIdentity = {
    canonicalKey: "github.com/thinkingjimmy/bottega",
    locator: {
      source: "git-remote" as const,
      remoteName: "origin",
      remoteUrl: "git@github.com:thinkingjimmy/bottega.git",
    },
  };
  const projects = [
    makeProject({
      environmentId: mbp,
      id: ProjectId.make("mbp-bottega"),
      title: "bottega",
      repositoryIdentity: repoIdentity,
    }),
    makeProject({
      environmentId: mbp,
      id: ProjectId.make("mbp-docs"),
      title: "docs-site",
    }),
    makeProject({
      environmentId: studio,
      id: ProjectId.make("studio-bottega"),
      title: "bottega",
      repositoryIdentity: repoIdentity,
    }),
  ];
  const environments = [
    {
      environmentId: mbp,
      label: "MacBook Pro",
      connectionState: "connected" as const,
      kind: "laptop" as const,
    },
    {
      environmentId: studio,
      label: "Mac Studio",
      connectionState: "offline" as const,
      kind: "mac-studio" as const,
    },
  ];

  it("counts listed non-archived threads and deduplicated pending tasks across environments and inside the selected environment", () => {
    const threads = [
      makeThread({
        environmentId: mbp,
        projectId: ProjectId.make("mbp-bottega"),
        id: ThreadId.make("t-live"),
        title: "Live",
      }),
      makeThread({
        environmentId: mbp,
        projectId: ProjectId.make("mbp-bottega"),
        id: ThreadId.make("t-archived"),
        title: "Archived",
        archivedAt: "2026-12-02T00:00:00.000Z",
      }),
      makeThread({
        environmentId: mbp,
        projectId: ProjectId.make("mbp-bottega"),
        id: ThreadId.make("t-subagent"),
        title: "Subagent",
        lineage: {
          parentThreadId: ThreadId.make("t-live"),
          relationshipToParent: "subagent",
          rootThreadId: ThreadId.make("t-live"),
        },
      }),
      makeThread({
        environmentId: mbp,
        projectId: ProjectId.make("mbp-docs"),
        id: ThreadId.make("t-docs"),
        title: "Docs",
      }),
      makeThread({
        environmentId: studio,
        projectId: ProjectId.make("studio-bottega"),
        id: ThreadId.make("t-studio"),
        title: "Studio",
      }),
    ];
    const pendingTasks: PendingNewTask[] = [
      {
        kind: "pending",
        key: "pending:duplicate",
        environmentId: mbp,
        projectId: ProjectId.make("mbp-bottega"),
        title: "Duplicate",
        createdAt: "2026-12-02T00:00:00.000Z",
        message: { threadId: ThreadId.make("t-live") },
      } as unknown as PendingNewTask,
      {
        kind: "draft",
        key: "draft:mbp",
        environmentId: mbp,
        projectId: ProjectId.make("mbp-bottega"),
        title: "Draft",
        createdAt: "2026-12-02T00:00:00.000Z",
      } as unknown as PendingNewTask,
    ];

    const scopes = buildHomeProjectScopes({
      projects,
      environmentId: mbp,
      projectGroupingMode: "repository",
    });
    const bottegaKey = scopes.find((scope) => scope.title === "bottega")!.key;
    const state = buildThreadFilterState({
      environments,
      selectedEnvironmentId: mbp,
      onEnvironmentChange: () => {},
      projectScopes: scopes,
      selectedProjectKey: bottegaKey,
      onProjectChange: () => {},
      threads,
      pendingTasks,
    });

    expect(
      state.environments.map((environment) => [
        environment.label,
        environment.connectionState,
        environment.online,
        environment.selected,
      ]),
    ).toEqual([
      ["MacBook Pro", "connected", true, true],
      ["Mac Studio", "offline", false, false],
    ]);
    expect(state.allProjectsCount).toBe(3);
    expect(
      state.projects.map((project) => [project.title, project.count, project.selected]),
    ).toEqual([
      ["bottega", 2, true],
      ["docs-site", 1, false],
    ]);
    expect(state.activeCount).toBe(2);
    expect(threadFilterBadgeValue(state.activeCount)).toBe("2");
    expect(state.hasChoices).toBe(true);
  });

  it("keeps the filter reachable when multiple environments exist without projects or when a filter is active", () => {
    const multiEnvEmpty = buildThreadFilterState({
      environments,
      selectedEnvironmentId: null,
      onEnvironmentChange: () => {},
      projectScopes: [],
      selectedProjectKey: null,
      onProjectChange: () => {},
      threads: [],
      pendingTasks: [],
    });
    expect(multiEnvEmpty.hasChoices).toBe(true);
    expect(multiEnvEmpty.activeCount).toBe(0);
    expect(threadFilterBadgeValue(multiEnvEmpty.activeCount)).toBeUndefined();

    const singleEnvEmpty = buildThreadFilterState({
      environments: [environments[0]!],
      selectedEnvironmentId: null,
      onEnvironmentChange: () => {},
      projectScopes: [],
      selectedProjectKey: null,
      onProjectChange: () => {},
      threads: [],
      pendingTasks: [],
    });
    expect(singleEnvEmpty.hasChoices).toBe(false);
  });

  it("preserves a shared repository project across environments and resets missing ones", () => {
    const mbpScopes = buildHomeProjectScopes({
      projects,
      environmentId: mbp,
      projectGroupingMode: "repository",
    });
    const bottegaKey = mbpScopes.find((scope) => scope.title === "bottega")!.key;
    const docsKey = mbpScopes.find((scope) => scope.title === "docs-site")!.key;

    expect(
      nextProjectKeyForEnvironmentChange({
        projects,
        nextEnvironmentId: studio,
        selectedProjectKey: bottegaKey,
        projectGroupingMode: "repository",
      }),
    ).toBe(bottegaKey);

    expect(
      nextProjectKeyForEnvironmentChange({
        projects,
        nextEnvironmentId: studio,
        selectedProjectKey: docsKey,
        projectGroupingMode: "repository",
      }),
    ).toBeNull();
  });
});

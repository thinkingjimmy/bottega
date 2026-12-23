import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentProject } from "../state/models.ts";
import { buildProjectGroups, type ProjectGroupingSettings } from "../state/projectGrouping.ts";

const localEnv = EnvironmentId.make("local");
const remoteEnv = EnvironmentId.make("remote");

function repoIdentity(
  path: string,
  options: {
    readonly host?: string;
    readonly rootPath?: string;
    readonly originPath?: string;
    readonly originHost?: string;
  } = {},
) {
  const host = options.host ?? "github.com";
  const segments = path.split("/").filter(Boolean);
  const owner = segments[0];
  const name = segments.at(-1);
  const originHost = options.originHost ?? host;
  return {
    canonicalKey: `${host}/${path.toLowerCase()}`,
    locator: {
      source: "git-remote" as const,
      remoteName: options.originPath ? "upstream" : "origin",
      remoteUrl: `https://${host}/${path}.git`,
    },
    provider: SourceControlProviderKind.make("github"),
    ...(options.rootPath ? { rootPath: options.rootPath } : {}),
    displayName: path,
    ...(owner ? { owner } : {}),
    ...(name ? { name } : {}),
    ...(options.originPath
      ? {
          origin: {
            canonicalKey: `${originHost}/${options.originPath.toLowerCase()}`,
            remoteUrl: `https://${originHost}/${options.originPath}.git`,
            displayName: options.originPath,
          },
        }
      : {}),
  };
}

function makeProject(
  id: string,
  workspaceRoot: string,
  overrides: Partial<EnvironmentProject> = {},
): EnvironmentProject {
  return {
    environmentId: localEnv,
    id: ProjectId.make(id),
    title: id,
    workspaceRoot,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

function settings(
  mode: ProjectGroupingSettings["sidebarProjectGroupingMode"] = "repository",
): ProjectGroupingSettings {
  return {
    sidebarProjectGroupingMode: mode,
    sidebarProjectGroupingOverrides: {},
  };
}

describe("Bottega project group labels", () => {
  it("uses short repository names without owner prefixes when group labels do not collide", () => {
    const shareLocal = makeProject("share-local", "/mac/shareyourchoice", {
      title: "shareyourchoice",
      repositoryIdentity: repoIdentity("thinkingjimmy/shareyourchoice", {
        rootPath: "/mac/shareyourchoice",
      }),
    });
    const shareRemote = makeProject("share-remote", "/vps/shareyourchoice", {
      environmentId: remoteEnv,
      title: "shareyourchoice",
      repositoryIdentity: repoIdentity("thinkingjimmy/shareyourchoice", {
        rootPath: "/vps/shareyourchoice",
      }),
    });
    const bottegaFork = makeProject("bottega-local", "/mac/bottega", {
      title: "bottega",
      repositoryIdentity: repoIdentity("pingdotgg/t3code", {
        rootPath: "/mac/bottega",
        originPath: "thinkingjimmy/bottega",
      }),
    });
    const bottegaClone = makeProject("bottega-remote", "/vps/bottega-dev", {
      environmentId: remoteEnv,
      title: "bottega-dev",
      repositoryIdentity: repoIdentity("thinkingjimmy/bottega", {
        rootPath: "/vps/bottega-dev",
      }),
    });
    const gitlabA = makeProject("svc-a", "/mac/svc-a", {
      title: "svc-a",
      repositoryIdentity: repoIdentity("org/team/my-service", { host: "gitlab.com" }),
    });
    const gitlabB = makeProject("svc-b", "/vps/svc-b", {
      environmentId: remoteEnv,
      title: "svc-b",
      repositoryIdentity: repoIdentity("org/team/my-service", { host: "gitlab.com" }),
    });

    const groups = buildProjectGroups({
      projects: [shareLocal, shareRemote, bottegaFork, bottegaClone, gitlabA, gitlabB],
      settings: settings("repository"),
      preferredEnvironmentId: localEnv,
    });

    expect(groups.map((group) => group.label)).toEqual([
      "shareyourchoice",
      "bottega",
      "my-service",
    ]);
  });

  it("keeps subfolder group titles in repository_path mode even when checkouts disagree on casing", () => {
    const localWeb = makeProject("web-local", "/mac/monorepo/apps/web", {
      title: "web",
      repositoryIdentity: repoIdentity("acme/monorepo", { rootPath: "/mac/monorepo" }),
    });
    const remoteWeb = makeProject("web-remote", "/vps/monorepo/apps/web", {
      environmentId: remoteEnv,
      title: "Web",
      repositoryIdentity: repoIdentity("acme/monorepo", { rootPath: "/vps/monorepo" }),
    });

    const groups = buildProjectGroups({
      projects: [localWeb, remoteWeb],
      settings: settings("repository_path"),
      preferredEnvironmentId: localEnv,
    });

    expect(groups.map((group) => group.label)).toEqual(["web"]);
  });

  it("adds owner/repo only when two active groups collide on the same short label", () => {
    const upstream = makeProject("upstream-t3", "/mac/t3code", {
      title: "t3code",
      repositoryIdentity: repoIdentity("pingdotgg/t3code", { rootPath: "/mac/t3code" }),
    });
    const forkLocal = makeProject("fork-local", "/mac/t3code-fork", {
      title: "T3Code",
      repositoryIdentity: repoIdentity("pingdotgg/t3code", {
        rootPath: "/mac/t3code-fork",
        originPath: "thinkingjimmy/t3code",
      }),
    });
    const forkRemote = makeProject("fork-remote", "/vps/t3code", {
      environmentId: remoteEnv,
      title: "t3code",
      repositoryIdentity: repoIdentity("thinkingjimmy/t3code", { rootPath: "/vps/t3code" }),
    });
    const unique = makeProject("unique", "/mac/shareyourchoice", {
      title: "shareyourchoice",
      repositoryIdentity: repoIdentity("thinkingjimmy/shareyourchoice", {
        rootPath: "/mac/shareyourchoice",
      }),
    });

    const groups = buildProjectGroups({
      projects: [upstream, forkLocal, forkRemote, unique],
      settings: settings("repository"),
      preferredEnvironmentId: localEnv,
    });

    expect(groups.map((group) => group.label)).toEqual([
      "pingdotgg/t3code",
      "thinkingjimmy/t3code",
      "shareyourchoice",
    ]);
  });

  it("adds host prefix only for colliding peers that share the same owner/repo on different hosts", () => {
    const githubAcme = makeProject("gh-app", "/mac/gh/app", {
      title: "app",
      repositoryIdentity: repoIdentity("acme/app", { host: "github.com", rootPath: "/mac/gh/app" }),
    });
    const gitlabAcme = makeProject("gl-app", "/mac/gl/app", {
      title: "app",
      repositoryIdentity: repoIdentity("acme/app", { host: "gitlab.com", rootPath: "/mac/gl/app" }),
    });
    const personal = makeProject("me-app", "/mac/me/app", {
      title: "app",
      repositoryIdentity: repoIdentity("thinkingjimmy/app", {
        host: "github.com",
        rootPath: "/mac/me/app",
      }),
    });

    const groups = buildProjectGroups({
      projects: [githubAcme, gitlabAcme, personal],
      settings: settings("repository"),
    });

    expect(groups.map((group) => group.label)).toEqual([
      "github.com/acme/app",
      "gitlab.com/acme/app",
      "thinkingjimmy/app",
    ]);
  });

  it("does not add owner/repo when separate checkouts belong to the same repository", () => {
    const localCopy = makeProject("local-bottega", "/mac/bottega", {
      title: "bottega",
      repositoryIdentity: repoIdentity("thinkingjimmy/bottega", { rootPath: "/mac/bottega" }),
    });
    const remoteCopy = makeProject("remote-bottega", "/vps/bottega", {
      environmentId: remoteEnv,
      title: "bottega",
      repositoryIdentity: repoIdentity("thinkingjimmy/bottega", { rootPath: "/vps/bottega" }),
    });

    const groups = buildProjectGroups({
      projects: [localCopy, remoteCopy],
      settings: settings("separate"),
    });

    expect(groups.map((group) => group.label)).toEqual(["bottega", "bottega"]);
  });

  it("keeps active groups short when only an archived group shares the same name", () => {
    const active = makeProject("active", "/mac/bottega", {
      title: "bottega",
      repositoryIdentity: repoIdentity("thinkingjimmy/bottega", { rootPath: "/mac/bottega" }),
    });
    const archived = makeProject("archived", "/mac/old-bottega", {
      title: "bottega",
      archivedAt: "2026-07-02T00:00:00.000Z",
      repositoryIdentity: repoIdentity("old-org/bottega", { rootPath: "/mac/old-bottega" }),
    });

    const groups = buildProjectGroups({
      projects: [active, archived],
      settings: settings("repository"),
    });

    expect(groups.map((group) => group.label)).toEqual(["bottega", "old-org/bottega"]);
  });

  it("preserves explicit custom titles, non-git folders, and subfolder groups on collision", () => {
    const renamed = makeProject("renamed", "/mac/my-app", {
      title: "app",
      hasCustomTitle: true,
      repositoryIdentity: repoIdentity("thinkingjimmy/app", { rootPath: "/mac/my-app" }),
    });
    const otherApp = makeProject("other-app", "/mac/other-app", {
      title: "app",
      repositoryIdentity: repoIdentity("other/app", { rootPath: "/mac/other-app" }),
    });
    const localFolder = makeProject("local-web", "/mac/web", {
      title: "web",
      repositoryIdentity: null,
    });
    const gitWeb = makeProject("git-web", "/mac/git-web", {
      title: "web",
      repositoryIdentity: repoIdentity("acme/web", { rootPath: "/mac/git-web" }),
    });
    const subfolderWeb = makeProject("sub-web", "/mac/monorepo/apps/web", {
      title: "web",
      repositoryIdentity: repoIdentity("org/monorepo", { rootPath: "/mac/monorepo" }),
    });

    const groups = buildProjectGroups({
      projects: [renamed, otherApp, localFolder, gitWeb, subfolderWeb],
      settings: settings("repository_path"),
    });

    expect(groups.map((group) => group.label)).toEqual([
      "app",
      "other/app",
      "web",
      "acme/web",
      "web",
    ]);
  });
});

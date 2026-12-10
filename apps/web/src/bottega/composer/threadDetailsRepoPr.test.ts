/**
 * [INPUT]: Thread pull request link fixtures, multi-repo candidates, VcsStatusResult, and ThreadDetailsVisibility settings.
 * [OUTPUT]: Unit test coverage for PR-to-repository ownership partitioning, local delta labels, and unified Thread details menu entries.
 * [POS]: Verifies pure PR ownership rules and backward-compatible Appearance setting grouping.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  type ThreadPullRequestLink,
  type VcsStatusResult,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { resolveThreadDetailsVisibility } from "~/components/chat/threadDetailsItems";

import {
  countEnabledThreadDetailsMenuEntries,
  isThreadDetailsMenuEntryEnabled,
  setThreadDetailsMenuEntry,
  THREAD_DETAILS_MENU_ENTRIES,
} from "./threadDetailsMenuEntries";
import {
  formatLocalPrDeltaLabel,
  partitionThreadPullRequests,
  resolvePullRequestReferenceAndProject,
} from "./threadDetailsRepoPr";

function makeProject(
  id: string,
  workspaceRoot: string,
  repository: { readonly host: string; readonly owner: string; readonly name: string },
): EnvironmentProject {
  return {
    environmentId: EnvironmentId.make("env-1"),
    id: ProjectId.make(id),
    title: repository.name,
    workspaceRoot,
    scripts: [],
    repositoryIdentity: {
      provider: "github",
      host: repository.host,
      owner: repository.owner,
      name: repository.name,
      canonicalKey: `${repository.host}/${repository.owner}/${repository.name}`,
    },
  } as unknown as EnvironmentProject;
}

function makeLink(input: {
  readonly repository: string;
  readonly number: number;
  readonly headBranch?: string;
  readonly state?: "open" | "merged" | "closed";
  readonly title?: string;
}): ThreadPullRequestLink {
  return {
    host: "github.com",
    repository: input.repository,
    number: input.number,
    url: `https://github.com/${input.repository}/pull/${input.number}`,
    source: "manual",
    linkedAt: "2026-12-10T00:00:00.000Z",
    snapshot:
      input.headBranch !== undefined
        ? {
            title: input.title ?? `PR #${input.number}`,
            state: input.state ?? "open",
            isDraft: false,
            headBranch: input.headBranch,
            baseBranch: "main",
            updatedAt: "2026-12-10T00:00:00.000Z",
            syncedAt: "2026-12-10T00:00:00.000Z",
          }
        : null,
    stack: null,
  };
}

describe("partitionThreadPullRequests", () => {
  it("separates current-branch PR, same-repo other-branch PRs, and unmatched external PRs", () => {
    const bottegaProject = makeProject("p-bottega", "/work/bottega", {
      host: "github.com",
      owner: "org",
      name: "bottega",
    });
    const docsProject = makeProject("p-docs", "/work/docs", {
      host: "github.com",
      owner: "org",
      name: "docs",
    });

    const currentPr = makeLink({
      repository: "org/bottega",
      number: 124,
      headBranch: "fix/panel",
      state: "open",
    });
    const otherBranchPr = makeLink({
      repository: "org/bottega",
      number: 118,
      headBranch: "feat/old",
      state: "open",
    });
    const secondaryRepoPr = makeLink({
      repository: "org/docs",
      number: 9,
      headBranch: "docs/update",
      state: "open",
    });
    const externalPr = makeLink({
      repository: "other/external",
      number: 500,
      headBranch: "main",
      state: "open",
    });

    const partition = partitionThreadPullRequests({
      threadLinks: [currentPr, otherBranchPr, secondaryRepoPr, externalPr],
      repositories: [
        {
          key: "/work/bottega",
          cwd: "/work/bottega",
          project: bottegaProject,
          branch: "fix/panel",
          statusPr: null,
        },
        {
          key: "/work/docs",
          cwd: "/work/docs",
          project: docsProject,
          branch: "docs/update",
          statusPr: null,
        },
      ],
    });

    const bottegaPartition = partition.byRepoKey.get("/work/bottega");
    expect(bottegaPartition?.currentBranchPr?.number).toBe(124);
    expect(bottegaPartition?.otherBranchLinks.map((link) => link.number)).toEqual([118]);

    const docsPartition = partition.byRepoKey.get("/work/docs");
    expect(docsPartition?.currentBranchPr?.number).toBe(9);
    expect(docsPartition?.otherBranchLinks).toEqual([]);

    expect(partition.unmatchedLinks.map((link) => link.number)).toEqual([500]);
    expect(partition.ownedLinkKeys.size).toBe(3);
  });

  it("matches statusPr even when the repository has no Bottega project yet and suppresses dismissed branch PRs", () => {
    const link = makeLink({ repository: "org/bottega", number: 42, headBranch: "feat/x" });
    const statusPr = {
      number: 42,
      title: "Status PR",
      url: link.url,
      baseRef: "main",
      headRef: "feat/x",
      state: "open" as const,
    };
    const matched = partitionThreadPullRequests({
      threadLinks: [link],
      repositories: [
        {
          key: "/work/bottega",
          cwd: "/work/bottega",
          project: null,
          branch: "feat/x",
          statusPr,
        },
      ],
    });

    expect(matched.byRepoKey.get("/work/bottega")?.currentBranchPr?.number).toBe(42);
    expect(matched.unmatchedLinks).toEqual([]);
    expect(matched.ownedLinkKeys.size).toBe(1);

    const dismissed = partitionThreadPullRequests({
      threadLinks: [{ ...link, source: "stack-dismissed" }],
      repositories: [
        {
          key: "/work/bottega",
          cwd: "/work/bottega",
          project: null,
          branch: "feat/x",
          statusPr,
        },
      ],
    });
    expect(dismissed.byRepoKey.get("/work/bottega")?.currentBranchPr).toBeNull();
  });
  it("prioritizes exact statusPr URL matches across repos and honors terminal saved-link state over stale open status", () => {
    const sharedProject = makeProject("p-bottega", "/work/bottega", {
      host: "github.com",
      owner: "org",
      name: "bottega",
    });
    const mergedLink = makeLink({
      repository: "org/bottega",
      number: 99,
      headBranch: "feat/tracked",
      state: "merged",
    });

    const partition = partitionThreadPullRequests({
      threadLinks: [mergedLink],
      repositories: [
        {
          key: "/work/bottega",
          cwd: "/work/bottega",
          project: sharedProject,
          branch: "main",
          statusPr: null,
        },
        {
          key: "/work/bottega-tracked",
          cwd: "/work/bottega-tracked",
          project: null,
          branch: "feat/tracked",
          statusPr: {
            number: 99,
            title: "Tracked PR",
            url: mergedLink.url,
            baseRef: "main",
            headRef: "feat/tracked",
            state: "open",
          },
        },
      ],
    });

    // Earlier repo must not steal the link from the tracked repo with an exact statusPr match.
    expect(partition.byRepoKey.get("/work/bottega")?.otherBranchLinks).toEqual([]);
    const tracked = partition.byRepoKey.get("/work/bottega-tracked");
    expect(tracked?.currentBranchPr?.link).toEqual(mergedLink);
    expect(tracked?.currentBranchPr?.state).toBe("merged");
    expect(partition.unmatchedLinks).toEqual([]);
  });
});

describe("resolvePullRequestReferenceAndProject", () => {
  it("targets the PR URL's upstream repository on a fork checkout and lends a same-host project for tracked folders", () => {
    const forkProject = makeProject("p-fork", "/work/fork", {
      host: "github.com",
      owner: "my-fork",
      name: "bottega",
    });

    const forkResolution = resolvePullRequestReferenceAndProject({
      url: "https://github.com/upstream/bottega/pull/123",
      number: 123,
      project: forkProject,
      environmentProjects: [forkProject],
    });
    expect(forkResolution.reference).toEqual({
      host: "github.com",
      repository: "upstream/bottega",
      number: 123,
      projectId: ProjectId.make("p-fork"),
    });

    const trackedResolution = resolvePullRequestReferenceAndProject({
      url: "https://github.com/org/docs/pull/9",
      number: 9,
      project: null,
      fallbackProject: forkProject,
      environmentProjects: [forkProject],
    });
    expect(trackedResolution.reference).toEqual({
      host: "github.com",
      repository: "org/docs",
      number: 9,
      projectId: ProjectId.make("p-fork"),
    });
  });
});

describe("formatLocalPrDeltaLabel", () => {
  const baseStatus: VcsStatusResult = {
    isRepo: true,
    hasPrimaryRemote: true,
    isDefaultRef: false,
    refName: "feat/x",
    hasWorkingTreeChanges: false,
    workingTree: { files: [], insertions: 0, deletions: 0 },
    hasUpstream: true,
    aheadCount: 0,
    behindCount: 0,
    aheadOfDefaultCount: 0,
    pr: null,
  };

  it("formats uncommitted diff counts, zero-line uncommitted changes, and commits ahead", () => {
    expect(formatLocalPrDeltaLabel(baseStatus)).toBeNull();
    expect(
      formatLocalPrDeltaLabel({
        ...baseStatus,
        hasWorkingTreeChanges: true,
        workingTree: { files: [], insertions: 14, deletions: 3 },
      }),
    ).toBe("Uncommitted +14 -3");
    expect(
      formatLocalPrDeltaLabel({
        ...baseStatus,
        hasWorkingTreeChanges: true,
        workingTree: { files: [], insertions: 0, deletions: 0 },
      }),
    ).toBe("Uncommitted changes");
    expect(formatLocalPrDeltaLabel({ ...baseStatus, aheadCount: 1 })).toBe("1 commit to push");
    expect(formatLocalPrDeltaLabel({ ...baseStatus, aheadCount: 3 })).toBe("3 commits to push");
  });
});

describe("threadDetailsMenuEntries", () => {
  it("groups branch, gitActions, changes, and repositories into one Code and pull requests entry without changing stored IDs", () => {
    const codeEntry = THREAD_DETAILS_MENU_ENTRIES.find((entry) => entry.key === "code");
    expect(codeEntry?.itemIds).toEqual(["branch", "gitActions", "changes", "repositories"]);
    expect(THREAD_DETAILS_MENU_ENTRIES.some((entry) => entry.key === "gitActions")).toBe(false);
    expect(THREAD_DETAILS_MENU_ENTRIES.some((entry) => entry.key === "changes")).toBe(false);
    expect(THREAD_DETAILS_MENU_ENTRIES.some((entry) => entry.key === "repositories")).toBe(false);

    const defaults = { threadDetailsItems: {}, threadDetailsUsageEnabled: false };
    const defaultVisibility = resolveThreadDetailsVisibility(defaults);
    expect(countEnabledThreadDetailsMenuEntries(defaultVisibility)).toEqual({
      enabled: 8,
      total: 12,
    });
    expect(isThreadDetailsMenuEntryEnabled(codeEntry!, defaultVisibility)).toBe(true);

    const turnedOff = setThreadDetailsMenuEntry(defaults, codeEntry!, false);
    expect(turnedOff).toEqual({ branch: false, gitActions: false, changes: false });
    const offVisibility = resolveThreadDetailsVisibility({
      threadDetailsItems: turnedOff,
      threadDetailsUsageEnabled: false,
    });
    expect(offVisibility.repositories).toBe(false);
    expect(isThreadDetailsMenuEntryEnabled(codeEntry!, offVisibility)).toBe(false);
    expect(countEnabledThreadDetailsMenuEntries(offVisibility)).toEqual({
      enabled: 7,
      total: 12,
    });

    const turnedBackOn = setThreadDetailsMenuEntry(
      { threadDetailsItems: turnedOff, threadDetailsUsageEnabled: false },
      codeEntry!,
      true,
    );
    expect(turnedBackOn).toEqual({});
  });
});

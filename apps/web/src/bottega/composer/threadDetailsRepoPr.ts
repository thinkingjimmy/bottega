/**
 * [INPUT]: Thread pull request links, visible repositories, projects, and repository VcsStatusResult.
 * [OUTPUT]: Strict repo/branch PR ownership partitioning and concise local delta formatting for open PRs.
 * [POS]: Pure PR-to-repository matching logic shared by ThreadDetailsCodeSection and ThreadDetailsLinkedSections.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  findProjectForChangeRequest,
  findProjectOnChangeRequestHost,
} from "@t3tools/client-runtime/change-request-links";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  isThreadPullRequestDismissed,
  pullRequestListLines,
  resolveThreadPullRequestChains,
  threadPullRequestKeyOf,
} from "@t3tools/client-runtime/thread-pull-requests";
import type {
  ProjectId,
  PullRequestRef,
  ThreadPullRequestLink,
  VcsStatusResult,
} from "@t3tools/contracts";
import { msg, part, plural } from "gt-react";

import { m, type MessageResolver } from "~/i18n/messages";

export interface RepoPullRequestCandidate {
  readonly key: string;
  readonly cwd: string;
  readonly project: EnvironmentProject | null;
  readonly branch: string | null;
  readonly statusPr: VcsStatusResult["pr"] | null;
}

export interface MatchedCurrentBranchPr {
  readonly number: number;
  readonly url: string;
  readonly state: "open" | "merged" | "closed";
  readonly title: string | null;
  readonly link: ThreadPullRequestLink | null;
  readonly statusPr: VcsStatusResult["pr"] | null;
  readonly project: EnvironmentProject | null;
}

export interface RepoPullRequestPartition {
  readonly currentBranchPr: MatchedCurrentBranchPr | null;
  readonly otherBranchLinks: ReadonlyArray<ThreadPullRequestLink>;
}

export interface ThreadPullRequestPartition {
  readonly byRepoKey: ReadonlyMap<string, RepoPullRequestPartition>;
  /** Keys of links owned by any displayed repository block (excluded from standalone Pull Requests). */
  readonly ownedLinkKeys: ReadonlySet<string>;
  /** Links that do not belong to any displayed local repository (shown in standalone Pull Requests). */
  readonly unmatchedLinks: ReadonlyArray<ThreadPullRequestLink>;
}

function linkMatchesRepoProject(
  link: ThreadPullRequestLink,
  repo: RepoPullRequestCandidate,
): boolean {
  if (repo.project === null) return false;
  const parsed = sourceControlClients.parseChangeRequestUrl(link.url)?.link;
  if (parsed === undefined) return false;
  return findProjectForChangeRequest([repo.project], parsed) !== undefined;
}

function linkStateOf(link: ThreadPullRequestLink): "open" | "merged" | "closed" {
  const state = link.snapshot?.state;
  if (state === "merged" || state === "closed") return state;
  return "open";
}

/**
 * Assigns each thread PR link to at most one displayed local repository.
 * Only a PR on the repository's current checked-out branch becomes `currentBranchPr`;
 * same-repository PRs from other branches stay in `otherBranchLinks` below a dashed divider.
 */
export function partitionThreadPullRequests(input: {
  readonly threadLinks: ReadonlyArray<ThreadPullRequestLink>;
  readonly repositories: ReadonlyArray<RepoPullRequestCandidate>;
}): ThreadPullRequestPartition {
  const orderedLinks = pullRequestListLines(resolveThreadPullRequestChains(input.threadLinks)).map(
    (line) => line.link,
  );
  const ownedLinkKeys = new Set<string>();
  const byRepoKey = new Map<string, RepoPullRequestPartition>();

  const activeStatusPrByRepo = input.repositories.map((repo) =>
    repo.statusPr && !isThreadPullRequestDismissed(input.threadLinks, repo.statusPr.url)
      ? repo.statusPr
      : null,
  );

  // Pass 1: Give exact statusPr URL matches priority across all repositories so an earlier
  // repository with a matching project identity cannot steal a tracked repository's active PR link.
  const exactLinkByRepoIndex = new Map<number, ThreadPullRequestLink>();
  input.repositories.forEach((_repo, index) => {
    const activeStatusPr = activeStatusPrByRepo[index] ?? null;
    if (activeStatusPr === null) return;
    const exactLink = orderedLinks.find((link) => {
      const key = threadPullRequestKeyOf(link);
      return (
        !ownedLinkKeys.has(key) &&
        sourceControlClients.isSameChangeRequest(link.url, activeStatusPr.url)
      );
    });
    if (exactLink !== undefined) {
      ownedLinkKeys.add(threadPullRequestKeyOf(exactLink));
      exactLinkByRepoIndex.set(index, exactLink);
    }
  });

  // Pass 2: Assign remaining links by repository project identity and resolve each repo's partition.
  input.repositories.forEach((repo, index) => {
    const activeStatusPr = activeStatusPrByRepo[index] ?? null;
    const exactStatusLink = exactLinkByRepoIndex.get(index) ?? null;
    const repoLinks: ThreadPullRequestLink[] = exactStatusLink ? [exactStatusLink] : [];
    for (const link of orderedLinks) {
      const key = threadPullRequestKeyOf(link);
      if (ownedLinkKeys.has(key)) continue;
      if (linkMatchesRepoProject(link, repo)) {
        repoLinks.push(link);
        ownedLinkKeys.add(key);
      }
    }

    let currentBranchPr: MatchedCurrentBranchPr | null = null;
    let currentBranchLinkKey: string | null = null;

    if (activeStatusPr) {
      const matchedLink = exactStatusLink;
      currentBranchLinkKey = matchedLink ? threadPullRequestKeyOf(matchedLink) : null;
      const savedLinkState = matchedLink ? linkStateOf(matchedLink) : null;
      const effectiveState =
        activeStatusPr.state === "merged" || activeStatusPr.state === "closed"
          ? activeStatusPr.state
          : savedLinkState === "merged" || savedLinkState === "closed"
            ? savedLinkState
            : activeStatusPr.state;
      currentBranchPr = {
        number: activeStatusPr.number,
        url: activeStatusPr.url,
        state: effectiveState,
        title: activeStatusPr.title || matchedLink?.snapshot?.title || null,
        link: matchedLink,
        statusPr: activeStatusPr,
        project: repo.project,
      };
    } else if (repo.branch !== null) {
      const branchMatches = repoLinks.filter((link) => link.snapshot?.headBranch === repo.branch);
      const chosen =
        branchMatches.find((link) => linkStateOf(link) === "open") ?? branchMatches[0] ?? null;
      if (chosen !== null) {
        currentBranchLinkKey = threadPullRequestKeyOf(chosen);
        currentBranchPr = {
          number: chosen.number,
          url: chosen.url,
          state: linkStateOf(chosen),
          title: chosen.snapshot?.title ?? null,
          link: chosen,
          statusPr: null,
          project: repo.project,
        };
      }
    }

    const otherBranchLinks = repoLinks.filter(
      (link) => threadPullRequestKeyOf(link) !== currentBranchLinkKey,
    );

    byRepoKey.set(repo.key, {
      currentBranchPr,
      otherBranchLinks,
    });
  });

  const unmatchedLinks = orderedLinks.filter(
    (link) => !ownedLinkKeys.has(threadPullRequestKeyOf(link)),
  );

  return { byRepoKey, ownedLinkKeys, unmatchedLinks };
}

/**
 * Summarizes unsynced local work on a branch that already has an open PR,
 * so users immediately see what "Commit & push to #N" or "Push to #N" will send.
 */
export function formatLocalPrDeltaLabel(
  gitStatus: VcsStatusResult | null | undefined,
  resolve: MessageResolver = m,
): string | null {
  if (!gitStatus) return null;
  if (gitStatus.hasWorkingTreeChanges) {
    const insertions = gitStatus.workingTree.insertions;
    const deletions = gitStatus.workingTree.deletions;
    if (insertions > 0 || deletions > 0) {
      return resolve(
        msg`Uncommitted +${{ insertions: formatDiffCount(insertions) }} -${{ deletions: formatDiffCount(deletions) }}`,
      );
    }
    return resolve(msg`Uncommitted changes`);
  }
  if (gitStatus.aheadCount > 0) {
    return resolve(
      msg`${plural(
        { count: gitStatus.aheadCount },
        {
          one: part`${{ count: gitStatus.aheadCount }} commit to push`,
          other: part`${{ count: gitStatus.aheadCount }} commits to push`,
        },
      )}`,
    );
  }
  return null;
}

/**
 * Derives a PullRequestRef from the PR link or URL first so fork checkouts targeting an upstream PR
 * never resolve against the fork project's repository, while borrowing any same-host project for
 * connection context (supporting tracked folders without their own Bottega project).
 */
export function resolvePullRequestReferenceAndProject(input: {
  readonly url: string | null | undefined;
  readonly number: number;
  readonly linkedReference?:
    | Pick<PullRequestRef, "host" | "repository" | "number">
    | null
    | undefined;
  readonly project: EnvironmentProject | null;
  readonly fallbackProject?: EnvironmentProject | null | undefined;
  readonly environmentProjects?: ReadonlyArray<EnvironmentProject> | undefined;
}): {
  readonly reference: PullRequestRef | null;
  readonly project: EnvironmentProject | null;
  readonly linkRef: Pick<PullRequestRef, "host" | "repository" | "number"> | null;
} {
  const orderedProjects: EnvironmentProject[] = [];
  const seenIds = new Set<string>();
  const addProject = (candidate: EnvironmentProject | null | undefined) => {
    if (!candidate || seenIds.has(candidate.id)) return;
    seenIds.add(candidate.id);
    orderedProjects.push(candidate);
  };
  addProject(input.project);
  addProject(input.fallbackProject);
  for (const candidate of input.environmentProjects ?? []) {
    addProject(candidate);
  }

  const parsed = input.url
    ? sourceControlClients.parseChangeRequestUrl(input.url)?.link
    : undefined;
  const linkRef: Pick<PullRequestRef, "host" | "repository" | "number"> | null =
    input.linkedReference
      ? {
          host: input.linkedReference.host,
          repository: input.linkedReference.repository,
          number: input.linkedReference.number,
        }
      : parsed
        ? {
            host: parsed.host,
            repository: parsed.repository,
            number: parsed.number,
          }
        : null;

  const resolvedProject =
    parsed !== undefined
      ? (findProjectOnChangeRequestHost(orderedProjects, parsed) ??
        input.project ??
        input.fallbackProject ??
        null)
      : (input.project ?? input.fallbackProject ?? null);

  if (resolvedProject === null) {
    return { reference: null, project: null, linkRef };
  }

  if (linkRef !== null) {
    return {
      reference: { ...linkRef, projectId: resolvedProject.id as ProjectId },
      project: resolvedProject,
      linkRef,
    };
  }

  const repository = sourceControlClients.repositorySelector(resolvedProject.repositoryIdentity);
  if (repository === null) {
    return { reference: null, project: resolvedProject, linkRef: null };
  }

  return {
    reference: {
      projectId: resolvedProject.id as ProjectId,
      repository,
      number: input.number,
    },
    project: resolvedProject,
    linkRef: null,
  };
}

/** Resolves the best EnvironmentProject matching a repository folder on the same environment. */
export function findProjectForRepoFolder(
  projects: ReadonlyArray<EnvironmentProject>,
  primaryProject: EnvironmentProject | null,
  cwd: string,
  repositoryKey: string,
): EnvironmentProject | null {
  if (
    primaryProject !== null &&
    (primaryProject.workspaceRoot === cwd || primaryProject.workspaceRoot === repositoryKey)
  ) {
    return primaryProject;
  }
  return (
    projects.find(
      (candidate) => candidate.workspaceRoot === cwd || candidate.workspaceRoot === repositoryKey,
    ) ?? null
  );
}

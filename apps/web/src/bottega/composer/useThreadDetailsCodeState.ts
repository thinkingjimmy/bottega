/**
 * [INPUT]: Thread/project/worktree context, task folder, and visibility flags from ThreadDetailsPanel.
 * [OUTPUT]: Unified repository list, primary status, secondary PR status summary, and strict PR ownership partition.
 * [POS]: Single source of truth connecting ThreadDetailsCodeSection and ThreadDetailsLinkedSections.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import {
  threadChangedRepositories,
  threadRepositorySections,
  type ThreadRepositorySections as RepositorySections,
} from "@t3tools/client-runtime/state/thread-repositories";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import type { TaskFolder } from "@t3tools/contracts/workspaceFolders";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { fileBasename } from "@t3tools/shared/path";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useState } from "react";

import { useProjects, useQuietThreadProjection, useQuietThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { vcsEnvironment } from "~/state/vcs";
import { useThreadRepositoryPins } from "~/threadRepositoryPinsStore";

import {
  findProjectForRepoFolder,
  partitionThreadPullRequests,
  type RepoPullRequestCandidate,
  type ThreadPullRequestPartition,
} from "./threadDetailsRepoPr";

interface SecondaryRepoPrSnapshot {
  readonly refName: string | null;
  readonly pr: VcsStatusResult["pr"];
}

const EMPTY_SECONDARY_PR_SNAPSHOTS: ReadonlyArray<SecondaryRepoPrSnapshot | null> = [];
const EMPTY_SECONDARY_PR_ATOM = Atom.make(EMPTY_SECONDARY_PR_SNAPSHOTS);

/**
 * Reads local-only status (which also receives remote PR updates from any open subscription) for
 * visible secondary repositories so PR ownership partitioning stays authoritative even for tracked
 * folders that do not have their own Bottega project.
 */
const secondaryRepoPrStatusAtom = Atom.family((key: string) =>
  Atom.make((get) => {
    const [environmentId, cwds] = JSON.parse(key) as [EnvironmentId, ReadonlyArray<string>];
    return cwds.map((cwd): SecondaryRepoPrSnapshot | null => {
      const result = get(
        vcsEnvironment.status({
          environmentId,
          input: { cwd, includeRemote: false },
        }),
      );
      const data = AsyncResult.getOrElse(result, () => null);
      return data === null ? null : { refName: data.refName, pr: data.pr };
    });
  }).pipe(Atom.withEquality(Equal.equals)),
);

export interface ThreadDetailsCodeState {
  readonly hasPrimaryRepo: boolean;
  readonly primaryRepoName: string;
  readonly primaryStatus: VcsStatusResult | null;
  readonly secondarySections: RepositorySections;
  readonly totalRepoCount: number;
  readonly isMultiRepo: boolean;
  readonly showAll: boolean;
  readonly setShowAll: (next: boolean | ((current: boolean) => boolean)) => void;
  readonly prPartition: ThreadPullRequestPartition;
  readonly environmentProjects: ReadonlyArray<EnvironmentProject>;
  readonly threadLinks: ReadonlyArray<ThreadPullRequestLink>;
  readonly refreshPrimaryStatus: () => void;
}

export function useThreadDetailsCodeState(input: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly project: EnvironmentProject | null;
  readonly activeProjectName: string | undefined;
  readonly isServerThread: boolean;
  readonly gitCwd: string | null;
  readonly offersGit: boolean;
  readonly folderIsRepo: boolean;
  readonly taskFolder: TaskFolder | null;
  readonly reachesTracked: boolean;
  readonly includeRepositories: boolean;
  readonly activeBranch: string | null;
}): ThreadDetailsCodeState {
  const [showAll, setShowAll] = useState(false);
  const allProjects = useProjects();
  const environmentProjects = allProjects.filter(
    (candidate) => candidate.environmentId === input.environmentId,
  );
  const serverThread = useQuietThreadShell(input.isServerThread ? input.threadRef : null);
  const structure = useQuietThreadProjection(input.isServerThread ? input.threadRef : null);
  const pinned = useThreadRepositoryPins(input.threadRef);

  const hasPrimaryRepo = input.offersGit && input.folderIsRepo && input.gitCwd !== null;
  const primaryRepoName =
    input.activeProjectName?.trim() ||
    input.project?.title?.trim() ||
    (input.gitCwd ? fileBasename(input.gitCwd) : "");

  const primaryStatusQuery = useEnvironmentQuery(
    hasPrimaryRepo && input.gitCwd !== null
      ? vcsEnvironment.status({
          environmentId: input.environmentId,
          input: { cwd: input.gitCwd },
        })
      : null,
  );
  const primaryStatus = primaryStatusQuery.data ?? null;

  const secondarySections: RepositorySections = input.includeRepositories
    ? threadRepositorySections({
        changed: structure === null ? [] : threadChangedRepositories(structure.projection),
        pinned,
        threadCwd: input.gitCwd,
        showAll,
        taskFolder: input.taskFolder,
        reachesTracked: input.reachesTracked,
      })
    : { visible: [], hidden: [] };

  const secondaryCwds = secondarySections.visible.map((section) => section.cwd);
  const secondaryPrSnapshots = useAtomValue(
    secondaryCwds.length === 0
      ? EMPTY_SECONDARY_PR_ATOM
      : secondaryRepoPrStatusAtom(JSON.stringify([input.environmentId, secondaryCwds])),
  );

  const totalRepoCount =
    (hasPrimaryRepo ? 1 : 0) + secondarySections.visible.length + secondarySections.hidden.length;
  const isMultiRepo = totalRepoCount >= 2;

  const threadLinks = isHidden("pull-requests") ? [] : (serverThread?.pullRequests ?? []);

  const candidates: RepoPullRequestCandidate[] = [];
  if (hasPrimaryRepo && input.gitCwd !== null) {
    candidates.push({
      key: input.gitCwd,
      cwd: input.gitCwd,
      project: input.project,
      branch: primaryStatus?.refName ?? input.activeBranch,
      statusPr: primaryStatus?.pr ?? null,
    });
  }
  secondarySections.visible.forEach((section, index) => {
    const snapshot = secondaryPrSnapshots[index] ?? null;
    candidates.push({
      key: section.key,
      cwd: section.cwd,
      project: findProjectForRepoFolder(
        environmentProjects,
        input.project,
        section.cwd,
        section.key,
      ),
      branch: snapshot?.refName ?? null,
      statusPr: snapshot?.pr ?? null,
    });
  });

  const prPartition = partitionThreadPullRequests({
    threadLinks,
    repositories: candidates,
  });

  return {
    hasPrimaryRepo,
    primaryRepoName,
    primaryStatus,
    secondarySections,
    totalRepoCount,
    isMultiRepo,
    showAll,
    setShowAll,
    prPartition,
    environmentProjects,
    threadLinks,
    refreshPrimaryStatus: () => primaryStatusQuery.refresh(),
  };
}

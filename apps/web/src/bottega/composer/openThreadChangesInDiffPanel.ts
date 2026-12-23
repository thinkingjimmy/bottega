/**
 * [INPUT]: Thread, repository, checkout status and branch diff preview.
 * [OUTPUT]: Changes row totals, visibility and the diff panel repository selection.
 * [POS]: Mirrors DiffPanel's repository-switch behavior for ThreadDetailsPanel Changes rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import type { ReviewDiffPreviewSource } from "@t3tools/contracts/review";

import { resolveChangesTotals } from "~/components/GitActionsControl.logic";
import {
  selectThreadBranchBaseRef,
  selectThreadGitRepositoryPath,
  useDiffPanelStore,
} from "~/diffPanelStore";

export function threadChangesComparison(
  status: VcsStatusResult | null,
  localOnly: boolean,
  preview: ReviewDiffPreviewSource | undefined,
  customBaseRef: string | null = null,
) {
  // A local edit can undo the entire branch diff. Keep an explicit comparison selected.
  const workingTree =
    localOnly ||
    (customBaseRef === null && status?.hasWorkingTreeChanges && preview?.files?.length === 0);
  const branch = workingTree ? undefined : preview;
  const totals = resolveChangesTotals(
    workingTree && status ? { ...status, branchChanges: undefined } : status,
    branch,
  );
  // Binary changes and renames can have zero line edits.
  const hasChanges = Boolean(
    status?.hasWorkingTreeChanges ||
    status?.workingTree.fileCount ||
    status?.workingTree.files.length ||
    branch?.files?.length ||
    totals?.insertions ||
    totals?.deletions,
  );
  return { totals, hasChanges };
}

export function selectThreadDiffRepositoryForChanges(
  threadRef: ScopedThreadRef,
  repositoryPath?: string | null,
): void {
  if (repositoryPath === undefined) return;
  const diffStore = useDiffPanelStore.getState();
  const previousRepositoryPath = selectThreadGitRepositoryPath(diffStore, threadRef);
  diffStore.selectGitRepository(threadRef, repositoryPath);
  if (previousRepositoryPath !== repositoryPath) {
    diffStore.selectBranchBaseRef(threadRef, null);
  }
}

/**
 * Reads the thread's remembered diff base ref only when the Diff panel is currently scoped
 * to that repository, so primary and secondary Changes rows always match what clicking opens.
 */
export function selectThreadRepoBranchBaseRef(
  state: Parameters<typeof selectThreadBranchBaseRef>[0] &
    Parameters<typeof selectThreadGitRepositoryPath>[0],
  threadRef: ScopedThreadRef | null | undefined,
  repositoryPath: string | null,
): string | null {
  if (!threadRef) return null;
  return selectThreadGitRepositoryPath(state, threadRef) === repositoryPath
    ? selectThreadBranchBaseRef(state, threadRef)
    : null;
}

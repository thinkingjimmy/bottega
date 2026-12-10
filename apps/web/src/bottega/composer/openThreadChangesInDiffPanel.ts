/**
 * [INPUT]: Active thread ref and target repository path (null for the thread checkout, string for a secondary repository).
 * [OUTPUT]: Selects the repository in DiffPanelStore, clearing any stale custom baseRef when changing repositories.
 * [POS]: Mirrors DiffPanel's repository-switch behavior for ThreadDetailsPanel Changes rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts";

import {
  selectThreadBranchBaseRef,
  selectThreadGitRepositoryPath,
  useDiffPanelStore,
} from "~/diffPanelStore";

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

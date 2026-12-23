/**
 * [INPUT]: ThreadDetailsPanel context, visibility settings, task folder state, and branch toolbar props.
 * [OUTPUT]: Unified Code section renderer, fallback Pull Requests / Issues renderer, and collapse state keys.
 * [POS]: Keeps Bottega's M2 Code/PR/Issues orchestration out of inherited ThreadDetailsPanel.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { TaskFolder } from "@t3tools/contracts/workspaceFolders";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import type { ComponentProps, ReactNode } from "react";

import type { BranchToolbar } from "~/components/BranchToolbar";
import type { EnvMode } from "~/components/BranchToolbar.logic";
import type { ThreadDetailsVisibility } from "~/components/chat/threadDetailsItems";
import type { ComposerThreadTarget, DraftId } from "~/composerDraftStore";

import { ThreadDetailsCodeSection } from "./ThreadDetailsCodeSection";
import { useThreadDetailsCollapseVersion } from "./threadDetailsCollapseStore";
import {
  ThreadDetailsLinkedSections,
  useThreadDetailsBranchSummary,
} from "./ThreadDetailsLinkedSections";
import { useThreadDetailsCodeState } from "./useThreadDetailsCodeState";

export function useBottegaThreadDetailsSections(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
  readonly activeProjectName: string | undefined;
  readonly isServerThread: boolean;
  readonly worktreePath: string | null;
  readonly draftId?: DraftId | undefined;
  readonly composerDraftTarget: ComposerThreadTarget;
  readonly gitCwd: string | null;
  readonly workspaceMutationId: string | null;
  readonly taskFolder: TaskFolder | null;
  readonly onTaskFolderChange: () => void;
  readonly offersGit: boolean;
  readonly folderIsRepo: boolean;
  readonly tracksFolders: boolean;
  readonly envMode: EnvMode;
  readonly forceNewWorktree: boolean;
  readonly activeThreadBranchOverride?: string | null | undefined;
  readonly visible: ThreadDetailsVisibility;
  readonly showChanges: boolean;
  readonly branchToolbarProps: Omit<
    ComponentProps<typeof BranchToolbar>,
    "layout" | "panelSection" | "showLinkedItems"
  >;
  readonly onOpenChanges?: ((repositoryPath?: string | null) => void) | undefined;
}): {
  readonly useUnifiedCodeSection: boolean;
  readonly collapseVersion: number;
  readonly codeBranchSummary: string | null;
  readonly renderCodeSection: (density: "full" | "compact" | "essential") => ReactNode;
  readonly renderLinkedSections: () => ReactNode;
} {
  const useUnifiedCodeSection = isHidden("thread-details-reordering");
  const collapseVersion = useThreadDetailsCollapseVersion();
  const codeBranchSummary = useThreadDetailsBranchSummary({
    threadRef: input.threadRef,
    project: input.project,
    worktreePath: input.worktreePath,
    ...(input.draftId ? { draftId: input.draftId } : {}),
    envMode: input.envMode,
    forceNewWorktree: input.forceNewWorktree,
    ...(input.activeThreadBranchOverride !== undefined
      ? { activeThreadBranchOverride: input.activeThreadBranchOverride }
      : {}),
    enabled: input.offersGit && input.folderIsRepo && input.visible.branch,
  });
  const reachesTracked =
    input.worktreePath === null ? input.tracksFolders : input.taskFolder !== null;
  const codeState = useThreadDetailsCodeState({
    environmentId: input.environmentId,
    threadRef: input.threadRef,
    projectId: input.projectId,
    project: input.project,
    activeProjectName: input.activeProjectName,
    isServerThread: input.isServerThread,
    gitCwd: input.gitCwd,
    offersGit: input.offersGit,
    folderIsRepo: input.folderIsRepo,
    taskFolder: input.taskFolder,
    reachesTracked,
    includeRepositories: useUnifiedCodeSection && input.offersGit && input.visible.repositories,
    activeBranch: codeBranchSummary,
  });

  const renderCodeSection = (density: "full" | "compact" | "essential"): ReactNode => {
    if (
      !input.offersGit ||
      (!input.visible.branch &&
        !input.visible.gitActions &&
        !input.showChanges &&
        !input.visible.repositories)
    ) {
      return null;
    }
    return (
      <ThreadDetailsCodeSection
        environmentId={input.environmentId}
        threadId={input.threadId}
        projectId={input.projectId}
        threadRef={input.threadRef}
        project={input.project}
        isServerThread={input.isServerThread}
        draftId={input.draftId}
        composerTarget={input.composerDraftTarget}
        gitCwd={input.gitCwd}
        workspaceMutationId={input.workspaceMutationId}
        taskFolder={input.taskFolder}
        reachesTracked={reachesTracked}
        onTaskFolderChange={input.onTaskFolderChange}
        density={density}
        offersGit={input.offersGit}
        folderIsRepo={input.folderIsRepo}
        tracksFolders={input.tracksFolders}
        showBranch={input.visible.branch}
        showChanges={input.showChanges}
        showGitActions={input.visible.gitActions}
        showPrs={input.visible.branch}
        codeBranchSummary={codeBranchSummary}
        codeState={codeState}
        branchToolbarProps={input.branchToolbarProps}
        onOpenChanges={input.onOpenChanges}
      />
    );
  };

  // Linked Issues stay visible independently when the user hides Code and pull requests.
  const renderLinkedSections = (): ReactNode => (
    <ThreadDetailsLinkedSections
      threadRef={input.threadRef}
      project={input.project}
      worktreePath={input.worktreePath}
      {...(input.draftId ? { draftId: input.draftId } : {})}
      envMode={input.envMode}
      forceNewWorktree={input.forceNewWorktree}
      {...(input.activeThreadBranchOverride !== undefined
        ? { activeThreadBranchOverride: input.activeThreadBranchOverride }
        : {})}
      offersBranchPr={input.offersGit && input.folderIsRepo}
      showPullRequests={input.visible.branch}
      {...(useUnifiedCodeSection
        ? {
            excludedPullRequestKeys: codeState.prPartition.ownedLinkKeys,
            hideBranchPr: codeState.hasPrimaryRepo,
          }
        : {})}
      composerTarget={input.composerDraftTarget}
    />
  );

  return {
    useUnifiedCodeSection,
    collapseVersion,
    codeBranchSummary,
    renderCodeSection,
    renderLinkedSections,
  };
}

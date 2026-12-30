/**
 * [INPUT]: Unified code state, branch toolbar props, repository actions, and PR ownership partitions.
 * [OUTPUT]: A direct branch row for the project checkout, grouped repositories when the thread spans more than one.
 * [POS]: Bottega's unified repository, branch, changes, PR, and Git actions module inside ThreadDetailsPanel.
 * [PROTOCOL]: Update this header when making changes.
 */
import { findProjectOnChangeRequestHost } from "@t3tools/client-runtime/change-request-links";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  addableTaskFolderRepositories,
  pinnableThreadRepositories,
  repositorySectionSummary,
  THREAD_REPOSITORY_SECTIONS_VISIBLE,
  type ThreadRepositorySection,
  type ThreadRepositorySections as RepositorySections,
} from "@t3tools/client-runtime/state/thread-repositories";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { threadPullRequestKeyOf } from "@t3tools/client-runtime/thread-pull-requests";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import type { TaskFolder } from "@t3tools/contracts/workspaceFolders";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { msg, T, useGT, useMessages } from "gt-react";
import { FolderGitIcon, PinOffIcon, PlusIcon } from "~/bottega/icons";
import { memo, useState, type ComponentProps, type ReactNode } from "react";

import { BranchToolbar } from "~/components/BranchToolbar";
import ThreadGitActionsControl, { GitActionsControl } from "~/components/GitActionsControl";
import { useDiffTotalFormat } from "~/components/chat/DiffStatLabel";
import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { ThreadDetailsPrRow } from "~/components/chat/ThreadDetailsPrRow";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "~/components/chat/threadDetailsPanelStyles";
import { prStatusIndicator, useLinkedPullRequestStatus } from "~/components/ThreadStatusIndicators";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import type { ComposerThreadTarget, DraftId } from "~/composerDraftStore";
import { useDiffPanelStore } from "~/diffPanelStore";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { useEnvironmentQuery } from "~/state/query";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";
import { useThreadRepositoryPinsStore } from "~/threadRepositoryPinsStore";

import { ThreadDetailsCheckout } from "./GitActionsControlHelpers";
import { selectThreadRepoBranchBaseRef } from "./openThreadChangesInDiffPanel";
import {
  ThreadDetailsCollapsibleSection,
  ThreadDetailsDisclosureChevron,
} from "./ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "./threadDetailsCollapseStore";
import { ThreadDetailsRepoBranchRow } from "./ThreadDetailsRepoBranchRow";
import { findProjectForRepoFolder, type MatchedCurrentBranchPr } from "./threadDetailsRepoPr";
import { useRepoPullRequestWorkflow } from "./useRepoPullRequestWorkflow";
import type { ThreadDetailsCodeState } from "./useThreadDetailsCodeState";

/**
 * Aligns level-3 repository rows with level-2's label start (16px icon slot + 10px gap = 26px / ps-6.5)
 * with no vertical line, matching ThreadDetailsLineageGroupHeader's exact 2A hierarchy grammar.
 * Action rows stay on the same rail (Scheme A) with no resting background fill.
 */
const THREAD_DETAILS_CODE_NESTED_BODY_CLASS =
  'flex flex-col ps-6.5 pb-1 [&_[data-code-row]]:h-7 [&_[data-code-row-title]]:font-normal [&_[role="combobox"]]:h-7 [&_[role="combobox"]]:font-normal';

function OtherBranchPullRequestRow({
  environmentId,
  threadRef,
  projectId,
  project,
  fallbackProject,
  environmentProjects,
  link,
  onActed,
  composerTarget,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
  readonly project: EnvironmentProject | null;
  readonly fallbackProject: EnvironmentProject | null;
  readonly environmentProjects: ReadonlyArray<EnvironmentProject>;
  readonly link: ThreadPullRequestLink;
  readonly onActed?: (() => void) | undefined;
  readonly composerTarget?: ComposerThreadTarget | undefined;
}) {
  const messages = useMessages();
  const openPrLink = useOpenPrLink(threadRef);
  const watch = useAtomCommand(threadEnvironment.watchPullRequest, { reportFailure: true });
  const linked = useLinkedPullRequestStatus(environmentId, projectId, link);
  const pr = linked?.pr ?? null;
  const parsed = sourceControlClients.parseChangeRequestUrl(link.url)?.link;
  const resolvedProject =
    project ??
    (parsed
      ? (findProjectOnChangeRequestHost(
          fallbackProject ? [fallbackProject, ...environmentProjects] : environmentProjects,
          parsed,
        ) ?? fallbackProject)
      : fallbackProject);
  const stopWatching =
    link.watch === undefined
      ? undefined
      : () =>
          void watch({
            environmentId,
            input: {
              threadId: threadRef.threadId,
              host: link.host,
              repository: link.repository,
              number: link.number,
              watching: false,
            },
          });

  const baseStatus = prStatusIndicator(pr, linked?.sourceControlProvider, messages);
  const snapshotBranchSummary = link.snapshot?.headBranch
    ? link.snapshot.baseBranch
      ? `${link.snapshot.baseBranch} ← ${link.snapshot.headBranch}`
      : link.snapshot.headBranch
    : null;
  const status =
    baseStatus && snapshotBranchSummary
      ? { ...baseStatus, tooltip: `${baseStatus.tooltip} (${snapshotBranchSummary})` }
      : baseStatus;

  return (
    <ThreadDetailsPrRow
      environmentId={environmentId}
      pr={pr}
      number={link.number}
      reference={link}
      otherBranch={link.snapshot?.headBranch ?? pr?.headRef ?? null}
      hideTrailingAction
      status={status}
      project={resolvedProject}
      label={`#${link.number}${pr?.title ? `: ${pr.title}` : ""}`}
      onOpen={(event) => openPrLink(event, link.url)}
      onStopWatching={stopWatching}
      composerTarget={composerTarget}
      {...(onActed ? { onActed } : {})}
    />
  );
}

function OtherRepositoryMenuItems({
  environmentId,
  projectId,
  threadCwd,
  taskFolder,
  sections,
  onPick,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly threadCwd: string | null;
  readonly taskFolder: TaskFolder | null;
  readonly sections: RepositorySections;
  readonly onPick: (repository: { repositoryPath: string; name: string }) => void;
}) {
  const folders = useEnvironmentQuery(
    filesystemEnvironment.listFolders({
      environmentId,
      input: { projectId },
    }),
  );
  const gt = useGT();
  if (folders.data === null) {
    return (
      <MenuItem disabled>
        <MenuItemLabel>{folders.error ?? gt`Loading repositories...`}</MenuItemLabel>
      </MenuItem>
    );
  }
  const repositories =
    taskFolder === null
      ? pinnableThreadRepositories({
          folders: folders.data.folders,
          sections,
          threadCwd,
        })
      : addableTaskFolderRepositories({
          folders: folders.data.folders,
          taskFolder,
        });
  if (repositories.length === 0) {
    return (
      <MenuItem disabled>
        <MenuItemLabel>
          <T>No other repositories</T>
        </MenuItemLabel>
      </MenuItem>
    );
  }
  return repositories.map((repository) => (
    <MenuItem key={repository.repositoryPath} onClick={() => onPick(repository)}>
      <FolderGitIcon />
      <MenuItemLabel>{repository.name}</MenuItemLabel>
    </MenuItem>
  ));
}

function RepoGroupHeader({
  name,
  branch,
  statusError,
  isRepository,
  insertions,
  deletions,
  changedFiles,
  pullRequestNumber,
  expanded,
  bodyId,
  onToggle,
}: {
  readonly name: string;
  readonly branch: string | null;
  readonly statusError: string | null;
  readonly isRepository: boolean | null;
  readonly insertions: number;
  readonly deletions: number;
  readonly changedFiles: number;
  readonly pullRequestNumber: number | null;
  readonly expanded: boolean;
  readonly bodyId: string;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const formatDiffTotal = useDiffTotalFormat();
  const hasDiff = changedFiles > 0 || insertions > 0 || deletions > 0;
  const detail =
    isRepository === null
      ? (statusError ?? "")
      : !isRepository
        ? gt`Not a Git repository`
        : (branch ?? gt`Detached HEAD`);
  const detailDir = isRepository && branch !== null ? "ltr" : "auto";
  return (
    <SharedTooltipTrigger
      side="left"
      // Rows sit 8px inside the card; clear its edge instead of overlapping it.
      sideOffset={16}
      render={
        <ThreadDetailsControl
          size="sm"
          variant="ghost"
          part="row"
          aria-expanded={expanded}
          aria-controls={expanded ? bodyId : undefined}
          onClick={onToggle}
          className="h-7 active:scale-100"
        />
      }
      label={
        <div className="flex flex-col gap-0.5">
          <span dir={textDirection(name)} className="font-medium">
            {name}
          </span>
          {detail ? (
            <span dir={detailDir} className="text-muted-foreground">
              {detail}
            </span>
          ) : null}
        </div>
      }
    >
      <span
        aria-hidden
        className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground/85"
      >
        <FolderGitIcon className="size-3.5" />
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
        <span dir={textDirection(name)} className="min-w-0 max-w-2/3 truncate">
          {name}
        </span>
        {!expanded ? (
          <span
            dir={detailDir}
            className="min-w-0 flex-1 truncate text-xs font-normal text-muted-foreground"
          >
            {detail}
          </span>
        ) : null}
        {!expanded && isRepository ? (
          <span className="ms-auto flex shrink-0 items-baseline gap-2 ps-2 font-mono text-xs tabular-nums">
            {pullRequestNumber !== null ? (
              <span className="font-sans font-normal text-muted-foreground">
                #{pullRequestNumber}
              </span>
            ) : null}
            {hasDiff ? (
              <>
                <span
                  className={
                    insertions > 0 ? "text-diff-addition-foreground" : "text-muted-foreground"
                  }
                >
                  +{formatDiffTotal(insertions)}
                </span>
                <span
                  className={
                    deletions > 0 ? "text-diff-deletion-foreground" : "text-muted-foreground"
                  }
                >
                  -{formatDiffTotal(deletions)}
                </span>
              </>
            ) : null}
          </span>
        ) : null}
      </span>
      <ThreadDetailsDisclosureChevron expanded={expanded} />
    </SharedTooltipTrigger>
  );
}

const SecondaryRepoItem = memo(function SecondaryRepoItem({
  environmentId,
  threadRef,
  projectId,
  section,
  project,
  fallbackProject,
  environmentProjects,
  owner,
  isMultiRepo,
  expanded,
  overflow,
  compact,
  showBranch,
  showChanges,
  showActions,
  showPrs,
  otherBranchLinks,
  matchedFromThread,
  composerTarget,
  onOpenChanges,
  onToggle,
  onRemove,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly section: ThreadRepositorySection;
  readonly project: EnvironmentProject | null;
  readonly fallbackProject: EnvironmentProject | null;
  readonly environmentProjects: ReadonlyArray<EnvironmentProject>;
  readonly owner: { readonly threadId?: ThreadId; readonly projectId?: ProjectId };
  readonly isMultiRepo: boolean;
  readonly expanded: boolean;
  readonly overflow: boolean;
  readonly compact: boolean;
  readonly showBranch: boolean;
  readonly showChanges: boolean;
  readonly showActions: boolean;
  readonly showPrs: boolean;
  readonly otherBranchLinks: ReadonlyArray<ThreadPullRequestLink>;
  readonly matchedFromThread: MatchedCurrentBranchPr | null;
  readonly composerTarget?: ComposerThreadTarget | undefined;
  readonly onOpenChanges?: ((repositoryPath?: string | null) => void) | undefined;
  readonly onToggle: (key: string) => void;
  readonly onRemove: (key: string) => void;
}) {
  const gt = useGT();
  const statusQuery = useEnvironmentQuery(
    vcsEnvironment.status({
      environmentId,
      input: { cwd: section.cwd, ...(expanded || !isMultiRepo ? {} : { includeRemote: false }) },
    }),
  );
  const status = statusQuery.data;
  const summary = repositorySectionSummary(status);
  const bodyId = `thread-repository-${section.key}`;
  const changesBaseRef = useDiffPanelStore((state) =>
    selectThreadRepoBranchBaseRef(state, threadRef, section.key),
  );

  const matchedPr = matchedFromThread;

  const prWorkflow = useRepoPullRequestWorkflow({
    environmentId,
    threadRef,
    projectId,
    fallbackProject,
    environmentProjects,
    matchedPr: !isHidden("pull-requests") && showPrs ? matchedPr : null,
    gitStatus: status,
    showPrRow: showPrs && (!isMultiRepo || expanded),
    onActed: () => statusQuery.refresh(),
    composerTarget,
  });

  const body = (
    <ThreadDetailsCheckout
      branch={
        showBranch && summary?.isRepository !== false ? (
          <ThreadDetailsRepoBranchRow
            environmentId={environmentId}
            threadRef={threadRef}
            cwd={section.cwd}
            branch={summary?.branch ?? null}
            baseBranch={prWorkflow.baseBranch}
          />
        ) : null
      }
    >
      {prWorkflow.prRowSlot}
      {showPrs && otherBranchLinks.length > 0 ? (
        <div className="mt-1 flex flex-col gap-1">
          {otherBranchLinks.map((link) => (
            <OtherBranchPullRequestRow
              key={threadPullRequestKeyOf(link)}
              environmentId={environmentId}
              threadRef={threadRef}
              projectId={projectId}
              project={project}
              fallbackProject={fallbackProject}
              environmentProjects={environmentProjects}
              link={link}
              onActed={() => statusQuery.refresh()}
              composerTarget={composerTarget}
            />
          ))}
        </div>
      ) : null}
      {showChanges || showActions ? (
        <GitActionsControl
          target={{ key: section.key, cwd: section.cwd, name: section.name }}
          threadRef={threadRef}
          owner={owner}
          changesBaseRef={changesBaseRef}
          compact={compact}
          showActions={showActions}
          showChanges={showChanges}
          changesFirst
          repoPrWorkflow={showPrs ? prWorkflow.workflow : null}
          {...(onOpenChanges ? { onOpenChanges: () => onOpenChanges(section.key) } : {})}
        />
      ) : null}
      {section.origin === "pinned" ? (
        <ThreadDetailsControl
          size="sm"
          variant="ghost"
          part="row"
          tone="muted"
          data-code-row=""
          onClick={() => onRemove(section.key)}
        >
          <PinOffIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
          <span data-code-row-title="" className={THREAD_DETAILS_PANEL_LABEL_CLASS}>
            <T>Remove from this thread</T>
          </span>
        </ThreadDetailsControl>
      ) : null}
      {prWorkflow.mergeDialog}
    </ThreadDetailsCheckout>
  );

  if (!isMultiRepo) {
    return (
      <div
        role="group"
        aria-label={gt`Repository ${{ name: section.name }}`}
        className="flex flex-col"
      >
        {body}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={gt`Repository ${{ name: section.name }}`}
      data-thread-details-repository-overflow={overflow || undefined}
      className="flex flex-col"
    >
      <RepoGroupHeader
        name={section.name}
        branch={summary?.branch ?? null}
        statusError={statusQuery.error}
        isRepository={summary ? summary.isRepository : null}
        insertions={summary?.insertions ?? 0}
        deletions={summary?.deletions ?? 0}
        changedFiles={summary?.changedFiles ?? 0}
        pullRequestNumber={matchedPr?.state === "open" ? matchedPr.number : null}
        expanded={expanded}
        bodyId={bodyId}
        onToggle={() => onToggle(section.key)}
      />
      {expanded ? (
        <div id={bodyId} className={THREAD_DETAILS_CODE_NESTED_BODY_CLASS}>
          {body}
        </div>
      ) : null}
    </div>
  );
});

export interface ThreadDetailsCodeSectionProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
  readonly isServerThread: boolean;
  readonly draftId?: DraftId | undefined;
  readonly composerTarget?: ComposerThreadTarget | undefined;
  readonly gitCwd: string | null;
  readonly workspaceMutationId: string | null;
  readonly taskFolder: TaskFolder | null;
  readonly reachesTracked: boolean;
  readonly onTaskFolderChange: () => void;
  readonly density: "full" | "compact" | "essential";
  readonly offersGit: boolean;
  readonly folderIsRepo: boolean;
  readonly tracksFolders: boolean;
  readonly showBranch: boolean;
  readonly showChanges: boolean;
  readonly showGitActions: boolean;
  readonly showPrs: boolean;
  readonly codeBranchSummary: string | null;
  readonly codeState: ThreadDetailsCodeState;
  readonly branchToolbarProps: Omit<
    ComponentProps<typeof BranchToolbar>,
    "layout" | "panelSection" | "showLinkedItems"
  >;
  readonly onOpenChanges?: ((repositoryPath?: string | null) => void) | undefined;
}

export function ThreadDetailsCodeSection({
  environmentId,
  threadId,
  projectId,
  threadRef,
  project,
  isServerThread,
  draftId,
  composerTarget,
  gitCwd,
  workspaceMutationId,
  taskFolder,
  reachesTracked,
  onTaskFolderChange,
  density,
  offersGit,
  folderIsRepo,
  tracksFolders,
  showBranch,
  showChanges,
  showGitActions,
  showPrs,
  codeBranchSummary,
  codeState,
  branchToolbarProps,
  onOpenChanges,
}: ThreadDetailsCodeSectionProps) {
  const gt = useGT();
  const m = useMessages();
  const [codeExpanded, toggleCode] = useThreadDetailsSectionExpanded("code", true);
  const pin = useThreadRepositoryPinsStore((store) => store.pin);
  const unpin = useThreadRepositoryPinsStore((store) => store.unpin);
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  const canAddWorktree = useAtomValue(
    filesystemEnvironment.addTaskFolderRepository.permissionAtom(environmentId),
  );
  const addTaskFolderRepository = useAtomCommand(filesystemEnvironment.addTaskFolderRepository, {
    label: "task folder add repository",
    reportFailure: false,
  });
  const [addingName, setAddingName] = useState<string | null>(null);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);

  const primaryKey = codeState.hasPrimaryRepo && gitCwd !== null ? gitCwd : null;
  const defaultExpandedRepoKey = primaryKey ?? codeState.secondarySections.visible[0]?.key ?? null;
  // undefined = initial untouched state (use defaultExpandedRepoKey); null = user explicitly collapsed all repos.
  const [expandedRepoKey, setExpandedRepoKey] = useState<string | null | undefined>(undefined);
  const effectiveExpandedRepoKey =
    expandedRepoKey === undefined
      ? defaultExpandedRepoKey
      : expandedRepoKey === null
        ? null
        : expandedRepoKey === primaryKey ||
            codeState.secondarySections.visible.some((section) => section.key === expandedRepoKey)
          ? expandedRepoKey
          : defaultExpandedRepoKey;

  const toggleRepo = (key: string) =>
    setExpandedRepoKey(() => (effectiveExpandedRepoKey === key ? null : key));

  const addWorktree = async (repository: { repositoryPath: string; name: string }) => {
    if (addingName !== null) return;
    setAddingName(repository.name);
    const result = await addTaskFolderRepository({
      environmentId,
      input: { threadId, repositoryPath: repository.repositoryPath },
    });
    setAddingName(null);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg`Could not add ${{ name: repository.name }}`),
          description: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }
    onTaskFolderChange();
    codeState.setShowAll(true);
    setExpandedRepoKey(repository.repositoryPath);
  };

  const primaryPartition =
    primaryKey !== null ? (codeState.prPartition.byRepoKey.get(primaryKey) ?? null) : null;

  const primaryPrWorkflow = useRepoPullRequestWorkflow({
    environmentId,
    threadRef,
    projectId,
    fallbackProject: project,
    environmentProjects: codeState.environmentProjects,
    matchedPr:
      !isHidden("pull-requests") && showPrs ? (primaryPartition?.currentBranchPr ?? null) : null,
    gitStatus: codeState.primaryStatus,
    showPrRow:
      showPrs &&
      codeState.hasPrimaryRepo &&
      (!codeState.isMultiRepo || effectiveExpandedRepoKey === primaryKey),
    onActed: codeState.refreshPrimaryStatus,
    composerTarget,
  });

  const showPrimaryInitializeGit =
    offersGit &&
    !folderIsRepo &&
    !tracksFolders &&
    taskFolder === null &&
    showGitActions &&
    gitCwd !== null;
  const showEmptyTrackedNotice =
    offersGit &&
    !folderIsRepo &&
    codeState.totalRepoCount === 0 &&
    reachesTracked &&
    density !== "essential";

  const hasAnyPrimaryContent =
    codeState.hasPrimaryRepo &&
    (showBranch ||
      showGitActions ||
      (!isHidden("diff") && showChanges) ||
      (!isHidden("pull-requests") &&
        showPrs &&
        (primaryPartition?.currentBranchPr !== null ||
          (primaryPartition?.otherBranchLinks.length ?? 0) > 0)));
  const hasAnySecondaryContent =
    codeState.secondarySections.visible.length > 0 &&
    (showBranch || showGitActions || (!isHidden("diff") && showChanges) || showPrs);

  if (
    !hasAnyPrimaryContent &&
    !hasAnySecondaryContent &&
    !showPrimaryInitializeGit &&
    !showEmptyTrackedNotice
  ) {
    return null;
  }

  const canAddOtherRepositories =
    offersGit &&
    density !== "essential" &&
    reachesTracked &&
    canReadFiles &&
    (taskFolder === null || (isServerThread && canAddWorktree));

  const codeLabel = gt({ context: "thread details section: branch, changes, git actions" })`Code`;
  const singleRepoTitle = codeState.hasPrimaryRepo
    ? codeState.primaryRepoName
    : (codeState.secondarySections.visible[0]?.name ?? codeLabel);
  const headerTitle = codeState.totalRepoCount === 1 ? singleRepoTitle : codeLabel;

  const collapsedSummary: ReactNode = codeState.isMultiRepo ? (
    <span>{codeState.totalRepoCount}</span>
  ) : !codeExpanded ? (
    codeBranchSummary ? (
      <span className="max-w-30 truncate">{codeBranchSummary}</span>
    ) : null
  ) : null;

  const addActionButton = canAddOtherRepositories ? (
    <Menu open={isAddMenuOpen} onOpenChange={setIsAddMenuOpen}>
      <MenuTrigger
        disabled={addingName !== null}
        render={
          <ThreadDetailsControl
            part="icon"
            aria-label={
              addingName === null
                ? gt`Add other repository`
                : gt`Adding a worktree of ${{ name: addingName }}...`
            }
          />
        }
      >
        <PlusIcon className="size-3.5" aria-hidden />
      </MenuTrigger>
      <MenuPopup align="start">
        {isAddMenuOpen ? (
          <OtherRepositoryMenuItems
            environmentId={environmentId}
            projectId={projectId}
            threadCwd={gitCwd}
            taskFolder={taskFolder}
            sections={codeState.secondarySections}
            onPick={(repository) => {
              if (taskFolder !== null) {
                void addWorktree(repository);
                return;
              }
              pin(threadRef, repository);
              if (
                codeState.secondarySections.visible.length >= THREAD_REPOSITORY_SECTIONS_VISIBLE
              ) {
                codeState.setShowAll(true);
              }
              setExpandedRepoKey(repository.repositoryPath);
            }}
          />
        ) : null}
      </MenuPopup>
    </Menu>
  ) : null;

  const singleCheckout = codeState.hasPrimaryRepo && !codeState.isMultiRepo;
  const primaryBody = codeState.hasPrimaryRepo ? (
    <ThreadDetailsCheckout
      tools={singleCheckout ? addActionButton : null}
      branch={
        showBranch ? (
          <BranchToolbar
            layout="panel"
            panelSection="branch"
            prBaseBranch={primaryPrWorkflow.baseBranch}
            showLinkedItems={false}
            {...branchToolbarProps}
          />
        ) : null
      }
    >
      {primaryPrWorkflow.prRowSlot}
      {showPrs && (primaryPartition?.otherBranchLinks.length ?? 0) > 0 ? (
        <div className="mt-1 flex flex-col gap-1">
          {primaryPartition!.otherBranchLinks.map((link) => (
            <OtherBranchPullRequestRow
              key={threadPullRequestKeyOf(link)}
              environmentId={environmentId}
              threadRef={threadRef}
              projectId={projectId}
              project={project}
              fallbackProject={project}
              environmentProjects={codeState.environmentProjects}
              link={link}
              onActed={codeState.refreshPrimaryStatus}
              composerTarget={composerTarget}
            />
          ))}
        </div>
      ) : null}
      {gitCwd !== null && (showGitActions || showChanges) ? (
        <ThreadGitActionsControl
          compact={density !== "full"}
          showActions={showGitActions}
          showChanges={!isHidden("diff") && showChanges}
          changesFirst
          gitCwd={gitCwd}
          name={codeState.primaryRepoName}
          workspaceMutationId={workspaceMutationId}
          activeThreadRef={threadRef}
          repoPrWorkflow={showPrs ? primaryPrWorkflow.workflow : null}
          {...(draftId ? { draftId } : {})}
          {...(onOpenChanges ? { onOpenChanges: () => onOpenChanges(null) } : {})}
        />
      ) : null}
      {primaryPrWorkflow.mergeDialog}
    </ThreadDetailsCheckout>
  ) : null;

  // The project already names this checkout. A sole tracked repository can have a different name.
  if (singleCheckout) {
    return (
      <ThreadDetailsSection
        headingId="thread-details-branch-group-heading"
        title={codeState.primaryRepoName}
        showHeading={false}
        separated={false}
      >
        <div className="flex flex-col">{primaryBody}</div>
      </ThreadDetailsSection>
    );
  }

  const primarySummary: {
    readonly branch: string | null;
    readonly insertions: number;
    readonly deletions: number;
    readonly changedFiles: number;
    readonly pullRequestNumber: number | null;
  } = (() => {
    const s: VcsStatusResult | null = codeState.primaryStatus;
    const branchChanges = s?.branchChanges;
    const tree = s?.workingTree;
    const insertions =
      branchChanges && (branchChanges.insertions > 0 || branchChanges.deletions > 0)
        ? branchChanges.insertions
        : (tree?.insertions ?? 0);
    const deletions =
      branchChanges && (branchChanges.insertions > 0 || branchChanges.deletions > 0)
        ? branchChanges.deletions
        : (tree?.deletions ?? 0);
    return {
      branch: s?.refName ?? codeBranchSummary,
      insertions,
      deletions,
      changedFiles: tree?.fileCount ?? tree?.files.length ?? 0,
      pullRequestNumber:
        primaryPartition?.currentBranchPr?.state === "open"
          ? primaryPartition.currentBranchPr.number
          : null,
    };
  })();

  const owner = isServerThread ? { threadId } : { projectId };
  const primaryExpanded = primaryKey !== null && effectiveExpandedRepoKey === primaryKey;

  return (
    <ThreadDetailsCollapsibleSection
      headingId="thread-details-branch-group-heading"
      bodyId="thread-details-branch-group-body"
      title={headerTitle}
      accessibleTitle={headerTitle}
      icon={<FolderGitIcon aria-hidden />}
      actions={addActionButton}
      summary={collapsedSummary}
      expanded={codeExpanded}
      onToggle={toggleCode}
      separated={false}
      keepBodyMounted
    >
      {codeState.hasPrimaryRepo && primaryKey !== null ? (
        <div
          role="group"
          aria-label={gt`Repository ${{ name: codeState.primaryRepoName }}`}
          className="flex flex-col"
        >
          <RepoGroupHeader
            name={codeState.primaryRepoName}
            branch={primarySummary.branch}
            statusError={null}
            isRepository
            insertions={primarySummary.insertions}
            deletions={primarySummary.deletions}
            changedFiles={primarySummary.changedFiles}
            pullRequestNumber={primarySummary.pullRequestNumber}
            expanded={primaryExpanded}
            bodyId="thread-repository-primary"
            onToggle={() => toggleRepo(primaryKey)}
          />
          {primaryExpanded ? (
            <div id="thread-repository-primary" className={THREAD_DETAILS_CODE_NESTED_BODY_CLASS}>
              {primaryBody}
            </div>
          ) : null}
        </div>
      ) : null}

      {showPrimaryInitializeGit && gitCwd !== null ? (
        <ThreadGitActionsControl
          compact={density !== "full"}
          showActions={showGitActions}
          showChanges={false}
          gitCwd={gitCwd}
          name={codeState.primaryRepoName}
          workspaceMutationId={workspaceMutationId}
          activeThreadRef={threadRef}
          {...(draftId ? { draftId } : {})}
        />
      ) : null}

      {showEmptyTrackedNotice ? (
        <p className="px-2.5 py-2 text-xs/5 text-muted-foreground">
          {taskFolder === null
            ? gt`Repositories appear here once this thread changes them.`
            : gt`This thread has no repository worktrees yet.`}
        </p>
      ) : null}

      {codeState.secondarySections.visible.map((section, index) => {
        const partition = codeState.prPartition.byRepoKey.get(section.key) ?? null;
        const repoProject = findProjectForRepoFolder(
          codeState.environmentProjects,
          project,
          section.cwd,
          section.key,
        );
        return (
          <SecondaryRepoItem
            key={section.key}
            environmentId={environmentId}
            threadRef={threadRef}
            projectId={projectId}
            section={section}
            project={repoProject}
            fallbackProject={project}
            environmentProjects={codeState.environmentProjects}
            owner={owner}
            isMultiRepo={codeState.isMultiRepo}
            expanded={effectiveExpandedRepoKey === section.key}
            overflow={index >= THREAD_REPOSITORY_SECTIONS_VISIBLE}
            compact={density !== "full"}
            showBranch={showBranch}
            showChanges={!isHidden("diff") && showChanges}
            showActions={showGitActions}
            showPrs={showPrs}
            otherBranchLinks={partition?.otherBranchLinks ?? []}
            matchedFromThread={partition?.currentBranchPr ?? null}
            composerTarget={composerTarget}
            onOpenChanges={onOpenChanges}
            onToggle={toggleRepo}
            onRemove={(key) => unpin(threadRef, key)}
          />
        );
      })}

      {codeState.secondarySections.hidden.length > 0 ||
      (codeState.showAll &&
        codeState.secondarySections.visible.length > THREAD_REPOSITORY_SECTIONS_VISIBLE) ? (
        <ThreadDetailsControl
          size="sm"
          variant="ghost"
          part="row"
          tone="muted"
          aria-expanded={codeState.showAll}
          onClick={() => codeState.setShowAll((current) => !current)}
        >
          <span className={cn("ms-6.5", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
            {codeState.showAll
              ? gt`Show fewer`
              : gt`Show ${{ count: codeState.secondarySections.hidden.length }} more`}
          </span>
        </ThreadDetailsControl>
      ) : null}
    </ThreadDetailsCollapsibleSection>
  );
}

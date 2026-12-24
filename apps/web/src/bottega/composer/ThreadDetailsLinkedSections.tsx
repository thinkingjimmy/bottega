/**
 * [INPUT]: Thread ref, project, optional branch checkout state, and composer handoff target.
 * [OUTPUT]: Dedicated collapsible Pull Requests and Issues sections plus the collapsed Code branch label.
 * [POS]: Separates linked PR/Issue tracking from the working-tree Code section in ThreadDetailsPanel.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  findProjectForChangeRequest,
  findProjectOnChangeRequestHost,
} from "@t3tools/client-runtime/change-request-links";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  pullRequestListLines,
  resolveThreadPullRequestChains,
  threadPullRequestKeyOf,
} from "@t3tools/client-runtime/thread-pull-requests";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { select, useGT, useMessages } from "gt-react";
import { CircleDotIcon } from "~/bottega/icons";
import type { MouseEvent as ReactMouseEvent } from "react";

import {
  resolveBranchToolbarPrBranch,
  resolveBranchToolbarValue,
  type EnvMode,
} from "~/components/BranchToolbar.logic";
import { ThreadDetailsIssueRows } from "~/components/chat/ThreadDetailsIssueRows";
import { ThreadDetailsPrRow } from "~/components/chat/ThreadDetailsPrRow";
import { changeRequestTermKind } from "~/components/pullRequest/changeRequestTerm";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import {
  prStatusIndicator,
  resolveDisplayedThreadPr,
  useLinkedPullRequestStatus,
  useThreadDisplayedPullRequest,
} from "~/components/ThreadStatusIndicators";
import {
  useComposerDraftStore,
  type ComposerThreadTarget,
  type DraftId,
} from "~/composerDraftStore";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";
import { ThreadDetailsCollapsibleSection } from "./ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "./threadDetailsCollapseStore";

function LinkedPullRequestRow({
  environmentId,
  projectId,
  link,
  onOpen,
  onActed,
  onStopWatching,
  composerTarget,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly link: ThreadPullRequestLink;
  readonly onOpen: (event: ReactMouseEvent<HTMLElement>) => void;
  readonly onActed?: (() => void) | undefined;
  readonly onStopWatching?: (() => void) | undefined;
  readonly composerTarget?: ComposerThreadTarget | undefined;
}) {
  const m = useMessages();
  const projects = useProjects();
  const parsed = sourceControlClients.parseChangeRequestUrl(link.url)?.link;
  const project =
    parsed === undefined
      ? null
      : (findProjectOnChangeRequestHost(
          projects.filter((candidate) => candidate.environmentId === environmentId),
          parsed,
        ) ?? null);
  const linked = useLinkedPullRequestStatus(environmentId, projectId, link);
  const pr = linked?.pr ?? null;
  return (
    <ThreadDetailsPrRow
      environmentId={environmentId}
      pr={pr}
      number={link.number}
      reference={link}
      status={prStatusIndicator(pr, linked?.sourceControlProvider, m)}
      project={project}
      label={`#${link.number}${pr?.title ? `: ${pr.title}` : ""}`}
      onOpen={onOpen}
      onStopWatching={onStopWatching}
      composerTarget={composerTarget}
      {...(onActed ? { onActed } : {})}
    />
  );
}

interface ThreadBranchStateInput {
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
  readonly worktreePath: string | null;
  readonly draftId?: DraftId;
  readonly envMode: EnvMode;
  readonly forceNewWorktree?: boolean;
  readonly activeThreadBranchOverride?: string | null;
  readonly queryStatus: boolean;
}

/**
 * Mirrors BranchToolbar + BranchToolbarBranchSelector's effective mode and active branch resolution,
 * including the forceNewWorktree and empty server-thread envMode overrides.
 */
function useResolvedThreadBranchState({
  threadRef,
  project,
  worktreePath,
  draftId,
  envMode,
  forceNewWorktree = false,
  activeThreadBranchOverride,
  queryStatus,
}: ThreadBranchStateInput) {
  const serverThread = useQuietThreadShell(threadRef);
  const draftThread = useComposerDraftStore((store) =>
    draftId ? store.getDraftSession(draftId) : store.getDraftThreadByRef(threadRef),
  );
  const activeWorktreePath = forceNewWorktree
    ? null
    : serverThread
      ? serverThread.worktreePath
      : (draftThread?.worktreePath ?? worktreePath);
  const branchCwd = activeWorktreePath ?? project?.workspaceRoot ?? null;
  const branchStatusQuery = useEnvironmentQuery(
    queryStatus && branchCwd !== null
      ? vcsEnvironment.status({
          environmentId: threadRef.environmentId,
          input: { cwd: branchCwd },
        })
      : null,
  );
  const activeThreadBranch =
    activeThreadBranchOverride !== undefined
      ? activeThreadBranchOverride
      : (serverThread?.branch ?? draftThread?.branch ?? null);
  const effectiveEnvMode: EnvMode = forceNewWorktree ? "worktree" : envMode;
  const currentGitBranch = branchStatusQuery.data?.isRepo
    ? (branchStatusQuery.data.refName ?? null)
    : null;
  const resolvedActiveBranch = resolveBranchToolbarValue({
    envMode: effectiveEnvMode,
    activeWorktreePath,
    activeThreadBranch,
    currentGitBranch,
  });
  return {
    serverThread,
    branchStatusQuery,
    activeThreadBranch,
    resolvedActiveBranch,
  };
}

/** Resolves the thread's active branch name using the same mode rules as BranchToolbar. */
export function useThreadDetailsBranchSummary({
  enabled,
  ...input
}: Omit<ThreadBranchStateInput, "queryStatus"> & {
  readonly enabled: boolean;
}): string | null {
  const { resolvedActiveBranch } = useResolvedThreadBranchState({
    ...input,
    queryStatus: enabled,
  });
  return enabled ? resolvedActiveBranch : null;
}

/** Dedicated collapsible Pull Requests and Issues sections rendered after the Code block. */
export function ThreadDetailsLinkedSections({
  threadRef,
  project,
  worktreePath,
  draftId,
  envMode,
  forceNewWorktree = false,
  activeThreadBranchOverride,
  offersBranchPr,
  showPullRequests = true,
  excludedPullRequestKeys,
  hideBranchPr = false,
  composerTarget,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
  readonly worktreePath: string | null;
  readonly draftId?: DraftId;
  readonly envMode: EnvMode;
  readonly forceNewWorktree?: boolean;
  readonly activeThreadBranchOverride?: string | null;
  readonly offersBranchPr: boolean;
  /** Whether to show the standalone Pull Requests section (Issues remains independent). */
  readonly showPullRequests?: boolean | undefined;
  /** Keys of PR links already rendered inside a local repository in the Code section. */
  readonly excludedPullRequestKeys?: ReadonlySet<string> | undefined;
  /** Suppress the primary branch PR fallback when the Code section owns the primary repo. */
  readonly hideBranchPr?: boolean | undefined;
  readonly composerTarget?: ComposerThreadTarget | undefined;
}) {
  const gt = useGT();
  const [prsExpanded, togglePrs] = useThreadDetailsSectionExpanded("pullRequests", true);
  const [issuesExpanded, toggleIssues] = useThreadDetailsSectionExpanded("issues", true);
  const effectiveOffersBranchPr = showPullRequests && offersBranchPr && !hideBranchPr;
  const { serverThread, branchStatusQuery, activeThreadBranch, resolvedActiveBranch } =
    useResolvedThreadBranchState({
      threadRef,
      project,
      worktreePath,
      ...(draftId ? { draftId } : {}),
      envMode,
      forceNewWorktree,
      ...(activeThreadBranchOverride !== undefined ? { activeThreadBranchOverride } : {}),
      queryStatus: effectiveOffersBranchPr,
    });
  const projects = useProjects();
  const openPrLink = useOpenPrLink(threadRef);
  const watch = useAtomCommand(threadEnvironment.watchPullRequest, { reportFailure: true });

  const allLinks = serverThread?.pullRequests ?? [];
  const links = excludedPullRequestKeys
    ? allLinks.filter((link) => !excludedPullRequestKeys.has(threadPullRequestKeyOf(link)))
    : allLinks;
  const excludedLinks = excludedPullRequestKeys
    ? allLinks.filter((link) => excludedPullRequestKeys.has(threadPullRequestKeyOf(link)))
    : [];
  const isUrlExcluded = (candidateUrl: string | undefined) =>
    candidateUrl !== undefined &&
    excludedLinks.some((link) => sourceControlClients.isSameChangeRequest(link.url, candidateUrl));

  const displayedThread =
    serverThread === null
      ? null
      : excludedPullRequestKeys || hideBranchPr
        ? {
            projectId: serverThread.projectId,
            pullRequests: links,
            ...(serverThread.linkedPullRequest && !isUrlExcluded(serverThread.linkedPullRequest.url)
              ? { linkedPullRequest: serverThread.linkedPullRequest }
              : {}),
            ...(!hideBranchPr &&
            serverThread.branchPullRequest &&
            !isUrlExcluded(serverThread.branchPullRequest.url)
              ? { branchPullRequest: serverThread.branchPullRequest }
              : {}),
          }
        : serverThread;

  const branchPrBranch = resolveBranchToolbarPrBranch({
    activeThreadBranch,
    resolvedActiveBranch,
  });
  const branchPr = effectiveOffersBranchPr
    ? resolveDisplayedThreadPr({
        threadBranch: branchPrBranch,
        gitStatus: branchStatusQuery.data,
        pullRequests: links,
      })
    : null;
  const displayed = useThreadDisplayedPullRequest(
    threadRef.environmentId,
    displayedThread,
    branchPr,
    branchStatusQuery.data?.sourceControlProvider,
  );

  const { currentLink, pr, number, url } = displayed;
  const restLinks =
    currentLink === null
      ? []
      : pullRequestListLines(resolveThreadPullRequestChains(links))
          .map((line) => line.link)
          .filter((link) => threadPullRequestKeyOf(link) !== threadPullRequestKeyOf(currentLink));

  const showPullRequestsSection =
    showPullRequests && !isHidden("pull-requests") && number !== undefined && url !== undefined;
  const linkedIssues = serverThread?.issues ?? [];
  const showIssues = linkedIssues.length > 0;

  if (!showPullRequestsSection && !showIssues) return null;

  const parsed =
    currentLink === null
      ? undefined
      : sourceControlClients.parseChangeRequestUrl(currentLink.url)?.link;
  const rowProject =
    parsed === undefined || (project !== null && findProjectForChangeRequest([project], parsed))
      ? project
      : (findProjectForChangeRequest(
          projects.filter((candidate) => candidate.environmentId === threadRef.environmentId),
          parsed,
        ) ?? project);

  const terminology = sourceControlClients.get(
    branchStatusQuery.data?.sourceControlProvider?.kind ?? rowProject?.repositoryIdentity?.provider,
  ).changeRequest;
  const term = changeRequestTermKind(terminology);
  const prSectionTitle = gt`${select(
    { term },
    {
      mr: "Merge Requests",
      cr: "Change Requests",
      other: "Pull Requests",
    },
  )}`;
  const prTotalCount = 1 + restLinks.length;
  const onActed = effectiveOffersBranchPr ? () => branchStatusQuery.refresh() : undefined;

  const stopWatching = (link: ThreadPullRequestLink | null) =>
    link?.watch === undefined
      ? undefined
      : () =>
          void watch({
            environmentId: threadRef.environmentId,
            input: {
              threadId: threadRef.threadId,
              host: link.host,
              repository: link.repository,
              number: link.number,
              watching: false,
            },
          });

  return (
    <>
      {showPullRequestsSection ? (
        <ThreadDetailsCollapsibleSection
          headingId="thread-details-pull-requests-heading"
          bodyId="thread-details-pull-requests-body"
          title={prSectionTitle}
          accessibleTitle={prSectionTitle}
          icon={<PullRequestGlyph.create aria-hidden />}
          summary={<span>{prTotalCount}</span>}
          expanded={prsExpanded}
          onToggle={togglePrs}
          separated={false}
        >
          <div data-thread-details-pr-list className="flex max-h-60 flex-col overflow-y-auto">
            <ThreadDetailsPrRow
              environmentId={threadRef.environmentId}
              pr={pr}
              number={number}
              reference={currentLink}
              status={displayed.status}
              project={rowProject}
              label={`#${number}${pr?.title.trim() ? `: ${pr.title}` : ""}`}
              onOpen={(event) => openPrLink(event, url)}
              onStopWatching={stopWatching(currentLink)}
              composerTarget={composerTarget}
              {...(onActed ? { onActed } : {})}
            />
            {restLinks.map((link) => (
              <LinkedPullRequestRow
                key={threadPullRequestKeyOf(link)}
                environmentId={threadRef.environmentId}
                projectId={serverThread?.projectId ?? null}
                link={link}
                onOpen={(event) => openPrLink(event, link.url)}
                onActed={onActed}
                onStopWatching={stopWatching(link)}
                composerTarget={composerTarget}
              />
            ))}
          </div>
        </ThreadDetailsCollapsibleSection>
      ) : null}

      {showIssues ? (
        <ThreadDetailsCollapsibleSection
          headingId="thread-details-issues-heading"
          bodyId="thread-details-issues-body"
          title={gt`Issues`}
          accessibleTitle={gt`Issues`}
          icon={<CircleDotIcon aria-hidden />}
          summary={<span>{linkedIssues.length}</span>}
          expanded={issuesExpanded}
          onToggle={toggleIssues}
          separated={showPullRequestsSection}
        >
          <div data-thread-details-issue-list className="flex max-h-56 flex-col overflow-y-auto">
            <ThreadDetailsIssueRows links={linkedIssues} threadRef={threadRef} showAll />
          </div>
        </ThreadDetailsCollapsibleSection>
      ) : null}
    </>
  );
}

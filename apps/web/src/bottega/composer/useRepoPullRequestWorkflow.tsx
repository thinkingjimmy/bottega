/**
 * [INPUT]: Matched current-branch PR metadata, repository VcsStatusResult, and environment projects.
 * [OUTPUT]: RepoPrWorkflow for GitActionsControl, an inline ThreadDetailsPrRow, and an anchored merge confirmation.
 * [POS]: Shares one PR lifecycle between the row and Git controls in each repository.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { useMessages } from "gt-react";
import type { ReactNode } from "react";

import { ThreadDetailsPrRow } from "~/components/chat/ThreadDetailsPrRow";
import { prStatusIndicator, useLinkedPullRequestStatus } from "~/components/ThreadStatusIndicators";
import type { ComposerThreadTarget } from "~/composerDraftStore";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import type { RepoPrWorkflow } from "./threadDetailsGitPrActions";
import type { MatchedCurrentBranchPr } from "./threadDetailsRepoPr";
import { usePullRequestLifecycle } from "./usePullRequestLifecycle";

const EMPTY_WORKFLOW: RepoPrWorkflow = {
  openPr: null,
  closedPr: null,
};

export interface RepoPullRequestWorkflowResult {
  readonly workflow: RepoPrWorkflow;
  readonly baseBranch: string | null;
  readonly prRowSlot: ReactNode;
  readonly mergeDialog: ReactNode;
}

export function useRepoPullRequestWorkflow(input: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
  readonly fallbackProject: EnvironmentProject | null;
  readonly environmentProjects: ReadonlyArray<EnvironmentProject>;
  readonly matchedPr: MatchedCurrentBranchPr | null;
  readonly gitStatus: VcsStatusResult | null | undefined;
  readonly showPrRow: boolean;
  readonly onActed?: (() => void) | undefined;
  readonly composerTarget?: ComposerThreadTarget | undefined;
}): RepoPullRequestWorkflowResult {
  const {
    environmentId,
    threadRef,
    projectId,
    fallbackProject,
    environmentProjects,
    matchedPr,
    gitStatus,
    showPrRow,
    onActed,
    composerTarget,
  } = input;
  const m = useMessages();
  const openPrLink = useOpenPrLink(threadRef);
  const watch = useAtomCommand(threadEnvironment.watchPullRequest, { reportFailure: true });
  const linkedStatus = useLinkedPullRequestStatus(
    environmentId,
    projectId,
    matchedPr?.link ?? null,
  );

  const hasUncommitted = Boolean(gitStatus?.hasWorkingTreeChanges);
  const hasUnpushed = !hasUncommitted && (gitStatus?.aheadCount ?? 0) > 0;
  const localUnsyncedWarning = hasUncommitted ? "uncommitted" : hasUnpushed ? "unpushed" : null;

  const lifecycle = usePullRequestLifecycle({
    environmentId,
    enabled: matchedPr !== null,
    url: matchedPr?.url,
    number: matchedPr?.number ?? null,
    linkedReference: matchedPr?.link ?? null,
    project: matchedPr?.project ?? null,
    fallbackProject,
    environmentProjects,
    fallbackProviderKind: gitStatus?.sourceControlProvider?.kind,
    fallbackState: matchedPr?.state ?? null,
    fallbackIsDraft: linkedStatus?.pr.isDraft ?? matchedPr?.statusPr?.isDraft,
    onActed,
    composerTarget,
    localUnsyncedWarning,
  });

  if (matchedPr === null) {
    return { workflow: EMPTY_WORKFLOW, baseBranch: null, prRowSlot: null, mergeDialog: null };
  }

  const { detail, mergeDialog } = lifecycle;

  const effectiveState = detail?.state ?? matchedPr.state;
  const isOpen = effectiveState === "open";
  const effectivePr = linkedStatus?.pr ?? matchedPr.statusPr ?? null;
  const effectiveTitle = detail?.title ?? effectivePr?.title ?? matchedPr.title;
  const status = prStatusIndicator(
    effectivePr,
    linkedStatus?.sourceControlProvider ?? gitStatus?.sourceControlProvider,
    m,
  );

  const stopWatching = (link: ThreadPullRequestLink | null) =>
    link?.watch === undefined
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

  const workflow: RepoPrWorkflow = {
    openPr: isOpen ? { number: matchedPr.number } : null,
    closedPr: !isOpen
      ? {
          number: matchedPr.number,
          state: effectiveState === "merged" ? "merged" : "closed",
        }
      : null,
  };

  const localWork = hasUncommitted || hasUnpushed || (gitStatus?.behindCount ?? 0) > 0;
  const prRowSlot = showPrRow ? (
    <ThreadDetailsPrRow
      environmentId={environmentId}
      pr={effectivePr}
      number={matchedPr.number}
      reference={lifecycle.linkRef}
      status={status}
      project={lifecycle.resolvedProject}
      label={`#${matchedPr.number}${effectiveTitle ? `: ${effectiveTitle}` : ""}`}
      onOpen={(event) => openPrLink(event, matchedPr.url)}
      onStopWatching={stopWatching(matchedPr.link)}
      composerTarget={composerTarget}
      lifecycle={lifecycle}
      hideMerge={isOpen && (localWork || !gitStatus)}
      {...(onActed ? { onActed } : {})}
    />
  ) : null;

  const baseBranch =
    detail?.baseBranch ?? (effectivePr?.baseRef || matchedPr.link?.snapshot?.baseBranch || null);
  return { workflow, baseBranch, prRowSlot, mergeDialog };
}

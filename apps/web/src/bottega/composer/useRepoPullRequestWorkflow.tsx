/**
 * [INPUT]: Matched current-branch PR metadata, repository VcsStatusResult, environment projects, and split-action visibility.
 * [OUTPUT]: Fused RepoPrWorkflow for GitActionsControl, inline ThreadDetailsPrRow sharing one lifecycle runner, and merge dialog.
 * [POS]: Bridges PR lifecycle state with GitActionsControl inside each repo block without duplicating runners or dialogs.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type {
  EnvironmentId,
  ProjectId,
  ScopedThreadRef,
  ThreadPullRequestLink,
  VcsStatusResult,
} from "@t3tools/contracts";
import { select, useGT, useMessages } from "gt-react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";

import { ThreadDetailsPrRow } from "~/components/chat/ThreadDetailsPrRow";
import { prStatusIndicator, useLinkedPullRequestStatus } from "~/components/ThreadStatusIndicators";
import type { ComposerThreadTarget } from "~/composerDraftStore";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import type { RepoPrPrimaryAction, RepoPrWorkflow } from "./threadDetailsGitPrActions";
import { formatLocalPrDeltaLabel, type MatchedCurrentBranchPr } from "./threadDetailsRepoPr";
import { usePullRequestLifecycle } from "./usePullRequestLifecycle";

const EMPTY_WORKFLOW: RepoPrWorkflow = {
  openPr: null,
  closedPr: null,
  syncedPrimaryAction: null,
};

export interface RepoPullRequestWorkflowResult {
  readonly workflow: RepoPrWorkflow;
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
  readonly splitActionVisible: boolean;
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
    splitActionVisible,
    onActed,
    composerTarget,
  } = input;
  const gt = useGT();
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
    onActed,
    composerTarget,
    localUnsyncedWarning,
  });

  if (matchedPr === null) {
    return { workflow: EMPTY_WORKFLOW, prRowSlot: null, mergeDialog: null };
  }

  const {
    detail,
    term,
    rowAction,
    actionPending,
    handoff,
    mergeMethodKey,
    startResolveConflicts,
    startFixChecks,
    markReady,
    openMergeConfirm,
    mergeDialog,
  } = lifecycle;

  const effectiveState = detail?.state ?? matchedPr.state;
  const isOpen = effectiveState === "open";
  const effectivePr = linkedStatus?.pr ?? matchedPr.statusPr ?? null;
  const effectiveTitle = detail?.title ?? effectivePr?.title ?? matchedPr.title;
  const status = prStatusIndicator(
    effectivePr,
    linkedStatus?.sourceControlProvider ?? gitStatus?.sourceControlProvider,
    m,
  );

  const syncedPrimaryAction: RepoPrPrimaryAction | null = !isOpen
    ? null
    : rowAction === "resolve"
      ? {
          kind: "resolve",
          label: gt({ context: "verb, resolves merge conflicts" })`Resolve`,
          pendingLabel: gt`Preparing...`,
          pending: handoff === "conflicts",
          disabled: actionPending || handoff !== null,
          destructive: true,
          tooltip:
            composerTarget === undefined
              ? gt`Check the branch out and resolve the conflicts in a new thread`
              : gt`Resolve the conflicts in this thread`,
          onRun: startResolveConflicts,
        }
      : rowAction === "ready"
        ? {
            kind: "ready",
            label: gt({ context: "verb, marks a draft pull request ready for review" })`Ready`,
            pendingLabel: gt`Marking...`,
            pending: actionPending,
            disabled: actionPending || handoff !== null,
            destructive: false,
            tooltip: gt`Mark this ${select(
              { term },
              {
                mr: "merge request",
                cr: "change request",
                other: "pull request",
              },
            )} as ready for review`,
            onRun: markReady,
          }
        : rowAction === "fix"
          ? {
              kind: "fix",
              label: gt({ context: "verb, fixes failing checks" })`Fix`,
              pendingLabel: gt({ context: "verb, fixes failing checks" })`Fix`,
              pending: handoff === "findings",
              disabled: actionPending || handoff !== null,
              destructive: true,
              tooltip:
                composerTarget === undefined
                  ? gt`Fix the failing checks in a new thread`
                  : gt`Fix the failing checks in this thread`,
              onRun: startFixChecks,
            }
          : rowAction === "merge"
            ? {
                kind: "merge",
                label: gt`Merge #${{ number: matchedPr.number }}`,
                pendingLabel: gt`Merging...`,
                pending: actionPending,
                disabled: actionPending || handoff !== null,
                destructive: false,
                tooltip: gt`Merge this ${select(
                  { term },
                  {
                    mr: "merge request",
                    cr: "change request",
                    other: "pull request",
                  },
                )} (${select(
                  { method: mergeMethodKey },
                  {
                    merge: "merge",
                    squash: "squash",
                    rebase: "rebase",
                    fastForward: "fast-forward",
                    other: "merge",
                  },
                )})`,
                onRun: openMergeConfirm,
              }
            : null;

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

  const openPr = (event?: ReactMouseEvent<HTMLElement>) => {
    if (event) {
      openPrLink(event, matchedPr.url);
      return;
    }
    const synthetic = new MouseEvent("click") as unknown as ReactMouseEvent<HTMLElement>;
    openPrLink(synthetic, matchedPr.url);
  };

  const localDeltaLabel = isOpen ? formatLocalPrDeltaLabel(gitStatus, m) : null;

  const workflow: RepoPrWorkflow = {
    openPr: isOpen
      ? {
          number: matchedPr.number,
          url: matchedPr.url,
          ...(effectiveTitle ? { title: effectiveTitle } : {}),
        }
      : null,
    closedPr: !isOpen
      ? {
          number: matchedPr.number,
          state: effectiveState === "merged" ? "merged" : "closed",
        }
      : null,
    syncedPrimaryAction,
    ...(isOpen && rowAction === "merge" ? { onMergeRemote: openMergeConfirm } : {}),
    onOpenPr: () => openPr(),
  };

  const splitHandlesRowAction =
    splitActionVisible && (!(hasUncommitted || hasUnpushed) || rowAction === "merge");

  const prRowSlot = showPrRow ? (
    <ThreadDetailsPrRow
      environmentId={environmentId}
      pr={effectivePr}
      number={matchedPr.number}
      reference={lifecycle.linkRef}
      status={status}
      project={lifecycle.resolvedProject}
      label={`#${matchedPr.number}${effectiveTitle ? `: ${effectiveTitle}` : ""}`}
      onOpen={(event) => openPr(event)}
      onStopWatching={stopWatching(matchedPr.link)}
      composerTarget={composerTarget}
      lifecycle={lifecycle}
      hideTrailingAction={isOpen && splitHandlesRowAction}
      metaBadge={
        localDeltaLabel ? (
          <span className="shrink-0 font-mono text-2xs font-medium text-warning">
            {localDeltaLabel}
          </span>
        ) : null
      }
      {...(onActed ? { onActed } : {})}
    />
  ) : null;

  return { workflow, prRowSlot, mergeDialog };
}

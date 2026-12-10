/**
 * [INPUT]: Environment id, PR URL/link/number, project context, optional local unsynced warning, and composer handoff target.
 * [OUTPUT]: Shared PR detail/checks state, single action runner (merge/ready/fix/resolve), and merge confirmation dialog.
 * [POS]: Single source of truth for PR lifecycle actions shared by ThreadDetailsPrRow and useRepoPullRequestWorkflow.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolvePullRequestDetailChecks } from "@t3tools/client-runtime/pull-request-checks";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { selectEnvironmentQueryData } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type {
  EnvironmentId,
  ProjectId,
  PullRequestDetail,
  PullRequestRef,
  SourceControlProviderKind,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { select, T, useGT } from "gt-react";
import { useState, type ReactNode } from "react";

import {
  changeRequestTermKind,
  type ChangeRequestTermKind,
} from "~/components/pullRequest/changeRequestTerm";
import {
  allowedPullRequestMergeMethods,
  buildFixFindingsHandoff,
  buildResolveConflictsPrompt,
  classifyPullRequestChecks,
  isPullRequestConflicting,
  resolvePullRequestMergeMethod,
  resolveThreadPanelPullRequestAction,
} from "~/components/pullRequest/pullRequestDetail.logic";
import { pullRequestChecksState } from "~/components/pullRequest/pullRequestPresentation";
import {
  usePullRequestActionRunner,
  usePullRequestDefaultMergeMethodResolver,
  usePullRequestHandoffs,
  writeHandoffToComposer,
  type PullRequestThreadTask,
} from "~/components/pullRequest/usePullRequestActions";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import type { ComposerThreadTarget } from "~/composerDraftStore";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { usePullRequestChecksRefresh } from "~/hooks/usePullRequestChecksRefresh";
import { useServerConfigs } from "~/state/entities";
import { pullRequestEnvironment } from "~/state/pullRequests";
import {
  useEnvironmentQueryIsNewer,
  useEnvironmentQueryRefresh,
  useEnvironmentQuerySelector,
} from "~/state/query";
import { useUiStateStore } from "~/uiStateStore";

import { resolvePullRequestReferenceAndProject } from "./threadDetailsRepoPr";

// A null checks response is settled; polling cannot find checks.
const isSettledWithoutChecks = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result._tag === "Success" && result.value === null;

export interface PullRequestLifecycle {
  readonly reference: PullRequestRef | null;
  readonly resolvedProject: EnvironmentProject | null;
  readonly linkRef: Pick<PullRequestRef, "host" | "repository" | "number"> | null;
  readonly detail: PullRequestDetail | null;
  readonly terminology: ReturnType<typeof sourceControlClients.get>["changeRequest"];
  readonly term: ChangeRequestTermKind;
  readonly conflicting: boolean;
  readonly checksState: ReturnType<typeof classifyPullRequestChecks>;
  readonly checksRollup: ReturnType<typeof pullRequestChecksState> | null;
  readonly rowAction: ReturnType<typeof resolveThreadPanelPullRequestAction>;
  readonly actionPending: boolean;
  readonly handoff: string | null;
  readonly mergeMethodKey: string;
  readonly startResolveConflicts: () => void;
  readonly startFixChecks: () => void;
  readonly markReady: () => void;
  readonly openMergeConfirm: () => void;
  readonly mergeDialog: ReactNode;
}

export function usePullRequestLifecycle(input: {
  readonly environmentId: EnvironmentId;
  readonly enabled?: boolean | undefined;
  readonly url?: string | null | undefined;
  readonly number: number | null;
  readonly linkedReference?:
    | Pick<PullRequestRef, "host" | "repository" | "number">
    | null
    | undefined;
  readonly project: EnvironmentProject | null;
  readonly fallbackProject?: EnvironmentProject | null | undefined;
  readonly environmentProjects?: ReadonlyArray<EnvironmentProject> | undefined;
  readonly fallbackProviderKind?: SourceControlProviderKind | undefined;
  readonly fallbackState?: "open" | "merged" | "closed" | null | undefined;
  readonly onActed?: (() => void) | undefined;
  readonly composerTarget?: ComposerThreadTarget | undefined;
  readonly localUnsyncedWarning?: "uncommitted" | "unpushed" | null | undefined;
}): PullRequestLifecycle {
  const {
    environmentId,
    enabled = true,
    url,
    number,
    linkedReference,
    project,
    fallbackProject,
    environmentProjects,
    fallbackProviderKind,
    fallbackState,
    onActed,
    composerTarget,
    localUnsyncedWarning = null,
  } = input;
  const gt = useGT();
  const serverConfigs = useServerConfigs();
  const supportsPullRequests = serverConfigs.get(environmentId) !== undefined;
  const resolved =
    enabled && supportsPullRequests && number !== null
      ? resolvePullRequestReferenceAndProject({
          url,
          number,
          linkedReference,
          project,
          fallbackProject,
          environmentProjects,
        })
      : { reference: null, project: project ?? fallbackProject ?? null, linkRef: null };
  const reference = resolved.reference;
  const resolvedProject = resolved.project;

  const detailAtom =
    reference === null
      ? null
      : pullRequestEnvironment.detail({
          environmentId,
          input: { ...reference, allowStale: false },
        });
  // Select query parts because polling rebuilds unchanged results.
  const detailData = useEnvironmentQuerySelector(detailAtom, selectEnvironmentQueryData);
  const detailQuery = useEnvironmentQueryRefresh(detailAtom);
  const supportsChecks =
    serverConfigs.get(environmentId)?.environment.capabilities.pullRequestChecks === true;
  const checksAtom =
    supportsChecks && reference !== null && detailData !== null
      ? pullRequestEnvironment.checks({ environmentId, input: reference })
      : null;
  const checksData = useEnvironmentQuerySelector(checksAtom, selectEnvironmentQueryData);
  const checksSettledEmpty = useEnvironmentQuerySelector(checksAtom, isSettledWithoutChecks);
  const checksQuery = useEnvironmentQueryRefresh(checksAtom);
  const checksAreNewer = useEnvironmentQueryIsNewer(checksAtom, detailAtom);
  const detail = resolvePullRequestDetailChecks(detailData, checksData, checksAreNewer);

  const terminology = sourceControlClients.get(
    detail?.provider ?? fallbackProviderKind ?? resolvedProject?.repositoryIdentity?.provider,
  ).changeRequest;
  const term = changeRequestTermKind(terminology);

  const open = reference !== null && (detail?.state ?? fallbackState) === "open";
  const refreshKey = `${environmentId}:${resolvedProject?.id}:${reference?.host}:${reference?.repository}:${number}`;
  useLiveRefresh(
    () => {
      if (!detailQuery.isPending()) detailQuery.refresh();
    },
    { enabled: enabled && open, key: `workspace-pr:${refreshKey}`, intervalMs: 10 * 60_000 },
  );
  usePullRequestChecksRefresh({
    refresh: () => {
      if (!checksQuery.isPending() && !detailQuery.isPending()) checksQuery.refresh();
    },
    enabled: enabled && open && supportsChecks && !checksSettledEmpty,
    key: `workspace-pr-checks:${refreshKey}`,
    checks: detail?.checks ?? [],
  });

  const [armedMergeHead, setArmedMergeHead] = useState<string>();
  const { actionPending, pendingAction, perform } = usePullRequestActionRunner({
    environmentId,
    reference,
    // The row shows no diff, so a merge lands the head it had when the confirmation opened.
    headSha: armedMergeHead ?? detail?.headSha,
    terminology,
    onSuccess: () => {
      checksQuery.refresh();
      onActed?.();
    },
    // A refused merge usually means the row is stale, so show what the host has now.
    onFailure: () => detailQuery.refresh(),
  });
  const { handoff, startHandoff } = usePullRequestHandoffs({ environmentId, detail });
  const lastSelectedMergeMethod = useUiStateStore((state) => state.pullRequestMergeMethod);
  const resolveProjectDefaultMergeMethod = usePullRequestDefaultMergeMethodResolver(
    environmentId,
    (resolvedProject?.id as ProjectId | undefined) ?? null,
  );
  const [confirmingMerge, setConfirmingMerge] = useState(false);

  const rowAction =
    pendingAction === "ready" || pendingAction === "merge"
      ? pendingAction
      : resolveThreadPanelPullRequestAction(detail);
  if (confirmingMerge && rowAction !== "merge") {
    setConfirmingMerge(false);
  }
  const conflicting = isPullRequestConflicting(detail);
  const checksState = detail === null ? "none" : classifyPullRequestChecks(detail.checks);
  const checksRollup = detail === null ? null : pullRequestChecksState(detail.checks);
  const selectedMergeMethod = resolvePullRequestMergeMethod(
    allowedPullRequestMergeMethods(detail),
    null,
    resolveProjectDefaultMergeMethod(),
    lastSelectedMergeMethod,
  );
  const mergeMethodKey =
    selectedMergeMethod === "fast-forward" ? "fastForward" : selectedMergeMethod;

  const handOff = (kind: "conflicts" | "findings", task: PullRequestThreadTask) => {
    if (composerTarget === undefined) {
      void startHandoff(kind, task);
      return;
    }
    writeHandoffToComposer(composerTarget, task);
    toastManager.add({
      type: "success",
      title: gt`Added to the composer`,
      description: gt`The task is in the composer. Read it over, then send.`,
    });
  };

  const startResolveConflicts = () => {
    if (detail === null) return;
    handOff("conflicts", {
      prompt: buildResolveConflictsPrompt({
        number: detail.number,
        url: detail.url,
        headBranch: detail.headBranch,
        baseBranch: detail.baseBranch,
        inThisThread: composerTarget !== undefined,
      }),
    });
  };

  const startFixChecks = () => {
    if (detail === null) return;
    handOff(
      "findings",
      buildFixFindingsHandoff({
        number: detail.number,
        title: detail.title,
        url: detail.url,
        headBranch: detail.headBranch,
        baseBranch: detail.baseBranch,
        state: detail.state,
        isDraft: detail.isDraft,
        reviewThreads: [],
        comments: [],
        checks: detail.checks,
        commentsTruncated: false,
        inThisThread: composerTarget !== undefined,
      }),
    );
  };

  const openMergeConfirm = () => {
    setArmedMergeHead(detail?.headSha);
    setConfirmingMerge(true);
  };

  const markReady = () => {
    void perform("ready");
  };

  const mergeDialog =
    enabled && rowAction === "merge" && number !== null ? (
      <AlertDialog open={confirmingMerge} onOpenChange={(isOpen) => setConfirmingMerge(isOpen)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {gt`Merge ${select(
                { term },
                {
                  mr: "merge request",
                  cr: "change request",
                  other: "pull request",
                },
              )}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {gt`This merges #${{ number }} using ${select(
                { method: mergeMethodKey },
                {
                  merge: "merge",
                  squash: "squash",
                  rebase: "rebase",
                  fastForward: "fast-forward",
                  other: "merge",
                },
              )}.`}
              {localUnsyncedWarning === "uncommitted" ? (
                <span className="mt-2 block text-warning">
                  <T>
                    Local uncommitted changes will not be included. Only commits already pushed to
                    this pull request will be merged.
                  </T>
                </span>
              ) : localUnsyncedWarning === "unpushed" ? (
                <span className="mt-2 block text-warning">
                  <T>
                    Local unpushed commits will not be included. Only commits already pushed to this
                    pull request will be merged.
                  </T>
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              size="sm"
              disabled={actionPending}
              onClick={() => {
                setConfirmingMerge(false);
                void perform("merge", selectedMergeMethod);
              }}
            >
              <T context="verb, merges a pull request">Merge</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    ) : null;

  return {
    reference,
    resolvedProject,
    linkRef: resolved.linkRef,
    detail,
    terminology,
    term,
    conflicting,
    checksState,
    checksRollup,
    rowAction,
    actionPending,
    handoff,
    mergeMethodKey,
    startResolveConflicts,
    startFixChecks,
    markReady,
    openMergeConfirm,
    mergeDialog,
  };
}

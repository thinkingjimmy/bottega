/**
 * [INPUT]: Environment id, PR URL/link/number, project context, optional local unsynced warning, and composer handoff target.
 * [OUTPUT]: Shared PR detail/checks state, action runner, and anchored merge confirmation.
 * [POS]: Single source of truth for PR lifecycle actions shared by ThreadDetailsPrRow and useRepoPullRequestWorkflow.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolvePullRequestDetailChecks } from "@t3tools/client-runtime/pull-request-checks";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { selectEnvironmentQueryData } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestDetail, PullRequestRef } from "@t3tools/contracts/pullRequest";
import type { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { select, T, useGT } from "gt-react";
import { ArrowRightIcon, GitBranchIcon } from "~/bottega/icons";
import { useRef, useState, type ReactNode } from "react";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import {
  changeRequestTermKind,
  type ChangeRequestTermKind,
} from "~/components/pullRequest/changeRequestTerm";
import { allowedPullRequestMergeMethods } from "@t3tools/client-runtime/pull-request-actions";
import {
  buildFixFindingsHandoff,
  buildResolveConflictsPrompt,
  classifyPullRequestChecks,
  isPullRequestConflicting,
  resolveBaseFreshness,
  resolvePullRequestMergeMethod,
  resolveThreadPanelPullRequestAction,
} from "~/components/pullRequest/pullRequestDetail.logic";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { pullRequestChecksState } from "~/components/pullRequest/pullRequestPresentation";
import {
  usePullRequestActionRunner,
  usePullRequestDefaultMergeMethodResolver,
  usePullRequestHandoffs,
  writeHandoffToComposer,
  type PullRequestThreadTask,
} from "~/components/pullRequest/usePullRequestActions";
import { Button } from "~/components/ui/button";
import { Popover, PopoverClose, PopoverPopup, PopoverTitle } from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { toastManager } from "~/components/ui/toast";
import type { ComposerThreadTarget } from "~/composerDraftStore";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { usePullRequestChecksRefresh } from "~/hooks/usePullRequestChecksRefresh";
import { useServerConfigs } from "~/state/entities";
import { pullRequestEnvironment, useSharedPullRequestSummary } from "~/state/pullRequests";
import {
  useEnvironmentQueryIsNewer,
  useEnvironmentQueryRefresh,
  useEnvironmentQuerySelector,
} from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useUiStateStore } from "~/uiStateStore";

import { resolvePullRequestReferenceAndProject } from "./threadDetailsRepoPr";

// A null checks response is settled; polling cannot find checks.
const isSettledWithoutChecks = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result._tag === "Success" && result.value === null;

const isFailed = (result: AsyncResult.AsyncResult<unknown, unknown>) => result._tag === "Failure";

const detailReadAt = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result._tag === "Success" ? result.timestamp : 0;

const isLoadingDetail = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result._tag === "Initial" && result.waiting;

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
  readonly rowAction:
    | ReturnType<typeof resolveThreadPanelPullRequestAction>
    | "update"
    | "retry"
    | "merge-failed";
  readonly refresh: () => void;
  readonly updateBranch: () => void;
  readonly canUpdate: boolean;
  readonly canWrite: boolean;
  readonly checkingMerge: boolean;
  readonly mergeBlockedReason: string | null;
  readonly actionPending: boolean;
  readonly handoff: string | null;
  readonly mergeMethodKey: string;
  readonly startResolveConflicts: () => void;
  readonly startFixChecks: () => void;
  readonly markReady: () => void;
  readonly openMergeConfirm: (anchor: HTMLElement) => void;
  readonly localUnsyncedWarning: "uncommitted" | "unpushed" | null;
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
  readonly fallbackIsDraft?: boolean | undefined;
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
    fallbackIsDraft,
    onActed,
    composerTarget,
    localUnsyncedWarning = null,
  } = input;
  const gt = useGT();
  const serverConfigs = useServerConfigs();
  const canWrite = useEnvironmentScope(enabled ? environmentId : null, AuthSourceControlWriteScope);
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
  const loadingDetail = useEnvironmentQuerySelector(detailAtom, isLoadingDetail);
  const detailTimestamp = useEnvironmentQuerySelector(detailAtom, detailReadAt);
  const detailFailed = useEnvironmentQuerySelector(detailAtom, isFailed);
  const detailQuery = useEnvironmentQueryRefresh(detailAtom);
  const summary = useSharedPullRequestSummary(environmentId, reference, {
    restoreDetail: loadingDetail,
  });
  const knownOpen = (fallbackState ?? summary?.state) === "open";
  const supportsChecks =
    serverConfigs.get(environmentId)?.environment.capabilities.pullRequestChecks === true;
  // The detail read primes the host checks cache before polling begins.
  const checksAtom =
    supportsChecks && reference !== null && detailData?.state === "open"
      ? pullRequestEnvironment.checks({ environmentId, input: reference })
      : null;
  const checksData = useEnvironmentQuerySelector(checksAtom, selectEnvironmentQueryData);
  const checksSettledEmpty = useEnvironmentQuerySelector(checksAtom, isSettledWithoutChecks);
  const checksQuery = useEnvironmentQueryRefresh(checksAtom);
  const checksAreNewer = useEnvironmentQueryIsNewer(checksAtom, detailAtom);
  const checked = resolvePullRequestDetailChecks(detailData, checksData, checksAreNewer);
  // A newer review may arrive through the linked PR or the PR list while the panel stays open.
  const newerSummary =
    checked &&
    summary &&
    summary.observedAt !== undefined &&
    summary.observedAt > (checked.observedAt ?? 0) &&
    (!summary.headSha || !checked.headSha || summary.headSha === checked.headSha);
  const detail =
    newerSummary && summary.reviewDecision !== undefined && checked
      ? { ...checked, reviewDecision: summary.reviewDecision }
      : checked;
  const reviewBlocked =
    detail?.reviewDecision === "review-required" || detail?.reviewDecision === "changes-requested";
  // A cached summary reserves the button while detail verifies the permission and head.
  const checkingMerge =
    loadingDetail &&
    canWrite &&
    knownOpen &&
    !fallbackIsDraft &&
    !summary?.isDraft &&
    summary?.mergeability !== "conflicting" &&
    summary?.reviewDecision !== "changes-requested" &&
    summary?.reviewDecision !== "review-required" &&
    summary?.state === "open" &&
    summary.checksState === "passing";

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
    {
      enabled: enabled && open,
      key: `workspace-pr:${refreshKey}`,
      intervalMs: reviewBlocked ? 60_000 : 10 * 60_000,
    },
  );
  usePullRequestChecksRefresh({
    refresh: () => {
      if (!checksQuery.isPending() && !detailQuery.isPending()) checksQuery.refresh();
    },
    enabled: enabled && open && checksAtom !== null && !checksSettledEmpty,
    key: `workspace-pr-checks:${refreshKey}`,
    checks: detail?.checks ?? [],
  });

  const mergeAnchor = useRef<HTMLElement>(null);
  const [confirmation, setConfirmation] = useState<{
    readonly scope: string;
    readonly headSha: string;
  } | null>(null);
  const [rejectedMerge, setRejectedMerge] = useState<{ key: string; timestamp: number } | null>(
    null,
  );
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { actionPending, pendingAction, perform } = usePullRequestActionRunner({
    environmentId,
    reference,
    // A background refresh cannot retarget an open confirmation.
    headSha: confirmation?.headSha,
    terminology,
    onSuccess: () => {
      checksQuery.refresh();
      onActed?.();
    },
    // A refused merge usually means the row is stale, so show what the host has now.
    onFailure: (action) => {
      if (action === "merge") setRejectedMerge({ key: refreshKey, timestamp: detailTimestamp });
      detailQuery.refresh();
    },
  });
  const { handoff, startHandoff } = usePullRequestHandoffs({ environmentId, detail });
  const lastSelectedMergeMethod = useUiStateStore((state) => state.pullRequestMergeMethod);
  const resolveProjectDefaultMergeMethod = usePullRequestDefaultMergeMethodResolver(
    environmentId,
    (resolvedProject?.id as ProjectId | undefined) ?? null,
  );
  const canUpdate =
    canWrite &&
    !detailFailed &&
    detail !== null &&
    resolveBaseFreshness(detail)?.methods.includes("merge") === true;
  const resolveAction = (): PullRequestLifecycle["rowAction"] => {
    if (pendingAction === "ready" || pendingAction === "merge") return pendingAction;
    if (pendingAction === "update-branch") return "update";
    if (reference && detailFailed) return "retry";
    if (!canWrite) return null;
    const suggested = resolveThreadPanelPullRequestAction(detail);
    if (suggested !== "merge") return suggested;
    if (reviewBlocked) return null;
    if (!detail?.headSha) return "retry";
    if (rejectedMerge?.key === refreshKey && rejectedMerge.timestamp === detailTimestamp)
      return "merge-failed";
    return "merge";
  };
  const rowAction = resolveAction();
  const mergeBlockedReason =
    rowAction === "merge" && detail?.unresolvedThreadsBlockMerge
      ? gt`Resolve all threads before merging`
      : null;
  const conflicting = isPullRequestConflicting(detail);
  const checksState = detail === null ? "none" : classifyPullRequestChecks(detail.checks);
  const checksRollup = detail === null ? null : pullRequestChecksState(detail.checks);
  const selectedMergeMethod = resolvePullRequestMergeMethod(
    detail ? allowedPullRequestMergeMethods(detail) : [],
    null,
    resolveProjectDefaultMergeMethod(),
    lastSelectedMergeMethod,
  );
  const mergeMethodKey =
    selectedMergeMethod === "fast-forward" ? "fastForward" : selectedMergeMethod;
  const mergeScope = JSON.stringify([
    refreshKey,
    detail?.baseBranch,
    selectedMergeMethod,
    localUnsyncedWarning,
  ]);
  if (
    confirmation &&
    (rowAction !== "merge" || mergeBlockedReason !== null || confirmation.scope !== mergeScope)
  ) {
    setConfirmation(null);
  }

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

  const openMergeConfirm = (anchor: HTMLElement) => {
    if (rowAction !== "merge" || mergeBlockedReason !== null || !detail?.headSha || actionPending)
      return;
    if (confirmation && anchor === mergeAnchor.current) {
      setConfirmation(null);
      return;
    }
    mergeAnchor.current = anchor;
    setConfirmation({ scope: mergeScope, headSha: detail.headSha });
  };

  const markReady = () => {
    void perform("ready");
  };

  const mergeDialog =
    enabled && rowAction === "merge" && number !== null ? (
      <Popover
        open={confirmation !== null}
        onOpenChange={(open, details) => {
          if (open) return;
          // A press on the merge button toggles it on click, after pointerdown and focus.
          const target =
            details.reason === "focus-out"
              ? (details.event as FocusEvent).relatedTarget
              : details.reason === "outside-press"
                ? details.event.target
                : null;
          if (
            target instanceof Node &&
            mergeAnchor.current?.contains(target) &&
            mergeAnchor.current.getAttribute("aria-haspopup") === "dialog"
          ) {
            details.cancel();
            return;
          }
          setConfirmation(null);
        }}
      >
        <PopoverPopup
          anchor={mergeAnchor}
          align="end"
          side="top"
          width="sm"
          padding="compact"
          initialFocus={cancelRef}
          finalFocus={mergeAnchor}
        >
          <PopoverTitle>{gt`Merge #${{ number }}`}</PopoverTitle>
          <p className="mt-1 text-xs text-muted-foreground">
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
          </p>
          {detail ? (
            <div dir="ltr" className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs">
              <GitBranchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 wrap-anywhere">{detail.headBranch}</span>
              <Tooltip>
                <TooltipTrigger render={<code className="text-muted-foreground" />}>
                  {confirmation?.headSha.slice(0, 8)}
                </TooltipTrigger>
                <TooltipPopup>{confirmation?.headSha}</TooltipPopup>
              </Tooltip>
              <ArrowRightIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              <span className="max-w-1/2 shrink-0 wrap-anywhere">{detail.baseBranch}</span>
            </div>
          ) : null}
          <div className="mt-3 flex items-center justify-end gap-1">
            <PopoverClose render={<Button ref={cancelRef} variant="ghost" size="xs" />}>
              <T>Cancel</T>
            </PopoverClose>
            <ThreadDetailsControl
              type="button"
              part="prAction"
              tone="success"
              disabled={actionPending || confirmation === null}
              onClick={() => {
                if (confirmation === null || confirmation.scope !== mergeScope) return;
                setConfirmation(null);
                void perform("merge", selectedMergeMethod);
              }}
            >
              <PullRequestGlyph.merge aria-hidden className="size-3.5" />
              <T>Confirm merge</T>
            </ThreadDetailsControl>
          </div>
        </PopoverPopup>
      </Popover>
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
    refresh: () => {
      detailQuery.refresh();
      if (checksAtom !== null) checksQuery.refresh();
    },
    canUpdate,
    updateBranch: () => {
      if (canUpdate && !actionPending) void perform("update-branch", undefined, "merge");
    },
    canWrite,
    checkingMerge,
    mergeBlockedReason,
    actionPending,
    handoff,
    mergeMethodKey,
    startResolveConflicts,
    startFixChecks,
    markReady,
    openMergeConfirm,
    localUnsyncedWarning,
    mergeDialog,
  };
}

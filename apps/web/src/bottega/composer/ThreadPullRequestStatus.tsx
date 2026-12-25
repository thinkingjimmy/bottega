/**
 * [INPUT]: A live PR lifecycle, its link and the current checkout's local work.
 * [OUTPUT]: A clickable PR status (checks popover or PR details), a trailing action only for write/retry steps, and any optional branch update.
 * [POS]: Shared by linked PRs and the checked-out branch in thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T, useGT, useMessages } from "gt-react";
import {
  CircleDashedIcon,
  LockKeyholeIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  ClockIcon,
  GitBranchIcon,
  GitCompareIcon,
  MessageCircleIcon,
  SyncIcon,
  RotateCcwIcon,
  WrenchIcon,
} from "~/bottega/icons";
import { useRef, type MouseEvent } from "react";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import {
  PullRequestChecksBody,
  PullRequestChecksPopover,
} from "~/components/pullRequest/PullRequestChecksPopover";
import { pullRequestChecksCountLabel } from "~/components/pullRequest/pullRequestPresentation";
import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import type { PullRequestLifecycle } from "./usePullRequestLifecycle";

type Action = "ready" | "fix" | "resolve" | "update" | "merge" | "retry";
type Open = (event: MouseEvent<HTMLElement>) => void;

function usePresentation(lifecycle: PullRequestLifecycle, fallback: string | undefined) {
  const gt = useGT();
  const messages = useMessages();
  const { detail, rowAction, checkingMerge, checksRollup, actionPending } = lifecycle;
  const status = (
    label: string,
    Icon: LucideIcon,
    color: string,
    action: Action | null,
    checks = false,
  ) => ({ label, Icon, color, action, checks });
  const muted = "text-muted-foreground";
  const warning = "text-warning-foreground";
  const success = "text-success-foreground";
  if (rowAction === "merge-failed")
    return status(gt`Merge failed`, TriangleAlertIcon, "text-destructive", "retry");
  if (rowAction === "retry")
    return status(gt`Status out of date`, TriangleAlertIcon, warning, "retry");
  if (checkingMerge)
    return status(gt`Checking merge requirements`, CircleDashedIcon, muted, "merge");
  if (!detail) return status(fallback ?? gt`Loading...`, CircleDashedIcon, muted, null);
  const branch = detail.baseBranch;
  if (detail.state === "merged")
    return status(
      gt`Merged into ${{ branch }}`,
      PullRequestGlyph.merged,
      "text-purple-600 dark:text-purple-400",
      null,
    );
  if (detail.state === "closed") return status(gt`Closed`, PullRequestGlyph.closed, muted, null);
  if (actionPending && rowAction === "merge")
    return status(gt`Waiting for the host`, ClockIcon, muted, "merge");
  if (!lifecycle.canWrite) return status(gt`Read only`, LockKeyholeIcon, muted, null);
  if (rowAction === "resolve")
    return status(gt`Conflicts with ${{ branch }}`, TriangleAlertIcon, warning, "resolve");
  if (detail.isDraft)
    return rowAction === "ready"
      ? status(gt`Draft`, PullRequestGlyph.draft, muted, "ready")
      : status(gt`Draft · Read only`, PullRequestGlyph.draft, muted, null);
  if (checksRollup === "failing" || checksRollup === "pending") {
    const failed = checksRollup === "failing";
    return status(
      pullRequestChecksCountLabel(detail.checks, messages) ?? gt`Checks`,
      failed ? TriangleAlertIcon : ClockIcon,
      failed ? "text-destructive" : warning,
      failed ? "fix" : null,
      true,
    );
  }
  if (detail.reviewDecision === "changes-requested")
    return status(gt`Changes requested`, MessageCircleIcon, warning, null);
  if (detail.reviewDecision === "review-required")
    return status(gt`Awaiting approval`, ClockIcon, muted, null);
  if (rowAction === "update") return status(gt`Behind ${{ branch }}`, SyncIcon, warning, "update");
  if (rowAction !== "merge")
    return detail.viewerPermissions.actions.includes("merge")
      ? status(gt`Merge restricted`, LockKeyholeIcon, muted, null)
      : status(gt`No merge permission`, LockKeyholeIcon, muted, null);
  const passed = checksRollup === "passing";
  const label = !passed
    ? gt`No required checks`
    : detail.reviewDecision === "approved"
      ? gt`Checks and reviews passed`
      : gt`Checks passed`;
  return status(label, CircleCheckIcon, success, "merge", passed);
}

function PrAction({
  action,
  lifecycle,
  inThread,
}: {
  action: Action;
  lifecycle: PullRequestLifecycle;
  inThread: boolean;
}) {
  const gt = useGT();
  const { detail, checkingMerge, actionPending, handoff } = lifecycle;
  const busy = actionPending || handoff !== null;
  const choices = {
    ready: [
      CheckIcon,
      gt`Mark ready`,
      lifecycle.markReady,
      gt`Mark this draft as ready for review?`,
    ],
    resolve: [
      GitCompareIcon,
      gt`Resolve conflicts`,
      lifecycle.startResolveConflicts,
      inThread
        ? gt`Resolve the conflicts in this thread`
        : gt`Check the branch out and resolve the conflicts in a new thread`,
    ],
    fix: [
      WrenchIcon,
      gt`Fix checks`,
      lifecycle.startFixChecks,
      inThread
        ? gt`Fix the failing checks in this thread`
        : gt`Fix the failing checks in a new thread`,
    ],
    update: [
      SyncIcon,
      gt`Update branch`,
      lifecycle.updateBranch,
      gt`Merge ${{ base: detail?.baseBranch ?? "" }} into ${{ head: detail?.headBranch ?? "" }} and rerun checks?`,
    ],
    merge: [
      PullRequestGlyph.merge,
      busy ? gt`Merging...` : gt({ context: "verb, merges a pull request" })`Merge`,
    ],
    retry: [RotateCcwIcon, gt`Retry`],
  } as const;
  const [Icon, label, confirm, description] = choices[action];
  const tone =
    action === "merge" && !checkingMerge
      ? "success"
      : action === "fix"
        ? "destructive"
        : action === "resolve"
          ? "warning"
          : "primary";
  const contents = (
    <>
      {busy || checkingMerge ? (
        <Spinner size="sm" aria-hidden />
      ) : (
        <Icon aria-hidden className="size-3.5" />
      )}
      <span className="truncate">{label}</span>
    </>
  );
  const trigger = (
    <ThreadDetailsControl
      part="prAction"
      tone={tone}
      className="ms-auto max-w-[52%]"
      disabled={busy || checkingMerge}
      aria-busy={busy || checkingMerge || undefined}
    />
  );
  if (confirm)
    return (
      <Popover>
        <PopoverTrigger render={trigger}>{contents}</PopoverTrigger>
        <PopoverPopup align="end" side="top" width="sm" padding="compact">
          <PopoverTitle>{label}</PopoverTitle>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          <div className="mt-3 flex justify-end gap-1">
            <PopoverClose render={<Button variant="ghost" size="xs" />}>
              <T>Cancel</T>
            </PopoverClose>
            <PopoverClose
              render={
                <ThreadDetailsControl
                  part="prAction"
                  tone={tone}
                  disabled={busy}
                  onClick={confirm}
                />
              }
            >
              {contents}
            </PopoverClose>
          </div>
        </PopoverPopup>
      </Popover>
    );
  const mergeBlockedReason = action === "merge" ? lifecycle.mergeBlockedReason : null;
  const actionButton = (
    <ThreadDetailsControl
      part="prAction"
      tone={tone}
      className="ms-auto max-w-[52%]"
      disabled={busy || checkingMerge}
      aria-busy={busy || checkingMerge || undefined}
      aria-disabled={mergeBlockedReason !== null || undefined}
      aria-description={mergeBlockedReason ?? undefined}
      aria-haspopup={action === "merge" && mergeBlockedReason === null ? "dialog" : undefined}
      onClick={
        mergeBlockedReason !== null
          ? undefined
          : action === "merge"
            ? (event) => lifecycle.openMergeConfirm(event.currentTarget)
            : lifecycle.refresh
      }
    >
      {contents}
    </ThreadDetailsControl>
  );
  if (mergeBlockedReason !== null) {
    return <SharedTooltipTrigger render={actionButton} label={mergeBlockedReason} />;
  }
  return actionButton;
}

export function ThreadPullRequestStatus({
  lifecycle,
  number,
  fallback,
  hideAction,
  hideMerge,
  otherBranch,
  onOpen,
  inThread,
}: {
  lifecycle: PullRequestLifecycle;
  number: number;
  fallback: string | undefined;
  hideAction: boolean;
  hideMerge: boolean;
  otherBranch: string | null;
  onOpen: Open;
  inThread: boolean;
}) {
  const gt = useGT();
  const { detail, checksRollup } = lifecycle;
  const presentation = usePresentation(lifecycle, fallback);
  const { label, color, Icon, action, checks } =
    otherBranch && detail?.state !== "closed" && detail?.state !== "merged"
      ? {
          label: otherBranch,
          color: "text-muted-foreground",
          Icon: GitBranchIcon,
          action: null,
          checks: false,
        }
      : presentation;
  const anchor = useRef<HTMLButtonElement>(null);
  const remoteOnly = Boolean(
    hideMerge && action === "merge" && lifecycle.localUnsyncedWarning && detail,
  );
  const opensChecks = !remoteOnly && Boolean(checks && checksRollup && detail);
  const showAction = action !== null && !hideAction && !(hideMerge && action === "merge");
  const disclosure = showAction ? null : remoteOnly || opensChecks ? "popover" : "detail";
  const contents = (
    <>
      <Icon aria-hidden className={cn("size-3.5", color)} />
      <SharedTooltipTrigger
        render={<span className="min-w-0 truncate">{label}</span>}
        label={label}
      />
      {disclosure === "popover" ? (
        <ChevronDownIcon aria-hidden className="size-3 text-muted-foreground/75" />
      ) : disclosure === "detail" ? (
        <ChevronRightIcon aria-hidden className="size-3 text-muted-foreground/75 rtl:rotate-180" />
      ) : null}
    </>
  );
  const status = <ThreadDetailsControl part="status" />;
  const showUpdate = !hideAction && lifecycle.canUpdate && lifecycle.rowAction !== "update";
  const rowClass =
    "col-span-full mt-0.5 flex min-w-0 items-center gap-1.5 ps-4 pe-2 text-xs text-muted-foreground @[18rem]/pr:col-span-2 @[18rem]/pr:col-start-2 @[18rem]/pr:ps-0";
  return (
    <>
      <div className={rowClass} aria-live="polite">
        <span aria-hidden className="shrink-0 tabular-nums">
          #{number}
        </span>
        {remoteOnly && detail ? (
          <Popover>
            <PopoverTrigger ref={anchor} render={status}>
              {contents}
            </PopoverTrigger>
            <PopoverPopup align="start" side="top" width="sm" padding="compact">
              <PopoverTitle>
                #{number} · {label}
              </PopoverTitle>
              {checks ? (
                <PullRequestChecksBody checks={detail.checks} threadRef={null} />
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">{detail.title}</p>
              )}
              <div className="mt-3 flex justify-end gap-1">
                <PopoverClose render={<Button size="xs" variant="ghost" onClick={onOpen} />}>
                  <T>View details</T>
                </PopoverClose>
                {lifecycle.mergeBlockedReason !== null ? (
                  <SharedTooltipTrigger
                    render={
                      <ThreadDetailsControl
                        part="prAction"
                        tone="success"
                        disabled={lifecycle.actionPending}
                        aria-disabled
                        aria-description={lifecycle.mergeBlockedReason}
                      />
                    }
                    label={lifecycle.mergeBlockedReason}
                  >
                    <PullRequestGlyph.merge aria-hidden className="size-3.5" />
                    <T>Merge remote only</T>
                  </SharedTooltipTrigger>
                ) : (
                  <PopoverClose
                    render={
                      <ThreadDetailsControl
                        part="prAction"
                        tone="success"
                        disabled={lifecycle.actionPending}
                        onClick={() => {
                          if (anchor.current) lifecycle.openMergeConfirm(anchor.current);
                        }}
                      />
                    }
                  >
                    <PullRequestGlyph.merge aria-hidden className="size-3.5" />
                    <T>Merge remote only</T>
                  </PopoverClose>
                )}
              </div>
            </PopoverPopup>
          </Popover>
        ) : opensChecks && checksRollup && detail ? (
          <PullRequestChecksPopover
            checksState={checksRollup}
            checks={detail.checks}
            variant="count"
            render={status}
            triggerContent={contents}
          />
        ) : (
          <ThreadDetailsControl part="status" onClick={onOpen}>
            {contents}
          </ThreadDetailsControl>
        )}
        {showAction ? (
          <PrAction key={action} action={action} lifecycle={lifecycle} inThread={inThread} />
        ) : null}
      </div>
      {showUpdate && detail ? (
        <div className={rowClass}>
          <GitBranchIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">{gt`Behind ${{ branch: detail.baseBranch }}`}</span>
          <PrAction action="update" lifecycle={lifecycle} inThread={inThread} />
        </div>
      ) : null}
    </>
  );
}

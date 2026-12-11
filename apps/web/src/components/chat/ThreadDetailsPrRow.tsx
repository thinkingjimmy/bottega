import { T, useGT, useMessages, Var, select } from "gt-react";
// bottega: Share numeric columns across the file total and its breakdown.
import { ThreadPullRequestChanges } from "~/bottega/sourceControl/ThreadPullRequestChanges";
// bottega: Share PR detail, checks, action runner, and merge dialog with fused repository workflows.
import {
  usePullRequestLifecycle,
  type PullRequestLifecycle,
} from "~/bottega/composer/usePullRequestLifecycle";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { preloadPullRequestDetailPanel } from "./rightPanelSurfacePreload";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, PullRequestRef } from "@t3tools/contracts";
import {
  ArrowUpRightIcon,
  EyeIcon,
  EyeOffIcon,
  GitBranchIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";

import type { ComposerThreadTarget } from "~/composerDraftStore";
import { cn } from "~/lib/utils";

import { describePullRequestChecks } from "../pullRequest/pullRequestDetail.logic";
import { PullRequestChecksPopover } from "../pullRequest/PullRequestChecksPopover";
import {
  PullRequestCheckStatusIcon,
  resolvePullRequestState,
} from "../pullRequest/pullRequestPresentation";
import {
  ChangeRequestStatusIcon,
  type PrStatusIndicator,
  type ThreadPr,
} from "../ThreadStatusIndicators";
import { Spinner } from "../ui/spinner";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { textDirection } from "~/textDirection";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS,
} from "./threadDetailsPanelStyles";

export function ThreadDetailsPrRow({
  environmentId,
  pr,
  number,
  reference: linkedReference,
  status,
  project,
  label,
  onOpen,
  onActed,
  onStopWatching,
  composerTarget,
  // bottega: Allow fused repository blocks to share one lifecycle runner, hide duplicate trailing CTAs, and show badges.
  lifecycle: externalLifecycle,
  hideTrailingAction = false,
  metaBadge = null,
}: {
  environmentId: EnvironmentId;
  pr: ThreadPr;
  number: number;
  reference?: Pick<PullRequestRef, "host" | "repository" | "number"> | null;
  status: PrStatusIndicator | null;
  project: EnvironmentProject | null;
  label: string;
  onOpen: (event: ReactMouseEvent<HTMLElement>) => void;
  onActed?: () => void;
  onStopWatching?: (() => void) | undefined;
  /** Fix and Resolve write here instead of checking the pull request out in a new thread. */
  composerTarget?: ComposerThreadTarget | undefined;
  lifecycle?: PullRequestLifecycle | undefined;
  hideTrailingAction?: boolean;
  metaBadge?: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  // bottega: Reuse the fused lifecycle hook when provided; otherwise manage standalone PR actions here.
  const internalLifecycle = usePullRequestLifecycle({
    environmentId,
    enabled: externalLifecycle === undefined,
    url: pr?.url,
    number,
    linkedReference,
    project,
    fallbackState: pr?.state ?? null,
    onActed,
    composerTarget,
  });
  const lifecycle = externalLifecycle ?? internalLifecycle;
  const {
    reference,
    detail,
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
  } = lifecycle;

  const statePresentation =
    detail === null
      ? null
      : resolvePullRequestState(
          {
            state: detail.state,
            isDraft: detail.isDraft,
          },
          m,
        );
  const icon = statePresentation ? (
    <statePresentation.Icon
      aria-hidden
      className={cn("size-4 shrink-0", statePresentation.toneClassName)}
    />
  ) : pr && status ? (
    <ChangeRequestStatusIcon
      state={pr.state}
      className={cn(THREAD_DETAILS_PANEL_ICON_CLASS, status.colorClass)}
    />
  ) : (
    <PullRequestGlyph.pullRequest className={THREAD_DETAILS_PANEL_ICON_CLASS} />
  );

  const stateLabel = (
    statePresentation ??
    (pr ? resolvePullRequestState({ state: pr.state, isDraft: pr.isDraft === true }, m) : null)
  )?.label.toLowerCase();
  const title = (detail?.title ?? pr?.title)?.trim();
  const openAriaLabel =
    stateLabel && title
      ? gt`${select(
          { term },
          {
            mr: "Merge request",
            cr: "Change request",
            other: "Pull request",
          },
        )} #${{ number }}, ${{ state: stateLabel }}: ${{ title }}`
      : stateLabel
        ? gt`${select(
            { term },
            {
              mr: "Merge request",
              cr: "Change request",
              other: "Pull request",
            },
          )} #${{ number }}, ${{ state: stateLabel }}`
        : title
          ? gt`${select(
              { term },
              {
                mr: "Merge request",
                cr: "Change request",
                other: "Pull request",
              },
            )} #${{ number }}: ${{ title }}`
          : gt`${select(
              { term },
              {
                mr: "Merge request",
                cr: "Change request",
                other: "Pull request",
              },
            )} #${{ number }}`;

  const rowTooltip =
    detail === null || statePresentation === null
      ? {
          label:
            status?.tooltip ??
            gt`${select(
              { term },
              {
                mr: "Merge request",
                cr: "Change request",
                other: "Pull request",
              },
            )} #${{ number }}`,
        }
      : ({
          align: "start",
          sideOffset: 4,
          variant: "glass",
          className: "max-w-80 text-left whitespace-normal",
          label: (
            <div className="flex min-w-0 max-w-80 flex-col gap-2 px-1 py-2">
              <div className="flex min-w-0 items-baseline gap-1.5 text-xs leading-none">
                <span
                  className="min-w-0 truncate font-medium text-foreground"
                  dir={textDirection(detail.title)}
                >
                  {detail.title}
                </span>
                <span className="shrink-0 text-muted-foreground">#{detail.number}</span>
              </div>
              <div className="grid gap-1.5 pl-0.5 text-xs text-muted-foreground">
                <div className="flex min-w-0 items-center gap-2">
                  <statePresentation.Icon
                    aria-hidden
                    className={cn("size-3 shrink-0", statePresentation.toneClassName)}
                  />
                  <div className="min-w-0 truncate text-foreground/75">
                    {statePresentation.label}
                  </div>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <GitBranchIcon className="size-3 shrink-0 stroke-muted-foreground" />
                  <div className="min-w-0 truncate text-foreground/75">
                    {detail.baseBranch} ← {detail.headBranch}
                  </div>
                </div>
                {detail.state === "open" && checksState !== "none" ? (
                  <div className="flex min-w-0 items-center gap-2">
                    <PullRequestCheckStatusIcon
                      status={
                        checksState === "failing"
                          ? "failure"
                          : checksState === "pending"
                            ? "pending"
                            : "success"
                      }
                    />
                    <div className="min-w-0 truncate text-foreground/75">
                      {describePullRequestChecks(detail.checks, m)}
                    </div>
                  </div>
                ) : null}
                {detail.isDraft && conflicting ? (
                  <div className="flex min-w-0 items-start gap-2 text-destructive">
                    <TriangleAlertIcon
                      aria-hidden
                      className="mt-0.5 size-3 shrink-0 stroke-current"
                    />
                    <div className="min-w-0 flex-1 wrap-break-word">
                      <T>
                        Merge conflicts with <Var>{detail.baseBranch}</Var>
                      </T>
                    </div>
                  </div>
                ) : null}
                {/* bottega: Keep each change count under the matching total. */}
                <ThreadPullRequestChanges
                  environmentId={environmentId}
                  reference={reference}
                  detail={detail}
                />
              </div>
            </div>
          ),
        } as const);

  const newThreadSuffix =
    composerTarget === undefined ? (
      <ArrowUpRightIcon aria-hidden className="size-3 shrink-0" />
    ) : null;
  const trailingAction =
    rowAction === "resolve"
      ? {
          label: gt({ context: "verb, resolves merge conflicts" })`Resolve`,
          pendingLabel: gt`Preparing...`,
          pending: handoff === "conflicts",
          destructive: true,
          suffix: newThreadSuffix,
          tooltip:
            composerTarget === undefined
              ? gt`Check the branch out and resolve the conflicts in a new thread`
              : gt`Resolve the conflicts in this thread`,
          onClick: startResolveConflicts,
        }
      : rowAction === "ready"
        ? {
            label: gt({ context: "verb, marks a draft pull request ready for review" })`Ready`,
            pendingLabel: gt`Marking...`,
            pending: actionPending,
            destructive: false,
            suffix: null,
            tooltip: gt`Mark this ${select(
              { term },
              {
                mr: "merge request",
                cr: "change request",
                other: "pull request",
              },
            )} as ready for review`,
            onClick: markReady,
          }
        : rowAction === "fix"
          ? {
              label: gt({ context: "verb, fixes failing checks" })`Fix`,
              pendingLabel: gt({ context: "verb, fixes failing checks" })`Fix`,
              pending: handoff === "findings",
              destructive: true,
              suffix:
                handoff === "findings" ? (
                  <Spinner size="xs" aria-label={gt`Preparing fix`} />
                ) : (
                  newThreadSuffix
                ),
              tooltip:
                composerTarget === undefined
                  ? gt`Fix the failing checks in a new thread`
                  : gt`Fix the failing checks in this thread`,
              onClick: startFixChecks,
            }
          : rowAction === "merge"
            ? {
                label: gt({ context: "verb, merges a pull request" })`Merge`,
                pendingLabel: gt`Merging...`,
                pending: actionPending,
                destructive: false,
                suffix: null,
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
                onClick: openMergeConfirm,
              }
            : null;

  const watching =
    onStopWatching !== undefined && (detail?.state ?? pr?.state ?? "open") === "open";
  const watchControl = (part: "secondary" | "icon") =>
    watching ? (
      <SharedTooltipTrigger
        render={
          <ThreadDetailsControl
            type="button"
            variant="ghost"
            size="sm"
            part={part}
            className="group/watch"
            aria-label={gt`Stop watching #${{ number }}`}
            onClick={onStopWatching}
          />
        }
        // bottega: Keep the watch action legible in a narrow details panel.
        label={<T>The agent is watching. Click to stop watching.</T>}
      >
        <EyeIcon
          aria-hidden
          className={cn(part === "icon" ? "size-[13px]" : "size-4", "group-hover/watch:hidden")}
        />
        <EyeOffIcon
          aria-hidden
          className={cn(
            part === "icon" ? "size-[13px]" : "size-4",
            "hidden group-hover/watch:block",
          )}
        />
      </SharedTooltipTrigger>
    ) : null;

  // The title row wraps to two lines; a conventional-commit prefix eats most of one line.
  const openRow = (text: string, part: "row" | "primary" | "summaryTitle") => (
    <SharedTooltipTrigger
      {...rowTooltip}
      render={
        <ThreadDetailsControl
          type="button"
          variant="ghost"
          size="sm"
          part={part}
          aria-label={openAriaLabel}
          onPointerEnter={preloadPullRequestDetailPanel}
          onFocus={preloadPullRequestDetailPanel}
          onClick={onOpen}
          onAuxClick={onOpen}
        />
      }
    >
      {icon}
      <span
        className={cn(
          "min-w-0 flex-1 text-left",
          part === "summaryTitle"
            ? "line-clamp-2 whitespace-normal leading-4.5"
            : cn("truncate", THREAD_DETAILS_PANEL_LABEL_CLASS),
        )}
      >
        {text}
      </span>
    </SharedTooltipTrigger>
  );

  const showChecks = detail !== null && checksRollup !== null && !conflicting && !detail.isDraft;

  const visibleTrailingAction = hideTrailingAction ? null : trailingAction;

  return (
    <>
      {/* bottega: Show the title as soon as it is known, including from the saved PR link. */}
      {title || showChecks || visibleTrailingAction !== null || metaBadge !== null ? (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] pb-1 pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11">
          {openRow(title || label, "summaryTitle")}
          <div className="col-start-2 flex min-w-0 items-center gap-1.5 pe-2.5 text-xs text-muted-foreground">
            {title ? (
              <span aria-hidden className="shrink-0 tabular-nums">
                #{number}
              </span>
            ) : null}
            {showChecks && checksRollup !== null ? (
              <PullRequestChecksPopover
                checksState={checksRollup}
                checks={detail.checks}
                variant="count"
                render={<ThreadDetailsControl part="status" />}
              />
            ) : null}
            <span aria-hidden className="flex-1" />
            {metaBadge}
            {visibleTrailingAction ? (
              <SharedTooltipTrigger
                render={
                  <ThreadDetailsControl
                    type="button"
                    variant="ghost"
                    size="sm"
                    part="meta"
                    tone={visibleTrailingAction.destructive ? "destructive" : "primary"}
                    disabled={actionPending || handoff !== null}
                    onClick={visibleTrailingAction.onClick}
                  />
                }
                label={visibleTrailingAction.tooltip}
              >
                {visibleTrailingAction.pending
                  ? visibleTrailingAction.pendingLabel
                  : visibleTrailingAction.label}
                {visibleTrailingAction.suffix}
              </SharedTooltipTrigger>
            ) : null}
            {watchControl("icon")}
          </div>
        </div>
      ) : watching ? (
        <div className={THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS}>
          {openRow(label, "primary")}
          <span aria-hidden="true" className={THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS} />
          {watchControl("secondary")}
        </div>
      ) : (
        openRow(label, "row")
      )}
      {externalLifecycle === undefined ? internalLifecycle.mergeDialog : null}
    </>
  );
}

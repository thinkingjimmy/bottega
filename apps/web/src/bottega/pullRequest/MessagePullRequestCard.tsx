/**
 * [INPUT]: One resolved PR mention from an assistant message, its thread ref, and workspace cwd.
 * [OUTPUT]: A progressive-disclosure PR card showing CI checks, cleaned review threads, and in-place merge.
 * [POS]: Renders the D1-C interactive PR card beneath assistant messages in web and desktop timelines.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  classifyMessagePullRequestChecks,
  pullRequestCodeTabUrl,
  resolveMessagePullRequestCardAction,
  resolveMessagePullRequestReviewsStatus,
  summarizeMessagePullRequestActivity,
  summarizeMessagePullRequestCheckCounts,
  type MessagePullRequestActivitySummary,
  type MessagePullRequestCardAction,
  type MessagePullRequestChecksState,
  type MessagePullRequestMention,
  type MessagePullRequestReviewsStatus,
  type MessagePullRequestStackGuard,
  type MessagePullRequestThreadSummary,
} from "@t3tools/client-runtime/bottega/message-pr-card";
import { resolvePullRequestDetailChecks } from "@t3tools/client-runtime/pull-request-checks";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  selectEnvironmentQueryData,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  PullRequestAction,
  PullRequestCheck,
  PullRequestDetail,
  PullRequestMergeMethod,
  PullRequestRef,
  PullRequestState,
} from "@t3tools/contracts/pullRequest";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, part, plural, T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  Clock3Icon,
  GitCompareIcon,
  LayersIcon,
  MessageSquareIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  WrenchIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";

import { useOpenLink } from "~/browser/useOpenLink";
import { allowedPullRequestMergeMethods } from "@t3tools/client-runtime/pull-request-actions";
import {
  allowsSinglePullRequestMerge,
  buildFixFindingsHandoff,
  buildResolveConflictsPrompt,
  groupPullRequestChecks,
  mergeHeadPin,
  PULL_REQUEST_MERGE_METHOD_LABELS,
  readableFailure,
  resolvePullRequestMergeMethod,
  shouldRefreshPullRequestActivity,
} from "~/components/pullRequest/pullRequestDetail.logic";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import {
  PullRequestActorAvatar,
  PullRequestCheckStatusIcon,
  PullRequestDiffStat,
  pullRequestCheckStatusLabel,
  resolvePullRequestState,
  summarizePullRequestChecks,
} from "~/components/pullRequest/pullRequestPresentation";
import {
  usePullRequestDefaultMergeMethodResolver,
  writeHandoffToComposer,
} from "~/components/pullRequest/usePullRequestActions";
import { pullRequestRefKey } from "~/components/pullRequest/usePullRequestDetail";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { usePullRequestChecksRefresh } from "~/hooks/usePullRequestChecksRefresh";
import { useClientSettings } from "~/hooks/useSettings";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { cn } from "~/lib/utils";
import {
  pullRequestSurfaceId,
  rightPanelHostRef,
  useRightPanelStore,
  type PullRequestDetailTab,
} from "~/rightPanelStore";
import { useServerConfigs } from "~/state/entities";
import { pullRequestEnvironment, useSharedPullRequestSummary } from "~/state/pullRequests";
import {
  useEnvironmentQueryIsNewer,
  useEnvironmentQueryRefresh,
  useEnvironmentQuerySelector,
} from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { usePullRequestStack } from "~/state/usePullRequestStack";
import { vcsEnvironment } from "~/state/vcs";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "~/uiStateStore";

const MAX_VISIBLE_THREADS = 5;

const isLoadingQuery = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result._tag === "Initial" && result.waiting;

const isFailedQuery = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result._tag === "Failure";

const isSettledWithoutChecks = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  result._tag === "Success" && result.value === null;

const MERGE_METHOD_DESCRIPTIONS: Record<PullRequestMergeMethod, string> = {
  squash: msg("Combine all commits into one commit on the base branch"),
  merge: msg("Keep full commit history and create a merge commit"),
  rebase: msg("Replay commits linearly onto the base branch"),
  "fast-forward": msg("Advance the base branch without creating a merge commit"),
};

const SOFT_MERGE_BUTTON_CLASS =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-success/25 bg-success/12 text-xs font-medium text-success-foreground whitespace-nowrap transition-colors hover:bg-success/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64 dark:bg-success/16 dark:hover:bg-success/24";

const SOLID_MERGE_BUTTON_CLASS =
  "inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-success bg-success px-2.5 text-xs font-semibold text-white whitespace-nowrap transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64";

const SPLIT_OUTLINE_WRAPPER_CLASS =
  "inline-flex items-stretch overflow-hidden rounded-md border border-border bg-background text-foreground shadow-2xs";

const SPLIT_OUTLINE_PRIMARY_CLASS =
  "inline-flex h-7 cursor-pointer items-center gap-1.5 ps-2.5 pe-2 text-xs font-medium whitespace-nowrap transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

const SPLIT_OUTLINE_CARET_CLASS =
  "inline-flex h-7 w-6 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function mergeMethodShortLabel(
  method: PullRequestMergeMethod,
  resolve: ReturnType<typeof useMessages>,
): string {
  switch (method) {
    case "squash":
      return resolve(msg("Squash merge"));
    case "merge":
      return resolve(msg({ context: "verb, merges a pull request" })`Merge`);
    case "rebase":
      return resolve(msg("Rebase merge"));
    case "fast-forward":
      return resolve(msg("Fast-forward"));
  }
}

function shouldOpenExternally(
  event: Pick<MouseEvent<HTMLElement>, "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "button">,
): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1;
}

function shortChecksCountLabel(
  checks: ReadonlyArray<PullRequestCheck>,
  checksState: MessagePullRequestChecksState,
  resolve: ReturnType<typeof useMessages>,
): string | null {
  const counts = summarizeMessagePullRequestCheckCounts(checks);
  if (counts.total === 0) return null;
  if (checksState === "failing") {
    return resolve(msg`${{ count: counts.failed }} failed`);
  }
  return `${counts.passed}/${counts.total}`;
}

function keyChecks(
  checks: ReadonlyArray<PullRequestCheck>,
): ReadonlyArray<{ readonly key: string; readonly check: PullRequestCheck }> {
  const counts = new Map<string, number>();
  return checks.map((check) => {
    const base = `${check.name}:${check.url ?? ""}`;
    const occurrence = counts.get(base) ?? 0;
    counts.set(base, occurrence + 1);
    return { key: occurrence === 0 ? base : `${base}#${occurrence}`, check };
  });
}

function ReviewThreadRow({
  thread,
  onOpen,
}: {
  readonly thread: MessagePullRequestThreadSummary;
  readonly onOpen: (event: MouseEvent<HTMLElement>) => void;
}) {
  const gt = useGT();
  const authorLogin = thread.author?.login ?? "ghost";
  const tooltipLabel = thread.fullPath ? `${authorLogin} · ${thread.fullPath}` : authorLogin;
  const displayHeadline = thread.headline ?? thread.shortFile ?? gt`Review comment`;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          className="group/thread -mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={onOpen}
        />
      }
      label={tooltipLabel}
    >
      {thread.isBot ? (
        <span
          aria-hidden
          className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
        >
          <BotIcon className="size-3" />
        </span>
      ) : (
        <PullRequestActorAvatar actor={thread.author} className="size-4.5" />
      )}
      {thread.severity ? (
        <span
          className={cn(
            "shrink-0 font-mono text-2xs font-semibold",
            thread.severity === "P0" || thread.severity === "P1"
              ? "text-destructive"
              : "text-warning-foreground",
          )}
        >
          {thread.severity}
        </span>
      ) : null}
      <span
        dir={textDirection(displayHeadline)}
        className="min-w-0 flex-1 truncate text-xs text-foreground"
      >
        {displayHeadline}
      </span>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
        {thread.replyCount > 1 ? (
          <span className="tabular-nums">
            {gt`${plural(
              { count: thread.replyCount },
              {
                one: part`${{ count: thread.replyCount }} msg`,
                other: part`${{ count: thread.replyCount }} msgs`,
              },
            )}`}
          </span>
        ) : null}
        {thread.shortFile ? (
          <span className="max-w-48 truncate font-mono @max-[31rem]/msg-pr:hidden group-hover/thread:hidden">
            {thread.shortFile}
          </span>
        ) : null}
        <ArrowRightIcon
          aria-hidden
          className="hidden size-3 shrink-0 text-muted-foreground group-hover/thread:inline-flex"
        />
      </span>
    </SharedTooltipTrigger>
  );
}

type ConfirmableMergeAction = "merge" | "enable-auto-merge";

export interface MessagePullRequestCardViewProps {
  readonly cardScopeKey: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: PullRequestState;
  readonly isDraft: boolean;
  readonly detail: Pick<
    PullRequestDetail,
    | "provider"
    | "headBranch"
    | "baseBranch"
    | "headSha"
    | "changedFiles"
    | "additions"
    | "deletions"
    | "checks"
  > | null;
  readonly loadingDetail: boolean;
  readonly checksState: MessagePullRequestChecksState;
  readonly activitySummary: MessagePullRequestActivitySummary | null;
  readonly reviewsStatus: MessagePullRequestReviewsStatus;
  readonly loadingActivity: boolean;
  readonly cardAction: MessagePullRequestCardAction;
  readonly allowedMergeMethods: ReadonlyArray<PullRequestMergeMethod>;
  readonly projectDefaultMergeMethod: PullRequestMergeMethod | undefined;
  readonly lastSelectedMergeMethod: PullRequestMergeMethod;
  readonly actionPending: boolean;
  readonly isStacked: boolean;
  readonly canDisableAutoMerge: boolean;
  readonly localUnsyncedWarning: "uncommitted" | "unpushed" | null;
  readonly onExpandedChange?: (expanded: boolean) => void;
  readonly onConfirmMerge: (input: {
    readonly action: ConfirmableMergeAction;
    readonly method: PullRequestMergeMethod;
    readonly expectedHeadSha: string;
    readonly expectedBaseBranch: string;
  }) => void;
  readonly onPersistMergeMethod: (method: PullRequestMergeMethod) => void;
  readonly onOpenPanel: (
    event: MouseEvent<HTMLElement>,
    options?: { readonly detailTab?: PullRequestDetailTab; readonly revealUrl?: string },
  ) => void;
  readonly onOpenCheck: (event: MouseEvent<HTMLElement>, url: string) => void;
  readonly onHandoff: (kind: "conflicts" | "findings") => void;
  readonly onDisableAutoMerge: () => void;
  readonly onMarkReady: () => void;
}

export function MessagePullRequestCardView(props: MessagePullRequestCardViewProps) {
  const {
    cardScopeKey,
    number,
    title,
    url,
    state,
    isDraft,
    detail,
    loadingDetail,
    checksState,
    activitySummary,
    reviewsStatus,
    loadingActivity,
    cardAction,
    allowedMergeMethods,
    projectDefaultMergeMethod,
    lastSelectedMergeMethod,
    actionPending,
    isStacked,
    canDisableAutoMerge,
    localUnsyncedWarning,
    onExpandedChange,
    onConfirmMerge,
    onPersistMergeMethod,
    onOpenPanel,
    onOpenCheck,
    onHandoff,
    onDisableAutoMerge,
    onMarkReady,
  } = props;
  const gt = useGT();
  const resolve = useMessages();
  const [expanded, setExpandedState] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [mergeMethodSelection, setMergeMethodSelection] = useState<{
    readonly scope: string;
    readonly method: PullRequestMergeMethod;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    readonly action: ConfirmableMergeAction;
    readonly scope: string;
    readonly headSha: string;
    readonly baseBranch: string;
  } | null>(null);

  const setExpanded = (next: boolean) => {
    setExpandedState(next);
    onExpandedChange?.(next);
  };

  const currentMergeMethod =
    mergeMethodSelection?.scope === cardScopeKey ? mergeMethodSelection.method : null;
  const selectedMergeMethod = resolvePullRequestMergeMethod(
    allowedMergeMethods,
    currentMergeMethod,
    projectDefaultMergeMethod,
    lastSelectedMergeMethod,
  );

  const mergeScope = JSON.stringify([
    cardScopeKey,
    detail?.baseBranch ?? null,
    selectedMergeMethod,
    localUnsyncedWarning,
  ]);
  const activeConfirmAction: ConfirmableMergeAction | null =
    cardAction === "merge" || cardAction === "enable-auto-merge" ? cardAction : null;
  if (
    confirmState !== null &&
    (confirmState.action !== activeConfirmAction || confirmState.scope !== mergeScope)
  ) {
    setConfirmState(null);
  }
  const activeConfirm =
    confirmState !== null &&
    confirmState.action === activeConfirmAction &&
    confirmState.scope === mergeScope
      ? confirmState
      : null;

  const armConfirm = (action: ConfirmableMergeAction) => {
    if (cardAction !== action || !detail?.headSha || actionPending) return;
    setExpanded(true);
    setConfirmState({
      action,
      scope: mergeScope,
      headSha: detail.headSha,
      baseBranch: detail.baseBranch,
    });
  };

  const executeConfirm = () => {
    if (activeConfirm === null || actionPending) return;
    const { action, headSha, baseBranch } = activeConfirm;
    setConfirmState(null);
    onConfirmMerge({
      action,
      method: selectedMergeMethod,
      expectedHeadSha: headSha,
      expectedBaseBranch: baseBranch,
    });
  };

  const selectMergeMethod = (method: PullRequestMergeMethod) => {
    setMergeMethodSelection({ scope: cardScopeKey, method });
    onPersistMergeMethod(method);
  };

  const statePresentation = resolvePullRequestState({ state, isDraft }, resolve);
  const checks = detail?.checks ?? [];
  const unresolvedCount = activitySummary?.unresolvedCount ?? 0;
  const { attention, running, completed } = groupPullRequestChecks(checks);
  const urgentChecks = [...attention, ...running];
  const visibleChecks = keyChecks(checksOpen ? [...urgentChecks, ...completed] : urgentChecks);
  const canToggleChecks = checks.length > 0 && (checksOpen || completed.length > 0);
  const showChecksList = visibleChecks.length > 0;

  const shortChecksLabel = shortChecksCountLabel(checks, checksState, resolve);
  const checksSummaryText =
    checks.length > 0
      ? summarizePullRequestChecks(checks, resolve)
      : loadingDetail && detail === null
        ? gt`Loading checks…`
        : gt`No checks reported`;

  const ciToneClass =
    checksState === "failing"
      ? "text-destructive"
      : checksState === "pending"
        ? "text-warning-foreground"
        : checksState === "passing"
          ? "text-success-foreground"
          : "text-muted-foreground";

  const renderCiIcon = () => {
    if (checksState === "failing") {
      return <CircleXIcon aria-hidden className={cn("size-3.5 shrink-0", ciToneClass)} />;
    }
    if (checksState === "pending") {
      return (
        <span className={cn("inline-flex shrink-0 items-center", ciToneClass)}>
          <Spinner aria-hidden size="xs" />
        </span>
      );
    }
    if (checksState === "passing") {
      return <CircleCheckIcon aria-hidden className={cn("size-3.5 shrink-0", ciToneClass)} />;
    }
    return <CircleDashedIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
  };

  const renderCommentSummaryLabel = () => {
    if (activitySummary === null) {
      return loadingActivity ? gt`Loading reviews…` : gt`Couldn't load reviews`;
    }
    if (activitySummary.unresolvedCount > 0) {
      const unresolvedText = activitySummary.threadsIncomplete
        ? gt`${{ count: activitySummary.unresolvedCount }}+ unresolved reviews`
        : gt`${plural(
            { count: activitySummary.unresolvedCount },
            {
              one: part`${{ count: activitySummary.unresolvedCount }} unresolved review`,
              other: part`${{ count: activitySummary.unresolvedCount }} unresolved reviews`,
            },
          )}`;
      if (activitySummary.botReceiptCount > 0) {
        return gt`${{ unresolved: unresolvedText }} · ${plural(
          { receipts: activitySummary.botReceiptCount },
          {
            one: part`${{ receipts: activitySummary.botReceiptCount }} bot summary hidden`,
            other: part`${{ receipts: activitySummary.botReceiptCount }} bot summaries hidden`,
          },
        )}`;
      }
      return unresolvedText;
    }
    if (activitySummary.threadsIncomplete) {
      return gt`Some reviews couldn't be loaded`;
    }
    if (activitySummary.botReceiptCount > 0) {
      return gt`No unresolved reviews · ${plural(
        { receipts: activitySummary.botReceiptCount },
        {
          one: part`${{ receipts: activitySummary.botReceiptCount }} bot summary`,
          other: part`${{ receipts: activitySummary.botReceiptCount }} bot summaries`,
        },
      )}`;
    }
    if (activitySummary.totalCommentCount > 0) {
      return gt`No unresolved reviews · ${plural(
        { count: activitySummary.totalCommentCount },
        {
          one: part`${{ count: activitySummary.totalCommentCount }} comment`,
          other: part`${{ count: activitySummary.totalCommentCount }} comments`,
        },
      )}`;
    }
    return gt`No unresolved reviews`;
  };

  const shortMethod = mergeMethodShortLabel(selectedMergeMethod, resolve);

  const renderMergeMethodMenu = (caretClassName: string) => (
    <Menu>
      <MenuTrigger
        aria-label={gt`Change merge method`}
        render={<button type="button" className={caretClassName} />}
      >
        <ChevronDownIcon aria-hidden className="size-3" />
      </MenuTrigger>
      <MenuPopup align="end" side="top" className="min-w-52">
        <MenuRadioGroup
          value={selectedMergeMethod}
          onValueChange={(value) => selectMergeMethod(value as PullRequestMergeMethod)}
        >
          {allowedMergeMethods.map((method) => (
            <MenuRadioItem key={method} value={method} closeOnClick>
              <span className="flex items-center justify-between gap-3 py-0.5">
                <span className="flex min-w-0 flex-col">
                  <span className="text-xs font-medium text-foreground">
                    {resolve(PULL_REQUEST_MERGE_METHOD_LABELS[method])}
                  </span>
                  <span className="text-2xs text-muted-foreground">
                    {resolve(MERGE_METHOD_DESCRIPTIONS[method])}
                  </span>
                </span>
                <span className="text-success-foreground">
                  <MenuRadioItemIndicator />
                </span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );

  const renderCollapsedAction = () => {
    if (cardAction === "merging") {
      return (
        <button type="button" disabled className={cn(SOFT_MERGE_BUTTON_CLASS, "h-6 px-2")}>
          <Spinner size="xs" aria-hidden />
          <T>Merging…</T>
        </button>
      );
    }
    if (cardAction === "merged") {
      return (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 px-1 text-xs font-medium",
            statePresentation.toneClassName,
          )}
        >
          <PullRequestGlyph.merged aria-hidden className="size-3.5" />
          <T>Merged</T>
        </span>
      );
    }
    if (cardAction === "closed") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 px-1 text-xs font-medium text-muted-foreground">
          <PullRequestGlyph.closed aria-hidden className="size-3.5" />
          <T>Closed</T>
        </span>
      );
    }
    if (cardAction === "resolve-conflicts") {
      return (
        <Button
          size="xs"
          variant="warning-outline"
          onClick={(event) => {
            event.stopPropagation();
            onHandoff("conflicts");
          }}
        >
          <GitCompareIcon aria-hidden className="size-3.5" />
          <T>Conflicts</T>
        </Button>
      );
    }
    if (cardAction === "fix-checks") {
      return (
        <Button
          size="xs"
          variant="destructive-outline"
          onClick={(event) => {
            event.stopPropagation();
            onHandoff("findings");
          }}
        >
          <WrenchIcon aria-hidden className="size-3.5" />
          <T>Fix CI</T>
        </Button>
      );
    }
    if (cardAction === "address-reviews") {
      return (
        <Button
          size="xs"
          variant="outline"
          onClick={(event) => {
            event.stopPropagation();
            onHandoff("findings");
          }}
        >
          <WrenchIcon aria-hidden className="size-3.5" />
          <T>Reviews</T>
        </Button>
      );
    }
    if (cardAction === "merge-stack") {
      return (
        <Button
          size="xs"
          variant="outline"
          onClick={(event) => onOpenPanel(event, { detailTab: "summary" })}
        >
          <LayersIcon aria-hidden className="size-3.5" />
          <T>Stack</T>
        </Button>
      );
    }
    if (cardAction === "checking-stack") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 px-1 text-xs text-muted-foreground">
          <Spinner size="xs" aria-hidden />
          <T>Checking stack…</T>
        </span>
      );
    }
    if (cardAction === "enable-auto-merge") {
      return (
        <Button
          size="xs"
          variant="outline"
          disabled={actionPending}
          onClick={(event) => {
            event.stopPropagation();
            armConfirm("enable-auto-merge");
          }}
        >
          <Clock3Icon aria-hidden className="size-3.5" />
          <T>Auto-merge</T>
        </Button>
      );
    }
    if (cardAction === "auto-merge-armed") {
      return (
        <Button
          size="xs"
          variant="outline"
          disabled={actionPending || (!isStacked && !canDisableAutoMerge)}
          onClick={(event) => {
            if (isStacked) {
              onOpenPanel(event, { detailTab: "summary" });
            } else {
              event.stopPropagation();
              onDisableAutoMerge();
            }
          }}
        >
          <Clock3Icon aria-hidden className="size-3.5" />
          <T>Auto-merge on</T>
        </Button>
      );
    }
    if (cardAction === "mark-ready") {
      return (
        <Button
          size="xs"
          variant="outline"
          disabled={actionPending}
          onClick={(event) => {
            event.stopPropagation();
            onMarkReady();
          }}
        >
          <CheckIcon aria-hidden className="size-3.5" />
          <T>Ready</T>
        </Button>
      );
    }
    if (cardAction === "merge") {
      return (
        <button
          type="button"
          className={cn(SOFT_MERGE_BUTTON_CLASS, "h-6 px-2")}
          onClick={(event) => {
            event.stopPropagation();
            armConfirm("merge");
          }}
        >
          <PullRequestGlyph.merged aria-hidden className="size-3.5" />
          {gt({ context: "verb, merges a pull request" })`Merge`}
        </button>
      );
    }
    return null;
  };

  const renderFooterAction = () => {
    if (cardAction === "merging") {
      return (
        <button type="button" disabled className={cn(SOFT_MERGE_BUTTON_CLASS, "h-7 px-2.5")}>
          <Spinner size="xs" aria-hidden />
          <T>Merging…</T>
        </button>
      );
    }
    if (cardAction === "merged") {
      return (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium",
            statePresentation.toneClassName,
          )}
        >
          <PullRequestGlyph.merged aria-hidden className="size-3.5" />
          <T>Merged</T>
        </span>
      );
    }
    if (cardAction === "closed") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <PullRequestGlyph.closed aria-hidden className="size-3.5" />
          <T>Closed</T>
        </span>
      );
    }
    if (cardAction === "resolve-conflicts") {
      return (
        <Button size="compact" variant="warning-outline" onClick={() => onHandoff("conflicts")}>
          <GitCompareIcon aria-hidden className="size-3.5" />
          <T>Resolve conflicts</T>
        </Button>
      );
    }
    if (cardAction === "fix-checks") {
      return (
        <Button size="compact" variant="destructive-outline" onClick={() => onHandoff("findings")}>
          <WrenchIcon aria-hidden className="size-3.5" />
          <T>Ask agent to fix CI</T>
        </Button>
      );
    }
    if (cardAction === "address-reviews") {
      return (
        <Button size="compact" variant="outline" onClick={() => onHandoff("findings")}>
          <WrenchIcon aria-hidden className="size-3.5" />
          <T>Ask agent to address reviews</T>
        </Button>
      );
    }
    if (cardAction === "reviews-unknown") {
      if (loadingActivity) {
        return (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Spinner size="xs" aria-hidden />
            <T>Checking reviews…</T>
          </span>
        );
      }
      return (
        <Button
          size="compact"
          variant="outline"
          onClick={(event) => onOpenPanel(event, { detailTab: "timeline" })}
        >
          <MessageSquareIcon aria-hidden className="size-3.5" />
          <T>Check reviews</T>
        </Button>
      );
    }
    if (cardAction === "merge-stack") {
      return (
        <Button
          size="compact"
          variant="outline"
          onClick={(event) => onOpenPanel(event, { detailTab: "summary" })}
        >
          <LayersIcon aria-hidden className="size-3.5" />
          <T>Manage stack in details</T>
        </Button>
      );
    }
    if (cardAction === "checking-stack") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <Spinner size="xs" aria-hidden />
          <T>Checking stack…</T>
        </span>
      );
    }
    if (cardAction === "auto-merge-armed") {
      return (
        <Button
          size="compact"
          variant="outline"
          disabled={actionPending || (!isStacked && !canDisableAutoMerge)}
          onClick={(event) => {
            if (isStacked) {
              onOpenPanel(event, { detailTab: "summary" });
            } else {
              onDisableAutoMerge();
            }
          }}
        >
          <Clock3Icon aria-hidden className="size-3.5" />
          {isStacked ? <T>Manage stack in details</T> : <T>Auto-merge enabled</T>}
        </Button>
      );
    }
    if (cardAction === "mark-ready") {
      return (
        <Button size="compact" variant="outline" disabled={actionPending} onClick={onMarkReady}>
          <CheckIcon aria-hidden className="size-3.5" />
          <T>Mark ready for review</T>
        </Button>
      );
    }
    if (cardAction === "review-required") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <Clock3Icon aria-hidden className="size-3.5" />
          <T>Awaiting approval</T>
        </span>
      );
    }
    if (cardAction === "checks-pending") {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <Spinner size="xs" aria-hidden />
          <T>Checks running</T>
        </span>
      );
    }
    if (cardAction !== "merge" && cardAction !== "enable-auto-merge") return null;

    if (activeConfirm !== null) {
      return (
        <div className="inline-flex items-center gap-1.5">
          <Button size="compact" variant="ghost" onClick={() => setConfirmState(null)}>
            <T>Cancel</T>
          </Button>
          {activeConfirm.action === "merge" ? (
            <button
              type="button"
              disabled={actionPending}
              className={SOLID_MERGE_BUTTON_CLASS}
              onClick={executeConfirm}
            >
              <PullRequestGlyph.merged aria-hidden className="size-3.5" />
              {gt`Confirm ${{ method: shortMethod }}`}
            </button>
          ) : (
            <Button
              size="compact"
              variant="default"
              disabled={actionPending}
              onClick={executeConfirm}
            >
              <Clock3Icon aria-hidden className="size-3.5" />
              {gt`Confirm auto-merge (${{ method: shortMethod }})`}
            </Button>
          )}
        </div>
      );
    }

    if (cardAction === "enable-auto-merge") {
      const autoLabel = gt`Auto-merge (${{ method: shortMethod }})`;
      if (allowedMergeMethods.length <= 1) {
        return (
          <Button
            size="compact"
            variant="outline"
            disabled={actionPending}
            onClick={() => armConfirm("enable-auto-merge")}
          >
            <Clock3Icon aria-hidden className="size-3.5" />
            {autoLabel}
          </Button>
        );
      }
      return (
        <div className={SPLIT_OUTLINE_WRAPPER_CLASS}>
          <button
            type="button"
            disabled={actionPending}
            className={SPLIT_OUTLINE_PRIMARY_CLASS}
            onClick={() => armConfirm("enable-auto-merge")}
          >
            <Clock3Icon aria-hidden className="size-3.5 shrink-0" />
            <span>{autoLabel}</span>
          </button>
          <span aria-hidden className="my-1 w-px bg-border" />
          {renderMergeMethodMenu(SPLIT_OUTLINE_CARET_CLASS)}
        </div>
      );
    }

    if (allowedMergeMethods.length <= 1) {
      return (
        <button
          type="button"
          className={cn(SOFT_MERGE_BUTTON_CLASS, "h-7 px-2.5")}
          onClick={() => armConfirm("merge")}
        >
          <PullRequestGlyph.merged aria-hidden className="size-3.5" />
          {shortMethod}
        </button>
      );
    }

    return (
      <div className="inline-flex items-stretch overflow-hidden rounded-md border border-success/25 bg-success/12 text-success-foreground dark:bg-success/16">
        <button
          type="button"
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 ps-2.5 pe-2 text-xs font-medium whitespace-nowrap transition-colors hover:bg-success/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => armConfirm("merge")}
        >
          <PullRequestGlyph.merged aria-hidden className="size-3.5 shrink-0" />
          <span>{shortMethod}</span>
        </button>
        <span aria-hidden className="my-1 w-px bg-success/25" />
        {renderMergeMethodMenu(
          "inline-flex h-7 w-6 cursor-pointer items-center justify-center transition-colors hover:bg-success/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
      </div>
    );
  };

  const visibleThreads = (activitySummary?.unresolvedThreads ?? []).slice(0, MAX_VISIBLE_THREADS);
  const firstHiddenThread = activitySummary?.unresolvedThreads[MAX_VISIBLE_THREADS] ?? null;
  const hiddenThreadCount = Math.max(
    0,
    (activitySummary?.unresolvedThreads.length ?? 0) - visibleThreads.length,
  );
  const reviewsWarning = unresolvedCount > 0 || reviewsStatus === "incomplete";

  return (
    <div
      data-slot="message-pr-card"
      data-pr-number={number}
      data-expanded={expanded ? "true" : "false"}
      className="@container/msg-pr relative min-w-0 rounded-xl border border-border/80 bg-card text-foreground shadow-2xs transition-colors hover:border-border"
    >
      <div
        className={cn(
          "flex min-w-0 items-start gap-2 px-3 py-2.5",
          expanded && "pb-1",
          !expanded && "@max-[31rem]/msg-pr:flex-wrap @max-[31rem]/msg-pr:gap-y-1.5",
        )}
      >
        <button
          type="button"
          aria-expanded={expanded}
          className={cn(
            "flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            !expanded && "@max-[31rem]/msg-pr:basis-full",
          )}
          onClick={() => setExpanded(!expanded)}
        >
          <span
            aria-hidden
            className={cn(
              "inline-flex h-5 w-4.5 shrink-0 items-center justify-center",
              statePresentation.toneClassName,
            )}
          >
            <statePresentation.Icon className="size-3.5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-baseline gap-1.5 leading-5">
              <span className="shrink-0 text-xs font-semibold tabular-nums">#{number}</span>
              <span
                dir={textDirection(title)}
                className={cn(
                  "min-w-0 truncate text-sm text-foreground",
                  expanded ? "font-semibold" : "font-medium",
                )}
              >
                {title}
              </span>
            </span>
            {expanded && detail ? (
              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-2xs text-muted-foreground">
                <span className="inline-flex min-w-0 items-center gap-1 font-mono">
                  <span className="max-w-56 truncate @max-[31rem]/msg-pr:max-w-36">
                    {detail.headBranch}
                  </span>
                  <span aria-hidden>→</span>
                  <span className="shrink-0">{detail.baseBranch}</span>
                </span>
                {detail.changedFiles > 0 || detail.additions > 0 || detail.deletions > 0 ? (
                  <span
                    role="button"
                    tabIndex={0}
                    className="-my-0.5 inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono transition-colors hover:bg-muted/70 hover:text-foreground"
                    onClick={(event) =>
                      onOpenPanel(event, {
                        detailTab: "code",
                        revealUrl: pullRequestCodeTabUrl(url, detail.provider),
                      })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        onOpenPanel(event as unknown as MouseEvent<HTMLElement>, {
                          detailTab: "code",
                          revealUrl: pullRequestCodeTabUrl(url, detail.provider),
                        });
                      }
                    }}
                  >
                    <span className="tabular-nums">
                      {gt`${plural(
                        { count: detail.changedFiles },
                        {
                          one: part`${{ count: detail.changedFiles }} file`,
                          other: part`${{ count: detail.changedFiles }} files`,
                        },
                      )}`}
                    </span>
                    <PullRequestDiffStat
                      additions={detail.additions}
                      deletions={detail.deletions}
                    />
                  </span>
                ) : null}
              </span>
            ) : null}
          </span>
        </button>

        {!expanded ? (
          <div className="inline-flex shrink-0 items-center gap-0.5 @max-[31rem]/msg-pr:me-auto @max-[31rem]/msg-pr:ps-6.5">
            {shortChecksLabel !== null || checksState !== "none" ? (
              <button
                type="button"
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground tabular-nums transition-colors hover:bg-muted/70 hover:text-foreground"
                onClick={() => {
                  setExpanded(true);
                  if (checksState === "failing" || checksState === "pending") setChecksOpen(true);
                }}
              >
                {renderCiIcon()}
                {shortChecksLabel !== null ? (
                  <span className={checksState === "failing" ? "text-destructive" : undefined}>
                    {shortChecksLabel}
                  </span>
                ) : null}
              </button>
            ) : null}
            {activitySummary !== null ? (
              <button
                type="button"
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground tabular-nums transition-colors hover:bg-muted/70 hover:text-foreground"
                onClick={() => setExpanded(true)}
              >
                {reviewsStatus === "incomplete" && unresolvedCount === 0 ? (
                  <TriangleAlertIcon
                    aria-hidden
                    className="size-3.5 shrink-0 text-warning-foreground"
                  />
                ) : (
                  <MessageSquareIcon
                    aria-hidden
                    className={cn(
                      "size-3.5 shrink-0",
                      reviewsWarning ? "text-warning-foreground" : "text-muted-foreground",
                    )}
                  />
                )}
                <span className={reviewsWarning ? "text-warning-foreground" : undefined}>
                  {unresolvedCount > 0
                    ? activitySummary.threadsIncomplete
                      ? gt`${{ count: unresolvedCount }}+ unresolved`
                      : gt`${{ count: unresolvedCount }} unresolved`
                    : reviewsStatus === "incomplete"
                      ? gt`Reviews incomplete`
                      : activitySummary.totalCommentCount}
                </span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="inline-flex min-h-5 shrink-0 items-center gap-1">
          {!expanded ? renderCollapsedAction() : null}
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={expanded ? gt`Collapse pull request card` : gt`Expand pull request card`}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3.5 transition-transform duration-150", expanded && "rotate-180")}
            />
          </Button>
        </div>
      </div>

      {expanded ? (
        <div className="flex flex-col gap-2 px-3 pb-3 pt-1.5">
          <div className="flex flex-col gap-1">
            {canToggleChecks ? (
              <button
                type="button"
                aria-expanded={checksOpen}
                className="-ms-1.5 inline-flex max-w-full cursor-pointer items-center gap-2 self-start rounded-md py-0.5 pe-2 ps-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => setChecksOpen((current) => !current)}
              >
                <span className="inline-flex h-5 w-4.5 shrink-0 items-center justify-center">
                  {renderCiIcon()}
                </span>
                <span className="min-w-0 truncate font-medium">{checksSummaryText}</span>
                <ChevronDownIcon
                  aria-hidden
                  className={cn(
                    "size-3 shrink-0 text-muted-foreground transition-transform duration-150",
                    checksOpen && "rotate-180",
                  )}
                />
              </button>
            ) : (
              <div className="inline-flex max-w-full items-center gap-2 self-start py-0.5 text-xs text-foreground">
                <span className="inline-flex h-5 w-4.5 shrink-0 items-center justify-center">
                  {renderCiIcon()}
                </span>
                <span className="min-w-0 truncate font-medium">{checksSummaryText}</span>
              </div>
            )}

            {showChecksList ? (
              <div className="flex flex-col gap-0.5 ps-6.5 @max-[31rem]/msg-pr:ps-0">
                {visibleChecks.map(({ key, check }) => (
                  <button
                    key={key}
                    type="button"
                    disabled={check.url === null}
                    className={cn(
                      "-mx-1.5 flex min-w-0 items-center justify-between gap-2.5 rounded-md px-1.5 py-0.5 text-left text-xs transition-colors",
                      check.url !== null
                        ? "cursor-pointer hover:bg-muted/70"
                        : "cursor-default opacity-85",
                    )}
                    onClick={(event) => {
                      if (check.url) onOpenCheck(event, check.url);
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <PullRequestCheckStatusIcon status={check.status} />
                      <span className="truncate font-mono text-foreground">{check.name}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-2xs text-muted-foreground">
                      {pullRequestCheckStatusLabel(check, resolve)}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <button
              type="button"
              className="-ms-1.5 inline-flex max-w-full cursor-pointer items-center gap-2 self-start rounded-md py-0.5 pe-2 ps-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={(event) => onOpenPanel(event, { detailTab: "timeline" })}
            >
              <span
                aria-hidden
                className={cn(
                  "inline-flex h-5 w-4.5 shrink-0 items-center justify-center",
                  reviewsWarning
                    ? "text-warning-foreground"
                    : reviewsStatus === "complete"
                      ? "text-success-foreground"
                      : "text-muted-foreground",
                )}
              >
                {reviewsStatus === "incomplete" && unresolvedCount === 0 ? (
                  <TriangleAlertIcon className="size-3.5" />
                ) : unresolvedCount > 0 ? (
                  <MessageSquareIcon className="size-3.5" />
                ) : reviewsStatus === "complete" ? (
                  <ShieldCheckIcon className="size-3.5" />
                ) : (
                  <MessageSquareIcon className="size-3.5" />
                )}
              </span>
              <span className="min-w-0 truncate font-medium">{renderCommentSummaryLabel()}</span>
            </button>

            {visibleThreads.length > 0 ? (
              <div className="flex flex-col gap-0.5 ps-6.5 @max-[31rem]/msg-pr:ps-0">
                {visibleThreads.map((thread) => (
                  <ReviewThreadRow
                    key={thread.id}
                    thread={thread}
                    onOpen={(event) =>
                      onOpenPanel(event, {
                        detailTab: "timeline",
                        ...(thread.targetUrl ? { revealUrl: thread.targetUrl } : {}),
                      })
                    }
                  />
                ))}
                {hiddenThreadCount > 0 || activitySummary?.threadsIncomplete ? (
                  <button
                    type="button"
                    className="self-start rounded px-1 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                    onClick={(event) =>
                      onOpenPanel(event, {
                        detailTab: "timeline",
                        ...(firstHiddenThread?.targetUrl
                          ? { revealUrl: firstHiddenThread.targetUrl }
                          : {}),
                      })
                    }
                  >
                    {hiddenThreadCount > 0
                      ? gt`${plural(
                          { count: hiddenThreadCount },
                          {
                            one: part`+${{ count: hiddenThreadCount }} more review in details`,
                            other: part`+${{ count: hiddenThreadCount }} more reviews in details`,
                          },
                        )}`
                      : gt`View all reviews in details`}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {localUnsyncedWarning !== null && detail?.headSha ? (
            <div className="ms-6.5 flex items-center gap-1.5 rounded-lg bg-warning/10 px-2.5 py-1.5 text-2xs text-warning-foreground @max-[31rem]/msg-pr:ms-0">
              <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0" />
              <span>
                {localUnsyncedWarning === "uncommitted" ? (
                  <T>
                    Local uncommitted changes won't be included. Merging uses pushed commit{" "}
                    <Var>{detail.headSha.slice(0, 7)}</Var>.
                  </T>
                ) : (
                  <T>
                    Local unpushed commits won't be included. Merging uses pushed commit{" "}
                    <Var>{detail.headSha.slice(0, 7)}</Var>.
                  </T>
                )}
              </span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="inline-flex min-w-0 items-center ps-6.5 text-xs text-muted-foreground @max-[31rem]/msg-pr:ps-0">
              {activeConfirm !== null && detail ? (
                <span className="truncate font-mono text-2xs">
                  {gt`Into ${{ branch: activeConfirm.baseBranch }} · ${{ sha: activeConfirm.headSha.slice(0, 7) }}`}
                </span>
              ) : (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  className="-ms-2"
                  onClick={(event) => onOpenPanel(event, { detailTab: "summary" })}
                >
                  <T>Open details</T>
                  <ArrowUpRightIcon aria-hidden className="size-3.5" />
                </Button>
              )}
            </div>
            <div className="ms-auto inline-flex shrink-0 items-center gap-1.5">
              {renderFooterAction()}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function MessagePullRequestCard({
  mention,
  reference,
  environmentId,
  threadRef,
  cwd,
  canOperateThread,
}: {
  readonly mention: MessagePullRequestMention;
  readonly reference: PullRequestRef;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string | undefined;
  readonly canOperateThread: boolean;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const openPrLink = useOpenPrLink(threadRef);
  const openLink = useOpenLink(threadRef);
  const openInApp = useClientSettings((settings) => settings.pullRequestLinksOpenInApp);
  const serverConfigs = useServerConfigs();
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const lastSelectedMergeMethod = useUiStateStore((state) => state.pullRequestMergeMethod);
  const resolveProjectDefaultMergeMethod = usePullRequestDefaultMergeMethodResolver(
    environmentId,
    reference.projectId,
  );
  const runAction = useAtomCommand(pullRequestEnvironment.runAction, { reportFailure: false });

  const [expanded, setExpanded] = useState(false);
  const [pendingAction, setPendingAction] = useState<PullRequestAction | null>(null);
  const busyRef = useRef(false);

  const pullRequestKey = pullRequestRefKey(reference);
  const cardScopeKey = `${environmentId}:${pullRequestKey}`;

  const detailAtom = pullRequestEnvironment.detail({
    environmentId,
    input: { ...reference, allowStale: true },
  });
  const detailData = useEnvironmentQuerySelector(detailAtom, selectEnvironmentQueryData);
  const loadingDetail = useEnvironmentQuerySelector(detailAtom, isLoadingQuery);
  const detailFailed = useEnvironmentQuerySelector(detailAtom, isFailedQuery);
  const detailQuery = useEnvironmentQueryRefresh(detailAtom);

  const summary = useSharedPullRequestSummary(environmentId, reference, {
    restoreDetail: loadingDetail,
  });

  const supportsChecks =
    serverConfigs.get(environmentId)?.environment.capabilities.pullRequestChecks === true;
  const checksAtom =
    supportsChecks && detailData?.state === "open"
      ? pullRequestEnvironment.checks({ environmentId, input: reference })
      : null;
  const checksData = useEnvironmentQuerySelector(checksAtom, selectEnvironmentQueryData);
  const checksSettledEmpty = useEnvironmentQuerySelector(checksAtom, isSettledWithoutChecks);
  const checksQuery = useEnvironmentQueryRefresh(checksAtom);
  const checksAreNewer = useEnvironmentQueryIsNewer(checksAtom, detailAtom);

  const detail: PullRequestDetail | null = resolvePullRequestDetailChecks(
    detailData,
    checksData,
    checksAreNewer,
  );

  const activityAtom = pullRequestEnvironment.activity({
    environmentId,
    input: reference,
  });
  const activityData = useEnvironmentQuerySelector(activityAtom, selectEnvironmentQueryData);
  const loadingActivity = useEnvironmentQuerySelector(activityAtom, isLoadingQuery);
  const activityQuery = useEnvironmentQueryRefresh(activityAtom);
  const activitySummary = summarizeMessagePullRequestActivity(activityData);
  const reviewsStatus = resolveMessagePullRequestReviewsStatus(activitySummary);

  // Refresh activity when the polled detail revision advances, matching PullRequestDetailPanel.
  const [activityRevision, setActivityRevision] = useState<{
    readonly key: string;
    readonly updatedAt: string;
  } | null>(null);
  const [activityRevalidations, setActivityRevalidations] = useState(0);
  const detailRevision = detail ? `${detail.updatedAt}:${detail.headSha ?? ""}` : null;
  if (
    detailRevision !== null &&
    (activityRevision?.key !== cardScopeKey || activityRevision.updatedAt !== detailRevision)
  ) {
    const next = { key: cardScopeKey, updatedAt: detailRevision };
    if (!shouldRefreshPullRequestActivity(activityRevision, next)) {
      setActivityRevision(next);
    } else if (!activityQuery.isPending()) {
      setActivityRevision(next);
      setActivityRevalidations((count) => count + 1);
    }
  }
  const revalidateActivity = useEffectEvent(() => {
    activityQuery.refresh();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes activity after commit when render observes a new detail revision
  useEffect(() => {
    if (activityRevalidations > 0) revalidateActivity();
  }, [activityRevalidations]);

  const supportsThreadPullRequests = serverConfigs.get(environmentId) !== undefined;
  const stackReference =
    detail !== null &&
    detail.state === "open" &&
    detail.capabilities.stacks === true &&
    supportsThreadPullRequests
      ? {
          ...reference,
          host: reference.host ?? sourceControlClients.parseChangeRequestUrl(detail.url)?.link.host,
        }
      : null;
  const nativeStackQuery = usePullRequestStack(environmentId, stackReference);
  const nativeStack = nativeStackQuery.data;
  const supportsStackActions =
    supportsThreadPullRequests &&
    detail?.capabilities.stacks === true &&
    detail.capabilities.stackActions === true;
  const canMergeSingle = allowsSinglePullRequestMerge({
    supportsStackActions,
    hasStack: nativeStack !== null,
    stackPending: !nativeStackQuery.isFresh,
    stackError: nativeStackQuery.error,
  });
  const stackGuard: MessagePullRequestStackGuard = !supportsStackActions
    ? "allowed"
    : nativeStack !== null
      ? "stacked"
      : nativeStackQuery.error !== null
        ? "error"
        : nativeStackQuery.isFresh
          ? "allowed"
          : "checking";

  const vcsAtom =
    expanded &&
    detail?.state === "open" &&
    cwd !== undefined &&
    threadRef.environmentId === environmentId
      ? vcsEnvironment.status({ environmentId, input: { cwd } })
      : null;
  const vcsStatus = useEnvironmentQuerySelector(vcsAtom, selectEnvironmentQueryData);
  const matchesCurrentBranch =
    detail !== null &&
    vcsStatus !== null &&
    (vcsStatus.refName === detail.headBranch ||
      (vcsStatus.pr !== null &&
        sourceControlClients.isSameChangeRequest(vcsStatus.pr.url, detail.url)));
  const localUnsyncedWarning = !matchesCurrentBranch
    ? null
    : vcsStatus.hasWorkingTreeChanges
      ? "uncommitted"
      : vcsStatus.aheadCount > 0
        ? "unpushed"
        : null;

  const isOpenPr = detail?.state === "open";
  useLiveRefresh(
    () => {
      detailQuery.refresh();
    },
    { enabled: expanded && isOpenPr, key: `pull-request:${cardScopeKey}` },
  );
  usePullRequestChecksRefresh({
    refresh: () => {
      if (!checksQuery.isPending() && !detailQuery.isPending()) checksQuery.refresh();
    },
    enabled: expanded && isOpenPr && checksAtom !== null && !checksSettledEmpty,
    key: `msg-pr-checks:${cardScopeKey}`,
    checks: detail?.checks ?? [],
  });

  const checks = detail?.checks ?? [];
  const checksState = detail
    ? classifyMessagePullRequestChecks(checks)
    : summary?.checksState === "failing" ||
        summary?.checksState === "pending" ||
        summary?.checksState === "passing"
      ? summary.checksState
      : "none";
  const allowedMergeMethods = detail ? allowedPullRequestMergeMethods(detail) : [];
  const unresolvedCount = activitySummary?.unresolvedCount ?? 0;
  const cardAction = resolveMessagePullRequestCardAction({
    detail,
    checksState,
    unresolvedCount,
    reviewsStatus,
    stackGuard,
    canWrite,
    canHandoff: canOperateThread,
    allowedMergeMethods,
    pendingAction,
  });

  // Silently fall back to the plain inline link if the host could not read this PR.
  if (detailFailed && detail === null && summary === null) {
    return null;
  }

  const effectiveUrl = detail?.url ?? summary?.url ?? mention.url;
  const effectiveTitle = detail?.title ?? summary?.title ?? mention.repository;
  const effectiveState = detail?.state ?? summary?.state ?? "open";
  const effectiveIsDraft = detail?.isDraft ?? summary?.isDraft ?? false;

  const executeAction = async (
    action: PullRequestAction,
    options?: {
      readonly method?: PullRequestMergeMethod;
      readonly expectedHeadSha?: string;
      readonly expectedBaseBranch?: string;
    },
  ) => {
    if (busyRef.current || !canWrite || detail === null) return;
    if (
      (action === "merge" || action === "enable-auto-merge" || action === "disable-auto-merge") &&
      !canMergeSingle
    ) {
      return;
    }
    busyRef.current = true;
    setPendingAction(action);
    const chosenMethod = options?.method;
    const expectedBaseBranch = options?.expectedBaseBranch;
    const result = await runAction({
      environmentId,
      input: {
        ...reference,
        action,
        ...mergeHeadPin(action, options?.expectedHeadSha),
        // Pass resolveMergeMethod on single-PR merge and auto-merge so client-runtime re-verifies fresh detail, base branch & stack membership.
        ...((action === "merge" || action === "enable-auto-merge") && chosenMethod
          ? {
              resolveMergeMethod: (fresh) => {
                if (expectedBaseBranch !== undefined && fresh.baseBranch !== expectedBaseBranch) {
                  throw new Error(gt`Base branch changed. Refresh and confirm before merging.`);
                }
                if (!allowedPullRequestMergeMethods(fresh).includes(chosenMethod)) {
                  throw new Error(gt`Merge methods changed. Refresh before merging.`);
                }
                return chosenMethod;
              },
            }
          : chosenMethod
            ? { mergeMethod: chosenMethod }
            : {}),
      },
    });
    busyRef.current = false;
    setPendingAction(null);
    detailQuery.refresh();
    if (checksAtom !== null) checksQuery.refresh();
    activityQuery.refresh();
    nativeStackQuery.refresh();
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title:
          action === "merge"
            ? gt`Could not merge this pull request`
            : action === "enable-auto-merge"
              ? gt`Could not enable auto-merge`
              : action === "disable-auto-merge"
                ? gt`Could not disable auto-merge`
                : gt`Could not mark this ready for review`,
        description: readableFailure(
          squashAtomCommandFailure(result),
          gt`The host refused this action. Open details and try again.`,
        ),
      });
      return;
    }
    toastManager.add({
      type: "success",
      title:
        action === "merge"
          ? gt`Merge requested`
          : action === "enable-auto-merge"
            ? gt`Auto-merge enabled`
            : action === "disable-auto-merge"
              ? gt`Auto-merge disabled`
              : gt`Marked ready for review`,
    });
  };

  const openInPanel = (
    event: MouseEvent<HTMLElement>,
    options?: { readonly detailTab?: PullRequestDetailTab; readonly revealUrl?: string },
  ) => {
    event.stopPropagation();
    const targetUrl = options?.revealUrl ?? effectiveUrl;
    if (!openInApp || shouldOpenExternally(event)) {
      openPrLink(event, targetUrl);
      return;
    }
    event.preventDefault();
    const hostRef = rightPanelHostRef(threadRef);
    const panelTarget = {
      ...(hostRef.environmentId === environmentId ? {} : { environmentId }),
      projectId: reference.projectId,
      ...(reference.host === undefined ? {} : { host: reference.host }),
      repository: reference.repository,
      number: reference.number,
      url: effectiveUrl,
      ...(options?.revealUrl === undefined ? {} : { revealUrl: options.revealUrl }),
      ...(options?.detailTab === undefined ? {} : { detailTab: options.detailTab }),
    };
    const store = useRightPanelStore.getState();
    store.openPullRequest(hostRef, panelTarget);
    if (options?.detailTab !== undefined && options.revealUrl === undefined) {
      store.setPullRequestDetailTab(hostRef, pullRequestSurfaceId(panelTarget), options.detailTab);
    }
  };

  const handOffToComposer = (kind: "conflicts" | "findings") => {
    if (detail === null) return;
    const task =
      kind === "conflicts"
        ? {
            prompt: buildResolveConflictsPrompt({
              number: detail.number,
              url: detail.url,
              headBranch: detail.headBranch,
              baseBranch: detail.baseBranch,
              inThisThread: true,
            }),
          }
        : buildFixFindingsHandoff({
            number: detail.number,
            title: detail.title,
            url: detail.url,
            headBranch: detail.headBranch,
            baseBranch: detail.baseBranch,
            state: detail.state,
            isDraft: detail.isDraft,
            reviewThreads: activityData?.reviewThreads ?? [],
            comments: activityData?.comments ?? [],
            checks: detail.checks,
            commentsTruncated: activityData?.commentsTruncated ?? false,
            inThisThread: true,
          });
    writeHandoffToComposer(threadRef, task);
    toastManager.add({
      type: "success",
      title: gt`Added to the composer`,
      description: gt`The task is in the composer. Read it over, then send.`,
    });
  };

  const canDisableAutoMerge =
    canWrite &&
    canMergeSingle &&
    detail !== null &&
    detail.mergeQueue === undefined &&
    detail.capabilities.actions.includes("disable-auto-merge") &&
    detail.viewerPermissions.actions.includes("disable-auto-merge");

  return (
    <MessagePullRequestCardView
      cardScopeKey={cardScopeKey}
      number={mention.number}
      title={effectiveTitle}
      url={effectiveUrl}
      state={effectiveState}
      isDraft={effectiveIsDraft}
      detail={detail}
      loadingDetail={loadingDetail}
      checksState={checksState}
      activitySummary={activitySummary}
      reviewsStatus={reviewsStatus}
      loadingActivity={loadingActivity}
      cardAction={cardAction}
      allowedMergeMethods={allowedMergeMethods}
      projectDefaultMergeMethod={resolveProjectDefaultMergeMethod()}
      lastSelectedMergeMethod={lastSelectedMergeMethod}
      actionPending={pendingAction !== null}
      isStacked={nativeStack !== null}
      canDisableAutoMerge={canDisableAutoMerge}
      localUnsyncedWarning={localUnsyncedWarning}
      onExpandedChange={setExpanded}
      onConfirmMerge={({ action, method, expectedHeadSha, expectedBaseBranch }) =>
        void executeAction(action, { method, expectedHeadSha, expectedBaseBranch })
      }
      onPersistMergeMethod={(method) =>
        useUiStateStore.getState().setPullRequestMergeMethod(method)
      }
      onOpenPanel={openInPanel}
      onOpenCheck={(event, checkUrl) => {
        void openLink(checkUrl, { event }).catch((error: unknown) => {
          console.error(error);
          toastManager.add({
            type: "error",
            title: resolve(msg("Unable to open check details")),
          });
        });
      }}
      onHandoff={handOffToComposer}
      onDisableAutoMerge={() => void executeAction("disable-auto-merge")}
      onMarkReady={() => void executeAction("ready")}
    />
  );
}

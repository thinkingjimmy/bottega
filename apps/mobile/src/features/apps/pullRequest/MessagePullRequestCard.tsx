/**
 * [INPUT]: One resolved PR mention from an assistant message and its scoped thread ref.
 * [OUTPUT]: A native progressive-disclosure PR card with CI, cleaned review threads, and split merge.
 * [POS]: Renders the D1-C interactive PR card beneath assistant messages in the mobile thread feed.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import {
  classifyMessagePullRequestChecks,
  pullRequestCodeTabUrl,
  resolveMessagePullRequestCardAction,
  resolveMessagePullRequestReviewsStatus,
  summarizeMessagePullRequestActivity,
  summarizeMessagePullRequestCheckCounts,
  type MessagePullRequestMention,
  type MessagePullRequestStackGuard,
  type MessagePullRequestThreadSummary,
} from "@t3tools/client-runtime/bottega/message-pr-card";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  appendPullRequestAgentPrompt,
  pullRequestComposerContext,
  type PullRequestAgentTask,
} from "@t3tools/client-runtime/pull-request-agent-tasks";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  PullRequestAction,
  PullRequestCheck,
  PullRequestDetail,
  PullRequestMergeMethod,
  PullRequestRef,
} from "@t3tools/contracts/pullRequest";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, part, plural, T, useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { cn } from "../../../lib/cn";
import { tryOpenWebLink } from "../../../lib/openExternalUrl";
import { scopedThreadKey } from "../../../lib/scopedEntities";
import { uuidv4 } from "../../../lib/uuid";
import { useOpenPullRequest } from "../../../native/useOpenPullRequest";
import { useEnvironmentServerConfig } from "../../../state/entities";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { composerPullRequests } from "../../../state/pull-requests";
import { useEnvironmentQuery } from "../../../state/query";
import { useEnvironmentScope } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import {
  getComposerDraftSnapshot,
  insertComposerDraftContext,
  setComposerDraftText,
  waitForComposerDraftsLoaded,
} from "../../../state/use-composer-drafts";
import {
  allowedPullRequestMergeMethods as allowedMergeMethods,
  canPerformPullRequestAction,
} from "@t3tools/client-runtime/pull-request-actions";
import { MERGE_METHODS, resolveMergeMethod } from "../../pull-requests/pullRequestActions";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import {
  PullRequestAvatar,
  PullRequestDiffStats,
} from "../../pull-requests/PullRequestPresentation";
import { singlePullRequestMergeAllowed } from "../../pull-requests/pullRequestStack";
import {
  checkStatus,
  isFailingCheck,
  pullRequestChecksSummary,
  pullRequestStatus,
} from "../../pull-requests/pullRequestStatus";
import { usePullRequestConnected } from "../../pull-requests/usePullRequestConnected";
import { usePullRequestStack } from "../../pull-requests/usePullRequestStack";
import { requestPullRequestSection } from "./pullRequestSectionIntent";

const MAX_VISIBLE_THREADS = 5;

// Native iOS small ActivityIndicator is fixed at 20pt; scale it to match 12–14pt inline card icons.
const IOS_SMALL_SPINNER_SIZE = 20;

function PullRequestInlineSpinner({
  size,
  colorClassName,
}: {
  readonly size: number;
  readonly colorClassName: string;
}) {
  if (Platform.OS === "android") {
    return <AppActivityIndicator size={size} colorClassName={colorClassName} />;
  }
  return (
    <View className="items-center justify-center" style={{ width: size, height: size }}>
      <AppActivityIndicator
        size="small"
        colorClassName={colorClassName}
        style={{ transform: [{ scale: size / IOS_SMALL_SPINNER_SIZE }] }}
      />
    </View>
  );
}

const OUTLINE_COLLAPSED_BUTTON_CLASS =
  "flex-row items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 active:opacity-70";
const OUTLINE_FOOTER_BUTTON_CLASS =
  "flex-row items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 active:opacity-70";
const SOLID_MERGE_CONFIRM_BUTTON_CLASS =
  "flex-row items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1.5 active:opacity-80";
const SOLID_AUTO_MERGE_CONFIRM_BUTTON_CLASS =
  "flex-row items-center gap-1.5 rounded-lg bg-prominent-action px-3 py-1.5 active:opacity-80";

type ConfirmableMergeAction = "merge" | "enable-auto-merge";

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

function shortChecksCountLabel(
  checks: ReadonlyArray<PullRequestCheck>,
  checksState: ReturnType<typeof classifyMessagePullRequestChecks>,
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

function ReviewThreadLine({
  thread,
  onPress,
}: {
  readonly thread: MessagePullRequestThreadSummary;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const displayHeadline = thread.headline ?? thread.shortFile ?? gt`Review comment`;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="-mx-1.5 flex-row items-center gap-2 rounded-lg px-1.5 py-1.5 active:bg-subtle-strong"
    >
      {thread.isBot ? (
        <View className="size-4.5 items-center justify-center rounded-full bg-subtle-strong">
          <SymbolView name="robot" size={11} tintColorClassName="accent-icon-muted" />
        </View>
      ) : (
        <PullRequestAvatar actor={thread.author} size={18} />
      )}
      {thread.severity ? (
        <Text
          className={cn(
            "shrink-0 font-mono text-2xs font-t3-semibold",
            thread.severity === "P0" || thread.severity === "P1"
              ? "text-danger-foreground"
              : "text-warning-foreground",
          )}
        >
          {thread.severity}
        </Text>
      ) : null}
      <Text numberOfLines={1} className="min-w-0 flex-1 text-xs text-foreground">
        {displayHeadline}
      </Text>
      {thread.replyCount > 1 ? (
        <Text className="shrink-0 text-2xs tabular-nums text-foreground-muted">
          {gt`${plural(
            { count: thread.replyCount },
            {
              one: part`${{ count: thread.replyCount }} msg`,
              other: part`${{ count: thread.replyCount }} msgs`,
            },
          )}`}
        </Text>
      ) : null}
      <SymbolView name="chevron.right" size={11} tintColorClassName="accent-icon-muted" />
    </Pressable>
  );
}

export function MessagePullRequestCard({
  mention,
  reference,
  environmentId,
  threadRef,
}: {
  readonly mention: MessagePullRequestMention;
  readonly reference: PullRequestRef;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const openPullRequest = useOpenPullRequest({
    context: { environmentId: String(environmentId), projectId: String(reference.projectId) },
  });
  const connected = usePullRequestConnected(environmentId);
  const canWriteScope = useAtomValue(composerPullRequests.runAction.permissionAtom(environmentId));
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const canWrite = connected && canWriteScope;
  const preferences = useAtomValue(mobilePreferencesAtom);
  const serverSettings = useEnvironmentServerConfig(environmentId)?.settings;
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const runAction = useAtomCommand(composerPullRequests.runAction, { reportFailure: false });

  const [expanded, setExpanded] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PullRequestMergeMethod | null>(null);
  const [pendingAction, setPendingAction] = useState<PullRequestAction | null>(null);
  const [confirmState, setConfirmState] = useState<{
    readonly action: ConfirmableMergeAction;
    readonly scope: string;
    readonly headSha: string;
    readonly baseBranch: string;
  } | null>(null);
  const busyRef = useRef(false);

  const cardScopeKey = `${environmentId}:${reference.projectId}:${reference.host ?? ""}:${reference.repository}#${reference.number}`;
  const detailTarget = {
    environmentId,
    input: { ...reference, allowStale: true },
  };
  const activityTarget = {
    environmentId,
    input: reference,
  };
  const detailQuery = useEnvironmentQuery(composerPullRequests.detail(detailTarget));
  const activityQuery = useEnvironmentQuery(composerPullRequests.activity(activityTarget));
  const refreshDetail = useAtomRefresh(composerPullRequests.detail(detailTarget));
  const refreshActivity = useAtomRefresh(composerPullRequests.activity(activityTarget));

  const detail: PullRequestDetail | null = detailQuery.data;
  const activitySummary = summarizeMessagePullRequestActivity(activityQuery.data);
  const reviewsStatus = resolveMessagePullRequestReviewsStatus(activitySummary);

  // Refresh activity when detail revision advances so newly added/resolved comments stay current.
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
    if (activityRevision === null || activityRevision.key !== next.key) {
      setActivityRevision(next);
    } else if (!activityQuery.isPending) {
      setActivityRevision(next);
      setActivityRevalidations((count) => count + 1);
    }
  }
  const revalidateActivity = useEffectEvent(() => {
    refreshActivity();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes activity after commit when render observes a new detail revision
  useEffect(() => {
    if (activityRevalidations > 0) revalidateActivity();
  }, [activityRevalidations]);

  const stackParams = {
    environmentId: String(environmentId),
    projectId: String(reference.projectId),
    repository: reference.repository,
    number: reference.number,
    ...(reference.host === undefined ? {} : { host: reference.host }),
  };
  const stack = usePullRequestStack(stackParams, detail?.state === "open" ? detail : null);
  const canMergeSingle = singlePullRequestMergeAllowed({
    supportsStackActions: stack.supportsStackActions,
    hasStack: stack.stack !== null,
    isFresh: stack.isFresh,
  });
  const stackGuard: MessagePullRequestStackGuard = !stack.supportsStackActions
    ? "allowed"
    : stack.stack !== null
      ? "stacked"
      : stack.error !== null
        ? "error"
        : stack.isFresh
          ? "allowed"
          : "checking";

  const checks = detail?.checks ?? [];
  const checksState = detail ? classifyMessagePullRequestChecks(checks) : "none";
  const methods = detail ? allowedMergeMethods(detail) : [];
  const resolvedMethod = detail
    ? resolveMergeMethod(
        detail,
        selectedMethod,
        serverSettings
          ? resolveProjectSettings(serverSettings, reference.projectId).settings
              .pullRequestMergeMethod
          : null,
        AsyncResult.isSuccess(preferences) ? preferences.value.pullRequestMergeMethod : undefined,
      )
    : undefined;
  const activeMethod: PullRequestMergeMethod = resolvedMethod ?? "squash";
  const unresolvedCount = activitySummary?.unresolvedCount ?? 0;

  const cardAction = resolveMessagePullRequestCardAction({
    detail,
    checksState,
    unresolvedCount,
    reviewsStatus,
    stackGuard,
    canWrite,
    canHandoff: canOperate,
    allowedMergeMethods: methods,
    pendingAction,
  });

  const mergeScope = JSON.stringify([cardScopeKey, detail?.baseBranch ?? null, activeMethod]);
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

  // Silently fall back to the inline link when the PR cannot be read.
  if (detailQuery.error !== null && detail === null) {
    return null;
  }

  const effectiveUrl = detail?.url ?? mention.url;
  const effectiveTitle = detail?.title ?? mention.repository;
  const statusPresentation = pullRequestStatus(
    { state: detail?.state ?? "open", isDraft: detail?.isDraft ?? false },
    resolve,
  );
  const terminology = sourceControlClients.get(detail?.provider ?? mention.provider).changeRequest;

  const performAction = async (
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
    const response = await runAction({
      environmentId,
      input: {
        ...reference,
        action,
        ...(options?.expectedHeadSha ? { expectedHeadSha: options.expectedHeadSha } : {}),
        // Pass resolveMergeMethod on single-PR merge and auto-merge so client-runtime re-verifies fresh detail, base branch & stack membership.
        ...((action === "merge" || action === "enable-auto-merge") && chosenMethod
          ? {
              resolveMergeMethod: (fresh) => {
                if (expectedBaseBranch !== undefined && fresh.baseBranch !== expectedBaseBranch) {
                  throw new Error(gt`Base branch changed. Refresh and confirm before merging.`);
                }
                if (
                  !canPerformPullRequestAction(fresh, action) ||
                  !allowedMergeMethods(fresh).includes(chosenMethod)
                ) {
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
    refreshDetail();
    refreshActivity();
    stack.refresh();
    if (AsyncResult.isFailure(response)) {
      const cause = squashAtomCommandFailure(response);
      Dialog.alert(
        gt`Couldn't complete the pull request action`,
        cause instanceof Error
          ? (errorDisplayMessage(cause, resolve) ?? cause.message)
          : gt`Try again.`,
      );
    }
  };

  const handOffToComposer = async (task: PullRequestAgentTask) => {
    if (detail === null) return;
    await waitForComposerDraftsLoaded();
    const draftKey = scopedThreadKey(threadRef.environmentId, threadRef.threadId);
    const context = pullRequestComposerContext(
      {
        number: detail.number,
        title: detail.title,
        url: detail.url,
        headBranch: detail.headBranch,
        baseBranch: detail.baseBranch,
        state: detail.state,
        isDraft: detail.isDraft,
      },
      uuidv4(),
    );
    const draft = getComposerDraftSnapshot(draftKey);
    const attached = draft.context?.records.some(
      (record) =>
        record.kind === "review-comment" &&
        "pullRequest" in record &&
        record.pullRequest?.url === detail.url,
    );
    if (
      !attached &&
      !insertComposerDraftContext(
        draftKey,
        {
          text: `${formatComposerContextReference(context)} `,
          context: { version: 1, records: [context] },
        },
        { text: draft.text, start: draft.text.length, end: draft.text.length },
      )
    ) {
      Dialog.alert(
        gt`Couldn't add to draft`,
        gt`Remove some context from this thread's draft, then try again.`,
      );
      return;
    }
    const withContext = getComposerDraftSnapshot(draftKey);
    setComposerDraftText(
      draftKey,
      appendPullRequestAgentPrompt(withContext.text, task, terminology),
    );
  };

  const armConfirm = (action: ConfirmableMergeAction) => {
    if (cardAction !== action || !detail?.headSha || busyRef.current) return;
    setExpanded(true);
    setConfirmState({
      action,
      scope: mergeScope,
      headSha: detail.headSha,
      baseBranch: detail.baseBranch,
    });
  };

  const executeConfirm = () => {
    if (activeConfirm === null || busyRef.current) return;
    const { action, headSha, baseBranch } = activeConfirm;
    setConfirmState(null);
    void performAction(action, {
      method: activeMethod,
      expectedHeadSha: headSha,
      expectedBaseBranch: baseBranch,
    });
  };

  const isStacked = stack.stack !== null;
  const canDisableAutoMerge =
    canWrite &&
    canMergeSingle &&
    detail !== null &&
    detail.mergeQueue === undefined &&
    canPerformPullRequestAction(detail, "disable-auto-merge");

  const urgentChecks = checks.filter(
    (check) =>
      isFailingCheck(check) || check.status === "pending" || check.status === "action-required",
  );
  const completedChecks = checks.filter(
    (check) =>
      !isFailingCheck(check) && check.status !== "pending" && check.status !== "action-required",
  );
  const visibleChecks = keyChecks(
    checksOpen ? [...urgentChecks, ...completedChecks] : urgentChecks,
  );
  const canToggleChecks = checks.length > 0 && (checksOpen || completedChecks.length > 0);
  const checksSummary = detail ? pullRequestChecksSummary(detail, resolve) : null;
  const shortChecks = shortChecksCountLabel(checks, checksState, resolve);
  const shortMethod = mergeMethodShortLabel(activeMethod, resolve);

  const visibleThreads = (activitySummary?.unresolvedThreads ?? []).slice(0, MAX_VISIBLE_THREADS);
  const firstHiddenThread = activitySummary?.unresolvedThreads[MAX_VISIBLE_THREADS] ?? null;
  const hiddenThreadCount = Math.max(
    0,
    (activitySummary?.unresolvedThreads.length ?? 0) - visibleThreads.length,
  );
  const reviewsWarning = unresolvedCount > 0 || reviewsStatus === "incomplete";

  const renderCommentSummaryText = () => {
    if (activitySummary === null) {
      return activityQuery.isPending ? gt`Loading reviews…` : gt`Couldn't load reviews`;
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

  const renderMergeMethodMenu = (tintColorClassName: string) => (
    <Menu
      title={gt`Change merge method`}
      actions={methods.map((id) => ({
        id,
        title: resolve(MERGE_METHODS[id].title),
        subtitle: resolve(MERGE_METHODS[id].description),
        state: id === activeMethod ? ("on" as const) : ("off" as const),
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = methods.find((candidate) => candidate === nativeEvent.event);
        if (picked) {
          setSelectedMethod(picked);
          void savePreferences({ pullRequestMergeMethod: picked });
        }
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Change merge method`}
        className="items-center justify-center px-2 py-1.5 active:opacity-70"
      >
        <SymbolView name="chevron.down" size={11} tintColorClassName={tintColorClassName} />
      </Pressable>
    </Menu>
  );

  const openPullRequestSection = (url: string, section?: "overview" | "activity") => {
    if (section !== undefined) {
      requestPullRequestSection(stackParams, section);
    }
    void openPullRequest(url);
  };

  const renderCollapsedAction = () => {
    if (cardAction === "merging") {
      return (
        <View className="flex-row items-center gap-1.5 rounded-lg bg-adaptive-emerald-500-a12-a16 px-2.5 py-1">
          <PullRequestInlineSpinner size={12} colorClassName="accent-adaptive-emerald-600-400" />
          <Text className="text-xs font-t3-medium text-adaptive-emerald-600-400">
            <T>Merging…</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "merged") {
      return (
        <View className="flex-row items-center gap-1 px-1">
          <SymbolView
            name={PullRequestGlyph.merged}
            size={13}
            tintColorClassName="accent-adaptive-violet-600-400"
          />
          <Text className="text-xs font-t3-medium text-adaptive-violet-600-400">
            <T>Merged</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "closed") {
      return (
        <View className="flex-row items-center gap-1 px-1">
          <SymbolView
            name={PullRequestGlyph.closed}
            size={13}
            tintColorClassName="accent-icon-muted"
          />
          <Text className="text-xs font-t3-medium text-foreground-muted">
            <T>Closed</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "resolve-conflicts") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => void handOffToComposer("conflicts")}
          className="flex-row items-center gap-1 rounded-lg border border-warning-border bg-warning px-2.5 py-1 active:opacity-70"
        >
          <SymbolView
            name={PullRequestGlyph.conflicting}
            size={12}
            tintColorClassName="accent-warning-foreground"
          />
          <Text className="text-xs font-t3-medium text-warning-foreground">
            <T>Conflicts</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "fix-checks") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => void handOffToComposer("feedback")}
          className="flex-row items-center gap-1 rounded-lg border border-danger-border bg-danger px-2.5 py-1 active:opacity-70"
        >
          <SymbolView
            name="wrench.and.screwdriver"
            size={12}
            tintColorClassName="accent-danger-foreground"
          />
          <Text className="text-xs font-t3-medium text-danger-foreground">
            <T>Fix CI</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "address-reviews") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => void handOffToComposer("feedback")}
          className={OUTLINE_COLLAPSED_BUTTON_CLASS}
        >
          <SymbolView name="wrench.and.screwdriver" size={12} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Reviews</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "merge-stack") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => openPullRequestSection(effectiveUrl, "overview")}
          className={OUTLINE_COLLAPSED_BUTTON_CLASS}
        >
          <SymbolView name={PullRequestGlyph.stack} size={12} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Stack</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "checking-stack") {
      return (
        <View className="flex-row items-center gap-1 px-1">
          <PullRequestInlineSpinner size={12} colorClassName="accent-icon-muted" />
          <Text className="text-xs text-foreground-muted">
            <T>Checking stack…</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "enable-auto-merge") {
      return (
        <Pressable
          accessibilityRole="button"
          disabled={pendingAction !== null}
          onPress={() => armConfirm("enable-auto-merge")}
          className={OUTLINE_COLLAPSED_BUTTON_CLASS}
        >
          <SymbolView name="clock" size={12} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Auto-merge</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "auto-merge-armed") {
      return (
        <Pressable
          accessibilityRole="button"
          disabled={pendingAction !== null || (!isStacked && !canDisableAutoMerge)}
          onPress={() => {
            if (isStacked) {
              openPullRequestSection(effectiveUrl, "overview");
            } else if (canDisableAutoMerge) {
              void performAction("disable-auto-merge");
            }
          }}
          className={OUTLINE_COLLAPSED_BUTTON_CLASS}
        >
          <SymbolView name="clock" size={12} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Auto-merge on</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "mark-ready") {
      return (
        <Pressable
          accessibilityRole="button"
          disabled={pendingAction !== null}
          onPress={() => void performAction("ready")}
          className={OUTLINE_COLLAPSED_BUTTON_CLASS}
        >
          <SymbolView name="checkmark" size={12} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Ready</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "merge") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => armConfirm("merge")}
          className="flex-row items-center gap-1 rounded-lg border border-adaptive-emerald-600-400/25 bg-adaptive-emerald-500-a12-a16 px-2.5 py-1 active:opacity-70"
        >
          <SymbolView
            name={PullRequestGlyph.merged}
            size={12}
            tintColorClassName="accent-adaptive-emerald-600-400"
          />
          <Text className="text-xs font-t3-medium text-adaptive-emerald-600-400">
            {gt({ context: "verb, merges a pull request" })`Merge`}
          </Text>
        </Pressable>
      );
    }
    return null;
  };

  const renderFooterAction = () => {
    if (cardAction === "merging") {
      return (
        <View className="flex-row items-center gap-1.5 rounded-lg bg-adaptive-emerald-500-a12-a16 px-3 py-1.5">
          <PullRequestInlineSpinner size={13} colorClassName="accent-adaptive-emerald-600-400" />
          <Text className="text-xs font-t3-medium text-adaptive-emerald-600-400">
            <T>Merging…</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "merged") {
      return (
        <View className="flex-row items-center gap-1.5">
          <SymbolView
            name={PullRequestGlyph.merged}
            size={13}
            tintColorClassName="accent-adaptive-violet-600-400"
          />
          <Text className="text-xs font-t3-medium text-adaptive-violet-600-400">
            <T>Merged</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "closed") {
      return (
        <View className="flex-row items-center gap-1.5">
          <SymbolView
            name={PullRequestGlyph.closed}
            size={13}
            tintColorClassName="accent-icon-muted"
          />
          <Text className="text-xs font-t3-medium text-foreground-muted">
            <T>Closed</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "resolve-conflicts") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => void handOffToComposer("conflicts")}
          className="flex-row items-center gap-1.5 rounded-lg border border-warning-border bg-warning px-3 py-1.5 active:opacity-70"
        >
          <SymbolView
            name={PullRequestGlyph.conflicting}
            size={13}
            tintColorClassName="accent-warning-foreground"
          />
          <Text className="text-xs font-t3-medium text-warning-foreground">
            <T>Resolve conflicts</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "fix-checks") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => void handOffToComposer("feedback")}
          className="flex-row items-center gap-1.5 rounded-lg border border-danger-border bg-danger px-3 py-1.5 active:opacity-70"
        >
          <SymbolView
            name="wrench.and.screwdriver"
            size={13}
            tintColorClassName="accent-danger-foreground"
          />
          <Text className="text-xs font-t3-medium text-danger-foreground">
            <T>Ask agent to fix CI</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "address-reviews") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => void handOffToComposer("feedback")}
          className={OUTLINE_FOOTER_BUTTON_CLASS}
        >
          <SymbolView name="wrench.and.screwdriver" size={13} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Ask agent to address reviews</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "reviews-unknown") {
      if (activityQuery.isPending) {
        return (
          <View className="flex-row items-center gap-1.5">
            <PullRequestInlineSpinner size={13} colorClassName="accent-icon-muted" />
            <Text className="text-xs text-foreground-muted">
              <T>Checking reviews…</T>
            </Text>
          </View>
        );
      }
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => openPullRequestSection(effectiveUrl, "activity")}
          className={OUTLINE_FOOTER_BUTTON_CLASS}
        >
          <SymbolView name="bubble.left" size={13} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Check reviews</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "merge-stack") {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => openPullRequestSection(effectiveUrl, "overview")}
          className={OUTLINE_FOOTER_BUTTON_CLASS}
        >
          <SymbolView name={PullRequestGlyph.stack} size={13} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Manage stack in details</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "checking-stack") {
      return (
        <View className="flex-row items-center gap-1.5">
          <PullRequestInlineSpinner size={13} colorClassName="accent-icon-muted" />
          <Text className="text-xs text-foreground-muted">
            <T>Checking stack…</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "auto-merge-armed") {
      return (
        <Pressable
          accessibilityRole="button"
          disabled={pendingAction !== null || (!isStacked && !canDisableAutoMerge)}
          onPress={() => {
            if (isStacked) {
              openPullRequestSection(effectiveUrl, "overview");
            } else if (canDisableAutoMerge) {
              void performAction("disable-auto-merge");
            }
          }}
          className={OUTLINE_FOOTER_BUTTON_CLASS}
        >
          <SymbolView name="clock" size={13} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            {isStacked ? <T>Manage stack in details</T> : <T>Auto-merge enabled</T>}
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "mark-ready") {
      return (
        <Pressable
          accessibilityRole="button"
          disabled={pendingAction !== null}
          onPress={() => void performAction("ready")}
          className={OUTLINE_FOOTER_BUTTON_CLASS}
        >
          <SymbolView name="checkmark" size={13} tintColorClassName="accent-icon" />
          <Text className="text-xs font-t3-medium text-foreground">
            <T>Mark ready for review</T>
          </Text>
        </Pressable>
      );
    }
    if (cardAction === "review-required") {
      return (
        <View className="flex-row items-center gap-1.5">
          <SymbolView name="clock" size={13} tintColorClassName="accent-icon-muted" />
          <Text className="text-xs text-foreground-muted">
            <T>Awaiting approval</T>
          </Text>
        </View>
      );
    }
    if (cardAction === "checks-pending") {
      return (
        <View className="flex-row items-center gap-1.5">
          <PullRequestInlineSpinner size={13} colorClassName="accent-warning-foreground" />
          <Text className="text-xs text-foreground-muted">
            <T>Checks running</T>
          </Text>
        </View>
      );
    }
    if (cardAction !== "merge" && cardAction !== "enable-auto-merge") return null;

    if (activeConfirm !== null) {
      const isMergeConfirm = activeConfirm.action === "merge";
      return (
        <View className="flex-row items-center gap-1.5">
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmState(null)}
            className="rounded-lg px-2.5 py-1.5 active:bg-subtle-strong"
          >
            <Text className="text-xs font-t3-medium text-foreground-muted">
              <T>Cancel</T>
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={pendingAction !== null}
            onPress={executeConfirm}
            className={
              isMergeConfirm
                ? SOLID_MERGE_CONFIRM_BUTTON_CLASS
                : SOLID_AUTO_MERGE_CONFIRM_BUTTON_CLASS
            }
          >
            <SymbolView
              name={isMergeConfirm ? PullRequestGlyph.merged : "clock"}
              size={13}
              tintColorClassName={
                isMergeConfirm ? "accent-white" : "accent-prominent-action-foreground"
              }
            />
            <Text
              className={cn(
                "text-xs font-t3-semibold",
                isMergeConfirm ? "text-white" : "text-prominent-action-foreground",
              )}
            >
              {isMergeConfirm
                ? gt`Confirm ${{ method: shortMethod }}`
                : gt`Confirm auto-merge (${{ method: shortMethod }})`}
            </Text>
          </Pressable>
        </View>
      );
    }

    if (cardAction === "enable-auto-merge") {
      const autoLabel = gt`Auto-merge (${{ method: shortMethod }})`;
      if (methods.length <= 1) {
        return (
          <Pressable
            accessibilityRole="button"
            disabled={pendingAction !== null}
            onPress={() => armConfirm("enable-auto-merge")}
            className={OUTLINE_FOOTER_BUTTON_CLASS}
          >
            <SymbolView name="clock" size={13} tintColorClassName="accent-icon" />
            <Text className="text-xs font-t3-medium text-foreground">{autoLabel}</Text>
          </Pressable>
        );
      }
      return (
        <View className="flex-row items-stretch overflow-hidden rounded-lg border border-border bg-card">
          <Pressable
            accessibilityRole="button"
            disabled={pendingAction !== null}
            onPress={() => armConfirm("enable-auto-merge")}
            className="flex-row items-center gap-1.5 py-1.5 pl-2.5 pr-2 active:opacity-70"
          >
            <SymbolView name="clock" size={13} tintColorClassName="accent-icon" />
            <Text className="text-xs font-t3-medium text-foreground">{autoLabel}</Text>
          </Pressable>
          <View className="my-1 w-px bg-border" />
          {renderMergeMethodMenu("accent-icon-muted")}
        </View>
      );
    }

    if (methods.length <= 1) {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => armConfirm("merge")}
          className="flex-row items-center gap-1.5 rounded-lg border border-adaptive-emerald-600-400/25 bg-adaptive-emerald-500-a12-a16 px-3 py-1.5 active:opacity-70"
        >
          <SymbolView
            name={PullRequestGlyph.merged}
            size={13}
            tintColorClassName="accent-adaptive-emerald-600-400"
          />
          <Text className="text-xs font-t3-medium text-adaptive-emerald-600-400">
            {shortMethod}
          </Text>
        </Pressable>
      );
    }

    return (
      <View className="flex-row items-stretch overflow-hidden rounded-lg border border-adaptive-emerald-600-400/25 bg-adaptive-emerald-500-a12-a16">
        <Pressable
          accessibilityRole="button"
          onPress={() => armConfirm("merge")}
          className="flex-row items-center gap-1.5 py-1.5 pl-2.5 pr-2 active:opacity-70"
        >
          <SymbolView
            name={PullRequestGlyph.merged}
            size={13}
            tintColorClassName="accent-adaptive-emerald-600-400"
          />
          <Text className="text-xs font-t3-medium text-adaptive-emerald-600-400">
            {shortMethod}
          </Text>
        </Pressable>
        <View className="my-1 w-px bg-adaptive-emerald-600-400/25" />
        {renderMergeMethodMenu("accent-adaptive-emerald-600-400")}
      </View>
    );
  };

  return (
    <View className="rounded-2xl border border-border-subtle bg-grouped-card">
      <View className="px-3 py-2.5">
        <View className="flex-row items-start gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((current) => !current)}
            className="min-w-0 flex-1 flex-row items-start gap-2 active:opacity-75"
          >
            <View className="h-5 w-4.5 items-center justify-center">
              <SymbolView
                name={statusPresentation.icon}
                size={14}
                tintColorClassName={statusPresentation.tint}
              />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <View className="flex-row items-baseline gap-1.5">
                <Text className="shrink-0 text-xs font-t3-semibold tabular-nums text-foreground">
                  #{mention.number}
                </Text>
                <Text
                  numberOfLines={1}
                  className={cn(
                    "min-w-0 flex-1 text-sm text-foreground",
                    expanded ? "font-t3-semibold" : "font-t3-medium",
                  )}
                >
                  {effectiveTitle}
                </Text>
              </View>
              {expanded && detail ? (
                <View className="flex-row flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <Text
                    numberOfLines={1}
                    className="max-w-44 font-mono text-2xs text-foreground-muted"
                  >
                    {detail.headBranch} → {detail.baseBranch}
                  </Text>
                  {detail.changedFiles > 0 || detail.additions > 0 || detail.deletions > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        void openPullRequest(pullRequestCodeTabUrl(effectiveUrl, detail.provider))
                      }
                      className="flex-row items-center gap-1.5 active:opacity-70"
                    >
                      <Text className="font-mono text-2xs tabular-nums text-foreground-muted">
                        {gt`${plural(
                          { count: detail.changedFiles },
                          {
                            one: part`${{ count: detail.changedFiles }} file`,
                            other: part`${{ count: detail.changedFiles }} files`,
                          },
                        )}`}
                      </Text>
                      <PullRequestDiffStats
                        additions={detail.additions}
                        deletions={detail.deletions}
                        compact
                      />
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              expanded ? gt`Collapse pull request card` : gt`Expand pull request card`
            }
            accessibilityState={{ expanded }}
            hitSlop={8}
            onPress={() => setExpanded((current) => !current)}
            className="size-6 items-center justify-center rounded-md active:bg-subtle-strong"
          >
            <SymbolView
              name={expanded ? "chevron.up" : "chevron.down"}
              size={12}
              tintColorClassName="accent-icon-muted"
            />
          </Pressable>
        </View>

        {!expanded ? (
          <View className="mt-2 flex-row items-center justify-between gap-2 pl-6.5">
            <View className="flex-row items-center gap-3">
              {shortChecks !== null || checksState !== "none" ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setExpanded(true);
                    if (checksState === "failing" || checksState === "pending") setChecksOpen(true);
                  }}
                  className="flex-row items-center gap-1 active:opacity-70"
                >
                  {checksState === "pending" ? (
                    <PullRequestInlineSpinner
                      size={13}
                      colorClassName="accent-warning-foreground"
                    />
                  ) : (
                    <SymbolView
                      name={checksSummary?.icon ?? "checkmark.circle"}
                      size={13}
                      tintColorClassName={checksSummary?.tint ?? "accent-icon-muted"}
                    />
                  )}
                  {shortChecks !== null ? (
                    <Text
                      className={cn(
                        "text-xs tabular-nums",
                        checksState === "failing"
                          ? "text-danger-foreground"
                          : "text-foreground-muted",
                      )}
                    >
                      {shortChecks}
                    </Text>
                  ) : null}
                </Pressable>
              ) : null}
              {activitySummary !== null ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setExpanded(true)}
                  className="flex-row items-center gap-1 active:opacity-70"
                >
                  <SymbolView
                    name={
                      reviewsStatus === "incomplete" && unresolvedCount === 0
                        ? PullRequestGlyph.conflicting
                        : "bubble.left"
                    }
                    size={13}
                    tintColorClassName={
                      reviewsWarning ? "accent-warning-foreground" : "accent-icon-muted"
                    }
                  />
                  <Text
                    className={cn(
                      "text-xs tabular-nums",
                      reviewsWarning ? "text-warning-foreground" : "text-foreground-muted",
                    )}
                  >
                    {unresolvedCount > 0
                      ? activitySummary.threadsIncomplete
                        ? gt`${{ count: unresolvedCount }}+ unresolved`
                        : gt`${{ count: unresolvedCount }} unresolved`
                      : reviewsStatus === "incomplete"
                        ? gt`Reviews incomplete`
                        : activitySummary.totalCommentCount}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            {renderCollapsedAction()}
          </View>
        ) : null}
      </View>

      {expanded ? (
        <View className="gap-2 px-3 pb-3 pt-0.5">
          <View className="gap-1">
            <Pressable
              accessibilityRole="button"
              disabled={!canToggleChecks}
              onPress={() => {
                if (canToggleChecks) setChecksOpen((current) => !current);
              }}
              className="flex-row items-center gap-2 self-start rounded-lg py-0.5 active:opacity-70"
            >
              <View className="h-5 w-4.5 items-center justify-center">
                {checksState === "pending" ? (
                  <PullRequestInlineSpinner size={14} colorClassName="accent-warning-foreground" />
                ) : (
                  <SymbolView
                    name={checksSummary?.icon ?? "checkmark.circle"}
                    size={14}
                    tintColorClassName={checksSummary?.tint ?? "accent-icon-muted"}
                  />
                )}
              </View>
              <Text numberOfLines={1} className="shrink text-xs font-t3-medium text-foreground">
                {checks.length > 0
                  ? (checksSummary?.title ?? checksSummary?.label ?? gt`Checks`)
                  : detailQuery.isPending && detail === null
                    ? gt`Loading checks…`
                    : gt`No checks reported`}
              </Text>
              {canToggleChecks ? (
                <SymbolView
                  name={checksOpen ? "chevron.up" : "chevron.down"}
                  size={11}
                  tintColorClassName="accent-icon-muted"
                />
              ) : null}
            </Pressable>

            {visibleChecks.length > 0 ? (
              <View className="gap-1 pl-6.5">
                {visibleChecks.map(({ key, check }) => {
                  const status = checkStatus(check, resolve);
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="button"
                      disabled={check.url === null}
                      onPress={() => {
                        if (check.url) void tryOpenWebLink(check.url, "pull-request");
                      }}
                      className="-mx-1.5 flex-row items-center justify-between gap-2 rounded-lg px-1.5 py-1 active:bg-subtle-strong"
                    >
                      <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                        <SymbolView name={status.icon} size={12} tintColorClassName={status.tint} />
                        <Text
                          numberOfLines={1}
                          className="min-w-0 flex-1 font-mono text-xs text-foreground"
                        >
                          {check.name}
                        </Text>
                      </View>
                      <Text className="shrink-0 text-2xs text-foreground-muted">
                        {status.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>

          <View className="gap-1">
            <Pressable
              accessibilityRole="button"
              onPress={() => openPullRequestSection(effectiveUrl, "activity")}
              className="flex-row items-center gap-2 self-start rounded-lg py-0.5 active:opacity-70"
            >
              <View className="h-5 w-4.5 items-center justify-center">
                <SymbolView
                  name={
                    reviewsStatus === "incomplete" && unresolvedCount === 0
                      ? PullRequestGlyph.conflicting
                      : unresolvedCount > 0
                        ? "bubble.left"
                        : reviewsStatus === "complete"
                          ? "checkmark.shield"
                          : "bubble.left"
                  }
                  size={14}
                  tintColorClassName={
                    reviewsWarning
                      ? "accent-warning-foreground"
                      : reviewsStatus === "complete"
                        ? "accent-adaptive-emerald-600-400"
                        : "accent-icon-muted"
                  }
                />
              </View>
              <Text numberOfLines={1} className="shrink text-xs font-t3-medium text-foreground">
                {renderCommentSummaryText()}
              </Text>
            </Pressable>

            {visibleThreads.length > 0 ? (
              <View className="gap-0.5 pl-6.5">
                {visibleThreads.map((thread) => (
                  <ReviewThreadLine
                    key={thread.id}
                    thread={thread}
                    onPress={() =>
                      openPullRequestSection(
                        thread.targetUrl ?? effectiveUrl,
                        thread.targetUrl ? undefined : "activity",
                      )
                    }
                  />
                ))}
                {hiddenThreadCount > 0 || activitySummary?.threadsIncomplete ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      openPullRequestSection(
                        firstHiddenThread?.targetUrl ?? effectiveUrl,
                        firstHiddenThread?.targetUrl ? undefined : "activity",
                      )
                    }
                    className="-ml-1.5 self-start rounded px-1.5 py-1 active:opacity-70"
                  >
                    <Text className="text-2xs text-foreground-muted">
                      {hiddenThreadCount > 0
                        ? gt`${plural(
                            { count: hiddenThreadCount },
                            {
                              one: part`+${{ count: hiddenThreadCount }} more review in details`,
                              other: part`+${{ count: hiddenThreadCount }} more reviews in details`,
                            },
                          )}`
                        : gt`View all reviews in details`}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>

          <View className="flex-row flex-wrap items-center justify-between gap-2 pt-1">
            {activeConfirm !== null && detail ? (
              <Text
                numberOfLines={1}
                className="min-w-0 flex-1 font-mono text-2xs text-foreground-muted"
              >
                {gt`Into ${{ branch: activeConfirm.baseBranch }} · ${{ sha: activeConfirm.headSha.slice(0, 7) }}`}
              </Text>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => openPullRequestSection(effectiveUrl, "overview")}
                className="flex-row items-center gap-1 rounded-lg py-1 pr-2 active:opacity-70"
              >
                <Text className="text-xs font-t3-medium text-foreground-muted">
                  <T>Open details</T>
                </Text>
                <SymbolView
                  name="arrow.up.right"
                  size={11}
                  tintColorClassName="accent-icon-muted"
                />
              </Pressable>
            )}
            <View className="ml-auto flex-row items-center">{renderFooterAction()}</View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

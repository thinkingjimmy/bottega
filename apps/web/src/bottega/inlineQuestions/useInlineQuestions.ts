/**
 * [INPUT]: `inlineQuestionRpc.ts`, `inlineQuestionStore.logic.ts`, `getThreadStateAtom`, `useComposerDraftStore`, `useRightPanelStore`, `waitForThreadShell`, and `AssistantCitation` selection callbacks.
 * [OUTPUT]: `useInlineQuestions` React hook managing per-thread readiness checks (guarded against Side Chats), live stream synchronization with `resync_required` and gap recovery, send-time snapshot capture, auto-markRead while viewing, and full PR 3 overlay actions (ask, follow-up, cancel, retry, hide/show underline, delete, add to main chat, promote to side chat).
 * [POS]: Client controller connecting `ChatView`, `MessagesTimeline`, `TimelineMinimap`, `InlineQuestionHighlights`, `InlineQuestionEdgePills`, and `InlineQuestionOverlay` to the host inline-question RPCs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import {
  CommandId,
  type EnvironmentId,
  NonBlankString,
  NonNegativeInt,
  type ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts/baseSchemas";
import type {
  InlineQuestionAnchorSummary,
  InlineQuestionEntryId,
  InlineQuestionId,
  InlineQuestionRpcError,
} from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import * as Cause from "effect/Cause";
import { useGT } from "gt-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import type { AssistantCitationSourceAnchor } from "~/lib/assistantTextSelection";
import { newThreadId, randomUUID } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { getThreadStateAtom, waitForThreadShell } from "~/state/entities";

import {
  inlineQuestionAsk,
  inlineQuestionCancel,
  inlineQuestionDelete,
  inlineQuestionGetDetail,
  inlineQuestionGetDriverReadiness,
  inlineQuestionListSummary,
  inlineQuestionMarkRead,
  inlineQuestionPromoteToSideChat,
  inlineQuestionRetry,
  inlineQuestionSetResolved,
  inlineQuestionSubscribe,
} from "./inlineQuestionRpc";
import {
  applyAskResponse,
  applyDetailSnapshot,
  applyInlineQuestionStreamEvent,
  applySummarySnapshot,
  captureClientSnapshotFromThreadState,
  EMPTY_THREAD_INLINE_QUESTION_STATE,
  findExactMatchingQuestion,
  selectVisiblePriorEntryIds,
  type ThreadInlineQuestionState,
} from "./inlineQuestionStore.logic";

export interface InlineQuestionAnchorRect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export type ActiveInlineQuestionOverlay =
  | {
      readonly mode: "draft";
      readonly citation: AssistantCitation;
      readonly anchorRect: InlineQuestionAnchorRect;
    }
  | {
      readonly mode: "question";
      readonly questionId: InlineQuestionId;
      readonly anchorRect: InlineQuestionAnchorRect;
      readonly fallbackCitation?: AssistantCitation;
    };

export interface InlineQuestionSubmitError {
  readonly code: string;
  readonly message: string;
  readonly canFallbackToCite: boolean;
}

function buildAssistantCitationFromAnchor(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  anchor: Pick<
    InlineQuestionAnchorSummary,
    "messageId" | "anchorText" | "anchorStart" | "anchorEnd" | "anchorPrefix" | "anchorSuffix"
  >,
): AssistantCitation {
  return {
    version: 1,
    environmentId,
    threadId,
    messageId: anchor.messageId,
    text: anchor.anchorText,
    start: anchor.anchorStart,
    end: anchor.anchorEnd,
    prefix: anchor.anchorPrefix,
    suffix: anchor.anchorSuffix,
  };
}

function extractErrorFromFailure(
  error: unknown,
  fallbackMessage: string,
): InlineQuestionSubmitError {
  const unwrapped = Cause.isCause(error) ? Cause.squash(error) : error;
  if (unwrapped !== null && typeof unwrapped === "object") {
    const record = unwrapped as Partial<InlineQuestionRpcError> & { readonly message?: unknown };
    const code = typeof record.code === "string" ? record.code : "internal_error";
    const message =
      typeof record.missingDescription === "string" && record.missingDescription.length > 0
        ? record.missingDescription
        : typeof record.message === "string" && record.message.length > 0
          ? record.message
          : fallbackMessage;
    return {
      code,
      message,
      canFallbackToCite: code === "snapshot_unrecoverable" || code === "snapshot_unavailable",
    };
  }
  return {
    code: "internal_error",
    message: fallbackMessage,
    canFallbackToCite: false,
  };
}

export function measureDomRangeRect(range: Range): InlineQuestionAnchorRect | null {
  const rects = Array.from(range.getClientRects()).filter(
    (rect) => rect.width > 0 || rect.height > 0,
  );
  if (rects.length > 0) {
    const first = rects[0]!;
    const last = rects[rects.length - 1]!;
    return {
      top: first.top,
      bottom: last.bottom,
      left: Math.min(first.left, last.left),
      right: Math.max(first.right, last.right),
    };
  }
  const bounding = range.getBoundingClientRect();
  if (bounding.width > 0 || bounding.height > 0) {
    return {
      top: bounding.top,
      bottom: bounding.bottom,
      left: bounding.left,
      right: bounding.right,
    };
  }
  return null;
}

function measureAnchorRect(sourceAnchor?: AssistantCitationSourceAnchor): InlineQuestionAnchorRect {
  if (sourceAnchor !== undefined) {
    const measured = measureDomRangeRect(sourceAnchor.range);
    if (measured !== null) return measured;
  }
  return {
    top: 160,
    bottom: 184,
    left: 240,
    right: 480,
  };
}

interface ScopedThreadViewState {
  readonly scopeKey: string;
  readonly threadState: ThreadInlineQuestionState;
  readonly subscribedStreamVersion: string | null;
  readonly subscriptionSeedSeq: number;
  readonly overlay: ActiveInlineQuestionOverlay | null;
  readonly submitError: InlineQuestionSubmitError | null;
  readonly orphanedIds: ReadonlyArray<InlineQuestionId>;
}

function emptyScopedView(scopeKey: string): ScopedThreadViewState {
  return {
    scopeKey,
    threadState: EMPTY_THREAD_INLINE_QUESTION_STATE,
    subscribedStreamVersion: null,
    subscriptionSeedSeq: 0,
    overlay: null,
    submitError: null,
    orphanedIds: [],
  };
}

export function useInlineQuestions(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly threadDetailRef: ScopedThreadRef | null;
  readonly isServerThread: boolean;
  readonly isSideChat: boolean;
  readonly canOperateThread: boolean;
  readonly providerInstanceId: string | null;
  readonly readModelSelection?: (() => ModelSelection | undefined) | undefined;
}) {
  const {
    environmentId,
    threadId,
    threadDetailRef,
    isServerThread,
    isSideChat,
    canOperateThread,
    providerInstanceId,
    readModelSelection,
  } = input;
  const gt = useGT();
  const enabledForThread = isServerThread && !isSideChat;
  const scopeKey = `${environmentId}:${threadId}:${providerInstanceId ?? ""}:${isSideChat ? "side" : "main"}`;
  const defaultSendFailureMessage = gt`Could not send inline question.`;
  const defaultActionFailureMessage = gt`Could not complete inline question action.`;
  const syncingSnapshotMessage = gt`The conversation is still synchronizing. Try again or cite in the main chat.`;

  const [scopedView, setScopedView] = useState<ScopedThreadViewState>(() =>
    emptyScopedView(scopeKey),
  );
  const [submittingScopeKey, setSubmittingScopeKey] = useState<string | null>(null);
  const [promotingScopeKey, setPromotingScopeKey] = useState<string | null>(null);
  const activeScopeKeyRef = useRef(scopeKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps activeScopeKeyRef synced with the committed thread scope so stale async RPC completions after switching threads on unkeyed ChatView are ignored
  useLayoutEffect(() => {
    activeScopeKeyRef.current = scopeKey;
  }, [scopeKey]);

  const submitting = submittingScopeKey === scopeKey;
  const promoting = promotingScopeKey === scopeKey;

  // Derive active slice cleanly without synchronous setState inside effects when scope changes.
  const currentView = scopedView.scopeKey === scopeKey ? scopedView : emptyScopedView(scopeKey);
  const state = currentView.threadState;
  const overlay = currentView.overlay;
  const submitError = currentView.submitError;
  const orphanedIds = currentView.orphanedIds;

  const updateCurrentScope = (
    updater: (view: ScopedThreadViewState) => ScopedThreadViewState,
    expectedScopeKey: string = scopeKey,
  ) => {
    // Ignore stale asynchronous completions after switching threads on the unkeyed ChatView.
    if (activeScopeKeyRef.current !== expectedScopeKey) return;
    setScopedView((prev) => {
      if (activeScopeKeyRef.current !== expectedScopeKey) return prev;
      const base = prev.scopeKey === expectedScopeKey ? prev : emptyScopedView(expectedScopeKey);
      return updater(base);
    });
  };

  // Load readiness & initial summary when thread or provider changes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches host readiness and summary for the active thread scope
  useEffect(() => {
    if (!enabledForThread) return;
    let cancelled = false;
    void (async () => {
      const [readinessRes, summaryRes] = await Promise.all([
        runAtomCommand(
          appAtomRegistry,
          inlineQuestionGetDriverReadiness,
          { environmentId, input: { threadId } },
          { reportFailure: false },
        ),
        runAtomCommand(
          appAtomRegistry,
          inlineQuestionListSummary,
          { environmentId, input: { threadId } },
          { reportFailure: false },
        ),
      ]);
      if (cancelled) return;
      setScopedView((prev) => {
        const base = prev.scopeKey === scopeKey ? prev : emptyScopedView(scopeKey);
        const nextThreadState =
          summaryRes._tag === "Success"
            ? applySummarySnapshot(base.threadState, summaryRes.value)
            : base.threadState;
        return {
          ...base,
          subscribedStreamVersion:
            summaryRes._tag === "Success"
              ? summaryRes.value.streamVersion
              : base.subscribedStreamVersion,
          subscriptionSeedSeq:
            summaryRes._tag === "Success" ? summaryRes.value.summarySeq : base.subscriptionSeedSeq,
          threadState: {
            ...nextThreadState,
            readiness:
              readinessRes._tag === "Success"
                ? readinessRes.value.readiness
                : { supported: false, tier: "unsupported" },
          },
        };
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [enabledForThread, environmentId, scopeKey, threadId]);

  // Subscribe to live per-thread stream events once a summary establishes streamVersion + seed seq.
  // Kept separate from `state.streamVersion` so `resync_required` finishes summary/detail refetch
  // before restarting the subscription on the new `(streamVersion, summarySeq)`.
  const subscribedStreamVersion = currentView.subscribedStreamVersion;
  const subscriptionSeedSeq = currentView.subscriptionSeedSeq;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to host inline-question stream events for the mounted thread
  useEffect(() => {
    if (!enabledForThread || subscribedStreamVersion === null) return;
    const atom = inlineQuestionSubscribe({
      environmentId,
      input: {
        threadId,
        streamVersion: TrimmedNonEmptyString.make(subscribedStreamVersion),
        afterSeq: NonNegativeInt.make(Math.max(0, subscriptionSeedSeq)),
      },
    });
    const unsubscribe = appAtomRegistry.subscribe(
      atom,
      (result) => {
        if (result._tag === "Success") {
          setScopedView((prev) => {
            const base = prev.scopeKey === scopeKey ? prev : emptyScopedView(scopeKey);
            return {
              ...base,
              threadState: applyInlineQuestionStreamEvent(base.threadState, result.value),
            };
          });
        }
      },
      { immediate: true },
    );
    return unsubscribe;
  }, [
    enabledForThread,
    environmentId,
    scopeKey,
    subscribedStreamVersion,
    subscriptionSeedSeq,
    threadId,
  ]);

  // Perform full resync whenever the server emits `resync_required` or `streamVersion` shifts.
  const openQuestionId = overlay?.mode === "question" ? overlay.questionId : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches fresh summary and open detail after resync_required
  useEffect(() => {
    if (!enabledForThread || !state.needsResync) return;
    let cancelled = false;
    void (async () => {
      const summaryRes = await runAtomCommand(
        appAtomRegistry,
        inlineQuestionListSummary,
        { environmentId, input: { threadId } },
        { reportFailure: false },
      );
      if (cancelled || summaryRes._tag !== "Success") return;
      let detailValue = null;
      if (openQuestionId !== null) {
        const detailRes = await runAtomCommand(
          appAtomRegistry,
          inlineQuestionGetDetail,
          { environmentId, input: { threadId, questionId: openQuestionId } },
          { reportFailure: false },
        );
        if (detailRes._tag === "Success") {
          detailValue = detailRes.value;
        }
      }
      if (cancelled) return;
      setScopedView((prev) => {
        const base = prev.scopeKey === scopeKey ? prev : emptyScopedView(scopeKey);
        let nextState = applySummarySnapshot(base.threadState, summaryRes.value);
        if (detailValue !== null) {
          nextState = applyDetailSnapshot(nextState, detailValue);
        }
        return {
          ...base,
          subscribedStreamVersion: summaryRes.value.streamVersion,
          subscriptionSeedSeq: summaryRes.value.summarySeq,
          threadState: nextState,
        };
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [enabledForThread, environmentId, openQuestionId, scopeKey, state.needsResync, threadId]);

  // Calibrate individual questions that saw an out-of-order streaming delta gap.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- calibrates open question details when a textOffset gap occurs
  useEffect(() => {
    if (!enabledForThread || state.streamingGapQuestionIds.length === 0) return;
    let cancelled = false;
    for (const questionId of state.streamingGapQuestionIds) {
      void runAtomCommand(
        appAtomRegistry,
        inlineQuestionGetDetail,
        { environmentId, input: { threadId, questionId } },
        { reportFailure: false },
      ).then((detailRes) => {
        if (cancelled || detailRes._tag !== "Success") return;
        setScopedView((prev) => {
          const base = prev.scopeKey === scopeKey ? prev : emptyScopedView(scopeKey);
          return {
            ...base,
            threadState: applyDetailSnapshot(base.threadState, detailRes.value),
          };
        });
      });
    }
    return () => {
      cancelled = true;
    };
  }, [enabledForThread, environmentId, scopeKey, state.streamingGapQuestionIds, threadId]);

  // Auto-mark completed answers as read when they arrive while the user is actively viewing this overlay.
  const activeDetail = openQuestionId !== null ? (state.detailsById[openQuestionId] ?? null) : null;
  const openUnreadCount =
    openQuestionId !== null
      ? (state.questionsById[openQuestionId]?.unreadCount ??
        activeDetail?.question.unreadCount ??
        0)
      : 0;
  const latestCompletedOpenEntryId =
    activeDetail === null
      ? null
      : ([...activeDetail.entries].reverse().find((entry) => entry.status === "completed")?.id ??
        null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks an inline question read on the host when its answer completes while open
  useEffect(() => {
    if (
      !enabledForThread ||
      openQuestionId === null ||
      openUnreadCount <= 0 ||
      latestCompletedOpenEntryId === null
    ) {
      return;
    }
    void runAtomCommand(
      appAtomRegistry,
      inlineQuestionMarkRead,
      {
        environmentId,
        input: {
          threadId,
          questionId: openQuestionId,
          upToEntryId: latestCompletedOpenEntryId,
        },
      },
      { reportFailure: false },
    );
  }, [
    enabledForThread,
    environmentId,
    latestCompletedOpenEntryId,
    openQuestionId,
    openUnreadCount,
    threadId,
  ]);

  const openQuestion = async (
    questionId: InlineQuestionId,
    anchorRect: InlineQuestionAnchorRect,
    fallbackCitation?: AssistantCitation,
  ) => {
    const requestScopeKey = scopeKey;
    const existingAnchor = state.questionsById[questionId];
    const resolvedFallback =
      fallbackCitation ??
      (existingAnchor !== undefined
        ? buildAssistantCitationFromAnchor(environmentId, threadId, existingAnchor)
        : undefined);

    updateCurrentScope(
      (base) => ({
        ...base,
        submitError: null,
        overlay: {
          mode: "question",
          questionId,
          anchorRect,
          ...(resolvedFallback === undefined ? {} : { fallbackCitation: resolvedFallback }),
        },
      }),
      requestScopeKey,
    );

    const detailRes = await runAtomCommand(
      appAtomRegistry,
      inlineQuestionGetDetail,
      { environmentId, input: { threadId, questionId } },
      { reportFailure: false },
    );
    if (detailRes._tag !== "Success" || activeScopeKeyRef.current !== requestScopeKey) return;

    const detail = detailRes.value;
    updateCurrentScope(
      (base) => ({
        ...base,
        threadState: applyDetailSnapshot(base.threadState, detail),
      }),
      requestScopeKey,
    );

    const latestCompleted = [...detail.entries]
      .reverse()
      .find((entry) => entry.status === "completed");
    if (latestCompleted !== undefined && detail.question.unreadCount > 0) {
      void runAtomCommand(
        appAtomRegistry,
        inlineQuestionMarkRead,
        {
          environmentId,
          input: { threadId, questionId, upToEntryId: latestCompleted.id },
        },
        { reportFailure: false },
      );
    }
  };

  const openForSelection = (
    citation: AssistantCitation,
    sourceAnchor?: AssistantCitationSourceAnchor,
  ): boolean => {
    if (!enabledForThread || !canOperateThread || state.readiness?.supported !== true) {
      return false;
    }
    const anchorRect = measureAnchorRect(sourceAnchor);
    const existing = findExactMatchingQuestion(state.questionsById, {
      messageId: citation.messageId,
      start: citation.start,
      end: citation.end,
    });
    if (existing !== null) {
      void openQuestion(existing.id, anchorRect, citation);
      return true;
    }
    updateCurrentScope((base) => ({
      ...base,
      submitError: null,
      overlay: {
        mode: "draft",
        citation,
        anchorRect,
      },
    }));
    return true;
  };

  const closeOverlay = () => {
    updateCurrentScope((base) => ({
      ...base,
      overlay: null,
      submitError: null,
    }));
  };

  const reportOrphanedQuestions = (nextOrphanedIds: ReadonlyArray<InlineQuestionId>) => {
    updateCurrentScope((base) => {
      if (
        base.orphanedIds.length === nextOrphanedIds.length &&
        base.orphanedIds.every((id, index) => id === nextOrphanedIds[index])
      ) {
        return base;
      }
      return {
        ...base,
        orphanedIds: nextOrphanedIds,
      };
    });
  };

  const submitQuestion = async (rawText: string): Promise<boolean> => {
    const trimmed = rawText.trim();
    if (trimmed.length === 0 || overlay === null || threadDetailRef === null) return false;

    const liveThreadState = appAtomRegistry.get(getThreadStateAtom(threadDetailRef));
    const sourceMessageId =
      overlay.mode === "draft"
        ? overlay.citation.messageId
        : (state.questionsById[overlay.questionId]?.messageId ??
          state.detailsById[overlay.questionId]?.question.messageId);
    if (sourceMessageId === undefined) return false;

    const snapshotInfo = captureClientSnapshotFromThreadState({
      threadState: liveThreadState,
      sourceMessageId,
    });
    if (snapshotInfo === null) {
      updateCurrentScope((base) => ({
        ...base,
        submitError: {
          code: "snapshot_unrecoverable",
          message: syncingSnapshotMessage,
          canFallbackToCite: true,
        },
      }));
      return false;
    }

    const requestScopeKey = scopeKey;
    const isFirstAsk = overlay.mode === "draft";
    setSubmittingScopeKey(requestScopeKey);
    updateCurrentScope((base) => ({ ...base, submitError: null }), requestScopeKey);
    const clientRequestId = TrimmedNonEmptyString.make(randomUUID());

    const askRes =
      overlay.mode === "draft"
        ? await runAtomCommand(
            appAtomRegistry,
            inlineQuestionAsk,
            {
              environmentId,
              input: {
                kind: "first",
                threadId,
                clientRequestId,
                anchor: {
                  messageId: overlay.citation.messageId,
                  turnOrdinal: snapshotInfo.turnOrdinal,
                  text: NonBlankString.make(overlay.citation.text),
                  start: NonNegativeInt.make(overlay.citation.start),
                  end: NonNegativeInt.make(overlay.citation.end),
                  prefix: overlay.citation.prefix,
                  suffix: overlay.citation.suffix,
                },
                text: TrimmedNonEmptyString.make(trimmed),
                clientSnapshot: snapshotInfo.clientSnapshot,
              },
            },
            { reportFailure: false },
          )
        : await runAtomCommand(
            appAtomRegistry,
            inlineQuestionAsk,
            {
              environmentId,
              input: {
                kind: "follow_up",
                threadId,
                clientRequestId,
                questionId: overlay.questionId,
                visiblePriorEntryIds: selectVisiblePriorEntryIds(
                  state.detailsById[overlay.questionId]?.entries ?? [],
                ),
                text: TrimmedNonEmptyString.make(trimmed),
                clientSnapshot: snapshotInfo.clientSnapshot,
              },
            },
            { reportFailure: false },
          );

    setSubmittingScopeKey((prev) => (prev === requestScopeKey ? null : prev));
    if (activeScopeKeyRef.current !== requestScopeKey) return false;

    if (askRes._tag !== "Success") {
      updateCurrentScope(
        (base) => ({
          ...base,
          submitError: extractErrorFromFailure(askRes.cause, defaultSendFailureMessage),
        }),
        requestScopeKey,
      );
      return false;
    }

    const result = askRes.value;
    // PRD 4.1: Collapse the draft overlay immediately after sending a first question so the reader
    // keeps reading undisturbed while the underline shows generating state. Follow-ups stay open.
    updateCurrentScope(
      (base) => ({
        ...base,
        threadState: applyAskResponse(base.threadState, result),
        overlay: isFirstAsk
          ? null
          : {
              mode: "question",
              questionId: result.question.id,
              anchorRect: overlay.anchorRect,
              ...(overlay.fallbackCitation === undefined
                ? {}
                : { fallbackCitation: overlay.fallbackCitation }),
            },
      }),
      requestScopeKey,
    );
    return true;
  };

  const cancelEntry = async (entryId: InlineQuestionEntryId) => {
    const requestScopeKey = scopeKey;
    const res = await runAtomCommand(
      appAtomRegistry,
      inlineQuestionCancel,
      { environmentId, input: { threadId, entryId } },
      { reportFailure: false },
    );
    if (res._tag !== "Success") {
      updateCurrentScope(
        (base) => ({
          ...base,
          submitError: extractErrorFromFailure(res.cause, defaultActionFailureMessage),
        }),
        requestScopeKey,
      );
    }
  };

  const retryEntry = async (entryId: InlineQuestionEntryId) => {
    const requestScopeKey = scopeKey;
    updateCurrentScope((base) => ({ ...base, submitError: null }), requestScopeKey);
    const res = await runAtomCommand(
      appAtomRegistry,
      inlineQuestionRetry,
      {
        environmentId,
        input: {
          threadId,
          entryId,
          clientRequestId: TrimmedNonEmptyString.make(randomUUID()),
        },
      },
      { reportFailure: false },
    );
    if (res._tag !== "Success") {
      updateCurrentScope(
        (base) => ({
          ...base,
          submitError: extractErrorFromFailure(res.cause, defaultActionFailureMessage),
        }),
        requestScopeKey,
      );
    }
  };

  const setResolved = async (questionId: InlineQuestionId, resolved: boolean) => {
    const requestScopeKey = scopeKey;
    updateCurrentScope((base) => ({ ...base, submitError: null }), requestScopeKey);
    const res = await runAtomCommand(
      appAtomRegistry,
      inlineQuestionSetResolved,
      { environmentId, input: { threadId, questionId, resolved } },
      { reportFailure: false },
    );
    if (res._tag !== "Success") {
      updateCurrentScope(
        (base) => ({
          ...base,
          submitError: extractErrorFromFailure(res.cause, defaultActionFailureMessage),
        }),
        requestScopeKey,
      );
      return;
    }
    const resolvedAt = res.value.resolvedAt;
    updateCurrentScope((base) => {
      const existing = base.threadState.questionsById[questionId];
      if (existing === undefined) return base;
      const updatedQuestion = { ...existing, resolvedAt };
      const existingDetail = base.threadState.detailsById[questionId];
      return {
        ...base,
        threadState: {
          ...base.threadState,
          questionsById: {
            ...base.threadState.questionsById,
            [questionId]: updatedQuestion,
          },
          ...(existingDetail === undefined
            ? {}
            : {
                detailsById: {
                  ...base.threadState.detailsById,
                  [questionId]: {
                    ...existingDetail,
                    question: updatedQuestion,
                  },
                },
              }),
        },
      };
    }, requestScopeKey);
  };

  const deleteQuestion = async (questionId: InlineQuestionId) => {
    const requestScopeKey = scopeKey;
    updateCurrentScope((base) => ({ ...base, submitError: null }), requestScopeKey);
    const res = await runAtomCommand(
      appAtomRegistry,
      inlineQuestionDelete,
      { environmentId, input: { threadId, questionId } },
      { reportFailure: false },
    );
    if (res._tag !== "Success") {
      updateCurrentScope(
        (base) => ({
          ...base,
          submitError: extractErrorFromFailure(res.cause, defaultActionFailureMessage),
        }),
        requestScopeKey,
      );
      return;
    }
    updateCurrentScope((base) => {
      const remainingQuestions = Object.fromEntries(
        Object.entries(base.threadState.questionsById).filter(([id]) => id !== questionId),
      );
      const remainingQuestionList = Object.values(remainingQuestions);
      const remainingDetails = Object.fromEntries(
        Object.entries(base.threadState.detailsById).filter(([id]) => id !== questionId),
      );
      const remainingTurns = base.threadState.turns.filter((turn) =>
        remainingQuestionList.some(
          (question) =>
            question.turnOrdinal === turn.turnOrdinal && question.messageId === turn.messageId,
        ),
      );
      return {
        ...base,
        overlay:
          base.overlay?.mode === "question" && base.overlay.questionId === questionId
            ? null
            : base.overlay,
        threadState: {
          ...base.threadState,
          turns: remainingTurns,
          questionsById: remainingQuestions,
          detailsById: remainingDetails,
        },
      };
    }, requestScopeKey);
  };

  const promoteToSideChat = async (questionId: InlineQuestionId): Promise<boolean> => {
    const requestScopeKey = scopeKey;
    if (promoting || !enabledForThread) return false;
    setPromotingScopeKey(requestScopeKey);
    updateCurrentScope((base) => ({ ...base, submitError: null }), requestScopeKey);

    const targetThreadId = newThreadId();
    const commandId = CommandId.make(randomUUID());
    const res = await runAtomCommand(
      appAtomRegistry,
      inlineQuestionPromoteToSideChat,
      {
        environmentId,
        input: {
          threadId,
          questionId,
          targetThreadId,
          commandId,
        },
      },
      { reportFailure: false },
    );
    setPromotingScopeKey((prev) => (prev === requestScopeKey ? null : prev));
    if (activeScopeKeyRef.current !== requestScopeKey) return false;

    if (res._tag !== "Success") {
      updateCurrentScope(
        (base) => ({
          ...base,
          submitError: extractErrorFromFailure(res.cause, defaultActionFailureMessage),
        }),
        requestScopeKey,
      );
      return false;
    }

    const parentRef = scopeThreadRef(environmentId, threadId);
    const targetRef = scopeThreadRef(environmentId, res.value.sideChatThreadId);
    await waitForThreadShell(targetRef);
    const drafts = useComposerDraftStore.getState();
    const modelSelection = readModelSelection?.();
    if (modelSelection !== undefined) {
      drafts.setModelSelection(targetRef, modelSelection);
    }
    if (res.value.seedDraft !== undefined && res.value.seedDraft.length > 0) {
      drafts.setPrompt(targetRef, res.value.seedDraft);
    }
    if (activeScopeKeyRef.current !== requestScopeKey) return false;
    useRightPanelStore.getState().openThread(parentRef, res.value.sideChatThreadId);
    updateCurrentScope(
      (base) => ({
        ...base,
        overlay: null,
        submitError: null,
      }),
      requestScopeKey,
    );
    return true;
  };

  const canAskInline = enabledForThread && canOperateThread && state.readiness?.supported === true;
  const activeQuestionId = overlay?.mode === "question" ? overlay.questionId : null;
  const activeAnchorSummary =
    activeQuestionId !== null
      ? (state.questionsById[activeQuestionId] ?? activeDetail?.question ?? null)
      : null;
  const activeQuestionIsOrphaned =
    activeQuestionId !== null &&
    (activeAnchorSummary?.anchorState === "orphaned" || orphanedIds.includes(activeQuestionId));

  return {
    state,
    canAskInline,
    overlay,
    activeQuestionId,
    activeDetail,
    activeQuestionIsOrphaned,
    submitting,
    promoting,
    submitError,
    openForSelection,
    openQuestion,
    closeOverlay,
    reportOrphanedQuestions,
    submitQuestion,
    cancelEntry,
    retryEntry,
    setResolved,
    deleteQuestion,
    promoteToSideChat,
  };
}

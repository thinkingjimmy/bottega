/**
 * [INPUT]: Timeline messages, checkpoint state, and thread commands.
 * [OUTPUT]: Message editing preparation, rewind on send, and response forking.
 * [POS]: Connects timeline actions to the thread's orchestration commands.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useMessages, msg } from "gt-react";
import { readUserArtifactFeedback } from "@t3tools/client-runtime/user-message";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";

import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { useRef } from "react";
import type { DraftId } from "../../composerDraftStore";
import {
  beginMessageEdit,
  markMessageEditRewound,
  readMessageEdit,
  type MessageEditTarget,
} from "~/bottega/messageEdit/useMessageEdit";
import type { SessionPhase } from "../../types";
import { useStableCallback } from "../../hooks/useStableCallback";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { readLocalApi } from "../../localApi";
import { findRevertCheckpoint } from "@t3tools/client-runtime/state/thread-checkpoints";
import { type ChatMessage } from "../../types";
import { newThreadId } from "~/lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useComposerDraftStore } from "../../composerDraftStore";
import { threadEnvironment } from "../../state/threads";
import { waitForThreadShell } from "../../state/entities";
import { assetEnvironment } from "../../state/assets";
import { readEnvironmentScope, readPreparedConnection } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { rewindToMessage } from "./chatViewSend";
import { makeThreadErrorSetter, prepareRevertedMessageAttachments } from "../ChatView.logic";
interface TimelineRewindInput {
  readonly environmentId: EnvironmentId;
  readonly routeThreadRef: ScopedThreadRef;
  readonly routeThreadKey: string;
  readonly currentRouteThreadKeyRef: { readonly current: string | null };
  readonly serverProjection: Pick<ThreadStructure, "checkpoints" | "checkpointScopes"> | null;
  readonly activeThread: EnvironmentThreadShell | undefined;
  readonly timelineMessages: ReadonlyArray<ChatMessage>;
  readonly phase: SessionPhase;
  readonly isSendBusy: boolean;
  readonly canEditMessage: boolean;
  readonly supportsConversationRollback: boolean;
  readonly activeEnvironmentUnavailable: boolean;
  readonly activeEnvironmentUnavailableLabel: string | null;
  readonly availableRevertTurnCounts: ReadonlyMap<RunId | null, number>;
  readonly setThreadError: ReturnType<typeof makeThreadErrorSetter>;
}

export function useTimelineRewind(input: TimelineRewindInput) {
  const m = useMessages();
  const {
    environmentId,
    routeThreadRef,
    routeThreadKey,
    currentRouteThreadKeyRef,
    serverProjection,
    activeThread,
    timelineMessages,
    phase,
    isSendBusy,
    canEditMessage,
    supportsConversationRollback,
    activeEnvironmentUnavailable,
    activeEnvironmentUnavailableLabel,
    availableRevertTurnCounts,
    setThreadError,
  } = input;
  const navigate = useNavigate();
  const router = useRouter();
  const createAttachmentAssetUrl = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });

  const revertThreadCheckpoint = useOrchestrationCommand(threadEnvironment.revertCheckpoint, {
    reportFailure: false,
  });
  const forkThreadFromRun = useAtomCommand(threadEnvironment.forkFromRun, {
    reportFailure: false,
  });

  // bottega: Load the original draft before editing, and rewind only when it is sent.
  const preparingEdit = useRef(false);
  const canEditIdleThread = useStableCallback(() => {
    if (
      !readLocalApi() ||
      !activeThread ||
      currentRouteThreadKeyRef.current !== routeThreadKey ||
      !canEditMessage ||
      useComposerDraftStore.getState().rewindingThreadKeys.has(routeThreadKey) ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    ) {
      return false;
    }
    if (activeEnvironmentUnavailable && activeEnvironmentUnavailableLabel) {
      setThreadError(
        activeThread.id,
        m(
          msg`Reconnect ${{ environment: activeEnvironmentUnavailableLabel }} before reverting checkpoints.`,
        ),
      );
      return false;
    }
    if (phase === "running" || isSendBusy) {
      setThreadError(
        activeThread.id,
        m(msg("Interrupt the current turn before reverting checkpoints.")),
      );
      return false;
    }
    return true;
  });
  const readEditableMessage = useStableCallback(({ messageId, turnCount }: MessageEditTarget) =>
    Array.from(availableRevertTurnCounts.values()).includes(turnCount)
      ? // bottega: Editing feedback in chat would detach it from the canvas selection.
        timelineMessages.find(
          (message) =>
            message.id === messageId &&
            message.role === "user" &&
            readUserArtifactFeedback(message) === undefined,
        )
      : undefined,
  );

  const onEditMessage = useStableCallback(
    async (target: MessageEditTarget, restoreFiles: boolean) => {
      if (
        preparingEdit.current ||
        readMessageEdit(routeThreadRef) ||
        !supportsConversationRollback ||
        !canEditIdleThread()
      ) {
        return;
      }
      const message = readEditableMessage(target);
      if (!message || !activeThread) return;
      const connection = readPreparedConnection(environmentId);
      if (!connection) {
        setThreadError(activeThread.id, m(msg("The environment is not connected.")));
        return;
      }
      preparingEdit.current = true;
      const attachments = message.attachments?.length
        ? prepareRevertedMessageAttachments({
            message,
            environmentId,
            httpBaseUrl: connection.httpBaseUrl,
            createAssetUrl: createAttachmentAssetUrl,
          })
        : Promise.resolve([]);
      await attachments
        .then((files) => {
          if (
            currentRouteThreadKeyRef.current === routeThreadKey &&
            canEditIdleThread() &&
            readEditableMessage(target)
          ) {
            beginMessageEdit(routeThreadRef, target, message, restoreFiles, files);
          }
        })
        .catch((error) => {
          setThreadError(
            activeThread.id,
            thrownErrorMessage(error, m) ?? m(msg("Failed to revert thread state.")),
          );
        })
        .finally(() => {
          preparingEdit.current = false;
        });
    },
  );

  const prepareEditedMessageSend = useStableCallback(async (draftId: DraftId) => {
    const edit = readMessageEdit(routeThreadRef);
    if (edit?.draftId !== draftId || !activeThread || !canEditIdleThread()) return false;
    if (edit.rewound) return true;
    if (!supportsConversationRollback || !readEditableMessage(edit)) {
      setThreadError(activeThread.id, m(msg("This message is no longer available to edit.")));
      return false;
    }

    useComposerDraftStore.setState((store) => ({
      rewindingThreadKeys: new Set(store.rewindingThreadKeys).add(routeThreadKey),
    }));
    setThreadError(activeThread.id, null);
    return rewindToMessage({
      environmentId,
      routeThreadRef,
      threadId: activeThread.id,
      turnCount: edit.turnCount,
      restoreFiles: edit.restoreFiles,
      checkpoint: findRevertCheckpoint(serverProjection, edit.turnCount),
      revertThreadCheckpoint,
    })
      .then(() => {
        markMessageEditRewound(routeThreadRef, draftId);
        return true;
      })
      .catch((error) => {
        setThreadError(
          activeThread.id,
          thrownErrorMessage(error, m) ?? m(msg("Failed to revert thread state.")),
        );
        return false;
      })
      .finally(() => {
        useComposerDraftStore.setState((store) => {
          const remaining = new Set(store.rewindingThreadKeys);
          remaining.delete(routeThreadKey);
          return { rewindingThreadKeys: remaining };
        });
      });
  });

  const onForkFromRun = async (input: {
    readonly sourceThreadId: ThreadId;
    readonly runId: RunId;
  }) => {
    if (!activeThread || activeEnvironmentUnavailable) return;
    const sourcePathname = (router.state.resolvedLocation ?? router.state.location).pathname;
    const targetThreadId = newThreadId();
    const targetThreadRef = scopeThreadRef(environmentId, targetThreadId);
    const result = await forkThreadFromRun({
      environmentId,
      input: {
        sourceThreadId: input.sourceThreadId,
        targetThreadId,
        runId: input.runId,
        title: m(msg`${{ title: activeThread.title }} fork`),
      },
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        setThreadError(
          activeThread.id,
          thrownErrorMessage(error, m) ?? m(msg("Failed to fork this response.")),
        );
      }
      return;
    }
    const targetThreadReady = await waitForThreadShell(targetThreadRef);
    if (!targetThreadReady) {
      setThreadError(
        activeThread.id,
        m(
          msg(
            "The fork was created, but its thread data did not reach this client. Reconnect and try opening it from the sidebar.",
          ),
        ),
      );
      return;
    }
    // The source is the chat on screen; latestLocation also holds a pending navigation away from it.
    if (router.latestLocation.pathname !== sourcePathname) return;
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(targetThreadRef),
    });
  };
  const onForkFromRunStable = useStableCallback(onForkFromRun);
  return { onEditMessage, onForkFromRunStable, prepareEditedMessageSend };
}

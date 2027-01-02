/**
 * [INPUT]: Environment ID, optional Thread artifact ref or Space/pinned artifact context, live artifact & thread shell state, and held-request resolver.
 * [OUTPUT]: Ask agent icon button, settled/archived two-option BottomSheet overlay, and Send to agent guard/dispatcher with feedback replay.
 * [POS]: Coordinates mobile Open Artifact collaboration across Thread, Space, pinned sidebar, and Home Dock entries.
 * [PROTOCOL]: Update this header when making changes.
 */

import { aiSharing } from "../privacy/aiSharing";
import { AppState } from "react-native";
import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId } from "@t3tools/contracts/bottega";
import { bottegaComposerSkillLabels } from "@t3tools/shared/composerContextReferences";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import * as Dialog from "../../../components/ui/Dialog";
import { useThreadShell } from "../../../state/entities";
import {
  adoptSpaceArtifactToNewThread,
  reopenSpaceArtifactOwnerThread,
  confirmFeedback,
  spaceArtifactsAtom,
} from "../space/spaceAdapter";
import {
  consumePendingSpaceDesignOptions,
  seedSpaceArtifactDesignDraft,
} from "../space/spaceDesignDefaults";
import type { SpaceArtifactThreadState } from "../space/spaceTypes";
import { BrowserBarControl } from "../workspace/BrowserBarButton";
import { ArtifactAskAgentSheet } from "./ArtifactAskAgentSheet";
import {
  resolveArtifactCollaborationDecision,
  resolveArtifactCollaborationThread,
  resolveArtifactPreviewEntryOrigin,
  shouldShowAskAgentButton,
  type ArtifactCollaborationTrigger,
  type ArtifactPreviewEntryOrigin,
  type LocalPreviewSpaceArtifact,
} from "./artifactCollaboration.logic";
import type { LocalPreviewArtifactRef } from "./artifactOpenMode.logic";

export function useArtifactCollaboration(props: {
  readonly environmentId: EnvironmentId;
  readonly artifactId?: string | undefined;
  readonly threadArtifact?: LocalPreviewArtifactRef | undefined;
  readonly spaceArtifact?: LocalPreviewSpaceArtifact | undefined;
  readonly onResolveHeldRequest?: (
    replayId: string,
    action: "replay" | "discard",
    recipient?: string,
  ) => void;
}): {
  readonly origin: ArtifactPreviewEntryOrigin | null;
  readonly threadState: SpaceArtifactThreadState;
  readonly showAskAgent: boolean;
  readonly askAgentButton: ReactNode;
  readonly overlay: ReactNode;
  readonly onAskAgent: () => void;
  readonly onSendToAgent: (replayId?: string) => boolean;
  readonly onServerCommentNeedsChat: (input: {
    readonly pendingRequestId?: string | undefined;
    readonly threadState?: SpaceArtifactThreadState | undefined;
    readonly threadTitle?: string | null | undefined;
  }) => void;
  readonly onServerCommentSent: (threadId: ThreadId) => void;
} {
  const gt = useGT();
  const resolveMessage = useMessages();
  const navigation = useNavigation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetOverride, setSheetOverride] = useState<{
    readonly threadState?: SpaceArtifactThreadState | undefined;
    readonly threadTitle?: string | null | undefined;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<"adopt" | "reopen" | null>(null);
  const pendingReplayIdRef = useRef<string | null>(null);
  const pendingServerRequestIdRef = useRef<string | null>(null);
  const confirming = useRef(false);

  const origin = resolveArtifactPreviewEntryOrigin({
    hasThreadArtifact: props.threadArtifact !== undefined,
    spaceArtifact: props.spaceArtifact,
  });

  // Read live artifact summary so owner thread changes persist when returning from Thread to this preview.
  const spaceArtifacts = useAtomValue(spaceArtifactsAtom);
  const routeArtifact = props.spaceArtifact?.artifact;
  const liveArtifact = routeArtifact
    ? (spaceArtifacts.find(
        (entry) =>
          entry.environmentId === props.environmentId &&
          entry.artifactId === routeArtifact.artifactId,
      ) ?? routeArtifact)
    : undefined;

  const lookupThreadId =
    liveArtifact?.threadId ??
    (props.threadArtifact ? ThreadId.make(props.threadArtifact.panelThreadId) : undefined);

  const liveShell = useThreadShell(
    lookupThreadId ? scopeThreadRef(props.environmentId, lookupThreadId) : null,
  );

  const resolvedThread = resolveArtifactCollaborationThread({
    artifact: liveArtifact,
    fallbackThreadId: props.threadArtifact
      ? ThreadId.make(props.threadArtifact.panelThreadId)
      : undefined,
    liveShell: liveShell
      ? {
          title: liveShell.title,
          archivedAt: liveShell.archivedAt,
          settledAt: liveShell.settledAt,
          settledOverride: liveShell.settledOverride,
        }
      : null,
  });

  const showAskAgent = shouldShowAskAgentButton(origin);

  const discardPendingReplay = useEffectEvent(() => {
    const replayId = pendingReplayIdRef.current;
    if (!replayId) return;
    pendingReplayIdRef.current = null;
    props.onResolveHeldRequest?.(replayId, "discard");
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases any held feedback request if the preview unmounts before the user chooses a thread
  useEffect(() => {
    return () => {
      discardPendingReplay();
    };
  }, []);

  const consumeReplay = (
    action: "replay" | "discard",
    explicitReplayId?: string,
    recipient?: string,
  ) => {
    const replayId = explicitReplayId ?? pendingReplayIdRef.current;
    if (!replayId) return;
    if (pendingReplayIdRef.current === replayId) {
      pendingReplayIdRef.current = null;
    }
    props.onResolveHeldRequest?.(replayId, action, recipient);
  };

  const releaseFeedback = async (
    threadId?: ThreadId | null,
    explicitId?: string,
    serverId?: string,
  ) => {
    const replayId = explicitId ?? pendingReplayIdRef.current;
    if (!replayId && !serverId) return true;
    if (!aiSharing.deferUploads) {
      consumeReplay("replay", explicitId);
      return true;
    }
    if (confirming.current) {
      if (replayId && replayId !== pendingReplayIdRef.current) consumeReplay("discard", replayId);
      return false;
    }
    const id = liveArtifact?.artifactId ?? props.artifactId;
    if (!id) {
      if (replayId) consumeReplay("discard", replayId);
      return false;
    }
    confirming.current = true;
    if (replayId) pendingReplayIdRef.current = replayId;
    let recipient: string | undefined;
    const allowed = await confirmFeedback({
      environmentId: props.environmentId,
      artifactId: id,
      threadId,
      onRecipient: (id) => {
        recipient = id;
      },
      serverId,
      current: () =>
        AppState.currentState === "active" &&
        navigation.isFocused() &&
        (!replayId || pendingReplayIdRef.current === replayId),
    })
      .catch(() => {
        Dialog.alert(
          gt`Could not deliver feedback`,
          gt`The conversation opened, but your comment could not be delivered. Please send it again.`,
        );
        return false;
      })
      .finally(() => {
        confirming.current = false;
      });
    if (replayId && pendingReplayIdRef.current === replayId)
      consumeReplay(allowed && recipient ? "replay" : "discard", replayId, recipient);
    return allowed;
  };

  const navigateToThread = (threadId: ThreadId) => {
    navigation.dispatch(
      StackActions.push("Thread", {
        environmentId: String(props.environmentId),
        threadId: String(threadId),
      }),
    );
  };

  const handleAdoptNewThread = async (explicitReplayId?: string) => {
    const artifact = liveArtifact;
    if (!artifact || busyAction !== null) {
      if (explicitReplayId) consumeReplay("discard", explicitReplayId);
      return;
    }
    const serverRequestId = pendingServerRequestIdRef.current ?? undefined;
    pendingServerRequestIdRef.current = null;
    const hasPendingComment = Boolean(
      explicitReplayId || pendingReplayIdRef.current || serverRequestId,
    );
    setBusyAction("adopt");
    const result = await adoptSpaceArtifactToNewThread(
      artifact,
      serverRequestId && !aiSharing.deferUploads
        ? { pendingRequestId: serverRequestId }
        : undefined,
    ).catch(() => ({
      ok: false as const,
      reason: "failed" as const,
      message: undefined,
    }));
    setBusyAction(null);
    setSheetOpen(false);
    setSheetOverride(null);
    if (result.ok) {
      if (artifact.artifactType === "design" || artifact.artifactType === "slides") {
        if (!hasPendingComment) {
          const localPending = consumePendingSpaceDesignOptions(
            artifact.environmentId,
            artifact.artifactId,
          );
          const effectivePending = result.value.pendingDesignOptions ?? localPending;
          if (effectivePending) {
            const skillId =
              artifact.artifactType === "slides"
                ? ("open-artifact-create-slides" as const)
                : ("design-options" as const);
            seedSpaceArtifactDesignDraft({
              environmentId: artifact.environmentId,
              threadId: result.value.threadId,
              artifactType: artifact.artifactType,
              designOptions: {
                ...effectivePending,
                artifactId: OpenArtifactId.make(artifact.artifactId),
              },
              chipLabel: resolveMessage(bottegaComposerSkillLabels[skillId]),
            });
          }
        } else if (
          result.value.pendingFeedbackDelivered === true ||
          explicitReplayId !== undefined ||
          pendingReplayIdRef.current !== null
        ) {
          consumePendingSpaceDesignOptions(artifact.environmentId, artifact.artifactId);
        }
      }
      if (!(await releaseFeedback(result.value.threadId, explicitReplayId, serverRequestId)))
        return;
      if (result.value.pendingFeedbackDelivered === false) {
        Dialog.alert(
          gt`Could not deliver feedback`,
          gt`The conversation opened, but your comment could not be delivered. Please send it again.`,
        );
      }
      navigateToThread(result.value.threadId);
      return;
    }
    consumeReplay("discard", explicitReplayId);
    if (result.reason === "unsupported") {
      Dialog.alert(
        gt`Update Bottega host`,
        gt`Starting a new thread from this artifact requires an updated Bottega host.`,
      );
      return;
    }
    Dialog.alert(
      gt`Could not start a new thread`,
      result.message ?? gt`Please check the host connection and try again.`,
    );
  };

  const handleReopenOriginalThread = async () => {
    const artifact = liveArtifact;
    if (!artifact || busyAction !== null) return;
    const serverRequestId = pendingServerRequestIdRef.current ?? undefined;
    pendingServerRequestIdRef.current = null;
    setBusyAction("reopen");
    const result = await reopenSpaceArtifactOwnerThread(
      artifact,
      serverRequestId && !aiSharing.deferUploads
        ? { pendingRequestId: serverRequestId }
        : undefined,
    ).catch(() => ({
      ok: false as const,
      reason: "failed" as const,
      message: undefined,
    }));
    setBusyAction(null);
    setSheetOpen(false);
    setSheetOverride(null);
    if (result.ok) {
      if (!(await releaseFeedback(result.value.threadId, undefined, serverRequestId))) return;
      if (result.value.pendingFeedbackDelivered === false) {
        Dialog.alert(
          gt`Could not deliver feedback`,
          gt`The conversation opened, but your comment could not be delivered. Please send it again.`,
        );
      }
      navigateToThread(result.value.threadId);
      return;
    }
    consumeReplay("discard");
    if (result.reason === "unsupported") {
      Dialog.alert(
        gt`Update Bottega host`,
        gt`Reopening the original thread from this artifact requires an updated Bottega host.`,
      );
      return;
    }
    Dialog.alert(
      gt`Could not reopen the original thread`,
      result.message ?? gt`Please check the host connection and try again.`,
    );
  };

  const dispatchCollaboration = (
    trigger: ArtifactCollaborationTrigger,
    replayId?: string,
  ): boolean => {
    const decision = resolveArtifactCollaborationDecision({
      origin,
      trigger,
      threadId: resolvedThread.threadId,
      threadState: resolvedThread.threadState,
      threadTitle: resolvedThread.threadTitle,
    });

    switch (decision.kind) {
      case "noop":
        if (replayId) consumeReplay("discard", replayId);
        return false;
      case "allow-thread-send":
        if (replayId) void releaseFeedback(undefined, replayId);
        return !aiSharing.deferUploads;
      case "blocked-settled-thread":
        if (replayId) consumeReplay("discard", replayId);
        Dialog.alert(
          gt`Thread is settled`,
          gt`This thread is settled. Unsettle it to send feedback.`,
        );
        return false;
      case "navigate-thread":
        if (replayId) {
          void releaseFeedback(decision.threadId, replayId).then((allowed) => {
            if (allowed) navigateToThread(decision.threadId);
          });
        } else navigateToThread(decision.threadId);
        return false;
      case "adopt-new-thread":
        void handleAdoptNewThread(replayId);
        return false;
      case "prompt-reopen-or-adopt":
        if (pendingReplayIdRef.current && pendingReplayIdRef.current !== replayId) {
          discardPendingReplay();
        }
        if (replayId) {
          pendingReplayIdRef.current = replayId;
        }
        setSheetOpen(true);
        return false;
    }
  };

  const onAskAgent = () => {
    dispatchCollaboration("ask-agent");
  };

  const onSendToAgent = (replayId?: string) => dispatchCollaboration("send-to-agent", replayId);

  const onServerCommentNeedsChat = (input: {
    readonly pendingRequestId?: string | undefined;
    readonly threadState?: SpaceArtifactThreadState | undefined;
    readonly threadTitle?: string | null | undefined;
  }) => {
    if (!showAskAgent) return;
    pendingServerRequestIdRef.current = input.pendingRequestId ?? null;
    setSheetOverride({
      ...(input.threadState ? { threadState: input.threadState } : {}),
      ...(input.threadTitle !== undefined ? { threadTitle: input.threadTitle } : {}),
    });
    setSheetOpen(true);
  };

  const onServerCommentSent = (threadId: ThreadId) => {
    if (!showAskAgent) return;
    if (
      liveArtifact &&
      (liveArtifact.artifactType === "design" || liveArtifact.artifactType === "slides")
    ) {
      consumePendingSpaceDesignOptions(liveArtifact.environmentId, liveArtifact.artifactId);
    }
    navigateToThread(threadId);
  };

  const askAgentButton = showAskAgent ? (
    <BrowserBarControl
      testID="artifact-preview-ask-agent"
      icon="text.bubble"
      accessibilityLabel={gt`Ask agent`}
      loading={busyAction !== null && !sheetOpen}
      onPress={onAskAgent}
    />
  ) : null;

  const effectiveSheetState = sheetOverride?.threadState ?? resolvedThread.threadState;
  const sheetThreadState = effectiveSheetState === "archived" ? "archived" : "settled";
  const effectiveSheetTitle =
    sheetOverride?.threadTitle !== undefined
      ? sheetOverride.threadTitle
      : resolvedThread.threadTitle;

  const overlay =
    showAskAgent && sheetOpen ? (
      <ArtifactAskAgentSheet
        open={sheetOpen}
        threadState={sheetThreadState}
        threadTitle={effectiveSheetTitle}
        busyAction={busyAction}
        onAdoptNewThread={() => {
          void handleAdoptNewThread();
        }}
        onReopenOriginalThread={() => {
          void handleReopenOriginalThread();
        }}
        onClose={() => {
          setSheetOpen(false);
          setSheetOverride(null);
          pendingServerRequestIdRef.current = null;
          discardPendingReplay();
        }}
      />
    ) : null;

  return {
    origin,
    threadState: resolvedThread.threadState,
    showAskAgent,
    askAgentButton,
    overlay,
    onAskAgent,
    onSendToAgent,
    onServerCommentNeedsChat,
    onServerCommentSent,
  };
}

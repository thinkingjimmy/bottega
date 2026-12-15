/**
 * [INPUT]: Environment ID, optional Thread artifact ref or Space/pinned artifact context, and live thread shell state.
 * [OUTPUT]: Ask agent button, settled/archived two-option BottomSheet overlay, and Send to agent guard/dispatcher.
 * [POS]: Coordinates mobile Open Artifact collaboration across Thread, Space, pinned sidebar, and Home Dock entries.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StackActions, useNavigation } from "@react-navigation/native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";

import * as Dialog from "../../../components/ui/Dialog";
import { useThreadShell } from "../../../state/entities";
import {
  adoptSpaceArtifactToNewThread,
  reopenSpaceArtifactOwnerThread,
} from "../space/spaceAdapter";
import { ArtifactAskAgentSheet, BrowserBarAskAgentButton } from "./ArtifactAskAgentSheet";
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
import type { SpaceArtifactThreadState } from "../space/spaceTypes";

export function useArtifactCollaboration(props: {
  readonly environmentId: EnvironmentId;
  readonly threadArtifact?: LocalPreviewArtifactRef | undefined;
  readonly spaceArtifact?: LocalPreviewSpaceArtifact | undefined;
}): {
  readonly origin: ArtifactPreviewEntryOrigin | null;
  readonly threadState: SpaceArtifactThreadState;
  readonly showAskAgent: boolean;
  readonly askAgentButton: ReactNode;
  readonly overlay: ReactNode;
  readonly onAskAgent: () => void;
  readonly onSendToAgent: () => boolean;
} {
  const gt = useGT();
  const navigation = useNavigation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<"adopt" | "reopen" | null>(null);

  const origin = resolveArtifactPreviewEntryOrigin({
    hasThreadArtifact: props.threadArtifact !== undefined,
    spaceArtifact: props.spaceArtifact,
  });

  const lookupThreadId =
    props.spaceArtifact?.artifact.threadId ??
    (props.threadArtifact ? ThreadId.make(props.threadArtifact.panelThreadId) : undefined);

  const liveShell = useThreadShell(
    lookupThreadId ? scopeThreadRef(props.environmentId, lookupThreadId) : null,
  );

  const resolvedThread = resolveArtifactCollaborationThread({
    artifact: props.spaceArtifact?.artifact,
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

  const navigateToThread = (threadId: ThreadId) => {
    navigation.dispatch(
      StackActions.push("Thread", {
        environmentId: String(props.environmentId),
        threadId: String(threadId),
      }),
    );
  };

  const handleAdoptNewThread = async () => {
    const artifact = props.spaceArtifact?.artifact;
    if (!artifact || busyAction !== null) return;
    setBusyAction("adopt");
    const result = await adoptSpaceArtifactToNewThread(artifact).catch(() => ({
      ok: false as const,
      reason: "failed" as const,
      message: undefined,
    }));
    setBusyAction(null);
    setSheetOpen(false);
    if (result.ok) {
      navigateToThread(result.value.threadId);
      return;
    }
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
    const artifact = props.spaceArtifact?.artifact;
    if (!artifact || busyAction !== null) return;
    setBusyAction("reopen");
    const result = await reopenSpaceArtifactOwnerThread(artifact).catch(() => ({
      ok: false as const,
      reason: "failed" as const,
      message: undefined,
    }));
    setBusyAction(null);
    setSheetOpen(false);
    if (result.ok) {
      navigateToThread(result.value.threadId);
      return;
    }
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

  const dispatchCollaboration = (trigger: ArtifactCollaborationTrigger): boolean => {
    const decision = resolveArtifactCollaborationDecision({
      origin,
      trigger,
      threadId: resolvedThread.threadId,
      threadState: resolvedThread.threadState,
      threadTitle: resolvedThread.threadTitle,
    });

    switch (decision.kind) {
      case "noop":
        return false;
      case "allow-thread-send":
        return true;
      case "blocked-settled-thread":
        Dialog.alert(
          gt`Thread is settled`,
          gt`This thread is settled. Unsettle it to send feedback.`,
        );
        return false;
      case "navigate-thread":
        navigateToThread(decision.threadId);
        return false;
      case "adopt-new-thread":
        void handleAdoptNewThread();
        return false;
      case "prompt-reopen-or-adopt":
        setSheetOpen(true);
        return false;
    }
  };

  const onAskAgent = () => {
    dispatchCollaboration("ask-agent");
  };

  const onSendToAgent = () => dispatchCollaboration("send-to-agent");

  const askAgentButton = showAskAgent ? (
    <BrowserBarAskAgentButton loading={busyAction !== null && !sheetOpen} onPress={onAskAgent} />
  ) : null;

  const sheetThreadState = resolvedThread.threadState === "archived" ? "archived" : "settled";

  const overlay =
    showAskAgent && sheetOpen ? (
      <ArtifactAskAgentSheet
        open={sheetOpen}
        threadState={sheetThreadState}
        threadTitle={resolvedThread.threadTitle}
        busyAction={busyAction}
        onAdoptNewThread={() => {
          void handleAdoptNewThread();
        }}
        onReopenOriginalThread={() => {
          void handleReopenOriginalThread();
        }}
        onClose={() => setSheetOpen(false)}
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
  };
}

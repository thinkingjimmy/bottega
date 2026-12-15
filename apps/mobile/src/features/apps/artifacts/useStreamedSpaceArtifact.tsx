/**
 * [INPUT]: Active environment, streamed browser thread/tab IDs, optional Space artifact context, and close-on-exit flag.
 * [OUTPUT]: Ask agent button, settled/archived thread-choice sheet fed by server `openArtifacts.changes` (`comment_needs_chat` / `ask_agent` / `comment_sent`), and host tab cleanup on close/unmount.
 * [POS]: Bridges streamed BrowserPreviewScreen fallback sessions for Space/Dock Open Artifacts with host collaboration events and session lifecycle cleanup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, OpenArtifactChanged, ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";

import { mobileApps } from "../mobileApps";
import { closeSpaceArtifactPreviewTab } from "../space/spaceAdapter";
import type { LocalPreviewSpaceArtifact } from "./artifactCollaboration.logic";
import { useArtifactCollaboration } from "./useArtifactCollaboration";

const IDLE_OPEN_ARTIFACT_CHANGE = Atom.make<AsyncResult.AsyncResult<OpenArtifactChanged, unknown>>(
  AsyncResult.initial(),
);

export function useStreamedSpaceArtifact(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tabId: string | null;
  readonly spaceArtifact?: LocalPreviewSpaceArtifact | undefined;
  readonly closeTabOnExit?: boolean | undefined;
  readonly onClose: () => void;
}): {
  readonly askAgentButton: ReactNode;
  readonly overlay: ReactNode;
  readonly handleClose: () => void;
} {
  const artifactId = props.spaceArtifact?.artifact.artifactId ?? null;
  const collaboration = useArtifactCollaboration({
    environmentId: props.environmentId,
    spaceArtifact: props.spaceArtifact,
  });

  const changeStream = useAtomValue(
    artifactId
      ? mobileApps.openArtifactChanges({ environmentId: props.environmentId, input: {} })
      : IDLE_OPEN_ARTIFACT_CHANGE,
  );
  const latestChange = AsyncResult.isSuccess(changeStream) ? changeStream.value : null;
  const handledEventIdRef = useRef<string | null>(null);

  const handleServerChange = useEffectEvent((change: OpenArtifactChanged) => {
    if (!artifactId || change.id !== artifactId) return;
    if (change.reason === "ask_agent") {
      collaboration.onAskAgent();
      return;
    }
    if (change.reason === "comment_sent" && change.threadId) {
      collaboration.onServerCommentSent(change.threadId);
      return;
    }
    if (change.reason === "comment_needs_chat") {
      collaboration.onServerCommentNeedsChat({
        ...(change.pendingRequestId ? { pendingRequestId: change.pendingRequestId } : {}),
        ...(change.threadState ? { threadState: change.threadState } : {}),
        ...(change.threadTitle !== undefined ? { threadTitle: change.threadTitle } : {}),
      });
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reacts once per eventId to host-emitted Open Artifact collaboration events for a streamed Space preview
  useEffect(() => {
    if (!artifactId || !latestChange?.eventId) return;
    if (handledEventIdRef.current === latestChange.eventId) return;
    handledEventIdRef.current = latestChange.eventId;
    handleServerChange(latestChange);
  }, [artifactId, latestChange]);

  const closedSessionRef = useRef(false);

  const closeDedicatedHostSession = useEffectEvent(() => {
    if (!props.closeTabOnExit || closedSessionRef.current) return;
    const targetTabId = props.tabId;
    if (!targetTabId) return;
    closedSessionRef.current = true;
    closeSpaceArtifactPreviewTab({
      environmentId: props.environmentId,
      threadId: props.threadId,
      tabId: targetTabId,
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the dedicated host streamed tab when the Space fallback screen unmounts so repeated opens do not accumulate host sessions
  useEffect(() => {
    return () => {
      closeDedicatedHostSession();
    };
  }, []);

  const handleClose = () => {
    closeDedicatedHostSession();
    props.onClose();
  };

  return {
    askAgentButton: collaboration.askAgentButton,
    overlay: collaboration.overlay,
    handleClose,
  };
}

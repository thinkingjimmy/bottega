/**
 * [INPUT]: Active environment, streamed browser thread ID, original artifact tab ID, current tab, reload command, optional Space context and close-on-exit flag.
 * [OUTPUT]: Editor bar and menu actions, tab-scoped Ask agent collaboration, thread-choice sheet and original tab cleanup.
 * [POS]: Bridges streamed BrowserPreviewScreen fallback sessions for Space/Dock Open Artifacts with host collaboration events and session lifecycle cleanup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { matchesFeedbackTab } from "./confirmFeedback";
import { aiSharing } from "../privacy/aiSharing";
import { AppState } from "react-native";
import * as Dialog from "../../../components/ui/Dialog";
import { useAtomValue } from "@effect/atom-react";
import type { MenuAction } from "@react-native-menu/menu";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactChanged } from "@t3tools/contracts/bottega";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { useEnvironmentScope } from "../../../state/session";
import { browserTabUrl } from "../../browser/browserTabs";

import { mobileApps } from "../mobileApps";
import { SpaceMoveToFolderSheet } from "../space/SpaceMoveToFolderSheet";
import {
  closeSpaceArtifactPreviewTab,
  confirmFeedback,
  spaceArtifactsAtom,
} from "../space/spaceAdapter";
import { moveTargetFromSpaceItem } from "../space/spaceFolders.logic";
import type { SpaceMoveTarget } from "../space/spaceTypes";
import type { LocalPreviewSpaceArtifact } from "./artifactCollaboration.logic";
import { isArtifactPreviewPage } from "./artifactOpenMode.logic";
import { useArtifactCollaboration } from "./useArtifactCollaboration";

const IDLE_OPEN_ARTIFACT_CHANGE = Atom.make<AsyncResult.AsyncResult<OpenArtifactChanged, unknown>>(
  AsyncResult.initial(),
);

export function useStreamedSpaceArtifact(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** The dedicated host tab ID originally opened for this Space artifact (never changes when switching tabs). */
  readonly artifactTabId: string | null;
  readonly tab: PreviewSessionSnapshot | null;
  readonly onReload: (() => void) | undefined;
  readonly spaceArtifact?: LocalPreviewSpaceArtifact | undefined;
  readonly closeTabOnExit?: boolean | undefined;
  readonly onClose: () => void;
}): {
  readonly editor: boolean;
  readonly askAgentButton: ReactNode;
  readonly extraActions: ReadonlyArray<MenuAction>;
  readonly onExtraAction: (id: string) => boolean;
  readonly overlay: ReactNode;
  readonly handleClose: () => void;
} {
  const gt = useGT();
  const navigation = useNavigation();
  const [moveTarget, setMoveTarget] = useState<SpaceMoveTarget | null>(null);
  const canOperateSpace = useEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope);
  const spaceArtifacts = useAtomValue(spaceArtifactsAtom);
  const artifactId = props.spaceArtifact?.artifact.artifactId ?? null;
  const liveArtifact = props.spaceArtifact
    ? (spaceArtifacts.find(
        (entry) =>
          entry.environmentId === props.environmentId &&
          entry.artifactId === props.spaceArtifact?.artifact.artifactId,
      ) ?? props.spaceArtifact.artifact)
    : null;
  const activeTabId = props.tab?.tabId ?? props.artifactTabId;
  const isViewingArtifactTab =
    artifactId !== null && (props.artifactTabId === null || activeTabId === props.artifactTabId);
  const editor = isArtifactPreviewPage(
    props.tab ? browserTabUrl(props.tab) : "",
    !!props.tab?.artifactItemId || isViewingArtifactTab,
  );

  const collaboration = useArtifactCollaboration({
    environmentId: props.environmentId,
    spaceArtifact: props.spaceArtifact,
  });

  const changeStream = useAtomValue(
    artifactId || aiSharing.deferUploads
      ? mobileApps.openArtifactChanges({ environmentId: props.environmentId, input: {} })
      : IDLE_OPEN_ARTIFACT_CHANGE,
  );
  const latestChange = AsyncResult.isSuccess(changeStream) ? changeStream.value : null;
  const handledEventIdRef = useRef<string | null>(null);

  const pendingFeedback = useRef<string | null>(null);
  const currentFeedback = useEffectEvent(
    (change: OpenArtifactChanged) =>
      AppState.currentState === "active" &&
      navigation.isFocused() &&
      pendingFeedback.current === change.pendingRequestId &&
      matchesFeedbackTab(change, activeTabId, isViewingArtifactTab ? artifactId : null),
  );

  const handleServerChange = useEffectEvent((change: OpenArtifactChanged) => {
    if (
      aiSharing.deferUploads &&
      change.reason === "comment_needs_chat" &&
      change.threadState === "active" &&
      change.id &&
      change.threadId &&
      change.pendingRequestId
    ) {
      if (!matchesFeedbackTab(change, activeTabId, isViewingArtifactTab ? artifactId : null))
        return;
      pendingFeedback.current = change.pendingRequestId;
      if (!currentFeedback(change)) return;
      const threadId = change.threadId;
      void confirmFeedback({
        environmentId: props.environmentId,
        artifactId: change.id,
        threadId,
        serverId: change.pendingRequestId,
        current: () => currentFeedback(change),
      })
        .then((sent) => {
          if (sent && isViewingArtifactTab) collaboration.onServerCommentSent(threadId);
        })
        .catch(() => Dialog.alert(gt`Could not deliver feedback`));
      return;
    }
    if (!artifactId || !isViewingArtifactTab || change.id !== artifactId) return;
    if (change.tabId && props.artifactTabId && change.tabId !== props.artifactTabId) return;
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reacts once per eventId to host-emitted Open Artifact collaboration events for the active streamed Space artifact tab
  useEffect(() => {
    if ((!artifactId && !aiSharing.deferUploads) || !latestChange?.eventId) return;
    if (handledEventIdRef.current === latestChange.eventId) return;
    handledEventIdRef.current = latestChange.eventId;
    handleServerChange(latestChange);
  }, [artifactId, latestChange]);

  const closedSessionRef = useRef(false);

  const closeDedicatedHostSession = useEffectEvent(() => {
    if (!props.closeTabOnExit || closedSessionRef.current) return;
    // Always close the original dedicated Space artifact tab, never another tab the user switched to.
    const targetTabId = props.artifactTabId;
    if (!targetTabId) return;
    closedSessionRef.current = true;
    closeSpaceArtifactPreviewTab({
      environmentId: props.environmentId,
      threadId: props.threadId,
      tabId: targetTabId,
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the dedicated host streamed artifact tab when the Space fallback screen unmounts so repeated opens do not accumulate host sessions
  useEffect(() => {
    return () => {
      closeDedicatedHostSession();
    };
  }, []);

  const handleClose = () => {
    closeDedicatedHostSession();
    props.onClose();
  };

  const extraActions: MenuAction[] = [];
  if (editor && props.onReload) {
    extraActions.push({ id: "artifact:reload", title: gt`Reload page`, image: "arrow.clockwise" });
  }
  if (isViewingArtifactTab && liveArtifact && canOperateSpace) {
    extraActions.push({ id: "space:move-to-folder", title: gt`Move to folder…`, image: "folder" });
  }

  const onExtraAction = (id: string): boolean => {
    if (id === "artifact:reload" && editor && props.onReload) {
      props.onReload();
      return true;
    }
    if (id === "space:move-to-folder" && liveArtifact && canOperateSpace) {
      setMoveTarget(moveTargetFromSpaceItem(liveArtifact));
      return true;
    }
    return false;
  };

  return {
    editor,
    askAgentButton: isViewingArtifactTab ? collaboration.askAgentButton : null,
    extraActions,
    onExtraAction,
    overlay: isViewingArtifactTab ? (
      <>
        {collaboration.overlay}
        <SpaceMoveToFolderSheet
          key={
            moveTarget
              ? moveTarget.kind === "folder"
                ? moveTarget.folder.key
                : moveTarget.itemKey
              : "streamed-move-closed"
          }
          target={moveTarget}
          onClose={() => setMoveTarget(null)}
        />
      </>
    ) : null,
    handleClose,
  };
}

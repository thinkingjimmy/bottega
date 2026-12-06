/**
 * [INPUT]: Workspace visibility flag, thread undo store, delayed workspace connection status, and host pressure.
 * [OUTPUT]: Top push notification overlay coordinated through the shared window-wide slot arbiter.
 * [POS]: Replaces the bottom thread-undo and host-pressure toast stack on Home and the navigation sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";

import { useWorkspaceState } from "../../../state/workspace";
import { HostPressurePill, type OpenThread } from "../../home/HostPressurePill";
import {
  dismissThreadUndoNotice,
  readThreadUndoNotice,
  useThreadUndoNotice,
} from "../../home/thread-undo-notice";
import { useWorkspaceConnectionStatus } from "../../home/WorkspaceConnectionTitle";
import { openSettings } from "../../settings/settings-navigation";
import { deriveWorkspaceConnectionBanner } from "./topBanner.logic";
import { useTopNoticeSlot } from "./topNoticeSlot";
import { TopPushBanner, TopPushOverlayHost } from "./TopPushBanner";

export function WorkspaceTopNoticeOverlay(props: {
  readonly visible: boolean;
  readonly onOpenThread: OpenThread;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const navigation = useNavigation();
  const notice = useThreadUndoNotice();
  const delayedConnectionStatus = useWorkspaceConnectionStatus();
  const { state, environments } = useWorkspaceState();

  // Only surface the connection banner after WorkspaceConnectionStatusProvider's shared delay.
  const connectionBanner =
    delayedConnectionStatus !== null && !delayedConnectionStatus.showsProgress
      ? deriveWorkspaceConnectionBanner(state, environments, resolve)
      : null;

  // Allow dismissing a connection error banner for the current failure run without fighting auto-recovery.
  const connectionKey =
    connectionBanner === null
      ? null
      : `${connectionBanner.kind}:${connectionBanner.title}:${connectionBanner.description}`;
  const [dismissedConnectionKey, setDismissedConnectionKey] = useState<string | null>(null);
  if (connectionKey === null && dismissedConnectionKey !== null) {
    setDismissedConnectionKey(null);
  }
  const activeConnectionBanner =
    connectionBanner !== null && connectionKey !== dismissedConnectionKey ? connectionBanner : null;

  // Replacing an undo notice cancels any in-flight swipe gesture on the previous one.
  const [undoInstance, setUndoInstance] = useState({ notice, key: 0 });
  if (undoInstance.notice !== notice) {
    setUndoInstance({ notice, key: undoInstance.key + 1 });
  }

  const showUndo = useTopNoticeSlot("undo", props.visible && notice !== null);
  const showConnection = useTopNoticeSlot(
    "connection",
    props.visible && activeConnectionBanner !== null,
  );

  if (!props.visible) return null;

  const undoTitle =
    notice === null
      ? ""
      : notice.action === "Settled"
        ? gt`Settled thread`
        : notice.action === "Snoozed"
          ? gt`Snoozed thread`
          : gt`Unpinned thread`;

  const undoBadgeKind =
    notice?.action === "Settled"
      ? "success"
      : notice?.action === "Snoozed"
        ? "snoozed"
        : "unpinned";

  return (
    <>
      {showUndo && notice !== null ? (
        <TopPushOverlayHost>
          <TopPushBanner
            key={`undo-${undoInstance.key}`}
            testID="thread-undo-top-banner"
            iconKind="brand"
            badge={{ kind: undoBadgeKind }}
            title={undoTitle}
            description={notice.threadTitle}
            action={{
              label: gt`Undo`,
              onPress: () => {
                void notice.undo();
              },
            }}
            onDismiss={() => {
              if (readThreadUndoNotice() === notice) dismissThreadUndoNotice();
            }}
          />
        </TopPushOverlayHost>
      ) : showConnection && activeConnectionBanner !== null ? (
        <TopPushOverlayHost>
          <TopPushBanner
            key={connectionKey ?? "connection"}
            testID="workspace-connection-top-banner"
            iconKind={activeConnectionBanner.kind === "offline" ? "offline" : "host"}
            badge={
              activeConnectionBanner.kind === "error" ? { kind: "danger", text: "!" } : undefined
            }
            title={activeConnectionBanner.title}
            description={activeConnectionBanner.description}
            action={
              activeConnectionBanner.kind === "error"
                ? {
                    label: gt`Settings`,
                    onPress: () => openSettings(navigation, "SettingsEnvironments"),
                  }
                : undefined
            }
            onPress={
              activeConnectionBanner.kind === "error"
                ? () => openSettings(navigation, "SettingsEnvironments")
                : undefined
            }
            onDismiss={() => {
              if (connectionKey !== null) setDismissedConnectionKey(connectionKey);
            }}
          />
        </TopPushOverlayHost>
      ) : null}

      <HostPressurePill onOpenThread={props.onOpenThread} />
    </>
  );
}

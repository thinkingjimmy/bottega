/**
 * [INPUT]: Workspace visibility flag, thread undo store, delayed workspace connection status, host availability, syncing environments, server configs, and host pressure.
 * [OUTPUT]: Top push notification overlay coordinated through the shared window-wide slot arbiter.
 * [POS]: Replaces the bottom thread-undo and host-pressure toast stack on Home and the navigation sidebar, and surfaces Scheme D1 syncing banners.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";

import { useDeadlinePassed } from "../../../lib/clock";
import { environmentServerConfigsAtom } from "../../../state/server";
import { syncingThreadsEnvironmentIdsAtom } from "../../../state/threads";
import { useWorkspaceState } from "../../../state/workspace";
import { HostPressurePill, type OpenThread } from "../../home/HostPressurePill";
import {
  dismissThreadUndoNotice,
  readThreadUndoNotice,
  useThreadUndoNotice,
} from "../../home/thread-undo-notice";
import { useWorkspaceConnectionStatus } from "../../home/WorkspaceConnectionTitle";
import { openSettings } from "../../settings/settings-navigation";
import { environmentAvailabilityByIdAtom } from "../workspace/environmentAvailabilityAtom";
import { dismissSyncBannerCycle, useSyncBannerCycleDismissal } from "./syncBannerDismissal";
import {
  IDLE_SYNC_BANNER_VISIBILITY,
  activeSyncBannerFromVisibility,
  deriveWorkspaceConnectionBanner,
  deriveWorkspaceSyncBanner,
  needsSyncBannerVisibilityStep,
  stepSyncBannerVisibility,
  wantsSyncBannerSlot,
  type SyncBannerVisibilityState,
} from "./topBanner.logic";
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
  const syncingEnvironmentIds = useAtomValue(syncingThreadsEnvironmentIdsAtom);
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const availabilityById = useAtomValue(environmentAvailabilityByIdAtom);

  // Only surface the connection banner after WorkspaceConnectionStatusProvider's shared delay.
  const connectionBanner =
    delayedConnectionStatus !== null && !delayedConnectionStatus.showsProgress
      ? deriveWorkspaceConnectionBanner(state, environments, resolve, availabilityById)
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

  const syncBanner = deriveWorkspaceSyncBanner(
    {
      state,
      environments,
      syncingEnvironmentIds,
      availabilityById,
      serverConfigs,
    },
    resolve,
  );
  const { cycleId: syncCycleId, dismissed: syncDismissed } = useSyncBannerCycleDismissal();
  const [syncVisibility, setSyncVisibility] = useState<SyncBannerVisibilityState>(
    IDLE_SYNC_BANNER_VISIBILITY,
  );
  const syncDeadlinePassed = useDeadlinePassed(syncVisibility.deadlineMs);
  const syncSuppressed = !props.visible || state.networkStatus === "offline";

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
  const showSync = useTopNoticeSlot(
    "syncing",
    props.visible && !syncDismissed && wantsSyncBannerSlot(syncVisibility),
  );

  if (
    needsSyncBannerVisibilityStep(syncVisibility, syncBanner, {
      deadlinePassed: syncDeadlinePassed,
      suppressed: syncSuppressed,
      dismissed: syncDismissed,
      ownsSlot: showSync,
    })
  ) {
    // Read Date.now() inside the updater so React Compiler does not cache an earlier timestamp.
    setSyncVisibility((current) =>
      stepSyncBannerVisibility(current, syncBanner, {
        nowMs: Date.now(),
        deadlinePassed: syncDeadlinePassed,
        suppressed: syncSuppressed,
        dismissed: syncDismissed,
        ownsSlot: showSync,
      }),
    );
  }
  const activeSyncBanner = activeSyncBannerFromVisibility(syncVisibility);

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
      ) : showSync && activeSyncBanner !== null ? (
        <TopPushOverlayHost>
          <TopPushBanner
            key={`sync-${syncVisibility.shownAtMs ?? 0}`}
            testID="workspace-sync-top-banner"
            iconKind="host"
            badge={{ kind: "working" }}
            title={activeSyncBanner.title}
            description={activeSyncBanner.description}
            onDismiss={() => {
              dismissSyncBannerCycle(syncCycleId);
              setSyncVisibility(IDLE_SYNC_BANNER_VISIBILITY);
            }}
          />
        </TopPushOverlayHost>
      ) : null}

      <HostPressurePill onOpenThread={props.onOpenThread} />
    </>
  );
}

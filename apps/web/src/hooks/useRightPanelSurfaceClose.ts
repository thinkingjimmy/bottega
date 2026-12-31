import {
  AuthOrchestrationOperateScope,
  AuthPreviewOperateScope,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { getTerminalLabel } from "@t3tools/shared/terminalLabelsCopy";
import { agentControlledBrowserCloseConfirmation } from "../components/ChatView.logic";
// bottega: Deleting a side chat also invalidates its previews in the parent.
import { forgetDeletedThreads } from "../bottega/panel/closedCardLifecycle";
import { closePreviewSession } from "../components/preview/closePreviewSession";
import { useThreadTerminalActions } from "../components/terminal/useThreadTerminalActions";
import { useMessages } from "gt-react";

import { useOwnerWindow } from "~/lib/ownerWindow";
import { confirmTerminalClose } from "../lib/terminalCloseConfirm";
import { focusPanelTerminalAfterClose } from "../lib/terminalFocus";
import { readLocalApi } from "../localApi";
import { readThreadPreviewState, setActivePreviewTab } from "../previewStateStore";
import {
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  withoutConversationSurfaces,
  type RightPanelSurface,
} from "../rightPanelStore";
import { readThreadShell, waitForThreadShellRemoval } from "../state/entities";
import { previewEnvironment } from "../state/preview";
// bottega: Confirm and optionally shut down running simulators when closing device tabs.
import { deviceEnvironment } from "../state/device";
import { confirmDeviceTabClose, readCachedDeviceState } from "../bottega/device/deviceCloseConfirm";
import {
  resolveClosingDeviceTargets,
  type ClosingDeviceTarget,
} from "../bottega/device/deviceCloseConfirm.logic";
import {
  deviceWorkspaceSurfaceKey,
  useDeviceWorkspaceStore,
} from "../bottega/device/deviceWorkspaceStore";
import { readEnvironmentScope, useEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { useStableCallback } from "./useStableCallback";

/**
 * Closing releases preview and terminal sessions, and deletes a side chat that never ran.
 * Agent-driven browsers and terminal tabs require confirmation.
 */
export function useRightPanelSurfaceClose(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly terminalLabelsById: ReadonlyMap<string, string>;
}) {
  const m = useMessages();
  const { threadRef, terminalLabelsById } = input;
  const view = useOwnerWindow();
  const closePreview = useAtomCommand(previewEnvironment.close, "preview close");
  // bottega: Shut down thread device sessions when the user confirms stopping on tab close.
  const closeDevice = useAtomCommand(deviceEnvironment.close, "device close");
  const deleteThread = useAtomCommand(threadEnvironment.delete, "side chat delete");
  const canOperatePreview = useEnvironmentScope(
    threadRef?.environmentId ?? null,
    AuthPreviewOperateScope,
  );
  const terminalActions = useThreadTerminalActions(threadRef);
  const storeCloseTerminal = useTerminalUiStateStore((state) => state.closeTerminal);
  const storedPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef),
  );
  // bottega: Pop-out windows hide conversation tabs so bulk close must exclude them.
  const surfaces = (
    view !== window ? withoutConversationSurfaces(storedPanelState) : storedPanelState
  ).surfaces;

  const releaseSurfaceResources = (ref: ScopedThreadRef, surface: RightPanelSurface) => {
    // Without preview access, server state remains until an authorized close or restart.
    if (surface.kind === "preview" && surface.resourceId) {
      // bottega: Release cross-environment group artifact previews against their owning server threadRef.
      const previewRef = surface.targetThreadRef ?? ref;
      const canCloseThisPreview =
        surface.targetThreadRef !== undefined
          ? readEnvironmentScope(previewRef.environmentId, AuthPreviewOperateScope)
          : canOperatePreview;
      if (canCloseThisPreview) {
        void closePreviewSession({
          closePreview,
          snapshot: readThreadPreviewState(previewRef).sessions[surface.resourceId] ?? null,
          tabId: surface.resourceId,
          threadRef: previewRef,
          // bottega: Preserve the closing panel host when closing an inherited or cross-thread preview.
          panelHostThreadRef: surface.targetThreadRef ? ref : undefined,
        });
      }
    }
    if (surface.kind === "terminal") {
      // bottega: Release terminal session on targetThreadRef when opened for another checkout in a group.
      const terminalRef = surface.targetThreadRef ?? ref;
      if (readEnvironmentScope(terminalRef.environmentId, AuthTerminalOperateScope)) {
        for (const terminalId of surface.terminalIds) {
          storeCloseTerminal(terminalRef, terminalId);
          terminalActions.closeTerminalSession(terminalId, terminalRef);
        }
      }
    }
    if (
      surface.kind === "thread" &&
      // Only a side chat the shell still lists is thrown away with its tab; a subagent belongs to
      // its parent's work, and an unlisted side chat is already deleted.
      readThreadShell(scopeThreadRef(ref.environmentId, surface.threadId))?.lineage.sideChat ===
        true &&
      readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope)
    ) {
      const sideChatRef = scopeThreadRef(ref.environmentId, surface.threadId);
      // The server keeps a side chat with a run or message. Reopen cannot tell one it deleted from
      // an idle subagent the shell leaves out, so forget the tab once the server has removed it.
      void deleteThread({
        environmentId: ref.environmentId,
        input: { threadId: surface.threadId, onlyIfUnused: true },
      }).then(async (result) => {
        if (result._tag !== "Success" || !(await waitForThreadShellRemoval(sideChatRef))) return;
        // bottega: Remove the chat and its dependent cards only after confirmed deletion.
        forgetDeletedThreads([sideChatRef]);
      });
    }
  };
  const closeAfterAgentBrowserConfirmation = (
    toClose: readonly RightPanelSurface[],
    closeSurfaces: () => void,
  ) => {
    if (!threadRef) return;
    const message = agentControlledBrowserCloseConfirmation(
      toClose,
      readThreadPreviewState(threadRef).desktopByTabId,
      m,
    );
    if (!message) {
      closeSurfaces();
      return;
    }
    const localApi = readLocalApi();
    if (!localApi) return;
    void localApi.dialogs.confirm(message, { variant: "destructive" }).then(
      (confirmed) => {
        if (confirmed) closeSurfaces();
      },
      () => undefined,
    );
  };
  const finishClose = (
    toClose: readonly RightPanelSurface[],
    // bottega: Stop selected running simulators when closing device tabs with shutdown enabled.
    devicesToStop: ReadonlyArray<ClosingDeviceTarget> = [],
  ) => {
    if (!threadRef) return;
    const store = useRightPanelStore.getState();
    const { activeSurfaceId, surfaces } = selectThreadRightPanelState(store.byThreadKey, threadRef);
    const openIds = new Set(surfaces.map((surface) => surface.id));
    const closingSurfaces = toClose.filter((surface) => openIds.has(surface.id));
    if (closingSurfaces.length === 0) return;
    // Close the tabs before releasing sessions, which can prune the tabs during reconciliation.
    store.closeSurfaces(
      threadRef,
      closingSurfaces.map((surface) => surface.id),
    );
    // The active tab's session closes last so reopening restores it first.
    const releaseOrder = closingSurfaces.toSorted(
      (left, right) => Number(left.id === activeSurfaceId) - Number(right.id === activeSurfaceId),
    );
    for (const surface of releaseOrder) {
      releaseSurfaceResources(threadRef, surface);
      if (surface.kind === "device") {
        useDeviceWorkspaceStore.getState().clearSurface(threadRef, surface.id);
      }
    }
    for (const { device } of devicesToStop) {
      void closeDevice({
        environmentId: threadRef.environmentId,
        input: {
          threadId: threadRef.threadId,
          hostId: device.hostId,
          deviceId: device.id,
          shutdown: true,
        },
      });
    }
    const nextActiveSurface = selectActiveRightPanelSurface(
      useRightPanelStore.getState().byThreadKey,
      threadRef,
    );
    if (nextActiveSurface?.kind === "preview" && nextActiveSurface.resourceId) {
      setActivePreviewTab(threadRef, nextActiveSurface.resourceId);
    }
    focusPanelTerminalAfterClose(threadRef, activeSurfaceId);
  };
  // bottega: Prompt or apply user preference before closing tabs with running simulators.
  const closeWithDeviceConfirmation = (
    toClose: readonly RightPanelSurface[],
    proceed: (devicesToStop: ReadonlyArray<ClosingDeviceTarget>) => void,
  ) => {
    if (!threadRef) return;
    const companionsMap = useDeviceWorkspaceStore.getState().companionsBySurfaceKey;
    const targets = resolveClosingDeviceTargets({
      surfaces: toClose,
      deviceState: readCachedDeviceState(threadRef.environmentId),
      threadId: threadRef.threadId,
      companionsForSurface: (surfaceId) =>
        companionsMap[deviceWorkspaceSurfaceKey(threadRef, surfaceId)] ?? [],
    });
    if (targets.length === 0) {
      proceed([]);
      return;
    }
    void confirmDeviceTabClose({ threadRef, targets }).then((decision) => {
      if (decision === "cancel") return;
      proceed(decision === "stop" ? targets : []);
    });
  };
  const labelFor = (terminalId: string) =>
    terminalLabelsById.get(terminalId) ?? getTerminalLabel(terminalId, m);
  const closeSurfaces = (candidates: readonly RightPanelSurface[]) => {
    if (!threadRef) return;
    // bottega: Exclude hidden conversation tabs before releasing resources in pop-out windows.
    const toClose =
      view !== window
        ? withoutConversationSurfaces({
            surfaces: [...candidates],
            activeSurfaceId: null,
            isOpen: true,
          }).surfaces
        : candidates;
    if (toClose.length === 0) return;
    closeAfterAgentBrowserConfirmation(toClose, () => {
      // bottega: Prompt for each terminal surface whose owning execution environment allows terminal operation.
      const labels = toClose.flatMap((surface) => {
        if (surface.kind !== "terminal") return [];
        const terminalEnvId = (surface.targetThreadRef ?? threadRef).environmentId;
        return readEnvironmentScope(terminalEnvId, AuthTerminalOperateScope)
          ? surface.terminalIds.map(labelFor)
          : [];
      });
      const [first, ...rest] = labels;
      if (first === undefined) {
        closeWithDeviceConfirmation(toClose, (devicesToStop) =>
          finishClose(toClose, devicesToStop),
        );
        return;
      }
      void confirmTerminalClose([first, ...rest], view).then((confirmed) => {
        if (confirmed) {
          closeWithDeviceConfirmation(toClose, (devicesToStop) =>
            finishClose(toClose, devicesToStop),
          );
        }
      });
    });
  };

  const closeSurface = useStableCallback((surface: RightPanelSurface) => {
    if (!threadRef) return;
    if (surface.kind === "preview") {
      closeSurfaces([surface]);
      return;
    }
    if (surface.kind === "device") {
      closeWithDeviceConfirmation([surface], (devicesToStop) =>
        finishClose([surface], devicesToStop),
      );
      return;
    }
    if (
      surface.kind !== "terminal" ||
      // bottega: Check write scope on the terminal's execution owner when closing a group terminal card.
      !readEnvironmentScope(
        (surface.targetThreadRef ?? threadRef).environmentId,
        AuthTerminalOperateScope,
      )
    ) {
      finishClose([surface]);
      return;
    }
    const otherLabels = surface.terminalIds
      .filter((terminalId) => terminalId !== surface.activeTerminalId)
      .map(labelFor);
    void confirmTerminalClose([labelFor(surface.activeTerminalId), ...otherLabels], view).then(
      (confirmed) => {
        if (confirmed) finishClose([surface]);
      },
    );
  });
  const closeOtherSurfaces = useStableCallback((surface: RightPanelSurface) =>
    closeSurfaces(surfaces.filter((entry) => entry.id !== surface.id)),
  );
  const closeSurfacesToRight = useStableCallback((surface: RightPanelSurface) => {
    const surfaceIndex = surfaces.findIndex((entry) => entry.id === surface.id);
    if (surfaceIndex < 0) return;
    closeSurfaces(surfaces.slice(surfaceIndex + 1));
  });
  const closeAllSurfaces = useStableCallback(() => closeSurfaces(surfaces));
  const closeSelectedSurfaces = useStableCallback(closeSurfaces);

  return {
    closeSurface,
    closeSelectedSurfaces,
    closeOtherSurfaces,
    closeSurfacesToRight,
    closeAllSurfaces,
  };
}

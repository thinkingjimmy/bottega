/**
 * [INPUT]: Connected environments with `capabilities.projectMove`, stream-reduced live subscriptions, project-triggered origin lists, router location, and toastManager.
 * [OUTPUT]: ProjectMoveSubscriptions (usable in both the workspace shell and independent App windows) and ProjectMoveHost mounting dialogs and non-blocking completion/recovery/failure toasts.
 * [POS]: Mounted in `routes/__root.tsx` for both full workspace windows and authenticated independent App windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type ProjectMoveStatus } from "@t3tools/contracts/bottega";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useLocation, useNavigate } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { DialogWindow } from "~/components/DialogWindow";
import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import { readProject, readThreadShell } from "~/state/entities";

import {
  classifyRecoveryKind,
  formatMiB,
  formatProjectMoveErrorMessage,
  isMoveInRecovery,
} from "./projectMove.logic";
import {
  ProjectMovedOutFolderDialog,
  useNavigateToMovedTarget,
  useNavigateToSourceHistory,
} from "./ProjectMoveBanners";
import { ProjectMoveDialog } from "./ProjectMoveDialog";
import { useProjectMoveStore } from "./projectMoveStore";
import { buildCompletionToastOptions, buildRecoveryToastOptions } from "./projectMoveToasts";
import {
  useProjectMoveCommands,
  useProjectMoveEnvironmentsState,
  useProjectMoveOrigins,
  useProjectMoveStreamState,
} from "./useProjectMoveTargets";

function EnvironmentProjectMoveSubscriber({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const streamResult = useProjectMoveStreamState(environmentId);
  const origins = useProjectMoveOrigins(environmentId);
  const lastStateRef = useRef<unknown>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs stream-reduced move snapshots and events into the shared Zustand store
  useEffect(() => {
    if (!AsyncResult.isSuccess(streamResult)) return;
    if (lastStateRef.current === streamResult.value) return;
    lastStateRef.current = streamResult.value;
    useProjectMoveStore.getState().syncEnvironmentStreamState(environmentId, streamResult.value);
  }, [environmentId, streamResult]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- caches target-side origin mappings (deferred confirmations) for first-open notices
  useEffect(() => {
    if (!origins) return;
    useProjectMoveStore.getState().setOriginsForEnvironment(environmentId, origins);
  }, [environmentId, origins]);

  return null;
}

/**
 * Lightweight subscription-only host mounted in authenticated independent App windows
 * (and inside ProjectMoveHost) so already-open App/Base windows switch to read-only
 * during active moves and show moved-out notices immediately.
 */
export function ProjectMoveSubscriptions() {
  const { environments, readableEnvironmentIds } = useProjectMoveEnvironmentsState();

  const subscribedEnvironmentIds = environments
    .filter(
      (env) =>
        env.connection.phase === "connected" &&
        env.serverConfig?.environment.capabilities.projectMove === true &&
        readableEnvironmentIds.has(env.environmentId),
    )
    .map((env) => env.environmentId);

  return (
    <>
      {subscribedEnvironmentIds.map((environmentId) => (
        <EnvironmentProjectMoveSubscriber key={environmentId} environmentId={environmentId} />
      ))}
    </>
  );
}

export function ProjectMoveHost() {
  const m = useMessages();
  const readMessages = useEffectEvent(() => m);
  const navigate = useNavigate();
  const location = useLocation();
  const routeTarget = useThreadRouteTarget();
  const { primaryEnvironmentId, connectedEnvironmentIds } = useProjectMoveEnvironmentsState();

  const navigateToTarget = useNavigateToMovedTarget();
  const navigateToHistory = useNavigateToSourceHistory();
  const { recheck: runRecheck, exportArchive: runExportArchive } = useProjectMoveCommands();

  const dialogRequest = useProjectMoveStore((state) => state.dialogRequest);
  const closeDialog = useProjectMoveStore((state) => state.closeDialog);
  const reopenNotice = useProjectMoveStore((state) => state.reopenNotice);
  const closeReopenNotice = useProjectMoveStore((state) => state.closeReopenNotice);
  const activeMovesByKey = useProjectMoveStore((state) => state.activeMovesByKey);
  const recentTerminalByKey = useProjectMoveStore((state) => state.recentTerminalByKey);
  const movedOutByKey = useProjectMoveStore((state) => state.movedOutByKey);
  const dismissedRecoveryToastKeys = useProjectMoveStore(
    (state) => state.dismissedRecoveryToastKeys,
  );
  const recoveryToastRevisionByKey = useProjectMoveStore(
    (state) => state.recoveryToastRevisionByKey,
  );
  const initiatedMoveById = useProjectMoveStore((state) => state.initiatedMoveById);

  const connectRoute = isHidden("environments-page")
    ? ("/settings/access" as const)
    : ("/settings/connections" as const);

  const isViewingSourceProject = useEffectEvent(
    (sourceEnvironmentId: EnvironmentId, projectId: ProjectId): boolean => {
      if (
        dialogRequest !== null &&
        dialogRequest.sourceEnvironmentId === sourceEnvironmentId &&
        dialogRequest.projectId === projectId
      ) {
        return true;
      }
      const appMatch = location.pathname.match(/^\/apps\/([^/]+)\/[^/]+/);
      if (appMatch && decodeURIComponent(appMatch[1]!) === projectId) {
        const searchEnv = (location.search as { environmentId?: EnvironmentId } | undefined)
          ?.environmentId;
        const viewedEnv = searchEnv ?? primaryEnvironmentId;
        if (viewedEnv === sourceEnvironmentId) return true;
      }
      if (
        routeTarget?.kind === "server" &&
        routeTarget.threadRef.environmentId === sourceEnvironmentId
      ) {
        const shell = readThreadShell(routeTarget.threadRef);
        if (shell?.projectId === projectId) return true;
      }
      return false;
    },
  );

  const handleRecheck = useEffectEvent(
    async (sourceEnvironmentId: EnvironmentId, move: ProjectMoveStatus) => {
      const messages = readMessages();
      const result = await runRecheck({
        environmentId: sourceEnvironmentId,
        input: { projectId: move.projectId, moveId: move.moveId },
      });
      if (result._tag === "Success" && result.value) {
        useProjectMoveStore.getState().applyStreamEvent(sourceEnvironmentId, {
          kind: "status",
          status: result.value,
        });
        return;
      }
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: messages(msg("Could not check move status")),
            description: formatProjectMoveErrorMessage(
              failure,
              messages,
              messages(msg("Could not reach the other computer right now.")),
            ),
          }),
        );
      }
    },
  );

  const handleExport = useEffectEvent(
    async (sourceEnvironmentId: EnvironmentId, move: ProjectMoveStatus) => {
      const messages = readMessages();
      const result = await runExportArchive({
        environmentId: sourceEnvironmentId,
        input: { projectId: move.projectId },
      });
      if (result._tag === "Success") {
        toastManager.add(
          stackedThreadToast({
            type: "success",
            title: messages(msg("Read-only backup saved")),
            description: messages(
              msg`Saved ${{ size: formatMiB(result.value.sizeBytes) }} to ${{ path: result.value.archivePath }}. ${{ source: move.sourceLabel }} remains read-only.`,
            ),
            data: { hideCopyButton: true, fullDescription: true },
          }),
        );
        return;
      }
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: messages(msg("Could not export original files")),
            description: formatProjectMoveErrorMessage(
              failure,
              messages,
              messages(msg("Try again from the original computer.")),
            ),
          }),
        );
      }
    },
  );

  // Track completed moves and one-shot modal dismissals so notifications and modal closes fire once.
  const handledTerminalIdsRef = useRef(new Set<string>());
  const handledModalDismissalKeysRef = useRef(new Set<string>());
  const recoveryToastByKeyRef = useRef(
    new Map<string, { readonly toastId: string; readonly signature: string }>(),
  );
  const programmaticallyClosedIdsRef = useRef(new Set<string>());

  const handleRecoveryToastClosed = useEffectEvent(
    (toastId: string, scopeKey: string, isTerminal: boolean) => {
      if (programmaticallyClosedIdsRef.current.delete(toastId)) return;
      const entry = recoveryToastByKeyRef.current.get(scopeKey);
      if (entry?.toastId === toastId) {
        recoveryToastByKeyRef.current.delete(scopeKey);
      }
      if (isTerminal) {
        useProjectMoveStore.getState().clearRecentTerminal(scopeKey);
      } else {
        useProjectMoveStore.getState().dismissRecoveryToast(scopeKey);
      }
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives non-blocking completion navigation & toasts and recovery/failure toasts from live move statuses
  useEffect(() => {
    const messages = readMessages();

    const closeMatchingDialog = (
      move: Pick<ProjectMoveStatus, "sourceEnvironmentId" | "projectId">,
    ) => {
      const currentDialog = useProjectMoveStore.getState().dialogRequest;
      if (
        currentDialog !== null &&
        currentDialog.sourceEnvironmentId === move.sourceEnvironmentId &&
        currentDialog.projectId === move.projectId
      ) {
        useProjectMoveStore.getState().closeDialog();
      }
    };

    // 1. Handle newly completed moves (direct land vs background completion toast).
    for (const [scopeKey, terminal] of Object.entries(recentTerminalByKey)) {
      if (terminal.phase !== "completed" || terminal.cancelRequested) continue;
      if (handledTerminalIdsRef.current.has(terminal.moveId)) continue;
      handledTerminalIdsRef.current.add(terminal.moveId);

      const stayedOnProject = isViewingSourceProject(
        terminal.sourceEnvironmentId,
        terminal.projectId,
      );
      closeMatchingDialog(terminal);

      const startedFromHere = terminal.moveId in initiatedMoveById;
      const canOpenTarget =
        terminal.targetProjectId !== null &&
        connectedEnvironmentIds.includes(terminal.targetEnvironmentId);

      const landedProject =
        terminal.targetProjectId !== null
          ? readProject(scopeProjectRef(terminal.targetEnvironmentId, terminal.targetProjectId))
          : null;

      if (stayedOnProject && startedFromHere && canOpenTarget && terminal.targetProjectId) {
        void navigate({
          to: "/apps/$projectId/$appId",
          params: {
            projectId: terminal.targetProjectId,
            appId: BOTTEGA_BASE_APP_ID,
          },
          search:
            terminal.targetEnvironmentId === primaryEnvironmentId
              ? {}
              : { environmentId: terminal.targetEnvironmentId },
        });
        toastManager.add(
          buildCompletionToastOptions({
            move: terminal,
            landedTitle: landedProject?.title,
            includeOpenAction: false,
            m: messages,
          }),
        );
      } else {
        toastManager.add(
          buildCompletionToastOptions({
            move: terminal,
            landedTitle: landedProject?.title,
            includeOpenAction: terminal.targetProjectId !== null,
            onOpenTarget: terminal.targetProjectId
              ? () => navigateToTarget(terminal.targetEnvironmentId, terminal.targetProjectId!)
              : undefined,
            onOpenHistory: () =>
              navigateToHistory(terminal.sourceEnvironmentId, terminal.projectId),
            m: messages,
          }),
        );
      }
      useProjectMoveStore.getState().clearRecentTerminal(scopeKey);
    }

    // 2. Sync genuinely recovery-locked moves and all other terminal outcomes (cancelled, failed, post-cancel committed).
    const desiredRecoveryKeys = new Set<string>();

    const syncRecoveryToast = (scopeKey: string, move: ProjectMoveStatus, isTerminal: boolean) => {
      const kind = classifyRecoveryKind(move);
      if (kind === null) return;
      if (!isTerminal && dismissedRecoveryToastKeys[scopeKey]) return;

      desiredRecoveryKeys.add(scopeKey);
      const revision = recoveryToastRevisionByKey[scopeKey] ?? 0;
      const signature = `${move.moveId}:${kind}:${move.lastErrorCode ?? ""}:${revision}`;
      const existing = recoveryToastByKeyRef.current.get(scopeKey);
      if (existing?.signature === signature) return;

      const options = buildRecoveryToastOptions({
        kind,
        move,
        m: messages,
        onRecheck: () => void handleRecheck(move.sourceEnvironmentId, move),
        onExport: () => void handleExport(move.sourceEnvironmentId, move),
        onOpenConnect: () => void navigate({ to: connectRoute }),
        onOpenTarget: () => {
          if (move.targetProjectId) {
            navigateToTarget(move.targetEnvironmentId, move.targetProjectId);
          }
        },
        onOpenHistory: () => navigateToHistory(move.sourceEnvironmentId, move.projectId),
        onMoveAgain: () => {
          const sourceProject = readProject(
            scopeProjectRef(move.sourceEnvironmentId, move.projectId),
          );
          useProjectMoveStore.getState().clearRecentTerminal(scopeKey);
          useProjectMoveStore.getState().openDialog({
            sourceEnvironmentId: move.sourceEnvironmentId,
            projectId: move.projectId,
            projectTitle: sourceProject?.title ?? move.projectTitle,
            workspaceRoot: sourceProject?.workspaceRoot ?? "",
            initialTargetEnvironmentId: move.targetEnvironmentId,
            initialMode: "confirm",
          });
        },
      });

      if (existing) {
        toastManager.update(existing.toastId, {
          ...options,
          onClose: () => handleRecoveryToastClosed(existing.toastId, scopeKey, isTerminal),
        });
        recoveryToastByKeyRef.current.set(scopeKey, { toastId: existing.toastId, signature });
        return;
      }

      let toastId = "";
      toastId = toastManager.add({
        ...options,
        onClose: () => handleRecoveryToastClosed(toastId, scopeKey, isTerminal),
      });
      recoveryToastByKeyRef.current.set(scopeKey, { toastId, signature });
    };

    const closeMatchingDialogOnce = (
      eventKey: string,
      target: { readonly sourceEnvironmentId: EnvironmentId; readonly projectId: ProjectId },
    ) => {
      if (handledModalDismissalKeysRef.current.has(eventKey)) return;
      handledModalDismissalKeysRef.current.add(eventKey);
      closeMatchingDialog(target);
    };

    for (const [scopeKey, move] of Object.entries(activeMovesByKey)) {
      if (isMoveInRecovery(move)) {
        // Close the progress modal once when recovery starts so the read-only table stays unobstructed.
        closeMatchingDialogOnce(`recovery:${move.moveId}`, move);
        syncRecoveryToast(scopeKey, move, false);
      }
    }

    for (const [scopeKey, terminal] of Object.entries(recentTerminalByKey)) {
      if (terminal.phase === "completed" && !terminal.cancelRequested) continue;
      closeMatchingDialogOnce(`terminal:${terminal.moveId}:${terminal.phase}`, terminal);
      syncRecoveryToast(scopeKey, terminal, true);
    }

    for (const [scopeKey, notice] of Object.entries(movedOutByKey)) {
      const sep = scopeKey.lastIndexOf(":");
      if (sep <= 0) continue;
      const sourceEnvironmentId = scopeKey.slice(0, sep) as EnvironmentId;
      closeMatchingDialogOnce(`movedOut:${notice.moveId}`, {
        sourceEnvironmentId,
        projectId: notice.projectId,
      });
    }

    for (const [scopeKey, entry] of recoveryToastByKeyRef.current.entries()) {
      if (!desiredRecoveryKeys.has(scopeKey)) {
        programmaticallyClosedIdsRef.current.add(entry.toastId);
        recoveryToastByKeyRef.current.delete(scopeKey);
        toastManager.close(entry.toastId);
      }
    }
  }, [
    activeMovesByKey,
    connectedEnvironmentIds,
    connectRoute,
    dismissedRecoveryToastKeys,
    initiatedMoveById,
    movedOutByKey,
    navigate,
    navigateToHistory,
    navigateToTarget,
    primaryEnvironmentId,
    recentTerminalByKey,
    recoveryToastRevisionByKey,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cleans up imperative recovery toasts on host unmount
  useEffect(
    () => () => {
      for (const entry of recoveryToastByKeyRef.current.values()) {
        programmaticallyClosedIdsRef.current.add(entry.toastId);
        toastManager.close(entry.toastId);
      }
      recoveryToastByKeyRef.current.clear();
    },
    [],
  );

  return (
    <>
      <ProjectMoveSubscriptions />

      {dialogRequest !== null ? (
        <DialogWindow key={dialogRequest.id} onWindowClosed={closeDialog}>
          <ProjectMoveDialog request={dialogRequest} onClose={closeDialog} />
        </DialogWindow>
      ) : null}

      {reopenNotice !== null ? (
        <DialogWindow key={`reopen:${reopenNotice.id}`} onWindowClosed={closeReopenNotice}>
          <ProjectMovedOutFolderDialog request={reopenNotice} onClose={closeReopenNotice} />
        </DialogWindow>
      ) : null}
    </>
  );
}

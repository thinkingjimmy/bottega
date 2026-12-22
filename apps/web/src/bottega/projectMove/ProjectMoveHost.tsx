/**
 * [INPUT]: Connected environments with `capabilities.projectMove`, live stream subscriptions, origin lists, router location, and toastManager.
 * [OUTPUT]: ProjectMoveHost mounting per-environment subscriptions, non-blocking completion & recovery toasts, and the move / folder-reopen dialogs.
 * [POS]: Mounted once in `routes/__root.tsx` alongside `ThreadHandoffDialogHost` and Bottega toast coordinators.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationReadScope,
  BOTTEGA_BASE_APP_ID,
  type EnvironmentId,
  type ProjectId,
  type ProjectMoveStatus,
} from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { msg, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { DialogWindow } from "~/components/DialogWindow";
import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import { readProject, readThreadShell } from "~/state/entities";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import { classifyRecoveryKind, formatMiB, isRecoveryLockedPhase } from "./projectMove.logic";
import {
  ProjectMovedOutFolderDialog,
  useNavigateToMovedTarget,
  useNavigateToSourceHistory,
} from "./ProjectMoveBanners";
import { ProjectMoveDialog } from "./ProjectMoveDialog";
import {
  projectMoveExportReadOnlyArchive,
  projectMoveListOrigins,
  projectMoveRecheck,
  projectMoveSubscribe,
} from "./projectMoveRpc";
import { useProjectMoveStore } from "./projectMoveStore";
import { buildCompletionToastOptions, buildRecoveryToastOptions } from "./projectMoveToasts";

function EnvironmentProjectMoveSubscriber({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const streamResult = useAtomValue(projectMoveSubscribe({ environmentId, input: {} }));
  const originsQuery = useEnvironmentQuery(projectMoveListOrigins({ environmentId, input: {} }));
  const lastEventRef = useRef<unknown>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- forwards live WS stream events from this environment into the shared Zustand store
  useEffect(() => {
    if (!AsyncResult.isSuccess(streamResult)) return;
    if (lastEventRef.current === streamResult.value) return;
    lastEventRef.current = streamResult.value;
    useProjectMoveStore.getState().applyStreamEvent(environmentId, streamResult.value);
  }, [environmentId, streamResult]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- caches target-side origin mappings (deferred confirmations) for first-open notices
  useEffect(() => {
    if (!originsQuery.data) return;
    useProjectMoveStore
      .getState()
      .setOriginsForEnvironment(environmentId, originsQuery.data.origins);
  }, [environmentId, originsQuery.data]);

  return null;
}

export function ProjectMoveHost() {
  const m = useMessages();
  const readMessages = useEffectEvent(() => m);
  const navigate = useNavigate();
  const location = useLocation();
  const routeTarget = useThreadRouteTarget();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const readableEnvironmentIds = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);

  const navigateToTarget = useNavigateToMovedTarget();
  const navigateToHistory = useNavigateToSourceHistory();
  const runRecheck = useAtomCommand(projectMoveRecheck, { reportFailure: false });
  const runExportArchive = useAtomCommand(projectMoveExportReadOnlyArchive, {
    reportFailure: false,
  });

  const dialogRequest = useProjectMoveStore((state) => state.dialogRequest);
  const closeDialog = useProjectMoveStore((state) => state.closeDialog);
  const reopenNotice = useProjectMoveStore((state) => state.reopenNotice);
  const closeReopenNotice = useProjectMoveStore((state) => state.closeReopenNotice);
  const activeMovesByKey = useProjectMoveStore((state) => state.activeMovesByKey);
  const recentTerminalByKey = useProjectMoveStore((state) => state.recentTerminalByKey);
  const dismissedRecoveryToastKeys = useProjectMoveStore(
    (state) => state.dismissedRecoveryToastKeys,
  );
  const recoveryToastRevisionByKey = useProjectMoveStore(
    (state) => state.recoveryToastRevisionByKey,
  );
  const initiatedMoveById = useProjectMoveStore((state) => state.initiatedMoveById);

  const subscribedEnvironmentIds = environments
    .filter(
      (env) =>
        env.connection.phase === "connected" &&
        env.serverConfig?.environment.capabilities.projectMove === true &&
        readableEnvironmentIds.has(env.environmentId),
    )
    .map((env) => env.environmentId);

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
            title: readMessages()(msg("Could not check move status")),
            description:
              failure instanceof Error
                ? failure.message
                : readMessages()(msg("Could not reach the other computer right now.")),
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
            description:
              failure instanceof Error
                ? failure.message
                : messages(msg("Try again from the original computer.")),
          }),
        );
      }
    },
  );

  // Track completed moves we already surfaced so completion notifications fire exactly once.
  const handledTerminalIdsRef = useRef(new Set<string>());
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives non-blocking completion navigation & toasts (Scene 04) and recovery toasts (Scene 08) from live move statuses
  useEffect(() => {
    const messages = readMessages();

    // 1. Handle newly completed moves (Scene 04 direct land vs background completion toast).
    for (const [scopeKey, terminal] of Object.entries(recentTerminalByKey)) {
      if (terminal.phase !== "completed" || terminal.cancelRequested) continue;
      if (handledTerminalIdsRef.current.has(terminal.moveId)) continue;
      handledTerminalIdsRef.current.add(terminal.moveId);

      // Close progress dialog without a blocking completion modal.
      if (
        dialogRequest !== null &&
        dialogRequest.sourceEnvironmentId === terminal.sourceEnvironmentId &&
        dialogRequest.projectId === terminal.projectId
      ) {
        useProjectMoveStore.getState().closeDialog();
      }

      const stayedOnProject = isViewingSourceProject(
        terminal.sourceEnvironmentId,
        terminal.projectId,
      );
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

    // 2. Sync active recovery-locked moves and post-cancel terminal recovery outcomes (Scene 08).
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

    for (const [scopeKey, move] of Object.entries(activeMovesByKey)) {
      if (isRecoveryLockedPhase(move.phase)) {
        syncRecoveryToast(scopeKey, move, false);
      }
    }

    for (const [scopeKey, terminal] of Object.entries(recentTerminalByKey)) {
      if (
        terminal.phase === "cancelled" ||
        (terminal.phase === "completed" && terminal.cancelRequested) ||
        (terminal.phase === "failed" && classifyRecoveryKind(terminal) === "revoked")
      ) {
        syncRecoveryToast(scopeKey, terminal, true);
      }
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
    dialogRequest,
    dismissedRecoveryToastKeys,
    initiatedMoveById,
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
      {subscribedEnvironmentIds.map((environmentId) => (
        <EnvironmentProjectMoveSubscriber key={environmentId} environmentId={environmentId} />
      ))}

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

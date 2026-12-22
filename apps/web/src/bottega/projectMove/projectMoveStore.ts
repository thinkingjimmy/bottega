/**
 * [INPUT]: Stream-reduced per-environment project move state, local command status updates, origin mappings, proposal ownership tracking, and dialog/toast state.
 * [OUTPUT]: Shared Zustand store and React selector hooks for active moves, moved-out archives, target deferred confirmations, delayed proposal correlation, and dialogs.
 * [POS]: Single client-side state store shared across Sidebar, TopTabBar, ProjectSettingsPanel, ChatView, AppPage, AppFrame, and ProjectMoveHost.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  IsoDateTime,
  PROJECT_MOVE_CHUNK_BYTES,
  type EnvironmentId,
  type MovedOutProjectNotice,
  type ProjectId,
  type ProjectMoveId,
  type ProjectMoveOriginMapping,
  type ProjectMoveStatus,
  type ProjectMoveStreamEvent,
  type ThreadId,
  type TurnItemId,
} from "@t3tools/contracts";
import { create } from "zustand";

import {
  isActiveMovePhase,
  projectMoveScopeKey,
  type ClassifiedPreflightStep2,
  type ReducedEnvironmentProjectMoveState,
} from "./projectMove.logic";

const DISMISSED_DEFERRED_STORAGE_KEY = "bottega.projectMove.dismissedDeferred";

function readDismissedDeferredKeys(): Record<string, true> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DISMISSED_DEFERRED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, true> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) result[key] = true;
    }
    return result;
  } catch {
    return {};
  }
}

function writeDismissedDeferredKeys(keys: Record<string, true>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DISMISSED_DEFERRED_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export interface ProjectMoveDialogProposalRef {
  readonly threadId: ThreadId;
  readonly turnItemId: TurnItemId;
}

export interface ProjectMoveDialogStep2Initial {
  readonly targetEnvironmentId: EnvironmentId;
  readonly info: ClassifiedPreflightStep2;
}

export interface ProjectMoveDialogRequest {
  readonly id: number;
  readonly sourceEnvironmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly workspaceRoot: string;
  readonly initialTargetEnvironmentId?: EnvironmentId | undefined;
  readonly initialMode?: "confirm" | "progress" | undefined;
  readonly proposal?: ProjectMoveDialogProposalRef | undefined;
  readonly initialStep2?: ProjectMoveDialogStep2Initial | undefined;
}

export interface ProjectMovedOutFolderRequest {
  readonly id: number;
  readonly sourceEnvironmentId: EnvironmentId;
  readonly sourceLabel: string;
  readonly notice: MovedOutProjectNotice;
}

export interface InitiatedMoveTracking {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly sourceLabel: string;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetLabel: string;
  readonly recordedAtSnapshotToken: number;
  readonly startedAt: number;
}

export interface PendingProposalOwnership {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly turnItemId: TurnItemId;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetLabel: string;
  readonly projectTitle: string;
  readonly sourceLabel: string;
}

export interface ProjectMoveStoreState {
  readonly activeMovesByKey: Record<string, ProjectMoveStatus>;
  readonly recentTerminalByKey: Record<string, ProjectMoveStatus>;
  readonly acknowledgedTerminalMoveIds: Record<string, true>;
  readonly movedOutByKey: Record<string, MovedOutProjectNotice>;
  readonly originsByTargetKey: Record<string, ProjectMoveOriginMapping>;
  readonly dismissedDeferredKeys: Record<string, true>;
  readonly dismissedRecoveryToastKeys: Record<string, true>;
  readonly recoveryToastRevisionByKey: Record<string, number>;
  readonly initiatedMoveById: Record<string, InitiatedMoveTracking>;
  readonly pendingProposalByKey: Record<string, PendingProposalOwnership>;
  readonly snapshotTokenByEnv: Record<string, number>;
  readonly dialogRequest: ProjectMoveDialogRequest | null;
  readonly reopenNotice: ProjectMovedOutFolderRequest | null;
  readonly nextRequestId: number;

  syncEnvironmentStreamState: (
    environmentId: EnvironmentId,
    reduced: ReducedEnvironmentProjectMoveState,
  ) => void;
  applyStreamEvent: (environmentId: EnvironmentId, event: ProjectMoveStreamEvent) => void;
  setOriginsForEnvironment: (
    environmentId: EnvironmentId,
    origins: ReadonlyArray<ProjectMoveOriginMapping>,
  ) => void;
  recordInitiatedMove: (input: {
    readonly moveId: ProjectMoveId;
    readonly sourceEnvironmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly projectTitle: string;
    readonly sourceLabel: string;
    readonly targetEnvironmentId: EnvironmentId;
    readonly targetLabel: string;
  }) => void;
  recordPendingProposal: (input: PendingProposalOwnership) => void;
  clearPendingProposal: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
    turnItemId?: TurnItemId,
  ) => void;
  correlateProposalMove: (input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly turnItemId: TurnItemId;
    readonly moveId: ProjectMoveId;
    readonly targetEnvironmentId: EnvironmentId;
    readonly targetLabel: string;
    readonly projectTitle: string;
    readonly sourceLabel: string;
  }) => void;
  openDialog: (input: Omit<ProjectMoveDialogRequest, "id">) => void;
  closeDialog: () => void;
  openReopenNotice: (input: Omit<ProjectMovedOutFolderRequest, "id">) => void;
  closeReopenNotice: () => void;
  dismissRecoveryToast: (scopeKey: string) => void;
  reopenRecoveryToast: (scopeKey: string) => void;
  clearRecentTerminal: (scopeKey: string) => void;
  dismissDeferredNotice: (environmentId: EnvironmentId, projectId: ProjectId) => void;
}

function synthesizeCompletedFromNotice(
  notice: MovedOutProjectNotice,
  initiated: InitiatedMoveTracking,
): ProjectMoveStatus {
  return {
    moveId: notice.moveId,
    projectId: notice.projectId,
    projectTitle: initiated.projectTitle,
    sourceEnvironmentId: initiated.sourceEnvironmentId,
    sourceLabel: initiated.sourceLabel,
    targetEnvironmentId: notice.targetEnvironmentId,
    targetLabel: notice.targetLabel,
    phase: "completed",
    cancelRequested: false,
    stripGit: false,
    totalBytes: 0,
    chunkSize: PROJECT_MOVE_CHUNK_BYTES,
    uploadedChunks: 0,
    totalChunks: 0,
    targetProjectId: notice.targetProjectId,
    lastError: null,
    createdAt: notice.movedAt,
    updatedAt: notice.movedAt,
  };
}

function synthesizeEndedAfterReconnect(
  moveId: ProjectMoveId,
  initiated: InitiatedMoveTracking,
): ProjectMoveStatus {
  const nowIso = IsoDateTime.make(new Date().toISOString());
  return {
    moveId,
    projectId: initiated.projectId,
    projectTitle: initiated.projectTitle,
    sourceEnvironmentId: initiated.sourceEnvironmentId,
    sourceLabel: initiated.sourceLabel,
    targetEnvironmentId: initiated.targetEnvironmentId,
    targetLabel: initiated.targetLabel,
    phase: "failed",
    cancelRequested: false,
    stripGit: false,
    totalBytes: 0,
    chunkSize: PROJECT_MOVE_CHUNK_BYTES,
    uploadedChunks: 0,
    totalChunks: 0,
    targetProjectId: null,
    lastError: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function correlatePendingIntoInitiated(input: {
  readonly scopeKey: string;
  readonly status: ProjectMoveStatus;
  readonly snapshotToken: number;
  readonly pendingProposalByKey: Record<string, PendingProposalOwnership>;
  readonly initiatedMoveById: Record<string, InitiatedMoveTracking>;
}): void {
  const pending = input.pendingProposalByKey[input.scopeKey];
  if (
    pending !== undefined &&
    pending.targetEnvironmentId === input.status.targetEnvironmentId &&
    !(input.status.moveId in input.initiatedMoveById)
  ) {
    input.initiatedMoveById[input.status.moveId] = {
      sourceEnvironmentId: input.status.sourceEnvironmentId,
      projectId: input.status.projectId,
      projectTitle: input.status.projectTitle,
      sourceLabel: input.status.sourceLabel,
      targetEnvironmentId: input.status.targetEnvironmentId,
      targetLabel: input.status.targetLabel,
      recordedAtSnapshotToken: input.snapshotToken,
      startedAt: Date.now(),
    };
    delete input.pendingProposalByKey[input.scopeKey];
  }
}

export const useProjectMoveStore = create<ProjectMoveStoreState>((set) => ({
  activeMovesByKey: {},
  recentTerminalByKey: {},
  acknowledgedTerminalMoveIds: {},
  movedOutByKey: {},
  originsByTargetKey: {},
  dismissedDeferredKeys: readDismissedDeferredKeys(),
  dismissedRecoveryToastKeys: {},
  recoveryToastRevisionByKey: {},
  initiatedMoveById: {},
  pendingProposalByKey: {},
  snapshotTokenByEnv: {},
  dialogRequest: null,
  reopenNotice: null,
  nextRequestId: 1,

  syncEnvironmentStreamState: (environmentId, reduced) =>
    set((state) => {
      const prefix = `${environmentId}:`;
      const nextActive = { ...state.activeMovesByKey };
      const nextMovedOut = { ...state.movedOutByKey };
      const nextRecent = { ...state.recentTerminalByKey };
      const nextDismissedRecovery = { ...state.dismissedRecoveryToastKeys };
      const nextInitiated = { ...state.initiatedMoveById };
      const nextPending = { ...state.pendingProposalByKey };
      const nextSnapshotTokenByEnv = {
        ...state.snapshotTokenByEnv,
        [environmentId]: reduced.snapshotToken,
      };

      for (const key of Object.keys(nextActive)) {
        if (key.startsWith(prefix)) delete nextActive[key];
      }
      for (const move of Object.values(reduced.activeMovesByProject)) {
        if (!isActiveMovePhase(move.phase)) continue;
        const key = projectMoveScopeKey(environmentId, move.projectId);
        const previousPhase = state.activeMovesByKey[key]?.phase;
        nextActive[key] = move;
        delete nextRecent[key];
        if (previousPhase !== move.phase) {
          delete nextDismissedRecovery[key];
        }
        correlatePendingIntoInitiated({
          scopeKey: key,
          status: move,
          snapshotToken: reduced.snapshotToken,
          pendingProposalByKey: nextPending,
          initiatedMoveById: nextInitiated,
        });
      }

      for (const key of Object.keys(nextMovedOut)) {
        if (key.startsWith(prefix)) delete nextMovedOut[key];
      }
      for (const notice of Object.values(reduced.movedOutByProject)) {
        const key = projectMoveScopeKey(environmentId, notice.projectId);
        nextMovedOut[key] = notice;
        delete nextActive[key];
      }

      for (const terminal of Object.values(reduced.terminalByMoveId)) {
        if (terminal.moveId in state.acknowledgedTerminalMoveIds) continue;
        const key = projectMoveScopeKey(environmentId, terminal.projectId);
        if (key in nextActive) continue;
        correlatePendingIntoInitiated({
          scopeKey: key,
          status: terminal,
          snapshotToken: reduced.snapshotToken,
          pendingProposalByKey: nextPending,
          initiatedMoveById: nextInitiated,
        });
        nextRecent[key] = terminal;
        delete nextDismissedRecovery[key];
      }

      // Reconcile any move initiated from this client that finished while disconnected
      // (so only the reconnect `snapshot` arrived without the live terminal `status` event).
      for (const [moveId, initiated] of Object.entries(nextInitiated)) {
        if (initiated.sourceEnvironmentId !== environmentId) continue;
        if (moveId in state.acknowledgedTerminalMoveIds) continue;
        const scopeKey = projectMoveScopeKey(environmentId, initiated.projectId);
        if (nextActive[scopeKey]?.moveId === moveId) continue;
        if (nextRecent[scopeKey]?.moveId === moveId) continue;

        const movedOut = nextMovedOut[scopeKey];
        if (movedOut !== undefined && movedOut.moveId === moveId) {
          nextRecent[scopeKey] = synthesizeCompletedFromNotice(movedOut, initiated);
          delete nextDismissedRecovery[scopeKey];
          continue;
        }
        if (
          reduced.snapshotToken > 0 &&
          reduced.snapshotToken !== initiated.recordedAtSnapshotToken
        ) {
          nextRecent[scopeKey] = synthesizeEndedAfterReconnect(moveId as ProjectMoveId, initiated);
          delete nextDismissedRecovery[scopeKey];
        }
      }

      return {
        activeMovesByKey: nextActive,
        movedOutByKey: nextMovedOut,
        recentTerminalByKey: nextRecent,
        dismissedRecoveryToastKeys: nextDismissedRecovery,
        initiatedMoveById: nextInitiated,
        pendingProposalByKey: nextPending,
        snapshotTokenByEnv: nextSnapshotTokenByEnv,
      };
    }),

  applyStreamEvent: (environmentId, event) =>
    set((state) => {
      const currentSnapshotToken = state.snapshotTokenByEnv[environmentId] ?? 0;

      if (event.kind === "snapshot") {
        const nextToken = currentSnapshotToken + 1;
        const nextActive = { ...state.activeMovesByKey };
        const prefix = `${environmentId}:`;
        for (const key of Object.keys(nextActive)) {
          if (key.startsWith(prefix)) delete nextActive[key];
        }
        const nextInitiated = { ...state.initiatedMoveById };
        const nextPending = { ...state.pendingProposalByKey };
        for (const move of event.moves) {
          const key = projectMoveScopeKey(environmentId, move.projectId);
          if (isActiveMovePhase(move.phase)) {
            nextActive[key] = move;
            correlatePendingIntoInitiated({
              scopeKey: key,
              status: move,
              snapshotToken: nextToken,
              pendingProposalByKey: nextPending,
              initiatedMoveById: nextInitiated,
            });
          }
        }

        const nextMovedOut = { ...state.movedOutByKey };
        for (const key of Object.keys(nextMovedOut)) {
          if (key.startsWith(prefix)) delete nextMovedOut[key];
        }
        for (const notice of event.movedOut) {
          nextMovedOut[projectMoveScopeKey(environmentId, notice.projectId)] = notice;
        }

        const nextRecent = { ...state.recentTerminalByKey };
        for (const [moveId, initiated] of Object.entries(nextInitiated)) {
          if (initiated.sourceEnvironmentId !== environmentId) continue;
          if (moveId in state.acknowledgedTerminalMoveIds) continue;
          const scopeKey = projectMoveScopeKey(environmentId, initiated.projectId);
          if (nextActive[scopeKey]?.moveId === moveId) continue;
          if (nextRecent[scopeKey]?.moveId === moveId) continue;
          const movedOut = nextMovedOut[scopeKey];
          if (movedOut !== undefined && movedOut.moveId === moveId) {
            nextRecent[scopeKey] = synthesizeCompletedFromNotice(movedOut, initiated);
          } else if (nextToken !== initiated.recordedAtSnapshotToken) {
            nextRecent[scopeKey] = synthesizeEndedAfterReconnect(
              moveId as ProjectMoveId,
              initiated,
            );
          }
        }

        return {
          activeMovesByKey: nextActive,
          movedOutByKey: nextMovedOut,
          recentTerminalByKey: nextRecent,
          initiatedMoveById: nextInitiated,
          pendingProposalByKey: nextPending,
          snapshotTokenByEnv: {
            ...state.snapshotTokenByEnv,
            [environmentId]: nextToken,
          },
        };
      }

      if (event.kind === "status") {
        const { status } = event;
        const key = projectMoveScopeKey(environmentId, status.projectId);
        const nextActive = { ...state.activeMovesByKey };
        const nextRecent = { ...state.recentTerminalByKey };
        const nextDismissedRecovery = { ...state.dismissedRecoveryToastKeys };
        const nextInitiated = { ...state.initiatedMoveById };
        const nextPending = { ...state.pendingProposalByKey };

        correlatePendingIntoInitiated({
          scopeKey: key,
          status,
          snapshotToken: currentSnapshotToken,
          pendingProposalByKey: nextPending,
          initiatedMoveById: nextInitiated,
        });

        if (isActiveMovePhase(status.phase)) {
          const previousPhase = state.activeMovesByKey[key]?.phase;
          nextActive[key] = status;
          delete nextRecent[key];
          if (previousPhase !== status.phase) {
            delete nextDismissedRecovery[key];
          }
        } else {
          delete nextActive[key];
          if (!(status.moveId in state.acknowledgedTerminalMoveIds)) {
            nextRecent[key] = status;
            delete nextDismissedRecovery[key];
          }
        }

        return {
          activeMovesByKey: nextActive,
          recentTerminalByKey: nextRecent,
          dismissedRecoveryToastKeys: nextDismissedRecovery,
          initiatedMoveById: nextInitiated,
          pendingProposalByKey: nextPending,
        };
      }

      // event.kind === "moved_out"
      const { notice } = event;
      const key = projectMoveScopeKey(environmentId, notice.projectId);
      const nextActive = { ...state.activeMovesByKey };
      delete nextActive[key];
      return {
        activeMovesByKey: nextActive,
        movedOutByKey: {
          ...state.movedOutByKey,
          [key]: notice,
        },
      };
    }),

  setOriginsForEnvironment: (environmentId, origins) =>
    set((state) => {
      const next = { ...state.originsByTargetKey };
      const prefix = `${environmentId}:`;
      for (const key of Object.keys(next)) {
        if (key.startsWith(prefix)) delete next[key];
      }
      for (const origin of origins) {
        next[projectMoveScopeKey(environmentId, origin.projectId)] = origin;
      }
      return { originsByTargetKey: next };
    }),

  recordInitiatedMove: (input) =>
    set((state) => ({
      initiatedMoveById: {
        ...state.initiatedMoveById,
        [input.moveId]: {
          sourceEnvironmentId: input.sourceEnvironmentId,
          projectId: input.projectId,
          projectTitle: input.projectTitle,
          sourceLabel: input.sourceLabel,
          targetEnvironmentId: input.targetEnvironmentId,
          targetLabel: input.targetLabel,
          recordedAtSnapshotToken: state.snapshotTokenByEnv[input.sourceEnvironmentId] ?? 0,
          startedAt: Date.now(),
        },
      },
    })),

  recordPendingProposal: (input) =>
    set((state) => ({
      pendingProposalByKey: {
        ...state.pendingProposalByKey,
        [projectMoveScopeKey(input.sourceEnvironmentId, input.projectId)]: input,
      },
    })),

  clearPendingProposal: (environmentId, projectId, turnItemId) =>
    set((state) => {
      const key = projectMoveScopeKey(environmentId, projectId);
      const existing = state.pendingProposalByKey[key];
      if (!existing) return state;
      if (turnItemId !== undefined && existing.turnItemId !== turnItemId) return state;
      const next = { ...state.pendingProposalByKey };
      delete next[key];
      return { pendingProposalByKey: next };
    }),

  correlateProposalMove: (input) =>
    set((state) => {
      const key = projectMoveScopeKey(input.environmentId, input.projectId);
      const pending = state.pendingProposalByKey[key];
      if (!pending || pending.turnItemId !== input.turnItemId) return state;
      const nextPending = { ...state.pendingProposalByKey };
      delete nextPending[key];
      return {
        pendingProposalByKey: nextPending,
        initiatedMoveById: {
          ...state.initiatedMoveById,
          [input.moveId]: {
            sourceEnvironmentId: input.environmentId,
            projectId: input.projectId,
            projectTitle: input.projectTitle,
            sourceLabel: input.sourceLabel,
            targetEnvironmentId: input.targetEnvironmentId,
            targetLabel: input.targetLabel,
            recordedAtSnapshotToken: state.snapshotTokenByEnv[input.environmentId] ?? 0,
            startedAt: Date.now(),
          },
        },
      };
    }),

  openDialog: (input) =>
    set((state) => ({
      dialogRequest: {
        ...input,
        id: state.nextRequestId,
      },
      nextRequestId: state.nextRequestId + 1,
    })),

  closeDialog: () => set({ dialogRequest: null }),

  openReopenNotice: (input) =>
    set((state) => ({
      reopenNotice: {
        ...input,
        id: state.nextRequestId,
      },
      nextRequestId: state.nextRequestId + 1,
    })),

  closeReopenNotice: () => set({ reopenNotice: null }),

  dismissRecoveryToast: (scopeKey) =>
    set((state) => ({
      dismissedRecoveryToastKeys: {
        ...state.dismissedRecoveryToastKeys,
        [scopeKey]: true,
      },
    })),

  reopenRecoveryToast: (scopeKey) =>
    set((state) => {
      const nextDismissed = { ...state.dismissedRecoveryToastKeys };
      delete nextDismissed[scopeKey];
      return {
        dismissedRecoveryToastKeys: nextDismissed,
        recoveryToastRevisionByKey: {
          ...state.recoveryToastRevisionByKey,
          [scopeKey]: (state.recoveryToastRevisionByKey[scopeKey] ?? 0) + 1,
        },
      };
    }),

  clearRecentTerminal: (scopeKey) =>
    set((state) => {
      const existing = state.recentTerminalByKey[scopeKey];
      if (!existing) return state;
      const nextRecent = { ...state.recentTerminalByKey };
      delete nextRecent[scopeKey];
      return {
        recentTerminalByKey: nextRecent,
        acknowledgedTerminalMoveIds: {
          ...state.acknowledgedTerminalMoveIds,
          [existing.moveId]: true as const,
        },
      };
    }),

  dismissDeferredNotice: (environmentId, projectId) =>
    set((state) => {
      const key = projectMoveScopeKey(environmentId, projectId);
      const next = {
        ...state.dismissedDeferredKeys,
        [key]: true as const,
      };
      writeDismissedDeferredKeys(next);
      return { dismissedDeferredKeys: next };
    }),
}));

export function openProjectMoveDialog(input: Omit<ProjectMoveDialogRequest, "id">): void {
  useProjectMoveStore.getState().openDialog(input);
}

export function openProjectMovedOutFolderDialog(
  input: Omit<ProjectMovedOutFolderRequest, "id">,
): void {
  useProjectMoveStore.getState().openReopenNotice(input);
}

export function useProjectMoveStatus(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): ProjectMoveStatus | null {
  return useProjectMoveStore((state) =>
    environmentId && projectId
      ? (state.activeMovesByKey[projectMoveScopeKey(environmentId, projectId)] ?? null)
      : null,
  );
}

export function useProjectMovedOutNotice(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): MovedOutProjectNotice | null {
  return useProjectMoveStore((state) =>
    environmentId && projectId
      ? (state.movedOutByKey[projectMoveScopeKey(environmentId, projectId)] ?? null)
      : null,
  );
}

export function useProjectMoveOrigin(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): ProjectMoveOriginMapping | null {
  return useProjectMoveStore((state) =>
    environmentId && projectId
      ? (state.originsByTargetKey[projectMoveScopeKey(environmentId, projectId)] ?? null)
      : null,
  );
}

export function useIsProjectWriteLockedByMove(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): boolean {
  return useProjectMoveStore((state) => {
    if (!environmentId || !projectId) return false;
    const key = projectMoveScopeKey(environmentId, projectId);
    return key in state.activeMovesByKey || key in state.movedOutByKey;
  });
}

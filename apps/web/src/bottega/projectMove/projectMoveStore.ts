/**
 * [INPUT]: Live project move stream events, origin mappings, dialog open requests, and recovery toast dismissal state.
 * [OUTPUT]: Shared Zustand store and React selector hooks for active moves, moved-out archives, target deferred confirmations, and dialogs.
 * [POS]: Single client-side state store shared across Sidebar, TopTabBar, ProjectSettingsPanel, ChatView, AppPage, AppFrame, and ProjectMoveHost.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentId,
  MovedOutProjectNotice,
  ProjectId,
  ProjectMoveId,
  ProjectMoveOriginMapping,
  ProjectMoveStatus,
  ProjectMoveStreamEvent,
} from "@t3tools/contracts";
import { create } from "zustand";

import {
  isActiveMovePhase,
  projectMoveScopeKey,
  projectMoveWorkspaceKey,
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

export interface ProjectMoveDialogRequest {
  readonly id: number;
  readonly sourceEnvironmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly workspaceRoot: string;
  readonly initialTargetEnvironmentId?: EnvironmentId | undefined;
  readonly initialMode?: "confirm" | "progress" | undefined;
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
  readonly startedAt: number;
}

export interface ProjectMoveStoreState {
  readonly activeMovesByKey: Record<string, ProjectMoveStatus>;
  readonly recentTerminalByKey: Record<string, ProjectMoveStatus>;
  readonly movedOutByKey: Record<string, MovedOutProjectNotice>;
  readonly movedOutByRootKey: Record<string, MovedOutProjectNotice>;
  readonly originsByTargetKey: Record<string, ProjectMoveOriginMapping>;
  readonly dismissedDeferredKeys: Record<string, true>;
  readonly dismissedRecoveryToastKeys: Record<string, true>;
  readonly recoveryToastRevisionByKey: Record<string, number>;
  readonly initiatedMoveById: Record<string, InitiatedMoveTracking>;
  readonly dialogRequest: ProjectMoveDialogRequest | null;
  readonly reopenNotice: ProjectMovedOutFolderRequest | null;
  readonly nextRequestId: number;

  applyStreamEvent: (environmentId: EnvironmentId, event: ProjectMoveStreamEvent) => void;
  setOriginsForEnvironment: (
    environmentId: EnvironmentId,
    origins: ReadonlyArray<ProjectMoveOriginMapping>,
  ) => void;
  recordInitiatedMove: (
    moveId: ProjectMoveId,
    sourceEnvironmentId: EnvironmentId,
    projectId: ProjectId,
  ) => void;
  openDialog: (input: Omit<ProjectMoveDialogRequest, "id">) => void;
  closeDialog: () => void;
  openReopenNotice: (input: Omit<ProjectMovedOutFolderRequest, "id">) => void;
  closeReopenNotice: () => void;
  dismissRecoveryToast: (scopeKey: string) => void;
  reopenRecoveryToast: (scopeKey: string) => void;
  clearRecentTerminal: (scopeKey: string) => void;
  dismissDeferredNotice: (environmentId: EnvironmentId, projectId: ProjectId) => void;
  resetForTests: () => void;
}

const initialState = () => ({
  activeMovesByKey: {} as Record<string, ProjectMoveStatus>,
  recentTerminalByKey: {} as Record<string, ProjectMoveStatus>,
  movedOutByKey: {} as Record<string, MovedOutProjectNotice>,
  movedOutByRootKey: {} as Record<string, MovedOutProjectNotice>,
  originsByTargetKey: {} as Record<string, ProjectMoveOriginMapping>,
  dismissedDeferredKeys: readDismissedDeferredKeys(),
  dismissedRecoveryToastKeys: {} as Record<string, true>,
  recoveryToastRevisionByKey: {} as Record<string, number>,
  initiatedMoveById: {} as Record<string, InitiatedMoveTracking>,
  dialogRequest: null as ProjectMoveDialogRequest | null,
  reopenNotice: null as ProjectMovedOutFolderRequest | null,
  nextRequestId: 1,
});

export const useProjectMoveStore = create<ProjectMoveStoreState>((set) => ({
  ...initialState(),

  applyStreamEvent: (environmentId, event) =>
    set((state) => {
      if (event.kind === "snapshot") {
        const nextActive = { ...state.activeMovesByKey };
        const prefix = `${environmentId}:`;
        for (const key of Object.keys(nextActive)) {
          if (key.startsWith(prefix)) delete nextActive[key];
        }
        for (const move of event.moves) {
          const key = projectMoveScopeKey(environmentId, move.projectId);
          if (isActiveMovePhase(move.phase)) {
            nextActive[key] = move;
          }
        }

        const nextMovedOut = { ...state.movedOutByKey };
        const nextMovedOutByRoot = { ...state.movedOutByRootKey };
        for (const key of Object.keys(nextMovedOut)) {
          if (key.startsWith(prefix)) delete nextMovedOut[key];
        }
        for (const key of Object.keys(nextMovedOutByRoot)) {
          if (key.startsWith(prefix)) delete nextMovedOutByRoot[key];
        }
        for (const notice of event.movedOut) {
          nextMovedOut[projectMoveScopeKey(environmentId, notice.projectId)] = notice;
          nextMovedOutByRoot[projectMoveWorkspaceKey(environmentId, notice.workspaceRoot)] = notice;
        }

        return {
          activeMovesByKey: nextActive,
          movedOutByKey: nextMovedOut,
          movedOutByRootKey: nextMovedOutByRoot,
        };
      }

      if (event.kind === "status") {
        const { status } = event;
        const key = projectMoveScopeKey(environmentId, status.projectId);
        const nextActive = { ...state.activeMovesByKey };
        const nextRecent = { ...state.recentTerminalByKey };
        const nextDismissedRecovery = { ...state.dismissedRecoveryToastKeys };

        if (isActiveMovePhase(status.phase)) {
          const previousPhase = state.activeMovesByKey[key]?.phase;
          nextActive[key] = status;
          delete nextRecent[key];
          if (previousPhase !== status.phase) {
            delete nextDismissedRecovery[key];
          }
        } else {
          delete nextActive[key];
          nextRecent[key] = status;
          delete nextDismissedRecovery[key];
        }

        return {
          activeMovesByKey: nextActive,
          recentTerminalByKey: nextRecent,
          dismissedRecoveryToastKeys: nextDismissedRecovery,
        };
      }

      // event.kind === "moved_out"
      const { notice } = event;
      const key = projectMoveScopeKey(environmentId, notice.projectId);
      const rootKey = projectMoveWorkspaceKey(environmentId, notice.workspaceRoot);
      const nextActive = { ...state.activeMovesByKey };
      delete nextActive[key];
      return {
        activeMovesByKey: nextActive,
        movedOutByKey: {
          ...state.movedOutByKey,
          [key]: notice,
        },
        movedOutByRootKey: {
          ...state.movedOutByRootKey,
          [rootKey]: notice,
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

  recordInitiatedMove: (moveId, sourceEnvironmentId, projectId) =>
    set((state) => ({
      initiatedMoveById: {
        ...state.initiatedMoveById,
        [moveId]: {
          sourceEnvironmentId,
          projectId,
          startedAt: Date.now(),
        },
      },
    })),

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
      if (!(scopeKey in state.recentTerminalByKey)) return state;
      const next = { ...state.recentTerminalByKey };
      delete next[scopeKey];
      return { recentTerminalByKey: next };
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

  resetForTests: () =>
    set({
      activeMovesByKey: {},
      recentTerminalByKey: {},
      movedOutByKey: {},
      movedOutByRootKey: {},
      originsByTargetKey: {},
      dismissedDeferredKeys: {},
      dismissedRecoveryToastKeys: {},
      recoveryToastRevisionByKey: {},
      initiatedMoveById: {},
      dialogRequest: null,
      reopenNotice: null,
      nextRequestId: 1,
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

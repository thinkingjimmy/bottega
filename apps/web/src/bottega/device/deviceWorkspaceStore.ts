/**
 * [INPUT]: Scoped thread keys, device surface IDs, and device identity tuples.
 * [OUTPUT]: useDeviceWorkspaceStore — tracks companion devices attached to a multi-device workspace tab.
 * [POS]: Shared between BottegaDeviceWorkspace and device tab close interception.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { create } from "zustand";

export interface WorkspaceDeviceRef {
  readonly hostId: string;
  readonly deviceId: string;
}

export function deviceWorkspaceSurfaceKey(threadRef: ScopedThreadRef, surfaceId: string): string {
  return `${scopedThreadKey(threadRef)}\u0000${surfaceId}`;
}

export function workspaceDeviceKey(device: WorkspaceDeviceRef): string {
  return `${device.hostId}\u0000${device.deviceId}`;
}

export function isDeviceHostedAsCompanion(
  threadRef: ScopedThreadRef,
  device: WorkspaceDeviceRef,
): boolean {
  const prefix = `${scopedThreadKey(threadRef)}\u0000`;
  const targetKey = workspaceDeviceKey(device);
  const map = useDeviceWorkspaceStore.getState().companionsBySurfaceKey;
  for (const [surfaceKey, companions] of Object.entries(map)) {
    if (!surfaceKey.startsWith(prefix)) continue;
    if (companions.some((entry) => workspaceDeviceKey(entry) === targetKey)) return true;
  }
  return false;
}

interface DeviceWorkspaceStoreState {
  readonly companionsBySurfaceKey: Readonly<Record<string, ReadonlyArray<WorkspaceDeviceRef>>>;
  readonly addCompanion: (
    threadRef: ScopedThreadRef,
    surfaceId: string,
    device: WorkspaceDeviceRef,
  ) => void;
  readonly removeCompanion: (
    threadRef: ScopedThreadRef,
    surfaceId: string,
    device: WorkspaceDeviceRef,
  ) => void;
  readonly clearSurface: (threadRef: ScopedThreadRef, surfaceId: string) => void;
}

export const useDeviceWorkspaceStore = create<DeviceWorkspaceStoreState>((set) => ({
  companionsBySurfaceKey: {},
  addCompanion: (threadRef, surfaceId, device) =>
    set((state) => {
      const key = deviceWorkspaceSurfaceKey(threadRef, surfaceId);
      const current = state.companionsBySurfaceKey[key] ?? [];
      const targetKey = workspaceDeviceKey(device);
      if (current.some((entry) => workspaceDeviceKey(entry) === targetKey)) return state;
      return {
        companionsBySurfaceKey: {
          ...state.companionsBySurfaceKey,
          [key]: [...current, device],
        },
      };
    }),
  removeCompanion: (threadRef, surfaceId, device) =>
    set((state) => {
      const key = deviceWorkspaceSurfaceKey(threadRef, surfaceId);
      const current = state.companionsBySurfaceKey[key];
      if (!current) return state;
      const targetKey = workspaceDeviceKey(device);
      const next = current.filter((entry) => workspaceDeviceKey(entry) !== targetKey);
      if (next.length === current.length) return state;
      const nextMap = { ...state.companionsBySurfaceKey };
      if (next.length === 0) delete nextMap[key];
      else nextMap[key] = next;
      return { companionsBySurfaceKey: nextMap };
    }),
  clearSurface: (threadRef, surfaceId) =>
    set((state) => {
      const key = deviceWorkspaceSurfaceKey(threadRef, surfaceId);
      if (!(key in state.companionsBySurfaceKey)) return state;
      const nextMap = { ...state.companionsBySurfaceKey };
      delete nextMap[key];
      return { companionsBySurfaceKey: nextMap };
    }),
}));

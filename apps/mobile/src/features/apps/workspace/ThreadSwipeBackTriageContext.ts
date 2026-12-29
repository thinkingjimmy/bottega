/**
 * [INPUT]: Active thread header swipe-back triage action descriptors, commit handlers, and fallback Home snooze identities.
 * [OUTPUT]: Lightweight external stores bridging ThreadHeader to AndroidThreadSwipeBackTriageHost and the active Home root's snooze fallback host.
 * [POS]: Decouples ThreadHeader triage state from ThreadScreenHost and WorkspaceRootScreen without prop-drilling through inherited files.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { createContext, useSyncExternalStore } from "react";

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import type { NativeSwipeBackTriageCommitEvent } from "./NativeSwipeBackTriageObserver";

export interface ThreadSwipeBackTriageDescriptor {
  readonly enabled: boolean;
  readonly snoozeEnabled: boolean;
  readonly snoozeLabel: string;
  readonly primaryEnabled: boolean;
  readonly primaryLabel: string;
  readonly primarySymbol: AppSymbolName;
  readonly primaryTone: "settle" | "unsettle" | "unsnooze";
  readonly onCommit: (event: NativeSwipeBackTriageCommitEvent) => void;
  readonly onNormalBack: () => void;
}

export interface ThreadSwipeBackTriageStore {
  readonly getSnapshot: () => ThreadSwipeBackTriageDescriptor | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly publish: (descriptor: ThreadSwipeBackTriageDescriptor | null) => void;
}

export function createThreadSwipeBackTriageStore(): ThreadSwipeBackTriageStore {
  let current: ThreadSwipeBackTriageDescriptor | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: (descriptor) => {
      current = descriptor;
      for (const listener of listeners) listener();
    },
  };
}

export const ThreadSwipeBackTriageContext = createContext<ThreadSwipeBackTriageStore | null>(null);

export type PendingSwipeBackSnooze =
  | {
      readonly id: string;
      readonly kind: "thread";
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
    }
  | {
      readonly id: string;
      readonly kind: "group";
      readonly groupId: string;
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
    };

let pendingSwipeBackSnooze: PendingSwipeBackSnooze | null = null;
const pendingSnoozeListeners = new Set<() => void>();

function notifyPendingSnoozeListeners() {
  for (const listener of pendingSnoozeListeners) listener();
}

/** Hands a swipe-back snooze identity off to the active Home root when the native pop already committed. */
export function publishPendingSwipeBackSnooze(next: PendingSwipeBackSnooze): void {
  pendingSwipeBackSnooze = next;
  notifyPendingSnoozeListeners();
}

/** Clears the active Home snooze handoff once closed, superseded, or no longer eligible. */
export function clearPendingSwipeBackSnooze(id?: string): void {
  if (pendingSwipeBackSnooze === null) return;
  if (id !== undefined && pendingSwipeBackSnooze.id !== id) return;
  pendingSwipeBackSnooze = null;
  notifyPendingSnoozeListeners();
}

export function usePendingSwipeBackSnooze(): PendingSwipeBackSnooze | null {
  return useSyncExternalStore(
    (listener) => {
      pendingSnoozeListeners.add(listener);
      return () => {
        pendingSnoozeListeners.delete(listener);
      };
    },
    () => pendingSwipeBackSnooze,
  );
}

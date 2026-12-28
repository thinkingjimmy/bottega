/**
 * [INPUT]: Active thread header swipe-back triage action descriptors and commit handlers.
 * [OUTPUT]: Lightweight external store and React context bridging ThreadHeader to AndroidThreadSwipeBackTriageHost.
 * [POS]: Decouples ThreadHeader triage state from ThreadScreenHost without prop-drilling through inherited files.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext } from "react";

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import type { NativeSwipeBackTriageCommitEvent } from "./NativeSwipeBackTriageObserver";

export interface ThreadSwipeBackTriageDescriptor {
  readonly enabled: boolean;
  readonly snoozeEnabled: boolean;
  readonly snoozeLabel: string;
  readonly snoozeArmedLabel: string;
  readonly primaryEnabled: boolean;
  readonly primaryLabel: string;
  readonly primaryArmedLabel: string;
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

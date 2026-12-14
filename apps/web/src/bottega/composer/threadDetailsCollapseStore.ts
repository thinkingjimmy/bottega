/**
 * [INPUT]: Section identifiers for collapsible blocks in the thread details card.
 * [OUTPUT]: Reactive hooks persisting user-collapsed section state and reporting collapse revisions.
 * [POS]: Shared collapse persistence for Bottega's unified ThreadDetailsCollapsibleSection headers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useSyncExternalStore } from "react";

import { createMemoryStorage } from "~/lib/storage";

export type ThreadDetailsCollapsibleSectionId =
  | "code"
  | "pullRequests"
  | "issues"
  | "servers"
  | "automations"
  | "lineage"
  | "sideChats"
  | "tasks"
  | "usage"
  | "context"
  | "machineLoad";

const STORAGE_KEY_PREFIX = "bottega:thread-details-section-collapsed:v1:";

const fallbackStorage = createMemoryStorage();
const memoryOverrides = new Map<string, boolean>();
const listenersByKey = new Map<string, Set<() => void>>();
const versionListeners = new Set<() => void>();
let collapseVersion = 0;

function storageKey(section: ThreadDetailsCollapsibleSectionId, scopeKey?: string): string {
  return scopeKey
    ? `${STORAGE_KEY_PREFIX}${section}:${scopeKey}`
    : `${STORAGE_KEY_PREFIX}${section}`;
}

function browserStorage(): Storage | null {
  try {
    const storage = globalThis.localStorage;
    return typeof storage?.getItem === "function" &&
      typeof storage?.setItem === "function" &&
      typeof storage?.removeItem === "function"
      ? storage
      : null;
  } catch {
    return null;
  }
}

function readStoredValue(key: string): boolean | null {
  const override = memoryOverrides.get(key);
  if (override !== undefined) return override;
  const storage = browserStorage();
  if (!storage) {
    const value = fallbackStorage.getItem(key);
    return value === null ? null : value === "1";
  }
  try {
    const value = storage.getItem(key);
    return value === null ? null : value === "1";
  } catch {
    return null;
  }
}

function notifyVersion(): void {
  collapseVersion += 1;
  for (const listener of versionListeners) listener();
}

function notifyKey(key: string): void {
  const listeners = listenersByKey.get(key);
  if (listeners) {
    for (const listener of listeners) listener();
  }
  notifyVersion();
}

function writeStoredValue(key: string, collapsed: boolean | null): void {
  const storage = browserStorage();
  if (!storage) {
    if (collapsed === null) fallbackStorage.removeItem(key);
    else fallbackStorage.setItem(key, collapsed ? "1" : "0");
    notifyKey(key);
    return;
  }
  try {
    if (collapsed === null) storage.removeItem(key);
    else storage.setItem(key, collapsed ? "1" : "0");
    memoryOverrides.delete(key);
  } catch {
    if (collapsed === null) memoryOverrides.delete(key);
    else memoryOverrides.set(key, collapsed);
  }
  notifyKey(key);
}

function subscribeKey(key: string, listener: () => void): () => void {
  let listeners = listenersByKey.get(key);
  if (!listeners) {
    listeners = new Set();
    listenersByKey.set(key, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) listenersByKey.delete(key);
  };
}

function subscribeVersion(listener: () => void): () => void {
  versionListeners.add(listener);
  return () => {
    versionListeners.delete(listener);
  };
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null) {
      memoryOverrides.clear();
      for (const listeners of listenersByKey.values()) {
        for (const listener of listeners) listener();
      }
      notifyVersion();
      return;
    }
    if (!event.key.startsWith(STORAGE_KEY_PREFIX)) return;
    memoryOverrides.delete(event.key);
    notifyKey(event.key);
  };
  window.addEventListener("storage", handleStorage);
  import.meta.hot?.dispose(() => window.removeEventListener("storage", handleStorage));
}

/** Returns whether a thread details section is expanded, persisted across sessions. */
export function useThreadDetailsSectionExpanded(
  section: ThreadDetailsCollapsibleSectionId,
  defaultExpanded = true,
): readonly [expanded: boolean, toggle: () => void, setExpanded: (expanded: boolean) => void] {
  return useThreadDetailsScopedSectionExpanded(section, undefined, defaultExpanded);
}

/** Returns whether a scoped group inside a thread details section is expanded, persisted across sessions. */
export function useThreadDetailsScopedSectionExpanded(
  section: ThreadDetailsCollapsibleSectionId,
  scopeKey: string | undefined,
  defaultExpanded = true,
): readonly [expanded: boolean, toggle: () => void, setExpanded: (expanded: boolean) => void] {
  const key = storageKey(section, scopeKey);
  const storedCollapsed = useSyncExternalStore(
    (onStoreChange) => subscribeKey(key, onStoreChange),
    () => readStoredValue(key),
    () => null,
  );
  const expanded = storedCollapsed === null ? defaultExpanded : !storedCollapsed;
  const setExpanded = (next: boolean) => {
    writeStoredValue(key, next === defaultExpanded ? null : !next);
  };
  const toggle = () => setExpanded(!expanded);
  return [expanded, toggle, setExpanded] as const;
}

/** Increments whenever any collapsible details section toggles, so card density remeasures cleanly. */
export function useThreadDetailsCollapseVersion(): number {
  return useSyncExternalStore(
    subscribeVersion,
    () => collapseVersion,
    () => 0,
  );
}

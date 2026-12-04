/**
 * [INPUT]: Local browser storage and composer trigger selection events.
 * [OUTPUT]: Reactive local MRU state for @ (per project) and / (global) recent suggestions.
 * [POS]: Persists composer shortcut recency locally without server tracking.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EMPTY_COMPOSER_TRIGGER_MRU,
  recordComposerTriggerMru,
  type ComposerTriggerMenuMode,
  type ComposerTriggerMruState,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "bottega.composer.triggerMru.v1";

let cachedState: ComposerTriggerMruState | null = null;
const listeners = new Set<() => void>();

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function readStoredMru(): ComposerTriggerMruState {
  if (typeof window === "undefined") return EMPTY_COMPOSER_TRIGGER_MRU;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_COMPOSER_TRIGGER_MRU;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return EMPTY_COMPOSER_TRIGGER_MRU;
    const record = parsed as Record<string, unknown>;
    const slash = isStringArray(record.slash) ? record.slash : [];
    const atByScope: Record<string, ReadonlyArray<string>> = {};
    if (typeof record.atByScope === "object" && record.atByScope !== null) {
      for (const [key, value] of Object.entries(record.atByScope as Record<string, unknown>)) {
        if (isStringArray(value)) atByScope[key] = value;
      }
    }
    return { atByScope, slash };
  } catch {
    return EMPTY_COMPOSER_TRIGGER_MRU;
  }
}

function getSnapshot(): ComposerTriggerMruState {
  cachedState ??= readStoredMru();
  return cachedState;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordWebComposerTriggerMru(
  mode: ComposerTriggerMenuMode,
  scopeKey: string,
  itemId: string,
): void {
  const next = recordComposerTriggerMru(getSnapshot(), mode, scopeKey, itemId);
  cachedState = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Restricted storage modes still keep in-memory recency for the session.
    }
  }
  for (const listener of listeners) listener();
}

export function useWebComposerTriggerMru(): ComposerTriggerMruState {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_COMPOSER_TRIGGER_MRU);
}

export function resetWebComposerTriggerMruForTests(): void {
  cachedState = EMPTY_COMPOSER_TRIGGER_MRU;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore unavailable storage in restricted test sandboxes.
    }
  }
  for (const listener of listeners) listener();
}

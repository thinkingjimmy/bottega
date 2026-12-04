/**
 * [INPUT]: Trigger mode, project scope key, and selected item ids from mobile composer triggers.
 * [OUTPUT]: Local-only per-project `@` and global `/` MRU store persisted to the device document directory.
 * [POS]: Backs the Recent section of the mobile composer trigger menu without network or telemetry.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EMPTY_COMPOSER_TRIGGER_MRU,
  recordComposerTriggerMru,
  type ComposerTriggerMenuMode,
  type ComposerTriggerMruState,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { useSyncExternalStore } from "react";
import { writeFileAtomically } from "../../../lib/atomic-file";

const STORAGE_FILE_NAME = "bottega-composer-trigger-mru.json";

let state: ComposerTriggerMruState = EMPTY_COMPOSER_TRIGGER_MRU;
let hydrated = false;
let hydrating = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function parseState(raw: string): ComposerTriggerMruState {
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object") return EMPTY_COMPOSER_TRIGGER_MRU;
  const record = parsed as Record<string, unknown>;
  const slash = Array.isArray(record.slash)
    ? record.slash.filter((entry): entry is string => typeof entry === "string")
    : [];
  const atByScope: Record<string, ReadonlyArray<string>> = {};
  if (record.atByScope && typeof record.atByScope === "object") {
    for (const [scope, ids] of Object.entries(record.atByScope as Record<string, unknown>)) {
      if (Array.isArray(ids)) {
        atByScope[scope] = ids.filter((entry): entry is string => typeof entry === "string");
      }
    }
  }
  return { atByScope, slash };
}

function hydrateOnce(): void {
  if (hydrated || hydrating) return;
  hydrating = true;
  void (async () => {
    try {
      const { File, Paths } = await import("expo-file-system");
      const file = new File(Paths.document, STORAGE_FILE_NAME);
      if (file.exists) {
        const persisted = parseState(await file.text());
        // Preserve selections recorded before hydration completed.
        state = {
          slash: state.slash.length > 0 ? state.slash : persisted.slash,
          atByScope: { ...persisted.atByScope, ...state.atByScope },
        };
        emit();
      }
    } catch {
      // Ignore storage read failures (e.g. unit tests without native file system).
    } finally {
      hydrated = true;
      hydrating = false;
    }
  })();
}

function persistState(next: ComposerTriggerMruState): void {
  void (async () => {
    try {
      const { File, Paths } = await import("expo-file-system");
      const file = new File(Paths.document, STORAGE_FILE_NAME);
      await writeFileAtomically(file, JSON.stringify(next));
    } catch {
      // Ignore storage write failures.
    }
  })();
}

function subscribe(listener: () => void): () => void {
  hydrateOnce();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ComposerTriggerMruState {
  return state;
}

export function useMobileComposerTriggerMru(): ComposerTriggerMruState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function recordMobileComposerTriggerMru(
  mode: ComposerTriggerMenuMode,
  scopeKey: string,
  itemId: string,
): void {
  state = recordComposerTriggerMru(state, mode, scopeKey, itemId);
  emit();
  persistState(state);
}

export function resetMobileComposerTriggerMruForTests(): void {
  state = EMPTY_COMPOSER_TRIGGER_MRU;
  hydrated = true;
  hydrating = false;
  emit();
}

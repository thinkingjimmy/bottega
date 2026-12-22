/**
 * [INPUT]: Mobile preferences persistence and pinned floor shortcut snapshots (including durable Base `tableId`).
 * [OUTPUT]: Reactive Effect Atom and imperative helpers for persisting and pruning offline pinned App/Base shortcut entries.
 * [POS]: Kept separate from `mobileProjectMoveStore.ts` so pure runtime/state modules and unit tests do not pull native Expo persistence modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import { savePreferencesPatch } from "../../../persistence/imperative";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom } from "../../../state/preferences";
import {
  persistedPinnedEntriesEqual,
  pruneRelocatedPersistedPinnedAppEntry,
  type PersistedPinnedAppEntry,
} from "./mobileProjectMove.logic";

// Local override so updates to offline pinned entries reflect immediately before preferences reload.
const persistedPinnedOverrideAtom = Atom.make<ReadonlyArray<PersistedPinnedAppEntry> | null>(
  null,
).pipe(Atom.keepAlive, Atom.withLabel("mobile:bottega:project-move:persisted-pinned-override"));

export const persistedPinnedAppEntriesAtom = Atom.make<ReadonlyArray<PersistedPinnedAppEntry>>(
  (get) => {
    const override = get(persistedPinnedOverrideAtom);
    if (override !== null) return override;
    const prefs = get(mobilePreferencesAtom);
    return AsyncResult.isSuccess(prefs) ? (prefs.value.pinnedFloorAppEntries ?? []) : [];
  },
).pipe(Atom.keepAlive, Atom.withLabel("mobile:bottega:project-move:persisted-pinned"));

export function savePersistedPinnedAppEntries(
  entries: ReadonlyArray<PersistedPinnedAppEntry>,
): void {
  const current = appAtomRegistry.get(persistedPinnedAppEntriesAtom);
  if (persistedPinnedEntriesEqual(current, entries)) return;
  appAtomRegistry.set(persistedPinnedOverrideAtom, entries);
  void savePreferencesPatch({ pinnedFloorAppEntries: entries })
    .then(() => {
      appAtomRegistry.refresh(mobilePreferencesAtom);
    })
    .catch(() => undefined);
}

export function removeRelocatedPersistedPinnedAppEntry(source: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly appId?: string | undefined;
  readonly tableId?: string | undefined;
  readonly route?: string | undefined;
}): void {
  const current = appAtomRegistry.get(persistedPinnedAppEntriesAtom);
  const next = pruneRelocatedPersistedPinnedAppEntry(current, source);
  if (next.length === current.length) return;
  savePersistedPinnedAppEntries(next);
}

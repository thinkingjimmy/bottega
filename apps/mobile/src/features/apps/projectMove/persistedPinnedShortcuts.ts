/**
 * [INPUT]: Mobile preferences persistence and pinned floor shortcut snapshots (including durable Base `tableId`).
 * [OUTPUT]: Reactive Effect Atom and imperative helpers for persisting and pruning offline pinned App/Base shortcut entries.
 * [POS]: Kept separate from `mobileProjectMoveStore.ts` so pure runtime/state modules and unit tests do not pull native Expo persistence modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { savePreferencesPatch } from "../../../persistence/imperative";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom } from "../../../state/preferences";
import {
  persistedPinnedEntriesEqual,
  pruneRelocatedPersistedPinnedAppEntry,
  upsertPersistedPinnedAppEntryInList,
  type PersistedPinnedAppEntry,
  type PersistedPinnedAppShortcutMatch,
} from "./mobileProjectMove.logic";

// Local override so updates to offline pinned entries reflect immediately before preferences reload.
const persistedPinnedOverrideAtom = Atom.make<ReadonlyArray<PersistedPinnedAppEntry> | null>(
  null,
).pipe(Atom.keepAlive, Atom.withLabel("mobile:bottega:project-move:persisted-pinned-override"));

export const persistedPinnedAppEntriesReadyAtom = Atom.make<boolean>((get) => {
  if (get(persistedPinnedOverrideAtom) !== null) return true;
  return AsyncResult.isSuccess(get(mobilePreferencesAtom));
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:bottega:project-move:persisted-pinned-ready"));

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

export function upsertPersistedPinnedAppEntry(entry: PersistedPinnedAppEntry): void {
  const current = appAtomRegistry.get(persistedPinnedAppEntriesAtom);
  savePersistedPinnedAppEntries(upsertPersistedPinnedAppEntryInList(current, entry));
}

export function removeRelocatedPersistedPinnedAppEntry(
  source: PersistedPinnedAppShortcutMatch,
): void {
  const current = appAtomRegistry.get(persistedPinnedAppEntriesAtom);
  const next = pruneRelocatedPersistedPinnedAppEntry(current, source);
  if (next.length === current.length) return;
  savePersistedPinnedAppEntries(next);
}

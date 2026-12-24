/**
 * [INPUT]: Space master list selections, visible filtered items, and resolved Open Artifact preview URLs.
 * [OUTPUT]: Shared reactive atoms and setters synchronizing the split Space sidebar with SpaceSplitPreviewPane across native columns.
 * [POS]: Cross-column state bridge for Option-C iPad and foldable split Space workbench.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "../../../state/atom-registry";
import type { SpaceItem } from "./spaceTypes";

/** Currently selected SpaceItem key in the iPad/foldable split workbench. */
export const spaceSplitSelectedKeyAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:space:split-selected-key"),
);

/** Monotonic revision incremented on explicit sidebar selections (including same-key taps) to reset in-pane Base route overrides. */
export const spaceSplitSelectionRevisionAtom = Atom.make<number>(0).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:space:split-selection-revision"),
);

/** Filtered and sorted Space items currently displayed by the split sidebar. */
export const spaceSplitVisibleItemsAtom = Atom.make<readonly SpaceItem[] | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:space:split-visible-items"),
);

/** Session cache of resolved Open Artifact loopback URLs keyed by SpaceItem.key. */
export const spaceSplitArtifactUrlCacheAtom = Atom.make<ReadonlyMap<string, string>>(
  new Map(),
).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:split-artifact-urls"));

export function selectSpaceSplitItem(
  itemKey: string | null,
  options?: { readonly preserveBaseRoute?: boolean },
): void {
  if (!options?.preserveBaseRoute) {
    appAtomRegistry.set(
      spaceSplitSelectionRevisionAtom,
      appAtomRegistry.get(spaceSplitSelectionRevisionAtom) + 1,
    );
  }
  if (appAtomRegistry.get(spaceSplitSelectedKeyAtom) === itemKey) return;
  appAtomRegistry.set(spaceSplitSelectedKeyAtom, itemKey);
}

export function publishSpaceSplitVisibleItems(items: readonly SpaceItem[] | null): void {
  const current = appAtomRegistry.get(spaceSplitVisibleItemsAtom);
  if (current === items) return;
  if (
    current !== null &&
    items !== null &&
    current.length === items.length &&
    current.every(
      (entry, index) =>
        entry.key === items[index]!.key &&
        entry.title === items[index]!.title &&
        entry.pinned === items[index]!.pinned &&
        entry.updatedAt === items[index]!.updatedAt &&
        entry.projectName === items[index]!.projectName,
    )
  ) {
    return;
  }
  appAtomRegistry.set(spaceSplitVisibleItemsAtom, items);
}

export function cacheSpaceSplitArtifactUrl(itemKey: string, url: string): void {
  const current = appAtomRegistry.get(spaceSplitArtifactUrlCacheAtom);
  if (current.get(itemKey) === url) return;
  const next = new Map(current);
  next.set(itemKey, url);
  appAtomRegistry.set(spaceSplitArtifactUrlCacheAtom, next);
}

export function evictSpaceSplitArtifactUrl(itemKey: string): void {
  const current = appAtomRegistry.get(spaceSplitArtifactUrlCacheAtom);
  if (!current.has(itemKey)) return;
  const next = new Map(current);
  next.delete(itemKey);
  appAtomRegistry.set(spaceSplitArtifactUrlCacheAtom, next);
}

/**
 * [INPUT]: Filtered Space items, active split selection keys, filter state, Base WebView routes, and open-guard states.
 * [OUTPUT]: Pure selection fallback, trash neighbor advancement, created-item filter reveal, Base route sync, and preview live-mount rules.
 * [POS]: Pure logic backing the Option-C iPad and foldable split Space workbench.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { baseTableFromRoute } from "@t3tools/contracts/baseRoutes";

import { ALL_PROJECTS_KEY, spaceBaseItemKey, type SpaceOpenGuard } from "./spaceScreen.logic";
import type {
  SpaceBaseItem,
  SpaceCreationKind,
  SpaceFilterState,
  SpaceItem,
  SpaceLocation,
} from "./spaceTypes";

/**
 * Resolves which Space item should be active in the right preview workbench:
 * preserves the user's explicit selection while it remains in `visibleItems`,
 * otherwise falls back to the first visible item (or null when empty).
 */
export function resolveSelectedSpaceSplitItem(
  visibleItems: readonly SpaceItem[],
  selectedKey: string | null,
): SpaceItem | null {
  if (visibleItems.length === 0) return null;
  if (selectedKey !== null) {
    const match = visibleItems.find((item) => item.key === selectedKey);
    if (match) return match;
  }
  return visibleItems[0] ?? null;
}

/**
 * Chooses the next selection key after moving `trashedKey` to trash.
 * Preserves `currentSelectedKey` when another item was trashed; when the active
 * item itself was trashed, advances to its immediate successor or predecessor.
 */
export function resolveNextSpaceSelectionAfterTrash(
  visibleItems: readonly SpaceItem[],
  trashedKey: string,
  currentSelectedKey: string | null,
): string | null {
  const remaining = visibleItems.filter((item) => item.key !== trashedKey);
  if (remaining.length === 0) return null;
  if (currentSelectedKey !== null && currentSelectedKey !== trashedKey) {
    if (remaining.some((item) => item.key === currentSelectedKey)) {
      return currentSelectedKey;
    }
  }
  const removedIndex = visibleItems.findIndex((item) => item.key === trashedKey);
  if (removedIndex < 0) return remaining[0]?.key ?? null;
  const nextIndex = Math.min(removedIndex, remaining.length - 1);
  return remaining[nextIndex]?.key ?? null;
}

/**
 * Clears only the filters or search query that would hide a newly created item
 * from the split sidebar so the created item is immediately visible and selected.
 */
export function revealCreatedSpaceItemFilters(
  filter: SpaceFilterState,
  searchQuery: string,
  created: {
    readonly kind: SpaceCreationKind;
    readonly projectKey: string;
    readonly pinned: boolean;
  },
  byRoot: ReadonlyMap<string, { readonly key: string }>,
): {
  readonly nextFilter: SpaceFilterState;
  readonly filterChanged: boolean;
  readonly clearSearch: boolean;
} {
  const nextPinnedOnly = filter.pinnedOnly && !created.pinned ? false : filter.pinnedOnly;
  const nextTypeFilter =
    filter.typeFilter !== "all" && filter.typeFilter !== created.kind ? "all" : filter.typeFilter;
  const groupKey = byRoot.get(created.projectKey)?.key ?? created.projectKey;
  const nextProjectKey =
    filter.projectKey !== ALL_PROJECTS_KEY && filter.projectKey !== groupKey
      ? ALL_PROJECTS_KEY
      : filter.projectKey;
  const filterChanged =
    nextPinnedOnly !== filter.pinnedOnly ||
    nextTypeFilter !== filter.typeFilter ||
    nextProjectKey !== filter.projectKey;
  return {
    nextFilter: filterChanged
      ? {
          ...filter,
          pinnedOnly: nextPinnedOnly,
          typeFilter: nextTypeFilter,
          projectKey: nextProjectKey,
        }
      : filter,
    filterChanged,
    clearSearch: searchQuery.trim().length > 0,
  };
}

/**
 * Returns the destination project root location to navigate to before revealing a newly
 * created Base table in the split sidebar when the active Space location cannot display
 * that table (for example, creating a real-project Base table from Personal drafts or one
 * of its subfolders, or when filing into a folder failed).
 */
export function resolveCreatedBaseSidebarLocation(input: {
  readonly location: SpaceLocation;
  readonly projectScope?: ReadonlySet<string> | undefined;
  readonly targetProject: {
    readonly key: string;
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
  };
  readonly filedInTargetFolder: boolean;
}): SpaceLocation | null {
  if (input.location.kind === "home" || input.filedInTargetFolder) {
    return null;
  }
  if (
    input.location.kind === "project" &&
    (input.location.projectKey === input.targetProject.key ||
      input.projectScope?.has(input.targetProject.key))
  ) {
    return null;
  }
  return {
    kind: "project",
    projectKey: input.targetProject.key,
    environmentId: input.targetProject.environmentId,
    projectId: input.targetProject.projectId,
  };
}

/**
 * Projects a Base WebView `onRoute` update onto the split workbench's selection and
 * header target. Syncs sidebar selection when the navigated table is visible in the
 * sidebar; preserves an in-pane route override when switching to a filtered-out table
 * or Base's non-table overview.
 */
export function resolveSpaceBaseRouteSync(input: {
  readonly currentItem: SpaceBaseItem;
  readonly nextRoute: string;
  readonly visibleKeys: ReadonlySet<string>;
}): {
  readonly routeOwnerKey: string;
  readonly selectSidebarKey: string | null;
  readonly tableName: string | undefined;
} {
  const tableName = baseTableFromRoute(input.nextRoute);
  if (!tableName) {
    return {
      routeOwnerKey: input.currentItem.key,
      selectSidebarKey: null,
      tableName: undefined,
    };
  }
  const nextKey = spaceBaseItemKey(
    input.currentItem.environmentId,
    input.currentItem.projectId,
    tableName,
  );
  if (input.visibleKeys.has(nextKey)) {
    return {
      routeOwnerKey: nextKey,
      selectSidebarKey: nextKey !== input.currentItem.key ? nextKey : null,
      tableName,
    };
  }
  return {
    routeOwnerKey: input.currentItem.key,
    selectSidebarKey: null,
    tableName,
  };
}

/**
 * Resolves the active SpaceItem shown in the split workbench header when a Base WebView
 * navigates to another table. Uses the catalogued item when present; otherwise constructs a
 * fallback item with `tableId` cleared so Move never inherits the previous table's ID.
 */
export function resolveSpaceSplitHeaderItem(input: {
  readonly item: SpaceItem;
  readonly routedBaseTable: string | undefined;
  readonly allItemsByKey: ReadonlyMap<string, SpaceItem>;
}): SpaceItem {
  const { item, routedBaseTable, allItemsByKey } = input;
  if (item.kind !== "base" || !routedBaseTable || routedBaseTable === item.tableName) {
    return item;
  }
  const routedKey = spaceBaseItemKey(item.environmentId, item.projectId, routedBaseTable);
  const match = allItemsByKey.get(routedKey);
  if (match?.kind === "base") return match;
  const { tableId: _staleTableId, ...baseWithoutId } = item;
  return {
    ...baseWithoutId,
    key: routedKey,
    tableName: routedBaseTable,
    title: routedBaseTable,
    pinned: false,
  };
}

/**
 * Completes a guarded async preview open (full-screen or streamed browser).
 * Runs `onStaleCleanup` if the workbench lost focus, switched selection, or unmounted
 * while the RPC was in flight; otherwise runs `onCommit`.
 */
export function settleSpaceSplitPreviewOpen<T>(input: {
  readonly guard: SpaceOpenGuard;
  readonly token: number;
  readonly value: T;
  readonly onCommit: (value: T) => void;
  readonly onStaleCleanup?: (value: T) => void;
}): boolean {
  if (!input.guard.finish(input.token)) {
    input.onStaleCleanup?.(input.value);
    return false;
  }
  input.onCommit(input.value);
  return true;
}

/**
 * Only mount native Base/Open Artifact WebViews inside SpaceSplitPreviewPane while
 * split Space is actively shown and focused, so hidden tabs or full-screen previews
 * never contend for pooled native WebView instances.
 */
export function isSpaceSplitPreviewLive(input: {
  readonly usesSplitView: boolean;
  readonly settingsOpen: boolean;
  readonly selectedTab: string;
  readonly tabActive: boolean;
  readonly screenFocused: boolean;
}): boolean {
  return (
    input.usesSplitView &&
    !input.settingsOpen &&
    input.selectedTab === "space" &&
    input.tabActive &&
    input.screenFocused
  );
}

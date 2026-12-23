/**
 * [INPUT]: Multi-environment Space folder snapshots, Space items, project options, drill-down locations, and filter states.
 * [OUTPUT]: Pure folder key/tree/membership mapping, location resolution, scoped filtering, Design System resolution, move-tree cycle guards, and Option-A delete planning.
 * [POS]: Testable domain logic powering mobile Space Folders & Design System selection across SpaceScreen and Space sheets.
 * [PROTOCOL]: Update this header when making changes.
 */

import { spaceRootKey, type SpaceRoot } from "./spaceProjectCatalog";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  SPACE_FOLDER_DESCRIPTION_MAX_LENGTH,
  SPACE_FOLDER_NAME_MAX_LENGTH,
  parseBaseSpaceFolderItemKey,
  type SpaceFolderCatalogSnapshot,
  type SpaceFolderId,
  type SpaceFolderItemRef,
  type SpaceFolderSummary,
} from "@t3tools/contracts/bottega";

import {
  ALL_PROJECTS_KEY,
  PERSONAL_PROJECT_KEY,
  filterAndSortSpaceItems,
  spaceArtifactItemKey,
  spaceBaseItemKey,
  spaceProjectKey,
  type HostBaseCatalogSnapshot,
} from "./spaceScreen.logic";
import type {
  MobileSpaceFolder,
  SpaceArtifactItem,
  SpaceFilterState,
  SpaceItem,
  SpaceLocation,
  SpaceMoveTarget,
  SpaceProjectOption,
} from "./spaceTypes";

export interface HostSpaceFoldersSnapshot {
  readonly environmentId: EnvironmentId;
  readonly snapshot: SpaceFolderCatalogSnapshot;
}

export interface SpaceMoveTreeEntry {
  readonly folder: MobileSpaceFolder;
  readonly depth: number;
  readonly disabled: boolean;
  readonly isCurrent: boolean;
}

export interface ResolvedMobileFolderDesignSystem {
  readonly designSystem: SpaceArtifactItem;
  readonly source: "folder" | "inherited";
  readonly sourceFolder: MobileSpaceFolder;
}

export interface SpaceFolderDeletePlan {
  readonly isEmpty: boolean;
  readonly directItemCount: number;
  readonly directSubfolderCount: number;
  readonly targetParentFolder: MobileSpaceFolder | null;
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function spaceFolderKey(environmentId: EnvironmentId, folderId: SpaceFolderId): string {
  return `${environmentId}:${folderId}`;
}

export function mapSpaceFolderSummary(
  environmentId: EnvironmentId,
  summary: SpaceFolderSummary,
): MobileSpaceFolder {
  const createdAt = parseTimestampMs(summary.createdAt);
  const updatedAt = parseTimestampMs(summary.updatedAt) || createdAt;
  return {
    key: spaceFolderKey(environmentId, summary.id),
    environmentId,
    id: summary.id,
    projectId: summary.projectId,
    projectKey: summary.projectId
      ? spaceProjectKey(environmentId, summary.projectId)
      : PERSONAL_PROJECT_KEY,
    name: summary.name,
    description: summary.description,
    parentId: summary.parentId,
    defaultDesignSystemId: summary.defaultDesignSystemId,
    createdAt,
    updatedAt,
  };
}

/**
 * Aggregates Space folders and item memberships across all connected hosts.
 * Keeps every folder and membership strictly scoped to its `environmentId`, maps durable
 * Base `tableId` memberships onto live `SpaceBaseItem` keys (surviving table renames), and
 * drops orphan memberships whose referenced folder does not exist in that environment.
 */
export function buildMobileSpaceFoldersIndex(
  snapshots: ReadonlyArray<HostSpaceFoldersSnapshot>,
  baseCatalogs?: ReadonlyArray<HostBaseCatalogSnapshot>,
): {
  readonly folders: readonly MobileSpaceFolder[];
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
  readonly folderKeyByItemKey: ReadonlyMap<string, string>;
} {
  const folders: MobileSpaceFolder[] = [];
  const foldersByKey = new Map<string, MobileSpaceFolder>();
  const folderKeyByItemKey = new Map<string, string>();
  const baseItemKeyByTableId = new Map<string, string>();

  if (baseCatalogs) {
    for (const { environmentId, apps } of baseCatalogs) {
      for (const app of apps) {
        if (app.appId !== BOTTEGA_BASE_APP_ID || !app.baseTables) continue;
        for (const table of app.baseTables) {
          const tableId = table.tableId?.trim();
          if (!tableId) continue;
          baseItemKeyByTableId.set(
            `${environmentId}\0${app.projectId}\0${tableId}`,
            spaceBaseItemKey(environmentId, app.projectId, table.name),
          );
        }
      }
    }
  }

  for (const { environmentId, snapshot } of snapshots) {
    for (const summary of snapshot.folders) {
      const mapped = mapSpaceFolderSummary(environmentId, summary);
      if (foldersByKey.has(mapped.key)) continue;
      foldersByKey.set(mapped.key, mapped);
      folders.push(mapped);
    }
  }

  for (const { environmentId, snapshot } of snapshots) {
    for (const membership of snapshot.memberships) {
      const targetFolderKey = spaceFolderKey(environmentId, membership.folderId);
      if (!foldersByKey.has(targetFolderKey)) continue;

      if (membership.kind === "artifact") {
        const itemKey = spaceArtifactItemKey(environmentId, membership.itemKey);
        folderKeyByItemKey.set(itemKey, targetFolderKey);
        continue;
      }

      const parsed = parseBaseSpaceFolderItemKey(membership.itemKey);
      if (!parsed) continue;
      const itemKey =
        baseItemKeyByTableId.get(`${environmentId}\0${parsed.projectId}\0${parsed.tableId}`) ??
        spaceBaseItemKey(environmentId, parsed.projectId, parsed.tableId);
      folderKeyByItemKey.set(itemKey, targetFolderKey);
    }
  }

  return { folders, foldersByKey, folderKeyByItemKey };
}

export function isValidSpaceFolderName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length > 0 && trimmed.length <= SPACE_FOLDER_NAME_MAX_LENGTH;
}

export function isValidSpaceFolderDescription(description: string): boolean {
  return description.trim().length <= SPACE_FOLDER_DESCRIPTION_MAX_LENGTH;
}

export function isFolderDescendantOrSelf(
  candidateFolderKey: string,
  ancestorFolderKey: string,
  foldersByKey: ReadonlyMap<string, MobileSpaceFolder>,
): boolean {
  if (candidateFolderKey === ancestorFolderKey) return true;
  const ancestor = foldersByKey.get(ancestorFolderKey);
  if (!ancestor) return false;
  let cursor = foldersByKey.get(candidateFolderKey);
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor.key)) {
    if (cursor.environmentId !== ancestor.environmentId) return false;
    seen.add(cursor.key);
    if (cursor.parentId === ancestor.id) return true;
    cursor = cursor.parentId
      ? foldersByKey.get(spaceFolderKey(cursor.environmentId, cursor.parentId))
      : undefined;
  }
  return false;
}

export function getDescendantFolderKeys(
  rootFolderKey: string,
  folders: readonly MobileSpaceFolder[],
): ReadonlySet<string> {
  const root = folders.find((folder) => folder.key === rootFolderKey);
  if (!root) return new Set([rootFolderKey]);
  const ids = new Set<string>([rootFolderKey]);
  let added = true;
  while (added) {
    added = false;
    for (const folder of folders) {
      if (folder.environmentId !== root.environmentId || folder.projectId !== root.projectId) {
        continue;
      }
      if (!folder.parentId) continue;
      const parentKey = spaceFolderKey(folder.environmentId, folder.parentId);
      if (ids.has(parentKey) && !ids.has(folder.key)) {
        ids.add(folder.key);
        added = true;
      }
    }
  }
  return ids;
}

export function countFolderContents(input: {
  readonly folder: MobileSpaceFolder;
  readonly folders: readonly MobileSpaceFolder[];
  readonly items: readonly SpaceItem[];
  readonly folderKeyByItemKey: ReadonlyMap<string, string>;
}): {
  readonly directItemCount: number;
  readonly directSubfolderCount: number;
  readonly recursiveItemCount: number;
} {
  const { folder, folders, items, folderKeyByItemKey } = input;
  const descendants = getDescendantFolderKeys(folder.key, folders);
  let directItemCount = 0;
  let recursiveItemCount = 0;
  for (const item of items) {
    if (item.environmentId !== folder.environmentId) continue;
    const itemProjectId = item.projectId ?? null;
    if (itemProjectId !== folder.projectId) continue;
    const itemFolderKey = folderKeyByItemKey.get(item.key);
    if (!itemFolderKey) continue;
    if (itemFolderKey === folder.key) directItemCount += 1;
    if (descendants.has(itemFolderKey)) recursiveItemCount += 1;
  }
  const directSubfolderCount = folders.filter(
    (candidate) =>
      candidate.environmentId === folder.environmentId &&
      candidate.projectId === folder.projectId &&
      candidate.parentId === folder.id,
  ).length;
  return { directItemCount, directSubfolderCount, recursiveItemCount };
}

export function resolveEffectiveSpaceLocation(
  location: SpaceLocation,
  foldersByKey: ReadonlyMap<string, MobileSpaceFolder>,
): SpaceLocation {
  if (location.kind === "home" || location.kind === "project") return location;
  const folder = foldersByKey.get(spaceFolderKey(location.environmentId, location.folderId));
  if (folder) {
    if (folder.projectId !== location.projectId || folder.projectKey !== location.projectKey) {
      return {
        kind: "folder",
        ...(location.projectGroup ? { projectGroup: location.projectGroup } : {}),
        environmentId: folder.environmentId,
        projectId: folder.projectId,
        projectKey: folder.projectKey,
        folderId: folder.id,
      };
    }
    return location;
  }
  return {
    kind: "project",
    projectKey: location.projectKey,
    environmentId: location.environmentId,
    ...(location.projectGroup ? { projectGroup: location.projectGroup } : {}),
    projectId: location.projectId,
  };
}

export function getBackLocation(
  location: SpaceLocation,
  foldersByKey: ReadonlyMap<string, MobileSpaceFolder>,
): SpaceLocation {
  if (location.kind === "home" || location.kind === "project") {
    return { kind: "home" };
  }
  const folder = foldersByKey.get(spaceFolderKey(location.environmentId, location.folderId));
  if (folder?.parentId) {
    const parent = foldersByKey.get(spaceFolderKey(folder.environmentId, folder.parentId));
    if (parent) {
      return {
        kind: "folder",
        ...(location.projectGroup ? { projectGroup: location.projectGroup } : {}),
        environmentId: parent.environmentId,
        projectId: parent.projectId,
        projectKey: parent.projectKey,
        folderId: parent.id,
      };
    }
  }
  return {
    kind: "project",
    projectKey: location.projectKey,
    environmentId: location.environmentId,
    ...(location.projectGroup ? { projectGroup: location.projectGroup } : {}),
    projectId: location.projectId,
  };
}

export function listChildFoldersForLocation(
  location: SpaceLocation,
  folders: readonly MobileSpaceFolder[],
  projectScope?: ReadonlySet<string>,
): readonly MobileSpaceFolder[] {
  if (location.kind === "home") return [];
  if (location.kind === "project") {
    if (projectScope)
      return folders.filter(
        (folder) => folder.parentId === null && projectScope.has(spaceRootKey(folder)),
      );
    if (location.projectId === null) {
      return folders.filter(
        (folder) =>
          folder.projectId === null &&
          folder.parentId === null &&
          (!location.environmentId || location.environmentId === folder.environmentId),
      );
    }
    return folders.filter(
      (folder) =>
        folder.environmentId === location.environmentId &&
        folder.projectId === location.projectId &&
        folder.parentId === null,
    );
  }
  return folders.filter(
    (folder) =>
      folder.environmentId === location.environmentId &&
      folder.projectId === location.projectId &&
      folder.parentId === location.folderId,
  );
}

/**
 * Filters and sorts Space items for the active drill-down location:
 * - Home: all items (respecting active project/type/opened/pinned/query filters)
 * - Project root: unfiled items in that project when not searching; all items in that project when searching
 * - Folder: direct items when not searching; folder + descendants when searching (or whole project if `searchWholeProject`)
 */
export function filterSpaceItemsForLocation(input: {
  readonly items: readonly SpaceItem[];
  readonly location: SpaceLocation;
  readonly folders: readonly MobileSpaceFolder[];
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
  readonly folderKeyByItemKey: ReadonlyMap<string, string>;
  readonly filter: SpaceFilterState;
  readonly projectScope?: ReadonlySet<string> | undefined;
  readonly searchWholeProject?: boolean;
  readonly nowMs?: number;
}): readonly SpaceItem[] {
  const {
    items,
    location,
    folders,
    foldersByKey,
    folderKeyByItemKey,
    filter,
    projectScope,
    searchWholeProject = false,
    nowMs,
  } = input;

  const isSearching = filter.query.trim().length > 0;

  let scopedItems: readonly SpaceItem[];
  if (location.kind === "home") {
    scopedItems = projectScope
      ? items.filter((item) => projectScope.has(spaceRootKey(item)))
      : items;
  } else if (location.kind === "project") {
    scopedItems = items.filter((item) => {
      const inProject = projectScope
        ? projectScope.has(spaceRootKey(item))
        : location.projectId === null
          ? !item.projectId &&
            (!location.environmentId || item.environmentId === location.environmentId)
          : item.environmentId === location.environmentId && item.projectId === location.projectId;
      if (!inProject) return false;
      if (isSearching) return true;
      return !folderKeyByItemKey.has(item.key);
    });
  } else {
    const activeFolderKey = spaceFolderKey(location.environmentId, location.folderId);
    const descendants =
      isSearching && !searchWholeProject ? getDescendantFolderKeys(activeFolderKey, folders) : null;
    scopedItems = items.filter((item) => {
      if (isSearching && searchWholeProject && projectScope)
        return projectScope.has(spaceRootKey(item));
      const inProject =
        location.projectId === null
          ? !item.projectId && item.environmentId === location.environmentId
          : item.environmentId === location.environmentId && item.projectId === location.projectId;
      if (!inProject) return false;
      if (isSearching) {
        if (searchWholeProject) return true;
        const itemFolderKey = folderKeyByItemKey.get(item.key);
        return itemFolderKey !== undefined && Boolean(descendants?.has(itemFolderKey));
      }
      return folderKeyByItemKey.get(item.key) === activeFolderKey;
    });
  }

  // Inside a project or folder, project filter is implicit; ignore stale Home projectKey filter.
  const effectiveFilter: SpaceFilterState =
    location.kind === "home" && !projectScope
      ? filter
      : { ...filter, projectKey: ALL_PROJECTS_KEY };

  // Also allow searching by folder name by keeping matching folder items before standard text matching.
  const normalizedQuery = effectiveFilter.query.trim().toLowerCase();
  if (normalizedQuery.length > 0) {
    const matchedByBase = filterAndSortSpaceItems(scopedItems, effectiveFilter, nowMs);
    const matchedKeys = new Set(matchedByBase.map((item) => item.key));
    const folderMatches = scopedItems.filter((item) => {
      if (matchedKeys.has(item.key)) return false;
      const fKey = folderKeyByItemKey.get(item.key);
      if (!fKey) return false;
      const folder = foldersByKey.get(fKey);
      return Boolean(folder && folder.name.toLowerCase().includes(normalizedQuery));
    });
    if (folderMatches.length > 0) {
      return filterAndSortSpaceItems(
        [...matchedByBase, ...folderMatches],
        { ...effectiveFilter, query: "" },
        nowMs,
      );
    }
    return matchedByBase;
  }

  return filterAndSortSpaceItems(scopedItems, effectiveFilter, nowMs);
}

/**
 * Returns Design Systems compatible with `(environmentId, projectId)`:
 * project's own Design Systems first, followed by Personal draft Design Systems on the same host.
 */
export function getCompatibleDesignSystems(input: {
  readonly items: readonly SpaceItem[];
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
}): readonly SpaceArtifactItem[] {
  const { items, environmentId, projectId } = input;
  const compatible: SpaceArtifactItem[] = [];
  for (const item of items) {
    if (item.kind !== "artifact" || item.artifactType !== "design-system") continue;
    if (item.environmentId !== environmentId) continue;
    const isPersonal = !item.projectId;
    const isSameProject = projectId !== null && item.projectId === projectId;
    if (isPersonal || isSameProject) {
      compatible.push(item);
    }
  }
  return compatible.sort((left, right) => {
    const leftOwnProject = projectId !== null && left.projectId === projectId ? 0 : 1;
    const rightOwnProject = projectId !== null && right.projectId === projectId ? 0 : 1;
    if (leftOwnProject !== rightOwnProject) return leftOwnProject - rightOwnProject;
    if (right.updatedAt !== left.updatedAt) return right.updatedAt - left.updatedAt;
    return left.title.localeCompare(right.title);
  });
}

/**
 * Resolves the effective optional folder default Design System by walking up the folder's
 * same-environment, same-project ancestor chain (cycle-safe).
 */
export function resolveFolderDefaultDesignSystem(input: {
  readonly folderKey: string | null;
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
  readonly items: readonly SpaceItem[];
}): ResolvedMobileFolderDesignSystem | null {
  const { folderKey, foldersByKey, items } = input;
  if (!folderKey) return null;
  const start = foldersByKey.get(folderKey);
  if (!start) return null;

  const compatibleById = new Map<string, SpaceArtifactItem>();
  for (const ds of getCompatibleDesignSystems({
    items,
    environmentId: start.environmentId,
    projectId: start.projectId,
  })) {
    compatibleById.set(ds.artifactId, ds);
  }

  const seen = new Set<string>();
  let cursor: MobileSpaceFolder | undefined = start;
  let depth = 0;
  while (cursor && !seen.has(cursor.key)) {
    if (cursor.environmentId !== start.environmentId || cursor.projectId !== start.projectId) {
      break;
    }
    seen.add(cursor.key);
    if (cursor.defaultDesignSystemId !== null) {
      const ds = compatibleById.get(cursor.defaultDesignSystemId);
      if (ds) {
        return {
          designSystem: ds,
          source: depth === 0 ? "folder" : "inherited",
          sourceFolder: cursor,
        };
      }
    }
    cursor = cursor.parentId
      ? foldersByKey.get(spaceFolderKey(cursor.environmentId, cursor.parentId))
      : undefined;
    depth += 1;
  }

  return null;
}

/**
 * Builds the flattened, depth-indented folder tree for the Move to Folder sheet,
 * strictly scoped to `(environmentId, projectId)` with cycle-prevention disabled flags.
 */
export function buildMoveFolderTree(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly folders: readonly MobileSpaceFolder[];
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
  readonly currentParentId: SpaceFolderId | null;
  readonly movingFolderId?: SpaceFolderId | null;
  readonly filterQuery?: string;
}): readonly SpaceMoveTreeEntry[] {
  const {
    environmentId,
    projectId,
    folders,
    foldersByKey,
    currentParentId,
    movingFolderId = null,
    filterQuery = "",
  } = input;

  const scoped = folders.filter(
    (folder) => folder.environmentId === environmentId && folder.projectId === projectId,
  );
  const childrenByParent = new Map<SpaceFolderId | null, MobileSpaceFolder[]>();
  for (const folder of scoped) {
    const parentId =
      folder.parentId !== null &&
      foldersByKey.get(spaceFolderKey(environmentId, folder.parentId))?.projectId === projectId
        ? folder.parentId
        : null;
    const bucket = childrenByParent.get(parentId) ?? [];
    bucket.push(folder);
    childrenByParent.set(parentId, bucket);
  }

  const movingFolderKey = movingFolderId ? spaceFolderKey(environmentId, movingFolderId) : null;
  const flat: SpaceMoveTreeEntry[] = [];
  const visited = new Set<string>();

  const walk = (parentId: SpaceFolderId | null, depth: number) => {
    const children = childrenByParent.get(parentId);
    if (!children) return;
    for (const folder of children) {
      if (visited.has(folder.key)) continue;
      visited.add(folder.key);
      const disabled =
        movingFolderKey !== null &&
        isFolderDescendantOrSelf(folder.key, movingFolderKey, foldersByKey);
      flat.push({
        folder,
        depth,
        disabled,
        isCurrent: currentParentId === folder.id,
      });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);

  const query = filterQuery.trim().toLowerCase();
  if (!query) return flat;
  return flat.filter((entry) => entry.folder.name.toLowerCase().includes(query));
}

export type MoveSheetCatalogStatus = "loading" | "failed" | "ready";

export function resolveMoveSheetCatalogStatus(input: {
  readonly environmentId: EnvironmentId;
  readonly byEnvironment: ReadonlyMap<EnvironmentId, SpaceFolderCatalogSnapshot>;
  readonly pendingEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly failedEnvironmentIds: ReadonlySet<EnvironmentId>;
}): MoveSheetCatalogStatus {
  if (input.byEnvironment.has(input.environmentId)) return "ready";
  if (input.failedEnvironmentIds.has(input.environmentId)) return "failed";
  if (input.pendingEnvironmentIds.has(input.environmentId)) return "loading";
  return "failed";
}

export function mergeInlineCreatedFolders(input: {
  readonly folders: readonly MobileSpaceFolder[];
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
  readonly createdInlineFolders: readonly MobileSpaceFolder[];
}): {
  readonly folders: readonly MobileSpaceFolder[];
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
} {
  if (input.createdInlineFolders.length === 0) {
    return { folders: input.folders, foldersByKey: input.foldersByKey };
  }
  const foldersByKey = new Map(input.foldersByKey);
  const folders = [...input.folders];
  for (const created of input.createdInlineFolders) {
    if (!foldersByKey.has(created.key)) {
      foldersByKey.set(created.key, created);
      folders.push(created);
    }
  }
  return { folders, foldersByKey };
}

export function buildFolderDeletePlan(input: {
  readonly folder: MobileSpaceFolder;
  readonly folders: readonly MobileSpaceFolder[];
  readonly items: readonly SpaceItem[];
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
  readonly folderKeyByItemKey: ReadonlyMap<string, string>;
}): SpaceFolderDeletePlan {
  const { folder, folders, items, foldersByKey, folderKeyByItemKey } = input;
  const counts = countFolderContents({ folder, folders, items, folderKeyByItemKey });
  const targetParentFolder = folder.parentId
    ? (foldersByKey.get(spaceFolderKey(folder.environmentId, folder.parentId)) ?? null)
    : null;
  return {
    isEmpty: counts.directItemCount === 0 && counts.directSubfolderCount === 0,
    directItemCount: counts.directItemCount,
    directSubfolderCount: counts.directSubfolderCount,
    targetParentFolder,
  };
}

export function toSpaceFolderItemRef(
  item: SpaceItem | Exclude<SpaceMoveTarget, { readonly kind: "folder" }>,
): SpaceFolderItemRef {
  if (item.kind === "base") {
    return {
      kind: "base",
      projectId: item.projectId,
      ...(item.tableId ? { tableId: item.tableId } : {}),
      tableName: item.tableName,
    };
  }
  return {
    kind: "artifact",
    artifactId: OpenArtifactId.make(item.artifactId),
  };
}

export function moveTargetFromSpaceItem(item: SpaceItem): SpaceMoveTarget {
  if (item.kind === "base") {
    return {
      kind: "base",
      environmentId: item.environmentId,
      projectId: item.projectId,
      projectName: item.projectName,
      ...(item.tableId ? { tableId: item.tableId } : {}),
      tableName: item.tableName,
      title: item.title,
      itemKey: item.key,
    };
  }
  return {
    kind: "artifact",
    environmentId: item.environmentId,
    projectId: item.projectId ?? null,
    projectName: item.projectName,
    artifactId: item.artifactId,
    title: item.title,
    itemKey: item.key,
  };
}

export function moveTargetCurrentParentId(
  target: SpaceMoveTarget,
  foldersByKey: ReadonlyMap<string, MobileSpaceFolder>,
  folderKeyByItemKey: ReadonlyMap<string, string>,
): SpaceFolderId | null {
  if (target.kind === "folder") return target.folder.parentId;
  const folderKey = folderKeyByItemKey.get(target.itemKey);
  if (!folderKey) return null;
  return foldersByKey.get(folderKey)?.id ?? null;
}

// A device chosen for a new item does not change which devices the project view shows.
export function resolveSpaceCreationTarget(
  location: SpaceLocation,
  selection: SpaceRoot | null,
  home: {
    readonly homeProjectKey: string;
    readonly writable: ReadonlyMap<string, SpaceProjectOption>;
    readonly personalEnvironmentId: EnvironmentId | undefined;
  },
): SpaceRoot | undefined {
  if (location.kind === "folder") return location;
  if (location.kind === "project") return selection ?? undefined;
  if (home.homeProjectKey !== PERSONAL_PROJECT_KEY) return home.writable.get(home.homeProjectKey);
  return home.personalEnvironmentId
    ? { environmentId: home.personalEnvironmentId, projectId: null }
    : undefined;
}

// A chat or Base table needs a real project. A personal creation can only use this host’s scratch project.
export function resolveSpaceCreationProject(
  writable: ReadonlyMap<string, SpaceProjectOption>,
  personalRoots: readonly SpaceRoot[],
  environmentId: EnvironmentId | undefined,
  projectId: ProjectId | null | undefined,
): SpaceProjectOption | undefined {
  if (!environmentId) return undefined;
  const id =
    projectId ??
    personalRoots.find((root) => root.environmentId === environmentId && root.projectId !== null)
      ?.projectId;
  return id ? writable.get(spaceProjectKey(environmentId, id)) : undefined;
}

export function resolveHomeCreationProjectKey(input: {
  readonly lastUsedProjectKey: string | null;
  readonly filterProjectKey: string;
  readonly projects: readonly SpaceProjectOption[];
  readonly operableEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly allowPersonal?: boolean;
}): string {
  const { lastUsedProjectKey, filterProjectKey, projects, operableEnvironmentIds } = input;
  const allowPersonal = input.allowPersonal ?? operableEnvironmentIds.size > 0;
  const isOperableProject = (key: string): boolean => {
    const matched = projects.find((project) => project.key === key);
    return matched !== undefined && operableEnvironmentIds.has(matched.environmentId);
  };
  if (
    lastUsedProjectKey &&
    ((lastUsedProjectKey === PERSONAL_PROJECT_KEY && allowPersonal) ||
      isOperableProject(lastUsedProjectKey))
  ) {
    return lastUsedProjectKey;
  }
  if (filterProjectKey !== ALL_PROJECTS_KEY && isOperableProject(filterProjectKey)) {
    return filterProjectKey;
  }
  const operable = projects.find((project) => operableEnvironmentIds.has(project.environmentId));
  if (operable) return operable.key;
  if (allowPersonal) return PERSONAL_PROJECT_KEY;
  return projects[0]?.key ?? PERSONAL_PROJECT_KEY;
}

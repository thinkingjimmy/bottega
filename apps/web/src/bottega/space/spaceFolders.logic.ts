/**
 * [INPUT]: Multi-environment Space folder snapshots, Space items, project metadata, and active navigation/filter state.
 * [OUTPUT]: Pure multi-environment indexing, folder tree/cycle helpers, Design System resolution, project root aggregation, location-scoped filtering, and creation payload builders.
 * [POS]: Unit-tested domain logic for Web & Desktop Space Folders and Design System selection.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  formatBaseSpaceFolderItemKey,
  type BottegaDesignOptions,
  type EnvironmentId,
  type OpenArtifactId,
  type ProjectId,
  type SpaceFolderCatalogSnapshot,
  type SpaceFolderId,
  type SpaceFolderItemKind,
  type SpaceFolderSummary,
} from "@t3tools/contracts";
import { serializeBottegaDesignOptions } from "@t3tools/shared/bottega/designOptions";
import { filterAndSortSpaceItems, type SpaceFilterState, type SpaceItem } from "./spaceFeed.logic";

export interface ScopedSpaceFolder extends SpaceFolderSummary {
  readonly environmentId: EnvironmentId;
}

export interface SpaceFolderIndex {
  readonly folders: ReadonlyArray<ScopedSpaceFolder>;
  readonly folderByKey: ReadonlyMap<string, ScopedSpaceFolder>;
  readonly folderIdByItemKey: ReadonlyMap<string, SpaceFolderId>;
}

export type SpaceLocation =
  | { readonly kind: "home" }
  | {
      readonly kind: "project";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
    }
  | {
      readonly kind: "folder";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
      readonly folderId: SpaceFolderId;
    };

export interface SpaceProjectInfo {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly title: string;
  readonly isScratch?: boolean;
}

export interface SpaceProjectRootEntry {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel?: string | undefined;
  readonly projectId: ProjectId | null;
  readonly title: string | null;
  readonly folderCount: number;
  readonly itemCount: number;
}

export interface FlatProjectFolderNode {
  readonly folder: ScopedSpaceFolder;
  readonly depth: number;
}

export type SpaceDesignSystemArtifact = Extract<SpaceItem, { kind: "artifact" }>;

export interface ResolvedSpaceFolderDesignSystem {
  readonly artifact: SpaceDesignSystemArtifact;
  readonly source: "folder" | "inherited";
  readonly sourceFolder: ScopedSpaceFolder;
}

export const EMPTY_SPACE_FOLDER_INDEX: SpaceFolderIndex = {
  folders: [],
  folderByKey: new Map(),
  folderIdByItemKey: new Map(),
};

function scopedFolderKey(environmentId: EnvironmentId, folderId: SpaceFolderId): string {
  return `${environmentId}\0${folderId}`;
}

function spaceFolderMembershipKey(
  environmentId: EnvironmentId,
  kind: SpaceFolderItemKind,
  itemKey: string,
): string {
  return `${environmentId}\0${kind}\0${itemKey}`;
}

function spaceFolderItemKey(
  item:
    | Pick<Extract<SpaceItem, { kind: "artifact" }>, "kind" | "artifactId">
    | Pick<Extract<SpaceItem, { kind: "base" }>, "kind" | "projectId" | "tableId" | "tableName">,
): { readonly kind: SpaceFolderItemKind; readonly itemKey: string } {
  if (item.kind === "artifact") {
    return { kind: "artifact", itemKey: item.artifactId };
  }
  const stableTableKey = item.tableId?.trim() || item.tableName;
  return {
    kind: "base",
    itemKey: formatBaseSpaceFolderItemKey(item.projectId, stableTableKey),
  };
}

export function buildSpaceFolderIndex(
  groups: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly snapshot: SpaceFolderCatalogSnapshot;
  }>,
): SpaceFolderIndex {
  const folders: ScopedSpaceFolder[] = [];
  const folderByKey = new Map<string, ScopedSpaceFolder>();
  const folderIdByItemKey = new Map<string, SpaceFolderId>();

  for (const { environmentId, snapshot } of groups) {
    for (const folder of snapshot.folders) {
      const scoped: ScopedSpaceFolder = { ...folder, environmentId };
      folders.push(scoped);
      folderByKey.set(scopedFolderKey(environmentId, folder.id), scoped);
    }
    for (const membership of snapshot.memberships) {
      if (folderByKey.has(scopedFolderKey(environmentId, membership.folderId))) {
        folderIdByItemKey.set(
          spaceFolderMembershipKey(environmentId, membership.kind, membership.itemKey),
          membership.folderId,
        );
      }
    }
  }

  return { folders, folderByKey, folderIdByItemKey };
}

export function getFolderById(
  index: SpaceFolderIndex,
  environmentId: EnvironmentId,
  folderId: SpaceFolderId | null | undefined,
): ScopedSpaceFolder | null {
  if (!folderId) return null;
  return index.folderByKey.get(scopedFolderKey(environmentId, folderId)) ?? null;
}

export function getFolderForItem(
  index: SpaceFolderIndex,
  item: Pick<SpaceItem, "environmentId" | "projectId"> &
    (
      | Pick<Extract<SpaceItem, { kind: "artifact" }>, "kind" | "artifactId">
      | Pick<Extract<SpaceItem, { kind: "base" }>, "kind" | "projectId" | "tableId" | "tableName">
    ),
): ScopedSpaceFolder | null {
  const { kind, itemKey } = spaceFolderItemKey(item);
  const folderId = index.folderIdByItemKey.get(
    spaceFolderMembershipKey(item.environmentId, kind, itemKey),
  );
  if (!folderId) return null;
  const folder = getFolderById(index, item.environmentId, folderId);
  if (!folder || folder.projectId !== item.projectId) return null;
  return folder;
}

function compareFolders(a: ScopedSpaceFolder, b: ScopedSpaceFolder): number {
  return (
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id)
  );
}

export function getChildFolders(
  index: SpaceFolderIndex,
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
  parentId: SpaceFolderId | null,
): ReadonlyArray<ScopedSpaceFolder> {
  return index.folders
    .filter(
      (folder) =>
        folder.environmentId === environmentId &&
        folder.projectId === projectId &&
        folder.parentId === parentId,
    )
    .toSorted(compareFolders);
}

export function getFolderAncestorChain(
  index: SpaceFolderIndex,
  environmentId: EnvironmentId,
  folderId: SpaceFolderId,
): ReadonlyArray<ScopedSpaceFolder> {
  const chain: ScopedSpaceFolder[] = [];
  const seen = new Set<SpaceFolderId>();
  const start = getFolderById(index, environmentId, folderId);
  if (!start) return chain;
  const rootProjectId = start.projectId;

  let cursor: ScopedSpaceFolder | null = start;
  while (cursor && !seen.has(cursor.id)) {
    if (cursor.projectId !== rootProjectId) break;
    seen.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? getFolderById(index, environmentId, cursor.parentId) : null;
  }
  return chain;
}

export function getDescendantFolderIds(
  index: SpaceFolderIndex,
  environmentId: EnvironmentId,
  folderId: SpaceFolderId,
): ReadonlySet<SpaceFolderId> {
  const root = getFolderById(index, environmentId, folderId);
  const ids = new Set<SpaceFolderId>();
  if (!root) return ids;
  ids.add(root.id);

  let added = true;
  while (added) {
    added = false;
    for (const folder of index.folders) {
      if (
        folder.environmentId === environmentId &&
        folder.projectId === root.projectId &&
        folder.parentId !== null &&
        ids.has(folder.parentId) &&
        !ids.has(folder.id)
      ) {
        ids.add(folder.id);
        added = true;
      }
    }
  }
  return ids;
}

export function isFolderSelfOrDescendant(
  index: SpaceFolderIndex,
  environmentId: EnvironmentId,
  candidateFolderId: SpaceFolderId | null,
  movingFolderId: SpaceFolderId,
): boolean {
  if (!candidateFolderId) return false;
  if (candidateFolderId === movingFolderId) return true;
  const seen = new Set<SpaceFolderId>();
  let cursor = getFolderById(index, environmentId, candidateFolderId);
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    if (cursor.parentId === movingFolderId) return true;
    cursor = cursor.parentId ? getFolderById(index, environmentId, cursor.parentId) : null;
  }
  return false;
}

export function buildFlatProjectFolderTree(
  index: SpaceFolderIndex,
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): ReadonlyArray<FlatProjectFolderNode> {
  const result: FlatProjectFolderNode[] = [];
  const visited = new Set<SpaceFolderId>();

  const visit = (parentId: SpaceFolderId | null, depth: number) => {
    const children = getChildFolders(index, environmentId, projectId, parentId);
    for (const folder of children) {
      if (visited.has(folder.id)) continue;
      visited.add(folder.id);
      result.push({ folder, depth });
      visit(folder.id, depth + 1);
    }
  };

  visit(null, 0);
  return result;
}

export function countFolderItemsRecursive(
  index: SpaceFolderIndex,
  items: ReadonlyArray<SpaceItem>,
  environmentId: EnvironmentId,
  folderId: SpaceFolderId,
): number {
  const folderIds = getDescendantFolderIds(index, environmentId, folderId);
  if (folderIds.size === 0) return 0;
  let count = 0;
  for (const item of items) {
    if (item.environmentId !== environmentId) continue;
    const folder = getFolderForItem(index, item);
    if (folder && folderIds.has(folder.id)) {
      count += 1;
    }
  }
  return count;
}

export function countFolderDirectContents(
  index: SpaceFolderIndex,
  items: ReadonlyArray<SpaceItem>,
  environmentId: EnvironmentId,
  folderId: SpaceFolderId,
): { readonly itemCount: number; readonly subfolderCount: number } {
  const folder = getFolderById(index, environmentId, folderId);
  if (!folder) return { itemCount: 0, subfolderCount: 0 };

  let subfolderCount = 0;
  for (const candidate of index.folders) {
    if (
      candidate.environmentId === environmentId &&
      candidate.projectId === folder.projectId &&
      candidate.parentId === folderId
    ) {
      subfolderCount += 1;
    }
  }

  let itemCount = 0;
  for (const item of items) {
    if (item.environmentId !== environmentId) continue;
    const assigned = getFolderForItem(index, item);
    if (assigned?.id === folderId) {
      itemCount += 1;
    }
  }

  return { itemCount, subfolderCount };
}

export function getCompatibleDesignSystems(
  items: ReadonlyArray<SpaceItem>,
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): ReadonlyArray<SpaceDesignSystemArtifact> {
  return items
    .filter((item): item is SpaceDesignSystemArtifact => {
      if (item.environmentId !== environmentId) return false;
      if (item.kind !== "artifact" || item.type !== "design-system") return false;
      if (item.projectId === null) return true;
      return projectId !== null && item.projectId === projectId;
    })
    .toSorted((a, b) => {
      // Current project's Design Systems precede Personal drafts.
      const aOwn = projectId !== null && a.projectId === projectId ? 0 : 1;
      const bOwn = projectId !== null && b.projectId === projectId ? 0 : 1;
      if (aOwn !== bOwn) return aOwn - bOwn;
      return (
        b.updatedAt.localeCompare(a.updatedAt) ||
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) ||
        a.artifactId.localeCompare(b.artifactId)
      );
    });
}

export function hasFolderChainDefaultDesignSystem(
  index: SpaceFolderIndex,
  environmentId: EnvironmentId,
  folderId: SpaceFolderId | null | undefined,
): boolean {
  if (!folderId) return false;
  const chain = getFolderAncestorChain(index, environmentId, folderId);
  return chain.some((folder) => folder.defaultDesignSystemId !== null);
}

export function resolveFolderDefaultDesignSystem(
  index: SpaceFolderIndex,
  items: ReadonlyArray<SpaceItem>,
  environmentId: EnvironmentId,
  folderId: SpaceFolderId | null | undefined,
): ResolvedSpaceFolderDesignSystem | null {
  if (!folderId) return null;
  const start = getFolderById(index, environmentId, folderId);
  if (!start) return null;
  const compatible = getCompatibleDesignSystems(items, environmentId, start.projectId);
  const byArtifactId = new Map(compatible.map((ds) => [ds.artifactId, ds]));

  const seen = new Set<SpaceFolderId>();
  let cursor: ScopedSpaceFolder | null = start;
  let depth = 0;
  while (cursor && !seen.has(cursor.id)) {
    if (cursor.projectId !== start.projectId) break;
    seen.add(cursor.id);
    if (cursor.defaultDesignSystemId !== null) {
      const artifact = byArtifactId.get(cursor.defaultDesignSystemId);
      if (artifact) {
        return {
          artifact,
          source: depth === 0 ? "folder" : "inherited",
          sourceFolder: cursor,
        };
      }
    }
    cursor = cursor.parentId ? getFolderById(index, environmentId, cursor.parentId) : null;
    depth += 1;
  }
  return null;
}

export function buildSpaceProjectRoots(input: {
  readonly projects: ReadonlyArray<SpaceProjectInfo>;
  readonly environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
  }>;
  readonly readableEnvironmentIds: ReadonlyArray<EnvironmentId>;
  readonly items: ReadonlyArray<SpaceItem>;
  readonly folderIndex: SpaceFolderIndex;
}): ReadonlyArray<SpaceProjectRootEntry> {
  const { projects, environments, readableEnvironmentIds, items, folderIndex } = input;
  const envLabels = new Map(environments.map((env) => [env.environmentId, env.label]));
  const readableSet = new Set(readableEnvironmentIds);
  const multiEnvironment = readableEnvironmentIds.length > 1;
  const envOrder = new Map(readableEnvironmentIds.map((envId, idx) => [envId, idx]));

  const folderCounts = new Map<string, number>();
  for (const folder of folderIndex.folders) {
    if (folder.parentId !== null) continue;
    const key = `${folder.environmentId}\0${folder.projectId ?? ""}`;
    folderCounts.set(key, (folderCounts.get(key) ?? 0) + 1);
  }

  const itemCounts = new Map<string, number>();
  for (const item of items) {
    const key = `${item.environmentId}\0${item.projectId ?? ""}`;
    itemCounts.set(key, (itemCounts.get(key) ?? 0) + 1);
  }

  const seenProjectKeys = new Set<string>();
  const projectEntries: SpaceProjectRootEntry[] = [];

  for (const project of projects) {
    if (project.isScratch) continue;
    if (readableSet.size > 0 && !readableSet.has(project.environmentId)) continue;
    const dedupeKey = `${project.environmentId}\0${project.id}`;
    if (seenProjectKeys.has(dedupeKey)) continue;
    seenProjectKeys.add(dedupeKey);
    projectEntries.push({
      key: `${project.environmentId}:${project.id}`,
      environmentId: project.environmentId,
      environmentLabel: multiEnvironment ? envLabels.get(project.environmentId) : undefined,
      projectId: project.id,
      title: project.title,
      folderCount: folderCounts.get(dedupeKey) ?? 0,
      itemCount: itemCounts.get(dedupeKey) ?? 0,
    });
  }

  // Also include any real project present in items or folders if project list hasn't loaded it yet.
  for (const item of items) {
    if (item.projectId === null) continue;
    if (readableSet.size > 0 && !readableSet.has(item.environmentId)) continue;
    const dedupeKey = `${item.environmentId}\0${item.projectId}`;
    if (seenProjectKeys.has(dedupeKey)) continue;
    seenProjectKeys.add(dedupeKey);
    projectEntries.push({
      key: `${item.environmentId}:${item.projectId}`,
      environmentId: item.environmentId,
      environmentLabel: multiEnvironment ? envLabels.get(item.environmentId) : undefined,
      projectId: item.projectId,
      title: item.projectName ?? item.projectId,
      folderCount: folderCounts.get(dedupeKey) ?? 0,
      itemCount: itemCounts.get(dedupeKey) ?? 0,
    });
  }

  projectEntries.sort((a, b) => {
    const envDiff = (envOrder.get(a.environmentId) ?? 999) - (envOrder.get(b.environmentId) ?? 999);
    if (envDiff !== 0) return envDiff;
    return (
      (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" }) ||
      (a.projectId ?? "").localeCompare(b.projectId ?? "")
    );
  });

  // Personal drafts always follow all real projects.
  const personalEntries: SpaceProjectRootEntry[] = readableEnvironmentIds.map((environmentId) => {
    const countKey = `${environmentId}\0`;
    return {
      key: `personal:${environmentId}`,
      environmentId,
      environmentLabel: multiEnvironment ? envLabels.get(environmentId) : undefined,
      projectId: null,
      title: null,
      folderCount: folderCounts.get(countKey) ?? 0,
      itemCount: itemCounts.get(countKey) ?? 0,
    };
  });

  return [...projectEntries, ...personalEntries];
}

export function filterSpaceItemsForLocation(input: {
  readonly items: ReadonlyArray<SpaceItem>;
  readonly folderIndex: SpaceFolderIndex;
  readonly location: SpaceLocation;
  readonly filters: SpaceFilterState;
  readonly searchProjectScope: boolean;
  readonly nowMs: number;
}): ReadonlyArray<SpaceItem> {
  const { items, folderIndex, location, filters, searchProjectScope, nowMs } = input;
  const query = filters.query.trim().toLowerCase();
  const isSearching = query.length > 0;

  let scopedItems: ReadonlyArray<SpaceItem>;
  if (location.kind === "home") {
    scopedItems = items;
  } else if (location.kind === "project") {
    scopedItems = items.filter((item) => {
      if (item.environmentId !== location.environmentId) return false;
      if (item.projectId !== location.projectId) return false;
      if (isSearching) return true;
      return getFolderForItem(folderIndex, item) === null;
    });
  } else {
    const descendantIds = isSearching
      ? getDescendantFolderIds(folderIndex, location.environmentId, location.folderId)
      : null;
    scopedItems = items.filter((item) => {
      if (item.environmentId !== location.environmentId) return false;
      if (item.projectId !== location.projectId) return false;
      const folder = getFolderForItem(folderIndex, item);
      if (isSearching) {
        if (searchProjectScope) return true;
        return folder !== null && descendantIds !== null && descendantIds.has(folder.id);
      }
      return folder?.id === location.folderId;
    });
  }

  // Inside a project or folder, projectKey filtering is redundant and ignored.
  const effectiveFilters: SpaceFilterState =
    location.kind === "home"
      ? { ...filters, query: "" }
      : { ...filters, projectKey: "all", query: "" };

  const matched = filterAndSortSpaceItems(scopedItems, effectiveFilters, nowMs);
  if (!isSearching) return matched;

  return matched.filter((item) => {
    const folder = getFolderForItem(folderIndex, item);
    const haystack = [
      item.title,
      item.projectName ?? "",
      folder?.name ?? "",
      item.kind === "base" ? item.description : item.type,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

export type SpaceDesignSystemSelection =
  | { readonly kind: "auto" }
  | { readonly kind: "none" }
  | { readonly kind: "explicit"; readonly artifactId: typeof OpenArtifactId.Type };

export type SpaceFolderEnvironmentStatus = "pending" | "ready" | "failed";

export function classifySpaceFolderQueryResult(result: {
  readonly _tag: "Initial" | "Success" | "Failure";
  readonly waiting: boolean;
}): {
  readonly status: SpaceFolderEnvironmentStatus;
  readonly waiting: boolean;
} {
  const status: SpaceFolderEnvironmentStatus =
    result._tag === "Success" ? "ready" : result._tag === "Failure" ? "failed" : "pending";
  return {
    status,
    waiting: result.waiting || result._tag === "Initial",
  };
}

export interface CreateItemDesignPayload {
  readonly designOptions?: BottegaDesignOptions | undefined;
  readonly designSystemId?: typeof OpenArtifactId.Type | null | undefined;
  readonly pendingDesignOptions?: BottegaDesignOptions | undefined;
}

/**
 * Resolves `designOptions`, `designSystemId`, and client-side pending design options for
 * `createOpenArtifact` across both `design` and `slides` artifacts.
 * Untouched (`auto`) selections omit `designSystemId` so the server can apply accessible-ancestor fallback,
 * while explicit `none` inside a folder sends `designSystemId: null` to opt out cleanly.
 */
export function resolveCreateItemDesignPayload(input: {
  readonly type: "design" | "slides" | string;
  readonly projectId: ProjectId | null;
  readonly folderId: SpaceFolderId | null;
  readonly designOptions: BottegaDesignOptions | undefined;
  readonly selection: SpaceDesignSystemSelection;
  readonly resolvedFolderDefaultDesignSystemId: typeof OpenArtifactId.Type | null;
}): CreateItemDesignPayload {
  const {
    type,
    projectId,
    folderId,
    designOptions,
    selection,
    resolvedFolderDefaultDesignSystemId,
  } = input;

  if (type === "slides") {
    if (selection.kind === "explicit") {
      return {
        designSystemId: selection.artifactId,
        pendingDesignOptions: { designSystemId: selection.artifactId },
      };
    }
    if (selection.kind === "none") {
      return folderId !== null ? { designSystemId: null } : {};
    }
    return resolvedFolderDefaultDesignSystemId !== null
      ? { pendingDesignOptions: { designSystemId: resolvedFolderDefaultDesignSystemId } }
      : {};
  }

  if (type !== "design") {
    return {};
  }

  const effectiveDesignSystemId =
    selection.kind === "explicit"
      ? selection.artifactId
      : selection.kind === "none"
        ? null
        : resolvedFolderDefaultDesignSystemId;

  const explicitOptOut = selection.kind === "none" && folderId !== null;
  const clearNoneStyle = effectiveDesignSystemId !== null && designOptions?.style === "none";
  const baseSource: BottegaDesignOptions = clearNoneStyle
    ? (() => {
        const { style: _cleared, ...rest } = designOptions;
        return rest;
      })()
    : { ...designOptions };

  const shouldForceNoneStyle =
    baseSource.style === undefined && projectId === null && effectiveDesignSystemId === null;

  const baseOptions: BottegaDesignOptions = {
    ...baseSource,
    ...(shouldForceNoneStyle ? { style: "none" as const } : {}),
  };

  const serialized = serializeBottegaDesignOptions(baseOptions) ?? {};
  const pendingDesignOptions: BottegaDesignOptions = {
    ...serialized,
    ...(effectiveDesignSystemId !== null ? { designSystemId: effectiveDesignSystemId } : {}),
  };

  return {
    designOptions: serialized,
    ...(selection.kind === "explicit"
      ? { designSystemId: selection.artifactId }
      : explicitOptOut
        ? { designSystemId: null }
        : {}),
    pendingDesignOptions,
  };
}

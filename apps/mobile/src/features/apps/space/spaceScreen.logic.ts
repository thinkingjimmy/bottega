/**
 * [INPUT]: Host Base catalogs, Open Artifact items, Space filter/sort state, and table name inputs.
 * [OUTPUT]: Pure Space feed aggregation, filtering/sorting, palette tokens, thumbnail fit rules, and Base table SQL helpers.
 * [POS]: Testable core logic shared by SpaceScreen, SpaceFilterSheet, and SpaceCreateBaseModal.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  AppSummary,
  OpenArtifactSummary,
  OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import type { ProjectIconOverride } from "@t3tools/contracts/project";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/baseRoutes";

import type {
  SpaceArtifactItem,
  SpaceArtifactThreadState,
  SpaceBaseItem,
  SpaceCreationKind,
  SpaceFilterState,
  SpaceItem,
  SpaceOpenedWindow,
  SpaceProjectOption,
} from "./spaceTypes";

export const ALL_PROJECTS_KEY = "all";
export const PERSONAL_PROJECT_KEY = "personal";

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export const DEFAULT_SPACE_FILTER_STATE: SpaceFilterState = {
  sortId: "opened",
  projectKey: ALL_PROJECTS_KEY,
  typeFilter: "all",
  openedWindow: "all",
  pinnedOnly: false,
  query: "",
};

export interface SpaceTilePalette {
  readonly wash: string;
  readonly ink: string;
  readonly barStrong: string;
  readonly barSoft: string;
}

export interface SpaceThumbnailImageFit {
  readonly contentFit: "contain" | "cover";
  readonly contentPosition: "center" | "top" | "top left";
}

export function spaceThumbnailImageFit(type: OpenArtifactTypeId): SpaceThumbnailImageFit {
  switch (type) {
    case "design":
    case "slides":
    case "motion":
      return { contentFit: "contain", contentPosition: "center" };
    case "whiteboard":
      return { contentFit: "cover", contentPosition: "center" };
    case "sheets":
      return { contentFit: "cover", contentPosition: "top left" };
    case "docs":
    case "data":
    case "design-system":
      return { contentFit: "cover", contentPosition: "top" };
  }
}

const LIGHT_TILE_PALETTES: Readonly<Record<SpaceCreationKind, SpaceTilePalette>> = {
  base: {
    wash: "#d8e5ff",
    ink: "#1d4298",
    barStrong: "#345fbc",
    barSoft: "#93b4f5",
  },
  docs: {
    wash: "#cce3fd",
    ink: "#1757ac",
    barStrong: "#3f8ef0",
    barSoft: "#93c5fd",
  },
  slides: {
    wash: "#f7d9ca",
    ink: "#903710",
    barStrong: "#e8703a",
    barSoft: "#f6b18f",
  },
  sheets: {
    wash: "#caecc8",
    ink: "#016c0f",
    barStrong: "#1f8f33",
    barSoft: "#86d491",
  },
  design: {
    wash: "#e4deff",
    ink: "#5437b8",
    barStrong: "#7a5cf0",
    barSoft: "#c4b5fd",
  },
  data: {
    wash: "#fbd4d4",
    ink: "#a42528",
    barStrong: "#d94145",
    barSoft: "#f6a5a7",
  },
  whiteboard: {
    wash: "#fbd6e5",
    ink: "#902552",
    barStrong: "#d6409f",
    barSoft: "#f4a8d2",
  },
  motion: {
    wash: "#bfeee5",
    ink: "#006458",
    barStrong: "#0f9483",
    barSoft: "#7fd7c9",
  },
  "design-system": {
    wash: "#fbe6bd",
    ink: "#865400",
    barStrong: "#c78312",
    barSoft: "#f0c774",
  },
};

const DARK_TILE_PALETTES: Readonly<Record<SpaceCreationKind, SpaceTilePalette>> = {
  base: {
    wash: "#1f2e4f",
    ink: "#a9c7ff",
    barStrong: "#345fbc",
    barSoft: "#5980d6",
  },
  docs: {
    wash: "#1b2c44",
    ink: "#93c5fd",
    barStrong: "#3f8ef0",
    barSoft: "#60a5fa",
  },
  slides: {
    wash: "#3f2318",
    ink: "#fdb897",
    barStrong: "#e8703a",
    barSoft: "#c46b42",
  },
  sheets: {
    wash: "#16331b",
    ink: "#86efac",
    barStrong: "#2ca342",
    barSoft: "#4e9d5c",
  },
  design: {
    wash: "#2a204d",
    ink: "#c4b5fd",
    barStrong: "#7a5cf0",
    barSoft: "#9e89f4",
  },
  data: {
    wash: "#411c1e",
    ink: "#fca5a5",
    barStrong: "#e05256",
    barSoft: "#b55a5c",
  },
  whiteboard: {
    wash: "#421d31",
    ink: "#f9a8d4",
    barStrong: "#d6409f",
    barSoft: "#b85c93",
  },
  motion: {
    wash: "#123632",
    ink: "#5eead4",
    barStrong: "#19a996",
    barSoft: "#499c91",
  },
  "design-system": {
    wash: "#3d2c12",
    ink: "#fcd34d",
    barStrong: "#d9941f",
    barSoft: "#ad8237",
  },
};

export function spaceTilePalette(kind: SpaceCreationKind, isDark: boolean): SpaceTilePalette {
  return isDark ? DARK_TILE_PALETTES[kind] : LIGHT_TILE_PALETTES[kind];
}

export function spaceProjectKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}:${projectId}`;
}

export function spaceBaseItemKey(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  tableName: string,
): string {
  return `base:${environmentId}:${projectId}:${tableName}`;
}

export function spaceArtifactItemKey(environmentId: EnvironmentId, artifactId: string): string {
  return `artifact:${environmentId}:${artifactId}`;
}

export interface HostBaseCatalogSnapshot {
  readonly environmentId: EnvironmentId;
  readonly apps: ReadonlyArray<AppSummary>;
}

export function buildBaseSpaceItems(
  catalogs: ReadonlyArray<HostBaseCatalogSnapshot>,
  openedAtByKey?: ReadonlyMap<string, number>,
): readonly SpaceBaseItem[] {
  const items: SpaceBaseItem[] = [];
  const seen = new Set<string>();

  for (const { environmentId, apps } of catalogs) {
    for (const app of apps) {
      if (app.appId !== BOTTEGA_BASE_APP_ID) continue;
      const pinnedSet = new Set(app.baseTablePins ?? []);
      const tables =
        app.baseTables && app.baseTables.length > 0
          ? app.baseTables
          : (app.baseTablePins ?? []).map((name) => ({ name, description: "", pinned: true }));
      const projKey = spaceProjectKey(environmentId, app.projectId);
      for (const table of tables) {
        const key = spaceBaseItemKey(environmentId, app.projectId, table.name);
        if (seen.has(key)) continue;
        seen.add(key);
        const lastOpened = openedAtByKey?.get(key) ?? 0;
        const createdAt = parseTimestampMs("createdAt" in table ? table.createdAt : undefined);
        const updatedAt =
          parseTimestampMs("updatedAt" in table ? table.updatedAt : undefined) || createdAt;
        const rawTableId =
          ("tableId" in table && typeof table.tableId === "string" ? table.tableId : undefined) ??
          app.baseTablePinIds?.[table.name];
        const tableId =
          typeof rawTableId === "string" && rawTableId.trim().length > 0
            ? rawTableId.trim()
            : undefined;
        items.push({
          key,
          kind: "base",
          creationKind: "base",
          environmentId,
          projectId: app.projectId,
          projectKey: projKey,
          projectName: app.projectName,
          ...(tableId ? { tableId } : {}),
          tableName: table.name,
          title: table.name,
          ...(table.description.trim().length > 0 ? { description: table.description.trim() } : {}),
          pinned: table.pinned || pinnedSet.has(table.name),
          openedAt: lastOpened || updatedAt,
          updatedAt: updatedAt || lastOpened,
          createdAt: createdAt || lastOpened,
        });
      }
    }
  }

  return items;
}

export function mapOpenArtifactSummary(
  environmentId: EnvironmentId,
  summary: OpenArtifactSummary,
  openedAtByKey?: ReadonlyMap<string, number>,
): SpaceArtifactItem {
  const key = spaceArtifactItemKey(environmentId, summary.id);
  const createdAt = parseTimestampMs(summary.createdAt);
  const updatedAt = parseTimestampMs(summary.updatedAt) || createdAt;
  const serverOpenedAt = parseTimestampMs(summary.openedAt);
  const localOpenedAt = openedAtByKey?.get(key) ?? 0;
  return {
    key,
    kind: "artifact",
    creationKind: summary.type,
    environmentId,
    ...(summary.projectId ? { projectId: summary.projectId } : {}),
    projectKey: summary.projectId
      ? spaceProjectKey(environmentId, summary.projectId)
      : PERSONAL_PROJECT_KEY,
    projectName: summary.projectName ?? "",
    artifactId: summary.id,
    artifactType: summary.type,
    title: summary.title,
    ...(summary.thumbnailUrl ? { thumbnailUrl: summary.thumbnailUrl } : {}),
    pinned: summary.pinned,
    ...(summary.threadId ? { threadId: summary.threadId } : {}),
    threadState: summary.threadState,
    threadTitle: summary.threadTitle,
    openedAt: Math.max(serverOpenedAt, localOpenedAt),
    updatedAt,
    createdAt,
  };
}

export function mergeSpaceItems(
  baseItems: readonly SpaceBaseItem[],
  artifactItems: readonly SpaceArtifactItem[],
  hiddenKeys?: ReadonlySet<string>,
): readonly SpaceItem[] {
  const merged: SpaceItem[] = [];
  const seen = new Set<string>();
  // Keep artifacts across all thread states (active, settled, archived, none) visible in Space.
  for (const item of [...baseItems, ...artifactItems]) {
    if (hiddenKeys?.has(item.key) || seen.has(item.key)) continue;
    seen.add(item.key);
    merged.push(item);
  }
  return merged;
}

export function resolveArtifactThreadState(input: {
  readonly threadState?: SpaceArtifactThreadState | undefined;
  readonly threadId?: ThreadId | string | null | undefined;
  readonly archivedAt?: string | null | undefined;
  readonly settledAt?: string | null | undefined;
  readonly settledOverride?: "settled" | "active" | string | null | undefined;
}): SpaceArtifactThreadState {
  if (input.archivedAt !== undefined && input.archivedAt !== null) return "archived";
  if (
    input.settledOverride === "settled" ||
    (input.settledOverride !== "active" &&
      input.settledAt !== undefined &&
      input.settledAt !== null)
  ) {
    return "settled";
  }
  if (input.settledOverride === "active") return "active";
  if (input.threadState) return input.threadState;
  if (typeof input.threadId === "string" && input.threadId.trim().length > 0) return "active";
  return "none";
}

export function collectSpaceProjectOptions(
  projects: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly id: ProjectId;
    readonly title: string;
    readonly workspaceRoot?: string | null;
    readonly faviconPath?: string | null;
    readonly projectIcon?: ProjectIconOverride | null;
  }>,
  items: readonly SpaceItem[],
): readonly SpaceProjectOption[] {
  const options: SpaceProjectOption[] = [];
  const seen = new Set<string>();

  for (const project of projects) {
    const key = spaceProjectKey(project.environmentId, project.id);
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      key,
      environmentId: project.environmentId,
      projectId: project.id,
      title: project.title,
      ...(project.workspaceRoot !== undefined ? { workspaceRoot: project.workspaceRoot } : {}),
      ...(project.faviconPath !== undefined ? { faviconPath: project.faviconPath } : {}),
      ...(project.projectIcon !== undefined ? { projectIcon: project.projectIcon } : {}),
    });
  }

  for (const item of items) {
    if (!item.projectId || seen.has(item.projectKey)) continue;
    seen.add(item.projectKey);
    options.push({
      key: item.projectKey,
      environmentId: item.environmentId,
      projectId: item.projectId,
      title: item.projectName,
    });
  }

  return options;
}

function matchesOpenedWindow(openedAt: number, window: SpaceOpenedWindow, nowMs: number): boolean {
  if (window === "all") return true;
  if (openedAt <= 0) return false;
  const ageMs = Math.max(0, nowMs - openedAt);
  const DAY_MS = 24 * 60 * 60 * 1000;
  if (window === "today") return ageMs <= DAY_MS;
  if (window === "week") return ageMs <= 7 * DAY_MS;
  return ageMs <= 30 * DAY_MS;
}

export function filterAndSortSpaceItems(
  items: readonly SpaceItem[],
  filter: SpaceFilterState,
  nowMs = Date.now(),
): readonly SpaceItem[] {
  const normalizedQuery = filter.query.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (filter.projectKey !== ALL_PROJECTS_KEY && item.projectKey !== filter.projectKey) {
      return false;
    }
    if (filter.typeFilter !== "all" && item.creationKind !== filter.typeFilter) {
      return false;
    }
    if (filter.pinnedOnly && !item.pinned) {
      return false;
    }
    if (!matchesOpenedWindow(item.openedAt, filter.openedWindow, nowMs)) {
      return false;
    }
    if (normalizedQuery.length > 0) {
      const haystack = [item.title, item.projectName, item.description ?? "", item.creationKind]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(normalizedQuery)) return false;
    }
    return true;
  });

  return [...filtered].sort((left, right) => {
    if (filter.sortId === "name") {
      return left.title.localeCompare(right.title) || left.key.localeCompare(right.key);
    }
    if (filter.sortId === "updated") {
      const diff = right.updatedAt - left.updatedAt;
      if (diff !== 0) return diff;
    } else if (filter.sortId === "created") {
      const diff = right.createdAt - left.createdAt;
      if (diff !== 0) return diff;
    } else {
      const diff = right.openedAt - left.openedAt;
      if (diff !== 0) return diff;
    }
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    return left.title.localeCompare(right.title) || left.key.localeCompare(right.key);
  });
}

export function countActiveSpaceFilters(filter: SpaceFilterState): number {
  let count = 0;
  if (filter.projectKey !== ALL_PROJECTS_KEY) count += 1;
  if (filter.typeFilter !== "all") count += 1;
  if (filter.openedWindow !== "all") count += 1;
  if (filter.pinnedOnly) count += 1;
  return count;
}

export function clearSpaceFilters(filter: SpaceFilterState): SpaceFilterState {
  return {
    ...filter,
    projectKey: ALL_PROJECTS_KEY,
    typeFilter: "all",
    openedWindow: "all",
    pinnedOnly: false,
  };
}

export function isValidBaseTableName(value: string): boolean {
  const name = value.trim();
  return (
    name.length > 0 &&
    name.length <= 120 &&
    !name.includes("\0") &&
    !/^(?:sqlite_|_bottega_|_base_)/i.test(name)
  );
}

export interface SpaceOpenGuard {
  /** Updates focus/mount activity and invalidates any in-flight open/create navigation. */
  setActive(active: boolean): void;
  /** Invalidates any in-flight open/create navigation without changing focus activity. */
  invalidate(): void;
  /**
   * Starts a tracked open/create request while active. Returns null if inactive or if the exact
   * same `dedupeKey` is already in flight.
   */
  begin(dedupeKey?: string): number | null;
  /** Returns true only while the screen is still active and `generation` is the latest request. */
  isCurrent(generation: number): boolean;
  /** Finishes `generation` if it is still the active request, returning whether it was current. */
  finish(generation: number): boolean;
}

export function createSpaceOpenGuard(initialActive = false): SpaceOpenGuard {
  let active = initialActive;
  let generation = 0;
  let inFlightKey: string | null = null;

  return {
    setActive(nextActive) {
      active = nextActive;
      generation += 1;
      inFlightKey = null;
    },
    invalidate() {
      generation += 1;
      inFlightKey = null;
    },
    begin(dedupeKey) {
      if (!active) return null;
      if (dedupeKey !== undefined && inFlightKey === dedupeKey) return null;
      generation += 1;
      inFlightKey = dedupeKey ?? null;
      return generation;
    },
    isCurrent(token) {
      return active && token === generation;
    },
    finish(token) {
      if (!active || token !== generation) return false;
      inFlightKey = null;
      return true;
    },
  };
}

/**
 * [INPUT]: Aggregated Base tables and Open Artifact summaries, filter selections, and current clock time.
 * [OUTPUT]: Space item and navigation types, filtering, sorting, project options, and active-filter summaries.
 * [POS]: Unit-tested business logic behind the Space gallery and its unified sort/filter popover.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceProject } from "./spaceProjectCatalog";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataId,
  AppDataTableSummary,
  AppSummary,
  OpenArtifactId,
  OpenArtifactTypeId,
  ProjectDbRetentionPolicy,
} from "@t3tools/contracts/bottega";

export type SpaceSortId = "opened" | "updated" | "created" | "name";
export type SpaceTypeFilter = "all" | "base" | OpenArtifactTypeId;
export type SpaceOpenedWindow = "all" | "today" | "7d" | "30d";

export type SpaceItem =
  | {
      readonly kind: "base";
      readonly id: string;
      readonly environmentId: EnvironmentId;
      readonly environmentLabel?: string | undefined;
      readonly projectId: ProjectId;
      readonly projectName: string;
      readonly projectKey: string;
      readonly app: AppSummary;
      readonly tableId?: string | undefined;
      readonly tableName: string;
      readonly title: string;
      readonly description: string;
      readonly route: string;
      readonly pinned: boolean;
      readonly createdAt: string | null;
      readonly updatedAt: string | null;
      readonly openedAt: string | null;
    }
  | {
      readonly kind: "artifact";
      readonly id: string;
      readonly environmentId: EnvironmentId;
      readonly environmentLabel?: string | undefined;
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly type: OpenArtifactTypeId;
      readonly title: string;
      readonly projectId: ProjectId | null;
      readonly projectName: string | null;
      readonly projectKey: string;
      readonly threadId: ThreadId | null;
      readonly pinned: boolean;
      readonly createdAt: string;
      readonly updatedAt: string;
      readonly openedAt: string | null;
      readonly thumbnailUrl: string | null;
    }
  | {
      readonly kind: "appData";
      readonly id: string;
      readonly environmentId: EnvironmentId;
      readonly environmentLabel?: string | undefined;
      readonly dataId: AppDataId;
      readonly tableId?: string | undefined;
      readonly tableName?: string | undefined;
      readonly datasetName?: string;
      readonly appId: string;
      readonly title: string;
      readonly description: string;
      readonly projectId: null;
      readonly projectName: null;
      readonly projectKey: string;
      readonly pinned: false;
      readonly createdAt: string;
      readonly updatedAt: string;
      readonly openedAt: string | null;
      readonly timeZone: string;
      readonly sizeBytes: number;
      readonly quotaBytes: number;
      readonly dataVersion: number;
      readonly retentionPolicy: ProjectDbRetentionPolicy | null;
      readonly tables: ReadonlyArray<AppDataTableSummary>;
      readonly visibleTables: ReadonlyArray<AppDataTableSummary>;
      readonly totalVisibleRows: number;
      readonly authorizedProjectCount: number;
    };

export type SpaceOpenTarget =
  | Pick<
      Extract<SpaceItem, { kind: "base" }>,
      "kind" | "environmentId" | "projectId" | "tableName" | "route"
    >
  | Pick<
      Extract<SpaceItem, { kind: "artifact" }>,
      "kind" | "environmentId" | "artifactId" | "title" | "type" | "pinned"
    >
  | Pick<
      Extract<SpaceItem, { kind: "appData" }>,
      "kind" | "environmentId" | "dataId" | "title" | "tableId"
    >;

export interface SpaceFilterState {
  readonly query: string;
  readonly sort: SpaceSortId;
  readonly projectKey: string;
  readonly type: SpaceTypeFilter;
  readonly openedWindow: SpaceOpenedWindow;
  readonly pinnedOnly: boolean;
}

export const DEFAULT_SPACE_FILTERS: SpaceFilterState = {
  query: "",
  sort: "opened",
  projectKey: "all",
  type: "all",
  openedWindow: "all",
  pinnedOnly: false,
};

export interface SpaceProjectOption {
  readonly key: string;
  readonly label: string;
  readonly name?: string;
  readonly environmentLabel?: string;
}

export function spaceProjectFilterKey(
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): string {
  return projectId === null ? "personal" : `${environmentId}:${projectId}`;
}

function parseTimestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function itemTimestampForSort(item: SpaceItem, sort: Exclude<SpaceSortId, "name">): number {
  switch (sort) {
    case "opened":
      return (
        parseTimestamp(item.openedAt) ||
        parseTimestamp(item.updatedAt) ||
        parseTimestamp(item.createdAt)
      );
    case "updated":
      return parseTimestamp(item.updatedAt) || parseTimestamp(item.createdAt);
    case "created":
      return parseTimestamp(item.createdAt) || parseTimestamp(item.updatedAt);
  }
}

function matchesOpenedWindow(item: SpaceItem, window: SpaceOpenedWindow, nowMs: number): boolean {
  if (window === "all") return true;
  const timestamp = parseTimestamp(item.openedAt) || parseTimestamp(item.updatedAt);
  if (timestamp <= 0) return false;
  if (window === "today") {
    const startOfDay = new Date(nowMs);
    startOfDay.setHours(0, 0, 0, 0);
    return timestamp >= startOfDay.getTime();
  }
  const days = window === "7d" ? 7 : 30;
  return nowMs - timestamp <= days * 24 * 60 * 60 * 1_000;
}

export function filterAndSortSpaceItems(
  items: ReadonlyArray<SpaceItem>,
  filters: SpaceFilterState,
  nowMs: number,
): ReadonlyArray<SpaceItem> {
  const query = filters.query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (filters.projectKey !== "all" && item.projectKey !== filters.projectKey) return false;
    if (filters.type !== "all") {
      const itemType = item.kind === "base" || item.kind === "appData" ? "base" : item.type;
      if (itemType !== filters.type) return false;
    }
    if (filters.pinnedOnly && !item.pinned) return false;
    if (!matchesOpenedWindow(item, filters.openedWindow, nowMs)) return false;
    if (query) {
      const haystack = [
        item.title,
        item.projectName ?? "",
        item.kind === "base"
          ? item.description
          : item.kind === "appData"
            ? `${item.description} ${item.visibleTables.map((t) => t.name).join(" ")}`
            : item.type,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  return [...filtered].sort((left, right) => {
    if (filters.sort === "name") {
      return left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
    }
    const diff =
      itemTimestampForSort(right, filters.sort) - itemTimestampForSort(left, filters.sort);
    if (diff !== 0) return diff;
    return left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
  });
}

export function collectSpaceProjectOptions(
  items: ReadonlyArray<SpaceItem>,
  multiEnvironment: boolean,
  byRoot?: ReadonlyMap<string, SpaceProject>,
): ReadonlyArray<SpaceProjectOption> {
  const seen = new Map<string, SpaceProjectOption>();
  let hasPersonal = false;
  for (const item of items) {
    const group = byRoot?.get(item.projectKey);
    if (item.projectId === null || group?.projectId === null) {
      hasPersonal = true;
      continue;
    }
    const key = group?.key ?? item.projectKey;
    if (!seen.has(key)) {
      const name =
        group && group.roots.length > 1 && group.title
          ? group.title
          : (item.projectName ?? item.projectId);
      const environmentLabel =
        multiEnvironment && (group?.devices.length ?? 1) === 1 && item.environmentLabel
          ? item.environmentLabel
          : undefined;
      const label = environmentLabel ? `${name} · ${environmentLabel}` : name;
      seen.set(key, {
        key,
        label,
        name,
        ...(environmentLabel ? { environmentLabel } : {}),
      });
    }
  }
  const list = [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
  if (hasPersonal) {
    list.push({ key: "personal", label: "" });
  }
  return list;
}

export function countActiveSpaceFilters(filters: SpaceFilterState): number {
  let count = 0;
  if (filters.projectKey !== "all") count += 1;
  if (filters.type !== "all") count += 1;
  if (filters.openedWindow !== "all") count += 1;
  if (filters.pinnedOnly) count += 1;
  return count;
}

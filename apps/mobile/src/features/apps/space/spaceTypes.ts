/**
 * [INPUT]: Shared contract identifiers and Open Artifact type IDs.
 * [OUTPUT]: Domain models, filter/sort state types, and RPC result shapes for mobile Space.
 * [POS]: Shared type foundation for Space screens, Home Dock pinned artifacts, and Space unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, OpenArtifactTypeId, ProjectId, ThreadId } from "@t3tools/contracts";

export type SpaceCreationKind = "base" | OpenArtifactTypeId;
export type SpaceArtifactThreadState = "active" | "settled" | "archived" | "none";

export const SPACE_ALL_CREATION_KINDS = [
  "base",
  "docs",
  "slides",
  "sheets",
  "design",
  "data",
  "whiteboard",
  "motion",
  "design-system",
] as const satisfies readonly SpaceCreationKind[];

export const SPACE_QUICK_CREATE_KINDS = [
  "base",
  "docs",
  "design",
] as const satisfies readonly SpaceCreationKind[];

export type SpaceSortId = "opened" | "updated" | "created" | "name";
export type SpaceOpenedWindow = "all" | "today" | "week" | "month";
export type SpaceViewMode = "grid" | "list";
export type SpaceTypeFilter = "all" | SpaceCreationKind;
export type SpaceNavigationOrigin = "space" | "pinned";

export interface SpaceFilterState {
  readonly sortId: SpaceSortId;
  readonly projectKey: string;
  readonly typeFilter: SpaceTypeFilter;
  readonly openedWindow: SpaceOpenedWindow;
  readonly pinnedOnly: boolean;
  readonly query: string;
}

export interface SpaceProjectOption {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
}

interface SpaceItemBase {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly projectKey: string;
  readonly projectName: string;
  readonly title: string;
  readonly description?: string;
  readonly pinned: boolean;
  readonly openedAt: number;
  readonly updatedAt: number;
  readonly createdAt: number;
}

export interface SpaceBaseItem extends SpaceItemBase {
  readonly kind: "base";
  readonly creationKind: "base";
  readonly projectId: ProjectId;
  readonly tableName: string;
  readonly rowCount?: number;
}

export interface SpaceArtifactItem extends SpaceItemBase {
  readonly kind: "artifact";
  readonly creationKind: OpenArtifactTypeId;
  readonly artifactId: string;
  readonly artifactType: OpenArtifactTypeId;
  readonly url?: string;
  readonly thumbnailUrl?: string;
  readonly previewSummary?: string;
  readonly threadId?: ThreadId;
  readonly threadState?: SpaceArtifactThreadState;
  readonly threadTitle?: string | null;
}

export type SpaceItem = SpaceBaseItem | SpaceArtifactItem;

export interface SpacePendingTrashEntry {
  readonly id: string;
  readonly item: SpaceItem;
  readonly trashId?: string;
  readonly createdAt: number;
}

export type SpaceAdapterActionResult<T = void> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly reason: "unsupported" | "invalid_input" | "failed";
      readonly message?: string;
    };

export interface SpaceCreateBaseTableInput {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tableName: string;
  readonly description?: string;
  readonly pin?: boolean;
}

export interface SpaceCreateArtifactInput {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly artifactType: OpenArtifactTypeId;
  readonly title?: string;
}

export interface SpaceOpenedArtifact {
  readonly artifact: SpaceArtifactItem;
  readonly url: string;
}

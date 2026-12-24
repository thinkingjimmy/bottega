/**
 * [INPUT]: Shared contract identifiers and Open Artifact type IDs.
 * [OUTPUT]: Domain models, filter/sort state types, and RPC result shapes for mobile Space.
 * [POS]: Shared type foundation for Space screens, Home Dock pinned artifacts, and Space unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactTypeId, SpaceFolderId } from "@t3tools/contracts/bottega";
import type { ProjectIconOverride } from "@t3tools/contracts/project";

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
  readonly workspaceRoot?: string | null;
  readonly faviconPath?: string | null;
  readonly projectIcon?: ProjectIconOverride | null;
}

export interface MobileSpaceFolder {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly id: SpaceFolderId;
  readonly projectId: ProjectId | null;
  readonly projectKey: string;
  readonly name: string;
  readonly description: string | null;
  readonly parentId: SpaceFolderId | null;
  readonly defaultDesignSystemId: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export type SpaceLocation =
  | { readonly kind: "home" }
  | {
      readonly kind: "project";
      readonly projectKey: string;
      readonly projectGroup?: string;
      readonly environmentId?: EnvironmentId;
      readonly projectId: ProjectId | null;
    }
  | {
      readonly kind: "folder";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
      readonly projectKey: string;
      readonly projectGroup?: string;
      readonly folderId: SpaceFolderId;
    };

export type SpaceMoveTarget =
  | {
      readonly kind: "artifact";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
      readonly projectName: string;
      readonly artifactId: string;
      readonly title: string;
      readonly itemKey: string;
    }
  | {
      readonly kind: "base";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly projectName: string;
      readonly tableId?: string;
      readonly tableName: string;
      readonly title: string;
      readonly itemKey: string;
    }
  | {
      readonly kind: "folder";
      readonly folder: MobileSpaceFolder;
      readonly projectName: string;
    };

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
  readonly tableId?: string;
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
  readonly folderId?: SpaceFolderId | null;
}

export interface SpaceCreateArtifactInput {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly artifactType: OpenArtifactTypeId;
  readonly title?: string;
  readonly folderId?: SpaceFolderId | null;
  readonly designSystemId?: string | null;
}

export interface SpaceOpenedArtifact {
  readonly artifact: SpaceArtifactItem;
  readonly url: string;
}

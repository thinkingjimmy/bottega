/**
 * [INPUT]: Space route search parameters, active SpaceLocation, and primary environment ID.
 * [OUTPUT]: Shared Space URL search serialization/parsing and tab-scoped return-location storage for Back navigation.
 * [POS]: Coordinates URL-backed folder navigation between _chat.apps_.space.tsx, SpacePage, SpaceArtifactPage, and AppPage.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, SpaceFolderId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import type { SpaceLocation } from "./spaceFolders.logic";

const RETURN_STORAGE_KEY = "bottega:space-return-location:v1";

const isEnvironmentId = Schema.is(EnvironmentId);
const isProjectId = Schema.is(ProjectId);
const isSpaceFolderId = Schema.is(SpaceFolderId);

export interface SpaceRouteSearch {
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly personal?: true | undefined;
  readonly folderId?: SpaceFolderId | undefined;
}

export type SpaceRouteLocation =
  | { readonly kind: "home" }
  | {
      readonly kind: "project";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
    }
  | {
      readonly kind: "folder";
      readonly environmentId: EnvironmentId;
      /** Undefined when the URL specified folderId without projectId or personal=true. */
      readonly projectId?: ProjectId | null | undefined;
      readonly folderId: SpaceFolderId;
    };

let memoryReturnLocation: SpaceLocation | null = null;

export function parseSpaceRouteLocation(
  search: SpaceRouteSearch,
  primaryEnvironmentId: EnvironmentId | null,
): SpaceRouteLocation {
  const envId = search.environmentId ?? primaryEnvironmentId;
  if (!envId) return { kind: "home" };
  if (search.folderId) {
    const projectId: ProjectId | null | undefined = search.personal
      ? null
      : search.projectId !== undefined
        ? search.projectId
        : undefined;
    return {
      kind: "folder",
      environmentId: envId,
      ...(projectId !== undefined ? { projectId } : {}),
      folderId: search.folderId,
    };
  }
  if (search.personal) {
    return { kind: "project", environmentId: envId, projectId: null };
  }
  if (search.projectId) {
    return { kind: "project", environmentId: envId, projectId: search.projectId };
  }
  return { kind: "home" };
}

export function spaceLocationToSearch(
  location: SpaceLocation,
  primaryEnvironmentId: EnvironmentId | null,
): SpaceRouteSearch {
  if (location.kind === "home") {
    return {};
  }
  const envSearch =
    location.environmentId === primaryEnvironmentId
      ? {}
      : { environmentId: location.environmentId };
  const projectSearch =
    location.projectId === null ? { personal: true as const } : { projectId: location.projectId };
  if (location.kind === "project") {
    return { ...envSearch, ...projectSearch };
  }
  return { ...envSearch, ...projectSearch, folderId: location.folderId };
}

function parseStoredLocation(raw: unknown): SpaceLocation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;
  if (candidate.kind === "home") return { kind: "home" };
  if (!isEnvironmentId(candidate.environmentId)) return null;
  const projectId =
    candidate.projectId === null
      ? null
      : isProjectId(candidate.projectId)
        ? candidate.projectId
        : undefined;
  if (projectId === undefined) return null;
  if (candidate.kind === "project") {
    return {
      kind: "project",
      environmentId: candidate.environmentId,
      projectId,
    };
  }
  if (candidate.kind === "folder" && isSpaceFolderId(candidate.folderId)) {
    return {
      kind: "folder",
      environmentId: candidate.environmentId,
      projectId,
      folderId: candidate.folderId,
    };
  }
  return null;
}

export function saveSpaceReturnLocation(location: SpaceLocation): void {
  memoryReturnLocation = location;
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(RETURN_STORAGE_KEY, JSON.stringify(location));
  } catch {
    // Ignore storage quota or private-mode restrictions; memoryReturnLocation still serves this tab.
  }
}

export function clearSpaceReturnLocation(): void {
  memoryReturnLocation = null;
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.removeItem(RETURN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

export function readSpaceReturnSearch(
  primaryEnvironmentId: EnvironmentId | null,
): SpaceRouteSearch {
  let saved = memoryReturnLocation;
  if (!saved && typeof sessionStorage !== "undefined") {
    try {
      const raw = sessionStorage.getItem(RETURN_STORAGE_KEY);
      if (raw) {
        saved = parseStoredLocation(JSON.parse(raw) as unknown);
      }
    } catch {
      saved = null;
    }
  }
  if (!saved) return {};
  return spaceLocationToSearch(saved, primaryEnvironmentId);
}

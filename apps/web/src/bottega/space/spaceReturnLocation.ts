/**
 * [INPUT]: Space route search parameters, active SpaceLocation, and primary environment ID.
 * [OUTPUT]: Shared Space URL search serialization/parsing and per-navigation return-location query param helpers.
 * [POS]: Coordinates URL-backed folder navigation and per-history-entry Back navigation between _chat.apps_.space.tsx, SpacePage, SpaceArtifactPage, and AppPage.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { SpaceFolderId } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import type { SpaceLocation } from "./spaceFolders.logic";

const isEnvironmentId = Schema.is(EnvironmentId);
const isProjectId = Schema.is(ProjectId);
const isSpaceFolderId = Schema.is(SpaceFolderId);

export interface SpaceRouteSearch {
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly projectGroup?: string | undefined;
  readonly personal?: true | undefined;
  readonly folderId?: SpaceFolderId | undefined;
}

export interface SpaceReturnSearchParams {
  readonly spaceEnv?: EnvironmentId | undefined;
  readonly spaceProjectId?: ProjectId | undefined;
  readonly spaceProjectGroup?: string | undefined;
  readonly spacePersonal?: true | undefined;
  readonly spaceFolderId?: SpaceFolderId | undefined;
}

export type SpaceRouteLocation =
  | { readonly kind: "home" }
  | {
      readonly kind: "project";
      readonly projectGroup?: string;
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
    }
  | {
      readonly kind: "folder";
      readonly projectGroup?: string;
      readonly environmentId: EnvironmentId;
      /** Undefined when the URL specified folderId without projectId or personal=true. */
      readonly projectId?: ProjectId | null | undefined;
      readonly folderId: SpaceFolderId;
    };

export function parseSpaceRouteLocation(
  search: SpaceRouteSearch,
  primaryEnvironmentId: EnvironmentId | null,
): SpaceRouteLocation {
  const envId = search.environmentId ?? primaryEnvironmentId;
  if (!envId) return { kind: "home" };
  const scope = search.projectGroup ? { projectGroup: search.projectGroup } : {};
  if (search.folderId) {
    const projectId: ProjectId | null | undefined = search.personal
      ? null
      : search.projectId !== undefined
        ? search.projectId
        : undefined;
    return {
      ...scope,
      kind: "folder",
      environmentId: envId,
      ...(projectId !== undefined ? { projectId } : {}),
      folderId: search.folderId,
    };
  }
  if (search.personal) {
    return { ...scope, kind: "project", environmentId: envId, projectId: null };
  }
  if (search.projectId) {
    return { ...scope, kind: "project", environmentId: envId, projectId: search.projectId };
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
  const envSearch = {
    ...(location.environmentId === primaryEnvironmentId
      ? {}
      : { environmentId: location.environmentId }),
    ...(location.projectGroup ? { projectGroup: location.projectGroup } : {}),
  };
  const projectSearch =
    location.projectId === null ? { personal: true as const } : { projectId: location.projectId };
  if (location.kind === "project") {
    return { ...envSearch, ...projectSearch };
  }
  return { ...envSearch, ...projectSearch, folderId: location.folderId };
}

export function validateSpaceReturnParams(value: Record<string, unknown>): SpaceReturnSearchParams {
  return {
    ...(isEnvironmentId(value.spaceEnv) ? { spaceEnv: value.spaceEnv } : {}),
    ...(isProjectId(value.spaceProjectId) ? { spaceProjectId: value.spaceProjectId } : {}),
    ...(typeof value.spaceProjectGroup === "string" && value.spaceProjectGroup.length > 0
      ? { spaceProjectGroup: value.spaceProjectGroup }
      : {}),
    ...(value.spacePersonal === true || value.spacePersonal === "true"
      ? { spacePersonal: true as const }
      : {}),
    ...(isSpaceFolderId(value.spaceFolderId) ? { spaceFolderId: value.spaceFolderId } : {}),
  };
}

export function spaceSearchToReturnParams(search: SpaceRouteSearch): SpaceReturnSearchParams {
  return {
    ...(search.environmentId !== undefined ? { spaceEnv: search.environmentId } : {}),
    ...(search.projectId !== undefined ? { spaceProjectId: search.projectId } : {}),
    ...(search.projectGroup ? { spaceProjectGroup: search.projectGroup } : {}),
    ...(search.personal ? { spacePersonal: true as const } : {}),
    ...(search.folderId !== undefined ? { spaceFolderId: search.folderId } : {}),
  };
}

export function spaceLocationToReturnParams(
  location: SpaceLocation,
  primaryEnvironmentId: EnvironmentId | null,
): SpaceReturnSearchParams {
  return spaceSearchToReturnParams(spaceLocationToSearch(location, primaryEnvironmentId));
}

export function returnParamsToSpaceSearch(params: SpaceReturnSearchParams): SpaceRouteSearch {
  return {
    ...(params.spaceEnv !== undefined ? { environmentId: params.spaceEnv } : {}),
    ...(params.spaceProjectId !== undefined ? { projectId: params.spaceProjectId } : {}),
    ...(params.spaceProjectGroup ? { projectGroup: params.spaceProjectGroup } : {}),
    ...(params.spacePersonal ? { personal: true as const } : {}),
    ...(params.spaceFolderId !== undefined ? { folderId: params.spaceFolderId } : {}),
  };
}

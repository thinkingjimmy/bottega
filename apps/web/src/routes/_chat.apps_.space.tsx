/**
 * [INPUT]: The authenticated chat shell, optional Space folder URL search params, and SpacePage.
 * [OUTPUT]: The /apps/space workspace route with URL-backed project and folder drill-down navigation.
 * [POS]: Entry point for the Space creation workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { SpaceFolderId } from "@t3tools/contracts/bottega";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { SpacePage } from "../bottega/space/SpacePage";
import type { SpaceLocation } from "../bottega/space/spaceFolders.logic";
import {
  parseSpaceRouteLocation,
  spaceLocationToSearch,
  type SpaceRouteSearch,
} from "../bottega/space/spaceReturnLocation";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";

const isEnvironmentId = Schema.is(EnvironmentId);
const isProjectId = Schema.is(ProjectId);
const isSpaceFolderId = Schema.is(SpaceFolderId);

function SpaceRouteComponent() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const location = parseSpaceRouteLocation(search, primaryEnvironmentId);

  function handleLocationChange(next: SpaceLocation, options?: { readonly replace?: boolean }) {
    void navigate({
      to: "/apps/space",
      search: spaceLocationToSearch(next, primaryEnvironmentId),
      ...(options?.replace ? { replace: true } : {}),
    });
  }

  return <SpacePage location={location} onLocationChange={handleLocationChange} />;
}

export const Route = createFileRoute("/_chat/apps_/space")({
  validateSearch: (value: Record<string, unknown>): SpaceRouteSearch => ({
    ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    ...(isProjectId(value.projectId) ? { projectId: value.projectId } : {}),
    ...(typeof value.projectGroup === "string" && value.projectGroup.length > 0
      ? { projectGroup: value.projectGroup }
      : {}),
    ...(value.personal === true || value.personal === "true" ? { personal: true as const } : {}),
    ...(isSpaceFolderId(value.folderId) ? { folderId: value.folderId } : {}),
  }),
  component: SpaceRouteComponent,
});

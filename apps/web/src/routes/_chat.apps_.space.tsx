/**
 * [INPUT]: The authenticated chat shell, optional Space folder URL search params, and SpacePage.
 * [OUTPUT]: The /apps/space workspace route with URL-backed project and folder drill-down navigation.
 * [POS]: Entry point for the Space creation workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { EnvironmentId, ProjectId, SpaceFolderId } from "@t3tools/contracts";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { SpacePage } from "../bottega/space/SpacePage";
import type { SpaceLocation } from "../bottega/space/spaceFolders.logic";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";

const isEnvironmentId = Schema.is(EnvironmentId);
const isProjectId = Schema.is(ProjectId);
const isSpaceFolderId = Schema.is(SpaceFolderId);

interface SpaceRouteSearch {
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly personal?: true | undefined;
  readonly folderId?: SpaceFolderId | undefined;
}

function SpaceRouteComponent() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const envId = search.environmentId ?? primaryEnvironmentId;

  const location: SpaceLocation = (() => {
    if (!envId) return { kind: "home" };
    if (search.folderId) {
      return {
        kind: "folder",
        environmentId: envId,
        projectId: search.personal ? null : (search.projectId ?? null),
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
  })();

  function handleLocationChange(next: SpaceLocation) {
    if (next.kind === "home") {
      void navigate({ to: "/apps/space", search: {} });
      return;
    }
    const envSearch =
      next.environmentId === primaryEnvironmentId ? {} : { environmentId: next.environmentId };
    const projectSearch =
      next.projectId === null ? { personal: true as const } : { projectId: next.projectId };
    if (next.kind === "project") {
      void navigate({
        to: "/apps/space",
        search: { ...envSearch, ...projectSearch },
      });
      return;
    }
    void navigate({
      to: "/apps/space",
      search: { ...envSearch, ...projectSearch, folderId: next.folderId },
    });
  }

  return <SpacePage location={location} onLocationChange={handleLocationChange} />;
}

export const Route = createFileRoute("/_chat/apps_/space")({
  validateSearch: (value: Record<string, unknown>): SpaceRouteSearch => ({
    ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    ...(isProjectId(value.projectId) ? { projectId: value.projectId } : {}),
    ...(value.personal === true || value.personal === "true" ? { personal: true as const } : {}),
    ...(isSpaceFolderId(value.folderId) ? { folderId: value.folderId } : {}),
  }),
  component: SpaceRouteComponent,
});

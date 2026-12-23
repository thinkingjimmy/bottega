/**
 * [INPUT]: A directory entry and optional project and environment identifiers.
 * [OUTPUT]: The authenticated /apps/catalog/:entry route.
 * [POS]: Routes directory navigation to a built-in entry or a published App.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { AppDirectoryDetails } from "../bottega/directory/AppDirectoryDetails";

const isEnvironment = Schema.is(EnvironmentId);
const isProject = Schema.is(ProjectId);

export const Route = createFileRoute("/_chat/apps_/catalog/$entry")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(isEnvironment(search.environmentId) ? { environmentId: search.environmentId } : {}),
    ...(isProject(search.projectId) ? { projectId: search.projectId } : {}),
  }),
  component: () => {
    const { environmentId, projectId } = Route.useSearch();
    return (
      <AppDirectoryDetails
        entry={Route.useParams().entry}
        {...(environmentId ? { environmentId } : {})}
        {...(projectId ? { projectId } : {})}
      />
    );
  },
});

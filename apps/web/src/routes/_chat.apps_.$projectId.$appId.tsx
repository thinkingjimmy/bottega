/**
 * [INPUT]: The project and App IDs from the authenticated route.
 * [OUTPUT]: The /apps/:projectId/:appId route.
 * [POS]: Mounts a published App as a full workspace page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { AppPage } from "../bottega/apps/AppPage";
import {
  returnParamsToSpaceSearch,
  validateSpaceReturnParams,
} from "../bottega/space/spaceReturnLocation";

const isEnvironmentId = Schema.is(EnvironmentId);

export const Route = createFileRoute("/_chat/apps_/$projectId/$appId")({
  validateSearch: (value: Record<string, unknown>) => ({
    ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    ...(typeof value.route === "string" && value.route.length <= 2_000
      ? { route: value.route }
      : {}),
    ...(value.from === "space" ? { from: "space" as const } : {}),
    ...validateSpaceReturnParams(value),
  }),
  component: () => {
    const { projectId, appId } = Route.useParams();
    const { environmentId, route, from, spaceEnv, spaceProjectId, spacePersonal, spaceFolderId } =
      Route.useSearch();
    return (
      <AppPage
        app={{ projectId: ProjectId.make(projectId), appId }}
        environmentId={environmentId}
        route={route}
        fromSpace={from === "space"}
        spaceReturnSearch={
          from === "space"
            ? returnParamsToSpaceSearch({
                spaceEnv,
                spaceProjectId,
                spacePersonal,
                spaceFolderId,
              })
            : undefined
        }
      />
    );
  },
});

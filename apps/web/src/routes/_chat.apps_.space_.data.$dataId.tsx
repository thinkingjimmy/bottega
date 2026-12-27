/**
 * [INPUT]: Isolated App dataset ID param and optional environmentId / Space return search params.
 * [OUTPUT]: The /apps/space/data/:dataId full-page dataset management route.
 * [POS]: Opens an isolated appData dataset from Space without requiring any project.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { AppDataId } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { SpaceAppDataPage } from "../bottega/space/SpaceAppDataPage";
import {
  returnParamsToSpaceSearch,
  validateSpaceReturnParams,
} from "../bottega/space/spaceReturnLocation";

const isEnvironmentId = Schema.is(EnvironmentId);
const isAppDataId = Schema.is(AppDataId);

export const Route = createFileRoute("/_chat/apps_/space_/data/$dataId")({
  validateSearch: (value: Record<string, unknown>) => ({
    ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    ...(value.from === "space" ? { from: "space" as const } : {}),
    ...validateSpaceReturnParams(value),
  }),
  component: () => {
    const { dataId } = Route.useParams();
    const { environmentId, from, ...returnParams } = Route.useSearch();
    if (!isAppDataId(dataId)) return null;
    return (
      <SpaceAppDataPage
        dataId={dataId}
        environmentId={environmentId}
        fromSpace={from === "space"}
        spaceReturnSearch={from === "space" ? returnParamsToSpaceSearch(returnParams) : undefined}
      />
    );
  },
});

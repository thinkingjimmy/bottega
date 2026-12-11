/**
 * [INPUT]: Open Artifact ID param and optional environmentId and entry source search params.
 * [OUTPUT]: The /apps/space/artifact/:artifactId full-page workbench route.
 * [POS]: Opens an Open Artifact full-page from Space (with back bar) or from a pinned sidebar entry (without back bar).
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { EnvironmentId, OpenArtifactId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { SpaceArtifactPage } from "../bottega/space/SpaceArtifactPage";

const isEnvironmentId = Schema.is(EnvironmentId);
const isOpenArtifactId = Schema.is(OpenArtifactId);

export const Route = createFileRoute("/_chat/apps_/space_/artifact/$artifactId")({
  validateSearch: (value: Record<string, unknown>) => ({
    ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    ...(value.from === "space" ? { from: "space" as const } : {}),
  }),
  component: () => {
    const { artifactId } = Route.useParams();
    const { environmentId, from } = Route.useSearch();
    if (!isOpenArtifactId(artifactId)) return null;
    return (
      <SpaceArtifactPage
        artifactId={artifactId}
        environmentId={environmentId}
        fromSpace={from === "space"}
      />
    );
  },
});

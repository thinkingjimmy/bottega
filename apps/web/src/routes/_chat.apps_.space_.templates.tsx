/**
 * [INPUT]: Optional `environmentId` and `template` slug search params and `SpaceTemplatesPage`.
 * [OUTPUT]: The `/apps/space/templates` Official Templates marketplace route inside the authenticated chat shell.
 * [POS]: Entry point for browsing, installing, updating, uninstalling, and using official Open Artifact templates.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createFileRoute } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { SpaceTemplatesPage } from "../bottega/space/templates/SpaceTemplatesPage";

const isEnvironmentId = Schema.is(EnvironmentId);

export interface SpaceTemplatesRouteSearch {
  readonly environmentId?: EnvironmentId | undefined;
  readonly template?: string | undefined;
}

function SpaceTemplatesRouteComponent() {
  const { environmentId, template } = Route.useSearch();
  return <SpaceTemplatesPage initialEnvironmentId={environmentId} initialTemplateSlug={template} />;
}

export const Route = createFileRoute("/_chat/apps_/space_/templates")({
  validateSearch: (value: Record<string, unknown>): SpaceTemplatesRouteSearch => ({
    ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    ...(typeof value.template === "string" && value.template.trim().length > 0
      ? { template: value.template.trim() }
      : {}),
  }),
  component: SpaceTemplatesRouteComponent,
});

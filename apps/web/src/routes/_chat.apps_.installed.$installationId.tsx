/**
 * [INPUT]: Installed App ID path param and optional environmentId search param.
 * [OUTPUT]: The /apps/installed/:installationId route mounting InstalledAppPage.
 * [POS]: Entry route for installed external Apps; Desktop runs the sandboxed App, while Web/Mobile safely render Bottega's built-in Space viewer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { InstalledAppId } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { InstalledAppPage } from "../bottega/apps/InstalledAppPage";

const isEnvironmentId = Schema.is(EnvironmentId);
const isInstalledAppId = Schema.is(InstalledAppId);

export const Route = createFileRoute("/_chat/apps_/installed/$installationId")({
  validateSearch: (value: Record<string, unknown>) =>
    isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {},
  component: () => {
    const { installationId } = Route.useParams();
    const { environmentId } = Route.useSearch();
    if (!isInstalledAppId(installationId)) return null;
    return <InstalledAppPage installationId={installationId} environmentId={environmentId} />;
  },
});

/**
 * [INPUT]: Installed App ID path param and optional environmentId and bindingId search params.
 * [OUTPUT]: The /apps/installed/:installationId route mounting InstalledAppPage.
 * [POS]: Entry route for installed external Apps; Desktop runs the sandboxed App, while Web/Mobile safely render Bottega's built-in Space viewer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { InstalledAppId } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
// bottega: A project binding is resolved anew for each desktop connection.
import { InstalledProjectPage } from "../bottega/apps/InstalledProjectPage";
import { InstalledAppPage } from "../bottega/apps/InstalledAppPage";
import { isElectron } from "../env";

const isEnvironmentId = Schema.is(EnvironmentId);
const isInstalledAppId = Schema.is(InstalledAppId);

export const Route = createFileRoute("/_chat/apps_/installed/$installationId")({
  validateSearch: (value: Record<string, unknown>) => ({
    ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    ...(typeof value.bindingId === "string" ? { bindingId: value.bindingId } : {}),
  }),
  component: () => {
    const { installationId } = Route.useParams();
    const { environmentId, bindingId } = Route.useSearch();
    if (!isInstalledAppId(installationId)) return null;
    if (bindingId !== undefined)
      return (
        <InstalledProjectPage
          installationId={installationId}
          environmentId={environmentId}
          bindingId={bindingId}
        />
      );
    // Desktop keeps the installed App outside the changing route outlet.
    return isElectron ? null : (
      <InstalledAppPage installationId={installationId} environmentId={environmentId} />
    );
  },
});

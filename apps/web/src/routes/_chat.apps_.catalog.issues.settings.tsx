/**
 * [INPUT]: An Issue settings URL with an optional scope.
 * [OUTPUT]: The authenticated Issue App settings route.
 * [POS]: Opens from the Issues toolbar, App listing, and settings search.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { DeveloperAppSettings } from "~/bottega/directory/settings/DeveloperAppSettings";
import { IssueAppSettings } from "~/bottega/directory/settings/IssueAppSettings";
import { requireVisibleFeature } from "~/bottega/featureVisibility";
import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "~/components/settings/settingsScopeNavigation";

export const Route = createFileRoute("/_chat/apps_/catalog/issues/settings")({
  beforeLoad: requireVisibleFeature("issues"),
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  component: () => (
    <DeveloperAppSettings entry="issues" search={Route.useSearch()}>
      <IssueAppSettings />
    </DeveloperAppSettings>
  ),
});

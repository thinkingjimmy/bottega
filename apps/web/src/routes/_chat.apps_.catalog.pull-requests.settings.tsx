/**
 * [INPUT]: A Pull Requests settings URL with an optional scope.
 * [OUTPUT]: The authenticated Pull Requests App settings route.
 * [POS]: Opens from the Pull Requests toolbar, App listing, and settings search.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { DeveloperAppSettings } from "~/bottega/directory/settings/DeveloperAppSettings";
import { PullRequestAppSettings } from "~/bottega/directory/settings/PullRequestAppSettings";
import { requireVisibleFeature } from "~/bottega/featureVisibility";
import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "~/components/settings/settingsScopeNavigation";

export const Route = createFileRoute("/_chat/apps_/catalog/pull-requests/settings")({
  beforeLoad: requireVisibleFeature("pull-requests"),
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  component: () => (
    <DeveloperAppSettings entry="pull-requests" search={Route.useSearch()}>
      <PullRequestAppSettings />
    </DeveloperAppSettings>
  ),
});

/**
 * [INPUT]: Package ID path param and optional exact version / environmentId query params.
 * [OUTPUT]: The /apps/install/:packageId confirmation route for official allowlisted App packages.
 * [POS]: Target route for `bottega://apps/install/<pkg>` deep links and pasted links in the Apps directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { InstalledAppPackageId, InstalledAppVersion } from "@t3tools/contracts/bottega";
import { normalizeAppInstallVersion } from "@t3tools/shared/bottega/appInstallLinks";
import * as Schema from "effect/Schema";
import { InstalledAppInstallPage } from "../bottega/apps/InstalledAppInstallPage";

const isEnvironmentId = Schema.is(EnvironmentId);
const isPackageId = Schema.is(InstalledAppPackageId);
const isVersion = Schema.is(InstalledAppVersion);

export const Route = createFileRoute("/_chat/apps_/install/$packageId")({
  validateSearch: (value: Record<string, unknown>) => {
    const rawVersion =
      typeof value.version === "string" ? normalizeAppInstallVersion(value.version) : null;
    return {
      ...(rawVersion && isVersion(rawVersion) ? { version: rawVersion } : {}),
      ...(isEnvironmentId(value.environmentId) ? { environmentId: value.environmentId } : {}),
    };
  },
  component: () => {
    const { packageId } = Route.useParams();
    const { version, environmentId } = Route.useSearch();
    if (!isPackageId(packageId)) return null;
    return (
      <InstalledAppInstallPage
        packageId={packageId}
        version={version}
        environmentId={environmentId}
      />
    );
  },
});

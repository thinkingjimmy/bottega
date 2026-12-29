/**
 * [INPUT]: Host App catalogs across connected environments and feature-visibility predicates.
 * [OUTPUT]: Pure published project App listings and visible developer entries for the mobile Apps directory.
 * [POS]: Decouples mobile Apps directory filtering and sorting from React Native UI rendering.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppSummary } from "@t3tools/contracts/bottega";

import type { HostBaseCatalogSnapshot } from "./spaceScreen.logic";

export interface DirectoryPublishedAppEntry {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly appId: string;
  readonly name: string;
  readonly icon: string;
  readonly description: string;
  readonly projectName: string;
  readonly pinned: boolean;
}

export type MobileDeveloperAppId = "pullRequests" | "issues";

export function collectPublishedDirectoryApps(
  catalogs: ReadonlyArray<HostBaseCatalogSnapshot>,
): readonly DirectoryPublishedAppEntry[] {
  const entries: DirectoryPublishedAppEntry[] = [];
  const seen = new Set<string>();

  for (const { environmentId, apps } of catalogs) {
    for (const app of apps) {
      if (app.builtIn) continue;
      const key = `${environmentId}:${app.projectId}:${app.appId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        key,
        environmentId,
        projectId: app.projectId,
        appId: app.appId,
        name: app.name,
        icon: app.icon,
        description: app.description,
        projectName: app.projectName,
        pinned: app.pinned,
      });
    }
  }

  return entries.sort(
    (left, right) =>
      left.projectName.localeCompare(right.projectName) ||
      left.name.localeCompare(right.name) ||
      left.key.localeCompare(right.key),
  );
}

export function resolveVisibleDeveloperApps(
  isHiddenFeature: (feature: "pull-requests" | "issues") => boolean,
): readonly MobileDeveloperAppId[] {
  const entries: MobileDeveloperAppId[] = [];
  if (!isHiddenFeature("pull-requests")) entries.push("pullRequests");
  if (!isHiddenFeature("issues")) entries.push("issues");
  return entries;
}

export function extractBaseAppSummary(
  apps: ReadonlyArray<AppSummary>,
  projectId: ProjectId,
): AppSummary | undefined {
  return apps.find((app) => app.builtIn && app.projectId === projectId);
}

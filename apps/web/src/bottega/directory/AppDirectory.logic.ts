/**
 * [INPUT]: Environment IDs and their live App catalog results.
 * [OUTPUT]: Published Apps and Base tables from each environment.
 * [POS]: Catalog rules shared by the App directory and Base workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type AppSummary } from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";

export function directoryEnvironmentIds(
  primary: EnvironmentId | null,
  connected: ReadonlyArray<EnvironmentId>,
): ReadonlyArray<EnvironmentId> {
  return [...new Set(primary ? [primary, ...connected] : connected)];
}

export function directoryCatalogGroups(
  environments: ReadonlyArray<EnvironmentId>,
  results: ReadonlyArray<AsyncResult.AsyncResult<ReadonlyArray<AppSummary>, unknown>>,
) {
  const groups = environments.map((environmentId, index) => {
    const result = results[index]!;
    const apps = AsyncResult.getOrElse(result, () => []);
    return {
      environmentId,
      publishedApps: apps.filter((app) => !app.builtIn),
      baseProjects: apps.flatMap((app) =>
        app.appId === BOTTEGA_BASE_APP_ID && app.baseTables?.length
          ? [{ app, tables: app.baseTables }]
          : [],
      ),
      pending: result._tag === "Initial",
      failed: result._tag === "Failure",
    };
  });
  return {
    groups,
    hasBaseTables: groups.some(({ baseProjects }) => baseProjects.length > 0),
  };
}

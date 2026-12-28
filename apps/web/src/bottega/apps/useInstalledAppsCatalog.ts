/**
 * [INPUT]: Connected environments with orchestration read scope and `installedApps.list` RPC queries.
 * [OUTPUT]: Multi-environment installed Apps catalog retaining each installation's owning environmentId and optional computer label.
 * [POS]: Shared by InstalledAppsSection in /apps and SidebarInstalledApps so Apps installed on secondary connected computers appear everywhere.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { InstalledAppSummary, InstalledProjectSummary } from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds, useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";
import { directoryEnvironmentIds } from "../directory/AppDirectory.logic";
import { installedAppsList } from "./appRpc";

export interface ScopedInstalledAppSummary {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel?: string | undefined;
  readonly app: InstalledAppSummary;
}

const listedInstalledApps = environmentAtomList("bottega:apps:installed-list", (environmentId) =>
  installedAppsList({ environmentId, input: {} }),
);

export function useInstalledAppsCatalog(): {
  readonly projectEntries: readonly {
    environmentId: EnvironmentId;
    app: InstalledProjectSummary;
  }[];
  readonly entries: readonly ScopedInstalledAppSummary[];
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly multiEnvironment: boolean;
} {
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const connected = useConnectedEnvironmentIds();
  const candidates = directoryEnvironmentIds(primaryEnvironmentId, connected);
  const readable = useEnvironmentsWithScope(
    candidates.map((environmentId) => ({ environmentId })),
    AuthOrchestrationReadScope,
  );
  const environments = candidates.filter((environmentId) => readable.has(environmentId));
  const results = useAtomValue(listedInstalledApps(environmentIdsKey(environments)));
  const { environments: presentations } = useEnvironments();
  const labels = new Map(presentations.map((env) => [env.environmentId, env.label]));
  const multiEnvironment = environments.length > 1;

  const entries: ScopedInstalledAppSummary[] = [];
  const projectEntries: Array<{ environmentId: EnvironmentId; app: InstalledProjectSummary }> = [];
  for (let index = 0; index < environments.length; index += 1) {
    const environmentId = environments[index]!;
    const result = results[index]!;
    const data = AsyncResult.getOrElse(result, () => ({ apps: [] }));
    const environmentLabel = multiEnvironment ? labels.get(environmentId) : undefined;
    if ("projectApps" in data)
      for (const app of data.projectApps ?? []) projectEntries.push({ app, environmentId });
    for (const app of data.apps) {
      entries.push({
        environmentId,
        ...(environmentLabel ? { environmentLabel } : {}),
        app,
      });
    }
  }

  return {
    entries,
    projectEntries,
    primaryEnvironmentId,
    multiEnvironment,
  };
}

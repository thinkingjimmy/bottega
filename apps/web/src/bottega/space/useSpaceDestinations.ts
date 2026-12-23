/**
 * [INPUT]: The creation kind, optional parent folder, connected hosts and project permissions.
 * [OUTPUT]: Writable Space destinations with distinct labels for same-name checkouts.
 * [POS]: Shared project picker data for new items and folders in Space.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";

import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";

import { spaceProjectFilterKey } from "./spaceFeed.logic";
import type { ScopedSpaceFolder } from "./spaceFolders.logic";
import type { SpaceCreationTypeId } from "./spaceTypes";

export function useSpaceDestinations(
  type: SpaceCreationTypeId | "folder",
  folder?: ScopedSpaceFolder | null,
) {
  const gt = useGT();
  const projects = useProjects();
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const { environments } = useEnvironments();
  const writable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const hosts = environments
    .filter((host) => host.connection.phase === "connected" && writable.has(host.environmentId))
    .toSorted((a, b) => Number(b.environmentId === primary) - Number(a.environmentId === primary));

  const destinations = hosts.flatMap(({ environmentId, label }) => {
    const withHost = (name: string) => (environments.length > 1 ? `${name} · ${label}` : name);
    const available = projects
      .filter(
        (project) =>
          project.environmentId === environmentId &&
          (!project.isScratch ||
            type === "base" ||
            (folder?.environmentId === environmentId && folder.projectId === project.id)),
      )
      .toSorted((a, b) => Number(Boolean(a.isScratch)) - Number(Boolean(b.isScratch)));
    const titleCounts = new Map<string, number>();
    for (const project of available) {
      titleCounts.set(project.title, (titleCounts.get(project.title) ?? 0) + 1);
    }
    const options = available.map((project) => {
      const shortLabel = project.isScratch ? gt`Uncategorized` : project.title;
      const name = withHost(shortLabel);
      return {
        value: spaceProjectFilterKey(environmentId, project.id),
        label:
          (titleCounts.get(project.title) ?? 0) > 1
            ? `${name} · ${project.workspaceRoot || project.id}`
            : name,
        shortLabel,
        environmentId,
        projectId: project.id as ProjectId | null,
      };
    });
    if (type === "base") return options;
    const personal = {
      value: `personal:${environmentId}`,
      label: withHost(gt`Uncategorized`),
      shortLabel: gt`Uncategorized`,
      environmentId,
      projectId: null as ProjectId | null,
    };
    return type === "folder" ? [...options, personal] : [personal, ...options];
  });

  return {
    destinations,
    writableConnectedEnvIds: new Set(hosts.map((host) => host.environmentId)),
  };
}

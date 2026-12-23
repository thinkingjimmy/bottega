/**
 * [INPUT]: Connected environments, Base table catalogs, Open Artifact lists, and local open-timestamp memory.
 * [OUTPUT]: Unified Space item list, loading/error states, and sidebar-pinned Open Artifact selectors.
 * [POS]: Shared data hook for the Space gallery, full-page artifact view, and pinned sidebar items.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { baseTableRoute, type OpenArtifactSummary } from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds, useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";
import { openArtifactList } from "../apps/appRpc";
import { useDirectoryCatalog } from "../directory/AppDirectory";
import { directoryEnvironmentIds } from "../directory/AppDirectory.logic";
import { spaceProjectFilterKey, type SpaceItem } from "./spaceFeed.logic";

const BASE_OPENED_STORAGE_KEY = "bottega.space.baseOpenedAt";

const listedOpenArtifacts = environmentAtomList("bottega:space:open-artifacts", (environmentId) =>
  openArtifactList({ environmentId, input: {} }),
);

function readBaseOpenedMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(BASE_OPENED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function recordBaseTableOpened(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  tableName: string,
) {
  try {
    const current = readBaseOpenedMap();
    const key = `${environmentId}:${projectId}:${tableName}`;
    current[key] = new Date().toISOString();
    const entries = Object.entries(current).slice(-200);
    window.localStorage.setItem(
      BASE_OPENED_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function useReadableEnvironments(): ReadonlyArray<EnvironmentId> {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const connected = useConnectedEnvironmentIds();
  const candidates = directoryEnvironmentIds(primary, connected);
  const readable = useEnvironmentsWithScope(
    candidates.map((environmentId) => ({ environmentId })),
    AuthOrchestrationReadScope,
  );
  return candidates.filter((environmentId) => readable.has(environmentId));
}

function useOpenArtifactGroups() {
  const environments = useReadableEnvironments();
  const results = useAtomValue(listedOpenArtifacts(environmentIdsKey(environments)));
  return environments.map((environmentId, index) => {
    const result = results[index]!;
    const data = AsyncResult.getOrElse(result, () => ({ artifacts: [] }));
    return {
      environmentId,
      artifacts: data.artifacts,
      pending: result._tag === "Initial",
      failed: result._tag === "Failure",
    };
  });
}

export function usePinnedOpenArtifacts(): ReadonlyArray<{
  readonly environmentId: EnvironmentId;
  readonly artifact: OpenArtifactSummary;
}> {
  const groups = useOpenArtifactGroups();
  return groups.flatMap(({ environmentId, artifacts }) =>
    artifacts
      .filter((artifact) => artifact.pinned)
      .map((artifact) => ({ environmentId, artifact })),
  );
}

export function useSpaceCatalog() {
  const { groups: directoryGroups } = useDirectoryCatalog();
  const artifactGroups = useOpenArtifactGroups();
  const { environments } = useEnvironments();

  const envLabels = new Map(environments.map((env) => [env.environmentId, env.label]));
  const multiEnvironment = Math.max(directoryGroups.length, artifactGroups.length) > 1;
  const baseOpenedMap = readBaseOpenedMap();
  const items: SpaceItem[] = [];

  for (const group of directoryGroups) {
    const environmentLabel = multiEnvironment ? envLabels.get(group.environmentId) : undefined;
    for (const { app, tables } of group.baseProjects) {
      for (const table of tables) {
        const openedKey = `${group.environmentId}:${app.projectId}:${table.name}`;
        items.push({
          kind: "base",
          id: `base:${group.environmentId}:${app.projectId}:${table.tableId ?? table.name}`,
          environmentId: group.environmentId,
          environmentLabel,
          projectId: app.projectId,
          projectName: app.projectName,
          projectKey: spaceProjectFilterKey(group.environmentId, app.projectId),
          app,
          ...(table.tableId ? { tableId: table.tableId } : {}),
          tableName: table.name,
          title: table.name,
          description: table.description,
          route: baseTableRoute(table.name),
          pinned: table.pinned,
          createdAt: table.createdAt ?? null,
          updatedAt: table.updatedAt ?? table.createdAt ?? null,
          openedAt: baseOpenedMap[openedKey] ?? null,
        });
      }
    }
  }

  for (const group of artifactGroups) {
    const environmentLabel = multiEnvironment ? envLabels.get(group.environmentId) : undefined;
    for (const artifact of group.artifacts) {
      items.push({
        kind: "artifact",
        id: `artifact:${group.environmentId}:${artifact.id}`,
        environmentId: group.environmentId,
        environmentLabel,
        artifactId: artifact.id,
        type: artifact.type,
        title: artifact.title,
        projectId: artifact.projectId,
        projectName: artifact.projectName,
        projectKey: spaceProjectFilterKey(group.environmentId, artifact.projectId),
        threadId: artifact.threadId,
        pinned: artifact.pinned,
        createdAt: artifact.createdAt,
        updatedAt: artifact.updatedAt,
        openedAt: artifact.openedAt,
        thumbnailUrl: artifact.thumbnailUrl,
      });
    }
  }

  return {
    items,
    multiEnvironment,
    pending:
      directoryGroups.some((group) => group.pending) ||
      artifactGroups.some((group) => group.pending),
    failed:
      directoryGroups.length > 0 &&
      directoryGroups.every((group) => group.failed) &&
      artifactGroups.every((group) => group.failed),
    connected: directoryGroups.length > 0 || artifactGroups.length > 0,
  };
}

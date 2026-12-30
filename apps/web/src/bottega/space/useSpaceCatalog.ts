/**
 * [INPUT]: Connected environments, Base table catalogs, Open Artifact lists, App dataset summaries, and local open-timestamp memory.
 * [OUTPUT]: Unified Space item list (including projectless appData datasets), loading/error states, and sidebar-pinned Open Artifact selectors.
 * [POS]: Shared data hook for the Space gallery, full-page artifact/dataset views, and pinned sidebar items.
 * [PROTOCOL]: Update this header when making changes.
 */

import { xTableLabel } from "@t3tools/client-runtime/bottega/base-access";
import { useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  baseTableRoute,
  type AppDataId,
  type OpenArtifactSummary,
} from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds, useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";
import { appDataList, openArtifactList } from "../apps/appRpc";
import { useDirectoryCatalog } from "../directory/AppDirectory";
import { directoryEnvironmentIds } from "../directory/AppDirectory.logic";
import { spaceProjectFilterKey, type SpaceItem } from "./spaceFeed.logic";

const BASE_OPENED_STORAGE_KEY = "bottega.space.baseOpenedAt";
const APP_DATA_OPENED_STORAGE_KEY = "bottega.space.appDataOpenedAt";

const listedOpenArtifacts = environmentAtomList("bottega:space:open-artifacts", (environmentId) =>
  openArtifactList({ environmentId, input: {} }),
);

const listedAppData = environmentAtomList("bottega:space:app-data", (environmentId) =>
  appDataList({ environmentId, input: {} }),
);

function readOpenedMap(storageKey: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function recordOpenedKey(storageKey: string, key: string) {
  try {
    const current = readOpenedMap(storageKey);
    current[key] = new Date().toISOString();
    const entries = Object.entries(current).slice(-200);
    window.localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function recordBaseTableOpened(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  tableName: string,
) {
  recordOpenedKey(BASE_OPENED_STORAGE_KEY, `${environmentId}:${projectId}:${tableName}`);
}

export function recordAppDataOpened(
  environmentId: EnvironmentId,
  dataId: AppDataId,
  tableId?: string,
) {
  recordOpenedKey(APP_DATA_OPENED_STORAGE_KEY, `${environmentId}:${dataId}:${tableId ?? ""}`);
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

function useAppDataGroups() {
  const environments = useReadableEnvironments();
  const results = useAtomValue(listedAppData(environmentIdsKey(environments)));
  return environments.map((environmentId, index) => {
    const result = results[index]!;
    const data = AsyncResult.getOrElse(result, () => ({ datasets: [] }));
    return {
      environmentId,
      datasets: data.datasets,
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
  const tableMessage = useMessages();
  const { groups: directoryGroups } = useDirectoryCatalog();
  const artifactGroups = useOpenArtifactGroups();
  const appDataGroups = useAppDataGroups();
  const { environments } = useEnvironments();

  const envLabels = new Map(environments.map((env) => [env.environmentId, env.label]));
  const multiEnvironment =
    Math.max(directoryGroups.length, artifactGroups.length, appDataGroups.length) > 1;
  const baseOpenedMap = readOpenedMap(BASE_OPENED_STORAGE_KEY);
  const appDataOpenedMap = readOpenedMap(APP_DATA_OPENED_STORAGE_KEY);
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

  for (const group of appDataGroups) {
    const environmentLabel = multiEnvironment ? envLabels.get(group.environmentId) : undefined;
    for (const dataset of group.datasets) {
      const visibleTables = dataset.tables.filter((table) => !table.hidden);
      for (const table of visibleTables.length ? visibleTables : [undefined]) {
        const totalVisibleRows = table?.rowCount ?? 0;
        const openedKey = `${group.environmentId}:${dataset.dataId}:${table?.tableId ?? ""}`;
        items.push({
          kind: "appData",
          id: `appData:${openedKey}`,
          tableId: table?.tableId,
          tableName: table?.name,
          datasetName: dataset.name,
          environmentId: group.environmentId,
          environmentLabel,
          dataId: dataset.dataId,
          appId: dataset.appId,
          title: table
            ? dataset.appId === "x-reader"
              ? xTableLabel(table.name, tableMessage)
              : table.name
            : dataset.name,
          description: [dataset.name, table?.description ?? dataset.description]
            .filter(Boolean)
            .join(" · "),
          projectId: null,
          projectName: null,
          projectKey: spaceProjectFilterKey(group.environmentId, null),
          pinned: false,
          createdAt: dataset.createdAt,
          updatedAt: dataset.updatedAt,
          openedAt: appDataOpenedMap[openedKey] ?? null,
          timeZone: dataset.timeZone,
          sizeBytes: dataset.sizeBytes,
          quotaBytes: dataset.quotaBytes,
          dataVersion: dataset.dataVersion,
          retentionPolicy: dataset.retentionPolicy,
          tables: dataset.tables,
          visibleTables: table ? [table] : [],
          totalVisibleRows,
          authorizedProjectCount: dataset.authorizedProjectCount,
        });
      }
    }
  }

  return {
    items,
    multiEnvironment,
    pending:
      directoryGroups.some((group) => group.pending) ||
      artifactGroups.some((group) => group.pending) ||
      appDataGroups.some((group) => group.pending),
    failed:
      directoryGroups.length > 0 &&
      directoryGroups.every((group) => group.failed) &&
      artifactGroups.every((group) => group.failed) &&
      appDataGroups.every((group) => group.failed),
    connected: directoryGroups.length > 0 || artifactGroups.length > 0 || appDataGroups.length > 0,
  };
}

/**
 * [INPUT]: Project move stream events, statuses, moved-out notices, persisted pinned shortcut records, and thread timeline turn items.
 * [OUTPUT]: Pure stream reducer, store snapshot merge and write-lock helpers, backward-compatible persisted pinned-card tableId helpers, and read-only thread/proposal classification for mobile.
 * [POS]: Unit-tested domain logic shared by mobile project move RPC, store, Pinned floor offline cache, AppWebView, AppRouteScreen, and thread views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
  type MovedOutProjectNotice,
  type ProjectMovePhase,
  type ProjectMoveStatus,
  type ProjectMoveStreamEvent,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";

import { collectPublishedDirectoryApps } from "../space/mobileAppsDirectory.logic";
import {
  buildPinnedFloorCards,
  type PinnedFloorCard,
  type PinnedFloorLabels,
} from "../space/pinnedFloor.logic";
import {
  buildBaseSpaceItems,
  mergeSpaceItems,
  type HostBaseCatalogSnapshot,
} from "../space/spaceScreen.logic";

export type ProjectMoveRequestItem = Extract<
  OrchestrationV2TurnItem,
  { readonly type: "project_move_request" }
>;

export interface ReducedMobileEnvProjectMoveState {
  readonly activeMovesByProject: Readonly<Record<string, ProjectMoveStatus>>;
  readonly completedPendingMovedOutByProject: Readonly<Record<string, ProjectMoveStatus>>;
  readonly movedOutByProject: Readonly<Record<string, MovedOutProjectNotice>>;
}

export const EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE: ReducedMobileEnvProjectMoveState = {
  activeMovesByProject: {},
  completedPendingMovedOutByProject: {},
  movedOutByProject: {},
};

export interface MobileProjectMoveStoreSnapshot {
  readonly activeMovesByKey: Readonly<Record<string, ProjectMoveStatus>>;
  readonly completedPendingMovedOutByKey: Readonly<Record<string, ProjectMoveStatus>>;
  readonly movedOutByKey: Readonly<Record<string, MovedOutProjectNotice>>;
}

export const EMPTY_MOBILE_PROJECT_MOVE_STORE_SNAPSHOT: MobileProjectMoveStoreSnapshot = {
  activeMovesByKey: {},
  completedPendingMovedOutByKey: {},
  movedOutByKey: {},
};

export function projectMoveScopeKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}:${projectId}`;
}

export function isActiveMovePhase(phase: ProjectMovePhase): boolean {
  return (
    phase === "fencing" ||
    phase === "staging" ||
    phase === "uploading" ||
    phase === "commit_pending" ||
    phase === "cancelling" ||
    phase === "finalizing"
  );
}

/**
 * True when an active transfer has entered post-commit recovery (cancellation or verification error).
 */
export function isMoveInRecovery(
  status: Pick<ProjectMoveStatus, "phase" | "cancelRequested" | "lastError" | "lastErrorCode">,
): boolean {
  if (status.phase === "cancelling") return true;
  if (status.phase !== "commit_pending") return false;
  return (
    status.cancelRequested ||
    status.lastErrorCode != null ||
    (typeof status.lastError === "string" && status.lastError.trim().length > 0)
  );
}

export type MobileProjectMoveRecoveryKind = "unknown" | "cancelling" | "revoked";

export function classifyMobileRecoveryKind(
  status: Pick<ProjectMoveStatus, "phase" | "cancelRequested" | "lastError" | "lastErrorCode">,
): MobileProjectMoveRecoveryKind | null {
  if (!isMoveInRecovery(status)) return null;
  if (
    status.lastErrorCode === "link_revoked" ||
    status.lastErrorCode === "unauthorized" ||
    status.lastErrorCode === "read_only_link"
  ) {
    return "revoked";
  }
  if (status.phase === "cancelling" || status.cancelRequested) {
    return "cancelling";
  }
  return "unknown";
}

/**
 * Reduces every `bottega.projectMove.subscribe` stream event inside Effect `Stream.scan`
 * so synchronous multi-event batches (`status(completed)` + `moved_out`) never drop events.
 */
export function reduceMobileProjectMoveStreamEvent(
  state: ReducedMobileEnvProjectMoveState,
  event: ProjectMoveStreamEvent,
): ReducedMobileEnvProjectMoveState {
  if (event.kind === "snapshot") {
    const activeMovesByProject: Record<string, ProjectMoveStatus> = {};
    for (const move of event.moves) {
      if (isActiveMovePhase(move.phase)) {
        activeMovesByProject[move.projectId] = move;
      }
    }
    const movedOutByProject: Record<string, MovedOutProjectNotice> = {};
    for (const notice of event.movedOut) {
      movedOutByProject[notice.projectId] = notice;
      delete activeMovesByProject[notice.projectId];
    }
    return {
      activeMovesByProject,
      completedPendingMovedOutByProject: {},
      movedOutByProject,
    };
  }

  if (event.kind === "status") {
    const { status } = event;
    const activeMovesByProject = { ...state.activeMovesByProject };
    const completedPendingMovedOutByProject = { ...state.completedPendingMovedOutByProject };
    if (isActiveMovePhase(status.phase)) {
      activeMovesByProject[status.projectId] = status;
      delete completedPendingMovedOutByProject[status.projectId];
    } else if (status.phase === "completed") {
      delete activeMovesByProject[status.projectId];
      if (!(status.projectId in state.movedOutByProject)) {
        completedPendingMovedOutByProject[status.projectId] = status;
      }
    } else {
      delete activeMovesByProject[status.projectId];
      delete completedPendingMovedOutByProject[status.projectId];
    }
    return {
      activeMovesByProject,
      completedPendingMovedOutByProject,
      movedOutByProject: state.movedOutByProject,
    };
  }

  // event.kind === "moved_out"
  const { notice } = event;
  const activeMovesByProject = { ...state.activeMovesByProject };
  const completedPendingMovedOutByProject = { ...state.completedPendingMovedOutByProject };
  delete activeMovesByProject[notice.projectId];
  delete completedPendingMovedOutByProject[notice.projectId];
  return {
    activeMovesByProject,
    completedPendingMovedOutByProject,
    movedOutByProject: {
      ...state.movedOutByProject,
      [notice.projectId]: notice,
    },
  };
}

/**
 * Replaces one environment's slice in the cross-environment store snapshot while keeping
 * all other environments untouched.
 */
export function mergeReducedMobileEnvState(
  snapshot: MobileProjectMoveStoreSnapshot,
  environmentId: EnvironmentId,
  reduced: ReducedMobileEnvProjectMoveState,
): MobileProjectMoveStoreSnapshot {
  const prefix = `${environmentId}:`;
  const activeMovesByKey: Record<string, ProjectMoveStatus> = {};
  const completedPendingMovedOutByKey: Record<string, ProjectMoveStatus> = {};
  const movedOutByKey: Record<string, MovedOutProjectNotice> = {};

  for (const [key, move] of Object.entries(snapshot.activeMovesByKey)) {
    if (!key.startsWith(prefix)) activeMovesByKey[key] = move;
  }
  for (const [key, move] of Object.entries(snapshot.completedPendingMovedOutByKey)) {
    if (!key.startsWith(prefix)) completedPendingMovedOutByKey[key] = move;
  }
  for (const [key, notice] of Object.entries(snapshot.movedOutByKey)) {
    if (!key.startsWith(prefix)) movedOutByKey[key] = notice;
  }

  for (const move of Object.values(reduced.activeMovesByProject)) {
    if (!isActiveMovePhase(move.phase)) continue;
    activeMovesByKey[projectMoveScopeKey(environmentId, move.projectId)] = move;
  }
  for (const move of Object.values(reduced.completedPendingMovedOutByProject)) {
    completedPendingMovedOutByKey[projectMoveScopeKey(environmentId, move.projectId)] = move;
  }
  for (const notice of Object.values(reduced.movedOutByProject)) {
    const key = projectMoveScopeKey(environmentId, notice.projectId);
    movedOutByKey[key] = notice;
    delete activeMovesByKey[key];
    delete completedPendingMovedOutByKey[key];
  }

  return { activeMovesByKey, completedPendingMovedOutByKey, movedOutByKey };
}

export function isProjectWriteLockedInSnapshot(
  snapshot: MobileProjectMoveStoreSnapshot,
  environmentId: EnvironmentId,
  projectId: ProjectId,
): boolean {
  const key = projectMoveScopeKey(environmentId, projectId);
  if (key in snapshot.movedOutByKey) return true;
  if (key in snapshot.completedPendingMovedOutByKey) return true;
  const active = snapshot.activeMovesByKey[key];
  return active !== undefined && isActiveMovePhase(active.phase);
}

/**
 * Combines host write permissions with the live project-move fence so open AppWebViews
 * immediately switch to read-only (`canWrite: false`) during a transfer or after move-out.
 */
export function isMobileAppWriteAllowed(
  baseCanWrite: boolean,
  writeLockedByMove: boolean,
): boolean {
  return baseCanWrite && !writeLockedByMove;
}

/**
 * Persisted offline shortcut snapshot for pinned Base tables and project Apps.
 * `tableId` is optional so records persisted before tableId tracking load smoothly.
 */
export interface PersistedPinnedAppEntry {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly appId: string;
  readonly route?: string | undefined;
  readonly tableId?: string | undefined;
  readonly tableName?: string | undefined;
  readonly title: string;
  readonly projectName: string;
  readonly environmentName?: string | undefined;
  readonly sortTimestamp: number;
}

const MAX_PERSISTED_PINNED_APP_ENTRIES = 64;

function trimOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parsePersistedPinnedAppEntries(
  raw: unknown,
): ReadonlyArray<PersistedPinnedAppEntry> {
  if (!Array.isArray(raw)) return [];
  const entries: PersistedPinnedAppEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const candidate = item as Record<string, unknown>;
    const key = trimOptionalString(candidate.key);
    const envRaw = trimOptionalString(candidate.environmentId);
    const projectRaw = trimOptionalString(candidate.projectId);
    const appId = trimOptionalString(candidate.appId);
    const title = trimOptionalString(candidate.title);
    if (!key || !envRaw || !projectRaw || !appId || !title || seen.has(key)) continue;
    seen.add(key);
    const route = trimOptionalString(candidate.route);
    const tableId = trimOptionalString(candidate.tableId);
    const tableName =
      trimOptionalString(candidate.tableName) ??
      (appId === BOTTEGA_BASE_APP_ID && route ? baseTableFromRoute(route) : undefined);
    const projectName =
      typeof candidate.projectName === "string" ? candidate.projectName.trim() : "";
    const environmentName = trimOptionalString(candidate.environmentName);
    const sortTimestamp =
      typeof candidate.sortTimestamp === "number" && Number.isFinite(candidate.sortTimestamp)
        ? candidate.sortTimestamp
        : 0;
    entries.push({
      key,
      environmentId: EnvironmentId.make(envRaw),
      projectId: ProjectId.make(projectRaw),
      appId,
      ...(route ? { route } : {}),
      ...(tableId ? { tableId } : {}),
      ...(tableName ? { tableName } : {}),
      title,
      projectName,
      ...(environmentName ? { environmentName } : {}),
      sortTimestamp,
    });
    if (entries.length >= MAX_PERSISTED_PINNED_APP_ENTRIES) break;
  }
  return entries;
}

/**
 * Extracts persisted pinned Base table, Base overview, and custom App entries directly from host
 * Base catalogs so shortcut persistence stays independent of Pinned overlay visibility.
 */
export function extractPersistedPinnedAppEntriesFromCatalogs(input: {
  readonly catalogs: ReadonlyArray<HostBaseCatalogSnapshot>;
  readonly environmentNames: ReadonlyMap<EnvironmentId, string>;
  readonly openedAtByKey?: ReadonlyMap<string, number> | undefined;
}): ReadonlyArray<PersistedPinnedAppEntry> {
  const entries: PersistedPinnedAppEntry[] = [];
  const seen = new Set<string>();
  const hostLabel = (environmentId: EnvironmentId) =>
    input.environmentNames.get(environmentId)?.trim() || undefined;

  for (const item of buildBaseSpaceItems(input.catalogs, input.openedAtByKey)) {
    if (!item.pinned || seen.has(item.key)) continue;
    seen.add(item.key);
    const environmentName = hostLabel(item.environmentId);
    const tableId = item.tableId?.trim() || undefined;
    entries.push({
      key: item.key,
      environmentId: item.environmentId,
      projectId: item.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute(item.tableName),
      ...(tableId ? { tableId } : {}),
      tableName: item.tableName,
      title: item.title,
      projectName: item.projectName,
      ...(environmentName ? { environmentName } : {}),
      sortTimestamp: Math.max(item.openedAt, item.updatedAt, item.createdAt),
    });
  }

  for (const { environmentId, apps } of input.catalogs) {
    const environmentName = hostLabel(environmentId);
    for (const app of apps) {
      if (app.appId !== BOTTEGA_BASE_APP_ID || !app.pinned) continue;
      const key = `base-app:${environmentId}:${app.projectId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        key,
        environmentId,
        projectId: app.projectId,
        appId: BOTTEGA_BASE_APP_ID,
        title: app.name.trim() || BOTTEGA_BASE_APP_ID,
        projectName: app.projectName,
        ...(environmentName ? { environmentName } : {}),
        sortTimestamp: input.openedAtByKey?.get(key) ?? 0,
      });
    }
  }

  for (const app of collectPublishedDirectoryApps(input.catalogs)) {
    if (!app.pinned) continue;
    const key = `app:${app.key}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const environmentName = hostLabel(app.environmentId);
    entries.push({
      key,
      environmentId: app.environmentId,
      projectId: app.projectId,
      appId: app.appId,
      title: app.name,
      projectName: app.projectName,
      ...(environmentName ? { environmentName } : {}),
      sortTimestamp: input.openedAtByKey?.get(key) ?? 0,
    });
  }

  return entries.slice(0, MAX_PERSISTED_PINNED_APP_ENTRIES);
}

/**
 * Updates persisted entries for environments whose live catalogs are settled while preserving
 * cached entries for offline or currently refreshing environments.
 */
export function mergePersistedPinnedAppEntriesFromCatalogs(input: {
  readonly existing: ReadonlyArray<PersistedPinnedAppEntry>;
  readonly catalogs: ReadonlyArray<HostBaseCatalogSnapshot>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly knownEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly environmentNames: ReadonlyMap<EnvironmentId, string>;
  readonly openedAtByKey?: ReadonlyMap<string, number> | undefined;
}): ReadonlyArray<PersistedPinnedAppEntry> {
  const readyCatalogs = input.catalogs.filter((catalog) =>
    input.readyEnvironmentIds.has(catalog.environmentId),
  );
  const liveEntries = extractPersistedPinnedAppEntriesFromCatalogs({
    catalogs: readyCatalogs,
    environmentNames: input.environmentNames,
    openedAtByKey: input.openedAtByKey,
  });
  const keptOffline = input.existing.filter(
    (entry) =>
      !input.readyEnvironmentIds.has(entry.environmentId) &&
      (input.knownEnvironmentIds.size === 0 || input.knownEnvironmentIds.has(entry.environmentId)),
  );
  const combined: PersistedPinnedAppEntry[] = [];
  const seen = new Set<string>();
  for (const entry of [...liveEntries, ...keptOffline]) {
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    combined.push(entry);
    if (combined.length >= MAX_PERSISTED_PINNED_APP_ENTRIES) break;
  }
  return combined;
}

export function upsertPersistedPinnedAppEntryInList(
  existing: ReadonlyArray<PersistedPinnedAppEntry>,
  entry: PersistedPinnedAppEntry,
): ReadonlyArray<PersistedPinnedAppEntry> {
  const next = [entry, ...existing.filter((candidate) => candidate.key !== entry.key)];
  return next.slice(0, MAX_PERSISTED_PINNED_APP_ENTRIES);
}

export function persistedPinnedEntriesEqual(
  left: ReadonlyArray<PersistedPinnedAppEntry>,
  right: ReadonlyArray<PersistedPinnedAppEntry>,
): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]!;
    const b = right[i]!;
    if (
      a.key !== b.key ||
      a.environmentId !== b.environmentId ||
      a.projectId !== b.projectId ||
      a.appId !== b.appId ||
      a.route !== b.route ||
      a.tableId !== b.tableId ||
      a.tableName !== b.tableName ||
      a.title !== b.title ||
      a.projectName !== b.projectName ||
      a.environmentName !== b.environmentName ||
      a.sortTimestamp !== b.sortTimestamp
    ) {
      return false;
    }
  }
  return true;
}

export interface PersistedPinnedAppShortcutMatch {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly appId: string;
  readonly tableId?: string | undefined;
  readonly tableName?: string | undefined;
  readonly route?: string | undefined;
}

function matchesPersistedPinnedAppShortcut(
  entry: PersistedPinnedAppEntry,
  target: PersistedPinnedAppShortcutMatch,
): boolean {
  if (
    entry.environmentId !== target.environmentId ||
    entry.projectId !== target.projectId ||
    entry.appId !== target.appId
  ) {
    return false;
  }

  if (entry.appId === BOTTEGA_BASE_APP_ID) {
    const entryTableId = entry.tableId?.trim() || undefined;
    const entryTableName =
      entry.tableName?.trim() || (entry.route ? baseTableFromRoute(entry.route) : undefined);
    const entryIsTable = entryTableId !== undefined || entryTableName !== undefined;

    const targetTableId = target.tableId?.trim() || undefined;
    const targetTableName =
      target.tableName?.trim() || (target.route ? baseTableFromRoute(target.route) : undefined);
    const targetIsTable = targetTableId !== undefined || targetTableName !== undefined;

    if (entryIsTable !== targetIsTable) return false;
    if (!entryIsTable && !targetIsTable) return true;

    if (entryTableId !== undefined && targetTableId !== undefined) {
      return entryTableId === targetTableId;
    }
    if (entryTableName !== undefined && targetTableName !== undefined) {
      return entryTableName === targetTableName;
    }
    return false;
  }

  const entryRoute = entry.route?.trim() || undefined;
  const targetRoute = target.route?.trim() || undefined;
  if (entryRoute !== undefined && targetRoute !== undefined) {
    return entryRoute === targetRoute;
  }
  return entryRoute === undefined;
}

/**
 * Removes one relocated or unpinned shortcut from the offline pinned cache by exact shortcut
 * identity, keeping sibling Base tables, Base overviews, and other project Apps intact.
 */
export function pruneRelocatedPersistedPinnedAppEntry(
  existing: ReadonlyArray<PersistedPinnedAppEntry>,
  source: PersistedPinnedAppShortcutMatch,
): ReadonlyArray<PersistedPinnedAppEntry> {
  return existing.filter((entry) => !matchesPersistedPinnedAppShortcut(entry, source));
}

function formatOfflineCardSubtitle(input: {
  readonly projectName: string;
  readonly environmentName: string;
  readonly multiHost: boolean;
}): string {
  const project = input.projectName.trim();
  const host = input.environmentName.trim();
  if (project.length > 0) {
    return input.multiHost && host.length > 0 && host !== project
      ? `${project} · ${host}`
      : project;
  }
  return host;
}

/**
 * Projects persisted pinned app/Base entries belonging to offline/unloaded hosts into Pinned floor
 * cards so tapping them triggers offline relocation with their persisted `tableId`.
 */
function mergeOfflinePersistedPinnedCards(input: {
  readonly liveCards: ReadonlyArray<PinnedFloorCard>;
  readonly persistedEntries: ReadonlyArray<PersistedPinnedAppEntry>;
  readonly loadedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly environmentNames: ReadonlyMap<EnvironmentId, string>;
  readonly labels: PinnedFloorLabels;
}): readonly PinnedFloorCard[] {
  const offlineEntries = input.persistedEntries.filter(
    (entry) => !input.loadedEnvironmentIds.has(entry.environmentId),
  );
  if (offlineEntries.length === 0) return input.liveCards;

  const distinctHosts = new Set<EnvironmentId>();
  for (const card of input.liveCards) distinctHosts.add(card.target.environmentId);
  for (const entry of offlineEntries) distinctHosts.add(entry.environmentId);
  const multiHost = distinctHosts.size > 1;

  const seen = new Set(input.liveCards.map((card) => card.key));
  const merged: PinnedFloorCard[] = [...input.liveCards];

  for (const entry of offlineEntries) {
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    const isBase = entry.appId === BOTTEGA_BASE_APP_ID;
    const tableName =
      entry.tableName ?? (isBase && entry.route ? baseTableFromRoute(entry.route) : undefined);
    const route = entry.route ?? (isBase && tableName ? baseTableRoute(tableName) : undefined);
    const envLabel =
      input.environmentNames.get(entry.environmentId)?.trim() || entry.environmentName || "";
    merged.push({
      key: entry.key,
      title: isBase && !tableName ? input.labels.kindLabel("base") : entry.title,
      subtitle: formatOfflineCardSubtitle({
        projectName: entry.projectName,
        environmentName: envLabel,
        multiHost,
      }),
      kindLabel: isBase ? input.labels.kindLabel("base") : input.labels.app,
      icon: isBase ? (tableName ? "tablecells" : "square.grid.2x2") : "macwindow",
      tone: isBase ? "blue" : "purple",
      target: {
        kind: "app",
        environmentId: entry.environmentId,
        projectId: entry.projectId,
        appId: entry.appId,
        ...(route ? { route } : {}),
        ...(entry.tableId ? { tableId: entry.tableId } : {}),
        ...(tableName ? { tableName } : {}),
        ...(entry.projectName ? { projectName: entry.projectName } : {}),
        ...(envLabel ? { environmentName: envLabel } : {}),
      },
      sortTimestamp: entry.sortTimestamp,
    });
  }

  return merged.sort((left, right) => {
    if (left.sortTimestamp !== right.sortTimestamp) {
      return right.sortTimestamp - left.sortTimestamp;
    }
    return left.title.localeCompare(right.title) || left.key.localeCompare(right.key);
  });
}

/**
 * Builds Pinned floor cards using only settled live Base catalogs (`readyEnvironmentIds`) so
 * retained stale catalogs from offline or refreshing hosts never hide newly persisted shortcuts.
 */
export function buildPinnedFloorCardsWithPersistedFallback(input: {
  readonly baseCatalogState: {
    readonly catalogs: ReadonlyArray<HostBaseCatalogSnapshot>;
    readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  };
  readonly artifactItems: Parameters<typeof mergeSpaceItems>[1];
  readonly trashedKeys: ReadonlySet<string>;
  readonly openedAtByKey: ReadonlyMap<string, number>;
  readonly persistedEntries: ReadonlyArray<PersistedPinnedAppEntry>;
  readonly environmentNames: ReadonlyMap<EnvironmentId, string>;
  readonly labels: PinnedFloorLabels;
}): readonly PinnedFloorCard[] {
  const readyCatalogs = input.baseCatalogState.catalogs.filter((catalog) =>
    input.baseCatalogState.readyEnvironmentIds.has(catalog.environmentId),
  );
  const baseItems = buildBaseSpaceItems(readyCatalogs, input.openedAtByKey);
  const spaceItems = mergeSpaceItems(baseItems, input.artifactItems, input.trashedKeys);
  const liveCards = buildPinnedFloorCards({
    spaceItems,
    baseCatalogs: readyCatalogs,
    openedAtByKey: input.openedAtByKey,
    environmentNames: input.environmentNames,
    labels: input.labels,
  });
  return mergeOfflinePersistedPinnedCards({
    liveCards,
    persistedEntries: input.persistedEntries,
    loadedEnvironmentIds: input.baseCatalogState.readyEnvironmentIds,
    environmentNames: input.environmentNames,
    labels: input.labels,
  });
}

export function isProjectMoveRequestActivityGroup(entry: {
  readonly activities: ReadonlyArray<{
    readonly projectedItem: { readonly item: OrchestrationV2TurnItem };
  }>;
}): boolean {
  return (
    entry.activities.length === 1 &&
    entry.activities[0]?.projectedItem.item.type === "project_move_request"
  );
}

export interface MobileProjectMoveProposalPresentation {
  readonly status: ProjectMoveRequestItem["moveStatus"];
  readonly projectTitle: string | null;
  readonly targetLabel: string | null;
}

export function classifyMobileProjectMoveProposal(
  item: ProjectMoveRequestItem,
): MobileProjectMoveProposalPresentation {
  const projectTitle = item.projectTitle?.trim() || null;
  const targetLabel = (item.acceptedTargetLabel ?? item.targetLabel)?.trim() || null;
  return {
    status: item.moveStatus,
    projectTitle,
    targetLabel,
  };
}

export type MobileThreadProjectMoveLock =
  | {
      readonly kind: "moved_out";
      readonly notice: MovedOutProjectNotice;
      readonly targetEnvironmentId: EnvironmentId;
      readonly targetProjectId: ProjectId;
      readonly targetLabel: string;
    }
  | {
      readonly kind: "moving" | "recovery";
      readonly status: ProjectMoveStatus;
      readonly recoveryKind: MobileProjectMoveRecoveryKind | null;
      readonly targetEnvironmentId: EnvironmentId;
      readonly targetLabel: string;
    };

export function resolveMobileThreadProjectMoveLock(input: {
  readonly activeMove: ProjectMoveStatus | null;
  readonly movedOut: MovedOutProjectNotice | null;
}): MobileThreadProjectMoveLock | null {
  if (input.movedOut !== null) {
    return {
      kind: "moved_out",
      notice: input.movedOut,
      targetEnvironmentId: input.movedOut.targetEnvironmentId,
      targetProjectId: input.movedOut.targetProjectId,
      targetLabel: input.movedOut.targetLabel,
    };
  }
  if (input.activeMove !== null && isActiveMovePhase(input.activeMove.phase)) {
    const recoveryKind = classifyMobileRecoveryKind(input.activeMove);
    return {
      kind: recoveryKind !== null ? "recovery" : "moving",
      status: input.activeMove,
      recoveryKind,
      targetEnvironmentId: input.activeMove.targetEnvironmentId,
      targetLabel: input.activeMove.targetLabel,
    };
  }
  return null;
}

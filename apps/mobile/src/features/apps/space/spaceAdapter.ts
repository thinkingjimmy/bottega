/**
 * [INPUT]: Mobile connection runtime, mobileApps Space/Open Artifact RPCs, Space Folders RPCs, and connected environment catalogs.
 * [OUTPUT]: Space catalogs, immediate preview presentation, deferred visit updates, and typed RPC actions.
 * [POS]: Single mobile data adapter for SpaceScreen, Home Dock pinned artifacts, Space folder sheets, and Open Artifact collaboration flows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createFeedbackConfirmation } from "../artifacts/confirmFeedback";
import { aiSharing } from "../privacy/aiSharing";
import { appDataManagement } from "@t3tools/client-runtime/bottega/base-management";
import { mobileBaseClient } from "../baseAccess/BaseKeyHost";
import { runAppCommand } from "@t3tools/client-runtime/bottega/app-rpc";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { sessionDeniesScope } from "@t3tools/client-runtime/state/session";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { ThreadId, type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  baseTableRoute,
  type AppDataId,
  type AppDataSummary,
  type AppSummary,
  type BottegaDesignOptions,
  type InstalledAppSummary,
  type InstalledTemplateRecord,
  type OpenArtifactSummary,
  type OpenArtifactTemplateSubmissionStatus,
  type OpenArtifactTemplateSubmitInput,
  type OpenArtifactTemplateSubmitResult,
  type ProjectDbExecResult,
  type ProjectDbQueryResult,
  type ProjectDbTablesResult,
  type SpaceFolderCatalogSnapshot,
  type SpaceFolderDeleteResult,
  type SpaceFolderId,
  type SpaceFolderItemRef,
} from "@t3tools/contracts/bottega";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../../../connection/catalog";
import { appAtomRegistry } from "../../../state/atom-registry";
import { previewEnvironment } from "../../../state/preview";
import { environmentProjects } from "../../../state/projects";
import { environmentSession, sessionHasScope } from "../../../state/session";
import { prewarmPreviewTunnel } from "../artifacts/previewTunnelBridge";
import {
  forgetArtifactSession,
  presentRecentArtifact,
  readRecentArtifact,
} from "../artifacts/recentArtifactSessions";
import type { ArtifactPage } from "../artifacts/recentArtifacts.logic";
import { mobileApps } from "../mobileApps";
import {
  removeRelocatedPersistedPinnedAppEntry,
  upsertPersistedPinnedAppEntry,
} from "../projectMove/persistedPinnedShortcuts";
import {
  mobileAppTables,
  sortMobileInstalledApps,
  sortSpaceAppDataItems,
  type MobileInstalledAppItem,
  type MobileSpaceAppDataItem,
} from "./mobileAppData.logic";
import {
  buildMobileSpaceFoldersIndex,
  mapSpaceFolderSummary,
  type HostSpaceFoldersSnapshot,
} from "./spaceFolders.logic";
import { mobileSpaceFoldersRpc } from "./spaceFoldersRpc";
import {
  buildBaseSpaceItems,
  isValidBaseTableName,
  mapOpenArtifactSummary,
  spaceArtifactItemKey,
  spaceBaseItemKey,
  type HostBaseCatalogSnapshot,
} from "./spaceScreen.logic";
import type {
  MobileSpaceFolder,
  SpaceAdapterActionResult,
  SpaceArtifactItem,
  SpaceCreateArtifactInput,
  SpaceCreateBaseTableInput,
  SpaceItem,
  SpaceOpenedArtifact,
} from "./spaceTypes";

export interface SpaceBaseCatalogState {
  readonly catalogs: readonly HostBaseCatalogSnapshot[];
  readonly byEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<AppSummary>>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly isPending: boolean;
}

export interface SpaceArtifactsCatalogState {
  readonly items: readonly SpaceArtifactItem[];
  readonly byEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<OpenArtifactSummary>>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly isPending: boolean;
}

export interface SpaceAppDataCatalogState {
  readonly items: readonly MobileSpaceAppDataItem[];
  readonly byEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<AppDataSummary>>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly isPending: boolean;
}

export interface SpaceInstalledAppsCatalogState {
  readonly items: readonly MobileInstalledAppItem[];
  readonly byEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<InstalledAppSummary>>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly isPending: boolean;
}

export interface SpaceFoldersCatalogState {
  readonly folders: readonly MobileSpaceFolder[];
  readonly foldersByKey: ReadonlyMap<string, MobileSpaceFolder>;
  readonly folderKeyByItemKey: ReadonlyMap<string, string>;
  readonly byEnvironment: ReadonlyMap<EnvironmentId, SpaceFolderCatalogSnapshot>;
  readonly pendingEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly failedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly isPending: boolean;
}

export interface SpaceInstalledTemplatesCatalogState {
  readonly byEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<InstalledTemplateRecord>>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly isPending: boolean;
}

const EMPTY_BASE_CATALOG_STATE: SpaceBaseCatalogState = {
  catalogs: [],
  byEnvironment: new Map(),
  readyEnvironmentIds: new Set(),
  isPending: false,
};

const EMPTY_ARTIFACTS_CATALOG_STATE: SpaceArtifactsCatalogState = {
  items: [],
  byEnvironment: new Map(),
  readyEnvironmentIds: new Set(),
  isPending: false,
};

const EMPTY_APP_DATA_CATALOG_STATE: SpaceAppDataCatalogState = {
  items: [],
  byEnvironment: new Map(),
  readyEnvironmentIds: new Set(),
  isPending: false,
};

const EMPTY_INSTALLED_APPS_CATALOG_STATE: SpaceInstalledAppsCatalogState = {
  items: [],
  byEnvironment: new Map(),
  readyEnvironmentIds: new Set(),
  isPending: false,
};

const EMPTY_FOLDERS_CATALOG_STATE: SpaceFoldersCatalogState = {
  folders: [],
  foldersByKey: new Map(),
  folderKeyByItemKey: new Map(),
  byEnvironment: new Map(),
  pendingEnvironmentIds: new Set(),
  failedEnvironmentIds: new Set(),
  isPending: false,
};

const EMPTY_INSTALLED_TEMPLATES_CATALOG_STATE: SpaceInstalledTemplatesCatalogState = {
  byEnvironment: new Map(),
  readyEnvironmentIds: new Set(),
  isPending: false,
};

type AtomGetter = <A>(atom: Atom.Atom<A>) => A;

function collectSpaceEnvironmentIds(get: AtomGetter): readonly EnvironmentId[] {
  const catalog = get(environmentCatalog.catalogValueAtom);
  const projects = get(environmentProjects.projectsAtom);
  const envIds: EnvironmentId[] = [];
  const seen = new Set<EnvironmentId>();
  for (const environmentId of enabledEnvironmentIds(catalog)) {
    if (!seen.has(environmentId)) {
      seen.add(environmentId);
      envIds.push(environmentId);
    }
  }
  for (const project of projects) {
    if (!seen.has(project.environmentId)) {
      seen.add(project.environmentId);
      envIds.push(project.environmentId);
    }
  }
  return envIds;
}

function canReadEnvironment(get: AtomGetter, environmentId: EnvironmentId): boolean {
  const session = get(environmentSession.sessionStateAtom(environmentId));
  const denied = sessionDeniesScope(session, AuthOrchestrationReadScope);
  return !denied && sessionHasScope(session, AuthOrchestrationReadScope);
}

/** Reactive Base table catalog fetched across all connected environments via `baseCatalog: true`. */
export const spaceBaseCatalogAtom = Atom.make((get): SpaceBaseCatalogState => {
  const previous = Option.getOrElse(
    get.self<SpaceBaseCatalogState>(),
    () => EMPTY_BASE_CATALOG_STATE,
  );
  const envIds = collectSpaceEnvironmentIds(get);
  if (envIds.length === 0) return EMPTY_BASE_CATALOG_STATE;

  const catalogs: HostBaseCatalogSnapshot[] = [];
  const byEnvironment = new Map<EnvironmentId, ReadonlyArray<AppSummary>>();
  const readyEnvironmentIds = new Set<EnvironmentId>();
  let isPending = false;

  for (const environmentId of envIds) {
    if (!canReadEnvironment(get, environmentId)) continue;
    const result = get(mobileApps.appList({ environmentId, input: { baseCatalog: true } }));
    if (result.waiting || AsyncResult.isInitial(result)) {
      isPending = true;
    } else if (AsyncResult.isSuccess(result)) {
      readyEnvironmentIds.add(environmentId);
    }
    const apps = AsyncResult.getOrElse(
      result,
      () => previous.byEnvironment.get(environmentId) ?? null,
    );
    if (apps) {
      catalogs.push({ environmentId, apps });
      byEnvironment.set(environmentId, apps);
    }
  }

  return { catalogs, byEnvironment, readyEnvironmentIds, isPending };
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:base-catalog"));

/** Tracks local "recently opened" timestamps for Base tables and artifacts during a session. */
export const spaceOpenedAtAtom = Atom.make<ReadonlyMap<string, number>>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:space:opened-at"),
);

export function recordSpaceItemOpened(itemKey: string, at = Date.now()) {
  const current = appAtomRegistry.get(spaceOpenedAtAtom);
  const next = new Map(current);
  next.set(itemKey, at);
  appAtomRegistry.set(spaceOpenedAtAtom, next);
}

/** Reactive Open Artifact catalog subscribed across all connected environments via `openArtifacts.list`. */
export const spaceArtifactsCatalogAtom = Atom.make((get): SpaceArtifactsCatalogState => {
  const previous = Option.getOrElse(
    get.self<SpaceArtifactsCatalogState>(),
    () => EMPTY_ARTIFACTS_CATALOG_STATE,
  );
  const envIds = collectSpaceEnvironmentIds(get);
  if (envIds.length === 0) return EMPTY_ARTIFACTS_CATALOG_STATE;

  const openedAtByKey = get(spaceOpenedAtAtom);
  const items: SpaceArtifactItem[] = [];
  const byEnvironment = new Map<EnvironmentId, ReadonlyArray<OpenArtifactSummary>>();
  const readyEnvironmentIds = new Set<EnvironmentId>();
  let isPending = false;

  for (const environmentId of envIds) {
    if (!canReadEnvironment(get, environmentId)) continue;
    const result = get(mobileApps.openArtifactList({ environmentId, input: {} }));
    if (result.waiting || AsyncResult.isInitial(result)) {
      isPending = true;
    } else if (AsyncResult.isSuccess(result)) {
      readyEnvironmentIds.add(environmentId);
    }
    const list =
      AsyncResult.getOrElse(result, () => null)?.artifacts ??
      previous.byEnvironment.get(environmentId) ??
      null;
    if (list) {
      byEnvironment.set(environmentId, list);
      if (!AsyncResult.isInitial(result) && !result.waiting) {
        readyEnvironmentIds.add(environmentId);
      }
      for (const summary of list) {
        items.push(mapOpenArtifactSummary(environmentId, summary, openedAtByKey));
      }
    }
  }

  return { items, byEnvironment, readyEnvironmentIds, isPending };
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:artifacts-catalog"));

/** Flat reactive list of Open Artifact items shared by SpaceScreen and Home Dock pinned menus. */
export const spaceArtifactsAtom = Atom.make<readonly SpaceArtifactItem[]>(
  (get) => get(spaceArtifactsCatalogAtom).items,
).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:artifacts"));

/** Reactive isolated App datasets catalog across all connected readable environments. */
export const spaceAppDataCatalogAtom = Atom.make((get): SpaceAppDataCatalogState => {
  const previous = Option.getOrElse(
    get.self<SpaceAppDataCatalogState>(),
    () => EMPTY_APP_DATA_CATALOG_STATE,
  );
  const envIds = collectSpaceEnvironmentIds(get);
  if (envIds.length === 0) return EMPTY_APP_DATA_CATALOG_STATE;

  const items: MobileSpaceAppDataItem[] = [];
  const byEnvironment = new Map<EnvironmentId, ReadonlyArray<AppDataSummary>>();
  const readyEnvironmentIds = new Set<EnvironmentId>();
  let isPending = false;

  for (const environmentId of envIds) {
    if (!canReadEnvironment(get, environmentId)) continue;
    const result = get(mobileApps.appDataList({ environmentId, input: {} }));
    if (result.waiting || AsyncResult.isInitial(result)) {
      isPending = true;
    } else if (AsyncResult.isSuccess(result)) {
      readyEnvironmentIds.add(environmentId);
    }
    const datasets =
      AsyncResult.getOrElse(result, () => null)?.datasets ??
      previous.byEnvironment.get(environmentId) ??
      null;
    if (datasets) {
      byEnvironment.set(environmentId, datasets);
      for (const dataset of datasets) {
        items.push(...mobileAppTables(environmentId, dataset));
      }
    }
  }

  return {
    items: sortSpaceAppDataItems(items),
    byEnvironment,
    readyEnvironmentIds,
    isPending,
  };
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:app-data-catalog"));

/** Reactive installed external Apps catalog across all connected readable environments. */
export const spaceInstalledAppsCatalogAtom = Atom.make((get): SpaceInstalledAppsCatalogState => {
  const previous = Option.getOrElse(
    get.self<SpaceInstalledAppsCatalogState>(),
    () => EMPTY_INSTALLED_APPS_CATALOG_STATE,
  );
  const envIds = collectSpaceEnvironmentIds(get);
  if (envIds.length === 0) return EMPTY_INSTALLED_APPS_CATALOG_STATE;

  const items: MobileInstalledAppItem[] = [];
  const byEnvironment = new Map<EnvironmentId, ReadonlyArray<InstalledAppSummary>>();
  const readyEnvironmentIds = new Set<EnvironmentId>();
  let isPending = false;

  for (const environmentId of envIds) {
    if (!canReadEnvironment(get, environmentId)) continue;
    const result = get(mobileApps.installedAppsList({ environmentId, input: {} }));
    if (result.waiting || AsyncResult.isInitial(result)) {
      isPending = true;
    } else if (AsyncResult.isSuccess(result)) {
      readyEnvironmentIds.add(environmentId);
    }
    const apps =
      AsyncResult.getOrElse(result, () => null)?.apps ??
      previous.byEnvironment.get(environmentId) ??
      null;
    if (apps) {
      byEnvironment.set(environmentId, apps);
      for (const app of apps) {
        items.push({
          key: `${environmentId}:${app.installationId}`,
          environmentId,
          app,
        });
      }
    }
  }

  return {
    items: sortMobileInstalledApps(items),
    byEnvironment,
    readyEnvironmentIds,
    isPending,
  };
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:installed-apps-catalog"));

/** Connected environment IDs readable by Space, used for personal drafts and multi-host scoping. */
export const spaceEnvironmentIdsAtom = Atom.make<readonly EnvironmentId[]>((get) =>
  collectSpaceEnvironmentIds(get).filter((environmentId) => canReadEnvironment(get, environmentId)),
).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:environment-ids"));

/** Reactive Space Folders and item-membership catalog subscribed across all connected environments. */
export const spaceFoldersCatalogAtom = Atom.make((get): SpaceFoldersCatalogState => {
  const previous = Option.getOrElse(
    get.self<SpaceFoldersCatalogState>(),
    () => EMPTY_FOLDERS_CATALOG_STATE,
  );
  const envIds = collectSpaceEnvironmentIds(get);
  if (envIds.length === 0) return EMPTY_FOLDERS_CATALOG_STATE;

  const snapshots: HostSpaceFoldersSnapshot[] = [];
  const byEnvironment = new Map<EnvironmentId, SpaceFolderCatalogSnapshot>();
  const pendingEnvironmentIds = new Set<EnvironmentId>();
  const failedEnvironmentIds = new Set<EnvironmentId>();
  let isPending = false;

  for (const environmentId of envIds) {
    if (!canReadEnvironment(get, environmentId)) continue;
    const result = get(mobileSpaceFoldersRpc.list({ environmentId, input: {} }));
    if (result.waiting || AsyncResult.isInitial(result)) {
      isPending = true;
      pendingEnvironmentIds.add(environmentId);
    } else if (AsyncResult.isFailure(result)) {
      failedEnvironmentIds.add(environmentId);
    }
    const snapshot =
      AsyncResult.getOrElse(result, () => null) ??
      previous.byEnvironment.get(environmentId) ??
      null;
    if (snapshot) {
      snapshots.push({ environmentId, snapshot });
      byEnvironment.set(environmentId, snapshot);
    }
  }

  const baseCatalogs = get(spaceBaseCatalogAtom).catalogs;
  const index = buildMobileSpaceFoldersIndex(snapshots, baseCatalogs);
  return {
    folders: index.folders,
    foldersByKey: index.foldersByKey,
    folderKeyByItemKey: index.folderKeyByItemKey,
    byEnvironment,
    pendingEnvironmentIds,
    failedEnvironmentIds,
    isPending,
  };
}).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:folders-catalog"));

/**
 * Reactive read-only catalog of installed Open Artifact templates across connected environments.
 * Uses `openArtifacts.templates.installed` strictly locally (0 external network requests).
 */
export const spaceInstalledTemplatesCatalogAtom = Atom.make(
  (get): SpaceInstalledTemplatesCatalogState => {
    const previous = Option.getOrElse(
      get.self<SpaceInstalledTemplatesCatalogState>(),
      () => EMPTY_INSTALLED_TEMPLATES_CATALOG_STATE,
    );
    const envIds = collectSpaceEnvironmentIds(get);
    if (envIds.length === 0) return EMPTY_INSTALLED_TEMPLATES_CATALOG_STATE;

    const byEnvironment = new Map<EnvironmentId, ReadonlyArray<InstalledTemplateRecord>>();
    const readyEnvironmentIds = new Set<EnvironmentId>();
    let isPending = false;

    for (const environmentId of envIds) {
      if (!canReadEnvironment(get, environmentId)) continue;
      const result = get(mobileApps.openArtifactTemplatesInstalled({ environmentId, input: {} }));
      if (result.waiting || AsyncResult.isInitial(result)) {
        isPending = true;
      } else {
        readyEnvironmentIds.add(environmentId);
      }
      const templates =
        AsyncResult.getOrElse(result, () => null)?.templates ??
        previous.byEnvironment.get(environmentId) ??
        null;
      if (templates) {
        byEnvironment.set(environmentId, templates);
      } else if (AsyncResult.isFailure(result)) {
        byEnvironment.set(environmentId, []);
      }
    }

    return { byEnvironment, readyEnvironmentIds, isPending };
  },
).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:installed-templates-catalog"));

export function refreshInstalledTemplates(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(mobileApps.openArtifactTemplatesInstalled({ environmentId, input: {} }));
}

export async function submitSpaceTemplate(input: {
  readonly environmentId: EnvironmentId;
  readonly payload: OpenArtifactTemplateSubmitInput;
}): Promise<OpenArtifactTemplateSubmitResult> {
  const result = await runAppCommand(appAtomRegistry, mobileApps.submitOpenArtifactTemplate, {
    environmentId: input.environmentId,
    input: input.payload,
  });
  refreshArtifactCatalog(input.environmentId);
  return result;
}

export async function fetchSpaceTemplateSubmissionStatus(input: {
  readonly environmentId: EnvironmentId;
  readonly submissionId: string;
}): Promise<OpenArtifactTemplateSubmissionStatus> {
  return runAppCommand(appAtomRegistry, mobileApps.getOpenArtifactTemplateSubmissionStatus, {
    environmentId: input.environmentId,
    input: { submissionId: input.submissionId },
  });
}

function classifyRpcFailure(error: unknown): {
  readonly reason: "unsupported" | "failed";
  readonly message?: string;
} {
  const message =
    error instanceof Error && error.message.trim().length > 0 ? error.message.trim() : undefined;
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? (error as { readonly code?: unknown }).code
      : undefined;
  if (
    code === "unavailable" ||
    (message &&
      /unavailable|unknown method|not implemented|method not found|unsupported/i.test(message))
  ) {
    return { reason: "unsupported", ...(message ? { message } : {}) };
  }
  return { reason: "failed", ...(message ? { message } : {}) };
}

export function refreshBaseCatalog(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(mobileApps.appList({ environmentId, input: { baseCatalog: true } }));
  appAtomRegistry.refresh(mobileApps.appList({ environmentId, input: {} }));
}

function refreshArtifactCatalog(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(mobileApps.openArtifactList({ environmentId, input: {} }));
}

function refreshSpaceFoldersCatalog(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(mobileSpaceFoldersRpc.list({ environmentId, input: {} }));
}

export function refreshAppDataCatalog(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(mobileApps.appDataList({ environmentId, input: {} }));
  appAtomRegistry.refresh(mobileApps.installedAppsList({ environmentId, input: {} }));
}

export const management = appDataManagement(mobileBaseClient);
export async function loadSpaceAppDataTables(
  environmentId: EnvironmentId,
  dataId: AppDataId,
  signal: AbortSignal,
): Promise<SpaceAdapterActionResult<ProjectDbTablesResult>> {
  try {
    const tables = await management.loadTables(environmentId, dataId, signal);
    return { ok: true, value: tables };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function querySpaceAppDataRows(
  environmentId: EnvironmentId,
  input: {
    readonly dataId: AppDataId;
    readonly sql: string;
    readonly params: ReadonlyArray<string | number | boolean | null>;
    readonly limit: number;
    readonly offset: number;
  },
  signal: AbortSignal,
): Promise<SpaceAdapterActionResult<ProjectDbQueryResult>> {
  try {
    const result = await management.queryRows(environmentId, input, signal);
    return { ok: true, value: result };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function execSpaceAppDataSql(
  environmentId: EnvironmentId,
  input: {
    readonly dataId: AppDataId;
    readonly sql: string;
    readonly params: ReadonlyArray<string | number | boolean | null>;
    readonly expectedChanges?: number | undefined;
  },
): Promise<SpaceAdapterActionResult<ProjectDbExecResult>> {
  try {
    const { expectedChanges, ...rest } = input;
    const result = await management.execSql(environmentId, {
      ...rest,
      ...(expectedChanges === undefined ? {} : { expectedChanges }),
      source: "user",
    });
    refreshAppDataCatalog(environmentId);
    return { ok: true, value: result };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function deleteSpaceAppData(
  environmentId: EnvironmentId,
  dataId: AppDataId,
): Promise<SpaceAdapterActionResult<{ readonly deleted: true }>> {
  try {
    await management.deleteDataset(environmentId, dataId);
    refreshAppDataCatalog(environmentId);
    return { ok: true, value: { deleted: true } };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function createSpaceFolder(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly name: string;
  readonly description?: string | null;
  readonly parentId?: SpaceFolderId | null;
  readonly defaultDesignSystemId?: string | null;
}): Promise<SpaceAdapterActionResult<MobileSpaceFolder>> {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "invalid_input" };
  const description =
    input.description === undefined
      ? undefined
      : input.description === null || input.description.trim().length === 0
        ? null
        : input.description.trim();
  try {
    const created = await runAppCommand(appAtomRegistry, mobileSpaceFoldersRpc.create, {
      environmentId: input.environmentId,
      input: {
        projectId: input.projectId,
        name,
        ...(description !== undefined ? { description } : {}),
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
        ...(input.defaultDesignSystemId !== undefined
          ? {
              defaultDesignSystemId:
                input.defaultDesignSystemId === null
                  ? null
                  : OpenArtifactId.make(input.defaultDesignSystemId),
            }
          : {}),
      },
    });
    refreshSpaceFoldersCatalog(input.environmentId);
    return { ok: true, value: mapSpaceFolderSummary(input.environmentId, created) };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function updateSpaceFolder(input: {
  readonly environmentId: EnvironmentId;
  readonly id: SpaceFolderId;
  readonly name?: string;
  readonly description?: string | null;
  readonly parentId?: SpaceFolderId | null;
  readonly defaultDesignSystemId?: string | null;
}): Promise<SpaceAdapterActionResult<MobileSpaceFolder>> {
  const name = input.name === undefined ? undefined : input.name.trim();
  if (name !== undefined && name.length === 0) {
    return { ok: false, reason: "invalid_input" };
  }
  const description =
    input.description === undefined
      ? undefined
      : input.description === null || input.description.trim().length === 0
        ? null
        : input.description.trim();
  try {
    const updated = await runAppCommand(appAtomRegistry, mobileSpaceFoldersRpc.update, {
      environmentId: input.environmentId,
      input: {
        id: input.id,
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
        ...(input.defaultDesignSystemId !== undefined
          ? {
              defaultDesignSystemId:
                input.defaultDesignSystemId === null
                  ? null
                  : OpenArtifactId.make(input.defaultDesignSystemId),
            }
          : {}),
      },
    });
    refreshSpaceFoldersCatalog(input.environmentId);
    return { ok: true, value: mapSpaceFolderSummary(input.environmentId, updated) };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function deleteSpaceFolder(input: {
  readonly environmentId: EnvironmentId;
  readonly id: SpaceFolderId;
}): Promise<SpaceAdapterActionResult<SpaceFolderDeleteResult>> {
  try {
    const deleted = await runAppCommand(appAtomRegistry, mobileSpaceFoldersRpc.delete, {
      environmentId: input.environmentId,
      input: { id: input.id },
    });
    refreshSpaceFoldersCatalog(input.environmentId);
    return { ok: true, value: deleted };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function moveSpaceItemsToFolder(input: {
  readonly environmentId: EnvironmentId;
  readonly items: readonly SpaceFolderItemRef[];
  readonly folderId: SpaceFolderId | null;
}): Promise<SpaceAdapterActionResult<{ readonly movedCount: number }>> {
  if (input.items.length === 0) {
    return { ok: false, reason: "invalid_input" };
  }
  try {
    const moved = await runAppCommand(appAtomRegistry, mobileSpaceFoldersRpc.moveItems, {
      environmentId: input.environmentId,
      input: {
        items: [...input.items],
        folderId: input.folderId,
      },
    });
    refreshSpaceFoldersCatalog(input.environmentId);
    return { ok: true, value: { movedCount: moved.movedCount } };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function createSpaceBaseTable(input: SpaceCreateBaseTableInput): Promise<
  SpaceAdapterActionResult<{
    readonly tableName: string;
    readonly route: string;
    readonly filedInFolder?: boolean;
  }>
> {
  const tableName = input.tableName.trim();
  if (!isValidBaseTableName(tableName)) {
    return { ok: false, reason: "invalid_input" };
  }
  const description = input.description?.trim();
  try {
    const created = await runAppCommand(appAtomRegistry, mobileApps.createBlankTable, {
      environmentId: input.environmentId,
      input: {
        projectId: input.projectId,
        name: tableName,
        ...(description ? { description } : {}),
        ...(input.pin ? { pinToSidebar: true } : {}),
      },
    });
    const createdKey = spaceBaseItemKey(input.environmentId, input.projectId, created.name);
    clearOptimisticallyTrashed(createdKey);
    recordSpaceItemOpened(createdKey);
    let filedInFolder: boolean | undefined;
    if (input.folderId) {
      const moved = await moveSpaceItemsToFolder({
        environmentId: input.environmentId,
        items: [{ kind: "base", projectId: input.projectId, tableName: created.name }],
        folderId: input.folderId,
      });
      filedInFolder = moved.ok;
    }
    refreshBaseCatalog(input.environmentId);
    return {
      ok: true,
      value: {
        tableName: created.name,
        route: created.route,
        ...(filedInFolder !== undefined ? { filedInFolder } : {}),
      },
    };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function createSpaceArtifact(
  input: SpaceCreateArtifactInput,
): Promise<SpaceAdapterActionResult<SpaceArtifactItem>> {
  try {
    const title = input.title?.trim();
    const created = await runAppCommand(appAtomRegistry, mobileApps.createOpenArtifact, {
      environmentId: input.environmentId,
      input: {
        type: input.artifactType,
        ...(title ? { title } : {}),
        ...(input.projectId ? { projectId: input.projectId } : {}),
        ...(input.folderId !== undefined ? { folderId: input.folderId } : {}),
        ...(input.designSystemId !== undefined
          ? {
              designSystemId:
                input.designSystemId === null ? null : OpenArtifactId.make(input.designSystemId),
            }
          : {}),
      },
    });
    refreshArtifactCatalog(input.environmentId);
    if (input.folderId) {
      refreshSpaceFoldersCatalog(input.environmentId);
    }
    return {
      ok: true,
      value: mapOpenArtifactSummary(
        input.environmentId,
        created,
        appAtomRegistry.get(spaceOpenedAtAtom),
      ),
    };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

type ArtifactTarget = {
  readonly environmentId: EnvironmentId;
  readonly artifactId: string;
};

export function deferArtifactVisit(recent: ArtifactPage) {
  const input = { environmentId: recent.environmentId, artifactId: recent.summary.id };
  // A single frame callback runs before paint. Let the editor draw before sorting the catalog.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (readRecentArtifact(recent.key)?.sessionKey !== recent.sessionKey) return;
      recordSpaceItemOpened(recent.key);
      void openSpaceArtifactOnHost(input, false).then((result) => {
        if (!result.ok || result.value.url !== recent.url) forgetArtifactSession(recent);
      });
    }),
  );
}

export function showRecentSpaceArtifact(input: ArtifactTarget, from: "space" | "pinned"): boolean {
  return presentRecentArtifact(spaceArtifactItemKey(input.environmentId, input.artifactId), from);
}

export async function openSpaceArtifact(
  input: ArtifactTarget,
): Promise<SpaceAdapterActionResult<SpaceOpenedArtifact>> {
  prewarmPreviewTunnel(input.environmentId);
  const recent = readRecentArtifact(spaceArtifactItemKey(input.environmentId, input.artifactId));
  if (!recent) return openSpaceArtifactOnHost(input, true);
  deferArtifactVisit(recent);
  const artifact = mapOpenArtifactSummary(input.environmentId, recent.summary);
  return { ok: true, value: { artifact: { ...artifact, url: recent.url }, url: recent.url } };
}

/** Boots the daemon and releases the temporary desktop tab after resolving its loopback URL. */
async function openSpaceArtifactOnHost(
  input: ArtifactTarget,
  recordVisit: boolean,
): Promise<SpaceAdapterActionResult<SpaceOpenedArtifact>> {
  try {
    const opened = await runAppCommand(appAtomRegistry, mobileApps.openOpenArtifact, {
      environmentId: input.environmentId,
      input: {
        id: OpenArtifactId.make(input.artifactId),
        runtime: "desktop",
      },
    });
    const url = "url" in opened.preview.navStatus ? opened.preview.navStatus.url : undefined;
    void runAtomCommand(
      appAtomRegistry,
      previewEnvironment.close,
      {
        environmentId: input.environmentId,
        input: {
          threadId: ThreadId.make(opened.preview.threadId),
          tabId: opened.preview.tabId,
        },
      },
      { reportFailure: false, reportDefect: false },
    ).catch(() => undefined);
    if (!url) {
      return { ok: false, reason: "failed" };
    }
    const mapped = {
      ...mapOpenArtifactSummary(
        input.environmentId,
        opened.artifact,
        appAtomRegistry.get(spaceOpenedAtAtom),
      ),
      url,
    };
    if (recordVisit) recordSpaceItemOpened(mapped.key);
    refreshArtifactCatalog(input.environmentId);
    return { ok: true, value: { artifact: mapped, url } };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

/**
 * Opens an Open Artifact in the host's streamed server browser (`runtime: "server"`) so Space and
 * Home Dock previews can fall back cleanly when the device preview tunnel is disabled or unavailable.
 */
export async function openSpaceArtifactStreamed(input: {
  readonly environmentId: EnvironmentId;
  readonly artifactId: string;
}): Promise<SpaceAdapterActionResult<{ readonly threadId: ThreadId; readonly tabId: string }>> {
  try {
    const opened = await runAppCommand(appAtomRegistry, mobileApps.openOpenArtifact, {
      environmentId: input.environmentId,
      input: {
        id: OpenArtifactId.make(input.artifactId),
        runtime: "server",
      },
    });
    return {
      ok: true,
      value: {
        threadId: ThreadId.make(opened.preview.threadId),
        tabId: opened.preview.tabId,
      },
    };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function toggleSpaceItemPin(
  item: SpaceItem,
): Promise<SpaceAdapterActionResult<{ readonly pinned: boolean }>> {
  const nextPinned = !item.pinned;
  try {
    if (item.kind === "base") {
      await runAppCommand(appAtomRegistry, mobileApps.pinApp, {
        environmentId: item.environmentId,
        input: {
          projectId: item.projectId,
          appId: BOTTEGA_BASE_APP_ID,
          pinned: nextPinned,
          route: baseTableRoute(item.tableName),
        },
      });
      if (nextPinned) {
        const environmentName = appAtomRegistry
          .get(environmentCatalog.catalogValueAtom)
          .entries.get(item.environmentId)
          ?.target.label?.trim();
        upsertPersistedPinnedAppEntry({
          key: item.key,
          environmentId: item.environmentId,
          projectId: item.projectId,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute(item.tableName),
          ...(item.tableId ? { tableId: item.tableId } : {}),
          tableName: item.tableName,
          title: item.title,
          projectName: item.projectName,
          ...(environmentName ? { environmentName } : {}),
          sortTimestamp: Date.now(),
        });
      } else {
        removeRelocatedPersistedPinnedAppEntry({
          environmentId: item.environmentId,
          projectId: item.projectId,
          appId: BOTTEGA_BASE_APP_ID,
          tableId: item.tableId,
          tableName: item.tableName,
          route: baseTableRoute(item.tableName),
        });
      }
      refreshBaseCatalog(item.environmentId);
      return { ok: true, value: { pinned: nextPinned } };
    }
    const updated = await runAppCommand(appAtomRegistry, mobileApps.updateOpenArtifact, {
      environmentId: item.environmentId,
      input: {
        id: OpenArtifactId.make(item.artifactId),
        pinned: nextPinned,
      },
    });
    refreshArtifactCatalog(item.environmentId);
    return { ok: true, value: { pinned: updated.pinned } };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function renameSpaceItem(
  item: SpaceItem,
  nextTitle: string,
): Promise<SpaceAdapterActionResult<{ readonly title: string }>> {
  const trimmed = nextTitle.trim();
  if (!trimmed) return { ok: false, reason: "invalid_input" };

  try {
    if (item.kind === "base") {
      if (!isValidBaseTableName(trimmed)) return { ok: false, reason: "invalid_input" };
      if (trimmed === item.tableName) return { ok: true, value: { title: trimmed } };
      const renamed = await runAppCommand(appAtomRegistry, mobileApps.renameTable, {
        environmentId: item.environmentId,
        input: {
          projectId: item.projectId,
          from: item.tableName,
          to: trimmed,
        },
      });
      refreshBaseCatalog(item.environmentId);
      refreshSpaceFoldersCatalog(item.environmentId);
      return { ok: true, value: { title: renamed.name } };
    }
    const updated = await runAppCommand(appAtomRegistry, mobileApps.updateOpenArtifact, {
      environmentId: item.environmentId,
      input: {
        id: OpenArtifactId.make(item.artifactId),
        title: trimmed,
      },
    });
    refreshArtifactCatalog(item.environmentId);
    return { ok: true, value: { title: updated.title } };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

interface OptimisticTrashEntry {
  readonly key: string;
  readonly kind: "base" | "artifact";
  readonly environmentId: EnvironmentId;
}

const optimisticTrashEntriesAtom = Atom.make<ReadonlyMap<string, OptimisticTrashEntry>>(
  new Map(),
).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:optimistic-trash-entries"));

/** Keys temporarily hidden after trash until the host catalog confirms removal. */
export const spaceOptimisticTrashedKeysAtom = Atom.make(
  (get): ReadonlySet<string> => new Set(get(optimisticTrashEntriesAtom).keys()),
).pipe(Atom.keepAlive, Atom.withLabel("mobile:space:optimistic-trashed-keys"));

let unsubscribeBaseTrashWatch: (() => void) | null = null;
let unsubscribeArtifactTrashWatch: (() => void) | null = null;

function stopUnusedTrashWatchers(entries: ReadonlyMap<string, OptimisticTrashEntry>): void {
  let hasBase = false;
  let hasArtifact = false;
  for (const entry of entries.values()) {
    if (entry.kind === "base") hasBase = true;
    else hasArtifact = true;
  }
  if (!hasBase && unsubscribeBaseTrashWatch) {
    unsubscribeBaseTrashWatch();
    unsubscribeBaseTrashWatch = null;
  }
  if (!hasArtifact && unsubscribeArtifactTrashWatch) {
    unsubscribeArtifactTrashWatch();
    unsubscribeArtifactTrashWatch = null;
  }
}

function reconcileOptimisticTrashKind(
  kind: "base" | "artifact",
  readyEnvIds: ReadonlySet<EnvironmentId>,
  presentKeys: ReadonlySet<string>,
): void {
  const current = appAtomRegistry.get(optimisticTrashEntriesAtom);
  if (current.size === 0) {
    stopUnusedTrashWatchers(current);
    return;
  }
  let changed = false;
  const next = new Map(current);
  for (const [key, entry] of current) {
    if (entry.kind !== kind) continue;
    if (readyEnvIds.has(entry.environmentId) && !presentKeys.has(key)) {
      next.delete(key);
      changed = true;
    }
  }
  if (changed) {
    appAtomRegistry.set(optimisticTrashEntriesAtom, next);
  }
  stopUnusedTrashWatchers(changed ? next : current);
}

function markOptimisticallyTrashed(entry: OptimisticTrashEntry): void {
  const current = appAtomRegistry.get(optimisticTrashEntriesAtom);
  const next = new Map(current);
  next.set(entry.key, entry);
  appAtomRegistry.set(optimisticTrashEntriesAtom, next);

  if (entry.kind === "base" && !unsubscribeBaseTrashWatch) {
    unsubscribeBaseTrashWatch = appAtomRegistry.subscribe(spaceBaseCatalogAtom, (state) => {
      const readyEnvIds = new Set<EnvironmentId>(state.byEnvironment.keys());
      const presentKeys = new Set(buildBaseSpaceItems(state.catalogs).map((item) => item.key));
      reconcileOptimisticTrashKind("base", readyEnvIds, presentKeys);
    });
  } else if (entry.kind === "artifact" && !unsubscribeArtifactTrashWatch) {
    unsubscribeArtifactTrashWatch = appAtomRegistry.subscribe(
      spaceArtifactsCatalogAtom,
      (state) => {
        const presentKeys = new Set(state.items.map((item) => item.key));
        reconcileOptimisticTrashKind("artifact", state.readyEnvironmentIds, presentKeys);
      },
    );
  }
}

function clearOptimisticallyTrashed(key: string): void {
  const current = appAtomRegistry.get(optimisticTrashEntriesAtom);
  if (!current.has(key)) return;
  const next = new Map(current);
  next.delete(key);
  appAtomRegistry.set(optimisticTrashEntriesAtom, next);
  stopUnusedTrashWatchers(next);
}

export async function trashSpaceBaseTable(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tableName: string;
}): Promise<SpaceAdapterActionResult<{ readonly trashId: string }>> {
  try {
    const trashed = await runAppCommand(appAtomRegistry, mobileApps.trashTable, {
      environmentId: input.environmentId,
      input: {
        projectId: input.projectId,
        name: input.tableName,
      },
    });
    markOptimisticallyTrashed({
      key: spaceBaseItemKey(input.environmentId, input.projectId, input.tableName),
      kind: "base",
      environmentId: input.environmentId,
    });
    refreshBaseCatalog(input.environmentId);
    return { ok: true, value: { trashId: trashed.trashId } };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function restoreSpaceBaseTable(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly trashId: string;
  readonly tableName?: string;
}): Promise<SpaceAdapterActionResult> {
  try {
    await runAppCommand(appAtomRegistry, mobileApps.restoreTable, {
      environmentId: input.environmentId,
      input: {
        projectId: input.projectId,
        trashId: input.trashId,
      },
    });
    if (input.tableName) {
      clearOptimisticallyTrashed(
        spaceBaseItemKey(input.environmentId, input.projectId, input.tableName),
      );
    }
    refreshBaseCatalog(input.environmentId);
    return { ok: true, value: undefined };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function trashSpaceArtifact(input: {
  readonly environmentId: EnvironmentId;
  readonly artifactId: string;
}): Promise<SpaceAdapterActionResult> {
  try {
    await runAppCommand(appAtomRegistry, mobileApps.deleteOpenArtifact, {
      environmentId: input.environmentId,
      input: { id: OpenArtifactId.make(input.artifactId) },
    });
    markOptimisticallyTrashed({
      key: spaceArtifactItemKey(input.environmentId, input.artifactId),
      kind: "artifact",
      environmentId: input.environmentId,
    });
    refreshArtifactCatalog(input.environmentId);
    return { ok: true, value: undefined };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function restoreSpaceArtifact(input: {
  readonly environmentId: EnvironmentId;
  readonly artifactId: string;
}): Promise<SpaceAdapterActionResult> {
  try {
    await runAppCommand(appAtomRegistry, mobileApps.restoreOpenArtifact, {
      environmentId: input.environmentId,
      input: { id: OpenArtifactId.make(input.artifactId) },
    });
    clearOptimisticallyTrashed(spaceArtifactItemKey(input.environmentId, input.artifactId));
    refreshArtifactCatalog(input.environmentId);
    return { ok: true, value: undefined };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export function closeSpaceArtifactPreviewTab(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tabId: string;
}): void {
  void runAtomCommand(
    appAtomRegistry,
    previewEnvironment.close,
    {
      environmentId: input.environmentId,
      input: {
        threadId: input.threadId,
        tabId: input.tabId,
      },
    },
    { reportFailure: false, reportDefect: false },
  ).catch(() => undefined);
}

export const confirmFeedback = createFeedbackConfirmation(aiSharing, (request) =>
  runAppCommand(appAtomRegistry, mobileApps.resolveOpenArtifactChat, request),
);

export async function adoptSpaceArtifactToNewThread(
  artifact: SpaceArtifactItem,
  options?: { readonly pendingRequestId?: string | undefined },
): Promise<
  SpaceAdapterActionResult<{
    readonly threadId: ThreadId;
    readonly pendingFeedbackDelivered?: boolean | undefined;
    readonly pendingDesignOptions?: BottegaDesignOptions | undefined;
  }>
> {
  try {
    const resolved = await runAppCommand(appAtomRegistry, mobileApps.resolveOpenArtifactChat, {
      environmentId: artifact.environmentId,
      input: {
        id: OpenArtifactId.make(artifact.artifactId),
        mode: "new",
        ...(artifact.projectId ? { projectId: artifact.projectId } : {}),
        ...(options?.pendingRequestId ? { pendingRequestId: options.pendingRequestId } : {}),
      },
    });
    refreshArtifactCatalog(artifact.environmentId);
    return {
      ok: true,
      value: {
        threadId: resolved.threadId,
        ...(resolved.pendingFeedbackDelivered !== undefined
          ? { pendingFeedbackDelivered: resolved.pendingFeedbackDelivered }
          : {}),
        ...(resolved.pendingDesignOptions !== undefined
          ? { pendingDesignOptions: resolved.pendingDesignOptions }
          : {}),
      },
    };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

export async function reopenSpaceArtifactOwnerThread(
  artifact: SpaceArtifactItem,
  options?: { readonly pendingRequestId?: string | undefined },
): Promise<
  SpaceAdapterActionResult<{
    readonly threadId: ThreadId;
    readonly pendingFeedbackDelivered?: boolean | undefined;
  }>
> {
  try {
    const resolved = await runAppCommand(appAtomRegistry, mobileApps.resolveOpenArtifactChat, {
      environmentId: artifact.environmentId,
      input: {
        id: OpenArtifactId.make(artifact.artifactId),
        mode: "reopen",
        ...(options?.pendingRequestId ? { pendingRequestId: options.pendingRequestId } : {}),
      },
    });
    refreshArtifactCatalog(artifact.environmentId);
    return {
      ok: true,
      value: {
        threadId: resolved.threadId,
        ...(resolved.pendingFeedbackDelivered !== undefined
          ? { pendingFeedbackDelivered: resolved.pendingFeedbackDelivered }
          : {}),
      },
    };
  } catch (error) {
    return { ok: false, ...classifyRpcFailure(error) };
  }
}

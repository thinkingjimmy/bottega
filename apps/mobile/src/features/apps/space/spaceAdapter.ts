/**
 * [INPUT]: Mobile connection runtime, mobileApps Space/Open Artifact RPCs, and connected environment catalogs.
 * [OUTPUT]: Reactive Base/Open Artifact Space catalog atoms and typed RPC actions for CRUD, preview boot, and thread adoption/reopen.
 * [POS]: Single mobile data adapter for SpaceScreen, Home Dock pinned artifacts, and Open Artifact collaboration flows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { runAppCommand } from "@t3tools/client-runtime/bottega/app-rpc";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { sessionDeniesScope } from "@t3tools/client-runtime/state/session";
import {
  AuthOrchestrationReadScope,
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  ThreadId,
  baseTableRoute,
  type AppSummary,
  type EnvironmentId,
  type OpenArtifactSummary,
  type ProjectId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import { environmentCatalog } from "../../../connection/catalog";
import { appAtomRegistry } from "../../../state/atom-registry";
import { previewEnvironment } from "../../../state/preview";
import { environmentProjects } from "../../../state/projects";
import { environmentSession, sessionHasScope } from "../../../state/session";
import { prewarmPreviewTunnel } from "../artifacts/previewTunnelBridge";
import { mobileApps } from "../mobileApps";
import {
  buildBaseSpaceItems,
  isValidBaseTableName,
  mapOpenArtifactSummary,
  spaceArtifactItemKey,
  spaceBaseItemKey,
  type HostBaseCatalogSnapshot,
} from "./spaceScreen.logic";
import type {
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
  readonly isPending: boolean;
}

export interface SpaceArtifactsCatalogState {
  readonly items: readonly SpaceArtifactItem[];
  readonly byEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<OpenArtifactSummary>>;
  readonly readyEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly isPending: boolean;
}

const EMPTY_BASE_CATALOG_STATE: SpaceBaseCatalogState = {
  catalogs: [],
  byEnvironment: new Map(),
  isPending: false,
};

const EMPTY_ARTIFACTS_CATALOG_STATE: SpaceArtifactsCatalogState = {
  items: [],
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
  let isPending = false;

  for (const environmentId of envIds) {
    if (!canReadEnvironment(get, environmentId)) continue;
    const result = get(mobileApps.appList({ environmentId, input: { baseCatalog: true } }));
    if (result.waiting || AsyncResult.isInitial(result)) isPending = true;
    const apps = AsyncResult.getOrElse(
      result,
      () => previous.byEnvironment.get(environmentId) ?? null,
    );
    if (apps) {
      catalogs.push({ environmentId, apps });
      byEnvironment.set(environmentId, apps);
    }
  }

  return { catalogs, byEnvironment, isPending };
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

function refreshBaseCatalog(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(mobileApps.appList({ environmentId, input: { baseCatalog: true } }));
  appAtomRegistry.refresh(mobileApps.appList({ environmentId, input: {} }));
}

function refreshArtifactCatalog(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(mobileApps.openArtifactList({ environmentId, input: {} }));
}

export async function createSpaceBaseTable(
  input: SpaceCreateBaseTableInput,
): Promise<SpaceAdapterActionResult<{ readonly tableName: string; readonly route: string }>> {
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
    refreshBaseCatalog(input.environmentId);
    return { ok: true, value: { tableName: created.name, route: created.route } };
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
      },
    });
    refreshArtifactCatalog(input.environmentId);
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

/**
 * Boots the Open Artifact on the host daemon via `openArtifacts.open` with `runtime: "desktop"`
 * (which resolves its loopback shell URL without spawning a server headless browser), then closes
 * the lightweight preview placeholder so mobile renders the URL directly inside native TunnelWebView.
 */
export async function openSpaceArtifact(input: {
  readonly environmentId: EnvironmentId;
  readonly artifactId: string;
}): Promise<SpaceAdapterActionResult<SpaceOpenedArtifact>> {
  prewarmPreviewTunnel(input.environmentId);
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
    recordSpaceItemOpened(mapped.key);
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

export async function adoptSpaceArtifactToNewThread(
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

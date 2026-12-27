/**
 * [INPUT]: Connected environments, `openArtifactTemplates*` query atoms and commands, live `OpenArtifactChanged` invalidations, and optional in-process test context.
 * [OUTPUT]: Cache-only update indicator for Space home (0 external requests), installed template hooks, explicit-fetch marketplace catalog store, cached icon loader, lifecycle/submission/install-request hooks, and zero-mock `SpaceTemplatesTestContext`.
 * [POS]: Data layer and DI seam for Space home template entry points, SpaceCreateMenu, SpaceTemplatesPage, TemplateUseDialog, lifecycle dialogs, and TemplateInstallRequestCard.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledTemplateRecord,
  OpenArtifactTemplateAnswerInstallRequestInput,
  OpenArtifactTemplateAnswerInstallRequestResult,
  OpenArtifactTemplateSubmissionStatus,
  OpenArtifactTemplateSubmissionStatusInput,
  OpenArtifactTemplateSubmitInput,
  OpenArtifactTemplateSubmitResult,
  OpenArtifactTemplatesApplyUpdateInput,
  OpenArtifactTemplatesApplyUpdateResult,
  OpenArtifactTemplatesCatalogResult,
  OpenArtifactTemplatesImageInput,
  OpenArtifactTemplatesImageResult,
  OpenArtifactTemplatesInstallInput,
  OpenArtifactTemplatesInstallResult,
  OpenArtifactTemplatesPreviewInstallInput,
  OpenArtifactTemplatesPreviewInstallResult,
  OpenArtifactTemplatesPreviewUpdateInput,
  OpenArtifactTemplatesPreviewUpdateResult,
  OpenArtifactTemplatesUninstallInput,
  OpenArtifactTemplatesUninstallResult,
} from "@t3tools/contracts/bottega";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { create } from "zustand";
import {
  answerOpenArtifactTemplateInstallRequest,
  applyOpenArtifactTemplateUpdate,
  fetchOpenArtifactTemplateImage,
  fetchOpenArtifactTemplatesCatalog,
  getOpenArtifactTemplateSubmissionStatus,
  installOpenArtifactTemplate,
  openArtifactChanges,
  openArtifactTemplatesCatalog,
  openArtifactTemplatesInstalled,
  previewOpenArtifactTemplateInstall,
  previewOpenArtifactTemplateUpdate,
  runAppCommand,
  submitOpenArtifactTemplate,
  uninstallOpenArtifactTemplate,
} from "~/bottega/apps/appRpc";
import { directoryEnvironmentIds } from "~/bottega/directory/AppDirectory.logic";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { useProjects } from "~/state/entities";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import {
  useConnectedEnvironmentIds,
  useEnvironmentConnected,
  useEnvironmentMachines,
  useEnvironments,
} from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { providersIgnoringCheckedAtAtom } from "~/state/server";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  reconcileMarketplaceEntryWithInstalled,
  type HostCatalogSnapshot,
} from "./templateForm.logic";

const EMPTY_INSTALLED: ReadonlyArray<InstalledTemplateRecord> = [];
const NO_CHANGES_ATOM = Atom.make(AsyncResult.initial());

const cachedCatalogAtoms = environmentAtomList(
  "bottega:space:templates:catalog:cache-only",
  (environmentId) =>
    openArtifactTemplatesCatalog({
      environmentId,
      input: { fetchMode: "cache_only" },
    }),
);

const installedTemplatesAtoms = environmentAtomList(
  "bottega:space:templates:installed",
  (environmentId) =>
    openArtifactTemplatesInstalled({
      environmentId,
      input: {},
    }),
);

export interface TemplateTestEnvironmentSummary {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machineKind: EnvironmentMachineKind;
  readonly writable: boolean;
  readonly connected: boolean;
}

export interface TemplateTestProjectSummary {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly isScratch: boolean;
}

export interface SpaceTemplatesTestSnapshot {
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environments: ReadonlyArray<TemplateTestEnvironmentSummary>;
  readonly projects: ReadonlyArray<TemplateTestProjectSummary>;
  readonly providersByEnvironmentId: ReadonlyMap<EnvironmentId, ReadonlyArray<ServerProvider>>;
  readonly catalogByEnvironmentId: ReadonlyMap<EnvironmentId, OpenArtifactTemplatesCatalogResult>;
  readonly installedByEnvironmentId: ReadonlyMap<
    EnvironmentId,
    ReadonlyArray<InstalledTemplateRecord>
  >;
  readonly latestChangeEventIdByEnvironmentId?: ReadonlyMap<EnvironmentId, string>;
  readonly refreshInstalled?: (environmentId: EnvironmentId) => void;
  readonly onNavigate?: (target: {
    readonly to: string;
    readonly params?: Readonly<Record<string, string>>;
    readonly search?: Readonly<Record<string, unknown>>;
  }) => void;
  readonly fetchCatalog?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: { readonly fetchMode: "initial_if_empty" | "refresh" };
  }) => Promise<OpenArtifactTemplatesCatalogResult>;
  readonly fetchImage?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplatesImageInput;
  }) => Promise<OpenArtifactTemplatesImageResult>;
  readonly previewInstall?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplatesPreviewInstallInput;
  }) => Promise<OpenArtifactTemplatesPreviewInstallResult>;
  readonly install?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplatesInstallInput;
  }) => Promise<OpenArtifactTemplatesInstallResult>;
  readonly previewUpdate?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplatesPreviewUpdateInput;
  }) => Promise<OpenArtifactTemplatesPreviewUpdateResult>;
  readonly applyUpdate?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplatesApplyUpdateInput;
  }) => Promise<OpenArtifactTemplatesApplyUpdateResult>;
  readonly uninstall?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplatesUninstallInput;
  }) => Promise<OpenArtifactTemplatesUninstallResult>;
  readonly submit?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplateSubmitInput;
  }) => Promise<OpenArtifactTemplateSubmitResult>;
  readonly getSubmissionStatus?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplateSubmissionStatusInput;
  }) => Promise<OpenArtifactTemplateSubmissionStatus>;
  readonly answerInstallRequest?: (args: {
    readonly environmentId: EnvironmentId;
    readonly input: OpenArtifactTemplateAnswerInstallRequestInput;
  }) => Promise<AtomCommandResult<OpenArtifactTemplateAnswerInstallRequestResult, unknown>>;
}

export interface SpaceTemplatesTestWorld {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SpaceTemplatesTestSnapshot;
}

const noopSubscribe = () => () => {};
const nullSnapshot = (): SpaceTemplatesTestSnapshot | null => null;

export const SpaceTemplatesTestContext = createContext<SpaceTemplatesTestWorld | null>(null);

function useSpaceTemplatesTestWorld(): SpaceTemplatesTestSnapshot | null {
  const world = useContext(SpaceTemplatesTestContext);
  return useSyncExternalStore(
    world ? world.subscribe : noopSubscribe,
    world ? world.getSnapshot : nullSnapshot,
  );
}

interface TemplateCatalogOverlayEntry {
  readonly catalog: OpenArtifactTemplatesCatalogResult | null;
  readonly baseQueryCatalog: OpenArtifactTemplatesCatalogResult | null;
  readonly refreshing: boolean;
}

function resolveEffectiveCatalog(
  overlay: TemplateCatalogOverlayEntry | undefined,
  queryCatalog: OpenArtifactTemplatesCatalogResult | null,
): OpenArtifactTemplatesCatalogResult | null {
  const overlayFresh =
    overlay?.catalog != null &&
    (overlay.catalog.cachedAt !== null || overlay.catalog.fetchError !== null) &&
    (queryCatalog === null || queryCatalog === overlay.baseQueryCatalog);
  return overlayFresh ? overlay.catalog : (queryCatalog ?? overlay?.catalog ?? null);
}

interface TemplateCatalogOverlayState {
  readonly byEnvironmentId: Readonly<Record<string, TemplateCatalogOverlayEntry>>;
  readonly iconDataUrlByKey: Readonly<Record<string, string>>;
  readonly iconRetryGenerationByEnv: Readonly<Record<string, number>>;
  readonly setRefreshing: (environmentId: EnvironmentId, refreshing: boolean) => void;
  readonly setCatalogResult: (
    environmentId: EnvironmentId,
    catalog: OpenArtifactTemplatesCatalogResult,
    baseQueryCatalog: OpenArtifactTemplatesCatalogResult | null,
  ) => void;
  readonly setCatalogError: (
    environmentId: EnvironmentId,
    fallbackCatalog: OpenArtifactTemplatesCatalogResult | null,
    baseQueryCatalog: OpenArtifactTemplatesCatalogResult | null,
    errorMessage: string,
  ) => void;
  readonly retireSupersededOverlays: (
    entries: ReadonlyArray<readonly [EnvironmentId, OpenArtifactTemplatesCatalogResult | null]>,
  ) => void;
  readonly setIconDataUrl: (key: string, dataUrl: string) => void;
  readonly resetForTests: () => void;
}

export const useTemplateCatalogOverlayStore = create<TemplateCatalogOverlayState>((set) => ({
  byEnvironmentId: {},
  iconDataUrlByKey: {},
  iconRetryGenerationByEnv: {},
  setRefreshing: (environmentId, refreshing) =>
    set((state) => ({
      byEnvironmentId: {
        ...state.byEnvironmentId,
        [environmentId]: {
          catalog: state.byEnvironmentId[environmentId]?.catalog ?? null,
          baseQueryCatalog: state.byEnvironmentId[environmentId]?.baseQueryCatalog ?? null,
          refreshing,
        },
      },
    })),
  setCatalogResult: (environmentId, catalog, baseQueryCatalog) =>
    set((state) => ({
      byEnvironmentId: {
        ...state.byEnvironmentId,
        [environmentId]: {
          catalog,
          baseQueryCatalog,
          refreshing: false,
        },
      },
      iconRetryGenerationByEnv: {
        ...state.iconRetryGenerationByEnv,
        [environmentId]: (state.iconRetryGenerationByEnv[environmentId] ?? 0) + 1,
      },
    })),
  setCatalogError: (environmentId, fallbackCatalog, baseQueryCatalog, errorMessage) =>
    set((state) => {
      const existing = resolveEffectiveCatalog(
        state.byEnvironmentId[environmentId],
        baseQueryCatalog ?? fallbackCatalog,
      );
      return {
        byEnvironmentId: {
          ...state.byEnvironmentId,
          [environmentId]: {
            catalog: {
              entries: existing?.entries ?? [],
              cachedAt: existing?.cachedAt ?? null,
              fetchError: errorMessage,
              sourceLabel: existing?.sourceLabel ?? "",
              repo: existing?.repo ?? "openartifactsai/open-artifacts-templates",
            },
            baseQueryCatalog,
            refreshing: false,
          },
        },
      };
    }),
  retireSupersededOverlays: (entries) =>
    set((state) => {
      let next: Record<string, TemplateCatalogOverlayEntry> | null = null;
      for (const [environmentId, queryCatalog] of entries) {
        if (queryCatalog === null) continue;
        const overlay = state.byEnvironmentId[environmentId];
        if (!overlay || overlay.catalog === null) continue;
        if (queryCatalog !== overlay.baseQueryCatalog) {
          next ??= { ...state.byEnvironmentId };
          if (overlay.refreshing) {
            next[environmentId] = {
              catalog: null,
              baseQueryCatalog: queryCatalog,
              refreshing: true,
            };
          } else {
            delete next[environmentId];
          }
        }
      }
      return next ? { byEnvironmentId: next } : state;
    }),
  setIconDataUrl: (key, dataUrl) =>
    set((state) => ({
      iconDataUrlByKey: {
        ...state.iconDataUrlByKey,
        [key]: dataUrl,
      },
    })),
  resetForTests: () =>
    set({ byEnvironmentId: {}, iconDataUrlByKey: {}, iconRetryGenerationByEnv: {} }),
}));

function useTemplateReadableEnvironments(): ReadonlyArray<EnvironmentId> {
  const world = useSpaceTemplatesTestWorld();
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const connected = useConnectedEnvironmentIds();
  const candidates = directoryEnvironmentIds(primary, connected);
  const readable = useEnvironmentsWithScope(
    candidates.map((environmentId) => ({ environmentId })),
    AuthOrchestrationReadScope,
  );
  if (world) {
    return world.environments.filter((env) => env.connected).map((env) => env.environmentId);
  }
  return candidates.filter((environmentId) => readable.has(environmentId));
}

export function useInstalledTemplatesByEnvironment(): {
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly byEnvironmentId: ReadonlyMap<EnvironmentId, ReadonlyArray<InstalledTemplateRecord>>;
  readonly loadedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly pending: boolean;
} {
  const world = useSpaceTemplatesTestWorld();
  const environmentIds = useTemplateReadableEnvironments();
  const liveIds = world ? [] : environmentIds;
  const results = useAtomValue(installedTemplatesAtoms(environmentIdsKey(liveIds)));

  if (world) {
    const byEnvironmentId = new Map<EnvironmentId, ReadonlyArray<InstalledTemplateRecord>>();
    const loadedEnvironmentIds = new Set<EnvironmentId>();
    for (const envId of environmentIds) {
      byEnvironmentId.set(envId, world.installedByEnvironmentId.get(envId) ?? EMPTY_INSTALLED);
      loadedEnvironmentIds.add(envId);
    }
    return { environmentIds, byEnvironmentId, loadedEnvironmentIds, pending: false };
  }

  const byEnvironmentId = new Map<EnvironmentId, ReadonlyArray<InstalledTemplateRecord>>();
  const loadedEnvironmentIds = new Set<EnvironmentId>();
  let pending = false;

  for (const [index, environmentId] of environmentIds.entries()) {
    const result = results[index];
    if (!result || result._tag === "Initial") {
      pending = true;
      byEnvironmentId.set(environmentId, EMPTY_INSTALLED);
      continue;
    }
    if (AsyncResult.isSuccess(result) && !result.waiting) {
      loadedEnvironmentIds.add(environmentId);
      byEnvironmentId.set(environmentId, result.value.templates);
      continue;
    }
    if (result.waiting) {
      pending = true;
    }
    const data = AsyncResult.getOrElse(result, () => ({ templates: EMPTY_INSTALLED }));
    byEnvironmentId.set(environmentId, data.templates);
  }

  return { environmentIds, byEnvironmentId, loadedEnvironmentIds, pending };
}

/**
 * Pure local-cache check for Space home's Templates button blue dot.
 * Strictly uses `fetchMode: "cache_only"` and never triggers external network traffic.
 */
export function useSpaceTemplatesUpdateIndicator(): boolean {
  const world = useSpaceTemplatesTestWorld();
  const environmentIds = useTemplateReadableEnvironments();
  const liveIds = world ? [] : environmentIds;
  const catalogResults = useAtomValue(cachedCatalogAtoms(environmentIdsKey(liveIds)));
  const installedResults = useAtomValue(installedTemplatesAtoms(environmentIdsKey(liveIds)));
  const overlays = useTemplateCatalogOverlayStore((state) => state.byEnvironmentId);
  const retireSupersededOverlays = useTemplateCatalogOverlayStore(
    (state) => state.retireSupersededOverlays,
  );

  const liveQueryEntries: Array<
    readonly [EnvironmentId, OpenArtifactTemplatesCatalogResult | null]
  > = [];
  for (const [index, environmentId] of environmentIds.entries()) {
    const queryCatalog = world
      ? (world.catalogByEnvironmentId.get(environmentId) ?? null)
      : AsyncResult.getOrElse(catalogResults[index]!, () => null);
    liveQueryEntries.push([environmentId, queryCatalog]);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- permanently drops superseded manual catalog overlays from Zustand store so they cannot resurrect if a later query becomes null
  useEffect(() => {
    retireSupersededOverlays(liveQueryEntries);
  });

  for (const [index, environmentId] of environmentIds.entries()) {
    const queryCatalog = liveQueryEntries[index]?.[1] ?? null;
    const catalog = resolveEffectiveCatalog(overlays[environmentId], queryCatalog);
    if (!catalog || catalog.cachedAt === null) continue;
    const installedLoaded = world
      ? true
      : installedResults[index] !== undefined && AsyncResult.isSuccess(installedResults[index]!);
    const installed = world
      ? (world.installedByEnvironmentId.get(environmentId) ?? EMPTY_INSTALLED)
      : installedLoaded
        ? (
            installedResults[index] as AsyncResult.Success<{
              readonly templates: ReadonlyArray<InstalledTemplateRecord>;
            }>
          ).value.templates
        : EMPTY_INSTALLED;
    for (const entry of catalog.entries) {
      const hasUpdate = installedLoaded
        ? reconcileMarketplaceEntryWithInstalled(entry, installed).updateAvailable
        : entry.updateAvailable;
      if (hasUpdate) {
        return true;
      }
    }
  }

  return false;
}

export function useSpaceTemplatesCatalog() {
  const world = useSpaceTemplatesTestWorld();
  const registry = useContext(RegistryContext);
  const { environments } = useEnvironments();
  const machinesLive = useEnvironmentMachines();
  const environmentIds = useTemplateReadableEnvironments();
  const liveIds = world ? [] : environmentIds;
  const writableSet = useEnvironmentsWithScope(
    liveIds.map((environmentId) => ({ environmentId })),
    AuthOrchestrationOperateScope,
  );
  const catalogResults = useAtomValue(cachedCatalogAtoms(environmentIdsKey(liveIds)));
  const installedResults = useAtomValue(installedTemplatesAtoms(environmentIdsKey(liveIds)));
  const overlays = useTemplateCatalogOverlayStore((state) => state.byEnvironmentId);
  const setRefreshing = useTemplateCatalogOverlayStore((state) => state.setRefreshing);
  const setCatalogResult = useTemplateCatalogOverlayStore((state) => state.setCatalogResult);
  const setCatalogError = useTemplateCatalogOverlayStore((state) => state.setCatalogError);
  const retireSupersededOverlays = useTemplateCatalogOverlayStore(
    (state) => state.retireSupersededOverlays,
  );

  const labelById = world
    ? new Map(world.environments.map((env) => [env.environmentId, env.label]))
    : new Map(environments.map((env) => [env.environmentId, env.label]));
  const machines: ReadonlyMap<EnvironmentId, EnvironmentMachineKind> = world
    ? new Map(world.environments.map((env) => [env.environmentId, env.machineKind]))
    : machinesLive;

  const queryCatalogByEnv = new Map<EnvironmentId, OpenArtifactTemplatesCatalogResult | null>();

  const hosts: HostCatalogSnapshot[] = environmentIds.map((environmentId, index) => {
    if (world) {
      const envMeta = world.environments.find((env) => env.environmentId === environmentId);
      const queryCatalog = world.catalogByEnvironmentId.get(environmentId) ?? null;
      queryCatalogByEnv.set(environmentId, queryCatalog);
      const overlay = overlays[environmentId];
      const effectiveCatalog = resolveEffectiveCatalog(overlay, queryCatalog);
      return {
        environmentId,
        environmentLabel: envMeta?.label ?? environmentId,
        writable: envMeta?.writable ?? true,
        catalog: effectiveCatalog,
        installed: world.installedByEnvironmentId.get(environmentId) ?? EMPTY_INSTALLED,
        installedLoaded: true,
        refreshing: overlay?.refreshing ?? false,
        initialLoading: false,
      };
    }

    const catalogResult = catalogResults[index];
    const installedResult = installedResults[index];
    const queryCatalog = catalogResult ? AsyncResult.getOrElse(catalogResult, () => null) : null;
    queryCatalogByEnv.set(environmentId, queryCatalog);
    const overlay = overlays[environmentId];
    const effectiveCatalog = resolveEffectiveCatalog(overlay, queryCatalog);
    const installedLoaded = installedResult !== undefined && AsyncResult.isSuccess(installedResult);
    const installed = installedLoaded ? installedResult.value.templates : EMPTY_INSTALLED;

    return {
      environmentId,
      environmentLabel: labelById.get(environmentId) ?? environmentId,
      writable: writableSet.has(environmentId),
      catalog: effectiveCatalog,
      installed,
      installedLoaded,
      refreshing: overlay?.refreshing ?? false,
      initialLoading:
        (catalogResult === undefined || catalogResult._tag === "Initial") &&
        overlay?.catalog == null,
    };
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- permanently drops superseded manual catalog overlays from Zustand store so they cannot resurrect if a later query becomes null
  useEffect(() => {
    retireSupersededOverlays([...queryCatalogByEnv.entries()]);
  });

  async function fetchCatalog(
    targetEnvironmentIds: ReadonlyArray<EnvironmentId>,
    fetchMode: "initial_if_empty" | "refresh",
  ) {
    await Promise.all(
      targetEnvironmentIds.map(async (environmentId) => {
        const currentHost = hosts.find((host) => host.environmentId === environmentId);
        const baseQueryCatalog = queryCatalogByEnv.get(environmentId) ?? null;
        setRefreshing(environmentId, true);
        try {
          const result = world?.fetchCatalog
            ? await world.fetchCatalog({ environmentId, input: { fetchMode } })
            : await runAppCommand(registry, fetchOpenArtifactTemplatesCatalog, {
                environmentId,
                input: { fetchMode },
              });
          setCatalogResult(environmentId, result, baseQueryCatalog);
        } catch (cause) {
          const message =
            cause instanceof Error && cause.message.trim().length > 0
              ? cause.message.trim()
              : "Could not reach the official template marketplace.";
          setCatalogError(environmentId, currentHost?.catalog ?? null, baseQueryCatalog, message);
        }
      }),
    );
  }

  return {
    hosts,
    machines,
    fetchCatalog,
  };
}

export function useTemplateLifecycleCommands() {
  const world = useSpaceTemplatesTestWorld();
  const registry = useContext(RegistryContext);

  return {
    previewInstall: (args: {
      readonly environmentId: EnvironmentId;
      readonly input: OpenArtifactTemplatesPreviewInstallInput;
    }) =>
      world?.previewInstall
        ? world.previewInstall(args)
        : runAppCommand(registry, previewOpenArtifactTemplateInstall, args),
    install: (args: {
      readonly environmentId: EnvironmentId;
      readonly input: OpenArtifactTemplatesInstallInput;
    }) =>
      world?.install
        ? world.install(args)
        : runAppCommand(registry, installOpenArtifactTemplate, args),
    previewUpdate: (args: {
      readonly environmentId: EnvironmentId;
      readonly input: OpenArtifactTemplatesPreviewUpdateInput;
    }) =>
      world?.previewUpdate
        ? world.previewUpdate(args)
        : runAppCommand(registry, previewOpenArtifactTemplateUpdate, args),
    applyUpdate: (args: {
      readonly environmentId: EnvironmentId;
      readonly input: OpenArtifactTemplatesApplyUpdateInput;
    }) =>
      world?.applyUpdate
        ? world.applyUpdate(args)
        : runAppCommand(registry, applyOpenArtifactTemplateUpdate, args),
    uninstall: (args: {
      readonly environmentId: EnvironmentId;
      readonly input: OpenArtifactTemplatesUninstallInput;
    }) =>
      world?.uninstall
        ? world.uninstall(args)
        : runAppCommand(registry, uninstallOpenArtifactTemplate, args),
    refreshInstalled: (environmentId: EnvironmentId) => {
      if (world) {
        world.refreshInstalled?.(environmentId);
        return;
      }
      registry.refresh(openArtifactTemplatesInstalled({ environmentId, input: {} }));
      registry.refresh(
        openArtifactTemplatesCatalog({ environmentId, input: { fetchMode: "cache_only" } }),
      );
    },
  };
}

export function useTemplateSubmissionEnvironment(
  targetEnvironmentId: EnvironmentId,
  activeProgressEnvId: EnvironmentId | null,
) {
  const world = useSpaceTemplatesTestWorld();
  const registry = useContext(RegistryContext);
  const livePrimary = useAtomValue(primaryEnvironmentIdAtom);
  const liveProjects = useProjects();
  const { environments: liveEnvironments } = useEnvironments();
  const liveMachines = useEnvironmentMachines();
  const liveWritableSet = useEnvironmentsWithScope(liveEnvironments, AuthOrchestrationOperateScope);
  const liveTargetProviders = useAtomValue(providersIgnoringCheckedAtAtom(targetEnvironmentId));
  const liveTargetSettings: UnifiedSettings = useEnvironmentSettings(targetEnvironmentId);
  const liveProgressConnected = useEnvironmentConnected(activeProgressEnvId);
  const liveProgressChanges = useAtomValue(
    !world && activeProgressEnvId
      ? openArtifactChanges({ environmentId: activeProgressEnvId, input: {} })
      : NO_CHANGES_ATOM,
  );

  const primaryEnvironmentId = world ? world.primaryEnvironmentId : livePrimary;
  const environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly connected: boolean;
    readonly writable: boolean;
  }> = world
    ? world.environments.map((env) => ({
        environmentId: env.environmentId,
        label: env.label,
        connected: env.connected,
        writable: env.writable,
      }))
    : liveEnvironments.map((env) => ({
        environmentId: env.environmentId,
        label: env.label,
        connected: env.connection.phase === "connected",
        writable: liveWritableSet.has(env.environmentId),
      }));

  const machines: ReadonlyMap<EnvironmentId, EnvironmentMachineKind> = world
    ? new Map(world.environments.map((env) => [env.environmentId, env.machineKind]))
    : liveMachines;

  const projects: ReadonlyArray<TemplateTestProjectSummary> = world
    ? world.projects
    : liveProjects.map((project) => ({
        environmentId: project.environmentId,
        id: project.id,
        title: project.title,
        workspaceRoot: project.workspaceRoot,
        defaultModelSelection: project.defaultModelSelection ?? null,
        isScratch: Boolean(project.isScratch),
      }));

  const targetProviders = world
    ? (world.providersByEnvironmentId.get(targetEnvironmentId) ?? [])
    : liveTargetProviders;

  const activeProgressConnected = world
    ? activeProgressEnvId !== null &&
      (world.environments.find((env) => env.environmentId === activeProgressEnvId)?.connected ??
        true)
    : liveProgressConnected;

  const latestChangeEventId = world
    ? activeProgressEnvId !== null
      ? (world.latestChangeEventIdByEnvironmentId?.get(activeProgressEnvId) ?? null)
      : null
    : AsyncResult.isSuccess(liveProgressChanges)
      ? ((liveProgressChanges.value as { readonly eventId?: string } | null)?.eventId ?? "changed")
      : null;

  return {
    primaryEnvironmentId,
    environments,
    machines,
    projects,
    targetProviders,
    targetSettings: liveTargetSettings,
    activeProgressConnected,
    latestChangeEventId,
    onNavigateOverride: world?.onNavigate,
    submit: (args: {
      readonly environmentId: EnvironmentId;
      readonly input: OpenArtifactTemplateSubmitInput;
    }) =>
      world?.submit
        ? world.submit(args)
        : runAppCommand(registry, submitOpenArtifactTemplate, args),
    getSubmissionStatus: (args: {
      readonly environmentId: EnvironmentId;
      readonly input: OpenArtifactTemplateSubmissionStatusInput;
    }) =>
      world?.getSubmissionStatus
        ? world.getSubmissionStatus(args)
        : runAppCommand(registry, getOpenArtifactTemplateSubmissionStatus, args),
    refreshInstalled: (environmentId: EnvironmentId) => {
      if (world) {
        world.refreshInstalled?.(environmentId);
        return;
      }
      registry.refresh(openArtifactTemplatesInstalled({ environmentId, input: {} }));
    },
  };
}

export function useTemplateInstallRequestAnswerCommand() {
  const world = useSpaceTemplatesTestWorld();
  const production = useAtomCommand(answerOpenArtifactTemplateInstallRequest, {
    label: "answer template install request",
    reportFailure: false,
    reportDefect: false,
  });
  return world?.answerInstallRequest ?? production;
}

/**
 * Loads a marketplace template icon exclusively through the host daemon RPC when cache exists.
 * Never makes direct requests to GitHub from the browser.
 */
export function useTemplateIconDataUrl(input: {
  readonly environmentId: EnvironmentId | null;
  readonly slug: string;
  readonly iconPath: string | null;
  readonly installedIconDataUrl: string | null;
  readonly catalogCached: boolean;
  readonly offline: boolean;
}): string | null {
  const world = useSpaceTemplatesTestWorld();
  const registry = useContext(RegistryContext);
  const liveConnected = useEnvironmentConnected(world ? null : input.environmentId);
  const connected = world
    ? (world.environments.find((env) => env.environmentId === input.environmentId)?.connected ??
      true)
    : liveConnected;
  const effectiveOffline = input.offline || !connected;
  const fetchMode: "cache_only" | "initial_if_empty" = effectiveOffline
    ? "cache_only"
    : "initial_if_empty";

  const key =
    input.environmentId && input.iconPath
      ? `${input.environmentId}:${input.slug}:${input.iconPath}`
      : null;
  const cachedInStore = useTemplateCatalogOverlayStore((state) =>
    key ? state.iconDataUrlByKey[key] : undefined,
  );
  const retryGeneration = useTemplateCatalogOverlayStore((state) =>
    input.environmentId ? (state.iconRetryGenerationByEnv[input.environmentId] ?? 0) : 0,
  );
  const setIconDataUrl = useTemplateCatalogOverlayStore((state) => state.setIconDataUrl);
  const [requestedKeys] = useState(() => new Set<string>());
  const prevEffectiveOfflineRef = useRef(effectiveOffline);

  const shouldFetch =
    input.installedIconDataUrl === null &&
    input.catalogCached &&
    key !== null &&
    input.environmentId !== null &&
    input.iconPath !== null &&
    cachedInStore === undefined;

  const fetchImageOverride = world?.fetchImage;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches cached marketplace template icons via local daemon RPC when a cached catalog entry mounts or reconnects
  useEffect(() => {
    const wasOffline = prevEffectiveOfflineRef.current;
    prevEffectiveOfflineRef.current = effectiveOffline;
    if (wasOffline && !effectiveOffline) {
      requestedKeys.clear();
    }
    if (!shouldFetch || !key || !input.environmentId || !input.iconPath) return;
    const attemptKey = `${key}:${fetchMode}:${retryGeneration}`;
    if (requestedKeys.has(attemptKey)) return;
    requestedKeys.add(attemptKey);
    let cancelled = false;
    let settled = false;
    const args = {
      environmentId: input.environmentId,
      input: {
        slug: input.slug,
        path: input.iconPath,
        fetchMode,
      },
    };
    const promise = fetchImageOverride
      ? fetchImageOverride(args)
      : runAppCommand(registry, fetchOpenArtifactTemplateImage, args);
    void promise
      .then((res) => {
        settled = true;
        // Never cache negative results for offline misses or transport errors so reconnecting/refreshing retries cleanly.
        if (!cancelled && res.dataUrl) {
          setIconDataUrl(key, res.dataUrl);
        }
      })
      .catch(() => {
        settled = true;
      });
    return () => {
      cancelled = true;
      if (!settled) {
        requestedKeys.delete(attemptKey);
      }
    };
  }, [
    effectiveOffline,
    fetchImageOverride,
    fetchMode,
    input.environmentId,
    input.iconPath,
    input.slug,
    key,
    registry,
    requestedKeys,
    retryGeneration,
    setIconDataUrl,
    shouldFetch,
  ]);

  return input.installedIconDataUrl ?? cachedInStore ?? null;
}

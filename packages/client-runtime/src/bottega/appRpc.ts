/**
 * [INPUT]: An environment connection runtime, its project catalog, App RPC schemas, and permission grants.
 * [OUTPUT]: App queries, typed commands, database subscriptions, and eligible models for App AI.
 * [POS]: Shared App state for Web and mobile pages and bridges.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BottegaAppAiDrivers,
  isProviderAvailable,
  isProviderTextGenerationCapable,
  type AppChanged,
  type AppRef,
  type EnvironmentId,
  type ModelSelection,
  type ServerProvider,
  WS_METHODS,
} from "@t3tools/contracts";
import {
  type AtomCommand,
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity";
import * as Option from "effect/Option";
import type { EnvironmentRegistry } from "../connection/registry.ts";

export function appAiModelOptions(providers: ReadonlyArray<ServerProvider>) {
  return providers
    .filter(
      (provider) =>
        BottegaAppAiDrivers.has(provider.driver) &&
        provider.enabled &&
        isProviderTextGenerationCapable(provider) &&
        isProviderAvailable(provider) &&
        provider.status !== "error",
    )
    .flatMap((provider) =>
      provider.models
        .filter((model) => model.supportsTextGeneration !== false)
        .map((model) => ({
          selection: {
            instanceId: provider.instanceId,
            model: model.slug,
          } satisfies ModelSelection,
          label: model.name ?? model.slug,
          group: provider.displayName ?? provider.driver,
        })),
    );
}

export function createAppRpc<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
  projectsAtom: Atom.Atom<ReadonlyArray<{ readonly environmentId: EnvironmentId }>>,
) {
  const appChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:apps:changes",
    tag: WS_METHODS.appsSubscribe,
    idleTtlMs: 0,
  });

  const refreshFor = Atom.family((key: string) => {
    const [environmentId, reason, ref] = JSON.parse(key) as [
      EnvironmentId,
      AppChanged["reason"],
      AppRef | null,
    ];
    const changes = appChanges({ environmentId, input: {} });
    return Atom.make((get): AppChanged | null => {
      const event = get(changes);
      if (AsyncResult.isSuccess(event)) {
        const change = event.value;
        const applies =
          ref === null ||
          ((change.projectId === undefined || change.projectId === ref.projectId) &&
            (change.appId === undefined || change.appId === ref.appId));
        if (
          applies &&
          (change.reason === reason || (reason === "errors" && change.reason === "registry"))
        ) {
          return change;
        }
      }
      return Option.getOrNull(get.self<AppChanged>());
    });
  });

  const appListChanges = Atom.family((environmentId: EnvironmentId) => {
    const published = refreshFor(JSON.stringify([environmentId, "registry", null]));
    return Atom.make((get) => ({
      published: get(published),
      projects: get(projectsAtom).filter((project) => project.environmentId === environmentId),
    }));
  });

  const appList = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:apps:list",
    tag: WS_METHODS.appsList,
    refreshTrigger: ({ environmentId }) => appListChanges(environmentId),
  });

  const appDetail = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:apps:get",
    tag: WS_METHODS.appsGet,
    refreshTrigger: ({ environmentId, input }) =>
      refreshFor(JSON.stringify([environmentId, "registry", input])),
  });

  const getAppAccess = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:get-access",
    tag: WS_METHODS.appsGet,
  });

  const appErrors = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:apps:errors",
    tag: WS_METHODS.appsErrors,
    refreshTrigger: ({ environmentId, input }) =>
      refreshFor(JSON.stringify([environmentId, "errors", input])),
  });

  const pinApp = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:pin",
    tag: WS_METHODS.appsPin,
  });

  const clearAppErrors = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:clear-errors",
    tag: WS_METHODS.appsClearErrors,
  });

  const appVersions = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:apps:versions",
    tag: WS_METHODS.appsVersions,
    refreshTrigger: ({ environmentId, input }) =>
      refreshFor(JSON.stringify([environmentId, "registry", input])),
  });
  const restoreApp = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:restore",
    tag: WS_METHODS.appsRestore,
  });
  const appAiSettings = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:apps:settings",
    tag: WS_METHODS.appsGetSettings,
    idleTtlMs: 0,
  });
  const saveAppAiSettings = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:save-settings",
    tag: WS_METHODS.appsSetSettings,
  });
  const appAiLog = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:apps:ai-log",
    tag: WS_METHODS.appsAiLog,
    idleTtlMs: 0,
  });
  const aiCall = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:ai-call",
    tag: WS_METHODS.appsAiCall,
  });
  const agentRun = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:agent-run",
    tag: WS_METHODS.appsAgentRun,
  });

  const reportAppError = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:report-error",
    tag: WS_METHODS.appsReportError,
  });
  const query = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:query",
    tag: WS_METHODS.projectDbQuery,
  });
  const exec = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:exec",
    tag: WS_METHODS.projectDbExec,
  });
  const migrate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:migrate",
    tag: WS_METHODS.projectDbMigrate,
  });
  const migrationWarnings = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:migration-warnings",
    tag: WS_METHODS.appsMigrationWarnings,
  });
  const tables = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:tables",
    tag: WS_METHODS.projectDbTables,
  });
  const put = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:put-file",
    tag: WS_METHODS.filesPut,
  });
  const dbChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:apps:db-changes",
    tag: WS_METHODS.projectDbSubscribe,
    idleTtlMs: 0,
  });

  return {
    appList,
    appDetail,
    getAppAccess,
    appErrors,
    pinApp,
    clearAppErrors,
    appVersions,
    restoreApp,
    appAiSettings,
    saveAppAiSettings,
    appAiLog,
    bridgeRpc: {
      reportAppError,
      query,
      exec,
      migrate,
      migrationWarnings,
      tables,
      put,
      dbChanges,
      aiCall,
      agentRun,
    },
  };
}

export async function runAppCommand<W, A, E>(
  registry: AtomRegistry.AtomRegistry,
  command: AtomCommand<W, A, E>,
  input: W,
) {
  const result = await runAtomCommand(registry, command, input, {
    reportFailure: false,
    reportDefect: false,
  });
  if (result._tag === "Failure") throw squashAtomCommandFailure(result);
  return result.value;
}

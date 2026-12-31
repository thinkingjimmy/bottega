/**
 * [INPUT]: An environment connection runtime, its project catalog, App RPC schemas, and permission grants.
 * [OUTPUT]: App queries, refreshed Space cover grants, typed commands, database subscriptions, and host-resolved App AI selections.
 * [POS]: Shared App state for Web and mobile pages and bridges.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  APP_ASSET_GRANT_TTL_MS,
  type AppChanged,
  type AppDetail,
  type AppRef,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  type AtomCommand,
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Option from "effect/Option";
import type { EnvironmentRegistry } from "../connection/registry.ts";

export function isAppDetailGrantExpired(
  detail: Pick<AppDetail, "accessExpiresAt">,
  nowMs: number,
): boolean {
  return detail.accessExpiresAt > 0 && detail.accessExpiresAt <= nowMs;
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
    // Bucketed grants stay valid for 30-60 minutes and apps.subscribe invalidates on publish/pin/restore.
    staleTimeMs: 20 * 60_000,
    idleTtlMs: 15 * 60_000,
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
  const resolveAiSelections = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:resolve-ai-selections",
    tag: WS_METHODS.appsResolveAiSelections,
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
  const resolveAgent = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:resolve-agent",
    tag: WS_METHODS.appsResolveAgent,
  });
  const agentRun = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:agent-run",
    tag: WS_METHODS.appsAgentRun,
  });

  const reportAppError = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:report-error",
    tag: WS_METHODS.appsReportError,
  });
  // bottega: Use distinct cache keys and methods for documents, installations and the native Base.
  const appDbQuery = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-query",
    tag: WS_METHODS.appDbQuery,
  });
  const appDbExec = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-exec",
    tag: WS_METHODS.appDbExec,
  });
  const appDbTransaction = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-transaction",
    tag: WS_METHODS.appDbTransaction,
  });
  const appDbUpdateRow = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-updaterow",
    tag: WS_METHODS.appDbUpdateRow,
  });
  const appDbMigrate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-migrate",
    tag: WS_METHODS.appDbMigrate,
  });
  const appDbTables = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-tables",
    tag: WS_METHODS.appDbTables,
  });
  const appDbSetTableVisibility = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-settablevisibility",
    tag: WS_METHODS.appDbSetTableVisibility,
  });
  const appDbGetMetadata = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-getmetadata",
    tag: WS_METHODS.appDbGetMetadata,
  });
  const appDbPreviewRetentionPolicy = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-previewretentionpolicy",
    tag: WS_METHODS.appDbPreviewRetentionPolicy,
  });
  const appDbApplyRetentionPolicy = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:document-applyretentionpolicy",
    tag: WS_METHODS.appDbApplyRetentionPolicy,
  });
  const appDbChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:apps:document-changes",
    tag: WS_METHODS.appDbSubscribe,
    idleTtlMs: 0,
  });
  const getProjectFileAccess = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:file-access",
    tag: WS_METHODS.appsGetProjectFileAccess,
  });
  const setProjectFileAccess = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:file-consent",
    tag: WS_METHODS.appsSetProjectFileAccess,
  });
  const workspaceRead = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:workspace-read",
    tag: WS_METHODS.appsWorkspaceRead,
  });
  const workspaceWrite = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:workspace-write",
    tag: WS_METHODS.appsWorkspaceWrite,
  });
  const installedRecords = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:records",
    tag: WS_METHODS.installedAppsRecords,
  });
  const installedRecordChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:installed-apps:record-changes",
    tag: WS_METHODS.installedAppsRecordsSubscribe,
    idleTtlMs: 0,
  });
  const query = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:query",
    tag: WS_METHODS.projectDbQuery,
  });
  const exec = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:exec",
    tag: WS_METHODS.projectDbExec,
  });
  const transaction = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:transaction",
    tag: WS_METHODS.projectDbTransaction,
  });
  const updateRow = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:update-row",
    tag: WS_METHODS.projectDbUpdateRow,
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
  const setTableVisibility = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:set-table-visibility",
    tag: WS_METHODS.projectDbSetTableVisibility,
  });
  const getMetadata = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:get-metadata",
    tag: WS_METHODS.projectDbGetMetadata,
  });
  const previewRetentionPolicy = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:preview-retention-policy",
    tag: WS_METHODS.projectDbPreviewRetentionPolicy,
  });
  const applyRetentionPolicy = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:apply-retention-policy",
    tag: WS_METHODS.projectDbApplyRetentionPolicy,
  });
  // Isolated projectless AppData container RPCs and streams.
  const appDataLibraryChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:app-data:library-changes",
    tag: WS_METHODS.appDataSubscribeLibrary,
    idleTtlMs: 0,
  });
  const appDataLibraryTrigger = Atom.family((environmentId: EnvironmentId) => {
    const changes = appDataLibraryChanges({ environmentId, input: {} });
    let revision = 0;
    let lastEventKey: string | undefined;
    return Atom.make((get) => {
      const event = AsyncResult.getOrElse(get(changes), () => null);
      if (event) {
        const eventKey =
          event.revision !== undefined
            ? `r:${event.revision}`
            : `t:${event.at}:${event.reason}:${event.dataId}`;
        if (eventKey !== lastEventKey) {
          lastEventKey = eventKey;
          revision += 1;
        }
      }
      return revision;
    });
  });
  const appDataList = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:app-data:list",
    tag: WS_METHODS.appDataList,
    refreshTrigger: ({ environmentId }) => appDataLibraryTrigger(environmentId),
  });
  const baseAccess = createEnvironmentRpcCommand(runtime, {
    label: "bottega:base:access",
    tag: WS_METHODS.baseAccess,
  });
  const appDataGet = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:app-data:get",
    tag: WS_METHODS.appDataGet,
    refreshTrigger: ({ environmentId }) => appDataLibraryTrigger(environmentId),
  });
  const appDataCreate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:create",
    tag: WS_METHODS.appDataCreate,
  });
  const appDataDelete = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:delete",
    tag: WS_METHODS.appDataDelete,
  });
  const appDataQuery = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:query",
    tag: WS_METHODS.appDataQuery,
  });
  const appDataExec = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:exec",
    tag: WS_METHODS.appDataExec,
  });
  const appDataTransaction = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:transaction",
    tag: WS_METHODS.appDataTransaction,
  });
  const appDataUpdateRow = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:update-row",
    tag: WS_METHODS.appDataUpdateRow,
  });
  const appDataMigrate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:migrate",
    tag: WS_METHODS.appDataMigrate,
  });
  const appDataTables = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:tables",
    tag: WS_METHODS.appDataTables,
  });
  const appDataSetTableVisibility = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:set-table-visibility",
    tag: WS_METHODS.appDataSetTableVisibility,
  });
  const appDataGetMetadata = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:get-metadata",
    tag: WS_METHODS.appDataGetMetadata,
  });
  const appDataPreviewRetentionPolicy = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:preview-retention-policy",
    tag: WS_METHODS.appDataPreviewRetentionPolicy,
  });
  const appDataApplyRetentionPolicy = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:apply-retention-policy",
    tag: WS_METHODS.appDataApplyRetentionPolicy,
  });
  const appDataListGrants = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:app-data:list-grants",
    tag: WS_METHODS.appDataListGrants,
    refreshTrigger: ({ environmentId }) => appDataLibraryTrigger(environmentId),
  });
  const appDataGrantProject = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:grant-project",
    tag: WS_METHODS.appDataGrantProject,
  });
  const appDataRevokeProject = createEnvironmentRpcCommand(runtime, {
    label: "bottega:app-data:revoke-project",
    tag: WS_METHODS.appDataRevokeProject,
  });
  const appDataChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:app-data:changes",
    tag: WS_METHODS.appDataSubscribe,
    idleTtlMs: 0,
  });
  const createBlankTable = createEnvironmentRpcCommand(runtime, {
    label: "bottega:base:create-blank-table",
    tag: WS_METHODS.projectDbCreateBlankTable,
  });
  const renameTable = createEnvironmentRpcCommand(runtime, {
    label: "bottega:base:rename-table",
    tag: WS_METHODS.projectDbRenameTable,
  });
  const trashTable = createEnvironmentRpcCommand(runtime, {
    label: "bottega:base:trash-table",
    tag: WS_METHODS.projectDbTrashTable,
  });
  const restoreTable = createEnvironmentRpcCommand(runtime, {
    label: "bottega:base:restore-table",
    tag: WS_METHODS.projectDbRestoreTable,
  });
  const openArtifactChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:open-artifacts:changes",
    tag: WS_METHODS.openArtifactsSubscribe,
    idleTtlMs: 0,
  });
  const openArtifactListTrigger = Atom.family((environmentId: EnvironmentId) => {
    const changes = openArtifactChanges({ environmentId, input: {} });
    let libraryVersion = 0;
    let lastEventId: string | undefined;
    return Atom.make((get) => {
      const change = AsyncResult.getOrElse(get(changes), () => null);
      if (change?.reason === "library" && change.eventId !== lastEventId) {
        lastEventId = change.eventId;
        libraryVersion += 1;
      } else if (change?.reason === "library" && change.eventId === undefined) {
        libraryVersion += 1;
      }
      return {
        libraryVersion,
        projects: get(projectsAtom).filter((project) => project.environmentId === environmentId),
      };
    });
  });
  const openArtifactTemplatesTrigger = Atom.family((environmentId: EnvironmentId) => {
    const changes = openArtifactChanges({ environmentId, input: {} });
    let templatesVersion = 0;
    let lastEventId: string | undefined;
    return Atom.make((get) => {
      const change = AsyncResult.getOrElse(get(changes), () => null);
      if (change?.reason === "templates" && change.eventId !== lastEventId) {
        lastEventId = change.eventId;
        templatesVersion += 1;
      } else if (change?.reason === "templates" && change.eventId === undefined) {
        templatesVersion += 1;
      }
      return templatesVersion;
    });
  });
  const openArtifactList = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:open-artifacts:list",
    tag: WS_METHODS.openArtifactsList,
    // The sidebar can keep this list mounted for longer than a signed thumbnail URL lasts.
    refreshIntervalMs: APP_ASSET_GRANT_TTL_MS - 5 * 60_000,
    refreshTrigger: ({ environmentId }) => openArtifactListTrigger(environmentId),
  });
  const projectDesign = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:open-artifacts:project-design",
    tag: WS_METHODS.openArtifactsProjectDesign,
    idleTtlMs: 30_000,
  });
  const createOpenArtifact = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:create",
    tag: WS_METHODS.openArtifactsCreate,
  });
  const updateOpenArtifact = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:update",
    tag: WS_METHODS.openArtifactsUpdate,
  });
  const deleteOpenArtifact = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:delete",
    tag: WS_METHODS.openArtifactsDelete,
  });
  const restoreOpenArtifact = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:restore",
    tag: WS_METHODS.openArtifactsRestore,
  });
  const openOpenArtifact = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:open",
    tag: WS_METHODS.openArtifactsOpen,
  });
  const activateOpenArtifact = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:activate",
    tag: WS_METHODS.openArtifactsActivate,
  });
  const setOpenArtifactToolbar = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:set-toolbar",
    tag: WS_METHODS.openArtifactsSetToolbar,
  });
  const resolveOpenArtifactChat = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:resolve-chat",
    tag: WS_METHODS.openArtifactsResolveChat,
  });
  const openArtifactTemplatesInstalled = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:open-artifacts:templates:installed",
    tag: WS_METHODS.openArtifactsTemplatesInstalled,
    refreshTrigger: ({ environmentId }) => openArtifactTemplatesTrigger(environmentId),
  });
  const openArtifactTemplatesCatalog = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:open-artifacts:templates:catalog",
    tag: WS_METHODS.openArtifactsTemplatesCatalog,
    refreshTrigger: ({ environmentId }) => openArtifactTemplatesTrigger(environmentId),
  });
  const fetchOpenArtifactTemplatesCatalog = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:fetch-catalog",
    tag: WS_METHODS.openArtifactsTemplatesCatalog,
  });
  const fetchOpenArtifactTemplateImage = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:image",
    tag: WS_METHODS.openArtifactsTemplatesImage,
  });
  const previewOpenArtifactTemplateInstall = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:preview-install",
    tag: WS_METHODS.openArtifactsTemplatesPreviewInstall,
  });
  const installOpenArtifactTemplate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:install",
    tag: WS_METHODS.openArtifactsTemplatesInstall,
  });
  const previewOpenArtifactTemplateUpdate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:preview-update",
    tag: WS_METHODS.openArtifactsTemplatesPreviewUpdate,
  });
  const applyOpenArtifactTemplateUpdate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:apply-update",
    tag: WS_METHODS.openArtifactsTemplatesApplyUpdate,
  });
  const uninstallOpenArtifactTemplate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:uninstall",
    tag: WS_METHODS.openArtifactsTemplatesUninstall,
  });
  const submitOpenArtifactTemplate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:submit",
    tag: WS_METHODS.openArtifactsTemplatesSubmit,
  });
  const getOpenArtifactTemplateSubmissionStatus = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:submission-status",
    tag: WS_METHODS.openArtifactsTemplatesSubmissionStatus,
  });
  const answerOpenArtifactTemplateInstallRequest = createEnvironmentRpcCommand(runtime, {
    label: "bottega:open-artifacts:templates:answer-install-request",
    tag: WS_METHODS.openArtifactsTemplatesAnswerInstallRequest,
    concurrency: {
      mode: "singleFlight",
      key: ({ environmentId, input }) =>
        JSON.stringify([environmentId, input.threadId, input.turnItemId]),
    },
  });
  const put = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:put-file",
    tag: WS_METHODS.filesPut,
  });
  const resolveProjectFile = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:resolve-project-file",
    tag: WS_METHODS.appsResolveProjectFile,
  });
  const searchProjectFiles = createEnvironmentRpcCommand(runtime, {
    label: "bottega:apps:search-project-files",
    tag: WS_METHODS.appsSearchProjectFiles,
  });
  const dbChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:apps:db-changes",
    tag: WS_METHODS.projectDbSubscribe,
    idleTtlMs: 0,
  });

  // Installed external App package queries, commands, and change stream.
  const installedAppsChanges = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "bottega:installed-apps:changes",
    tag: WS_METHODS.installedAppsSubscribe,
    idleTtlMs: 0,
  });
  const installedAppsTrigger = Atom.family((environmentId: EnvironmentId) => {
    const changes = installedAppsChanges({ environmentId, input: {} });
    let revision = 0;
    let lastAt: string | undefined;
    return Atom.make((get) => {
      const event = AsyncResult.getOrElse(get(changes), () => null);
      if (event && event.at !== lastAt) {
        lastAt = event.at;
        revision += 1;
      }
      return revision;
    });
  });
  const installedAppsList = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:installed-apps:list",
    tag: WS_METHODS.installedAppsList,
    refreshTrigger: ({ environmentId }) => installedAppsTrigger(environmentId),
  });
  const installedAppsGet = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "bottega:installed-apps:get",
    tag: WS_METHODS.installedAppsGet,
    refreshTrigger: ({ environmentId }) => installedAppsTrigger(environmentId),
    idleTtlMs: 0,
  });
  const installedAppsGetAccess = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:get-access",
    tag: WS_METHODS.installedAppsGet,
  });
  const installedAppsPreviewInstall = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:preview-install",
    tag: WS_METHODS.installedAppsPreviewInstall,
  });
  const installedAppsOpenProject = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:open-project",
    tag: WS_METHODS.installedAppsOpenProject,
  });
  const installedAppsChangeProject = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:project",
    tag: WS_METHODS.installedAppsChangeProject,
  });
  const installedAppsInstall = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:install",
    tag: WS_METHODS.installedAppsInstall,
  });
  const installedAppsCheckUpdate = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:check-update",
    tag: WS_METHODS.installedAppsCheckUpdate,
  });
  const installedAppsRollback = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:rollback",
    tag: WS_METHODS.installedAppsRollback,
  });
  const installedAppsPin = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:pin",
    tag: WS_METHODS.installedAppsPin,
  });
  const installedAppsUninstall = createEnvironmentRpcCommand(runtime, {
    label: "bottega:installed-apps:uninstall",
    tag: WS_METHODS.installedAppsUninstall,
  });

  return {
    appList,
    appDetail,
    appChanges,
    installedAppsChanges,
    getProjectFileAccess,
    setProjectFileAccess,
    getAppAccess,
    appErrors,
    pinApp,
    clearAppErrors,
    appVersions,
    restoreApp,
    resolveAiSelections,
    appAiSettings,
    saveAppAiSettings,
    appAiLog,
    createBlankTable,
    renameTable,
    trashTable,
    restoreTable,
    openArtifactChanges,
    openArtifactList,
    projectDesign,
    createOpenArtifact,
    updateOpenArtifact,
    deleteOpenArtifact,
    restoreOpenArtifact,
    openOpenArtifact,
    activateOpenArtifact,
    setOpenArtifactToolbar,
    resolveOpenArtifactChat,
    baseAccess,
    appDataList,
    appDataGet,
    appDataCreate,
    appDataDelete,
    appDataQuery,
    appDataExec,
    appDataTransaction,
    appDataTables,
    appDataGetMetadata,
    appDataPreviewRetentionPolicy,
    appDataApplyRetentionPolicy,
    appDataListGrants,
    appDataGrantProject,
    appDataRevokeProject,
    appDataChanges,
    installedAppsList,
    installedAppsGet,
    installedAppsGetAccess,
    installedAppsPreviewInstall,
    installedAppsOpenProject,
    installedAppsChangeProject,
    installedAppsInstall,
    installedAppsCheckUpdate,
    installedAppsRollback,
    installedAppsPin,
    installedAppsUninstall,
    openArtifactTemplatesInstalled,
    openArtifactTemplatesCatalog,
    fetchOpenArtifactTemplatesCatalog,
    fetchOpenArtifactTemplateImage,
    previewOpenArtifactTemplateInstall,
    installOpenArtifactTemplate,
    previewOpenArtifactTemplateUpdate,
    applyOpenArtifactTemplateUpdate,
    uninstallOpenArtifactTemplate,
    submitOpenArtifactTemplate,
    getOpenArtifactTemplateSubmissionStatus,
    answerOpenArtifactTemplateInstallRequest,
    bridgeRpc: {
      workspaceRead,
      workspaceWrite,
      installedRecords,
      installedRecordChanges,
      appDbChanges,
      appDbQuery,
      appDbExec,
      appDbTransaction,
      appDbUpdateRow,
      appDbMigrate,
      appDbTables,
      appDbSetTableVisibility,
      appDbGetMetadata,
      appDbPreviewRetentionPolicy,
      appDbApplyRetentionPolicy,
      reportAppError,
      query,
      exec,
      transaction,
      updateRow,
      migrate,
      migrationWarnings,
      tables,
      setTableVisibility,
      getMetadata,
      previewRetentionPolicy,
      applyRetentionPolicy,
      appDataQuery,
      appDataExec,
      appDataTransaction,
      appDataUpdateRow,
      appDataMigrate,
      appDataTables,
      appDataSetTableVisibility,
      appDataGetMetadata,
      appDataPreviewRetentionPolicy,
      appDataApplyRetentionPolicy,
      appDataChanges,
      put,
      resolveProjectFile,
      searchProjectFiles,
      dbChanges,
      aiCall,
      resolveAgent,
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

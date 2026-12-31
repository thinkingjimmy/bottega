/**
 * [INPUT]: An authenticated document transport, an App reference, and the scoped environment commands.
 * [OUTPUT]: A document bridge with grant renewal, optional Base cold-start catalog prefetch, subscriptions, SDK call history, unified attachment downloads, project file opening/search, and native Base exports.
 * [POS]: Shared by Web and mobile App surfaces. The host binds the project and App ID.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ApprovedAi } from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { EnvironmentAuthorizationError } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  decodeWorkspaceCall,
  workspaceContext,
  type ProjectFileAccess,
  type ProjectFileRef,
  APP_FILE_LIMIT,
  APP_RECENT_CALL_LIMIT,
  AppAgentRun,
  AppAgentStarted,
  AppAiCall,
  type AppAiSelection,
  type AppAiDocument,
  type AppAiResult,
  AppAttachmentDownloadInput,
  AppBrowserOpenDetailInput,
  AppMigrationWarningInput,
  AppSearchProjectFilesInput,
  BaseDockPayload,
  BaseHeaderPayload,
  BaseMenuPayload,
  ProjectBaseSelection,
  BaseSearchStatePayload,
  BASE_TABLE_LIST_ROUTE,
  maxBaseRouteLength,
  BOTTEGA_BASE_APP_ID,
  UNSUPPORTED_APP_BROWSER_CAPABILITIES,
  baseTableFromRoute,
  matchBrowserPathTemplate,
  normalizeBrowserPathname,
  parseProjectFilePath,
  type AppAccess,
  type AppAttachmentDownloadResult,
  type AppAttachmentDownloadStatus,
  type AppBrowserCapabilities,
  type AppBrowserObserveEvent,
  type AppBrowserState,
  type AppCallSummary,
  type AppDataId,
  type AppOpenProjectFileResult,
  type AppOpenProjectFileStatus,
  type AppResolveProjectFileResult,
  type AppSearchProjectFilesResult,
  type BaseChromeCapabilities,
  type BaseDock,
  type BaseDockAction,
  type BaseHeader,
  type BaseHeaderInsets,
  type BaseMenu,
  type BaseMenuAction,
  type BasePinState,
  type BaseSearchCommand,
  type BaseSearchState,
  AppErrorReport,
  AppRuntimeError,
  type AppDetail,
  type AppDbDocument,
  type InstalledProjectOpen,
  InstalledAppError,
  ProjectRecordRequest,
  APP_INSTALLED_ASSET_ROUTE_PREFIX,
  type BottegaErrorCode,
  ProjectDbApplyRetentionOptions,
  ProjectDbError,
  ProjectDbExecOptions,
  ProjectDbMigrateOptions,
  ProjectDbPreviewRetentionOptions,
  ProjectDbQueryOptions,
  type ProjectDbQueryResult,
  ProjectDbTableVisibilityOptions,
  type ProjectDbTablesResult,
  ProjectDbTransactionOptions,
  ProjectDbUpdateRowOptions,
} from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { type createAppRpc, runAppCommand } from "./appRpc.ts";

export type AppTheme = "light" | "dark";
export type AppSurface = "page" | "panel" | "window";
export type AppDbTarget =
  | {
      readonly kind: "installedProject";
      readonly projectId: ProjectId;
      readonly ref: InstalledProjectOpen;
      readonly canWrite: boolean;
      readonly storage: "memory" | "project";
    }
  | { readonly kind: "project"; readonly projectId: ProjectId }
  | { readonly kind: "appData"; readonly environmentId: EnvironmentId; readonly dataId: AppDataId };
export type {
  AppAccess,
  AppAttachmentDownloadResult,
  AppAttachmentDownloadStatus,
  AppOpenProjectFileResult,
  AppOpenProjectFileStatus,
  AppSearchProjectFilesResult,
};
export type AppProjectFileOpenRequest = {
  readonly relativePath: string;
};
export type AppAttachmentDownloadRequest = {
  readonly id: string;
  readonly name: string;
  readonly mimeType?: string | undefined;
  readonly url: string;
};
export type AppAiHost = {
  readonly document: AppAiDocument;
  readonly selections: readonly AppAiSelection[];
  readonly visible: (binding: AppAiSelection) => boolean;
  readonly authorize?: (binding: AppAiSelection) => Promise<boolean>;
  readonly refresh: () => void;
};
export type AppContextUpdates = {
  aiHost?: AppAiHost | undefined;
  route: string;
  routeRevision: number;
  locale: string;
  canWrite: boolean;
  workspace?: ProjectFileAccess | undefined;
  paused?: boolean | undefined;
  pin?: BasePinState | undefined;
  bottomInset?: number | undefined;
  headerInsets?: BaseHeaderInsets | undefined;
};
type BridgeError = { code: BottegaErrorCode; message: string };
export type AppBridgePort = { send: (data: unknown) => void; close: () => void };
type BridgeMessages = { invalidRequest: string; forbidden: string; unavailable: string };
type AppChannel = {
  port: AppBridgePort;
  assetMount: string | undefined;
  subscriptions: Map<number, () => void>;
  tasks: Set<() => void>;
  recentCalls: ReadonlyArray<AppCallSummary>;
  context: AppContextUpdates;
  transfers: Set<string>;
  epoch: number;
  openProjectFileSeq: number;
  browserSubscribed: boolean;
};

export interface AppBrowserBridgeController {
  readonly capabilities: () => AppBrowserCapabilities;
  readonly getState: () => AppBrowserState;
  readonly open: () => Promise<AppBrowserState>;
  readonly setObserveSubscribed: (subscribed: boolean) => Promise<AppBrowserState>;
  readonly readThumbnail?: (ref: string) => Promise<string | null>;
  readonly openDetail: (path: string) => Promise<void>;
  readonly closeDetail: () => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface AppBrowserBridgePushHandle {
  readonly pushBrowserCapabilities: (capabilities: AppBrowserCapabilities) => void;
  readonly pushBrowserState: (state: AppBrowserState) => void;
  readonly pushBrowserObserveEvent: (event: AppBrowserObserveEvent) => void;
}

const isEnvironmentAuthorizationError = Schema.is(EnvironmentAuthorizationError);
const recordParams = Schema.decodeUnknownSync(ProjectRecordRequest, { onExcessProperty: "error" });
const baseSelectionParams = Schema.decodeUnknownSync(ProjectBaseSelection, {
  onExcessProperty: "error",
});
const queryParams = Schema.decodeUnknownSync(ProjectDbQueryOptions);
const execParams = Schema.decodeUnknownSync(ProjectDbExecOptions);
const transactionParams = Schema.decodeUnknownSync(ProjectDbTransactionOptions);
const updateRowParams = Schema.decodeUnknownSync(ProjectDbUpdateRowOptions);
const migrationParams = Schema.decodeUnknownSync(ProjectDbMigrateOptions);
const tableVisibilityParams = Schema.decodeUnknownSync(ProjectDbTableVisibilityOptions);
const previewRetentionParams = Schema.decodeUnknownSync(ProjectDbPreviewRetentionOptions);
const applyRetentionParams = Schema.decodeUnknownSync(ProjectDbApplyRetentionOptions);
const subscribeParams = Schema.decodeUnknownSync(
  Schema.Struct({
    subscriptionId: Schema.Int,
    tables: Schema.Array(Schema.String).check(Schema.isMaxLength(500)),
  }),
);
const unsubscribeParams = Schema.decodeUnknownSync(Schema.Struct({ subscriptionId: Schema.Int }));
const reportParams = Schema.decodeUnknownSync(AppErrorReport);
const aiParams = Schema.decodeUnknownSync(
  Schema.Struct({
    configuration: Schema.optionalKey(Schema.String),
    name: AppAiCall.fields.name,
    input: AppAiCall.fields.input,
  }),
);
const agentParams = Schema.decodeUnknownSync(
  Schema.Struct({
    prompt: AppAgentRun.fields.prompt,
    title: AppAgentRun.fields.title,
  }),
);
const isAgentStarted = Schema.is(AppAgentStarted);
const resizeParams = Schema.decodeUnknownSync(Schema.Struct({ height: Schema.Finite }));
const shareCsvParams = Schema.decodeUnknownSync(
  Schema.Struct({
    name: Schema.String.check(Schema.isMaxLength(255)),
    text: Schema.String.check(Schema.isMaxLength(APP_FILE_LIMIT)),
  }),
);
const downloadAttachmentParams = Schema.decodeUnknownSync(AppAttachmentDownloadInput);
const openDetailParams = Schema.decodeUnknownSync(AppBrowserOpenDetailInput);
const searchProjectFilesParams = Schema.decodeUnknownSync(
  Schema.Struct({
    query: AppSearchProjectFilesInput.fields.query,
    limit: AppSearchProjectFilesInput.fields.limit,
  }),
);
const DOWNLOAD_ACCESS_RENEW_LEAD_MS = 60_000;
const BASE_FIELDS_TABLE = "_base_fields";
const BASE_VIEWS_TABLE = "_base_views";
const BASE_FIELDS_PREFETCH_SQL = `SELECT * FROM "${BASE_FIELDS_TABLE}" ORDER BY position, column_name`;
const BASE_VIEWS_PREFETCH_SQL = `SELECT * FROM "${BASE_VIEWS_TABLE}" ORDER BY position, id`;
const BASE_METADATA_PREFETCH_LIMIT = 500;

function buildAttachmentDownloadUrl(fileUrlPrefix: string, id: string, name: string): string {
  const url = new URL(id, fileUrlPrefix);
  url.searchParams.set("download", "1");
  if (name.length > 0) url.searchParams.set("name", name);
  return url.href;
}
const baseHeaderParams = Schema.decodeUnknownSync(BaseHeaderPayload);
const baseDockParams = Schema.decodeUnknownSync(BaseDockPayload);
const baseMenuParams = Schema.decodeUnknownSync(BaseMenuPayload);
const baseSearchParams = Schema.decodeUnknownSync(BaseSearchStatePayload);
const isInstallError = Schema.is(InstalledAppError);
const isDbError = Schema.is(ProjectDbError);
const isAppError = Schema.is(AppRuntimeError);
const isDenied = Schema.is(EnvironmentAuthorizationError);

const failed = (code: BottegaErrorCode, message: string) => new AppRuntimeError({ code, message });

function bridgeError(cause: unknown, messages: BridgeMessages): BridgeError {
  if (isInstallError(cause))
    return { code: cause.code === "conflict" ? "conflict" : "NOT_GRANTED", message: cause.message };
  if (isDbError(cause) || isAppError(cause)) return { code: cause.code, message: cause.message };
  if (Schema.isSchemaError(cause))
    return { code: "invalid_request", message: messages.invalidRequest };
  if (isDenied(cause))
    return {
      code: "invalid_request",
      message: messages.forbidden,
    };
  return { code: "host_unavailable", message: messages.unavailable };
}

export function isAppBridgeRequest(value: unknown): value is {
  bottega: 1;
  type: "request";
  id: number;
  method: string;
  params: unknown;
  session?: string;
} {
  if (!value || typeof value !== "object") return false;
  const request = value as { bottega?: unknown; type?: unknown; id?: unknown; method?: unknown };
  return (
    request.bottega === 1 &&
    request.type === "request" &&
    typeof request.id === "number" &&
    Number.isSafeInteger(request.id) &&
    typeof request.method === "string"
  );
}

function base64(bytes: Uint8Array): string {
  if ("toBase64" in bytes && typeof bytes.toBase64 === "function")
    return bytes.toBase64() as string;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 24_576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24_576))));
  }
  return parts.join("");
}

const migrationWarningParams = Schema.decodeUnknownSync(AppMigrationWarningInput);

export type AppBridgeOptions = {
  authorizeTask?: (selection: ModelSelection) => Promise<ApprovedAi | null | undefined>;
  rpc: ReturnType<typeof createAppRpc>["bridgeRpc"];
  messages: BridgeMessages;
  taskStatus: (threadId: ThreadId) => Atom.Atom<string | undefined>;
  registry: AtomRegistry.AtomRegistry;
  environmentId: EnvironmentId;
  app: AppDetail;
  context: () => AppContextUpdates & { theme: AppTheme; surface: AppSurface };
  access: () => AppAccess | undefined;
  renewAccess: () => Promise<AppAccess | undefined>;
  onReady: () => void;
  onAccessInvalidated?: (() => void) | undefined;
  onTask: (threadId: ThreadId) => void;
  onRoute?: ((route: string) => void) | undefined;
  onShareCsv?: (name: string, bytes: Uint8Array) => Promise<boolean>;
  onDownloadAttachment?:
    | ((request: AppAttachmentDownloadRequest) => Promise<AppAttachmentDownloadStatus>)
    | undefined;
  onHeader?: ((header: BaseHeader) => void) | undefined;
  onDock?: ((dock: BaseDock) => void) | undefined;
  onAskBase?: ((selection: ProjectBaseSelection) => Promise<void>) | undefined;
  onMenu?: ((menu: BaseMenu) => void) | undefined;
  onSearch?: ((state: BaseSearchState) => void) | undefined;
  onTogglePin?: (() => Promise<void> | void) | undefined;
  onOpenInNewWindow?: (() => Promise<void> | void) | undefined;
  onCloseCard?: (() => Promise<void> | void) | undefined;
  onHeaderHover?: ((hovered: boolean) => void) | undefined;
  onOpenProjectFile?:
    | ((
        request: AppProjectFileOpenRequest,
      ) => Promise<AppOpenProjectFileStatus> | AppOpenProjectFileStatus)
    | undefined;
  canOpenProjectFile?: boolean | undefined;
  canSearchProjectFiles?: boolean | undefined;
  prefetchBaseCatalog?: boolean | undefined;
  /** Host-bound database target; defaults to the App's project database and never accepts client-supplied target IDs. */
  dbTarget?: AppDbTarget | undefined;
  browser?: AppBrowserBridgeController | undefined;
};

export function createAppBridge(input: AppBridgeOptions) {
  const { rpc: bridgeRpc, messages, registry, environmentId, app } = input;
  const { projectId, appId, version } = app;
  const dbTarget: AppDbTarget = input.dbTarget ?? { kind: "project", projectId };
  // bottega: The document and its mount come only from the authenticated host.
  const packaged = app.entryUrl.includes(APP_INSTALLED_ASSET_ROUTE_PREFIX + "/");
  const document: AppDbDocument | undefined =
    dbTarget.kind === "project" && appId !== BOTTEGA_BASE_APP_ID
      ? {
          projectId,
          appId,
          snapshotId: app.snapshotId,
          mount:
            new URL(app.entryUrl, "https://app.invalid").pathname
              .split("/")
              .find((s) => s.startsWith("~")) ?? "",
        }
      : undefined;
  const ref = { projectId, appId, version };
  let channel: AppChannel | undefined;
  let targetInvalidated = false;
  let generation = 0;
  let openProjectFileEnabled =
    Boolean(input.onOpenProjectFile) && (input.canOpenProjectFile ?? true);
  let searchProjectFilesEnabled =
    appId === BOTTEGA_BASE_APP_ID && Boolean(input.canSearchProjectFiles);

  const askBase =
    app.builtIn &&
    appId === BOTTEGA_BASE_APP_ID &&
    dbTarget.kind === "project" &&
    dbTarget.projectId === projectId
      ? input.onAskBase
      : undefined;
  function buildCapabilities(): BaseChromeCapabilities {
    const baseCapabilities: BaseChromeCapabilities =
      appId === BOTTEGA_BASE_APP_ID
        ? {
            ...(askBase ? { askBase: true } : {}),
            ...(input.onHeader ? { setHeader: true } : {}),
            ...(input.onDock ? { setDock: true } : {}),
            ...(input.onMenu ? { setMenu: true } : {}),
            ...(input.onSearch ? { setSearch: true } : {}),
            ...(input.onTogglePin ? { togglePin: true } : {}),
            ...(input.onOpenInNewWindow ? { openInNewWindow: true } : {}),
            ...(input.onCloseCard ? { closeCard: true } : {}),
            ...(input.onHeaderHover ? { headerHover: true } : {}),
            ...(searchProjectFilesEnabled ? { searchProjectFiles: true } : {}),
          }
        : {};
    return {
      ...baseCapabilities,
      ...(openProjectFileEnabled ? { openProjectFile: true } : {}),
    };
  }

  const call = <W, A, E>(
    command: Parameters<typeof runAppCommand<{ environmentId: EnvironmentId; input: W }, A, E>>[1],
    payload: W,
    targetEnvId: EnvironmentId = environmentId,
  ) => runAppCommand(registry, command, { environmentId: targetEnvId, input: payload });

  type Command<W, A, E> = Parameters<
    typeof runAppCommand<{ environmentId: EnvironmentId; input: W }, A, E>
  >[1];
  const projectCall = <W, A, E>(
    host: Command<W, A, E>,
    scoped: Command<{ document: AppDbDocument; request: W }, A, E>,
    request: W,
  ) => (document ? call(scoped, { document, request }) : call(host, request));
  const assertDbTargetActive = () => {
    if (targetInvalidated) {
      throw failed("data_deleted", "This App dataset was deleted and can no longer be accessed.");
    }
  };

  const basePrefetch = (() => {
    if (
      !input.prefetchBaseCatalog ||
      appId !== BOTTEGA_BASE_APP_ID ||
      dbTarget.kind !== "project"
    ) {
      return undefined;
    }
    let disposed = false;
    let tablesSettled = false;
    let tablesConsumed = false;
    let tablesPromise: Promise<ProjectDbTablesResult> | undefined;
    const metadataQueries = new Map<string, Promise<ProjectDbQueryResult>>();
    let unsubscribeChanges: (() => void) | undefined;

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      tablesPromise = undefined;
      metadataQueries.clear();
      unsubscribeChanges?.();
      unsubscribeChanges = undefined;
    };

    const maybeFinish = () => {
      if (tablesConsumed && tablesSettled && metadataQueries.size === 0) dispose();
    };

    const startMetadataQuery = (sql: string) => {
      const pending = call(bridgeRpc.query, {
        projectId,
        sql,
        params: [],
        limit: BASE_METADATA_PREFETCH_LIMIT,
        offset: 0,
      });
      metadataQueries.set(sql, pending);
      void pending.catch(() => {
        if (metadataQueries.get(sql) === pending) {
          metadataQueries.delete(sql);
          maybeFinish();
        }
      });
    };

    const changesStream = bridgeRpc.dbChanges({
      environmentId,
      input: { projectId, tables: [] },
    });
    unsubscribeChanges = registry.subscribe(changesStream, (event) => {
      if (AsyncResult.isSuccess(event)) dispose();
    });

    const pendingTables = call(bridgeRpc.tables, { projectId });
    tablesPromise = pendingTables;
    void pendingTables.then(
      (tables) => {
        tablesSettled = true;
        if (disposed) return;
        const names = new Set(tables.map((table) => table.name));
        if (names.has(BASE_FIELDS_TABLE)) startMetadataQuery(BASE_FIELDS_PREFETCH_SQL);
        if (names.has(BASE_VIEWS_TABLE)) startMetadataQuery(BASE_VIEWS_PREFETCH_SQL);
        maybeFinish();
      },
      () => {
        // Release the temporary dbChanges subscription immediately if the initial table prefetch fails.
        dispose();
      },
    );

    return {
      dispose,
      consumeTables(): Promise<ProjectDbTablesResult> | undefined {
        if (disposed || !tablesPromise) return undefined;
        const pending = tablesPromise;
        tablesPromise = undefined;
        tablesConsumed = true;
        maybeFinish();
        return pending;
      },
      consumeQuery(
        parsed: ReturnType<typeof queryParams>,
      ): Promise<ProjectDbQueryResult> | undefined {
        if (
          disposed ||
          (parsed.params?.length ?? 0) !== 0 ||
          parsed.limit !== BASE_METADATA_PREFETCH_LIMIT ||
          (parsed.offset ?? 0) !== 0 ||
          parsed.withTableVersion !== undefined ||
          parsed.withRecordIdentity !== undefined
        ) {
          return undefined;
        }
        const pending = metadataQueries.get(parsed.sql);
        if (!pending) return undefined;
        metadataQueries.delete(parsed.sql);
        maybeFinish();
        return pending;
      },
    };
  })();

  // bottega: A port never gets to choose its owner or borrow another port's transfer.
  const owner: ProjectFileRef | undefined =
    !app.manifest.projectFiles ||
    app.builtIn ||
    dbTarget.kind === "appData" ||
    dbTarget.projectId !== projectId
      ? undefined
      : dbTarget.kind === "installedProject"
        ? dbTarget.ref.projectId === projectId &&
          dbTarget.ref.activationId === app.activationId &&
          dbTarget.ref.snapshotId === app.snapshotId
          ? {
              kind: "installedProject",
              projectId,
              installationId: dbTarget.ref.installationId,
              bindingId: dbTarget.ref.bindingId,
            }
          : undefined
        : packaged
          ? undefined
          : { kind: "project", projectId, appId };

  function cancelTransfer(access: ProjectFileAccess, transferId: string) {
    if (owner)
      void call(bridgeRpc.workspaceRead, {
        ref: owner,
        version: access.version,
        request: { operation: "cancel", transferId },
      }).catch(() => {});
  }
  function invalidate(active: AppChannel) {
    active.epoch++;
    const access = active.context.workspace;
    if (access) for (const transfer of active.transfers) cancelTransfer(access, transfer);
    active.transfers.clear();
  }
  async function workspaceRequest(active: AppChannel, method: string, params: unknown) {
    const { epoch, transfers } = active;
    const access = active.context.workspace;
    if (!owner || !access || !access.read.length || access.prompt !== "none")
      return { status: "permission_denied" };
    if (
      access.version.snapshotId !== app.snapshotId ||
      access.version.activationId !== app.activationId
    )
      return { status: "stale_snapshot" };
    const op = decodeWorkspaceCall(method, params);
    if (!op || (op.kind === "write" && !access.write.length))
      return { status: "permission_denied" };
    const previous = "transferId" in op.request ? op.request.transferId : undefined;
    if (previous && !transfers.has(previous)) return { status: "transfer_expired" };
    const target = { ref: owner, version: access.version };
    try {
      const result =
        op.kind === "read"
          ? await call(bridgeRpc.workspaceRead, { ...target, request: op.request })
          : await call(bridgeRpc.workspaceWrite, { ...target, request: op.request });
      const transfer =
        "transferId" in result && !("done" in result && result.done)
          ? result.transferId
          : undefined;
      if (active.epoch !== epoch || channel !== active) {
        if (transfer) cancelTransfer(access, transfer);
        return { status: "stale_grant" };
      }
      if (previous && !transfer) {
        transfers.delete(previous);
        if (result.status !== "ok" && op.request.operation !== "cancel")
          cancelTransfer(access, previous);
      }
      if (transfer) transfers.add(transfer);
      if (result.status === "stale_grant" || result.status === "stale_snapshot")
        input.onAccessInvalidated?.();
      return result;
    } catch (error) {
      if (!isEnvironmentAuthorizationError(error)) throw error;
      input.onAccessInvalidated?.();
      return { status: "permission_denied" };
    }
  }

  function closeChannel() {
    const previous = channel;
    channel = undefined;
    if (previous?.browserSubscribed) {
      previous.browserSubscribed = false;
      void input.browser?.setObserveSubscribed(false).catch(() => {});
    }
    if (previous) invalidate(previous);
    previous?.port.close();
    for (const unsubscribe of previous?.subscriptions.values() ?? []) unsubscribe();
    for (const dispose of previous?.tasks ?? []) dispose();
  }

  function watchTask(active: AppChannel, threadId: ThreadId) {
    const atom = input.taskStatus(threadId);
    const check = () => {
      const status = registry.get(atom);
      const final =
        status === "completed" || status === "failed"
          ? status
          : status === "cancelled" || status === "interrupted" || status === "rolled_back"
            ? "cancelled"
            : undefined;
      if (!final) return;
      active.port.send({
        bottega: 1,
        type: "event",
        event: "agentdone",
        payload: { threadId, status: final },
      });
      dispose();
      active.tasks.delete(dispose);
    };
    const dispose = registry.subscribe(atom, check);
    active.tasks.add(dispose);
    check();
  }

  function configurations(host: AppAiHost | undefined) {
    return Object.fromEntries(
      (app.manifest.ai?.functions ?? []).map((fn) => [
        fn.name,
        host?.selections.find((t) => t.access === (fn.access ?? "none"))?.configuration ?? null,
      ]),
    );
  }
  async function structured(active: AppChannel, params: unknown): Promise<AppAiResult> {
    const { name, input: data, configuration } = aiParams(params);
    const host = active.context.aiHost;
    const fn = app.manifest.ai?.functions.find((f) => f.name === name);
    if (!fn || (dbTarget.kind === "installedProject" && (fn.access !== "none" || !owner)))
      return { status: "permission_denied" };
    const binding = host?.selections.find((t) => t.access === (fn.access ?? "none"));
    if (!host || !binding) return { status: "agent_unavailable" };
    const target = host.document;
    if (
      target.version.activationId !== app.activationId ||
      target.version.snapshotId !== app.snapshotId
    )
      return { status: "stale_snapshot" };
    if (
      target.ref.projectId !== projectId ||
      (target.ref.kind === "installedProject"
        ? owner?.kind !== "installedProject" ||
          target.ref.installationId !== owner.installationId ||
          target.ref.bindingId !== owner.bindingId
        : dbTarget.kind !== "project" || target.ref.appId !== appId)
    )
      return { status: "permission_denied" };
    if (configuration !== binding.configuration || !host.visible(binding)) {
      host.refresh();
      return { status: "selection_changed" };
    }
    if (host.authorize) {
      const { epoch } = active;
      if (!(await host.authorize(binding))) return { status: "permission_denied" };
      if (
        channel !== active ||
        active.epoch !== epoch ||
        active.context.paused ||
        !host.visible(binding) ||
        configurations(active.context.aiHost)[name] !== configuration
      ) {
        return { status: "selection_changed" };
      }
    }
    const result = await call(bridgeRpc.aiCall, {
      ...target,
      name,
      ...(data === undefined ? {} : { input: data }),
      expectedSelection: binding.expectedSelection,
    });
    if ("status" in result) {
      if (
        result.status === "stale_grant" ||
        result.status === "permission_denied" ||
        result.status === "stale_snapshot"
      )
        input.onAccessInvalidated?.();
      host.refresh();
      return result;
    }
    if (active.context.paused || configurations(active.context.aiHost)[name] !== configuration)
      return { status: "selection_changed" };
    return result;
  }
  async function handle(active: AppChannel, method: string, params: unknown) {
    const { port, subscriptions } = active;
    if (active.context.paused) {
      if (method === "ai.call") return { status: "stale_snapshot" };
      if (method.startsWith("workspace.")) return { status: "stale_snapshot" };
      throw failed("NOT_GRANTED", "Reopen this App to continue.");
    }
    if (method.startsWith("workspace.")) return workspaceRequest(active, method, params);
    if (packaged && dbTarget.kind === "project")
      throw failed("NOT_GRANTED", "Missing installed App identity.");
    if (dbTarget.kind === "installedProject") {
      if (method === "app.error") return {};
      if (method === "db.records") {
        const request = recordParams(params);
        if (
          !(active.context.workspace ? active.context.canWrite : dbTarget.canWrite) &&
          (request.operation === "put" || request.operation === "delete")
        )
          throw failed("NOT_GRANTED", "This project is read-only.");
        return call(bridgeRpc.installedRecords, { ref: dbTarget.ref, request });
      }
      if (method === "ai.call") return structured(active, params);
      if (method !== "db.subscribe" && method !== "db.unsubscribe" && method !== "assets.renew")
        throw failed("NOT_GRANTED", "This method is unavailable to installed project Apps.");
    }
    switch (method) {
      case "db.query": {
        assertDbTargetActive();
        const parsed = queryParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataQuery,
            { ...parsed, dataId: dbTarget.dataId },
            dbTarget.environmentId,
          );
        }
        const prefetched = basePrefetch?.consumeQuery(parsed);
        if (prefetched) return prefetched;
        return projectCall(bridgeRpc.query, bridgeRpc.appDbQuery, {
          ...parsed,
          ...(askBase && parsed.withRecordIdentity ? { withBaseRecords: true } : {}),
          projectId: dbTarget.projectId,
        });
      }
      case "db.exec": {
        assertDbTargetActive();
        basePrefetch?.dispose();
        const parsed = execParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataExec,
            { ...parsed, dataId: dbTarget.dataId, source: "app" },
            dbTarget.environmentId,
          );
        }
        return projectCall(bridgeRpc.exec, bridgeRpc.appDbExec, {
          ...parsed,
          projectId: dbTarget.projectId,
          source: "app",
        });
      }
      case "db.transaction": {
        assertDbTargetActive();
        basePrefetch?.dispose();
        const parsed = transactionParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataTransaction,
            { ...parsed, dataId: dbTarget.dataId, source: "app" },
            dbTarget.environmentId,
          );
        }
        return projectCall(bridgeRpc.transaction, bridgeRpc.appDbTransaction, {
          ...parsed,
          projectId: dbTarget.projectId,
          source: "app",
        });
      }
      case "db.updateRow": {
        assertDbTargetActive();
        basePrefetch?.dispose();
        const parsed = updateRowParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataUpdateRow,
            { ...parsed, dataId: dbTarget.dataId, source: "app" },
            dbTarget.environmentId,
          );
        }
        return projectCall(bridgeRpc.updateRow, bridgeRpc.appDbUpdateRow, {
          ...parsed,
          projectId: dbTarget.projectId,
          source: "app",
        });
      }
      case "db.migrate": {
        assertDbTargetActive();
        basePrefetch?.dispose();
        const parsed = migrationParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataMigrate,
            { ...parsed, dataId: dbTarget.dataId, source: `app:${appId}` },
            dbTarget.environmentId,
          );
        }
        return projectCall(bridgeRpc.migrate, bridgeRpc.appDbMigrate, {
          ...parsed,
          projectId: dbTarget.projectId,
          source: `app:${appId}`,
        });
      }
      case "db.migrationWarnings": {
        if (appId !== BOTTEGA_BASE_APP_ID || dbTarget.kind !== "project")
          throw failed("invalid_request", "Only Base can preview schema changes.");
        const preview = migrationWarningParams({
          ...(params as object),
          projectId: dbTarget.projectId,
        });
        return call(bridgeRpc.migrationWarnings, preview);
      }
      case "db.tables": {
        assertDbTargetActive();
        if (dbTarget.kind === "appData") {
          return call(bridgeRpc.appDataTables, { dataId: dbTarget.dataId }, dbTarget.environmentId);
        }
        const prefetched = basePrefetch?.consumeTables();
        if (prefetched) return prefetched;
        return projectCall(bridgeRpc.tables, bridgeRpc.appDbTables, {
          projectId: dbTarget.projectId,
        });
      }
      case "db.setTableVisibility": {
        assertDbTargetActive();
        basePrefetch?.dispose();
        const parsed = tableVisibilityParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataSetTableVisibility,
            { ...parsed, dataId: dbTarget.dataId },
            dbTarget.environmentId,
          );
        }
        return projectCall(bridgeRpc.setTableVisibility, bridgeRpc.appDbSetTableVisibility, {
          ...parsed,
          projectId: dbTarget.projectId,
        });
      }
      case "db.getMetadata": {
        assertDbTargetActive();
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataGetMetadata,
            { dataId: dbTarget.dataId },
            dbTarget.environmentId,
          );
        }
        return projectCall(bridgeRpc.getMetadata, bridgeRpc.appDbGetMetadata, {
          projectId: dbTarget.projectId,
        });
      }
      case "db.previewRetentionPolicy": {
        assertDbTargetActive();
        const parsed = previewRetentionParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataPreviewRetentionPolicy,
            { ...parsed, dataId: dbTarget.dataId },
            dbTarget.environmentId,
          );
        }
        return projectCall(
          bridgeRpc.previewRetentionPolicy,
          bridgeRpc.appDbPreviewRetentionPolicy,
          { ...parsed, projectId: dbTarget.projectId },
        );
      }
      case "db.applyRetentionPolicy": {
        assertDbTargetActive();
        basePrefetch?.dispose();
        const parsed = applyRetentionParams(params);
        if (dbTarget.kind === "appData") {
          return call(
            bridgeRpc.appDataApplyRetentionPolicy,
            { ...parsed, dataId: dbTarget.dataId, source: "app" },
            dbTarget.environmentId,
          );
        }
        return projectCall(bridgeRpc.applyRetentionPolicy, bridgeRpc.appDbApplyRetentionPolicy, {
          ...parsed,
          projectId: dbTarget.projectId,
          source: "app",
        });
      }
      case "db.subscribe": {
        assertDbTargetActive();
        const { subscriptionId, tables } = subscribeParams(params);
        if (subscriptions.has(subscriptionId)) return {};
        if (subscriptions.size >= 32)
          throw failed("invalid_request", "The App has too many subscriptions.");
        if (dbTarget.kind === "appData") {
          const stream = bridgeRpc.appDataChanges({
            environmentId: dbTarget.environmentId,
            input: { dataId: dbTarget.dataId, tables },
          });
          const unsubscribe = registry.subscribe(stream, (event) => {
            if (channel === active && !active.context.paused && AsyncResult.isSuccess(event)) {
              const { tables: changed, schemaChanged, deleted } = event.value;
              if (deleted) {
                targetInvalidated = true;
                for (const stop of active.subscriptions.values()) stop();
                active.subscriptions.clear();
              }
              port.send({
                bottega: 1,
                type: "event",
                event: "db.changed",
                payload: {
                  subscriptionId,
                  tables: changed,
                  schemaChanged,
                  ...(deleted ? { deleted: true } : {}),
                },
              });
            }
          });
          subscriptions.set(subscriptionId, unsubscribe);
          return {};
        }
        const request = { projectId: dbTarget.projectId, tables };
        const stream =
          dbTarget.kind === "installedProject"
            ? bridgeRpc.installedRecordChanges({
                environmentId,
                input: { ref: dbTarget.ref, tables },
              })
            : document
              ? bridgeRpc.appDbChanges({ environmentId, input: { document, request } })
              : bridgeRpc.dbChanges({ environmentId, input: request });
        const unsubscribe = registry.subscribe(stream, (event) => {
          if (channel === active && !active.context.paused && AsyncResult.isSuccess(event)) {
            const { tables: changed, schemaChanged } = event.value;
            port.send({
              bottega: 1,
              type: "event",
              event: "db.changed",
              payload: { subscriptionId, tables: changed, schemaChanged },
            });
          }
        });
        subscriptions.set(subscriptionId, unsubscribe);
        return {};
      }
      case "db.unsubscribe": {
        const { subscriptionId } = unsubscribeParams(params);
        subscriptions.get(subscriptionId)?.();
        subscriptions.delete(subscriptionId);
        return {};
      }
      case "ai.call":
        if (dbTarget.kind === "appData") {
          throw failed("NOT_GRANTED", "Installed Apps cannot call AI providers.");
        }
        return structured(active, params);
      case "agent.run": {
        if (dbTarget.kind === "appData") {
          throw failed("NOT_GRANTED", "Installed Apps cannot run agents.");
        }
        const task = agentParams(params);
        const target = {
          ...ref,
          ...(app.activationId
            ? {
                document: {
                  ref: { kind: "project" as const, projectId, appId },
                  version: active.context.workspace?.version ?? {
                    activationId: app.activationId,
                    snapshotId: app.snapshotId,
                    grantRevision: null,
                  },
                },
              }
            : {}),
        };
        if (!input.authorizeTask) return call(bridgeRpc.agentRun, { ...target, ...task });
        const { epoch } = active;
        const current = () =>
          channel === active && active.epoch === epoch && !active.context.paused;
        const selection = await call(bridgeRpc.resolveAgent, target);
        const approvedAi = current() && (await input.authorizeTask(selection));
        if (approvedAi === null && current())
          throw failed("consent_cancelled", "The task was cancelled.");
        if (!approvedAi || !current()) throw failed("NOT_GRANTED", "The task was not sent.");
        return call(bridgeRpc.agentRun, { ...target, ...task, approvedAi });
      }
      case "assets.renew":
        if (!(await input.renewAccess()))
          throw failed("host_unavailable", "Could not renew the App's resource access.");
        return {};
      case "files.put": {
        if (dbTarget.kind === "appData") {
          throw failed("NOT_GRANTED", "Installed Apps cannot write project files.");
        }
        const file = params as { name?: unknown; bytes?: unknown } | null;
        if (
          typeof file?.name !== "string" ||
          file.name.length === 0 ||
          file.name.length > 255 ||
          (!(file.bytes instanceof ArrayBuffer) && typeof file.bytes !== "string")
        ) {
          throw failed("invalid_request", "Choose a valid file and name.");
        }
        if (file.bytes instanceof ArrayBuffer && file.bytes.byteLength > APP_FILE_LIMIT)
          throw failed("too_large", "The file exceeds 25 MB.");
        const bytes =
          typeof file.bytes === "string" ? file.bytes : base64(new Uint8Array(file.bytes));
        const padding = bytes.endsWith("==") ? 2 : bytes.endsWith("=") ? 1 : 0;
        if ((bytes.length / 4) * 3 - padding > APP_FILE_LIMIT)
          throw failed("too_large", "The file exceeds 25 MB.");
        if (
          typeof file.bytes === "string" &&
          (bytes.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(bytes))
        )
          throw failed("invalid_request", "Choose a valid file and name.");
        const result = await call(bridgeRpc.put, {
          projectId,
          name: file.name,
          bytes,
        });
        if (!(await input.renewAccess()))
          throw failed("host_unavailable", "Could not renew the App's file access.");
        return result;
      }
      case "app.error":
        if (dbTarget.kind === "appData") return {};
        return call(bridgeRpc.reportAppError, {
          ...ref,
          report: reportParams(params),
          recentCalls: active.recentCalls,
        });
      case "ui.routeChanged": {
        const route = (params as { route?: unknown } | null)?.route;
        if (
          appId !== BOTTEGA_BASE_APP_ID ||
          typeof route !== "string" ||
          route.length > maxBaseRouteLength ||
          (route !== "" && route !== BASE_TABLE_LIST_ROUTE && !baseTableFromRoute(route))
        )
          throw failed("invalid_request", "Choose a valid Base route.");
        input.onRoute?.(route);
        return {};
      }
      case "ui.resize":
        resizeParams(params);
        return {};
      case "ui.shareCsv": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onShareCsv)
          throw failed("method_not_found", "CSV sharing is available in native Base.");
        const { name, text } = shareCsvParams(params);
        if (!name.endsWith(".csv")) throw failed("invalid_request", "Choose a CSV file name.");
        const bytes = new TextEncoder().encode(text);
        if (bytes.byteLength > APP_FILE_LIMIT) throw failed("too_large", "The file exceeds 25 MB.");
        if (!(await input.onShareCsv(name, bytes)))
          throw failed(
            "host_unavailable",
            "Saving and sharing files is unavailable on this device.",
          );
        return {};
      }
      case "ui.downloadAttachment": {
        const { id, name, mimeType } = downloadAttachmentParams(params);
        if (!input.onDownloadAttachment) {
          return { status: "unavailable" } satisfies AppAttachmentDownloadResult;
        }
        const displayName = name ?? "";
        const downloadWith = (current: AppAccess) =>
          input.onDownloadAttachment!({
            id,
            name: displayName,
            ...(mimeType !== undefined ? { mimeType } : {}),
            url: buildAttachmentDownloadUrl(current.fileUrlPrefix, id, displayName),
          });

        let currentAccess = input.access();
        let renewed = false;
        // oxlint-disable-next-line effecttsgo/global-date -- Plain async bridge handler compares signed grant expiry against wall clock.
        const now = Date.now();
        if (!currentAccess || currentAccess.expiresAt <= now + DOWNLOAD_ACCESS_RENEW_LEAD_MS) {
          const fresh = await input.renewAccess();
          if (fresh) {
            currentAccess = fresh;
            renewed = true;
          } else if (!currentAccess || currentAccess.expiresAt <= now) {
            return { status: "unauthorized" } satisfies AppAttachmentDownloadResult;
          }
        }

        const firstStatus = await downloadWith(currentAccess);
        if (firstStatus !== "unauthorized" || renewed) {
          return { status: firstStatus } satisfies AppAttachmentDownloadResult;
        }

        const refreshed = await input.renewAccess();
        if (!refreshed) {
          return { status: "unauthorized" } satisfies AppAttachmentDownloadResult;
        }
        const retryStatus = await downloadWith(refreshed);
        return { status: retryStatus } satisfies AppAttachmentDownloadResult;
      }
      case "ui.askBase": {
        assertDbTargetActive();
        if (!askBase)
          throw failed("method_not_found", "Only a project Base can ask about a selection.");
        await askBase(baseSelectionParams(params));
        return {};
      }
      case "ui.setHeader": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onHeader)
          throw failed("method_not_found", "Host header updates are available in Base.");
        input.onHeader(baseHeaderParams(params));
        return {};
      }
      case "ui.setDock": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onDock)
          throw failed("method_not_found", "Host dock updates are available in Base.");
        input.onDock(baseDockParams(params));
        return {};
      }
      case "ui.setMenu": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onMenu)
          throw failed("method_not_found", "Host menu updates are available in Base.");
        input.onMenu(baseMenuParams(params));
        return {};
      }
      case "ui.setSearch": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onSearch)
          throw failed("method_not_found", "Host search updates are available in Base.");
        input.onSearch(baseSearchParams(params));
        return {};
      }
      case "ui.togglePin": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onTogglePin)
          throw failed("method_not_found", "Navigation pinning is available in Base.");
        await input.onTogglePin();
        return {};
      }
      case "ui.openInNewWindow": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onOpenInNewWindow)
          throw failed("method_not_found", "Opening in a new window is available in Base.");
        await input.onOpenInNewWindow();
        return {};
      }
      case "ui.closeCard": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onCloseCard)
          throw failed("method_not_found", "Closing the card is available in Base.");
        await input.onCloseCard();
        return {};
      }
      case "ui.setHeaderHover": {
        if (appId !== BOTTEGA_BASE_APP_ID || !input.onHeaderHover)
          throw failed("method_not_found", "Header hover updates are available in Base.");
        const hovered = Boolean(
          params && typeof params === "object" && "hovered" in params && params.hovered === true,
        );
        input.onHeaderHover(hovered);
        return {};
      }
      case "ui.openProjectFile": {
        if (dbTarget.kind === "appData" || !input.onOpenProjectFile || !openProjectFileEnabled) {
          throw failed("method_not_found", "Opening project files is unavailable on this surface.");
        }
        const rawPath =
          params && typeof params === "object" && "path" in params ? params.path : undefined;
        const parsed = parseProjectFilePath(rawPath);
        if (!parsed.ok) {
          return { status: parsed.reason } satisfies AppOpenProjectFileResult;
        }
        const requestSeq = ++active.openProjectFileSeq;
        let resolved: AppResolveProjectFileResult;
        try {
          resolved = await call(bridgeRpc.resolveProjectFile, {
            projectId,
            path: parsed.path,
          });
        } catch (cause) {
          if (isEnvironmentAuthorizationError(cause)) {
            return { status: "unauthorized" } satisfies AppOpenProjectFileResult;
          }
          const code =
            cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
          const message = cause instanceof Error ? cause.message : "";
          if (
            code === "host_unavailable" ||
            code === "method_not_found" ||
            /method not found|unknown rpc|not supported/i.test(message)
          ) {
            return { status: "unavailable" } satisfies AppOpenProjectFileResult;
          }
          return { status: "failed" } satisfies AppOpenProjectFileResult;
        }
        if (
          channel !== active ||
          active.openProjectFileSeq !== requestSeq ||
          !openProjectFileEnabled
        ) {
          return { status: "unavailable" } satisfies AppOpenProjectFileResult;
        }
        if (resolved.status !== "ok" || !resolved.relativePath) {
          return {
            status: resolved.status === "ok" ? "failed" : resolved.status,
          } satisfies AppOpenProjectFileResult;
        }
        try {
          const status = await input.onOpenProjectFile({
            relativePath: resolved.relativePath,
          });
          return { status } satisfies AppOpenProjectFileResult;
        } catch {
          return { status: "failed" } satisfies AppOpenProjectFileResult;
        }
      }
      case "ui.searchProjectFiles": {
        if (appId !== BOTTEGA_BASE_APP_ID || !searchProjectFilesEnabled) {
          throw failed("method_not_found", "Searching project files is available in Base.");
        }
        const { query, limit } = searchProjectFilesParams(params ?? { query: "" });
        try {
          return await call(bridgeRpc.searchProjectFiles, {
            projectId,
            query,
            ...(limit !== undefined ? { limit } : {}),
          });
        } catch {
          return { entries: [], truncated: false } satisfies AppSearchProjectFilesResult;
        }
      }
      case "browser.getState": {
        if (!input.browser) {
          return {
            viewOpen: false,
            detailOpen: false,
            panelOpen: false,
            canGoBack: false,
            canGoForward: false,
            status: "unavailable",
            capabilities: UNSUPPORTED_APP_BROWSER_CAPABILITIES,
          } satisfies AppBrowserState;
        }
        return input.browser.getState();
      }
      case "browser.open": {
        if (!input.browser) {
          throw failed("UNSUPPORTED", "Browser view is not available on this surface.");
        }
        return input.browser.open();
      }
      case "browser.observe.start": {
        if (!input.browser) {
          throw failed("UNSUPPORTED", "Browser observation is not available on this surface.");
        }
        active.browserSubscribed = true;
        try {
          return await input.browser.setObserveSubscribed(true);
        } catch (cause) {
          active.browserSubscribed = false;
          throw cause;
        }
      }
      case "browser.observe.stop": {
        active.browserSubscribed = false;
        if (input.browser) {
          await input.browser.setObserveSubscribed(false);
        }
        return {};
      }
      case "browser.readThumbnail": {
        const ref = (params as { ref?: unknown } | null)?.ref;
        if (
          !app.manifest.browser?.observe?.thumbnails?.cache ||
          typeof ref !== "string" ||
          !/^[a-zA-Z0-9_-]{43}$/.test(ref)
        )
          return null;
        return input.browser?.readThumbnail?.(ref) ?? null;
      }
      case "browser.openDetail": {
        if (!input.browser) {
          throw failed("UNSUPPORTED", "Browser detail view is not available on this surface.");
        }
        const { path } = openDetailParams(params);
        const canonical = normalizeBrowserPathname(path);
        const detailPaths = app.manifest.browser?.detailPaths ?? [];
        if (
          !canonical ||
          !detailPaths.some((template) => matchBrowserPathTemplate(template, canonical))
        ) {
          throw failed("OUT_OF_SCOPE", "This path is outside the App's declared detail paths.");
        }
        await input.browser.openDetail(canonical);
        return {};
      }
      case "browser.closeDetail": {
        if (!input.browser) {
          throw failed("UNSUPPORTED", "Browser detail view is not available on this surface.");
        }
        await input.browser.closeDetail();
        return {};
      }
      case "browser.close": {
        if (!input.browser) {
          throw failed("UNSUPPORTED", "Browser view is not available on this surface.");
        }
        active.browserSubscribed = false;
        await input.browser.close();
        return {};
      }
      default:
        throw failed("method_not_found", "The App host does not support this method.");
    }
  }

  async function onRequest(active: AppChannel, data: unknown) {
    if (channel !== active) return;
    if (
      data &&
      typeof data === "object" &&
      "bottega" in data &&
      data.bottega === 1 &&
      "type" in data &&
      data.type === "event" &&
      "event" in data &&
      data.event === "app.ready"
    ) {
      input.onReady();
      return;
    }
    if (!isAppBridgeRequest(data)) return;
    const { port } = active;
    const { id, method, params } = data;
    const started = performance.now();
    let success = false;
    try {
      const result = await handle(active, method, params);
      if (active.context.paused && method !== "ai.call" && !method.startsWith("workspace."))
        throw failed("NOT_GRANTED", "The App is paused.");
      if (channel === active) {
        port.send({ bottega: 1, type: "response", id, result });
        if (method === "agent.run" && isAgentStarted(result)) {
          watchTask(active, result.threadId);
          input.onTask(result.threadId);
        }
      }
      success = true;
    } catch (cause) {
      if (isDbError(cause) && cause.code === "data_deleted") {
        targetInvalidated = true;
      }
      if (channel === active)
        port.send({ bottega: 1, type: "response", id, error: bridgeError(cause, messages) });
    } finally {
      if (method !== "app.error" && method.length > 0 && method.length <= 100) {
        const sql =
          params && typeof params === "object" && "sql" in params && typeof params.sql === "string"
            ? params.sql.slice(0, 8000)
            : undefined;
        // Recorded in the same task as the response, before the SDK can report this call's failure.
        active.recentCalls = [
          {
            method,
            ...(sql === undefined ? {} : { sql }),
            success,
            durationMs: Math.round(performance.now() - started),
          },
          ...active.recentCalls,
        ].slice(0, APP_RECENT_CALL_LIMIT);
      }
    }
  }

  function connect(data: unknown, port: AppBridgePort) {
    if (!isAppBridgeRequest(data) || data.method !== "init") return;
    const { id, params } = data;
    if (!params || typeof params !== "object" || !("sdk" in params) || params.sdk !== "1") {
      port.send({
        bottega: 1,
        type: "response",
        id,
        error: bridgeError(failed("invalid_request", "Unsupported App SDK."), messages),
      });
      port.close();
      return;
    }
    // A reload keeps the iframe's window proxy and creates a new port for the incoming document.
    if (generation > 0) basePrefetch?.dispose();
    closeChannel();
    const mount = "assetMount" in params ? params.assetMount : undefined;
    const assetMount =
      typeof mount === "string" && mount.length <= 2_000 && /^~[\w-]+\.[\w-]+$/.test(mount)
        ? mount
        : undefined;
    const { routeRevision, workspace, paused, aiHost, ...context } = input.context();
    const active: AppChannel = {
      port,
      assetMount,
      subscriptions: new Map(),
      tasks: new Set(),
      recentCalls: [],
      transfers: new Set(),
      epoch: 0,
      context: { ...context, routeRevision, workspace, paused, aiHost },
      openProjectFileSeq: 0,
      browserSubscribed: false,
    };
    channel = active;
    generation++;
    const mergedCapabilities = buildCapabilities();
    const capabilities: BaseChromeCapabilities | undefined =
      Object.keys(mergedCapabilities).length > 0 ? mergedCapabilities : undefined;
    port.send({
      bottega: 1,
      type: "response",
      id,
      result: {
        appId,
        projectId,
        ...context,
        ...(app.manifest.ai ? { aiConfigurations: configurations(aiHost) } : {}),
        ...(owner && workspace ? { workspace: workspaceContext(workspace) } : {}),
        browser: input.browser
          ? input.browser.capabilities()
          : UNSUPPORTED_APP_BROWSER_CAPABILITIES,
        ...input.access(),
        ...(dbTarget.kind === "installedProject" ? { storage: dbTarget.storage } : {}),
        ...(capabilities ? { capabilities } : {}),
      },
    });
    input.onReady();
    return (request: unknown) => void onRequest(active, request);
  }

  return {
    connect,
    assetMount: () => channel?.assetMount,
    generation: () => generation,
    probe() {
      channel?.port.send({ bottega: 1, type: "event", event: "app.probe", payload: {} });
    },
    setAccess(access: AppAccess) {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "app.access",
        payload: access,
      });
    },
    updateCapabilities(next: {
      readonly openProjectFile?: boolean | undefined;
      readonly searchProjectFiles?: boolean | undefined;
    }) {
      const nextOpen =
        next.openProjectFile !== undefined
          ? Boolean(input.onOpenProjectFile) && next.openProjectFile
          : openProjectFileEnabled;
      const nextSearch =
        next.searchProjectFiles !== undefined
          ? appId === BOTTEGA_BASE_APP_ID && next.searchProjectFiles
          : searchProjectFilesEnabled;
      if (nextOpen === openProjectFileEnabled && nextSearch === searchProjectFilesEnabled) return;
      openProjectFileEnabled = nextOpen;
      searchProjectFilesEnabled = nextSearch;
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "capabilitieschange",
        payload: buildCapabilities(),
      });
    },
    updateContext(next: AppContextUpdates) {
      if (!channel) return;
      const { port, context } = channel;
      if (next.route !== context.route || next.routeRevision !== context.routeRevision) {
        port.send({ bottega: 1, type: "event", event: "navigate", payload: next.route });
      }
      if (next.locale !== context.locale) {
        port.send({
          bottega: 1,
          type: "event",
          event: "localechange",
          payload: next.locale,
        });
      }
      if (
        app.manifest.ai &&
        JSON.stringify(configurations(next.aiHost)) !==
          JSON.stringify(configurations(context.aiHost))
      ) {
        port.send({
          bottega: 1,
          type: "event",
          event: "aiconfigurationchange",
          payload: configurations(next.aiHost),
        });
      }
      if (next.canWrite !== context.canWrite) {
        port.send({
          bottega: 1,
          type: "event",
          event: "permissionschange",
          payload: next.canWrite,
        });
      }
      if (
        owner &&
        (next.paused !== context.paused ||
          JSON.stringify(next.workspace) !== JSON.stringify(context.workspace))
      ) {
        invalidate(channel);
        port.send({
          bottega: 1,
          type: "event",
          event: "workspacepermissionschange",
          payload: next.workspace ? workspaceContext(next.workspace) : undefined,
        });
      }
      if (
        next.paused &&
        next.workspace &&
        next.workspace.version.activationId !== app.activationId
      ) {
        for (const unsubscribe of channel.subscriptions.values()) unsubscribe();
        channel.subscriptions.clear();
        for (const dispose of channel.tasks) dispose();
        channel.tasks.clear();
      }
      if (
        next.pin?.canToggle !== context.pin?.canToggle ||
        next.pin?.pinned !== context.pin?.pinned
      ) {
        if (next.pin) {
          port.send({
            bottega: 1,
            type: "event",
            event: "pinchange",
            payload: next.pin,
          });
        }
      }
      if (next.bottomInset !== context.bottomInset && typeof next.bottomInset === "number") {
        port.send({
          bottega: 1,
          type: "event",
          event: "bottominsetchange",
          payload: next.bottomInset,
        });
      }
      if (
        next.headerInsets?.left !== context.headerInsets?.left ||
        next.headerInsets?.right !== context.headerInsets?.right ||
        next.headerInsets?.height !== context.headerInsets?.height ||
        next.headerInsets?.focused !== context.headerInsets?.focused ||
        next.headerInsets?.headerHovered !== context.headerInsets?.headerHovered
      ) {
        const payload: BaseHeaderInsets = next.headerInsets ?? { left: 0, right: 0 };
        port.send({
          bottega: 1,
          type: "event",
          event: "headerinsetschange",
          payload,
        });
      }
      channel.context = next;
    },
    openMenu() {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "openmenu",
        payload: undefined,
      });
    },
    dockAction(action: BaseDockAction) {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "dockaction",
        payload: action,
      });
    },
    menuAction(action: BaseMenuAction) {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "menuaction",
        payload: action,
      });
    },
    searchCommand(command: BaseSearchCommand) {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "searchcommand",
        payload: command,
      });
    },
    goBack() {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "back",
        payload: undefined,
      });
    },
    setTheme: (theme: AppTheme) => {
      const port = channel?.port;
      port?.send({
        bottega: 1,
        type: "event",
        event: "themechange",
        payload: { theme },
      });
    },
    pushBrowserCapabilities(capabilities: AppBrowserCapabilities) {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "browser.permissions",
        payload: capabilities,
      });
    },
    pushBrowserState(state: AppBrowserState) {
      channel?.port.send({
        bottega: 1,
        type: "event",
        event: "browser.state",
        payload: state,
      });
    },
    pushBrowserObserveEvent(event: AppBrowserObserveEvent) {
      if (!channel?.browserSubscribed) return;
      channel.port.send({
        bottega: 1,
        type: "event",
        event: "browser.observe",
        payload: event,
      });
    },
    close() {
      basePrefetch?.dispose();
      closeChannel();
    },
  };
}

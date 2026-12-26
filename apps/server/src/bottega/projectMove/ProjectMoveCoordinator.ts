/**
 * [INPUT]: Host SQLite client, ServerConfig, ServerEnvironment, ServerSettingsService, ProjectStoreV2, ManagedProjectFolders, RepositoryIdentityResolver, ThreadManagementService, optional OrchestrationEventStore, ProjectDb, AppRegistry, ScheduledTaskService, PeerLinks, HttpClient, ProjectMoveFence, and PR 1/PR 2 preflight/git/archive/OpenArtifact helpers.
 * [OUTPUT]: `ProjectMoveCoordinator` Effect service implementing source-side preflight, lease-fenced start, chunked upload, `commit_pending`/`cancelling` crash-safe convergence, startup recovery, read-only archive export, progress streaming, and agent proposal `waiting_turn_end` lifecycle.
 * [POS]: Source-host A orchestrator for Bottega project move. Guarantees single active move per project, hard-forbids MCP/agent calls to `start`, and never re-sends `/commit` once `cancel_requested = 1` is persisted.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Reads workspace files, archive chunks, and staging directories directly for streaming transfer and read-only fallback export.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import {
  CommandId,
  EnvironmentId,
  EventId,
  IsoDateTime,
  ProjectId,
  type RunId,
  ScheduledTaskId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  MovedOutProjectNotice,
  PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX,
  PROJECT_MOVE_CHUNK_BYTES,
  PROJECT_MOVE_MAX_BYTES,
  PROJECT_MOVE_MAX_ENTRIES,
  type ProjectMoveAcceptProposalInput,
  type ProjectMoveAcceptProposalResult,
  type ProjectMoveBlocker,
  type ProjectMoveCancelInput,
  ProjectMoveCapabilitiesResult,
  type ProjectMoveDeclineProposalInput,
  ProjectMoveError,
  type ProjectMoveErrorCode,
  type ProjectMoveExportReadOnlyArchiveInput,
  type ProjectMoveExportReadOnlyArchiveResult,
  type ProjectMoveGetStatusInput,
  ProjectMoveId,
  ProjectMoveInProgressError,
  type ProjectMoveOutgoingPhase,
  ProjectMovePeerAbortResponse,
  ProjectMovePeerChunkResponse,
  ProjectMovePeerCommitResponse,
  ProjectMovePeerInitRequest,
  ProjectMovePeerInitResponse,
  ProjectMovePeerStatusResponse,
  type ProjectMovePhase,
  type ProjectMovePreflightInput,
  type ProjectMovePreflightResult,
  type ProjectMoveProposalStatus,
  type ProjectMoveRecheckInput,
  type ProjectMoveStartInput,
  type ProjectMoveStatus,
  type ProjectMoveStreamEvent,
  ProjectMovedOutError,
  pickProjectMoveSettingsWhitelist,
} from "@t3tools/contracts/bottega";
import { ORCHESTRATION_V2_HANDOFF_BLOCKING_RUN_STATUSES } from "@t3tools/contracts/orchestrationV2";
import type { ProjectScript } from "@t3tools/contracts/project";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as HttpBody from "effect/http/HttpBody";
// bottega: Follow only the origin whose identity and transport were checked.
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { AppRegistry } from "../../apps/AppRegistry.ts";
import * as ServerConfig from "../../config.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as McpInvocationContext from "../../mcp/McpInvocationContext.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ThreadManagement from "../../orchestration-v2/ThreadManagementService.ts";
import * as OrchestrationEventStore from "../../persistence/OrchestrationEventStore.ts";
import * as PeerLinks from "../../peer/PeerLinks.ts";
import * as ManagedProjectFolders from "../../project/ManagedProjectFolders.ts";
import * as RepositoryIdentityResolver from "../../project/RepositoryIdentityResolver.ts";
import { ProjectDb } from "../../projectDb/ProjectDb.ts";
import { readBaseIndex } from "../../projectDb/tableIndex/BaseTableIndex.ts";
import * as ScheduledTaskService from "../../scheduledTasks/ScheduledTaskService.ts";
import { forkParked } from "../../serverActivation.ts";
import * as ServerSettings from "../../serverSettings.ts";
import { packProjectArchive } from "./archive.ts";
import { computeProjectWorkspaceFingerprint, scanProjectWorkspace } from "./filter.ts";
import { preflightProjectGit, stageCleanGitDirectory } from "./gitClean.ts";
import { scanProjectOpenArtifacts } from "./openArtifactReg.ts";
import { preflightProjectDbReadOnly } from "./preflightDb.ts";
import { ProjectMoveFence } from "./ProjectMoveFence.ts";

const OUTGOING_STAGING_DIR_NAME = "project-move-staging-out";
const READONLY_EXPORTS_DIR_NAME = "project-move-exports";
const CHUNK_SHA256_HEADER = "x-chunk-sha256";
const DEFAULT_POLL_INTERVAL_MS = 500;
const DEFAULT_MAX_RECONCILE_POLLS = 120;
const ACTIVE_RUN_STATUS_SET = new Set<string>(ORCHESTRATION_V2_HANDOFF_BLOCKING_RUN_STATUSES);

const decodeCapabilities = Schema.decodeUnknownEffect(ProjectMoveCapabilitiesResult);
const decodeInitResponse = Schema.decodeUnknownEffect(ProjectMovePeerInitResponse);
const decodeChunkResponse = Schema.decodeUnknownEffect(ProjectMovePeerChunkResponse);
const decodeCommitResponse = Schema.decodeUnknownEffect(ProjectMovePeerCommitResponse);
const decodeStatusResponse = Schema.decodeUnknownEffect(ProjectMovePeerStatusResponse);
const decodeAbortResponse = Schema.decodeUnknownEffect(ProjectMovePeerAbortResponse);
const isProjectMoveError = Schema.is(ProjectMoveError);

function parseJsonUnknown(raw: string): unknown {
  return raw.length === 0 ? {} : JSON.parse(raw);
}

function serializeJson(value: unknown): string {
  return JSON.stringify(value);
}

interface OutgoingRow {
  readonly project_id: string;
  readonly move_id: string;
  readonly target_environment_id: string;
  readonly target_label: string;
  readonly phase: ProjectMoveOutgoingPhase;
  readonly cancel_requested: number;
  readonly strip_git: number;
  readonly saved_enabled_task_ids_json: string;
  readonly saved_auto_pull: number;
  readonly staging_dir: string | null;
  readonly manifest_sha256: string | null;
  readonly total_bytes: number;
  readonly chunk_size: number;
  readonly uploaded_chunks: number;
  readonly total_chunks: number;
  readonly target_project_id: string | null;
  readonly last_error: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface MovedOutRow {
  readonly project_id: string;
  readonly workspace_root: string;
  readonly move_id: string;
  readonly target_environment_id: string;
  readonly target_label: string;
  readonly target_project_id: string;
  readonly moved_at: string;
}

export interface ProjectMoveCaller {
  readonly kind: "human_client" | "proposal_settlement" | "mcp";
  readonly sessionId: string;
  readonly subject: string;
}

export type ProjectMoveOutgoingStage =
  | "after_tasks_paused"
  | "before_upload_chunk"
  | "after_all_chunks_uploaded"
  | "after_commit_pending_persisted"
  | "after_commit_sent"
  | "after_cancel_persisted";

export interface ProjectMoveCoordinatorOptions {
  readonly pollIntervalMs?: number;
  readonly maxReconcilePolls?: number;
  readonly onOutgoingStage?: (
    stage: ProjectMoveOutgoingStage,
    moveId: ProjectMoveId,
  ) => Effect.Effect<void>;
}

export type ProjectMoveStartError =
  | ProjectMoveError
  | ProjectMovedOutError
  | ProjectMoveInProgressError;

export class ProjectMoveCoordinator extends Context.Service<
  ProjectMoveCoordinator,
  {
    readonly preflight: (
      input: ProjectMovePreflightInput,
    ) => Effect.Effect<ProjectMovePreflightResult, ProjectMoveError>;
    readonly start: (
      input: ProjectMoveStartInput,
      caller: ProjectMoveCaller,
    ) => Effect.Effect<ProjectMoveStatus, ProjectMoveStartError>;
    readonly cancel: (
      input: ProjectMoveCancelInput,
    ) => Effect.Effect<ProjectMoveStatus, ProjectMoveError>;
    readonly recheck: (
      input: ProjectMoveRecheckInput,
    ) => Effect.Effect<ProjectMoveStatus, ProjectMoveError>;
    readonly getStatus: (
      input: ProjectMoveGetStatusInput,
    ) => Effect.Effect<ProjectMoveStatus | null, ProjectMoveError>;
    readonly subscribe: () => Stream.Stream<ProjectMoveStreamEvent>;
    readonly listMovedOut: Effect.Effect<ReadonlyArray<MovedOutProjectNotice>, ProjectMoveError>;
    readonly exportReadOnlyArchive: (
      input: ProjectMoveExportReadOnlyArchiveInput,
    ) => Effect.Effect<ProjectMoveExportReadOnlyArchiveResult, ProjectMoveError>;
    readonly propose: (
      scope: McpInvocationContext.McpInvocationScope,
      input: {
        readonly targetEnvironmentId?: EnvironmentId | undefined;
        readonly reason?: string | undefined;
      },
    ) => Effect.Effect<
      {
        readonly turnItemId: TurnItemId;
        readonly projectId: ProjectId;
        readonly projectTitle: string;
        readonly targetEnvironmentId?: EnvironmentId;
        readonly targetLabel?: string;
        readonly canProceed: boolean;
        readonly blockers: ReadonlyArray<ProjectMoveBlocker>;
      },
      ProjectMoveError
    >;
    readonly acceptProposal: (
      input: ProjectMoveAcceptProposalInput,
      caller: ProjectMoveCaller,
    ) => Effect.Effect<ProjectMoveAcceptProposalResult, ProjectMoveStartError>;
    readonly declineProposal: (
      input: ProjectMoveDeclineProposalInput,
    ) => Effect.Effect<void, ProjectMoveError>;
    readonly settleProposal: (threadId: ThreadId) => Effect.Effect<void>;
    readonly recoverOutgoingOnStartup: Effect.Effect<void>;
    readonly start_: () => Effect.Effect<void, never, Scope.Scope>;
    /** Waits for any in-flight move fiber for `projectId` (primarily for deterministic tests). */
    readonly awaitMove: (projectId: ProjectId) => Effect.Effect<void>;
  }
>()("bottega/bottega/projectMove/ProjectMoveCoordinator") {}

function asMoveError(
  cause: unknown,
  fallbackCode: ProjectMoveErrorCode,
  fallbackMessage: string,
  moveId?: ProjectMoveId,
): ProjectMoveError {
  if (isProjectMoveError(cause)) return cause;
  const detail = cause instanceof Error ? cause.message : String(cause);
  return new ProjectMoveError({
    code: fallbackCode,
    message: detail.length > 0 ? `${fallbackMessage}: ${detail}` : fallbackMessage,
    ...(moveId === undefined ? {} : { moveId }),
  });
}

function sha256Hex(value: string | Uint8Array): string {
  return NodeCrypto.createHash("sha256").update(value).digest("hex");
}

function isPrimaryKeyConflict(cause: unknown): boolean {
  const text = cause instanceof Error ? cause.message : String(cause);
  if (/UNIQUE constraint failed|PRIMARY KEY constraint failed|SQLITE_CONSTRAINT/i.test(text)) {
    return true;
  }
  if (typeof cause === "object" && cause !== null && "cause" in cause) {
    return isPrimaryKeyConflict((cause as { readonly cause?: unknown }).cause);
  }
  return false;
}

function isNonRetryableTaskRestoreError(cause: unknown): boolean {
  const text = cause instanceof Error ? cause.message : String(cause);
  return /not found|future time|disabled by policy|managed policy/i.test(text);
}

/**
 * Reads `_bottega_tables` (`name -> table_id`) directly from the isolated `VACUUM INTO` snapshot
 * file so staging never opens a cold writable ProjectDb connection on the source workspace.
 */
function readSnapshotTableIds(snapshotPath: string): ReadonlyMap<string, string> {
  const db = new NodeSqlite.DatabaseSync(snapshotPath, { readOnly: true });
  try {
    const hasCatalog =
      db
        .prepare(
          "SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = '_bottega_tables'",
        )
        .get() !== undefined;
    if (!hasCatalog) return new Map();
    const rows = db
      .prepare("SELECT name, table_id FROM _bottega_tables WHERE table_id IS NOT NULL")
      .all() as Array<{ readonly name: unknown; readonly table_id: unknown }>;
    const map = new Map<string, string>();
    for (const row of rows) {
      if (
        typeof row.name === "string" &&
        typeof row.table_id === "string" &&
        row.table_id.length > 0
      ) {
        map.set(row.name.toLowerCase(), row.table_id);
      }
    }
    return map;
  } finally {
    db.close();
  }
}

function parseSavedTaskIds(raw: string): ScheduledTaskId[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.length > 0)
      .map((item) => ScheduledTaskId.make(item));
  } catch {
    return [];
  }
}

function normalizePathSafe(target: string): string {
  try {
    return normalizeProjectPathForComparison(NodeFS.realpathSync(target));
  } catch {
    return normalizeProjectPathForComparison(NodePath.resolve(target));
  }
}

function isInsideOrEqual(candidate: string, root: string): boolean {
  const normCandidate = normalizePathSafe(candidate);
  const normRoot = normalizePathSafe(root);
  return normCandidate === normRoot || normCandidate.startsWith(`${normRoot}/`);
}

function findExternalTrackedFolders(
  project: Pick<ProjectStore.ProjectRow, "trackedFolders" | "workspaceRoot">,
): string[] {
  return project.trackedFolders
    .filter((folder) => folder.discovered !== true)
    .map((folder) => folder.path)
    .filter((folderPath) => !isInsideOrEqual(folderPath, project.workspaceRoot));
}

function dedupeScripts(
  first: readonly ProjectScript[],
  second: readonly ProjectScript[],
): ProjectScript[] {
  const byId = new Map<string, ProjectScript>();
  for (const script of first) byId.set(script.id, script);
  for (const script of second) {
    if (!byId.has(script.id)) byId.set(script.id, script);
  }
  return [...byId.values()];
}

function parsePeerErrorBody(raw: string): { readonly error?: string; readonly message?: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    return {
      ...(typeof record.error === "string" ? { error: record.error } : {}),
      ...(typeof record.message === "string" ? { message: record.message } : {}),
    };
  } catch {
    return {};
  }
}

function mapPeerHttpError(
  status: number,
  bodyText: string,
  moveId?: ProjectMoveId,
): ProjectMoveError {
  const parsed = parsePeerErrorBody(bodyText);
  const rawCode = parsed.error;
  const message = parsed.message ?? `Target peer responded with HTTP ${status}.`;
  let code: ProjectMoveErrorCode;
  if (status === 401 || rawCode === "unauthorized") {
    code = "link_revoked";
  } else if (
    rawCode === "link_revoked" ||
    rawCode === "not_a_link_session" ||
    rawCode === "linked_environments_off"
  ) {
    code = "link_revoked";
  } else if (rawCode === "read_only_link") {
    code = "read_only_link";
  } else if (rawCode === "origin_not_allowed") {
    code = "origin_not_allowed";
  } else if (rawCode === "move_tombstoned") {
    code = "move_tombstoned";
  } else if (rawCode === "commit_in_progress") {
    code = "commit_in_progress";
  } else if (rawCode === "incomplete_chunks") {
    code = "incomplete_chunks";
  } else if (rawCode === "chunk_hash_mismatch") {
    code = "chunk_hash_mismatch";
  } else if (rawCode === "too_large" || status === 413) {
    code = "too_large";
  } else if (rawCode === "insufficient_space" || status === 507) {
    code = "insufficient_space";
  } else if (rawCode === "invalid_archive") {
    code = "invalid_archive";
  } else if (rawCode === "invalid_manifest") {
    code = "invalid_manifest";
  } else if (rawCode === "not_found" || status === 404) {
    code = "not_found";
  } else if (status === 403) {
    code = "link_revoked";
  } else {
    code = "internal_error";
  }
  return new ProjectMoveError({
    code,
    message,
    ...(moveId === undefined ? {} : { moveId }),
  });
}

function isMcpCaller(caller: ProjectMoveCaller): boolean {
  return (
    caller.kind === "mcp" ||
    caller.subject === "mcp-client" ||
    caller.subject.toLowerCase().startsWith("mcp")
  );
}

export const makeProjectMoveCoordinator = Effect.fn("makeProjectMoveCoordinator")(function* (
  options: ProjectMoveCoordinatorOptions = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const config = yield* ServerConfig.ServerConfig;
  const serverEnv = yield* ServerEnvironment.ServerEnvironment;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const projectStore = yield* ProjectStore.ProjectStoreV2;
  const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const peerLinks = yield* PeerLinks.PeerLinks;
  const httpClient = yield* HttpClient.HttpClient;
  const projectDb = yield* ProjectDb;
  const fence = yield* ProjectMoveFence;
  const random = yield* SecureRandom.SecureRandom;
  const serviceScope = yield* Effect.scope;

  // Optional sibling services so lightweight unit-test layers can compose without unused dependencies.
  const appRegistry = Option.getOrUndefined(yield* Effect.serviceOption(AppRegistry));
  const scheduledTasks = Option.getOrUndefined(
    yield* Effect.serviceOption(ScheduledTaskService.ScheduledTaskService),
  );
  const threads = Option.getOrUndefined(
    yield* Effect.serviceOption(ThreadManagement.ThreadManagementService),
  );
  const repoIdentityResolver = Option.getOrUndefined(
    yield* Effect.serviceOption(RepositoryIdentityResolver.RepositoryIdentityResolver),
  );
  const eventStore = Option.getOrUndefined(
    yield* Effect.serviceOption(OrchestrationEventStore.OrchestrationEventStore),
  );

  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const maxReconcilePolls = options.maxReconcilePolls ?? DEFAULT_MAX_RECONCILE_POLLS;
  const outgoingStagingRoot = NodePath.join(config.baseDir, OUTGOING_STAGING_DIR_NAME);
  const readOnlyExportsRoot = NodePath.join(config.baseDir, READONLY_EXPORTS_DIR_NAME);
  const openArtifactHome = NodePath.join(config.baseDir, "open-artifact");

  const stateLock = yield* Semaphore.make(1);
  const proposalLock = yield* Semaphore.make(1);
  const statusPubSub = yield* PubSub.sliding<ProjectMoveStreamEvent>(256);
  const activeFibers = new Map<string, Fiber.Fiber<void, never>>();

  const nextNonce = () => random.uuidV4();

  const emitEvent = (event: ProjectMoveStreamEvent) => {
    PubSub.publishUnsafe(statusPubSub, event);
  };

  const getSourceEnvInfo = Effect.gen(function* () {
    const descriptor = yield* serverEnv.getDescriptor;
    return {
      environmentId: descriptor.environmentId,
      label: descriptor.label.trim() || "This computer",
    };
  });

  const projectTitleFor = (projectId: ProjectId) =>
    projectStore.get(projectId, { includeDeleted: true }).pipe(
      Effect.map((opt) => (Option.isSome(opt) ? opt.value.title : String(projectId))),
      Effect.orElseSucceed(() => String(projectId)),
    );

  const rowToStatus = Effect.fnUntraced(function* (
    row: OutgoingRow,
    overridePhase?: ProjectMovePhase,
    overrideErrorCode?: ProjectMoveErrorCode | null,
  ) {
    const source = yield* getSourceEnvInfo;
    const projectTitle = yield* projectTitleFor(ProjectId.make(row.project_id));
    return {
      moveId: ProjectMoveId.make(row.move_id),
      projectId: ProjectId.make(row.project_id),
      projectTitle,
      sourceEnvironmentId: source.environmentId,
      sourceLabel: source.label,
      targetEnvironmentId: EnvironmentId.make(row.target_environment_id),
      targetLabel: row.target_label,
      phase: overridePhase ?? row.phase,
      cancelRequested: row.cancel_requested === 1,
      stripGit: row.strip_git === 1,
      totalBytes: row.total_bytes,
      chunkSize: row.chunk_size,
      uploadedChunks: row.uploaded_chunks,
      totalChunks: row.total_chunks,
      targetProjectId:
        row.target_project_id === null ? null : ProjectId.make(row.target_project_id),
      ...(overrideErrorCode === undefined ? {} : { lastErrorCode: overrideErrorCode }),
      lastError: row.last_error,
      createdAt: IsoDateTime.make(row.created_at),
      updatedAt: IsoDateTime.make(row.updated_at),
    } satisfies ProjectMoveStatus;
  });

  const readOutgoingRow = (projectId: ProjectId) =>
    sql<OutgoingRow>`
      SELECT project_id, move_id, target_environment_id, target_label, phase,
             cancel_requested, strip_git, saved_enabled_task_ids_json, saved_auto_pull,
             staging_dir, manifest_sha256, total_bytes, chunk_size, uploaded_chunks,
             total_chunks, target_project_id, last_error, created_at, updated_at
      FROM bottega_project_move_outgoing
      WHERE project_id = ${projectId}
    `.pipe(
      Effect.map((rows) => rows[0] ?? null),
      Effect.mapError((cause) =>
        asMoveError(cause, "internal_error", "Could not read outgoing project move lease"),
      ),
    );

  const readAllOutgoingRows = () =>
    sql<OutgoingRow>`
      SELECT project_id, move_id, target_environment_id, target_label, phase,
             cancel_requested, strip_git, saved_enabled_task_ids_json, saved_auto_pull,
             staging_dir, manifest_sha256, total_bytes, chunk_size, uploaded_chunks,
             total_chunks, target_project_id, last_error, created_at, updated_at
      FROM bottega_project_move_outgoing
      ORDER BY updated_at DESC
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError((cause) =>
        asMoveError(cause, "internal_error", "Could not list outgoing project move leases"),
      ),
    );

  const removeDirectoryQuietly = (dir: string | null) =>
    dir === null
      ? Effect.void
      : Effect.promise(() =>
          NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
        );

  const recordLinkExpiry = (
    resolved: Effect.Success<ReturnType<typeof resolvePeerForMove>>,
    headers: Readonly<Record<string, string | undefined>>,
  ) => {
    const raw = headers[McpInvocationContext.LINK_EXPIRES_AT_HEADER];
    if (raw === undefined) return Effect.void;
    const parsed = DateTime.make(raw);
    return Option.isSome(parsed)
      ? peerLinks.recordExpiry(resolved, parsed.value).pipe(Effect.ignore)
      : Effect.void;
  };

  const resolvePeerForMove = Effect.fn("ProjectMoveCoordinator.resolvePeerForMove")(function* (
    targetEnvironmentId: EnvironmentId,
    requiredAccess: "read" | "write",
  ) {
    const resolved = yield* peerLinks.resolve(targetEnvironmentId).pipe(
      Effect.mapError((error) => {
        if (
          error.reason === "unknown_link" ||
          error.reason === "expired" ||
          error.reason === "disabled" ||
          error.reason === "pairing_rejected"
        ) {
          return new ProjectMoveError({
            code: "link_revoked",
            message: error.message,
          });
        }
        return new ProjectMoveError({
          code: "target_unreachable",
          message: error.message,
        });
      }),
    );
    if (resolved.capabilities.projectMove !== true) {
      return yield* new ProjectMoveError({
        code: "target_unsupported_version",
        message: "The target computer needs a newer version of Bottega to receive moved projects.",
      });
    }
    if (requiredAccess === "write" && resolved.link.access !== "full-access") {
      return yield* new ProjectMoveError({
        code: "read_only_link",
        message:
          "The target computer must be linked with full-access authority to receive moved projects.",
      });
    }
    return resolved;
  });

  const sendPeerRequestWithResolved = Effect.fn(
    "ProjectMoveCoordinator.sendPeerRequestWithResolved",
  )(function* <A>(
    resolved: Effect.Success<ReturnType<typeof resolvePeerForMove>>,
    input: {
      readonly targetEnvironmentId: EnvironmentId;
      readonly method: "GET" | "POST" | "PUT";
      readonly path: string;
      readonly body?: HttpBody.HttpBody | undefined;
      readonly extraHeaders?: Readonly<Record<string, string>> | undefined;
      readonly decode: (raw: unknown) => Effect.Effect<A, Schema.SchemaError>;
      readonly moveId?: ProjectMoveId | undefined;
    },
  ) {
    const url = `${resolved.url.replace(/\/+$/, "")}${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}${input.path}`;
    let req: HttpClientRequest.HttpClientRequest;
    if (input.method === "GET") req = HttpClientRequest.get(url);
    else if (input.method === "POST") req = HttpClientRequest.post(url);
    else req = HttpClientRequest.put(url);

    req = HttpClientRequest.setHeader(req, "authorization", `Bearer ${resolved.token}`);
    if (input.extraHeaders !== undefined) {
      for (const [key, value] of Object.entries(input.extraHeaders)) {
        req = HttpClientRequest.setHeader(req, key, value);
      }
    }
    if (input.body !== undefined) {
      req = HttpClientRequest.setBody(req, input.body);
    }

    const response = yield* httpClient.execute(req).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.mapError(
        (cause) =>
          new ProjectMoveError({
            code: "target_unreachable",
            message: `Could not reach target computer: ${cause instanceof Error ? cause.message : String(cause)}`,
            ...(input.moveId === undefined ? {} : { moveId: input.moveId }),
          }),
      ),
    );
    if (response.status === 401) {
      yield* peerLinks.recordOutcome(resolved, { status: 401, error: "Invalid delegation grant." });
    } else if (response.status >= 200 && response.status < 300) {
      yield* recordLinkExpiry(resolved, response.headers);
    }

    const bodyText = yield* response.text.pipe(Effect.orElseSucceed(() => ""));
    if (response.status < 200 || response.status >= 300) {
      return yield* mapPeerHttpError(response.status, bodyText, input.moveId);
    }

    const jsonValue = yield* Effect.try({
      try: () => parseJsonUnknown(bodyText),
      catch: (cause) =>
        asMoveError(cause, "internal_error", "Target computer returned invalid JSON", input.moveId),
    });

    const data = yield* input
      .decode(jsonValue)
      .pipe(
        Effect.mapError((cause) =>
          asMoveError(
            cause,
            "internal_error",
            "Target computer response did not match protocol schema",
            input.moveId,
          ),
        ),
      );
    return { status: response.status, data };
  });

  const executePeerRequest = Effect.fn("ProjectMoveCoordinator.executePeerRequest")(function* <
    A,
  >(input: {
    readonly targetEnvironmentId: EnvironmentId;
    readonly requiredAccess: "read" | "write";
    readonly method: "GET" | "POST" | "PUT";
    readonly path: string;
    readonly body?: HttpBody.HttpBody | undefined;
    readonly extraHeaders?: Readonly<Record<string, string>> | undefined;
    readonly decode: (raw: unknown) => Effect.Effect<A, Schema.SchemaError>;
    readonly moveId?: ProjectMoveId | undefined;
  }) {
    const resolved = yield* resolvePeerForMove(input.targetEnvironmentId, input.requiredAccess);
    return yield* sendPeerRequestWithResolved(resolved, input);
  });

  const queryActiveProjectRuns = (projectId: ProjectId, ignoreRunId?: RunId) =>
    sql<{ run_id: string; thread_id: string; status: string }>`
      SELECT r.run_id, r.thread_id, r.status
      FROM orchestration_v2_projection_runs AS r
      INNER JOIN orchestration_v2_projection_threads AS t ON t.thread_id = r.thread_id
      WHERE t.project_id = ${projectId}
        AND t.deleted_at IS NULL
        AND r.status IN ('queued', 'preparing', 'starting', 'running', 'waiting')
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) =>
        ignoreRunId === undefined ? rows : rows.filter((row) => row.run_id !== ignoreRunId),
      ),
      Effect.mapError((cause) =>
        asMoveError(cause, "internal_error", "Could not inspect active project runs"),
      ),
    );

  const queryProjectThreadMetadata = (projectId: ProjectId) =>
    sql<{ thread_id: string; payload_json: string }>`
      SELECT thread_id, payload_json
      FROM orchestration_v2_projection_threads
      WHERE project_id = ${projectId}
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => {
        const threadIds = new Set<string>();
        const worktreeRoots: string[] = [];
        for (const row of rows) {
          threadIds.add(row.thread_id);
          try {
            const parsed = JSON.parse(row.payload_json) as { worktreePath?: unknown };
            if (typeof parsed.worktreePath === "string" && parsed.worktreePath.length > 0) {
              worktreeRoots.push(parsed.worktreePath);
            }
          } catch {
            // Ignore malformed thread payload JSON.
          }
        }
        return { threadIds, worktreeRoots };
      }),
      Effect.orElseSucceed(() => ({
        threadIds: new Set<string>(),
        worktreeRoots: [] as string[],
      })),
    );

  const listEnabledTaskIdsForProject = (projectId: ProjectId) =>
    scheduledTasks === undefined
      ? Effect.succeed([] as ScheduledTaskId[])
      : scheduledTasks.list().pipe(
          Effect.map((result) =>
            result.tasks
              .filter((task) => task.projectId === projectId && task.enabled)
              .map((task) => task.id),
          ),
          Effect.orElseSucceed(() => [] as ScheduledTaskId[]),
        );

  const runPreflightInternal = Effect.fn("ProjectMoveCoordinator.runPreflightInternal")(function* (
    input: ProjectMovePreflightInput,
    internal: { readonly ignoreRunId?: RunId | undefined } = {},
  ) {
    const projectOpt = yield* projectStore
      .get(input.projectId, { includeDeleted: true })
      .pipe(
        Effect.mapError((cause) =>
          asMoveError(cause, "internal_error", "Could not load project for preflight"),
        ),
      );
    if (Option.isNone(projectOpt) || projectOpt.value.deletedAt !== null) {
      return yield* new ProjectMoveError({
        code: "project_not_found",
        message: `Project ${input.projectId} was not found.`,
      });
    }
    const project = projectOpt.value;
    const source = yield* getSourceEnvInfo;
    const stripGit = input.stripGit === true;
    const blockers: ProjectMoveBlocker[] = [];

    const isScratch = yield* managedFolders
      .isScratchProject(input.projectId)
      .pipe(Effect.orElseSucceed(() => false));
    if (isScratch) {
      blockers.push({
        code: "scratch_project",
        message: "Scratch / No-project folders cannot be moved as a project.",
      });
    }

    const movedOutNotice = fence.getMovedOut(input.projectId);
    if (movedOutNotice !== undefined) {
      blockers.push({
        code: "already_moved_out",
        message: `This project has already been moved to ${movedOutNotice.targetLabel}.`,
      });
    }

    const existingOutgoing = yield* readOutgoingRow(input.projectId).pipe(
      NodeSqliteClient.readOnly,
    );
    const activeMove = existingOutgoing === null ? undefined : yield* rowToStatus(existingOutgoing);
    if (activeMove !== undefined) {
      blockers.push({
        code: "move_in_progress",
        message: `A move for this project to ${activeMove.targetLabel} is already in progress.`,
      });
    }

    const workspaceExists = NodeFS.existsSync(project.workspaceRoot);
    if (!workspaceExists) {
      blockers.push({
        code: "workspace_not_found",
        message: "The project workspace directory does not exist on disk.",
        paths: [project.workspaceRoot],
      });
    }

    const externalTracked = findExternalTrackedFolders(project);
    if (externalTracked.length > 0) {
      blockers.push({
        code: "external_tracked_folders",
        message: "Remove tracked folders outside the project root before moving this project.",
        paths: externalTracked,
      });
    }

    const activeRuns = yield* queryActiveProjectRuns(input.projectId, internal.ignoreRunId);
    if (activeRuns.length > 0) {
      blockers.push({
        code: "active_threads",
        message: `Stop ${activeRuns.length} active conversation run(s) in this project before moving.`,
        count: activeRuns.length,
      });
    }

    const dbPreflight = workspaceExists
      ? yield* Effect.promise(() => preflightProjectDbReadOnly(project.workspaceRoot))
      : ({ status: "blank_never_used_base" } as const);
    if (dbPreflight.status === "blocked_missing_db") {
      blockers.push({
        code: "missing_database",
        message: dbPreflight.reasons.join(" "),
        paths: [...dbPreflight.residualPaths],
      });
    }

    const scan = workspaceExists
      ? yield* Effect.tryPromise({
          try: () => scanProjectWorkspace(project.workspaceRoot, { stripGit }),
          catch: (cause) =>
            asMoveError(cause, "internal_error", "Could not scan project workspace"),
        })
      : null;

    if (scan !== null) {
      if (scan.nestedBottegaProjectPaths.length > 0) {
        blockers.push({
          code: "nested_bottega_project",
          message: "Nested Bottega project directories (.bottega) are not supported for move.",
          paths: [...scan.nestedBottegaProjectPaths],
        });
      }
      if (scan.unsafePaths.length > 0) {
        blockers.push({
          code: "unsafe_paths",
          message: "Project contains paths that cannot be safely transferred across computers.",
          paths: [...scan.unsafePaths],
        });
      }
      if (scan.caseCollisions.length > 0) {
        blockers.push({
          code: "case_collision",
          message:
            "Project contains paths that differ only by letter case and would collide on case-insensitive filesystems.",
          paths: scan.caseCollisions.flatMap((collision) => [...collision.paths]),
        });
      }
      if (scan.estimatedBytes > PROJECT_MOVE_MAX_BYTES) {
        blockers.push({
          code: "too_large",
          message: `Project size (${scan.estimatedBytes} bytes) exceeds the ${PROJECT_MOVE_MAX_BYTES} byte limit.`,
          actualBytes: scan.estimatedBytes,
          limitBytes: PROJECT_MOVE_MAX_BYTES,
        });
      }
      if (scan.entryCount > PROJECT_MOVE_MAX_ENTRIES) {
        blockers.push({
          code: "too_many_entries",
          message: `Project contains ${scan.entryCount} entries, exceeding the ${PROJECT_MOVE_MAX_ENTRIES} limit.`,
          count: scan.entryCount,
        });
      }
    }

    const gitPreflight = workspaceExists
      ? yield* Effect.promise(() => preflightProjectGit(project.workspaceRoot, { stripGit }))
      : { hasGit: false, blockers: [] as readonly ProjectMoveBlocker[] };
    for (const blocker of gitPreflight.blockers) {
      blockers.push(blocker);
    }

    const { threadIds, worktreeRoots } = yield* queryProjectThreadMetadata(input.projectId);
    const allProjects = yield* projectStore.list().pipe(Effect.orElseSucceed(() => []));
    const otherProjectRoots = allProjects
      .filter((candidate) => candidate.projectId !== input.projectId)
      .map((candidate) => candidate.workspaceRoot);

    const oaScan = workspaceExists
      ? yield* Effect.promise(() =>
          scanProjectOpenArtifacts({
            openArtifactHome,
            workspaceRoot: project.workspaceRoot,
            projectThreadIds: threadIds,
            worktreeRoots,
            otherProjectRoots,
          }),
        )
      : { artifacts: [], externalArtifactPaths: [], hasExternalDependencyNotice: false };
    if (oaScan.externalArtifactPaths.length > 0) {
      blockers.push({
        code: "external_open_artifact",
        message:
          "This project references Open Artifacts stored outside .bottega/artifacts/ and cannot be moved cleanly yet.",
        paths: [...oaScan.externalArtifactPaths],
      });
    }

    let targetLabel = String(input.targetEnvironmentId);
    let gitAvailable = true;
    let sameTitleOnTarget = false;
    let sameRepositoryOnTarget = false;
    let targetMaxBytes = PROJECT_MOVE_MAX_BYTES;

    const storedLinkOpt = yield* peerLinks
      .get(input.targetEnvironmentId)
      .pipe(Effect.orElseSucceed(() => Option.none()));
    if (Option.isSome(storedLinkOpt)) {
      targetLabel = storedLinkOpt.value.label;
    }

    const resolvedPeer = yield* peerLinks.resolve(input.targetEnvironmentId).pipe(Effect.result);
    if (resolvedPeer._tag === "Failure") {
      const reason = resolvedPeer.failure.reason;
      blockers.push({
        code:
          reason === "unknown_link"
            ? "target_disconnected"
            : reason === "expired" || reason === "disabled" || reason === "pairing_rejected"
              ? "target_permission_denied"
              : "target_offline",
        message: resolvedPeer.failure.message,
      });
    } else {
      targetLabel = resolvedPeer.success.link.label;
      if (resolvedPeer.success.link.access !== "full-access") {
        blockers.push({
          code: "target_read_only",
          message: `${targetLabel} is linked with ${resolvedPeer.success.link.access} access and needs full-access authority to receive moved projects.`,
        });
      } else if (resolvedPeer.success.capabilities.projectMove !== true) {
        blockers.push({
          code: "target_unsupported_version",
          message: `${targetLabel} needs a newer version of Bottega to receive moved projects.`,
        });
      } else {
        const capsResult = yield* executePeerRequest({
          targetEnvironmentId: input.targetEnvironmentId,
          requiredAccess: "write",
          method: "GET",
          path: "/capabilities",
          decode: decodeCapabilities,
        }).pipe(Effect.result);

        if (capsResult._tag === "Failure") {
          const code = capsResult.failure.code;
          blockers.push({
            code:
              code === "read_only_link"
                ? "target_read_only"
                : code === "link_revoked" || code === "unauthorized"
                  ? "target_permission_denied"
                  : code === "target_unsupported_version"
                    ? "target_unsupported_version"
                    : "target_offline",
            message: capsResult.failure.message,
          });
        } else {
          const caps = capsResult.success.data;
          targetMaxBytes = Math.min(PROJECT_MOVE_MAX_BYTES, caps.maxBytes);
          gitAvailable = caps.gitAvailable;
          const normalizedLocalTitle = project.title.trim().toLowerCase();
          sameTitleOnTarget = caps.existingProjectTitles.some(
            (title) => title.trim().toLowerCase() === normalizedLocalTitle,
          );
          if (repoIdentityResolver !== undefined && workspaceExists) {
            const localIdentity = yield* repoIdentityResolver
              .resolve(project.workspaceRoot)
              .pipe(Effect.orElseSucceed(() => null));
            if (localIdentity?.canonicalKey) {
              sameRepositoryOnTarget = caps.existingRepositoryCanonicalKeys.includes(
                localIdentity.canonicalKey,
              );
            }
          }
          if (scan !== null && scan.estimatedBytes > targetMaxBytes) {
            blockers.push({
              code: "too_large",
              message: `Project size (${scan.estimatedBytes} bytes) exceeds target limit (${targetMaxBytes} bytes).`,
              actualBytes: scan.estimatedBytes,
              limitBytes: targetMaxBytes,
            });
          }
        }
      }
    }

    const enabledTaskIds = yield* listEnabledTaskIdsForProject(input.projectId);
    const publishedAppCount =
      appRegistry === undefined
        ? 0
        : (yield* appRegistry
            .list({ projectId: input.projectId })
            .pipe(Effect.orElseSucceed(() => []))).filter((app) => !app.builtIn).length;

    const settings = yield* serverSettings.getSettings.pipe(Effect.orElseSucceed(() => null));
    const effectiveSettings =
      settings === null ? null : resolveProjectSettings(settings, input.projectId).settings;
    const hadAutoPull = effectiveSettings?.defaultAutoPull ?? project.autoPull;
    const disabledScripts = dedupeScripts(
      effectiveSettings?.defaultProjectScripts ?? [],
      project.scripts,
    );

    const hasGit = (scan?.hasGit ?? false) || gitPreflight.hasGit;
    const requiresGitChoice = hasGit && !gitAvailable && !stripGit;

    const preflightFingerprint = sha256Hex(
      serializeJson({
        projectId: input.projectId,
        targetEnvironmentId: input.targetEnvironmentId,
        stripGit,
        workspaceFingerprint: scan?.workspaceFingerprint ?? "missing",
        dbStatus: dbPreflight.status,
        openArtifactIds: oaScan.artifacts.map((a) => a.id).toSorted(),
        enabledTaskIds: [...enabledTaskIds].toSorted(),
        hasGit,
        gitAvailable,
      }),
    );

    return {
      project,
      scan,
      dbPreflight,
      oaScan,
      enabledTaskIds,
      hadAutoPull,
      disabledScripts,
      result: {
        projectId: input.projectId,
        sourceEnvironmentId: source.environmentId,
        sourceLabel: source.label,
        projectTitle: project.title,
        targetEnvironmentId: input.targetEnvironmentId,
        targetLabel,
        canProceed: blockers.length === 0,
        preflightFingerprint,
        blockers,
        estimatedBytes: scan?.estimatedBytes ?? 0,
        maxBytes: targetMaxBytes,
        entryCount: scan?.entryCount ?? 0,
        largestEntries: scan?.largestEntries ?? [],
        skippedItems: scan?.skippedItems ?? [],
        sharedAgentConfigPaths: scan?.sharedAgentConfigPaths ?? [],
        hasDatabase: dbPreflight.status === "has_db",
        hasGit,
        gitAvailable,
        requiresGitChoice,
        sameTitleOnTarget,
        sameRepositoryOnTarget,
        affectedScheduledTaskCount: enabledTaskIds.length,
        publishedAppCount,
        openArtifactCount: oaScan.artifacts.length,
        ...(oaScan.hasExternalDependencyNotice
          ? { openArtifactExternalDependencyNotice: true }
          : {}),
        hadAutoPull,
        disabledScriptCount: disabledScripts.length,
        ...(activeMove === undefined ? {} : { activeMove }),
      } satisfies ProjectMovePreflightResult,
    };
  });

  const preflight: ProjectMoveCoordinator["Service"]["preflight"] = (input) =>
    runPreflightInternal(input).pipe(Effect.map((out) => out.result));

  const restoreSavedTasks = Effect.fn("ProjectMoveCoordinator.restoreSavedTasks")(function* (
    row: OutgoingRow,
  ) {
    const taskIds = parseSavedTaskIds(row.saved_enabled_task_ids_json);
    if (scheduledTasks === undefined || taskIds.length === 0) return;
    const moveId = ProjectMoveId.make(row.move_id);
    for (const taskId of taskIds) {
      yield* scheduledTasks.setEnabled({ id: taskId, enabled: true }).pipe(
        Effect.catch((cause) => {
          if (isNonRetryableTaskRestoreError(cause)) {
            return Effect.void;
          }
          return Effect.fail(
            asMoveError(
              cause,
              "internal_error",
              `Could not restore scheduled task ${taskId} during move rollback`,
              moveId,
            ),
          );
        }),
      );
    }
  });

  const unlockAfterAbortOrFailure = Effect.fn("ProjectMoveCoordinator.unlockAfterAbortOrFailure")(
    function* (input: {
      readonly row: OutgoingRow;
      readonly terminalPhase: "cancelled" | "failed";
      readonly errorCode?: ProjectMoveErrorCode | undefined;
      readonly errorMessage?: string | undefined;
    }) {
      const projectId = ProjectId.make(input.row.project_id);
      const moveId = ProjectMoveId.make(input.row.move_id);
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const terminalRow: OutgoingRow = {
        ...input.row,
        last_error: input.errorMessage ?? input.row.last_error,
        updated_at: nowIso,
      };
      // Keep the outgoing lease durable until repeatable task restoration succeeds so crashes retry rollback.
      yield* restoreSavedTasks(input.row).pipe(
        Effect.tapError((error) =>
          sql`
            UPDATE bottega_project_move_outgoing
            SET last_error = ${error.message},
                updated_at = ${nowIso}
            WHERE project_id = ${projectId} AND move_id = ${moveId}
          `.pipe(Effect.ignore),
        ),
      );
      yield* removeDirectoryQuietly(input.row.staging_dir);
      yield* sql`
        DELETE FROM bottega_project_move_outgoing
        WHERE project_id = ${projectId} AND move_id = ${moveId}
      `.pipe(
        Effect.mapError((cause) =>
          asMoveError(cause, "internal_error", "Could not release outgoing move lease", moveId),
        ),
      );
      yield* fence.clearMoving(projectId, moveId);
      const status = yield* rowToStatus(terminalRow, input.terminalPhase, input.errorCode ?? null);
      emitEvent({ kind: "status", status });
      return status;
    },
  );

  const finalizeMovedOut = Effect.fn("ProjectMoveCoordinator.finalizeMovedOut")(function* (
    row: OutgoingRow,
    targetProjectId: ProjectId,
  ) {
    const projectId = ProjectId.make(row.project_id);
    const moveId = ProjectMoveId.make(row.move_id);
    const projectOpt = yield* projectStore
      .get(projectId, { includeDeleted: true })
      .pipe(Effect.orElseSucceed(() => Option.none()));
    const workspaceRoot = Option.isSome(projectOpt) ? projectOpt.value.workspaceRoot : "";
    const nowIso = DateTime.formatIso(yield* DateTime.now);

    yield* sql`
      UPDATE bottega_project_move_outgoing
      SET phase = 'finalizing',
          target_project_id = ${targetProjectId},
          last_error = NULL,
          updated_at = ${nowIso}
      WHERE project_id = ${projectId} AND move_id = ${moveId}
    `.pipe(Effect.ignore);

    const finalizingStatus = yield* rowToStatus({
      ...row,
      phase: "finalizing",
      target_project_id: targetProjectId,
      last_error: null,
      updated_at: nowIso,
    });
    emitEvent({ kind: "status", status: finalizingStatus });

    const notice: MovedOutProjectNotice = {
      projectId,
      workspaceRoot: workspaceRoot || String(projectId),
      moveId,
      targetEnvironmentId: EnvironmentId.make(row.target_environment_id),
      targetLabel: row.target_label,
      targetProjectId,
      movedAt: IsoDateTime.make(nowIso),
    };

    const appendedProjectEvent = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const existingMovedOut = yield* sql<{ move_id: string }>`
            SELECT move_id
            FROM bottega_project_move_moved_out
            WHERE project_id = ${notice.projectId} AND move_id = ${notice.moveId}
          `;
          yield* sql`
            INSERT OR REPLACE INTO bottega_project_move_moved_out (
              project_id, workspace_root, move_id, target_environment_id,
              target_label, target_project_id, moved_at
            ) VALUES (
              ${notice.projectId},
              ${notice.workspaceRoot},
              ${notice.moveId},
              ${notice.targetEnvironmentId},
              ${notice.targetLabel},
              ${notice.targetProjectId},
              ${notice.movedAt}
            )
          `;
          yield* sql`
            DELETE FROM bottega_project_move_origin
            WHERE project_id = ${notice.projectId}
          `;
          yield* sql`
            DELETE FROM bottega_project_move_outgoing
            WHERE project_id = ${notice.projectId}
          `;
          if (eventStore !== undefined && existingMovedOut.length === 0) {
            return yield* eventStore.appendProjectEvent({
              eventId: EventId.make(`project-move-out:${notice.moveId}`),
              aggregateKind: "project",
              aggregateId: notice.projectId,
              type: "project.meta-updated",
              occurredAt: notice.movedAt,
              commandId: null,
              causationEventId: null,
              correlationId: null,
              payload: {
                projectId: notice.projectId,
                updatedAt: notice.movedAt,
              },
              metadata: {},
            });
          }
          return undefined;
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          asMoveError(
            cause,
            "internal_error",
            "Could not finalize moved-out archive record",
            moveId,
          ),
        ),
      );

    yield* fence.setMovedOut(notice);
    yield* serverSettings.getSettings.pipe(
      Effect.flatMap((currentSettings) =>
        serverSettings.updateSettings({
          projectSettingsOverrides: {
            [projectId]: {
              ...currentSettings.projectSettingsOverrides[projectId],
              defaultAutoPull: false,
            },
          },
        }),
      ),
      Effect.ignore,
    );
    if (appendedProjectEvent !== undefined && eventStore !== undefined) {
      yield* eventStore.publishCommitted([appendedProjectEvent]);
    }

    const completedStatus = yield* rowToStatus(
      {
        ...row,
        phase: "finalizing",
        target_project_id: targetProjectId,
        last_error: null,
        updated_at: nowIso,
      },
      "completed",
      null,
    );
    emitEvent({ kind: "status", status: completedStatus });
    emitEvent({ kind: "moved_out", notice });

    if (row.staging_dir !== null) {
      yield* Effect.forkIn(
        removeDirectoryQuietly(row.staging_dir).pipe(Effect.ignore),
        serviceScope,
      );
    }

    return completedStatus;
  });

  const reconcileUncertainMove = Effect.fn("ProjectMoveCoordinator.reconcileUncertainMove")(
    function* (projectId: ProjectId) {
      for (let attempt = 0; attempt < maxReconcilePolls; attempt += 1) {
        const row = yield* readOutgoingRow(projectId);
        if (row === null) {
          const movedOut = fence.getMovedOut(projectId);
          if (movedOut !== undefined) {
            const source = yield* getSourceEnvInfo;
            const projectTitle = yield* projectTitleFor(projectId);
            return {
              moveId: movedOut.moveId,
              projectId,
              projectTitle,
              sourceEnvironmentId: source.environmentId,
              sourceLabel: source.label,
              targetEnvironmentId: movedOut.targetEnvironmentId,
              targetLabel: movedOut.targetLabel,
              phase: "completed",
              cancelRequested: false,
              stripGit: false,
              totalBytes: 0,
              chunkSize: PROJECT_MOVE_CHUNK_BYTES,
              uploadedChunks: 0,
              totalChunks: 0,
              targetProjectId: movedOut.targetProjectId,
              lastError: null,
              createdAt: movedOut.movedAt,
              updatedAt: movedOut.movedAt,
            } satisfies ProjectMoveStatus;
          }
          return null;
        }

        if (row.phase === "finalizing" && row.target_project_id !== null) {
          return yield* finalizeMovedOut(row, ProjectId.make(row.target_project_id));
        }
        if (row.phase !== "commit_pending" && row.phase !== "cancelling") {
          return yield* rowToStatus(row);
        }

        const moveId = ProjectMoveId.make(row.move_id);
        const targetEnvId = EnvironmentId.make(row.target_environment_id);

        const statusRes = yield* executePeerRequest({
          targetEnvironmentId: targetEnvId,
          requiredAccess: "read",
          method: "GET",
          path: `/${encodeURIComponent(moveId)}/status`,
          decode: decodeStatusResponse,
          moveId,
        }).pipe(Effect.result);

        if (statusRes._tag === "Failure") {
          const nowIso = DateTime.formatIso(yield* DateTime.now);
          yield* sql`
            UPDATE bottega_project_move_outgoing
            SET last_error = ${statusRes.failure.message}, updated_at = ${nowIso}
            WHERE project_id = ${projectId} AND move_id = ${moveId}
          `.pipe(Effect.ignore);
          const updated = yield* rowToStatus(
            { ...row, last_error: statusRes.failure.message, updated_at: nowIso },
            undefined,
            statusRes.failure.code,
          );
          emitEvent({ kind: "status", status: updated });
          return updated;
        }

        const peerStatus = statusRes.success.data;
        if (peerStatus.state === "committed" && peerStatus.targetProjectId !== undefined) {
          return yield* finalizeMovedOut(row, peerStatus.targetProjectId);
        }

        if (peerStatus.state === "aborted") {
          return yield* unlockAfterAbortOrFailure({
            row,
            terminalPhase: row.cancel_requested === 1 ? "cancelled" : "failed",
            errorCode: peerStatus.errorCode,
            errorMessage:
              peerStatus.errorMessage ??
              (row.cancel_requested === 1
                ? "Project move was cancelled."
                : "Target computer aborted the move."),
          });
        }

        if (peerStatus.state === "not_found" || peerStatus.state === "receiving") {
          const abortRes = yield* executePeerRequest({
            targetEnvironmentId: targetEnvId,
            requiredAccess: "write",
            method: "POST",
            path: `/${encodeURIComponent(moveId)}/abort`,
            decode: decodeAbortResponse,
            moveId,
          }).pipe(Effect.result);

          if (abortRes._tag === "Success") {
            if (
              abortRes.success.data.state === "committed" &&
              abortRes.success.data.targetProjectId !== undefined
            ) {
              return yield* finalizeMovedOut(row, abortRes.success.data.targetProjectId);
            }
            if (abortRes.success.data.state === "aborted") {
              return yield* unlockAfterAbortOrFailure({
                row,
                terminalPhase: row.cancel_requested === 1 ? "cancelled" : "failed",
                errorCode: "move_tombstoned",
                errorMessage:
                  row.cancel_requested === 1
                    ? "Project move was cancelled."
                    : "Target computer did not receive the commit; move aborted cleanly.",
              });
            }
          } else if (abortRes.failure.code !== "commit_in_progress") {
            const nowIso = DateTime.formatIso(yield* DateTime.now);
            yield* sql`
              UPDATE bottega_project_move_outgoing
              SET last_error = ${abortRes.failure.message}, updated_at = ${nowIso}
              WHERE project_id = ${projectId} AND move_id = ${moveId}
            `.pipe(Effect.ignore);
            const locked = yield* rowToStatus(
              { ...row, last_error: abortRes.failure.message, updated_at: nowIso },
              undefined,
              abortRes.failure.code,
            );
            emitEvent({ kind: "status", status: locked });
            return locked;
          }
        }

        yield* Effect.sleep(Duration.millis(pollIntervalMs));
      }

      const latest = yield* readOutgoingRow(projectId);
      return latest === null ? null : yield* rowToStatus(latest);
    },
  );

  const bestEffortAbortPeer = (targetEnvironmentId: EnvironmentId, moveId: ProjectMoveId) =>
    executePeerRequest({
      targetEnvironmentId,
      requiredAccess: "write",
      method: "POST",
      path: `/${encodeURIComponent(moveId)}/abort`,
      decode: decodeAbortResponse,
      moveId,
    }).pipe(Effect.ignore);

  const runOutgoingMove = Effect.fn("ProjectMoveCoordinator.runOutgoingMove")(function* (
    initialRow: OutgoingRow,
    project: ProjectStore.ProjectRow,
    preflightData: Effect.Success<ReturnType<typeof runPreflightInternal>>,
  ) {
    const projectId = ProjectId.make(initialRow.project_id);
    const moveId = ProjectMoveId.make(initialRow.move_id);
    const targetEnvId = EnvironmentId.make(initialRow.target_environment_id);
    const stripGit = initialRow.strip_git === 1;
    let currentRow = initialRow;
    let reachedCommitPending = false;

    const isCancelRequested = () =>
      readOutgoingRow(projectId).pipe(
        Effect.map((row) => row === null || row.move_id !== moveId || row.cancel_requested === 1),
        Effect.orElseSucceed(() => false),
      );

    const updateRow = Effect.fn("ProjectMoveCoordinator.updateRow")(function* (patch: {
      readonly phase?: ProjectMoveOutgoingPhase;
      readonly stagingDir?: string | null;
      readonly manifestSha256?: string | null;
      readonly totalBytes?: number;
      readonly chunkSize?: number;
      readonly uploadedChunks?: number;
      readonly totalChunks?: number;
      readonly lastError?: string | null;
    }) {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const nextRow: OutgoingRow = {
        ...currentRow,
        phase: patch.phase ?? currentRow.phase,
        staging_dir: patch.stagingDir !== undefined ? patch.stagingDir : currentRow.staging_dir,
        manifest_sha256:
          patch.manifestSha256 !== undefined ? patch.manifestSha256 : currentRow.manifest_sha256,
        total_bytes: patch.totalBytes ?? currentRow.total_bytes,
        chunk_size: patch.chunkSize ?? currentRow.chunk_size,
        uploaded_chunks: patch.uploadedChunks ?? currentRow.uploaded_chunks,
        total_chunks: patch.totalChunks ?? currentRow.total_chunks,
        last_error: patch.lastError !== undefined ? patch.lastError : currentRow.last_error,
        updated_at: nowIso,
      };
      yield* sql`
        UPDATE bottega_project_move_outgoing
        SET phase = ${nextRow.phase},
            staging_dir = ${nextRow.staging_dir},
            manifest_sha256 = ${nextRow.manifest_sha256},
            total_bytes = ${nextRow.total_bytes},
            chunk_size = ${nextRow.chunk_size},
            uploaded_chunks = ${nextRow.uploaded_chunks},
            total_chunks = ${nextRow.total_chunks},
            last_error = ${nextRow.last_error},
            updated_at = ${nextRow.updated_at}
        WHERE project_id = ${projectId} AND move_id = ${moveId} AND cancel_requested = 0
      `;
      currentRow = nextRow;
      const status = yield* rowToStatus(nextRow);
      emitEvent({ kind: "status", status });
      return nextRow;
    });

    const updateLastErrorOnly = Effect.fn("ProjectMoveCoordinator.updateLastErrorOnly")(function* (
      message: string,
      errorCode?: ProjectMoveErrorCode,
    ) {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      yield* sql`
        UPDATE bottega_project_move_outgoing
        SET last_error = ${message},
            updated_at = ${nowIso}
        WHERE project_id = ${projectId} AND move_id = ${moveId}
      `;
      const persisted = yield* readOutgoingRow(projectId).pipe(Effect.orElseSucceed(() => null));
      if (persisted !== null && persisted.move_id === moveId) {
        currentRow = persisted;
        const status = yield* rowToStatus(persisted, undefined, errorCode);
        emitEvent({ kind: "status", status });
      }
    });

    const run = Effect.gen(function* () {
      yield* fence.drainProjectWrites(projectId);
      if (scheduledTasks !== undefined) {
        for (const taskId of parseSavedTaskIds(currentRow.saved_enabled_task_ids_json)) {
          yield* scheduledTasks.findSettled(taskId).pipe(Effect.ignore);
        }
      }
      if (options.onOutgoingStage !== undefined) {
        yield* options.onOutgoingStage("after_tasks_paused", moveId);
      }
      if (yield* isCancelRequested()) return;

      // Re-read the project after draining in-flight writes so a racing edit/delete cannot split root vs DB.
      const freshProjectOpt = yield* projectStore
        .get(projectId, { includeDeleted: true })
        .pipe(
          Effect.mapError((cause) =>
            asMoveError(
              cause,
              "internal_error",
              "Could not re-read project after draining writes",
              moveId,
            ),
          ),
        );
      if (Option.isNone(freshProjectOpt) || freshProjectOpt.value.deletedAt !== null) {
        return yield* new ProjectMoveError({
          code: "project_not_found",
          message: "Project was deleted before staging began.",
          moveId,
        });
      }
      const liveProject = freshProjectOpt.value;
      if (
        normalizePathSafe(liveProject.workspaceRoot) !== normalizePathSafe(project.workspaceRoot)
      ) {
        return yield* new ProjectMoveError({
          code: "preflight_stale",
          message: "Project workspace directory changed after preflight; please re-run preflight.",
          moveId,
        });
      }
      const externalTrackedAfterDrain = findExternalTrackedFolders(liveProject);
      if (externalTrackedAfterDrain.length > 0) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message:
            "External tracked folders were added before staging; remove them and re-run preflight.",
          moveId,
          blockers: [
            {
              code: "external_tracked_folders",
              message:
                "Remove tracked folders outside the project root before moving this project.",
              paths: externalTrackedAfterDrain,
            },
          ],
        });
      }

      const stagingDir = NodePath.join(outgoingStagingRoot, moveId);
      yield* updateRow({ phase: "staging", stagingDir });

      const activeRuns = yield* queryActiveProjectRuns(projectId);
      if (activeRuns.length > 0) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message: "An active conversation started before staging completed.",
          moveId,
        });
      }

      const dbPreflight = yield* Effect.promise(() =>
        preflightProjectDbReadOnly(liveProject.workspaceRoot),
      );
      if (dbPreflight.status === "blocked_missing_db") {
        return yield* new ProjectMoveError({
          code: "invalid_archive",
          message: dbPreflight.reasons.join(" "),
          moveId,
        });
      }

      const freshScan = yield* Effect.tryPromise({
        try: () => scanProjectWorkspace(liveProject.workspaceRoot, { stripGit }),
        catch: (cause) =>
          asMoveError(cause, "internal_error", "Could not re-scan project workspace", moveId),
      });
      if (
        preflightData.scan !== null &&
        freshScan.workspaceFingerprint !== preflightData.scan.workspaceFingerprint
      ) {
        return yield* new ProjectMoveError({
          code: "workspace_modified",
          message:
            "Files in the project workspace changed since preflight; please re-run preflight.",
          moveId,
        });
      }
      if (freshScan.nestedBottegaProjectPaths.length > 0) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message: "Nested Bottega project detected during staging.",
          moveId,
        });
      }
      if (freshScan.unsafePaths.length > 0) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message: "Project contains unsafe paths that cannot be transferred.",
          moveId,
        });
      }
      if (freshScan.caseCollisions.length > 0) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message: "Project contains case-colliding paths that cannot be transferred.",
          moveId,
        });
      }
      if (freshScan.estimatedBytes > PROJECT_MOVE_MAX_BYTES) {
        return yield* new ProjectMoveError({
          code: "too_large",
          message: "Project exceeded the 200 MiB size limit during staging.",
          moveId,
        });
      }
      if (freshScan.entryCount > PROJECT_MOVE_MAX_ENTRIES) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message: `Project exceeded the ${PROJECT_MOVE_MAX_ENTRIES} entry limit during staging.`,
          moveId,
        });
      }

      const gitPreflight = yield* Effect.promise(() =>
        preflightProjectGit(liveProject.workspaceRoot, { stripGit }),
      );
      if (gitPreflight.blockers.length > 0) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message: gitPreflight.blockers[0]!.message,
          moveId,
          blockers: [...gitPreflight.blockers],
        });
      }

      yield* Effect.tryPromise({
        try: () => NodeFSP.mkdir(stagingDir, { recursive: true, mode: 0o700 }),
        catch: (cause) =>
          asMoveError(
            cause,
            "internal_error",
            "Could not create outgoing staging directory",
            moveId,
          ),
      });

      let snapshotPath: string | undefined;
      let pinnedTables: Array<{ readonly name: string; readonly tableId?: string }> = [];
      if (dbPreflight.status === "has_db") {
        snapshotPath = NodePath.join(stagingDir, "data.db.snapshot");
        yield* projectDb
          .vacuumSnapshot({ projectId, destinationPath: snapshotPath })
          .pipe(
            Effect.mapError((cause) =>
              asMoveError(cause, "internal_error", "Could not snapshot project database", moveId),
            ),
          );
        const baseIndex = yield* Effect.promise(() =>
          readBaseIndex(liveProject.workspaceRoot).catch(() => undefined),
        );
        const tableIdByName = yield* Effect.try({
          try: () => readSnapshotTableIds(snapshotPath!),
          catch: (cause) =>
            asMoveError(
              cause,
              "internal_error",
              "Could not read table metadata from database snapshot",
              moveId,
            ),
        });
        pinnedTables = (baseIndex ?? [])
          .filter((entry) => entry.pinned)
          .map((entry) => {
            const tableId = entry.tableId ?? tableIdByName.get(entry.name.toLowerCase());
            return {
              name: entry.name,
              ...(tableId === undefined ? {} : { tableId }),
            };
          });
      }

      const stagedGit = yield* Effect.tryPromise({
        try: () =>
          stageCleanGitDirectory({
            workspaceRoot: liveProject.workspaceRoot,
            stagingGitDir: NodePath.join(stagingDir, "git-clean"),
            stripGit,
          }),
        catch: (cause) =>
          asMoveError(cause, "invalid_archive", "Could not stage clean .git directory", moveId),
      });

      const { threadIds, worktreeRoots } = yield* queryProjectThreadMetadata(projectId);
      const allProjects = yield* projectStore.list().pipe(Effect.orElseSucceed(() => []));
      const otherProjectRoots = allProjects
        .filter((candidate) => candidate.projectId !== projectId)
        .map((candidate) => candidate.workspaceRoot);
      const oaScan = yield* Effect.promise(() =>
        scanProjectOpenArtifacts({
          openArtifactHome,
          workspaceRoot: liveProject.workspaceRoot,
          projectThreadIds: threadIds,
          worktreeRoots,
          otherProjectRoots,
        }),
      );
      if (oaScan.externalArtifactPaths.length > 0) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message: "External Open Artifact detected during staging.",
          moveId,
        });
      }

      const settings = yield* serverSettings.getSettings.pipe(Effect.orElseSucceed(() => null));
      const settingsWhitelist = pickProjectMoveSettingsWhitelist(
        settings?.projectSettingsOverrides[projectId],
      );
      const source = yield* getSourceEnvInfo;
      const archivePath = NodePath.join(stagingDir, "archive.tar");

      const packed = yield* Effect.tryPromise({
        try: () =>
          packProjectArchive({
            workspaceRoot: liveProject.workspaceRoot,
            outputTarPath: archivePath,
            moveId,
            sourceEnvironmentId: source.environmentId,
            sourceLabel: source.label,
            sourceProjectId: projectId,
            project: {
              title: liveProject.title,
              hasCustomTitle: liveProject.hasCustomTitle,
              projectIcon: liveProject.projectIcon,
              pinnedAt: liveProject.pinnedAt,
            },
            database: {
              hasDatabase: dbPreflight.status === "has_db",
              ...(snapshotPath === undefined ? {} : { snapshotPath }),
              pinnedTables,
            },
            git: {
              included: stagedGit.included,
              strippedForGitlessTarget: stagedGit.strippedForGitlessTarget,
              strippedCheckpointRefs: stagedGit.strippedCheckpointRefs,
              stagedGitDir: stagedGit.stagedGitDir,
            },
            openArtifacts: oaScan.artifacts,
            settingsWhitelist,
            deferredConfirmation: {
              disabledScripts: preflightData.disabledScripts,
              hadAutoPull: preflightData.hadAutoPull,
            },
            scan: freshScan,
          }),
        catch: (cause) =>
          asMoveError(cause, "invalid_archive", "Could not pack project archive", moveId),
      });

      const totalBytes = packed.manifest.totalArchiveBytes;
      const chunkSize = PROJECT_MOVE_CHUNK_BYTES;
      const totalChunks = totalBytes === 0 ? 1 : Math.ceil(totalBytes / chunkSize);
      const manifestSha256 = sha256Hex(serializeJson(packed.manifest));

      yield* updateRow({
        manifestSha256,
        totalBytes,
        chunkSize,
        totalChunks,
        uploadedChunks: 0,
      });

      if (yield* isCancelRequested()) return;

      yield* updateRow({ phase: "uploading" });

      const initPayload: ProjectMovePeerInitRequest = {
        moveId,
        manifest: packed.manifest,
        chunkSize,
        totalChunks,
      };
      const initRes = yield* executePeerRequest({
        targetEnvironmentId: targetEnvId,
        requiredAccess: "write",
        method: "POST",
        path: "/init",
        body: HttpBody.jsonUnsafe(initPayload),
        decode: decodeInitResponse,
        moveId,
      });

      if (initRes.data.state === "committed" && initRes.data.targetProjectId !== undefined) {
        yield* finalizeMovedOut(currentRow, initRes.data.targetProjectId);
        return;
      }

      const alreadyReceived = new Set<number>(initRes.data.receivedChunks);
      const fileHandle = yield* Effect.tryPromise({
        try: () => NodeFSP.open(archivePath, "r"),
        catch: (cause) =>
          asMoveError(cause, "internal_error", "Could not open staged archive for upload", moveId),
      });

      yield* Effect.ensuring(
        Effect.gen(function* () {
          for (let index = 0; index < totalChunks; index += 1) {
            if (yield* isCancelRequested()) return;
            if (alreadyReceived.has(index)) {
              yield* updateRow({ uploadedChunks: index + 1 });
              continue;
            }
            if (options.onOutgoingStage !== undefined) {
              yield* options.onOutgoingStage("before_upload_chunk", moveId);
            }
            if (yield* isCancelRequested()) return;

            const offset = index * chunkSize;
            const byteLength =
              totalBytes === 0 ? 0 : Math.min(chunkSize, Math.max(0, totalBytes - offset));
            const buffer = Buffer.allocUnsafe(byteLength);
            if (byteLength > 0) {
              yield* Effect.tryPromise({
                try: async () => {
                  let readTotal = 0;
                  while (readTotal < byteLength) {
                    const { bytesRead } = await fileHandle.read(
                      buffer,
                      readTotal,
                      byteLength - readTotal,
                      offset + readTotal,
                    );
                    if (bytesRead === 0) break;
                    readTotal += bytesRead;
                  }
                  if (readTotal !== byteLength) {
                    throw new Error(`Unexpected EOF while reading chunk ${index}`);
                  }
                },
                catch: (cause) =>
                  asMoveError(cause, "internal_error", `Could not read chunk ${index}`, moveId),
              });
            }

            const chunkSha256 = sha256Hex(buffer);
            yield* executePeerRequest({
              targetEnvironmentId: targetEnvId,
              requiredAccess: "write",
              method: "PUT",
              path: `/${encodeURIComponent(moveId)}/chunks/${index}`,
              body: HttpBody.uint8Array(buffer, "application/octet-stream"),
              extraHeaders: {
                [CHUNK_SHA256_HEADER]: chunkSha256,
                "content-length": String(byteLength),
              },
              decode: decodeChunkResponse,
              moveId,
            });

            yield* updateRow({ uploadedChunks: index + 1 });
          }
        }),
        Effect.promise(() => fileHandle.close().catch(() => undefined)),
      );

      if (yield* isCancelRequested()) return;
      if (options.onOutgoingStage !== undefined) {
        yield* options.onOutgoingStage("after_all_chunks_uploaded", moveId);
      }

      const latestFingerprint = yield* Effect.tryPromise({
        try: () => computeProjectWorkspaceFingerprint(liveProject.workspaceRoot, { stripGit }),
        catch: (cause) =>
          asMoveError(cause, "internal_error", "Could not re-verify workspace fingerprint", moveId),
      });
      if (latestFingerprint !== freshScan.workspaceFingerprint) {
        return yield* new ProjectMoveError({
          code: "workspace_modified",
          message:
            "Files in the project workspace changed externally during upload; move aborted safely.",
          moveId,
        });
      }

      // Resolve the target peer BEFORE entering `commit_pending` so a cancellation arriving during peer resolution never races with `/commit`.
      if (yield* isCancelRequested()) return;
      const commitPeer = yield* resolvePeerForMove(targetEnvId, "write");

      const committedToSend = yield* stateLock.withPermit(
        Effect.gen(function* () {
          const latest = yield* readOutgoingRow(projectId);
          if (latest === null || latest.move_id !== moveId || latest.cancel_requested === 1) {
            return false;
          }
          yield* updateRow({ phase: "commit_pending" });
          return true;
        }),
      );
      if (!committedToSend) return;
      reachedCommitPending = true;

      if (options.onOutgoingStage !== undefined) {
        yield* options.onOutgoingStage("after_commit_pending_persisted", moveId);
      }

      // Serialize the final `/commit` dispatch decision with `cancel()` under `stateLock` using the already-resolved peer.
      const commitFiber = yield* stateLock.withPermit(
        Effect.gen(function* () {
          const latest = yield* readOutgoingRow(projectId);
          if (
            latest === null ||
            latest.move_id !== moveId ||
            latest.cancel_requested === 1 ||
            latest.phase !== "commit_pending"
          ) {
            return null;
          }
          return yield* Effect.forkIn(
            sendPeerRequestWithResolved(commitPeer, {
              targetEnvironmentId: targetEnvId,
              method: "POST",
              path: `/${encodeURIComponent(moveId)}/commit`,
              decode: decodeCommitResponse,
              moveId,
            }).pipe(Effect.result),
            serviceScope,
            { startImmediately: true },
          );
        }),
      );
      if (commitFiber === null) {
        yield* reconcileUncertainMove(projectId);
        return;
      }

      const commitRes = yield* Fiber.join(commitFiber);

      if (options.onOutgoingStage !== undefined) {
        yield* options.onOutgoingStage("after_commit_sent", moveId);
      }

      if (commitRes._tag === "Success") {
        if (
          commitRes.success.data.state === "committed" &&
          commitRes.success.data.targetProjectId !== undefined
        ) {
          yield* finalizeMovedOut(currentRow, commitRes.success.data.targetProjectId);
          return;
        }
        yield* reconcileUncertainMove(projectId);
        return;
      }

      if (commitRes.failure.code === "move_tombstoned") {
        const latest = yield* readOutgoingRow(projectId).pipe(
          Effect.orElseSucceed(() => currentRow),
        );
        if (latest !== null && latest.move_id === moveId) {
          yield* unlockAfterAbortOrFailure({
            row: latest,
            terminalPhase: latest.cancel_requested === 1 ? "cancelled" : "failed",
            errorCode: "move_tombstoned",
            errorMessage: commitRes.failure.message,
          });
        }
        return;
      }

      yield* updateLastErrorOnly(commitRes.failure.message, commitRes.failure.code);
    });

    yield* run.pipe(
      Effect.catch((cause) =>
        Effect.gen(function* () {
          const err = asMoveError(cause, "internal_error", "Project move failed", moveId);
          if (reachedCommitPending) {
            yield* updateLastErrorOnly(err.message, err.code).pipe(Effect.ignore);
            return;
          }
          yield* bestEffortAbortPeer(targetEnvId, moveId);
          const latest = yield* readOutgoingRow(projectId).pipe(Effect.orElseSucceed(() => null));
          if (latest !== null && latest.move_id === moveId) {
            yield* unlockAfterAbortOrFailure({
              row: latest,
              terminalPhase: latest.cancel_requested === 1 ? "cancelled" : "failed",
              errorCode: err.code,
              errorMessage: err.message,
            }).pipe(Effect.ignore);
          }
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          activeFibers.delete(projectId);
        }),
      ),
    );
  });

  const acquireAndStartFromPreflight = Effect.fn(
    "ProjectMoveCoordinator.acquireAndStartFromPreflight",
  )(function* (
    input: ProjectMoveStartInput,
    preflightData: Effect.Success<ReturnType<typeof runPreflightInternal>>,
    caller: ProjectMoveCaller,
    startOptions?: {
      /**
       * Runs after the `moving` fence and outgoing lease are active (blocking any new user
       * messages), and BEFORE pausing tasks or forking `runOutgoingMove`. Failing here rolls back
       * the lease and fence cleanly so racing proposal expiration/decline always wins atomically.
       */
      readonly claimBeforeLaunch?: (moveId: ProjectMoveId) => Effect.Effect<void, ProjectMoveError>;
    },
  ) {
    const mcpCtx = yield* Effect.serviceOption(McpInvocationContext.McpInvocationContext);
    if (Option.isSome(mcpCtx) || isMcpCaller(caller)) {
      return yield* new ProjectMoveError({
        code: "mcp_forbidden",
        message:
          "Agents and MCP sessions cannot start a project move; use bottega_project_move_propose instead.",
      });
    }

    if (preflightData.result.activeMove !== undefined) {
      return yield* new ProjectMoveInProgressError({
        projectId: input.projectId,
        moveId: preflightData.result.activeMove.moveId,
        targetLabel: preflightData.result.activeMove.targetLabel,
        message: `A move for this project to ${preflightData.result.activeMove.targetLabel} is already in progress.`,
      });
    }

    const movedOut = fence.getMovedOut(input.projectId);
    if (movedOut !== undefined) {
      return yield* new ProjectMovedOutError({
        notice: movedOut,
        message: `This project has already been moved to ${movedOut.targetLabel}.`,
      });
    }

    if (!preflightData.result.canProceed) {
      return yield* new ProjectMoveError({
        code: "preflight_blocked",
        message: preflightData.result.blockers[0]?.message ?? "Project move preflight failed.",
        blockers: [...preflightData.result.blockers],
      });
    }

    if (preflightData.result.requiresGitChoice) {
      return yield* new ProjectMoveError({
        code: "preflight_blocked",
        message: "Target computer does not have Git installed; confirm stripGit before starting.",
      });
    }

    if (preflightData.result.preflightFingerprint !== input.preflightFingerprint) {
      return yield* new ProjectMoveError({
        code: "preflight_stale",
        message:
          "Project contents or target state changed since preflight; please re-run preflight.",
      });
    }

    const moveId = ProjectMoveId.make(`pm_${(yield* nextNonce()).replaceAll("-", "")}`);
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const savedTaskIdsJson = serializeJson(preflightData.enabledTaskIds);
    const savedAutoPullInt = preflightData.hadAutoPull ? 1 : 0;
    const stripGitInt = input.stripGit === true ? 1 : 0;

    const outgoingRow: OutgoingRow = {
      project_id: input.projectId,
      move_id: moveId,
      target_environment_id: input.targetEnvironmentId,
      target_label: preflightData.result.targetLabel,
      phase: "fencing",
      cancel_requested: 0,
      strip_git: stripGitInt,
      saved_enabled_task_ids_json: savedTaskIdsJson,
      saved_auto_pull: savedAutoPullInt,
      staging_dir: null,
      manifest_sha256: null,
      total_bytes: 0,
      chunk_size: PROJECT_MOVE_CHUNK_BYTES,
      uploaded_chunks: 0,
      total_chunks: 0,
      target_project_id: null,
      last_error: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const inserted = yield* sql
      .withTransaction(
        sql`
          INSERT INTO bottega_project_move_outgoing (
            project_id, move_id, target_environment_id, target_label, phase,
            cancel_requested, strip_git, saved_enabled_task_ids_json, saved_auto_pull,
            staging_dir, manifest_sha256, total_bytes, chunk_size, uploaded_chunks,
            total_chunks, target_project_id, last_error, created_at, updated_at
          ) VALUES (
            ${outgoingRow.project_id},
            ${outgoingRow.move_id},
            ${outgoingRow.target_environment_id},
            ${outgoingRow.target_label},
            ${outgoingRow.phase},
            ${outgoingRow.cancel_requested},
            ${outgoingRow.strip_git},
            ${outgoingRow.saved_enabled_task_ids_json},
            ${outgoingRow.saved_auto_pull},
            NULL,
            NULL,
            0,
            ${PROJECT_MOVE_CHUNK_BYTES},
            0,
            0,
            NULL,
            NULL,
            ${nowIso},
            ${nowIso}
          )
        `,
      )
      .pipe(Effect.result);

    if (inserted._tag === "Failure") {
      if (isPrimaryKeyConflict(inserted.failure)) {
        const existing = yield* readOutgoingRow(input.projectId).pipe(
          Effect.orElseSucceed(() => null),
        );
        return yield* new ProjectMoveInProgressError({
          projectId: input.projectId,
          moveId: existing === null ? moveId : ProjectMoveId.make(existing.move_id),
          targetLabel: existing?.target_label ?? preflightData.result.targetLabel,
          message: "Another project move is already active for this project.",
        });
      }
      return yield* asMoveError(
        inserted.failure,
        "internal_error",
        "Could not acquire project move lease",
        moveId,
      );
    }

    // Fence suspends auto-pull while `moving` without mutating `projectSettingsOverrides`.
    yield* fence.setMoving({
      projectId: input.projectId,
      workspaceRoot: preflightData.project.workspaceRoot,
      moveId,
      targetEnvironmentId: input.targetEnvironmentId,
      targetLabel: outgoingRow.target_label,
    });

    if (startOptions?.claimBeforeLaunch !== undefined) {
      const claimResult = yield* startOptions.claimBeforeLaunch(moveId).pipe(Effect.result);
      if (claimResult._tag === "Failure") {
        // Confirm durable lease deletion BEFORE clearing the in-memory fence; propagate any cleanup error.
        yield* sql`
          DELETE FROM bottega_project_move_outgoing
          WHERE project_id = ${input.projectId} AND move_id = ${moveId}
        `.pipe(
          Effect.mapError((cause) =>
            asMoveError(
              cause,
              "internal_error",
              "Could not release outgoing move lease after rejected proposal claim",
              moveId,
            ),
          ),
        );
        yield* fence.clearMoving(input.projectId, moveId);
        return yield* claimResult.failure;
      }
    }

    if (scheduledTasks !== undefined) {
      const pauseResult = yield* Effect.forEach(
        preflightData.enabledTaskIds,
        (taskId) =>
          scheduledTasks
            .setEnabled({ id: taskId, enabled: false })
            .pipe(
              Effect.catch((cause) =>
                isNonRetryableTaskRestoreError(cause)
                  ? Effect.void
                  : Effect.fail(
                      asMoveError(
                        cause,
                        "internal_error",
                        `Could not pause scheduled task ${taskId} before move`,
                        moveId,
                      ),
                    ),
              ),
            ),
        { discard: true },
      ).pipe(Effect.result);
      if (pauseResult._tag === "Failure") {
        yield* unlockAfterAbortOrFailure({
          row: outgoingRow,
          terminalPhase: "failed",
          errorCode: pauseResult.failure.code,
          errorMessage: pauseResult.failure.message,
        }).pipe(Effect.ignore);
        return yield* pauseResult.failure;
      }
    }

    const initialStatus = yield* rowToStatus(outgoingRow);
    emitEvent({ kind: "status", status: initialStatus });

    const fiber = yield* Effect.forkIn(
      runOutgoingMove(outgoingRow, preflightData.project, preflightData),
      serviceScope,
    );
    activeFibers.set(input.projectId, fiber);

    return initialStatus;
  });

  const start: ProjectMoveCoordinator["Service"]["start"] = Effect.fn(
    "ProjectMoveCoordinator.start",
  )(function* (input, caller) {
    const mcpCtx = yield* Effect.serviceOption(McpInvocationContext.McpInvocationContext);
    if (Option.isSome(mcpCtx) || isMcpCaller(caller)) {
      return yield* new ProjectMoveError({
        code: "mcp_forbidden",
        message:
          "Agents and MCP sessions cannot start a project move; use bottega_project_move_propose instead.",
      });
    }

    const preflightData = yield* runPreflightInternal({
      projectId: input.projectId,
      targetEnvironmentId: input.targetEnvironmentId,
      ...(input.stripGit === undefined ? {} : { stripGit: input.stripGit }),
    });

    return yield* acquireAndStartFromPreflight(input, preflightData, caller);
  });

  const cancel: ProjectMoveCoordinator["Service"]["cancel"] = Effect.fn(
    "ProjectMoveCoordinator.cancel",
  )(function* (input) {
    const decision = yield* stateLock
      .withPermit(
        Effect.gen(function* () {
          const row = yield* readOutgoingRow(input.projectId);
          if (row === null) {
            return yield* new ProjectMoveError({
              code: "not_found",
              message: "No active project move was found for this project.",
            });
          }
          if (input.moveId !== undefined && row.move_id !== input.moveId) {
            return yield* new ProjectMoveError({
              code: "not_found",
              message: "Move ID does not match the active move for this project.",
              moveId: input.moveId,
            });
          }
          const nowIso = DateTime.formatIso(yield* DateTime.now);
          if (row.phase === "finalizing") {
            return { kind: "finalizing" as const, row };
          }
          if (row.phase === "commit_pending" || row.phase === "cancelling") {
            yield* sql`
              UPDATE bottega_project_move_outgoing
              SET cancel_requested = 1,
                  phase = 'cancelling',
                  updated_at = ${nowIso}
              WHERE project_id = ${input.projectId} AND move_id = ${row.move_id}
            `;
            return {
              kind: "cancelling" as const,
              row: {
                ...row,
                cancel_requested: 1,
                phase: "cancelling" as const,
                updated_at: nowIso,
              },
            };
          }
          yield* sql`
            UPDATE bottega_project_move_outgoing
            SET cancel_requested = 1,
                updated_at = ${nowIso}
            WHERE project_id = ${input.projectId} AND move_id = ${row.move_id}
          `;
          return {
            kind: "pre_commit" as const,
            row: { ...row, cancel_requested: 1, updated_at: nowIso },
          };
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          asMoveError(
            cause,
            "internal_error",
            "Could not persist cancellation state",
            input.moveId,
          ),
        ),
      );

    const moveId = ProjectMoveId.make(decision.row.move_id);

    if (decision.kind === "finalizing") {
      if (decision.row.target_project_id !== null) {
        return yield* finalizeMovedOut(
          decision.row,
          ProjectId.make(decision.row.target_project_id),
        );
      }
      return yield* rowToStatus(decision.row);
    }

    if (decision.kind === "pre_commit") {
      const fiber = activeFibers.get(input.projectId);
      if (fiber !== undefined) {
        yield* Fiber.interrupt(fiber);
        activeFibers.delete(input.projectId);
      }
      yield* bestEffortAbortPeer(EnvironmentId.make(decision.row.target_environment_id), moveId);
      return yield* unlockAfterAbortOrFailure({
        row: decision.row,
        terminalPhase: "cancelled",
        errorMessage: "Project move cancelled by user.",
      });
    }

    if (options.onOutgoingStage !== undefined) {
      yield* options.onOutgoingStage("after_cancel_persisted", moveId);
    }
    const cancellingStatus = yield* rowToStatus(decision.row);
    emitEvent({ kind: "status", status: cancellingStatus });
    const settled = yield* reconcileUncertainMove(input.projectId);
    return settled ?? cancellingStatus;
  });

  const recheck: ProjectMoveCoordinator["Service"]["recheck"] = Effect.fn(
    "ProjectMoveCoordinator.recheck",
  )(function* (input) {
    const row = yield* readOutgoingRow(input.projectId);
    if (row === null) {
      const movedOut = fence.getMovedOut(input.projectId);
      if (movedOut !== undefined) {
        const source = yield* getSourceEnvInfo;
        const projectTitle = yield* projectTitleFor(input.projectId);
        return {
          moveId: movedOut.moveId,
          projectId: input.projectId,
          projectTitle,
          sourceEnvironmentId: source.environmentId,
          sourceLabel: source.label,
          targetEnvironmentId: movedOut.targetEnvironmentId,
          targetLabel: movedOut.targetLabel,
          phase: "completed",
          cancelRequested: false,
          stripGit: false,
          totalBytes: 0,
          chunkSize: PROJECT_MOVE_CHUNK_BYTES,
          uploadedChunks: 0,
          totalChunks: 0,
          targetProjectId: movedOut.targetProjectId,
          lastError: null,
          createdAt: movedOut.movedAt,
          updatedAt: movedOut.movedAt,
        } satisfies ProjectMoveStatus;
      }
      return yield* new ProjectMoveError({
        code: "not_found",
        message: "No active project move was found for this project.",
      });
    }
    if (input.moveId !== undefined && row.move_id !== input.moveId) {
      return yield* new ProjectMoveError({
        code: "not_found",
        message: "Move ID does not match the active move.",
        moveId: input.moveId,
      });
    }
    const settled = yield* reconcileUncertainMove(input.projectId);
    return settled ?? (yield* rowToStatus(row));
  });

  const getStatus: ProjectMoveCoordinator["Service"]["getStatus"] = Effect.fn(
    "ProjectMoveCoordinator.getStatus",
  )(function* (input) {
    const row = yield* readOutgoingRow(input.projectId).pipe(NodeSqliteClient.readOnly);
    if (row === null) return null;
    return yield* rowToStatus(row);
  });

  const listMovedOut: ProjectMoveCoordinator["Service"]["listMovedOut"] = Effect.gen(function* () {
    const rows = yield* sql<MovedOutRow>`
      SELECT project_id, workspace_root, move_id, target_environment_id,
             target_label, target_project_id, moved_at
      FROM bottega_project_move_moved_out
      ORDER BY moved_at DESC
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError((cause) =>
        asMoveError(cause, "internal_error", "Could not list moved-out projects"),
      ),
    );
    return rows.map((row): MovedOutProjectNotice => ({
      projectId: ProjectId.make(row.project_id),
      workspaceRoot: row.workspace_root,
      moveId: ProjectMoveId.make(row.move_id),
      targetEnvironmentId: EnvironmentId.make(row.target_environment_id),
      targetLabel: row.target_label,
      targetProjectId: ProjectId.make(row.target_project_id),
      movedAt: IsoDateTime.make(row.moved_at),
    }));
  }).pipe(Effect.withSpan("ProjectMoveCoordinator.listMovedOut"));

  const subscribe: ProjectMoveCoordinator["Service"]["subscribe"] = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe BEFORE reading the snapshot so terminal events during the read are buffered, never lost.
        const subscription = yield* PubSub.subscribe(statusPubSub);
        const rows = yield* readAllOutgoingRows().pipe(Effect.orElseSucceed(() => []));
        const moves = yield* Effect.forEach(rows, (row) => rowToStatus(row));
        const movedOut = yield* listMovedOut.pipe(Effect.orElseSucceed(() => []));
        const snapshot: ProjectMoveStreamEvent = {
          kind: "snapshot",
          moves,
          movedOut: [...movedOut],
        };
        return Stream.concat(Stream.make(snapshot), Stream.fromSubscription(subscription));
      }),
    );

  const exportReadOnlyArchive: ProjectMoveCoordinator["Service"]["exportReadOnlyArchive"] =
    Effect.fn("ProjectMoveCoordinator.exportReadOnlyArchive")(function* (input) {
      const outgoing = yield* readOutgoingRow(input.projectId).pipe(NodeSqliteClient.readOnly);
      const movedOut = fence.getMovedOut(input.projectId);
      const isEligible =
        movedOut !== undefined ||
        (outgoing !== null &&
          (outgoing.phase === "commit_pending" || outgoing.phase === "cancelling"));
      if (!isEligible) {
        return yield* new ProjectMoveError({
          code: "invalid_state",
          message:
            "Read-only backup export is only available while a move is awaiting confirmation or after it has moved out.",
        });
      }

      const projectOpt = yield* projectStore
        .get(input.projectId, { includeDeleted: true })
        .pipe(
          Effect.mapError((cause) =>
            asMoveError(cause, "internal_error", "Could not load project for backup export"),
          ),
        );
      if (Option.isNone(projectOpt)) {
        return yield* new ProjectMoveError({
          code: "project_not_found",
          message: `Project ${input.projectId} was not found.`,
        });
      }
      const project = projectOpt.value;
      if (!NodeFS.existsSync(project.workspaceRoot)) {
        return yield* new ProjectMoveError({
          code: "not_found",
          message: "Project workspace directory is no longer present on disk.",
        });
      }

      const exportId = (yield* nextNonce()).slice(0, 12);
      const tempDir = NodePath.join(readOnlyExportsRoot, `tmp-${exportId}`);
      const archivePath =
        input.destinationPath ??
        NodePath.join(readOnlyExportsRoot, `${input.projectId}-${exportId}.tar`);

      yield* Effect.tryPromise({
        try: async () => {
          await NodeFSP.mkdir(tempDir, { recursive: true, mode: 0o700 });
          await NodeFSP.mkdir(NodePath.dirname(archivePath), { recursive: true, mode: 0o700 });
        },
        catch: (cause) =>
          asMoveError(cause, "internal_error", "Could not prepare backup export directory"),
      });

      return yield* Effect.ensuring(
        Effect.gen(function* () {
          const dbPreflight = yield* Effect.promise(() =>
            preflightProjectDbReadOnly(project.workspaceRoot),
          );
          let snapshotPath: string | undefined;
          if (dbPreflight.status === "has_db") {
            snapshotPath = NodePath.join(tempDir, "data.db.snapshot");
            yield* projectDb
              .vacuumSnapshot({ projectId: input.projectId, destinationPath: snapshotPath })
              .pipe(
                Effect.mapError((cause) =>
                  asMoveError(cause, "internal_error", "Could not snapshot database for export"),
                ),
              );
          }

          const stripGit = outgoing?.strip_git === 1;
          const stagedGit = yield* Effect.tryPromise({
            try: () =>
              stageCleanGitDirectory({
                workspaceRoot: project.workspaceRoot,
                stagingGitDir: NodePath.join(tempDir, "git-clean"),
                stripGit,
              }),
            catch: (cause) =>
              asMoveError(cause, "invalid_archive", "Could not stage .git for backup export"),
          });

          const { threadIds, worktreeRoots } = yield* queryProjectThreadMetadata(input.projectId);
          const oaScan = yield* Effect.promise(() =>
            scanProjectOpenArtifacts({
              openArtifactHome,
              workspaceRoot: project.workspaceRoot,
              projectThreadIds: threadIds,
              worktreeRoots,
            }),
          );
          const source = yield* getSourceEnvInfo;
          const moveId =
            outgoing !== null
              ? ProjectMoveId.make(outgoing.move_id)
              : movedOut !== undefined
                ? movedOut.moveId
                : ProjectMoveId.make(`export_${exportId}`);

          const packed = yield* Effect.tryPromise({
            try: () =>
              packProjectArchive({
                workspaceRoot: project.workspaceRoot,
                outputTarPath: archivePath,
                moveId,
                sourceEnvironmentId: source.environmentId,
                sourceLabel: source.label,
                sourceProjectId: input.projectId,
                project: {
                  title: project.title,
                  hasCustomTitle: project.hasCustomTitle,
                  projectIcon: project.projectIcon,
                  pinnedAt: project.pinnedAt,
                },
                database: {
                  hasDatabase: dbPreflight.status === "has_db",
                  ...(snapshotPath === undefined ? {} : { snapshotPath }),
                  pinnedTables: [],
                },
                git: {
                  included: stagedGit.included,
                  strippedForGitlessTarget: stagedGit.strippedForGitlessTarget,
                  strippedCheckpointRefs: stagedGit.strippedCheckpointRefs,
                  stagedGitDir: stagedGit.stagedGitDir,
                },
                openArtifacts: oaScan.artifacts,
                settingsWhitelist: {},
                deferredConfirmation: {
                  disabledScripts: [],
                  hadAutoPull: false,
                },
              }),
            catch: (cause) =>
              asMoveError(cause, "invalid_archive", "Could not pack read-only backup archive"),
          });

          const fileSha = yield* Effect.tryPromise({
            try: async () => {
              const hash = NodeCrypto.createHash("sha256");
              const stream = NodeFS.createReadStream(archivePath);
              for await (const chunk of stream) {
                hash.update(chunk as Uint8Array);
              }
              return hash.digest("hex");
            },
            catch: (cause) =>
              asMoveError(cause, "internal_error", "Could not hash exported backup archive"),
          });

          return {
            archivePath,
            sizeBytes: packed.manifest.totalArchiveBytes,
            sha256: fileSha,
            entryCount: packed.entryCount,
          } satisfies ProjectMoveExportReadOnlyArchiveResult;
        }),
        removeDirectoryQuietly(tempDir),
      );
    });

  const requireThreadManagement = () =>
    threads !== undefined
      ? Effect.succeed(threads)
      : Effect.fail(
          new ProjectMoveError({
            code: "internal_error",
            message: "Thread management service is unavailable.",
          }),
        );

  const proposalCards = Effect.fn("ProjectMoveCoordinator.proposalCards")(function* (
    threadId: ThreadId,
  ) {
    const tm = yield* requireThreadManagement();
    const records = yield* tm
      .getThreadRecords(threadId, ["turnItems"], {
        turnItemTypes: ["project_move_request"],
        messageRoles: [],
      })
      .pipe(Effect.mapError((cause) => asMoveError(cause, "not_found", "Thread was not found")));
    return records.turnItems.flatMap((item) =>
      item.type === "project_move_request" && item.runId !== null && item.nodeId !== null
        ? [{ ...item, runId: item.runId, nodeId: item.nodeId }]
        : [],
    );
  });

  type ProposalCard = Effect.Success<ReturnType<typeof proposalCards>>[number];

  const recordProposal = Effect.fn("ProjectMoveCoordinator.recordProposal")(function* (input: {
    readonly threadId: ThreadId;
    readonly runId: RunId;
    readonly nodeId: ProposalCard["nodeId"];
    readonly turnItemId: TurnItemId;
    readonly requestId: string;
    readonly projectId: ProjectId;
    readonly projectTitle?: string | undefined;
    readonly targetEnvironmentId?: EnvironmentId | undefined;
    readonly targetLabel?: string | undefined;
    readonly reason?: string | undefined;
    readonly preflightFingerprint?: string | undefined;
    readonly moveStatus: ProjectMoveProposalStatus;
    readonly acceptedTargetEnvironmentId?: EnvironmentId | undefined;
    readonly acceptedTargetLabel?: string | undefined;
    readonly acceptedStripGit?: boolean | undefined;
    readonly moveId?: ProjectMoveId | undefined;
    readonly failure?: string | undefined;
  }) {
    const tm = yield* requireThreadManagement();
    const nowMs = yield* Clock.currentTimeMillis;
    yield* tm
      .dispatch({
        type: "project_move_request.record",
        commandId: CommandId.make(
          `project-move-request:${input.turnItemId}:${input.moveStatus}:${nowMs}`,
        ),
        threadId: input.threadId,
        runId: input.runId,
        nodeId: input.nodeId,
        turnItemId: input.turnItemId,
        requestId: input.requestId,
        projectId: input.projectId,
        ...(input.projectTitle === undefined ? {} : { projectTitle: input.projectTitle }),
        ...(input.targetEnvironmentId === undefined
          ? {}
          : { targetEnvironmentId: input.targetEnvironmentId }),
        ...(input.targetLabel === undefined ? {} : { targetLabel: input.targetLabel }),
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        ...(input.preflightFingerprint === undefined
          ? {}
          : { preflightFingerprint: input.preflightFingerprint }),
        moveStatus: input.moveStatus,
        ...(input.acceptedTargetEnvironmentId === undefined
          ? {}
          : { acceptedTargetEnvironmentId: input.acceptedTargetEnvironmentId }),
        ...(input.acceptedTargetLabel === undefined
          ? {}
          : { acceptedTargetLabel: input.acceptedTargetLabel }),
        ...(input.acceptedStripGit === undefined
          ? {}
          : { acceptedStripGit: input.acceptedStripGit }),
        ...(input.moveId === undefined ? {} : { moveId: input.moveId }),
        ...(input.failure === undefined ? {} : { failure: input.failure }),
      })
      .pipe(
        Effect.mapError((cause) =>
          asMoveError(cause, "internal_error", "Could not record project move proposal card"),
        ),
      );
  });

  const propose: ProjectMoveCoordinator["Service"]["propose"] = Effect.fn(
    "ProjectMoveCoordinator.propose",
  )(function* (scope, input) {
    if (scope.thread === undefined || scope.client !== undefined) {
      return yield* new ProjectMoveError({
        code: "invalid_request",
        message: "Only an agent running inside a Bottega thread can propose a project move.",
      });
    }
    const tm = yield* requireThreadManagement();
    const threadId = scope.thread.threadId;
    const records = yield* tm
      .getThreadRecords(threadId, ["runs"], { messageRoles: [] })
      .pipe(Effect.mapError((cause) => asMoveError(cause, "not_found", "Thread not found")));

    const thread = records.thread;
    if (thread.archivedAt !== null || thread.deletedAt !== null) {
      return yield* new ProjectMoveError({
        code: "invalid_state",
        message: "Cannot propose a project move from an archived or deleted thread.",
      });
    }
    if (thread.interactionMode === "plan") {
      return yield* new ProjectMoveError({
        code: "read_only_link",
        message: "Project move proposals are unavailable while the thread is in plan mode.",
      });
    }
    if (
      yield* managedFolders
        .isScratchProject(thread.projectId)
        .pipe(Effect.orElseSucceed(() => false))
    ) {
      return yield* new ProjectMoveError({
        code: "preflight_blocked",
        message: "Scratch / No-project folders cannot be moved as a project.",
      });
    }
    if (fence.isFenced(thread.projectId)) {
      return yield* new ProjectMoveError({
        code: "project_move_in_progress",
        message: "This project is already being moved or has been moved out.",
      });
    }

    const run = ThreadManagement.latestActiveRun(records);
    if (
      run === undefined ||
      run.rootNodeId === null ||
      run.providerInstanceId !== scope.thread.providerInstanceId
    ) {
      return yield* new ProjectMoveError({
        code: "invalid_state",
        message: "Proposing a project move requires an active run of this thread's agent.",
      });
    }

    let suggestedTargetId = input.targetEnvironmentId;
    if (suggestedTargetId === undefined) {
      const linked = yield* peerLinks.list.pipe(Effect.orElseSucceed(() => []));
      const writable = linked.filter((entry) => entry.access === "full-access");
      if (writable.length === 1) {
        suggestedTargetId = writable[0]!.environmentId;
      }
    }

    const projectOpt = yield* projectStore
      .get(thread.projectId)
      .pipe(
        Effect.mapError((cause) => asMoveError(cause, "internal_error", "Could not load project")),
      );
    if (Option.isNone(projectOpt)) {
      return yield* new ProjectMoveError({
        code: "project_not_found",
        message: `Project ${thread.projectId} was not found.`,
      });
    }
    const projectTitle = projectOpt.value.title;

    let preflightResult: ProjectMovePreflightResult | undefined;
    if (suggestedTargetId !== undefined) {
      preflightResult = (yield* runPreflightInternal(
        { projectId: thread.projectId, targetEnvironmentId: suggestedTargetId },
        { ignoreRunId: run.id },
      )).result;
    }

    const existingCards = yield* proposalCards(threadId);
    for (const card of existingCards) {
      if (card.moveStatus === "pending" || card.moveStatus === "waiting_turn_end") {
        yield* recordProposal({
          ...card,
          turnItemId: card.id,
          moveStatus: "expired",
          failure: "Superseded by a newer move proposal.",
        }).pipe(Effect.ignore);
      }
    }

    const turnItemId = TurnItemId.make(`project-move-request:${yield* nextNonce()}`);
    yield* recordProposal({
      threadId,
      runId: run.id,
      nodeId: run.rootNodeId,
      turnItemId,
      requestId: turnItemId,
      projectId: thread.projectId,
      projectTitle,
      ...(suggestedTargetId === undefined ? {} : { targetEnvironmentId: suggestedTargetId }),
      ...(preflightResult === undefined ? {} : { targetLabel: preflightResult.targetLabel }),
      ...(input.reason === undefined ? {} : { reason: input.reason }),
      ...(preflightResult === undefined
        ? {}
        : { preflightFingerprint: preflightResult.preflightFingerprint }),
      moveStatus: "pending",
    });

    return {
      turnItemId,
      projectId: thread.projectId,
      projectTitle,
      ...(suggestedTargetId === undefined ? {} : { targetEnvironmentId: suggestedTargetId }),
      ...(preflightResult === undefined ? {} : { targetLabel: preflightResult.targetLabel }),
      canProceed: preflightResult?.canProceed ?? true,
      blockers: preflightResult?.blockers ?? [],
    };
  });

  const settleProposal: ProjectMoveCoordinator["Service"]["settleProposal"] = Effect.fn(
    "ProjectMoveCoordinator.settleProposal",
  )(function* (threadId) {
    const tm = Option.getOrUndefined(
      yield* Effect.serviceOption(ThreadManagement.ThreadManagementService),
    );
    if (tm === undefined) return;
    const records = yield* tm
      .getThreadRecords(threadId, ["runs", "turnItems"], {
        turnItemTypes: ["project_move_request"],
        messageRoles: [],
      })
      .pipe(Effect.orElseSucceed(() => null));
    if (records === null) return;

    const waitingCard = records.turnItems.find(
      (item) =>
        item.type === "project_move_request" &&
        item.moveStatus === "waiting_turn_end" &&
        item.runId !== null &&
        item.nodeId !== null,
    );
    if (waitingCard === undefined || waitingCard.type !== "project_move_request") return;

    const stillRunningInThread = records.runs.some((run) => ACTIVE_RUN_STATUS_SET.has(run.status));
    if (stillRunningInThread) return;

    const targetEnvironmentId =
      waitingCard.acceptedTargetEnvironmentId ?? waitingCard.targetEnvironmentId;
    if (targetEnvironmentId === undefined) {
      yield* proposalLock.withPermit(
        Effect.gen(function* () {
          const latest = (yield* proposalCards(threadId).pipe(Effect.orElseSucceed(() => []))).find(
            (candidate) => candidate.id === waitingCard.id,
          );
          if (latest?.moveStatus !== "waiting_turn_end") return;
          yield* recordProposal({
            ...latest,
            turnItemId: latest.id,
            moveStatus: "expired",
            failure: "No target computer was selected.",
          }).pipe(Effect.ignore);
        }),
      );
      return;
    }

    const stripGit = waitingCard.acceptedStripGit === true;
    const fresh = yield* runPreflightInternal({
      projectId: waitingCard.projectId,
      targetEnvironmentId,
      stripGit,
    }).pipe(Effect.result);

    // Atomically re-check the card under `proposalLock` so a decline/expiry during async preflight wins cleanly.
    yield* proposalLock.withPermit(
      Effect.gen(function* () {
        const latestRecords = yield* tm
          .getThreadRecords(threadId, ["runs", "turnItems"], {
            turnItemTypes: ["project_move_request"],
            messageRoles: [],
          })
          .pipe(Effect.orElseSucceed(() => null));
        if (latestRecords === null) return;
        const latestCard = latestRecords.turnItems.find(
          (item) =>
            item.type === "project_move_request" &&
            item.id === waitingCard.id &&
            item.runId !== null &&
            item.nodeId !== null,
        );
        if (
          latestCard === undefined ||
          latestCard.type !== "project_move_request" ||
          latestCard.moveStatus !== "waiting_turn_end"
        ) {
          return;
        }
        if (latestRecords.runs.some((run) => ACTIVE_RUN_STATUS_SET.has(run.status))) {
          return;
        }

        if (fresh._tag === "Failure") {
          yield* recordProposal({
            ...latestCard,
            turnItemId: latestCard.id,
            runId: latestCard.runId!,
            nodeId: latestCard.nodeId!,
            moveStatus: "expired",
            failure: fresh.failure.message,
          }).pipe(Effect.ignore);
          return;
        }

        if (
          !fresh.success.result.canProceed ||
          fresh.success.result.requiresGitChoice ||
          (latestCard.preflightFingerprint !== undefined &&
            fresh.success.result.preflightFingerprint !== latestCard.preflightFingerprint)
        ) {
          const failureReason = !fresh.success.result.canProceed
            ? (fresh.success.result.blockers[0]?.message ??
              "Preflight checks failed when the turn ended.")
            : fresh.success.result.requiresGitChoice
              ? "Target computer does not have Git installed; please re-confirm."
              : "Project files changed before the turn ended; please re-confirm the move.";
          yield* recordProposal({
            ...latestCard,
            turnItemId: latestCard.id,
            runId: latestCard.runId!,
            nodeId: latestCard.nodeId!,
            moveStatus: "expired",
            failure: failureReason,
          }).pipe(Effect.ignore);
          return;
        }

        let claimRejected = false;
        let claimedMoveId: ProjectMoveId | undefined;
        const started = yield* acquireAndStartFromPreflight(
          {
            projectId: latestCard.projectId,
            targetEnvironmentId,
            stripGit,
            preflightFingerprint: fresh.success.result.preflightFingerprint,
          },
          fresh.success,
          {
            kind: "proposal_settlement",
            sessionId: "proposal-settlement",
            subject: "human-client",
          },
          {
            claimBeforeLaunch: (moveId) =>
              recordProposal({
                ...latestCard,
                turnItemId: latestCard.id,
                runId: latestCard.runId!,
                nodeId: latestCard.nodeId!,
                moveStatus: "started",
                moveId,
              }).pipe(
                Effect.tap(() =>
                  Effect.sync(() => {
                    claimedMoveId = moveId;
                  }),
                ),
                Effect.tapError(() =>
                  Effect.sync(() => {
                    claimRejected = true;
                  }),
                ),
              ),
          },
        ).pipe(Effect.result);

        if (started._tag === "Failure") {
          if (claimRejected) {
            return;
          }
          yield* recordProposal({
            ...latestCard,
            turnItemId: latestCard.id,
            runId: latestCard.runId!,
            nodeId: latestCard.nodeId!,
            moveStatus: "expired",
            ...(claimedMoveId === undefined ? {} : { moveId: claimedMoveId }),
            failure: started.failure.message,
          }).pipe(Effect.ignore);
          return;
        }
      }),
    );
  });

  const acceptProposal: ProjectMoveCoordinator["Service"]["acceptProposal"] = Effect.fn(
    "ProjectMoveCoordinator.acceptProposal",
  )(function* (input, caller) {
    const mcpCtx = yield* Effect.serviceOption(McpInvocationContext.McpInvocationContext);
    if (Option.isSome(mcpCtx) || isMcpCaller(caller)) {
      return yield* new ProjectMoveError({
        code: "mcp_forbidden",
        message: "Only a human client may confirm a project move proposal.",
      });
    }

    const tm = yield* requireThreadManagement();
    const records = yield* tm
      .getThreadRecords(input.threadId, ["runs", "turnItems"], {
        turnItemTypes: ["project_move_request"],
        messageRoles: [],
      })
      .pipe(Effect.mapError((cause) => asMoveError(cause, "not_found", "Thread not found")));

    const card = records.turnItems.find(
      (item) =>
        item.type === "project_move_request" &&
        item.id === input.turnItemId &&
        item.runId !== null &&
        item.nodeId !== null,
    );
    if (card === undefined || card.type !== "project_move_request") {
      return yield* new ProjectMoveError({
        code: "not_found",
        message: "Project move proposal card was not found.",
      });
    }
    if (card.moveStatus !== "pending") {
      return yield* new ProjectMoveError({
        code: "invalid_state",
        message: `This project move proposal is already ${card.moveStatus}.`,
      });
    }

    const targetEnvironmentId = input.targetEnvironmentId ?? card.targetEnvironmentId;
    if (targetEnvironmentId === undefined) {
      return yield* new ProjectMoveError({
        code: "invalid_request",
        message: "Choose a target computer before confirming the move.",
      });
    }
    const stripGit = input.stripGit === true;

    const allActiveRuns = yield* queryActiveProjectRuns(card.projectId);
    const otherThreadRuns = allActiveRuns.filter((run) => run.thread_id !== input.threadId);
    if (otherThreadRuns.length > 0) {
      return yield* new ProjectMoveError({
        code: "preflight_blocked",
        message: "Another conversation in this project is still running.",
        blockers: [
          {
            code: "active_threads",
            message: `Stop ${otherThreadRuns.length} other active conversation(s) in this project first.`,
            count: otherThreadRuns.length,
          },
        ],
      });
    }

    const activeRunInThisThread = records.runs.find((run) => ACTIVE_RUN_STATUS_SET.has(run.status));
    if (activeRunInThisThread !== undefined) {
      const preflightIgnoringOwnRun = yield* runPreflightInternal(
        {
          projectId: card.projectId,
          targetEnvironmentId,
          stripGit,
        },
        { ignoreRunId: activeRunInThisThread.id },
      );
      if (!preflightIgnoringOwnRun.result.canProceed) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message:
            preflightIgnoringOwnRun.result.blockers[0]?.message ?? "Project move preflight failed.",
          blockers: [...preflightIgnoringOwnRun.result.blockers],
        });
      }
      if (preflightIgnoringOwnRun.result.requiresGitChoice) {
        return yield* new ProjectMoveError({
          code: "preflight_blocked",
          message:
            "Target computer does not have Git installed; confirm stripGit before proceeding.",
        });
      }

      yield* proposalLock.withPermit(
        Effect.gen(function* () {
          const latest = (yield* proposalCards(input.threadId)).find(
            (candidate) => candidate.id === input.turnItemId,
          );
          if (latest === undefined || latest.moveStatus !== "pending") {
            return yield* new ProjectMoveError({
              code: "invalid_state",
              message: `This project move proposal is already ${latest?.moveStatus ?? "missing"}.`,
            });
          }
          yield* recordProposal({
            ...latest,
            turnItemId: latest.id,
            moveStatus: "waiting_turn_end",
            preflightFingerprint: preflightIgnoringOwnRun.result.preflightFingerprint,
            acceptedTargetEnvironmentId: targetEnvironmentId,
            acceptedTargetLabel: preflightIgnoringOwnRun.result.targetLabel,
            acceptedStripGit: stripGit,
          });
        }),
      );

      yield* settleProposal(input.threadId);
      const refreshed = (yield* proposalCards(input.threadId)).find(
        (candidate) => candidate.id === input.turnItemId,
      );
      if (refreshed?.moveStatus === "started") {
        const move = yield* getStatus({ projectId: card.projectId });
        return {
          status: "started",
          ...(move === null ? {} : { move }),
        } satisfies ProjectMoveAcceptProposalResult;
      }
      if (refreshed?.moveStatus === "expired") {
        return yield* new ProjectMoveError({
          code: "preflight_stale",
          message: refreshed.failure ?? "Proposal expired before the move could start.",
        });
      }
      return { status: "waiting_turn_end" } satisfies ProjectMoveAcceptProposalResult;
    }

    const fresh = yield* runPreflightInternal({
      projectId: card.projectId,
      targetEnvironmentId,
      stripGit,
    });
    return yield* proposalLock.withPermit(
      Effect.gen(function* () {
        const latest = (yield* proposalCards(input.threadId)).find(
          (candidate) => candidate.id === input.turnItemId,
        );
        if (latest === undefined || latest.moveStatus !== "pending") {
          return yield* new ProjectMoveError({
            code: "invalid_state",
            message: `This project move proposal is already ${latest?.moveStatus ?? "missing"}.`,
          });
        }
        if (
          latest.targetEnvironmentId === targetEnvironmentId &&
          !stripGit &&
          latest.preflightFingerprint !== undefined &&
          fresh.result.preflightFingerprint !== latest.preflightFingerprint
        ) {
          yield* recordProposal({
            ...latest,
            turnItemId: latest.id,
            moveStatus: "expired",
            failure: "Project state changed since the proposal was created; please confirm again.",
          }).pipe(Effect.ignore);
          return yield* new ProjectMoveError({
            code: "preflight_stale",
            message: "Project state changed since the proposal was created; please confirm again.",
          });
        }

        let claimedMoveId: ProjectMoveId | undefined;
        const moveResult = yield* acquireAndStartFromPreflight(
          {
            projectId: latest.projectId,
            targetEnvironmentId,
            stripGit,
            preflightFingerprint: fresh.result.preflightFingerprint,
          },
          fresh,
          caller,
          {
            claimBeforeLaunch: (moveId) =>
              recordProposal({
                ...latest,
                turnItemId: latest.id,
                moveStatus: "started",
                acceptedTargetEnvironmentId: targetEnvironmentId,
                acceptedTargetLabel: fresh.result.targetLabel,
                acceptedStripGit: stripGit,
                moveId,
              }).pipe(
                Effect.tap(() =>
                  Effect.sync(() => {
                    claimedMoveId = moveId;
                  }),
                ),
              ),
          },
        ).pipe(Effect.result);

        if (moveResult._tag === "Failure") {
          if (claimedMoveId !== undefined) {
            yield* recordProposal({
              ...latest,
              turnItemId: latest.id,
              moveStatus: "expired",
              moveId: claimedMoveId,
              failure: moveResult.failure.message,
            }).pipe(Effect.ignore);
          }
          return yield* moveResult.failure;
        }

        return {
          status: "started",
          move: moveResult.success,
        } satisfies ProjectMoveAcceptProposalResult;
      }),
    );
  });

  const declineProposal: ProjectMoveCoordinator["Service"]["declineProposal"] = Effect.fn(
    "ProjectMoveCoordinator.declineProposal",
  )(function* (input) {
    yield* proposalLock.withPermit(
      Effect.gen(function* () {
        const card = (yield* proposalCards(input.threadId)).find(
          (candidate) => candidate.id === input.turnItemId,
        );
        if (card === undefined) {
          return yield* new ProjectMoveError({
            code: "not_found",
            message: "Project move proposal card was not found.",
          });
        }
        if (card.moveStatus !== "pending" && card.moveStatus !== "waiting_turn_end") {
          return yield* new ProjectMoveError({
            code: "invalid_state",
            message: `This project move proposal is already ${card.moveStatus}.`,
          });
        }
        yield* recordProposal({
          ...card,
          turnItemId: card.id,
          moveStatus: "declined",
        });
      }),
    );
  });

  const recoverOutgoingOnStartup: ProjectMoveCoordinator["Service"]["recoverOutgoingOnStartup"] =
    Effect.gen(function* () {
      yield* fence.reload.pipe(
        Effect.catch((cause) =>
          Effect.logWarning("Failed to reload ProjectMoveFence during startup recovery", { cause }),
        ),
      );
      const rows = yield* readAllOutgoingRows().pipe(
        Effect.catch((cause) =>
          Effect.logWarning("Failed to read outgoing moves during startup recovery", {
            cause,
          }).pipe(Effect.as([] as ReadonlyArray<OutgoingRow>)),
        ),
      );
      for (const row of rows) {
        const projectId = ProjectId.make(row.project_id);
        const moveId = ProjectMoveId.make(row.move_id);
        const targetEnvId = EnvironmentId.make(row.target_environment_id);

        if (row.phase === "fencing" || row.phase === "staging" || row.phase === "uploading") {
          yield* Effect.forkIn(bestEffortAbortPeer(targetEnvId, moveId), serviceScope);
          yield* unlockAfterAbortOrFailure({
            row,
            terminalPhase: row.cancel_requested === 1 ? "cancelled" : "failed",
            errorMessage: "Interrupted before commit by server restart; rolled back safely.",
          }).pipe(
            Effect.catch((error) =>
              Effect.logWarning("Failed to complete interrupted move rollback on startup", {
                projectId,
                moveId,
                error,
              }),
            ),
          );
          continue;
        }

        if (row.phase === "finalizing" && row.target_project_id !== null) {
          yield* finalizeMovedOut(row, ProjectId.make(row.target_project_id)).pipe(
            Effect.catch((error) =>
              Effect.logWarning("Failed to finalize moved-out project on startup", {
                projectId,
                moveId,
                error,
              }),
            ),
          );
          continue;
        }

        const fiber = yield* Effect.forkIn(
          reconcileUncertainMove(projectId).pipe(Effect.asVoid, Effect.ignore),
          serviceScope,
        );
        activeFibers.set(projectId, fiber);
      }
    }).pipe(Effect.withSpan("ProjectMoveCoordinator.recoverOutgoingOnStartup"));

  const start_: ProjectMoveCoordinator["Service"]["start_"] = () =>
    forkParked(
      Effect.gen(function* () {
        yield* recoverOutgoingOnStartup;

        if (threads === undefined) return;
        const waitingRows = yield* sql<{ thread_id: string }>`
          SELECT DISTINCT thread_id
          FROM orchestration_v2_projection_turn_items
          WHERE type = 'project_move_request'
            AND json_extract(payload_json, '$.moveStatus') = 'waiting_turn_end'
        `.pipe(
          NodeSqliteClient.readOnly,
          Effect.orElseSucceed(() => [] as ReadonlyArray<{ thread_id: string }>),
        );
        for (const row of waitingRows) {
          yield* Effect.forkIn(settleProposal(ThreadId.make(row.thread_id)), serviceScope);
        }

        yield* threads.streamDomainEvents.pipe(
          Stream.filter(
            (event) =>
              event.type === "run.updated" &&
              ["completed", "failed", "cancelled", "interrupted", "rolled_back"].includes(
                event.payload.status,
              ),
          ),
          Stream.runForEach((event) => Effect.forkIn(settleProposal(event.threadId), serviceScope)),
        );
      }).pipe(Effect.ignoreCause({ log: true })),
    );

  const awaitMove: ProjectMoveCoordinator["Service"]["awaitMove"] = (projectId) =>
    Effect.suspend(() => {
      const fiber = activeFibers.get(projectId);
      return fiber === undefined ? Effect.void : Fiber.join(fiber);
    });

  return {
    preflight,
    start,
    cancel,
    recheck,
    getStatus,
    subscribe,
    listMovedOut,
    exportReadOnlyArchive,
    propose,
    acceptProposal,
    declineProposal,
    settleProposal,
    recoverOutgoingOnStartup,
    start_,
    awaitMove,
  };
});

export const layer = Layer.effect(ProjectMoveCoordinator, makeProjectMoveCoordinator());

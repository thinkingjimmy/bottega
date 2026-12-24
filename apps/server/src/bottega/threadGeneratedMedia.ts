/**
 * [INPUT]: Host SQLite pending writeback table, serverConfig.attachmentsDir, ProjectStoreV2, mediaSniff, AppFiles, ServerRuntimeStartup, and attached ProjectDb/EventSinkV2/IdAllocatorV2.
 * [OUTPUT]: ThreadGeneratedMedia service managing thread-scoped generated image copies, explicit 1:1 pending Base writeback binding, pre-copy target checks, and three-window crash recovery.
 * [POS]: Coordinates generated media between provider adapters (e.g. CodexAdapter), Base MCP tools, and ProjectDb without leaking temporary images into projects prematurely.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Generated media copies use fd-pinned streaming, atomic links, and content hashes.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { AssetResource } from "@t3tools/contracts/assets";
import {
  TurnItemId,
  type ProjectId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  APP_AGENT_FILE_LIMIT,
  AppRuntimeError,
  BaseRecordRef,
  BOTTEGA_BASE_TOOLS,
  ProjectDbError,
  type BaseAttachmentItem,
  type BasePendingWritebackResult,
  type BasePendingWritebackState,
  type BaseUpdateAttachmentsOnGeneratedImage,
} from "@t3tools/contracts/bottega";
import {
  OrchestrationV2TurnItemJson,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { IdAllocatorV2 } from "@t3tools/provider-core/server/IdAllocator";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { putAttachmentFromVerifiedFile, readUpTo, writeAll } from "../apps/AppFiles.ts";
import {
  normalizeAttachmentRelativePath,
  resolveAttachmentRelativePath,
} from "../attachmentPaths.ts";
import {
  createDeterministicAttachmentId,
  parseThreadSegmentFromAttachmentId,
  PENDING_ATTACHMENT_THREAD_SEGMENT,
  resolveAttachmentPathById,
  toSafeThreadAttachmentSegment,
} from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import { SAFE_IMAGE_FILE_EXTENSIONS } from "../imageMime.ts";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { ProjectDb } from "../projectDb/ProjectDb.ts";
import { ensureProjectFolder } from "../projectDb/ProjectFolder.ts";
import { ServerRuntimeStartup } from "../serverRuntimeStartup.ts";
import { sniffMediaType } from "./mediaSniff.ts";

const STREAM_CHUNK_BYTES = 64 * 1024;
const SNIFF_HEAD_BYTES = 32;
const INVALID_SOURCE_ERRNOS = new Set(["ENOENT", "ENOTDIR", "EISDIR", "ELOOP", "EINVAL", "ENXIO"]);
const SAFE_IMAGE_EXTENSION_SET: ReadonlySet<string> = new Set(SAFE_IMAGE_FILE_EXTENSIONS);
const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_RETRY_BASE_DELAY_MS = 1_000;

const isAppRuntimeError = Schema.is(AppRuntimeError);
const isProjectDbError = Schema.is(ProjectDbError);
const RowKeyJsonSchema = Schema.fromJsonString(BaseRecordRef.fields.key);
const encodeRowKeyJson = Schema.encodeSync(RowKeyJsonSchema);
const decodeRowKeyJson = Schema.decodeUnknownEffect(RowKeyJsonSchema);
const decodeTurnItemJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(OrchestrationV2TurnItemJson),
);
const encodeUnknownJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

function resolveRealPathOrUndefined(targetPath: string): string | undefined {
  try {
    return NodeFS.realpathSync(targetPath);
  } catch {
    return undefined;
  }
}

export interface RegisteredGeneratedImage {
  readonly threadAttachmentId: string;
  readonly storedPath: string;
  readonly type: string;
  readonly size: number;
}

export interface RegisterGeneratedImageInput {
  readonly threadId: ThreadId;
  readonly sourceItemId: string;
  readonly sourcePath: string;
  readonly trustedMimeType?: string | undefined;
}

export interface AttachThreadAttachmentInput {
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly threadAttachmentId: string;
  readonly name?: string | undefined;
}

export interface ArmPendingWritebackInput {
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly table: string;
  readonly tableId: string;
  readonly key: BaseRecordRef["key"];
  readonly recordRevision: string;
  readonly column: string;
  readonly position?: "append" | "prepend" | undefined;
  readonly operationId: string;
  readonly onGeneratedImage: BaseUpdateAttachmentsOnGeneratedImage;
}

export interface ImageGenerationStartedInput {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly sourceItemId: string;
  readonly requestId?: string | undefined;
  readonly attribution?: "exclusive_serial" | "ambiguous" | undefined;
}

export interface ImageGenerationTerminatedInput {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly sourceItemId: string;
  readonly outcome: "cancelled" | "failed";
  readonly reason?: string | undefined;
}

export interface ImageGenerationCompletedInput {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly sourceItemId: string;
  readonly threadAttachmentId: string;
  readonly savedPath?: string | undefined;
}

export interface PendingWritebackRecord {
  readonly id: string;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly projectId: ProjectId;
  readonly tableName: string;
  readonly tableId: string;
  readonly rowKeyJson: string;
  readonly recordRevision: string;
  readonly columnName: string;
  readonly position: "append" | "prepend";
  readonly operationId: string;
  readonly requestHash: string;
  readonly displayName: string | null;
  readonly requestId: string | null;
  readonly sourceItemId: string | null;
  readonly threadAttachmentId: string | null;
  readonly projectFileId: string | null;
  readonly projectFileType: string | null;
  readonly projectFileSize: number | null;
  readonly committedAt: string | null;
  readonly state: BasePendingWritebackState;
  readonly retryCount: number;
  readonly lastError: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ThreadGeneratedMediaRuntimeDeps {
  readonly projectDb: ProjectDb["Service"];
  readonly eventSink?: EventSinkV2["Service"] | undefined;
  readonly idAllocator?: IdAllocatorV2["Service"] | undefined;
}

export interface ThreadGeneratedMediaOptions {
  readonly maxRetries?: number | undefined;
  readonly retryBaseDelayMs?: number | undefined;
  readonly autoScheduleRetries?: boolean | undefined;
  readonly onAfterProjectFilePersisted?: ((jobId: string) => Effect.Effect<void>) | undefined;
  readonly onAfterCancelMarked?: ((threadId: ThreadId) => Effect.Effect<void>) | undefined;
}

interface PendingWritebackSqlRow {
  readonly id: string;
  readonly thread_id: string;
  readonly run_id: string;
  readonly project_id: string;
  readonly table_name: string;
  readonly table_id: string;
  readonly row_key_json: string;
  readonly record_revision: string;
  readonly column_name: string;
  readonly position: string;
  readonly operation_id: string;
  readonly request_hash: string;
  readonly display_name: string | null;
  readonly request_id: string | null;
  readonly source_item_id: string | null;
  readonly thread_attachment_id: string | null;
  readonly project_file_id: string | null;
  readonly project_file_type: string | null;
  readonly project_file_size: number | null;
  readonly committed_at: string | null;
  readonly state: string;
  readonly retry_count: number;
  readonly last_error: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface RunGenerationTracker {
  readonly activeBoundNoReq: Set<string>;
  readonly activeBoundWithReq: Set<string>;
  readonly activeUnboundCandidates: Set<string>;
}

function toRecord(row: PendingWritebackSqlRow): PendingWritebackRecord {
  return {
    id: row.id,
    threadId: row.thread_id as ThreadId,
    runId: row.run_id as RunId,
    projectId: row.project_id as ProjectId,
    tableName: row.table_name,
    tableId: row.table_id,
    rowKeyJson: row.row_key_json,
    recordRevision: row.record_revision,
    columnName: row.column_name,
    position: row.position === "prepend" ? "prepend" : "append",
    operationId: row.operation_id,
    requestHash: row.request_hash,
    displayName: row.display_name,
    requestId: row.request_id,
    sourceItemId: row.source_item_id,
    threadAttachmentId: row.thread_attachment_id,
    projectFileId: row.project_file_id,
    projectFileType: row.project_file_type,
    projectFileSize: row.project_file_size,
    committedAt: row.committed_at,
    state: row.state as BasePendingWritebackState,
    retryCount: Number(row.retry_count),
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function errorCode(cause: unknown): string | undefined {
  return cause instanceof Error && "code" in cause && typeof cause.code === "string"
    ? cause.code
    : undefined;
}

function sha256(text: string): string {
  return NodeCrypto.createHash("sha256").update(text).digest("hex");
}

function runScopeKey(threadId: ThreadId, runId: RunId): string {
  return `${threadId}\0${runId}`;
}

function defaultGeneratedImageName(threadAttachmentId: string, mimeType: string): string {
  const extFromMime =
    mimeType === "image/png"
      ? "png"
      : mimeType === "image/jpeg"
        ? "jpg"
        : mimeType === "image/webp"
          ? "webp"
          : mimeType === "image/gif"
            ? "gif"
            : mimeType === "image/avif"
              ? "avif"
              : mimeType === "image/svg+xml"
                ? "svg"
                : "bin";
  const shortSuffix = threadAttachmentId.slice(-8).replace(/[^a-z0-9]/gi, "") || "image";
  return `generated-${shortSuffix}.${extFromMime}`;
}

function isUniqueConstraintError(cause: unknown): boolean {
  const queue: unknown[] = [cause];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    if (typeof current === "object") {
      const record = current as {
        readonly message?: unknown;
        readonly cause?: unknown;
        readonly errcode?: unknown;
        readonly errstr?: unknown;
      };
      if (
        typeof record.message === "string" &&
        /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(record.message)
      ) {
        return true;
      }
      if (typeof record.errstr === "string" && /constraint/i.test(record.errstr)) {
        return true;
      }
      if (record.cause !== undefined) queue.push(record.cause);
    }
  }
  return false;
}

function toSqlError(cause: unknown): ProjectDbError {
  if (isProjectDbError(cause)) return cause;
  return new ProjectDbError({
    code: "db_error",
    message:
      cause instanceof Error && cause.message.trim().length > 0
        ? cause.message.slice(0, 500)
        : "The host pending-writeback table could not be accessed.",
  });
}

async function inspectExistingAttachment(storedPath: string): Promise<{
  readonly type: string;
  readonly size: number;
}> {
  const handle = await NodeFSP.open(
    storedPath,
    NodeFS.constants.O_RDONLY |
      (NodeFS.constants.O_NOFOLLOW ?? 0) |
      (NodeFS.constants.O_NONBLOCK ?? 0),
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) {
      throw new AppRuntimeError({
        code: "invalid_request",
        message: "The generated attachment is not a regular file.",
      });
    }
    const headBytes = await readUpTo(handle, SNIFF_HEAD_BYTES, 0);
    const { type } = sniffMediaType(headBytes, { sourcePath: storedPath });
    return { type, size: stat.size };
  } finally {
    await handle.close().catch(() => {});
  }
}

async function copyGeneratedImageToAttachmentsDir(input: {
  readonly attachmentsDir: string;
  readonly threadAttachmentId: string;
  readonly sourcePath: string;
  readonly trustedMimeType?: string | undefined;
}): Promise<RegisteredGeneratedImage> {
  const existingPath = resolveAttachmentPathById({
    attachmentsDir: input.attachmentsDir,
    attachmentId: input.threadAttachmentId,
  });
  if (existingPath !== null) {
    const existing = await inspectExistingAttachment(existingPath);
    return {
      threadAttachmentId: input.threadAttachmentId,
      storedPath: existingPath,
      type: existing.type,
      size: existing.size,
    };
  }

  const openFlags =
    NodeFS.constants.O_RDONLY |
    (NodeFS.constants.O_NOFOLLOW ?? 0) |
    (NodeFS.constants.O_NONBLOCK ?? 0);
  let sourceHandle: NodeFSP.FileHandle;
  try {
    sourceHandle = await NodeFSP.open(input.sourcePath, openFlags);
  } catch (cause) {
    const code = errorCode(cause);
    if (code !== undefined && INVALID_SOURCE_ERRNOS.has(code)) {
      throw new AppRuntimeError({
        code: "invalid_request",
        message: "The generated image source file could not be opened.",
      });
    }
    throw new AppRuntimeError({
      code: "host_unavailable",
      message: "The generated image source file could not be read.",
    });
  }

  try {
    const stat = await sourceHandle.stat();
    if (!stat.isFile()) {
      throw new AppRuntimeError({
        code: "invalid_request",
        message: "The generated image source must be a regular file.",
      });
    }
    if (stat.size > APP_AGENT_FILE_LIMIT) {
      throw new AppRuntimeError({
        code: "too_large",
        message: "The generated image exceeds 50 MB.",
      });
    }

    const headBytes = await readUpTo(sourceHandle, SNIFF_HEAD_BYTES, 0);
    const { type, storageExt } = sniffMediaType(headBytes, {
      sourcePath: input.sourcePath,
      trustedMimeType: input.trustedMimeType,
    });
    const canonicalDotExt = `.${storageExt.toLowerCase()}`;
    const diskExt = SAFE_IMAGE_EXTENSION_SET.has(canonicalDotExt)
      ? storageExt.toLowerCase()
      : "bin";
    const targetPath = resolveAttachmentRelativePath({
      attachmentsDir: input.attachmentsDir,
      relativePath: `${input.threadAttachmentId}.${diskExt}`,
    });
    if (targetPath === null) {
      throw new AppRuntimeError({
        code: "invalid_request",
        message: "The generated attachment path is invalid.",
      });
    }

    await NodeFSP.mkdir(input.attachmentsDir, { recursive: true, mode: 0o700 });
    const temporary = NodePath.join(input.attachmentsDir, `.gen-${NodeCrypto.randomUUID()}`);
    const writeFlags =
      NodeFS.constants.O_CREAT | NodeFS.constants.O_EXCL | NodeFS.constants.O_WRONLY;
    let outHandle: NodeFSP.FileHandle | undefined;
    try {
      outHandle = await NodeFSP.open(temporary, writeFlags, 0o600);
      let totalBytes = 0;
      if (headBytes.length > 0) {
        await writeAll(outHandle, headBytes);
        totalBytes = headBytes.length;
      }
      const chunk = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
      while (true) {
        const { bytesRead } = await sourceHandle.read(chunk, 0, chunk.length, totalBytes);
        if (bytesRead === 0) break;
        totalBytes += bytesRead;
        if (totalBytes > APP_AGENT_FILE_LIMIT) {
          throw new AppRuntimeError({
            code: "too_large",
            message: "The generated image exceeds 50 MB.",
          });
        }
        await writeAll(outHandle, chunk.subarray(0, bytesRead));
      }
      await outHandle.close();
      outHandle = undefined;

      try {
        await NodeFSP.link(temporary, targetPath);
      } catch (cause) {
        if (errorCode(cause) !== "EEXIST" || !NodeFS.existsSync(targetPath)) {
          throw cause;
        }
      }
      return {
        threadAttachmentId: input.threadAttachmentId,
        storedPath: targetPath,
        type,
        size: totalBytes,
      };
    } finally {
      if (outHandle !== undefined) {
        await outHandle.close().catch(() => {});
      }
      await NodeFSP.rm(temporary, { force: true });
    }
  } finally {
    await sourceHandle.close().catch(() => {});
  }
}

export class ThreadGeneratedMedia extends Context.Service<
  ThreadGeneratedMedia,
  {
    readonly attachRuntime: (deps: ThreadGeneratedMediaRuntimeDeps) => Effect.Effect<void>;
    readonly registerGeneratedImage: (
      input: RegisterGeneratedImageInput,
    ) => Effect.Effect<RegisteredGeneratedImage, AppRuntimeError>;
    readonly resolveRegisteredGeneratedImageId: (
      threadId: ThreadId,
      rawPath: string,
    ) => Effect.Effect<string | undefined>;
    readonly resolveMediaPathAttachmentId: (input: {
      readonly threadId: ThreadId;
      readonly path: string;
    }) => Effect.Effect<string | undefined>;
    readonly attachThreadAttachmentToProject: (
      input: AttachThreadAttachmentInput,
    ) => Effect.Effect<BaseAttachmentItem, AppRuntimeError>;
    readonly armPendingWriteback: (
      input: ArmPendingWritebackInput,
    ) => Effect.Effect<BasePendingWritebackResult, ProjectDbError>;
    readonly onImageGenerationStarted: (input: ImageGenerationStartedInput) => Effect.Effect<void>;
    readonly onImageGenerationTerminated: (
      input: ImageGenerationTerminatedInput,
    ) => Effect.Effect<void>;
    readonly onImageGenerationCompleted: (
      input: ImageGenerationCompletedInput,
    ) => Effect.Effect<void>;
    readonly executePendingWriteback: (jobId: string) => Effect.Effect<void>;
    readonly recoverPendingBaseWritebacks: () => Effect.Effect<void>;
    readonly expireResidualArmed: (input: {
      readonly threadId: ThreadId;
      readonly runId: RunId;
    }) => Effect.Effect<void>;
    readonly cancelPendingForThread: (threadId: ThreadId) => Effect.Effect<void>;
    readonly getPendingWriteback: (
      operationId: string,
    ) => Effect.Effect<PendingWritebackRecord | undefined, ProjectDbError>;
  }
>()("bottega/bottega/threadGeneratedMedia") {}

const PENDING_UNSETTLED_STATES = new Set<string>(["armed", "bound", "executing"]);

interface ParsedPendingWritebackOutput {
  readonly status: string;
  readonly jobId: string;
  readonly operationId: string;
}

function extractPendingWritebackOutput(
  value: unknown,
  depth = 0,
): ParsedPendingWritebackOutput | undefined {
  if (depth > 4) return undefined;
  if (typeof value === "string") {
    try {
      return extractPendingWritebackOutput(JSON.parse(value), depth + 1);
    } catch {
      return undefined;
    }
  }
  if (Array.isArray(value)) {
    for (const block of value) {
      const found = extractPendingWritebackOutput(block, depth + 1);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (
    record.isError === true ||
    record.is_error === true ||
    record.error != null ||
    (typeof record._tag === "string" && /(?:Error|Failure)$/.test(record._tag))
  ) {
    return undefined;
  }
  if (
    typeof record.status === "string" &&
    typeof record.jobId === "string" &&
    record.jobId.trim().length > 0 &&
    typeof record.operationId === "string" &&
    record.operationId.trim().length > 0
  ) {
    return {
      status: record.status,
      jobId: record.jobId.trim(),
      operationId: record.operationId.trim(),
    };
  }
  for (const nested of [record.structuredContent, record.content, record.text]) {
    if (nested !== undefined) {
      const found = extractPendingWritebackOutput(nested, depth + 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "interrupted",
  "failed",
  "cancelled",
  "rolled_back",
]);

export const make = Effect.fn("ThreadGeneratedMedia.make")(function* (
  options: ThreadGeneratedMediaOptions = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const serverConfig = yield* ServerConfig.ServerConfig;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const scope = yield* Effect.scope;

  let projectDb = Option.getOrUndefined(yield* Effect.serviceOption(ProjectDb));
  let eventSink = Option.getOrUndefined(yield* Effect.serviceOption(EventSinkV2));
  let idAllocator = Option.getOrUndefined(yield* Effect.serviceOption(IdAllocatorV2));

  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const autoScheduleRetries = options.autoScheduleRetries ?? true;

  const runLock = yield* KeyedLock.make<string>();
  const jobLock = yield* KeyedLock.make<string>();
  const commitLock = yield* KeyedLock.make<string>();
  const runTrackers = new Map<string, RunGenerationTracker>();
  const registeredPathsByThread = new Map<ThreadId, Map<string, string>>();
  const ownerThreadByAttachmentId = new Map<string, ThreadId>();
  const retryFibersByThread = new Map<ThreadId, Set<Fiber.Fiber<void, never>>>();
  const inFlightJobsByThread = new Map<ThreadId, Set<string>>();
  const postCommitRetryByJob = new Map<string, number>();
  const cancelledThreads = new Set<ThreadId>();
  interface PendingArmedReconciliation {
    readonly job: Pick<PendingWritebackRecord, "id" | "threadId" | "runId" | "operationId">;
    readonly settledState: BasePendingWritebackState;
    readonly lastError?: string | null | undefined;
    readonly afterSequence: number;
  }
  const pendingReconciliationByJobId = new Map<string, PendingArmedReconciliation>();
  const pendingReconciliationByThread = new Map<ThreadId, Set<string>>();
  const reconciliationWatcherByThread = new Map<ThreadId, Fiber.Fiber<void, never>>();

  const trackerFor = (threadId: ThreadId, runId: RunId): RunGenerationTracker => {
    const key = runScopeKey(threadId, runId);
    let tracker = runTrackers.get(key);
    if (tracker === undefined) {
      tracker = {
        activeBoundNoReq: new Set(),
        activeBoundWithReq: new Set(),
        activeUnboundCandidates: new Set(),
      };
      runTrackers.set(key, tracker);
    }
    return tracker;
  };

  const cleanupTrackerIfEmpty = (threadId: ThreadId, runId: RunId) => {
    const key = runScopeKey(threadId, runId);
    const tracker = runTrackers.get(key);
    if (
      tracker !== undefined &&
      tracker.activeBoundNoReq.size === 0 &&
      tracker.activeBoundWithReq.size === 0 &&
      tracker.activeUnboundCandidates.size === 0
    ) {
      runTrackers.delete(key);
    }
  };

  const rememberRegisteredPath = (
    threadId: ThreadId,
    sourcePath: string,
    threadAttachmentId: string,
  ) => {
    ownerThreadByAttachmentId.set(threadAttachmentId, threadId);
    let paths = registeredPathsByThread.get(threadId);
    if (paths === undefined) {
      paths = new Map();
      registeredPathsByThread.set(threadId, paths);
    }
    const resolved = NodePath.resolve(sourcePath);
    paths.set(resolved, threadAttachmentId);
    try {
      const real = NodeFS.realpathSync(resolved);
      paths.set(real, threadAttachmentId);
    } catch {
      // Source may be removed later; keep the lexical absolute path mapping.
    }
  };

  const isoNow = () => DateTime.now.pipe(Effect.map(DateTime.formatIso));

  const isThreadDeleted = (threadId: ThreadId) =>
    sql<{ deleted_at: string | null }>`
      SELECT deleted_at
      FROM orchestration_v2_projection_threads
      WHERE thread_id = ${threadId}
      LIMIT 1
    `.pipe(
      Effect.map((rows) => rows[0]?.deleted_at !== null && rows[0]?.deleted_at !== undefined),
      Effect.orElseSucceed(() => false),
    );

  const writeReconciledTurnItem = Effect.fn("ThreadGeneratedMedia.writeReconciledTurnItem")(
    function* (
      item: Extract<OrchestrationV2TurnItem, { readonly type: "dynamic_tool" }>,
      job: Pick<PendingWritebackRecord, "id" | "threadId" | "runId" | "operationId">,
      settledState: BasePendingWritebackState,
      lastError?: string | null,
    ) {
      if (eventSink === undefined || idAllocator === undefined) return;
      const now = yield* DateTime.now;
      const eventId = yield* idAllocator.allocate.event({ threadId: job.threadId });
      const updatedEvent: OrchestrationV2DomainEvent = {
        id: eventId,
        type: "turn-item.updated",
        threadId: job.threadId,
        runId: job.runId,
        occurredAt: now,
        payload: {
          ...item,
          output: {
            status: settledState,
            jobId: job.id,
            operationId: job.operationId,
            ...(lastError ? { lastError } : {}),
          },
          updatedAt: now,
        },
      };
      yield* eventSink.write({ events: [updatedEvent] });
    },
  );

  const clearPendingReconciliation = (jobId: string, threadId: ThreadId) => {
    pendingReconciliationByJobId.delete(jobId);
    const threadSet = pendingReconciliationByThread.get(threadId);
    threadSet?.delete(jobId);
    if (threadSet !== undefined && threadSet.size === 0) {
      pendingReconciliationByThread.delete(threadId);
    }
  };

  const queuePendingReconciliation = (entry: PendingArmedReconciliation) => {
    pendingReconciliationByJobId.set(entry.job.id, entry);
    let threadSet = pendingReconciliationByThread.get(entry.job.threadId);
    if (threadSet === undefined) {
      threadSet = new Set();
      pendingReconciliationByThread.set(entry.job.threadId, threadSet);
    }
    threadSet.add(entry.job.id);
  };

  const watchPendingReconciliationForThread: (
    threadId: ThreadId,
    afterSequence: number,
  ) => Effect.Effect<void> = Effect.fn("ThreadGeneratedMedia.watchPendingReconciliationForThread")(
    function* (threadId: ThreadId, afterSequence: number) {
      const activeSink = eventSink;
      if (
        activeSink === undefined ||
        typeof activeSink.stream !== "function" ||
        cancelledThreads.has(threadId) ||
        reconciliationWatcherByThread.has(threadId)
      ) {
        return;
      }
      let tracked: Fiber.Fiber<void, never> | undefined;
      const fiber = yield* activeSink
        .stream({
          threadId,
          afterSequence,
          eventType: "turn-item.updated",
        })
        .pipe(
          Stream.takeUntilEffect((stored) =>
            Effect.gen(function* () {
              if (stored.event.type === "turn-item.updated") {
                const item = stored.event.payload;
                if (
                  item.type === "dynamic_tool" &&
                  item.status !== "failed" &&
                  resolveT3McpToolId(item.toolName) === BOTTEGA_BASE_TOOLS.updateAttachments
                ) {
                  const parsed = extractPendingWritebackOutput(item.output);
                  if (parsed !== undefined && PENDING_UNSETTLED_STATES.has(parsed.status)) {
                    const pending = pendingReconciliationByJobId.get(parsed.jobId);
                    if (
                      pending !== undefined &&
                      pending.job.threadId === threadId &&
                      pending.job.runId === item.runId &&
                      parsed.operationId === pending.job.operationId
                    ) {
                      const writeOutcome = yield* writeReconciledTurnItem(
                        item,
                        pending.job,
                        pending.settledState,
                        pending.lastError,
                      ).pipe(Effect.result);
                      if (writeOutcome._tag === "Success") {
                        clearPendingReconciliation(pending.job.id, threadId);
                      } else {
                        yield* Effect.logWarning(
                          "bottega.base-writeback-deferred-reconcile-failed",
                          {
                            threadId,
                            operationId: pending.job.operationId,
                            error: writeOutcome.failure,
                          },
                        );
                      }
                    }
                  }
                }
              }
              return (pendingReconciliationByThread.get(threadId)?.size ?? 0) === 0;
            }),
          ),
          Stream.runDrain,
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.void
              : Effect.logWarning("bottega.base-writeback-reconcile-watch-failed", {
                  threadId,
                  cause,
                }),
          ),
          Effect.ensuring(
            Effect.suspend(() => {
              if (
                tracked !== undefined &&
                reconciliationWatcherByThread.get(threadId) === tracked
              ) {
                reconciliationWatcherByThread.delete(threadId);
              }
              const remaining = pendingReconciliationByThread.get(threadId);
              if (
                !cancelledThreads.has(threadId) &&
                remaining !== undefined &&
                remaining.size > 0
              ) {
                let earliestSeq = Number.MAX_SAFE_INTEGER;
                for (const jobId of remaining) {
                  const entry = pendingReconciliationByJobId.get(jobId);
                  if (entry !== undefined && entry.afterSequence < earliestSeq) {
                    earliestSeq = entry.afterSequence;
                  }
                }
                if (earliestSeq < Number.MAX_SAFE_INTEGER) {
                  return watchPendingReconciliationForThread(threadId, earliestSeq);
                }
              }
              return Effect.void;
            }),
          ),
          Effect.forkIn(scope),
        );
      tracked = fiber;
      reconciliationWatcherByThread.set(threadId, fiber);
    },
  );

  const reconcileArmedToolItem = Effect.fn("ThreadGeneratedMedia.reconcileArmedToolItem")(
    function* (
      job: Pick<PendingWritebackRecord, "id" | "threadId" | "runId" | "operationId">,
      settledState: BasePendingWritebackState,
      lastError?: string | null,
    ) {
      if (eventSink === undefined || idAllocator === undefined) return;
      const seqBeforeQuery =
        typeof eventSink.latestSequence === "function"
          ? yield* eventSink.latestSequence({ threadId: job.threadId })
          : undefined;
      const syntheticId = TurnItemId.make(`base-writeback:${job.operationId}`);
      const rows = yield* sql<{ payload_json: string }>`
        SELECT payload_json
        FROM orchestration_v2_projection_turn_items
        WHERE thread_id = ${job.threadId}
          AND run_id = ${job.runId}
          AND type = 'dynamic_tool'
          AND turn_item_id <> ${syntheticId}
          AND payload_json LIKE '%update_attachments%'
          AND payload_json LIKE ${`%${job.id}%`}
      `.pipe(Effect.mapError(toSqlError));
      let resolvedCount = 0;
      for (const row of rows) {
        const decoded = yield* decodeTurnItemJson(row.payload_json).pipe(Effect.result);
        if (decoded._tag === "Failure") continue;
        const item = decoded.success;
        if (item.type !== "dynamic_tool" || item.status === "failed") continue;
        if (resolveT3McpToolId(item.toolName) !== BOTTEGA_BASE_TOOLS.updateAttachments) continue;
        const parsed = extractPendingWritebackOutput(item.output);
        if (
          parsed === undefined ||
          parsed.jobId !== job.id ||
          parsed.operationId !== job.operationId
        ) {
          continue;
        }
        if (parsed.status === settledState) {
          resolvedCount += 1;
          continue;
        }
        if (!PENDING_UNSETTLED_STATES.has(parsed.status)) {
          continue;
        }
        yield* writeReconciledTurnItem(item, job, settledState, lastError);
        resolvedCount += 1;
      }
      if (resolvedCount > 0) {
        clearPendingReconciliation(job.id, job.threadId);
      } else if (
        seqBeforeQuery !== undefined &&
        typeof eventSink.stream === "function" &&
        !cancelledThreads.has(job.threadId)
      ) {
        // Provider ingestion can project the original armed MCP tool result after writeback
        // settlement. Watch this thread's EventSink stream from seqBeforeQuery until it arrives.
        queuePendingReconciliation({
          job,
          settledState,
          lastError,
          afterSequence: seqBeforeQuery,
        });
        yield* watchPendingReconciliationForThread(job.threadId, seqBeforeQuery);
      }
    },
    (effect, job) =>
      effect.pipe(
        Effect.tapError((error) =>
          Effect.logWarning("bottega.base-writeback-reconcile-failed", {
            threadId: job.threadId,
            operationId: job.operationId,
            error,
          }),
        ),
        Effect.mapError(
          () =>
            new ProjectDbError({
              code: "db_error",
              message: "Could not reconcile the armed Base writeback chat item.",
            }),
        ),
      ),
  );

  const reconcileArmedToolItemBestEffort = (
    job: Pick<PendingWritebackRecord, "id" | "threadId" | "runId" | "operationId">,
    settledState: BasePendingWritebackState,
    lastError?: string | null,
  ) => reconcileArmedToolItem(job, settledState, lastError).pipe(Effect.ignore);

  const emitFailureNotice = Effect.fn("ThreadGeneratedMedia.emitFailureNotice")(
    function* (input: {
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly operationId: string;
      readonly tableName: string;
      readonly message: string;
    }) {
      if (eventSink === undefined || idAllocator === undefined) return;
      const now = yield* DateTime.now;
      const itemId = TurnItemId.make(`base-writeback-failed:${input.operationId}`);
      const eventId = yield* idAllocator.allocate.event({ threadId: input.threadId });
      const event: OrchestrationV2DomainEvent = {
        id: eventId,
        type: "turn-item.updated",
        threadId: input.threadId,
        runId: input.runId,
        occurredAt: now,
        payload: {
          type: "system_notice",
          id: itemId,
          threadId: input.threadId,
          runId: input.runId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 0,
          status: "completed",
          level: "warning",
          title: `Could not save generated image to ${input.tableName}`,
          message: input.message,
          startedAt: now,
          completedAt: now,
          updatedAt: now,
        },
      };
      // EventSink normalizes turn-item ordinals atomically via TurnItemPositionStore when moveTurnItemToEnd is set.
      yield* eventSink.write({ events: [event], moveTurnItemToEnd: itemId });
    },
    (effect, { threadId, operationId }) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-notice-failed", {
            threadId,
            operationId,
            error,
          }),
        ),
      ),
  );

  const emitCommittedWritebackItem = Effect.fn("ThreadGeneratedMedia.emitCommittedWritebackItem")(
    function* (input: {
      readonly job: PendingWritebackRecord;
      readonly status: "updated" | "replayed";
      readonly record?: BaseRecordRef | undefined;
      readonly attachments?: ReadonlyArray<BaseAttachmentItem> | undefined;
      readonly attachmentsAtApply?: ReadonlyArray<BaseAttachmentItem> | undefined;
      readonly appliedAt: string;
      readonly projectFileId: string;
    }) {
      if (eventSink === undefined || idAllocator === undefined) return;
      const now = yield* DateTime.now;
      const itemId = TurnItemId.make(`base-writeback:${input.job.operationId}`);
      const eventId = yield* idAllocator.allocate.event({ threadId: input.job.threadId });
      const event: OrchestrationV2DomainEvent = {
        id: eventId,
        type: "turn-item.updated",
        threadId: input.job.threadId,
        runId: input.job.runId,
        occurredAt: now,
        payload: {
          type: "dynamic_tool",
          id: itemId,
          threadId: input.job.threadId,
          runId: input.job.runId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 0,
          status: "completed",
          toolName: BOTTEGA_BASE_TOOLS.updateAttachments,
          title: "Saved to table",
          input: {
            table: input.job.tableName,
            tableId: input.job.tableId,
            column: input.job.columnName,
            operationId: input.job.operationId,
          },
          output: {
            status: input.status,
            ...(input.record === undefined ? {} : { record: input.record }),
            ...(input.attachments === undefined ? {} : { attachments: input.attachments }),
            ...(input.attachmentsAtApply === undefined
              ? {}
              : { attachmentsAtApply: input.attachmentsAtApply }),
            appliedAt: input.appliedAt,
            ...(input.job.threadAttachmentId === null
              ? {}
              : { threadAttachmentId: input.job.threadAttachmentId }),
            projectFileId: input.projectFileId,
          },
          startedAt: now,
          completedAt: now,
          updatedAt: now,
        },
      };
      // EventSink normalizes turn-item ordinals atomically via TurnItemPositionStore when moveTurnItemToEnd is set.
      yield* eventSink.write({ events: [event], moveTurnItemToEnd: itemId });
    },
    (effect, { job }) =>
      effect.pipe(
        Effect.tapError((error) =>
          Effect.logWarning("bottega.base-writeback-event-failed", {
            threadId: job.threadId,
            operationId: job.operationId,
            error,
          }),
        ),
        Effect.mapError(
          () =>
            new ProjectDbError({
              code: "db_error",
              message: "Could not persist the committed Base writeback chat event.",
            }),
        ),
      ),
  );

  const registerGeneratedImage = Effect.fn("ThreadGeneratedMedia.registerGeneratedImage")(
    function* (input: RegisterGeneratedImageInput) {
      const threadAttachmentId = createDeterministicAttachmentId(
        input.threadId,
        `img-gen:${input.sourceItemId}`,
      );
      if (threadAttachmentId === null) {
        return yield* new AppRuntimeError({
          code: "invalid_request",
          message: "Could not derive a thread attachment id for this conversation.",
        });
      }
      const registered = yield* Effect.tryPromise({
        try: () =>
          copyGeneratedImageToAttachmentsDir({
            attachmentsDir: serverConfig.attachmentsDir,
            threadAttachmentId,
            sourcePath: input.sourcePath,
            trustedMimeType: input.trustedMimeType,
          }),
        catch: (cause) =>
          isAppRuntimeError(cause)
            ? cause
            : new AppRuntimeError({
                code: "host_unavailable",
                message: "The generated image could not be saved to thread storage.",
              }),
      });
      rememberRegisteredPath(input.threadId, input.sourcePath, registered.threadAttachmentId);
      return registered;
    },
  );

  const resolveRegisteredGeneratedImageId = Effect.fn(
    "ThreadGeneratedMedia.resolveRegisteredGeneratedImageId",
  )(function (threadId: ThreadId, rawPath: string) {
    return Effect.sync(() => {
      const paths = registeredPathsByThread.get(threadId);
      if (paths === undefined) return undefined;
      const resolved = NodePath.resolve(rawPath);
      const direct = paths.get(resolved);
      if (direct !== undefined) return direct;
      const real = resolveRealPathOrUndefined(resolved);
      return real === undefined ? undefined : paths.get(real);
    });
  });

  const resolveMediaPathAttachmentId = Effect.fn(
    "ThreadGeneratedMedia.resolveMediaPathAttachmentId",
  )(function* (input: { readonly threadId: ThreadId; readonly path: string }) {
    const resolvedRequested = NodePath.resolve(input.path);
    const inMemory = yield* resolveRegisteredGeneratedImageId(input.threadId, input.path);
    if (
      inMemory !== undefined &&
      resolveAttachmentPathById({
        attachmentsDir: serverConfig.attachmentsDir,
        attachmentId: inMemory,
      }) !== null
    ) {
      return inMemory;
    }
    const rows = yield* sql<{
      readonly attachment_id: string | null;
      readonly saved_path: string | null;
    }>`
      WITH RECURSIVE lineage(thread_id, is_self, max_run_ordinal, depth) AS (
        SELECT ${input.threadId}, 1, NULL, 0
        UNION ALL
        SELECT
          json_extract(t.payload_json, '$.forkedFrom.threadId'),
          0,
          r.ordinal,
          lineage.depth + 1
        FROM lineage
        JOIN orchestration_v2_projection_threads AS t
          ON t.thread_id = lineage.thread_id
        JOIN orchestration_v2_projection_runs AS r
          ON r.thread_id = json_extract(t.payload_json, '$.forkedFrom.threadId')
         AND r.run_id = json_extract(t.payload_json, '$.forkedFrom.runId')
        WHERE lineage.depth < 32
          AND json_extract(t.payload_json, '$.forkedFrom.type') = 'run'
          AND json_extract(t.payload_json, '$.forkedFrom.threadId') IS NOT NULL
          AND json_extract(t.payload_json, '$.forkedFrom.runId') IS NOT NULL
          AND json_extract(t.payload_json, '$.lineage.sideChat') IS NOT 1
      )
      SELECT
        json_extract(item.payload_json, '$.output.threadAttachmentId') AS attachment_id,
        json_extract(item.payload_json, '$.output.savedPath') AS saved_path
      FROM lineage
      JOIN orchestration_v2_projection_turn_items AS item
        ON item.thread_id = lineage.thread_id
      WHERE item.type = 'dynamic_tool'
        AND json_extract(item.payload_json, '$.toolName') = 'image_gen.imagegen'
        AND item.payload_json LIKE '%threadAttachmentId%'
        AND (
          lineage.is_self = 1
          OR (
            lineage.max_run_ordinal IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM orchestration_v2_projection_runs AS r
              WHERE r.thread_id = lineage.thread_id
                AND r.run_id = item.run_id
                AND r.ordinal <= lineage.max_run_ordinal
            )
          )
        )
      ORDER BY lineage.depth ASC, item.updated_at DESC
    `.pipe(
      Effect.orElseSucceed(
        () =>
          [] as ReadonlyArray<{
            readonly attachment_id: string | null;
            readonly saved_path: string | null;
          }>,
      ),
    );
    for (const row of rows) {
      if (
        typeof row.attachment_id !== "string" ||
        typeof row.saved_path !== "string" ||
        !row.attachment_id.trim() ||
        !row.saved_path.trim()
      ) {
        continue;
      }
      if (row.saved_path !== input.path && NodePath.resolve(row.saved_path) !== resolvedRequested) {
        continue;
      }
      if (
        resolveAttachmentPathById({
          attachmentsDir: serverConfig.attachmentsDir,
          attachmentId: row.attachment_id,
        }) !== null
      ) {
        return row.attachment_id;
      }
    }
    return undefined;
  });

  const attachThreadAttachmentToProject = Effect.fn(
    "ThreadGeneratedMedia.attachThreadAttachmentToProject",
  )(function* (input: AttachThreadAttachmentInput) {
    const trimmedId = input.threadAttachmentId.trim();
    const normalizedId = normalizeAttachmentRelativePath(trimmedId);
    if (
      !normalizedId ||
      normalizedId !== trimmedId ||
      normalizedId.includes("/") ||
      normalizedId.includes(".") ||
      trimmedId.includes("\0")
    ) {
      return yield* new AppRuntimeError({
        code: "invalid_request",
        message: "The threadAttachmentId is invalid.",
      });
    }
    const idSegment = parseThreadSegmentFromAttachmentId(trimmedId);
    const callerSegment = toSafeThreadAttachmentSegment(input.threadId);
    if (
      !idSegment ||
      !callerSegment ||
      idSegment === PENDING_ATTACHMENT_THREAD_SEGMENT ||
      idSegment !== callerSegment
    ) {
      return yield* new AppRuntimeError({
        code: "invalid_request",
        message: "The thread attachment does not belong to this conversation.",
      });
    }
    const knownOwner = ownerThreadByAttachmentId.get(trimmedId);
    if (knownOwner !== undefined && knownOwner !== input.threadId) {
      return yield* new AppRuntimeError({
        code: "invalid_request",
        message: "The thread attachment does not belong to this conversation.",
      });
    }
    let verifiedOwner = knownOwner === input.threadId;
    if (!verifiedOwner) {
      const ownedByProjectionOrJob = yield* sql<{ found: number }>`
        SELECT 1 AS found
        WHERE EXISTS (
          SELECT 1
          FROM orchestration_v2_projection_turn_items
          WHERE thread_id = ${input.threadId}
            AND type = 'dynamic_tool'
            AND json_extract(payload_json, '$.toolName') = 'image_gen.imagegen'
            AND json_extract(payload_json, '$.output.threadAttachmentId') = ${trimmedId}
        )
        OR EXISTS (
          SELECT 1
          FROM bottega_base_pending_writebacks
          WHERE thread_id = ${input.threadId}
            AND thread_attachment_id = ${trimmedId}
        )
        LIMIT 1
      `.pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("bottega.thread-attachment-ownership-check-failed", {
            threadId: input.threadId,
            cause,
          }),
        ),
        Effect.mapError(
          () =>
            new AppRuntimeError({
              code: "host_unavailable",
              message: "Could not verify thread attachment ownership.",
            }),
        ),
      );
      verifiedOwner = ownedByProjectionOrJob.length > 0;
    }
    if (!verifiedOwner) {
      return yield* new AppRuntimeError({
        code: "invalid_request",
        message: "The thread attachment is not a generated image owned by this conversation.",
      });
    }

    let explicitName: string | undefined;
    if (input.name !== undefined) {
      const trimmed = input.name.trim();
      if (input.name.includes("\0") || trimmed.length === 0 || trimmed.length > 255) {
        return yield* new AppRuntimeError({
          code: "invalid_request",
          message: "The attachment name must be 1 to 255 characters.",
        });
      }
      explicitName = trimmed;
    }

    const storedPath = resolveAttachmentPathById({
      attachmentsDir: serverConfig.attachmentsDir,
      attachmentId: trimmedId,
    });
    if (storedPath === null) {
      return yield* new AppRuntimeError({
        code: "invalid_request",
        message: "The thread attachment was not found.",
      });
    }

    const project = yield* projects.get(input.projectId).pipe(
      Effect.tapError((cause) =>
        Effect.logWarning("bottega.thread-attachment-project-load-failed", {
          projectId: input.projectId,
          cause,
        }),
      ),
      Effect.mapError(
        () =>
          new AppRuntimeError({
            code: "host_unavailable",
            message: "Could not load the target project.",
          }),
      ),
    );
    if (Option.isNone(project)) {
      return yield* new AppRuntimeError({
        code: "invalid_request",
        message: "Project not found.",
      });
    }

    const ingested = yield* Effect.tryPromise({
      try: async () => {
        await ensureProjectFolder(project.value);
        return putAttachmentFromVerifiedFile(project.value.workspaceRoot, {
          projectId: input.projectId,
          sourcePath: storedPath,
          maxBytes: APP_AGENT_FILE_LIMIT,
        });
      },
      catch: (cause) =>
        isAppRuntimeError(cause)
          ? cause
          : new AppRuntimeError({
              code: "host_unavailable",
              message: "The thread attachment could not be imported into the project.",
            }),
    });

    return {
      id: ingested.id,
      name: explicitName ?? defaultGeneratedImageName(trimmedId, ingested.type),
      type: ingested.type,
      size: ingested.size,
    } satisfies BaseAttachmentItem;
  });

  const armPendingWriteback = Effect.fn("ThreadGeneratedMedia.armPendingWriteback")(function* (
    input: ArmPendingWritebackInput,
  ) {
    if (cancelledThreads.has(input.threadId) || (yield* isThreadDeleted(input.threadId))) {
      return yield* new ProjectDbError({
        code: "invalid_request",
        message: "Cannot arm a Base writeback for a deleted conversation.",
      });
    }
    const operationId = input.operationId.trim();
    if (!operationId || operationId.length > 128) {
      return yield* new ProjectDbError({
        code: "invalid_request",
        message: "Provide a valid operationId (1 to 128 characters).",
      });
    }
    if (input.key.length === 0) {
      return yield* new ProjectDbError({
        code: "invalid_request",
        message: "The key must include at least one primary key column.",
      });
    }
    const seenKeyCols = new Set<string>();
    const canonicalKeyForHash: Array<readonly [string, string, string | number]> = [];
    for (const entry of input.key) {
      const colKey = entry.column.trim().toLowerCase();
      if (!colKey || seenKeyCols.has(colKey)) {
        return yield* new ProjectDbError({
          code: "invalid_request",
          message: "Duplicate or blank primary key column in key.",
        });
      }
      seenKeyCols.add(colKey);
      canonicalKeyForHash.push([colKey, entry.storage, entry.value]);
    }
    canonicalKeyForHash.sort((left, right) =>
      left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0,
    );

    const position = input.position ?? "append";
    const displayName = input.onGeneratedImage.name?.trim();
    if (displayName !== undefined && (displayName.includes("\0") || displayName.length === 0)) {
      return yield* new ProjectDbError({
        code: "invalid_request",
        message: "The attachment name must be 1 to 255 characters.",
      });
    }
    const requestId = input.onGeneratedImage.requestId?.trim();
    if (requestId !== undefined && requestId.length === 0) {
      return yield* new ProjectDbError({
        code: "invalid_request",
        message: "requestId must be non-empty when provided.",
      });
    }

    const rowKeyJson = encodeRowKeyJson(input.key);
    const requestHash = sha256(
      encodeUnknownJson({
        projectId: input.projectId,
        threadId: input.threadId,
        runId: input.runId,
        table: input.table.trim().toLowerCase(),
        tableId: input.tableId,
        key: canonicalKeyForHash,
        recordRevision: input.recordRevision,
        column: input.column.trim().toLowerCase(),
        position,
        displayName: displayName ?? null,
        requestId: requestId ?? null,
      }),
    );

    return yield* runLock.withLock(
      runScopeKey(input.threadId, input.runId),
      Effect.gen(function* () {
        const existingRows = yield* sql<PendingWritebackSqlRow>`
          SELECT *
          FROM bottega_base_pending_writebacks
          WHERE operation_id = ${operationId}
          LIMIT 1
        `.pipe(Effect.mapError(toSqlError));

        const existing = existingRows[0];
        if (existing !== undefined) {
          if (existing.request_hash !== requestHash) {
            return yield* new ProjectDbError({
              code: "conflict",
              message: `operationId "${operationId}" was already used for a different pending attachment writeback.`,
            });
          }
          return {
            status: existing.state as BasePendingWritebackState,
            jobId: existing.id,
            operationId: existing.operation_id,
            ...(existing.request_id === null ? {} : { requestId: existing.request_id }),
            ...(existing.last_error === null ? {} : { lastError: existing.last_error }),
            replayed: true,
          } satisfies BasePendingWritebackResult;
        }

        const tracker = runTrackers.get(runScopeKey(input.threadId, input.runId));
        if (requestId === undefined) {
          if (tracker !== undefined && tracker.activeUnboundCandidates.size > 0) {
            return yield* new ProjectDbError({
              code: "conflict",
              message:
                "An unarmed candidate image is currently generating in this turn; wait for it to finish, pass a requestId, or attach by threadAttachmentId after generation.",
            });
          }
          const existingUnbound = yield* sql<{ id: string }>`
            SELECT id
            FROM bottega_base_pending_writebacks
            WHERE thread_id = ${input.threadId}
              AND run_id = ${input.runId}
              AND state = 'armed'
              AND request_id IS NULL
              AND source_item_id IS NULL
            LIMIT 1
          `.pipe(Effect.mapError(toSqlError));
          if (existingUnbound.length > 0) {
            return yield* new ProjectDbError({
              code: "conflict",
              message:
                "Another unbound generated-image writeback is already armed in this turn; start that image generation first or attach by threadAttachmentId after generation.",
            });
          }
        } else {
          const existingReq = yield* sql<{ id: string }>`
            SELECT id
            FROM bottega_base_pending_writebacks
            WHERE thread_id = ${input.threadId}
              AND run_id = ${input.runId}
              AND request_id = ${requestId}
            LIMIT 1
          `.pipe(Effect.mapError(toSqlError));
          if (existingReq.length > 0) {
            return yield* new ProjectDbError({
              code: "conflict",
              message: `requestId "${requestId}" is already registered in this turn.`,
            });
          }
        }

        const jobId = NodeCrypto.randomUUID();
        const now = yield* isoNow();
        yield* sql`
          INSERT INTO bottega_base_pending_writebacks (
            id, thread_id, run_id, project_id, table_name, table_id,
            row_key_json, record_revision, column_name, position,
            operation_id, request_hash, display_name, request_id,
            state, retry_count, created_at, updated_at
          ) VALUES (
            ${jobId}, ${input.threadId}, ${input.runId}, ${input.projectId},
            ${input.table}, ${input.tableId}, ${rowKeyJson}, ${input.recordRevision},
            ${input.column}, ${position}, ${operationId}, ${requestHash},
            ${displayName ?? null}, ${requestId ?? null}, 'armed', 0, ${now}, ${now}
          )
        `.pipe(
          Effect.catch((cause) => {
            if (isUniqueConstraintError(cause)) {
              return Effect.fail(
                new ProjectDbError({
                  code: "conflict",
                  message:
                    "Another unbound generated-image writeback or matching requestId/operationId is already armed in this turn.",
                }),
              );
            }
            return Effect.fail(toSqlError(cause));
          }),
        );

        return {
          status: "armed" as const,
          jobId,
          operationId,
          ...(requestId === undefined ? {} : { requestId }),
        } satisfies BasePendingWritebackResult;
      }),
    );
  });

  const markJobFailed = Effect.fn("ThreadGeneratedMedia.markJobFailed")(function* (
    job: PendingWritebackRecord,
    message: string,
    expectedState: "armed" | "bound" | "executing",
    retryCount?: number,
  ) {
    const now = yield* isoNow();
    if (retryCount !== undefined) {
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'failed',
            retry_count = ${retryCount},
            last_error = ${message},
            updated_at = ${now}
        WHERE id = ${job.id} AND state = ${expectedState}
      `.pipe(Effect.mapError(toSqlError));
    } else {
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'failed',
            last_error = ${message},
            updated_at = ${now}
        WHERE id = ${job.id} AND state = ${expectedState}
      `.pipe(Effect.mapError(toSqlError));
    }
    yield* reconcileArmedToolItemBestEffort(job, "failed", message);
    yield* emitFailureNotice({
      threadId: job.threadId,
      runId: job.runId,
      operationId: job.operationId,
      tableName: job.tableName,
      message,
    });
  });

  const scheduleRetry = (threadId: ThreadId, jobId: string, retryCount: number) =>
    Effect.suspend(() => {
      if (!autoScheduleRetries) return Effect.void;
      const delayMs = retryBaseDelayMs * 2 ** Math.max(0, retryCount - 1);
      return Effect.gen(function* () {
        let tracked: Fiber.Fiber<void, never> | undefined;
        const fiber = yield* Effect.sleep(Duration.millis(delayMs)).pipe(
          Effect.andThen(executePendingWriteback(jobId)),
          Effect.ensuring(
            Effect.sync(() => {
              if (tracked === undefined) return;
              const fibers = retryFibersByThread.get(threadId);
              fibers?.delete(tracked);
              if (fibers !== undefined && fibers.size === 0) {
                retryFibersByThread.delete(threadId);
              }
            }),
          ),
          Effect.forkIn(scope),
        );
        tracked = fiber;
        let fibers = retryFibersByThread.get(threadId);
        if (fibers === undefined) {
          fibers = new Set();
          retryFibersByThread.set(threadId, fibers);
        }
        fibers.add(fiber);
      });
    });

  const recordTransientFailure = Effect.fn("ThreadGeneratedMedia.recordTransientFailure")(
    function* (job: PendingWritebackRecord, message: string) {
      const nextRetry = job.retryCount + 1;
      if (nextRetry > maxRetries) {
        yield* markJobFailed(job, message, "executing", nextRetry);
        return;
      }
      const now = yield* isoNow();
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET retry_count = ${nextRetry},
            last_error = ${message},
            updated_at = ${now}
        WHERE id = ${job.id} AND state = 'executing'
      `.pipe(Effect.mapError(toSqlError));
      yield* scheduleRetry(job.threadId, job.id, nextRetry);
    },
  );

  const recordPostCommitEventFailure = Effect.fn(
    "ThreadGeneratedMedia.recordPostCommitEventFailure",
  )(function* (job: PendingWritebackRecord, message: string) {
    // Once ProjectDb.updateAttachments commits, NEVER transition the row to 'failed' and NEVER
    // consume pre-commit retry_count: keep state = 'executing' with committed_at persisted so
    // delivery retries or startup recovery complete chat event delivery cleanly.
    const nextPostCommitRetry = (postCommitRetryByJob.get(job.id) ?? 0) + 1;
    postCommitRetryByJob.set(job.id, nextPostCommitRetry);
    const now = yield* isoNow();
    yield* sql`
      UPDATE bottega_base_pending_writebacks
      SET last_error = ${message},
          updated_at = ${now}
      WHERE id = ${job.id} AND state = 'executing'
    `.pipe(Effect.mapError(toSqlError));
    if (nextPostCommitRetry <= maxRetries) {
      yield* scheduleRetry(job.threadId, job.id, nextPostCommitRetry);
    } else {
      yield* Effect.logWarning("bottega.base-writeback-post-commit-event-deferred", {
        jobId: job.id,
        threadId: job.threadId,
        operationId: job.operationId,
        postCommitRetries: nextPostCommitRetry,
        message,
      });
    }
  });

  const abortIfInactive = Effect.fn("ThreadGeneratedMedia.abortIfInactive")(function* (
    jobId: string,
    threadId: ThreadId,
  ) {
    if (cancelledThreads.has(threadId) || (yield* isThreadDeleted(threadId))) {
      const now = yield* isoNow();
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'completed',
            last_error = NULL,
            updated_at = ${now}
        WHERE id = ${jobId}
          AND state = 'executing'
          AND committed_at IS NOT NULL
      `.pipe(Effect.mapError(toSqlError));
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'cancelled',
            last_error = COALESCE(last_error, 'Thread deleted.'),
            updated_at = ${now}
        WHERE id = ${jobId}
          AND state = 'executing'
          AND committed_at IS NULL
      `.pipe(Effect.mapError(toSqlError));
      postCommitRetryByJob.delete(jobId);
      return true;
    }
    const rows = yield* sql<{ state: BasePendingWritebackState }>`
      SELECT state
      FROM bottega_base_pending_writebacks
      WHERE id = ${jobId}
      LIMIT 1
    `.pipe(Effect.mapError(toSqlError));
    if (rows[0]?.state !== "executing") {
      postCommitRetryByJob.delete(jobId);
      return true;
    }
    return false;
  });

  const executePendingWriteback: (jobId: string) => Effect.Effect<void> = Effect.fn(
    "ThreadGeneratedMedia.executePendingWriteback",
  )(
    function* (jobId: string) {
      yield* jobLock.withLock(
        jobId,
        Effect.gen(function* () {
          const rows = yield* sql<PendingWritebackSqlRow>`
            SELECT *
            FROM bottega_base_pending_writebacks
            WHERE id = ${jobId}
            LIMIT 1
          `.pipe(Effect.mapError(toSqlError));
          const row = rows[0];
          if (row === undefined || row.state !== "executing") return;
          let job = toRecord(row);

          yield* Effect.acquireUseRelease(
            Effect.sync(() => {
              let active = inFlightJobsByThread.get(job.threadId);
              if (active === undefined) {
                active = new Set();
                inFlightJobsByThread.set(job.threadId, active);
              }
              active.add(job.id);
            }),
            () =>
              Effect.gen(function* () {
                if (yield* abortIfInactive(job.id, job.threadId)) return;

                const activeDb = projectDb;
                if (activeDb === undefined) {
                  yield* Effect.logWarning("bottega.base-writeback-runtime-not-ready", { jobId });
                  return;
                }

                const decodedKey = yield* decodeRowKeyJson(job.rowKeyJson).pipe(Effect.result);
                if (decodedKey._tag === "Failure") {
                  yield* markJobFailed(job, "Stored row key is invalid.", "executing");
                  return;
                }
                const key = decodedKey.success;

                // Window 1: project_file_id IS NULL -> verify target read-only BEFORE copying any byte into .bottega/files/.
                if (job.projectFileId === null) {
                  if (job.threadAttachmentId === null) {
                    yield* markJobFailed(
                      job,
                      "Generated thread attachment id is missing for this writeback.",
                      "executing",
                    );
                    return;
                  }

                  const verification = yield* activeDb
                    .verifyAttachmentTarget({
                      projectId: job.projectId,
                      table: job.tableName,
                      tableId: job.tableId,
                      key,
                      recordRevision: job.recordRevision,
                      column: job.columnName,
                    })
                    .pipe(Effect.result);

                  if (verification._tag === "Failure") {
                    const error = verification.failure;
                    if (error.code === "db_error") {
                      yield* recordTransientFailure(job, error.message);
                      return;
                    }
                    yield* markJobFailed(job, error.message, "executing");
                    return;
                  }
                  if (!verification.success.ok) {
                    yield* markJobFailed(job, verification.success.message, "executing");
                    return;
                  }

                  const storedPath = resolveAttachmentPathById({
                    attachmentsDir: serverConfig.attachmentsDir,
                    attachmentId: job.threadAttachmentId,
                  });
                  if (storedPath === null) {
                    yield* markJobFailed(
                      job,
                      "Generated thread attachment is no longer available on disk.",
                      "executing",
                    );
                    return;
                  }

                  const projectOption = yield* projects.get(job.projectId).pipe(Effect.result);
                  if (projectOption._tag === "Failure") {
                    yield* recordTransientFailure(job, "Could not load project metadata.");
                    return;
                  }
                  const maybeProject = projectOption.success;
                  if (Option.isNone(maybeProject)) {
                    yield* markJobFailed(job, "Project not found.", "executing");
                    return;
                  }
                  const targetProject = maybeProject.value;

                  if (yield* abortIfInactive(job.id, job.threadId)) return;

                  const ingestedOutcome = yield* Effect.tryPromise({
                    try: async () => {
                      await ensureProjectFolder(targetProject);
                      return putAttachmentFromVerifiedFile(targetProject.workspaceRoot, {
                        projectId: job.projectId,
                        sourcePath: storedPath,
                        maxBytes: APP_AGENT_FILE_LIMIT,
                      });
                    },
                    catch: (cause) => {
                      if (isAppRuntimeError(cause)) return cause;
                      const code = errorCode(cause);
                      if (code !== undefined && INVALID_SOURCE_ERRNOS.has(code)) {
                        return new AppRuntimeError({
                          code: "invalid_request",
                          message: "Generated thread attachment could not be read from disk.",
                        });
                      }
                      return new AppRuntimeError({
                        code: "host_unavailable",
                        message:
                          cause instanceof Error
                            ? cause.message
                            : "Could not copy generated image into project storage.",
                      });
                    },
                  }).pipe(Effect.result);

                  if (ingestedOutcome._tag === "Failure") {
                    const failure = ingestedOutcome.failure;
                    if (failure.code === "invalid_request" || failure.code === "too_large") {
                      yield* markJobFailed(job, failure.message, "executing");
                      return;
                    }
                    yield* recordTransientFailure(job, failure.message);
                    return;
                  }

                  const ingested = ingestedOutcome.success;
                  const resolvedDisplayName =
                    job.displayName?.trim() ||
                    defaultGeneratedImageName(job.threadAttachmentId, ingested.type);
                  const now = yield* isoNow();
                  yield* sql`
                    UPDATE bottega_base_pending_writebacks
                    SET project_file_id = ${ingested.id},
                        project_file_type = ${ingested.type},
                        project_file_size = ${ingested.size},
                        display_name = COALESCE(display_name, ${resolvedDisplayName}),
                        updated_at = ${now}
                    WHERE id = ${job.id} AND state = 'executing'
                  `.pipe(Effect.mapError(toSqlError));

                  job = {
                    ...job,
                    projectFileId: ingested.id,
                    projectFileType: ingested.type,
                    projectFileSize: ingested.size,
                    displayName: job.displayName ?? resolvedDisplayName,
                    updatedAt: now,
                  };

                  if (options.onAfterProjectFilePersisted !== undefined) {
                    yield* options.onAfterProjectFilePersisted(job.id);
                  }
                }

                // Window 2 & Window 3: serialize the commit decision against cancelPendingForThread
                // so cancellation can never record 'cancelled' while an in-flight Base commit succeeds.
                const projectFileId = job.projectFileId;
                const projectFileType = job.projectFileType ?? "application/octet-stream";
                const projectFileSize = job.projectFileSize ?? 0;
                if (projectFileId === null) {
                  yield* markJobFailed(job, "Missing persisted project file id.", "executing");
                  return;
                }
                const displayName =
                  job.displayName?.trim() ||
                  defaultGeneratedImageName(job.threadAttachmentId ?? job.id, projectFileType);
                if (job.displayName === null) {
                  const now = yield* isoNow();
                  yield* sql`
                    UPDATE bottega_base_pending_writebacks
                    SET display_name = ${displayName}, updated_at = ${now}
                    WHERE id = ${job.id} AND state = 'executing'
                  `.pipe(Effect.mapError(toSqlError));
                }

                const commitStep = yield* commitLock.withLock(
                  job.id,
                  Effect.gen(function* () {
                    if (yield* abortIfInactive(job.id, job.threadId)) {
                      return { _tag: "aborted" as const };
                    }
                    const updateOutcome = yield* activeDb
                      .updateAttachments({
                        projectId: job.projectId,
                        table: job.tableName,
                        tableId: job.tableId,
                        key,
                        recordRevision: job.recordRevision,
                        column: job.columnName,
                        add: [
                          {
                            id: projectFileId,
                            name: displayName,
                            type: projectFileType,
                            size: projectFileSize,
                          },
                        ],
                        position: job.position,
                        operationId: job.operationId,
                        source: "agent",
                      })
                      .pipe(Effect.result);

                    if (updateOutcome._tag === "Failure") {
                      if (
                        job.committedAt === null &&
                        (cancelledThreads.has(job.threadId) ||
                          (yield* isThreadDeleted(job.threadId)))
                      ) {
                        const cancelNow = yield* isoNow();
                        yield* sql`
                          UPDATE bottega_base_pending_writebacks
                          SET state = 'cancelled',
                              last_error = COALESCE(last_error, 'Thread deleted.'),
                              updated_at = ${cancelNow}
                          WHERE id = ${job.id}
                            AND state = 'executing'
                            AND committed_at IS NULL
                        `.pipe(Effect.mapError(toSqlError));
                        postCommitRetryByJob.delete(job.id);
                        return { _tag: "aborted" as const };
                      }
                      return { _tag: "failed" as const, error: updateOutcome.failure };
                    }

                    const committed = updateOutcome.success;
                    const commitNow = yield* isoNow();
                    const threadCancelled =
                      cancelledThreads.has(job.threadId) || (yield* isThreadDeleted(job.threadId));
                    if (threadCancelled) {
                      // Base already committed before cancellation could take effect: record
                      // truthful 'completed' state and skip chat event delivery to deleted thread.
                      yield* sql`
                        UPDATE bottega_base_pending_writebacks
                        SET committed_at = COALESCE(committed_at, ${committed.appliedAt}),
                            state = 'completed',
                            last_error = NULL,
                            updated_at = ${commitNow}
                        WHERE id = ${job.id} AND state = 'executing'
                      `.pipe(Effect.mapError(toSqlError));
                      postCommitRetryByJob.delete(job.id);
                      return { _tag: "aborted" as const };
                    }

                    yield* sql`
                      UPDATE bottega_base_pending_writebacks
                      SET committed_at = COALESCE(committed_at, ${committed.appliedAt}),
                          updated_at = ${commitNow}
                      WHERE id = ${job.id} AND state = 'executing'
                    `.pipe(Effect.mapError(toSqlError));
                    return { _tag: "committed" as const, committed };
                  }),
                );

                if (commitStep._tag === "aborted") {
                  return;
                }
                if (commitStep._tag === "failed") {
                  const error = commitStep.error;
                  if (job.committedAt !== null) {
                    // Base already committed earlier; keep post-commit delivery recoverable across
                    // transient replay DB errors without ever transitioning to 'failed'.
                    yield* recordPostCommitEventFailure(job, error.message);
                    return;
                  }
                  if (error.code === "db_error") {
                    yield* recordTransientFailure(job, error.message);
                    return;
                  }
                  // Terminal error (row_not_found, row_identity_uncertain, field_type_changed, conflict, invalid_request):
                  // keep project_file_id intact on disk and pending row; never recreate deleted row.
                  yield* markJobFailed(job, error.message, "executing");
                  return;
                }

                const committed = commitStep.committed;
                job = { ...job, committedAt: job.committedAt ?? committed.appliedAt };

                if (yield* abortIfInactive(job.id, job.threadId)) return;

                // On replay (Window 3 recovery), verify the target read-only before emitting a record link so we never link a deleted row.
                let verifiedRecord = committed.record;
                if (verifiedRecord === undefined && committed.status === "replayed") {
                  const verifyAfterReplay = yield* activeDb
                    .verifyAttachmentTarget({
                      projectId: job.projectId,
                      table: job.tableName,
                      tableId: job.tableId,
                      key,
                      recordRevision: job.recordRevision,
                      column: job.columnName,
                    })
                    .pipe(Effect.result);
                  if (
                    verifyAfterReplay._tag === "Failure" &&
                    verifyAfterReplay.failure.code === "db_error"
                  ) {
                    yield* recordPostCommitEventFailure(job, verifyAfterReplay.failure.message);
                    return;
                  }
                  if (verifyAfterReplay._tag === "Success" && verifyAfterReplay.success.ok) {
                    verifiedRecord = verifyAfterReplay.success.record;
                  }
                }

                // Persist the deterministic chat event AND reconcile the original armed item BEFORE
                // marking the job completed; sustained EventSink outages leave state = 'executing'
                // (never 'failed') so restart recovery finishes delivery.
                const eventOutcome = yield* emitCommittedWritebackItem({
                  job,
                  status: committed.status,
                  record: verifiedRecord,
                  attachments: committed.attachments,
                  attachmentsAtApply: committed.attachmentsAtApply,
                  appliedAt: committed.appliedAt,
                  projectFileId,
                }).pipe(Effect.result);
                if (eventOutcome._tag === "Failure") {
                  yield* recordPostCommitEventFailure(job, eventOutcome.failure.message);
                  return;
                }

                const reconcileOutcome = yield* reconcileArmedToolItem(job, "completed").pipe(
                  Effect.result,
                );
                if (reconcileOutcome._tag === "Failure") {
                  yield* recordPostCommitEventFailure(job, reconcileOutcome.failure.message);
                  return;
                }

                postCommitRetryByJob.delete(job.id);
                const now = yield* isoNow();
                yield* sql`
                  UPDATE bottega_base_pending_writebacks
                  SET state = 'completed',
                      last_error = NULL,
                      updated_at = ${now}
                  WHERE id = ${job.id} AND state = 'executing'
                `.pipe(Effect.mapError(toSqlError));
              }),
            () =>
              Effect.sync(() => {
                const active = inFlightJobsByThread.get(job.threadId);
                active?.delete(job.id);
                if (active !== undefined && active.size === 0) {
                  inFlightJobsByThread.delete(job.threadId);
                }
              }),
          );
        }),
      );
    },
    (effect, jobId) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-execute-failed", { jobId, error }),
        ),
      ),
  );

  const onImageGenerationStarted = Effect.fn("ThreadGeneratedMedia.onImageGenerationStarted")(
    function* (input: ImageGenerationStartedInput) {
      yield* runLock.withLock(
        runScopeKey(input.threadId, input.runId),
        Effect.gen(function* () {
          if (cancelledThreads.has(input.threadId) || (yield* isThreadDeleted(input.threadId))) {
            return;
          }
          const tracker = trackerFor(input.threadId, input.runId);
          const now = yield* isoNow();
          const trimmedReqId = input.requestId?.trim();

          if (trimmedReqId) {
            const candidates = yield* sql<PendingWritebackSqlRow>`
              SELECT *
              FROM bottega_base_pending_writebacks
              WHERE thread_id = ${input.threadId}
                AND run_id = ${input.runId}
                AND request_id = ${trimmedReqId}
                AND state = 'armed'
                AND source_item_id IS NULL
              LIMIT 1
            `.pipe(Effect.mapError(toSqlError));
            const match = candidates[0];
            if (match === undefined) {
              tracker.activeUnboundCandidates.add(input.sourceItemId);
              return;
            }
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'bound',
                  source_item_id = ${input.sourceItemId},
                  updated_at = ${now}
              WHERE id = ${match.id}
                AND state = 'armed'
                AND source_item_id IS NULL
            `.pipe(Effect.mapError(toSqlError));
            tracker.activeBoundWithReq.add(input.sourceItemId);
            return;
          }

          const keyedArmedRows = yield* sql<{ id: string }>`
            SELECT id
            FROM bottega_base_pending_writebacks
            WHERE thread_id = ${input.threadId}
              AND run_id = ${input.runId}
              AND state = 'armed'
              AND request_id IS NOT NULL
              AND source_item_id IS NULL
            LIMIT 1
          `.pipe(Effect.mapError(toSqlError));

          const unboundRows = yield* sql<PendingWritebackSqlRow>`
            SELECT *
            FROM bottega_base_pending_writebacks
            WHERE thread_id = ${input.threadId}
              AND run_id = ${input.runId}
              AND state = 'armed'
              AND request_id IS NULL
              AND source_item_id IS NULL
            LIMIT 1
          `.pipe(Effect.mapError(toSqlError));
          const unbound = unboundRows[0];

          if (unbound !== undefined) {
            if (
              input.attribution !== "exclusive_serial" ||
              tracker.activeUnboundCandidates.size > 0 ||
              keyedArmedRows.length > 0
            ) {
              const reason =
                "Ambiguous image generation attribution without confirmed exclusive serial execution; preserved as thread attachment for explicit attach.";
              yield* markJobFailed(toRecord(unbound), reason, "armed");
              tracker.activeUnboundCandidates.add(input.sourceItemId);
              return;
            }
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'bound',
                  source_item_id = ${input.sourceItemId},
                  updated_at = ${now}
              WHERE id = ${unbound.id}
                AND state = 'armed'
                AND request_id IS NULL
                AND source_item_id IS NULL
            `.pipe(Effect.mapError(toSqlError));
            tracker.activeBoundNoReq.add(input.sourceItemId);
            return;
          }

          // No unbound armed job exists -> candidate image started.
          tracker.activeUnboundCandidates.add(input.sourceItemId);
          // If another no-requestId bound job is still in-flight concurrently, attribution across
          // parallel unarmed + armed images is ambiguous: fail the in-flight no-requestId bound jobs
          // instead of guessing which image belongs in Base.
          if (tracker.activeBoundNoReq.size > 0) {
            const inFlightItemIds = [...tracker.activeBoundNoReq];
            tracker.activeBoundNoReq.clear();
            const reason =
              "Ambiguous concurrent image generation without requestId; preserved as thread attachment for explicit attach.";
            for (const boundItemId of inFlightItemIds) {
              const boundRows = yield* sql<PendingWritebackSqlRow>`
                SELECT *
                FROM bottega_base_pending_writebacks
                WHERE thread_id = ${input.threadId}
                  AND run_id = ${input.runId}
                  AND source_item_id = ${boundItemId}
                  AND state = 'bound'
                  AND request_id IS NULL
                LIMIT 1
              `.pipe(Effect.mapError(toSqlError));
              const bound = boundRows[0];
              if (bound !== undefined) {
                yield* markJobFailed(toRecord(bound), reason, "bound");
              }
            }
          }
        }),
      );
    },
    (effect, { threadId, runId, sourceItemId }) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-start-failed", {
            threadId,
            runId,
            sourceItemId,
            error,
          }),
        ),
      ),
  );

  const onImageGenerationTerminated = Effect.fn("ThreadGeneratedMedia.onImageGenerationTerminated")(
    function* (input: ImageGenerationTerminatedInput) {
      yield* runLock.withLock(
        runScopeKey(input.threadId, input.runId),
        Effect.gen(function* () {
          const tracker = runTrackers.get(runScopeKey(input.threadId, input.runId));
          tracker?.activeBoundNoReq.delete(input.sourceItemId);
          tracker?.activeBoundWithReq.delete(input.sourceItemId);
          tracker?.activeUnboundCandidates.delete(input.sourceItemId);
          cleanupTrackerIfEmpty(input.threadId, input.runId);

          const rows = yield* sql<PendingWritebackSqlRow>`
            SELECT *
            FROM bottega_base_pending_writebacks
            WHERE thread_id = ${input.threadId}
              AND run_id = ${input.runId}
              AND source_item_id = ${input.sourceItemId}
              AND state = 'bound'
            LIMIT 1
          `.pipe(Effect.mapError(toSqlError));
          const row = rows[0];
          if (row === undefined) return;
          const job = toRecord(row);
          const now = yield* isoNow();
          const message =
            input.reason ??
            (input.outcome === "cancelled"
              ? "Image generation cancelled."
              : "Image generation failed.");
          yield* sql`
            UPDATE bottega_base_pending_writebacks
            SET state = ${input.outcome},
                last_error = ${message},
                updated_at = ${now}
            WHERE id = ${job.id} AND state = 'bound'
          `.pipe(Effect.mapError(toSqlError));
          yield* reconcileArmedToolItemBestEffort(job, input.outcome, message);
          if (input.outcome === "failed") {
            yield* emitFailureNotice({
              threadId: job.threadId,
              runId: job.runId,
              operationId: job.operationId,
              tableName: job.tableName,
              message,
            });
          }
        }),
      );
    },
    (effect, { threadId, runId, sourceItemId }) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-terminate-failed", {
            threadId,
            runId,
            sourceItemId,
            error,
          }),
        ),
      ),
  );

  const onImageGenerationCompleted = Effect.fn("ThreadGeneratedMedia.onImageGenerationCompleted")(
    function* (input: ImageGenerationCompletedInput) {
      if (input.savedPath) {
        rememberRegisteredPath(input.threadId, input.savedPath, input.threadAttachmentId);
      } else {
        ownerThreadByAttachmentId.set(input.threadAttachmentId, input.threadId);
      }

      const jobIdToExecute = yield* runLock.withLock(
        runScopeKey(input.threadId, input.runId),
        Effect.gen(function* () {
          const tracker = runTrackers.get(runScopeKey(input.threadId, input.runId));
          tracker?.activeBoundNoReq.delete(input.sourceItemId);
          tracker?.activeBoundWithReq.delete(input.sourceItemId);
          tracker?.activeUnboundCandidates.delete(input.sourceItemId);
          cleanupTrackerIfEmpty(input.threadId, input.runId);

          // Strictly route by (thread_id, run_id, source_item_id) — NEVER fall back to FIFO lookup.
          if (cancelledThreads.has(input.threadId) || (yield* isThreadDeleted(input.threadId))) {
            return undefined;
          }
          const rows = yield* sql<PendingWritebackSqlRow>`
            SELECT *
            FROM bottega_base_pending_writebacks
            WHERE thread_id = ${input.threadId}
              AND run_id = ${input.runId}
              AND source_item_id = ${input.sourceItemId}
            LIMIT 1
          `.pipe(Effect.mapError(toSqlError));
          const row = rows[0];
          if (row === undefined) return undefined;
          if (row.state === "bound") {
            const now = yield* isoNow();
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'executing',
                  thread_attachment_id = COALESCE(thread_attachment_id, ${input.threadAttachmentId}),
                  updated_at = ${now}
              WHERE id = ${row.id} AND state = 'bound'
            `.pipe(Effect.mapError(toSqlError));
            return row.id;
          }
          if (row.state === "executing") {
            if (row.thread_attachment_id === null) {
              const now = yield* isoNow();
              yield* sql`
                UPDATE bottega_base_pending_writebacks
                SET thread_attachment_id = ${input.threadAttachmentId},
                    updated_at = ${now}
                WHERE id = ${row.id} AND state = 'executing'
              `.pipe(Effect.mapError(toSqlError));
            }
            return row.id;
          }
          return undefined;
        }),
      );

      if (jobIdToExecute !== undefined) {
        yield* executePendingWriteback(jobIdToExecute);
      }
    },
    (effect, { threadId, runId, sourceItemId }) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-complete-failed", {
            threadId,
            runId,
            sourceItemId,
            error,
          }),
        ),
      ),
  );

  const recoverPendingBaseWritebacks = Effect.fn(
    "ThreadGeneratedMedia.recoverPendingBaseWritebacks",
  )(
    function* () {
      const now = yield* isoNow();
      // 1. Settle pending jobs belonging to soft-deleted threads (preserving already-committed rows as completed).
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'completed',
            last_error = NULL,
            updated_at = ${now}
        WHERE state = 'executing'
          AND committed_at IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM orchestration_v2_projection_threads AS thread
            WHERE thread.thread_id = bottega_base_pending_writebacks.thread_id
              AND thread.deleted_at IS NOT NULL
          )
      `.pipe(Effect.ignore);
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'cancelled',
            last_error = COALESCE(last_error, 'Thread deleted.'),
            updated_at = ${now}
        WHERE state IN ('armed', 'bound', 'executing')
          AND committed_at IS NULL
          AND EXISTS (
            SELECT 1
            FROM orchestration_v2_projection_threads AS thread
            WHERE thread.thread_id = bottega_base_pending_writebacks.thread_id
              AND thread.deleted_at IS NOT NULL
          )
      `.pipe(Effect.ignore);

      // 2. Reconcile bound jobs against their exact persisted image_gen.imagegen item (or terminal run).
      const boundRows = yield* sql<PendingWritebackSqlRow>`
        SELECT *
        FROM bottega_base_pending_writebacks
        WHERE state = 'bound'
        ORDER BY created_at ASC
      `.pipe(Effect.mapError(toSqlError));
      for (const boundRow of boundRows) {
        const job = toRecord(boundRow);
        if (job.sourceItemId === null) {
          yield* markJobFailed(
            job,
            "Bound writeback is missing its source image generation item id.",
            "bound",
          );
          continue;
        }
        const persistedItems = yield* sql<{
          readonly status: string;
          readonly thread_attachment_id: string | null;
        }>`
          SELECT
            status,
            json_extract(payload_json, '$.output.threadAttachmentId') AS thread_attachment_id
          FROM orchestration_v2_projection_turn_items
          WHERE thread_id = ${job.threadId}
            AND run_id = ${job.runId}
            AND type = 'dynamic_tool'
            AND json_extract(payload_json, '$.toolName') = 'image_gen.imagegen'
            AND (
              turn_item_id = ${job.sourceItemId}
              OR json_extract(payload_json, '$.nativeItemRef.nativeId') = ${job.sourceItemId}
            )
          ORDER BY updated_at DESC
          LIMIT 1
        `.pipe(Effect.mapError(toSqlError));
        const persisted = persistedItems[0];
        if (persisted !== undefined && persisted.status === "completed") {
          let resolvedAttachmentId =
            typeof persisted.thread_attachment_id === "string" &&
            persisted.thread_attachment_id.trim().length > 0
              ? persisted.thread_attachment_id.trim()
              : undefined;
          if (resolvedAttachmentId === undefined) {
            const derived = createDeterministicAttachmentId(
              job.threadId,
              `img-gen:${job.sourceItemId}`,
            );
            if (
              derived !== null &&
              resolveAttachmentPathById({
                attachmentsDir: serverConfig.attachmentsDir,
                attachmentId: derived,
              }) !== null
            ) {
              resolvedAttachmentId = derived;
            }
          }
          if (resolvedAttachmentId !== undefined) {
            const promoteNow = yield* isoNow();
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'executing',
                  thread_attachment_id = COALESCE(thread_attachment_id, ${resolvedAttachmentId}),
                  updated_at = ${promoteNow}
              WHERE id = ${job.id} AND state = 'bound'
            `.pipe(Effect.mapError(toSqlError));
            continue;
          }
          yield* markJobFailed(
            job,
            "Generated image completed without a persisted thread attachment.",
            "bound",
          );
          continue;
        }
        if (
          persisted !== undefined &&
          (persisted.status === "cancelled" ||
            persisted.status === "failed" ||
            persisted.status === "interrupted")
        ) {
          if (persisted.status === "cancelled") {
            const cancelNow = yield* isoNow();
            const message = "Image generation cancelled.";
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'cancelled',
                  last_error = ${message},
                  updated_at = ${cancelNow}
              WHERE id = ${job.id} AND state = 'bound'
            `.pipe(Effect.mapError(toSqlError));
            yield* reconcileArmedToolItemBestEffort(job, "cancelled", message);
          } else {
            yield* markJobFailed(job, "Image generation failed.", "bound");
          }
          continue;
        }

        // No terminal image item yet: settle abandoned bound rows whose run already ended.
        const runRows = yield* sql<{ readonly status: string }>`
          SELECT status
          FROM orchestration_v2_projection_runs
          WHERE thread_id = ${job.threadId}
            AND run_id = ${job.runId}
          LIMIT 1
        `.pipe(Effect.mapError(toSqlError));
        const runStatus = runRows[0]?.status;
        if (runStatus !== undefined && TERMINAL_RUN_STATUSES.has(runStatus)) {
          if (runStatus === "cancelled" || runStatus === "interrupted") {
            const cancelNow = yield* isoNow();
            const message = "Run ended before generated image completed.";
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'cancelled',
                  last_error = ${message},
                  updated_at = ${cancelNow}
              WHERE id = ${job.id} AND state = 'bound'
            `.pipe(Effect.mapError(toSqlError));
            yield* reconcileArmedToolItemBestEffort(job, "cancelled", message);
          } else {
            yield* markJobFailed(job, "Run ended before generated image completed.", "bound");
          }
        }
      }

      // 3. Expire residual armed jobs whose run is already terminal.
      const orphanedArmedRows = yield* sql<PendingWritebackSqlRow>`
        SELECT w.*
        FROM bottega_base_pending_writebacks AS w
        JOIN orchestration_v2_projection_runs AS r
          ON r.thread_id = w.thread_id
         AND r.run_id = w.run_id
        WHERE w.state = 'armed'
          AND r.status IN ('completed', 'interrupted', 'failed', 'cancelled', 'rolled_back')
        ORDER BY w.created_at ASC
      `.pipe(Effect.mapError(toSqlError));
      for (const armedRow of orphanedArmedRows) {
        const expireNow = yield* isoNow();
        yield* sql`
          UPDATE bottega_base_pending_writebacks
          SET state = 'expired',
              updated_at = ${expireNow}
          WHERE id = ${armedRow.id} AND state = 'armed'
        `.pipe(Effect.mapError(toSqlError));
        yield* reconcileArmedToolItemBestEffort(toRecord(armedRow), "expired");
      }

      // 4. Execute all executing jobs (including newly promoted bound jobs and post-commit retries).
      const rows = yield* sql<{ id: string }>`
        SELECT id
        FROM bottega_base_pending_writebacks
        WHERE state = 'executing'
        ORDER BY created_at ASC
      `.pipe(Effect.mapError(toSqlError));
      for (const row of rows) {
        yield* executePendingWriteback(row.id);
      }

      // 5. Reconcile any settled jobs whose original armed tool item was left waiting after an outage.
      const unreconciledRows = yield* sql<PendingWritebackSqlRow>`
        SELECT DISTINCT w.*
        FROM bottega_base_pending_writebacks AS w
        JOIN orchestration_v2_projection_turn_items AS item
          ON item.thread_id = w.thread_id
         AND item.run_id = w.run_id
         AND item.type = 'dynamic_tool'
         AND item.turn_item_id <> ('base-writeback:' || w.operation_id)
         AND item.payload_json LIKE '%update_attachments%'
         AND item.payload_json LIKE ('%' || w.id || '%')
         AND (
           json_extract(item.payload_json, '$.output.status') IS NULL
           OR json_extract(item.payload_json, '$.output.status') <> w.state
         )
        WHERE w.state IN ('completed', 'failed', 'cancelled', 'expired')
          AND NOT EXISTS (
            SELECT 1
            FROM orchestration_v2_projection_threads AS thread
            WHERE thread.thread_id = w.thread_id
              AND thread.deleted_at IS NOT NULL
          )
        ORDER BY w.updated_at ASC
      `.pipe(Effect.mapError(toSqlError));
      for (const settledRow of unreconciledRows) {
        const job = toRecord(settledRow);
        yield* reconcileArmedToolItemBestEffort(job, job.state, job.lastError);
      }
    },
    (effect) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-recovery-failed", { error }),
        ),
      ),
  );

  const expireResidualArmed = Effect.fn("ThreadGeneratedMedia.expireResidualArmed")(
    function* (input: { readonly threadId: ThreadId; readonly runId: RunId }) {
      const expiredJobs = yield* runLock.withLock(
        runScopeKey(input.threadId, input.runId),
        Effect.gen(function* () {
          const armedRows = yield* sql<PendingWritebackSqlRow>`
            SELECT *
            FROM bottega_base_pending_writebacks
            WHERE thread_id = ${input.threadId}
              AND run_id = ${input.runId}
              AND state = 'armed'
          `.pipe(Effect.mapError(toSqlError));
          if (armedRows.length > 0) {
            const now = yield* isoNow();
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'expired',
                  updated_at = ${now}
              WHERE thread_id = ${input.threadId}
                AND run_id = ${input.runId}
                AND state = 'armed'
            `.pipe(Effect.mapError(toSqlError));
          }
          runTrackers.delete(runScopeKey(input.threadId, input.runId));
          return armedRows.map(toRecord);
        }),
      );
      for (const job of expiredJobs) {
        yield* reconcileArmedToolItemBestEffort(job, "expired");
      }
    },
    (effect, { threadId, runId }) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-expire-failed", { threadId, runId, error }),
        ),
      ),
  );

  const cancelPendingForThread = Effect.fn("ThreadGeneratedMedia.cancelPendingForThread")(
    function* (threadId: ThreadId) {
      cancelledThreads.add(threadId);
      const pendingJobs = pendingReconciliationByThread.get(threadId);
      if (pendingJobs !== undefined) {
        pendingReconciliationByThread.delete(threadId);
        for (const jobId of pendingJobs) {
          pendingReconciliationByJobId.delete(jobId);
        }
      }
      const watchFiber = reconciliationWatcherByThread.get(threadId);
      if (watchFiber !== undefined) {
        reconciliationWatcherByThread.delete(threadId);
        yield* Fiber.interrupt(watchFiber);
      }
      const fibers = retryFibersByThread.get(threadId);
      if (fibers !== undefined) {
        retryFibersByThread.delete(threadId);
        yield* Effect.forEach([...fibers], (fiber) => Fiber.interrupt(fiber), { discard: true });
      }
      registeredPathsByThread.delete(threadId);
      for (const [attachmentId, owner] of ownerThreadByAttachmentId) {
        if (owner === threadId) ownerThreadByAttachmentId.delete(attachmentId);
      }
      const prefix = `${threadId}\0`;
      for (const key of runTrackers.keys()) {
        if (key.startsWith(prefix)) runTrackers.delete(key);
      }
      const activeRows = yield* sql<{ id: string }>`
        SELECT id
        FROM bottega_base_pending_writebacks
        WHERE thread_id = ${threadId}
          AND state IN ('armed', 'bound', 'executing')
      `.pipe(Effect.mapError(toSqlError));
      const jobIds = new Set<string>(activeRows.map((row) => row.id));
      for (const id of inFlightJobsByThread.get(threadId) ?? []) {
        jobIds.add(id);
      }
      for (const id of jobIds) {
        postCommitRetryByJob.delete(id);
        yield* commitLock.withLock(
          id,
          Effect.gen(function* () {
            const now = yield* isoNow();
            yield* sql`
              UPDATE bottega_base_pending_writebacks
              SET state = 'cancelled',
                  last_error = COALESCE(last_error, 'Thread deleted.'),
                  updated_at = ${now}
              WHERE id = ${id}
                AND state IN ('armed', 'bound', 'executing')
                AND committed_at IS NULL
            `.pipe(Effect.mapError(toSqlError));
          }),
        );
      }
      const now = yield* isoNow();
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'cancelled',
            last_error = COALESCE(last_error, 'Thread deleted.'),
            updated_at = ${now}
        WHERE thread_id = ${threadId}
          AND state IN ('armed', 'bound', 'executing')
          AND committed_at IS NULL
      `.pipe(Effect.mapError(toSqlError));
      if (options.onAfterCancelMarked !== undefined) {
        yield* options.onAfterCancelMarked(threadId);
      }
      const inFlight = [...(inFlightJobsByThread.get(threadId) ?? [])];
      for (const jobId of inFlight) {
        postCommitRetryByJob.delete(jobId);
        yield* jobLock.withLock(jobId, Effect.void);
      }
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("bottega.base-writeback-cancel-thread-failed", { threadId, error }),
        ),
      ),
  );

  const getPendingWriteback = Effect.fn("ThreadGeneratedMedia.getPendingWriteback")(function* (
    operationId: string,
  ) {
    const rows = yield* sql<PendingWritebackSqlRow>`
      SELECT *
      FROM bottega_base_pending_writebacks
      WHERE operation_id = ${operationId}
      LIMIT 1
    `.pipe(Effect.mapError(toSqlError));
    return rows[0] === undefined ? undefined : toRecord(rows[0]);
  });

  return ThreadGeneratedMedia.of({
    attachRuntime: Effect.fn("ThreadGeneratedMedia.attachRuntime")(function (
      deps: ThreadGeneratedMediaRuntimeDeps,
    ) {
      return Effect.sync(() => {
        projectDb = deps.projectDb;
        if (deps.eventSink !== undefined) eventSink = deps.eventSink;
        if (deps.idAllocator !== undefined) idAllocator = deps.idAllocator;
      });
    }),
    registerGeneratedImage,
    resolveRegisteredGeneratedImageId,
    resolveMediaPathAttachmentId,
    attachThreadAttachmentToProject,
    armPendingWriteback,
    onImageGenerationStarted,
    onImageGenerationTerminated,
    onImageGenerationCompleted,
    executePendingWriteback,
    recoverPendingBaseWritebacks,
    expireResidualArmed,
    cancelPendingForThread,
    getPendingWriteback,
  });
});

export const layer = Layer.effect(ThreadGeneratedMedia, make());

export const resolveGeneratedMediaAssetResource = Effect.fn(
  "ThreadGeneratedMedia.resolveGeneratedMediaAssetResource",
)(function* (resource: AssetResource): Effect.fn.Return<AssetResource> {
  if (resource._tag !== "media-file") return resource;
  const generatedMedia = Option.getOrUndefined(yield* Effect.serviceOption(ThreadGeneratedMedia));
  if (generatedMedia === undefined) return resource;
  const attachmentId = yield* generatedMedia.resolveMediaPathAttachmentId({
    threadId: resource.threadId,
    path: resource.path,
  });
  if (attachmentId === undefined) return resource;
  return {
    _tag: "attachment",
    attachmentId,
    ...(resource.disposition !== undefined ? { disposition: resource.disposition } : {}),
  };
});

export const layerStartup = Layer.effectDiscard(
  Effect.gen(function* () {
    const media = yield* ThreadGeneratedMedia;
    const projectDb = yield* ProjectDb;
    const eventSink = yield* EventSinkV2;
    const idAllocator = yield* IdAllocatorV2;
    const startup = yield* ServerRuntimeStartup;
    yield* media.attachRuntime({ projectDb, eventSink, idAllocator });
    yield* Effect.gen(function* () {
      // Wait for serverRuntimeStartup's providerRuntimeRecovery.recover (and command readiness)
      // so crashed runs and in-progress image items are reconciled before scanning bound jobs.
      const ready = yield* Effect.exit(startup.awaitCommandReady);
      if (Exit.isFailure(ready)) return;
      yield* media.recoverPendingBaseWritebacks();
    }).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : Effect.logWarning("bottega.base-writeback-startup-recovery-failed", { cause }),
      ),
      Effect.forkScoped,
    );
  }),
);

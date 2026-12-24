/**
 * [INPUT]: Host SQLite client, ServerConfig, ManagedProjectFolders, ProjectService, ProjectStoreV2, ProjectEnrichmentService, ServerSettingsService, optional OpenArtifact, ProjectMoveFence, RepositoryIdentityResolver, and PR 2 archive/Open Artifact helpers.
 * [OUTPUT]: `ProjectMoveReceiver` Effect service handling target-host B capabilities, idempotent chunk reception, atomic `BEGIN IMMEDIATE` commit/abort mutual exclusion, two-phase `dir_moved` atomic disk & metadata commit, startup crash recovery, and `listOrigins`.
 * [POS]: Target-host B state machine for Bottega project move. Enforces strict settings whitelist + forced disable overrides (`defaultAutoPull: false`, `defaultProjectScripts: []`), quarantines shared agent configs, and keeps disk peak <= 2.0x.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Target staging, streaming chunk writes, disk space probes, and atomic directory renames use direct Node fs/crypto/path primitives.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { CommandId, EnvironmentId, IsoDateTime, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  PROJECT_MOVE_CHUNK_BYTES,
  PROJECT_MOVE_MAX_BYTES,
  PROJECT_MOVE_MAX_ENTRIES,
  ProjectMoveCapabilitiesResult,
  ProjectMoveError,
  type ProjectMoveErrorCode,
  ProjectMoveId,
  ProjectMoveIncomingState,
  ProjectMoveManifest,
  type ProjectMoveOriginMapping,
  type ProjectMovePeerAbortResponse,
  type ProjectMovePeerChunkResponse,
  type ProjectMovePeerCommitResponse,
  type ProjectMovePeerInitRequest,
  type ProjectMovePeerInitResponse,
  type ProjectMovePeerStatusResponse,
  pickProjectMoveSettingsWhitelist,
} from "@t3tools/contracts/bottega";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { newProjectFolderName, normalizeProjectPathForComparison } from "@t3tools/shared/path";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../../config.ts";
import * as OpenArtifact from "../../openArtifact/Adapter.ts";
import * as ProjectStore from "../../orchestration-v2/ProjectStore.ts";
import * as ManagedProjectFolders from "../../project/ManagedProjectFolders.ts";
import * as ProjectEnrichmentService from "../../project/ProjectEnrichmentService.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as RepositoryIdentityResolver from "../../project/RepositoryIdentityResolver.ts";
import { protectProjectFolder } from "../../projectDb/ProjectFolder.ts";
import * as ServerSettings from "../../serverSettings.ts";
import { unpackProjectArchive } from "./archive.ts";
import { probeGitAvailable } from "./gitAvailability.ts";
import { registerMovedOpenArtifacts } from "./openArtifactReg.ts";
import { IncomingProjectCreateMoveId, ProjectMoveFence } from "./ProjectMoveFence.ts";
import {
  readProjectMoveQuarantineSync,
  toOriginDeferredConfirmation,
  writeProjectMoveQuarantine,
} from "./sharedConfigQuarantine.ts";

const INCOMING_STAGING_DIR_NAME = "project-move-staging";
const MOVE_OWNER_MARKER_PREFIX = ".move-owner-";
const MIN_FREE_SPACE_BUFFER_BYTES = 256 * 1024 * 1024;
const MAX_FOLDER_COLLISION_ATTEMPTS = 200;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const READ_ONLY_NOFOLLOW_FLAGS = NodeFS.constants.O_RDONLY | (NodeFS.constants.O_NOFOLLOW ?? 0);

const decodeManifest = Schema.decodeUnknownSync(ProjectMoveManifest);
const isProjectMoveError = Schema.is(ProjectMoveError);

function parseManifestJson(raw: string): ProjectMoveManifest {
  return decodeManifest(JSON.parse(raw));
}

function serializeJson(value: unknown): string {
  return JSON.stringify(value);
}

interface IncomingRow {
  readonly move_id: string;
  readonly source_environment_id: string;
  readonly source_label: string;
  readonly source_project_id: string;
  readonly source_title: string;
  readonly state: ProjectMoveIncomingState;
  readonly staging_dir: string | null;
  readonly final_dir: string | null;
  readonly target_project_id: string | null;
  readonly manifest_json: string;
  readonly total_bytes: number;
  readonly chunk_size: number;
  readonly total_chunks: number;
  readonly received_chunks_json: string;
  readonly error_code: string | null;
  readonly error_message: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface OriginRow {
  readonly project_id: string;
  readonly move_id: string;
  readonly source_environment_id: string;
  readonly source_label: string;
  readonly source_project_id: string;
  readonly moved_at: string;
}

export type ProjectMoveCommitStage =
  | "before_dir_moved"
  | "after_dir_moved_persisted"
  | "after_dir_moved"
  | "after_registered"
  | "after_committed";

export interface ProjectMoveReceiverOptions {
  readonly probeGitAvailable?: () => Promise<boolean>;
  readonly checkAvailableDiskBytes?: (dir: string) => Promise<number | null>;
  readonly onCommitStage?: (
    stage: ProjectMoveCommitStage,
    moveId: ProjectMoveId,
  ) => Effect.Effect<void>;
}

export interface ProjectMoveCommitOutcome {
  readonly httpStatus: 200 | 202;
  readonly response: ProjectMovePeerCommitResponse;
}

export class ProjectMoveReceiver extends Context.Service<
  ProjectMoveReceiver,
  {
    readonly capabilities: Effect.Effect<ProjectMoveCapabilitiesResult, ProjectMoveError>;
    readonly init: (
      input: ProjectMovePeerInitRequest,
    ) => Effect.Effect<ProjectMovePeerInitResponse, ProjectMoveError>;
    readonly receiveChunk: (input: {
      readonly moveId: ProjectMoveId;
      readonly index: number;
      readonly expectedSha256: string;
      readonly contentLength?: number | undefined;
      readonly bodyStream: Stream.Stream<Uint8Array, ProjectMoveError>;
    }) => Effect.Effect<ProjectMovePeerChunkResponse, ProjectMoveError>;
    readonly commit: (
      moveId: ProjectMoveId,
    ) => Effect.Effect<ProjectMoveCommitOutcome, ProjectMoveError>;
    readonly getStatus: (
      moveId: ProjectMoveId,
    ) => Effect.Effect<ProjectMovePeerStatusResponse, ProjectMoveError>;
    readonly abort: (
      moveId: ProjectMoveId,
    ) => Effect.Effect<ProjectMovePeerAbortResponse, ProjectMoveError>;
    readonly recoverIncomingOnStartup: Effect.Effect<void>;
    readonly listOrigins: Effect.Effect<ReadonlyArray<ProjectMoveOriginMapping>, ProjectMoveError>;
    /** Waits for any in-flight background commit fiber for `moveId` (primarily for deterministic tests). */
    readonly awaitCommit: (moveId: ProjectMoveId) => Effect.Effect<void>;
  }
>()("bottega/bottega/projectMove/ProjectMoveReceiver") {}

function parseReceivedChunks(raw: string): number[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Set<number>();
    for (const item of parsed) {
      if (typeof item === "number" && Number.isInteger(item) && item >= 0) {
        unique.add(item);
      }
    }
    return [...unique].sort((a, b) => a - b);
  } catch {
    return [];
  }
}

function asProjectMoveError(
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

function defaultCheckAvailableDiskBytes(dir: string): Promise<number | null> {
  return NodeFSP.mkdir(dir, { recursive: true })
    .then(() => NodeFSP.statfs(dir))
    .then((stats) => Number(stats.bavail) * Number(stats.bsize))
    .catch(() => null);
}

function normalizePathSafe(target: string): string {
  try {
    return normalizeProjectPathForComparison(NodeFS.realpathSync(target));
  } catch {
    return normalizeProjectPathForComparison(NodePath.resolve(target));
  }
}

function moveOwnerMarkerPath(dir: string, moveId: ProjectMoveId): string {
  return NodePath.join(dir, ".bottega", `${MOVE_OWNER_MARKER_PREFIX}${moveId}`);
}

async function writeMoveOwnerMarker(dir: string, moveId: ProjectMoveId): Promise<void> {
  const bottegaDir = NodePath.join(dir, ".bottega");
  await NodeFSP.mkdir(bottegaDir, { recursive: true });
  const markerPath = moveOwnerMarkerPath(dir, moveId);
  await NodeFSP.writeFile(markerPath, `${moveId}\n`, {
    encoding: "utf8",
    mode: 0o600,
    flag: "wx",
  });
}

function isDirectoryOwnedByMoveSync(dir: string, moveId: ProjectMoveId): boolean {
  const markerPath = moveOwnerMarkerPath(dir, moveId);
  let fd: number | undefined;
  try {
    fd = NodeFS.openSync(markerPath, READ_ONLY_NOFOLLOW_FLAGS);
    const stat = NodeFS.fstatSync(fd);
    if (!stat.isFile() || stat.size > 256) return false;
    const content = NodeFS.readFileSync(fd, "utf8").trim();
    return content === moveId;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        NodeFS.closeSync(fd);
      } catch {
        // Ignore close failure on read-only fd.
      }
    }
  }
}

async function removeMoveOwnerMarkerQuietly(dir: string, moveId: ProjectMoveId): Promise<void> {
  await NodeFSP.unlink(moveOwnerMarkerPath(dir, moveId)).catch(() => undefined);
  // Only removes `.bottega/` when empty (projects that had no Base/Apps/Artifacts metadata).
  await NodeFSP.rmdir(NodePath.join(dir, ".bottega")).catch(() => undefined);
}

export const makeProjectMoveReceiver = Effect.fn("makeProjectMoveReceiver")(function* (
  options: ProjectMoveReceiverOptions = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const config = yield* ServerConfig.ServerConfig;
  const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const projectService = yield* ProjectService.ProjectService;
  const projectStore = yield* ProjectStore.ProjectStoreV2;
  const projectEnrichment = yield* ProjectEnrichmentService.ProjectEnrichmentService;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const random = yield* SecureRandom.SecureRandom;
  const openArtifact = Option.getOrUndefined(
    yield* Effect.serviceOption(OpenArtifact.OpenArtifact),
  );
  const projectMoveFence = Option.getOrUndefined(yield* Effect.serviceOption(ProjectMoveFence));
  const repoIdentityResolver = Option.getOrUndefined(
    yield* Effect.serviceOption(RepositoryIdentityResolver.RepositoryIdentityResolver),
  );
  const serviceScope = yield* Effect.scope;

  // Serializes in-process transitions on top of SQLite's BEGIN IMMEDIATE transaction lock.
  const txLock = yield* Semaphore.make(1);
  const commitFibers = new Map<string, Fiber.Fiber<void, never>>();

  const probeGit = options.probeGitAvailable ?? probeGitAvailable;
  const checkDisk = options.checkAvailableDiskBytes ?? defaultCheckAvailableDiskBytes;
  const stagingRoot = NodePath.join(config.baseDir, INCOMING_STAGING_DIR_NAME);
  const openArtifactHome = NodePath.join(config.baseDir, "open-artifact");

  const nextNonce = () => random.uuidV4();

  const withIncomingTx = <A, E>(
    effect: Effect.Effect<A, E>,
    moveId?: ProjectMoveId,
  ): Effect.Effect<A, ProjectMoveError> =>
    txLock.withPermit(
      sql
        .withTransaction(effect)
        .pipe(
          Effect.mapError((cause) =>
            asProjectMoveError(
              cause,
              "internal_error",
              "Incoming move ledger transaction failed",
              moveId,
            ),
          ),
        ),
    );

  const readIncomingRow = (moveId: ProjectMoveId) =>
    sql<IncomingRow>`
      SELECT move_id, source_environment_id, source_label, source_project_id, source_title,
             state, staging_dir, final_dir, target_project_id, manifest_json,
             total_bytes, chunk_size, total_chunks, received_chunks_json,
             error_code, error_message, created_at, updated_at
      FROM bottega_project_move_incoming
      WHERE move_id = ${moveId}
    `.pipe(
      Effect.map((rows) => rows[0] ?? null),
      Effect.mapError((cause) =>
        asProjectMoveError(cause, "internal_error", "Could not read incoming move ledger", moveId),
      ),
    );

  const removeDirectoryQuietly = (dir: string | null) =>
    dir === null
      ? Effect.void
      : Effect.promise(() =>
          NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
        );

  const capabilities: ProjectMoveReceiver["Service"]["capabilities"] = Effect.gen(function* () {
    const gitAvailable = yield* Effect.promise(() => probeGit().catch(() => false));
    const rows = yield* projectStore
      .list()
      .pipe(
        Effect.mapError((cause) =>
          asProjectMoveError(cause, "internal_error", "Could not list active projects"),
        ),
      );
    const activeRows = rows.filter((row) => !projectMoveFence?.isMovedOut(row.projectId));

    const titles = new Set<string>();
    const canonicalKeys = new Set<string>();
    for (const row of activeRows) {
      const trimmedTitle = row.title.trim();
      if (trimmedTitle.length > 0) titles.add(trimmedTitle);
      const cached = yield* projectEnrichment
        .peek(row.workspaceRoot)
        .pipe(Effect.orElseSucceed(() => null));
      if (cached?.repositoryIdentity?.canonicalKey) {
        canonicalKeys.add(cached.repositoryIdentity.canonicalKey);
        continue;
      }
      if (repoIdentityResolver !== undefined) {
        const identity = yield* repoIdentityResolver
          .resolve(row.workspaceRoot)
          .pipe(Effect.orElseSucceed(() => null));
        if (identity?.canonicalKey) {
          canonicalKeys.add(identity.canonicalKey);
        }
      }
    }

    return {
      maxBytes: PROJECT_MOVE_MAX_BYTES,
      chunkSize: PROJECT_MOVE_CHUNK_BYTES,
      maxEntries: PROJECT_MOVE_MAX_ENTRIES,
      gitAvailable,
      existingProjectTitles: [...titles],
      existingRepositoryCanonicalKeys: [...canonicalKeys],
    } satisfies ProjectMoveCapabilitiesResult;
  }).pipe(Effect.withSpan("ProjectMoveReceiver.capabilities"));

  const init: ProjectMoveReceiver["Service"]["init"] = Effect.fn("ProjectMoveReceiver.init")(
    function* (input) {
      const manifest = yield* Effect.try({
        try: () => decodeManifest(input.manifest),
        catch: (cause) =>
          asProjectMoveError(
            cause,
            "invalid_manifest",
            "Incoming project move manifest is invalid",
            input.moveId,
          ),
      });
      if (manifest.moveId !== input.moveId) {
        return yield* new ProjectMoveError({
          code: "invalid_manifest",
          message: "Manifest moveId does not match request moveId.",
          moveId: input.moveId,
        });
      }
      if (manifest.totalArchiveBytes > PROJECT_MOVE_MAX_BYTES) {
        return yield* new ProjectMoveError({
          code: "too_large",
          message: `Project archive exceeds the ${PROJECT_MOVE_MAX_BYTES} byte limit.`,
          moveId: input.moveId,
        });
      }
      if (input.chunkSize <= 0 || input.chunkSize > PROJECT_MOVE_CHUNK_BYTES) {
        return yield* new ProjectMoveError({
          code: "invalid_request",
          message: `Chunk size must be between 1 and ${PROJECT_MOVE_CHUNK_BYTES} bytes.`,
          moveId: input.moveId,
        });
      }
      const expectedChunks =
        manifest.totalArchiveBytes === 0
          ? 1
          : Math.ceil(manifest.totalArchiveBytes / input.chunkSize);
      if (input.totalChunks !== expectedChunks) {
        return yield* new ProjectMoveError({
          code: "invalid_request",
          message: `Expected ${expectedChunks} chunks for archive size ${manifest.totalArchiveBytes}, received ${input.totalChunks}.`,
          moveId: input.moveId,
        });
      }

      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const moveStagingDir = NodePath.join(stagingRoot, input.moveId);
      const chunksDir = NodePath.join(moveStagingDir, "chunks");

      const requiredFreeBytes = 2 * manifest.totalArchiveBytes + MIN_FREE_SPACE_BUFFER_BYTES;
      const availableBytes = yield* Effect.promise(() =>
        checkDisk(managedFolders.namedProjectsRoot),
      );

      const result = yield* withIncomingTx(
        Effect.gen(function* () {
          const existing = yield* readIncomingRow(input.moveId);
          if (existing !== null) {
            const receivedChunks = parseReceivedChunks(existing.received_chunks_json);
            if (existing.state === "aborted") {
              return yield* new ProjectMoveError({
                code: "move_tombstoned",
                message: "This move has already been aborted on the target computer.",
                moveId: input.moveId,
              });
            }
            if (existing.state === "committed") {
              return {
                response: {
                  moveId: input.moveId,
                  state: "committed" as const,
                  receivedChunks,
                  ...(existing.target_project_id === null
                    ? {}
                    : { targetProjectId: ProjectId.make(existing.target_project_id) }),
                },
                ensureChunksDir: false,
              };
            }
            return {
              response: {
                moveId: input.moveId,
                state: existing.state,
                receivedChunks,
              },
              ensureChunksDir: existing.state === "receiving",
            };
          }

          if (availableBytes !== null && availableBytes < requiredFreeBytes) {
            return yield* new ProjectMoveError({
              code: "insufficient_space",
              message: `Target computer needs at least ${requiredFreeBytes} bytes free, but only ${availableBytes} bytes are available.`,
              moveId: input.moveId,
            });
          }

          const manifestJson = serializeJson(manifest);
          yield* sql`
            INSERT INTO bottega_project_move_incoming (
              move_id, source_environment_id, source_label, source_project_id, source_title,
              state, staging_dir, final_dir, target_project_id, manifest_json,
              total_bytes, chunk_size, total_chunks, received_chunks_json,
              error_code, error_message, created_at, updated_at
            ) VALUES (
              ${input.moveId},
              ${manifest.sourceEnvironmentId},
              ${manifest.sourceLabel},
              ${manifest.sourceProjectId},
              ${manifest.project.title},
              'receiving',
              ${moveStagingDir},
              NULL,
              NULL,
              ${manifestJson},
              ${manifest.totalArchiveBytes},
              ${input.chunkSize},
              ${input.totalChunks},
              '[]',
              NULL,
              NULL,
              ${nowIso},
              ${nowIso}
            )
          `;
          return {
            response: {
              moveId: input.moveId,
              state: "receiving" as const,
              receivedChunks: [],
            },
            ensureChunksDir: true,
          };
        }),
        input.moveId,
      );

      if (result.ensureChunksDir) {
        yield* Effect.tryPromise({
          try: () => NodeFSP.mkdir(chunksDir, { recursive: true, mode: 0o700 }),
          catch: (cause) =>
            asProjectMoveError(
              cause,
              "internal_error",
              "Could not prepare incoming staging directory",
              input.moveId,
            ),
        });
      }
      return result.response;
    },
  );

  const receiveChunk: ProjectMoveReceiver["Service"]["receiveChunk"] = Effect.fn(
    "ProjectMoveReceiver.receiveChunk",
  )(function* (input) {
    const expectedSha256 = input.expectedSha256.trim().toLowerCase();
    if (!SHA256_HEX_PATTERN.test(expectedSha256)) {
      return yield* new ProjectMoveError({
        code: "invalid_request",
        message: "Missing or invalid X-Chunk-Sha256 header.",
        moveId: input.moveId,
      });
    }
    if (!Number.isInteger(input.index) || input.index < 0) {
      return yield* new ProjectMoveError({
        code: "invalid_request",
        message: "Chunk index must be a non-negative integer.",
        moveId: input.moveId,
      });
    }

    const row = yield* readIncomingRow(input.moveId).pipe(NodeSqliteClient.readOnly);
    if (row === null) {
      return yield* new ProjectMoveError({
        code: "not_found",
        message: "Move session was not found.",
        moveId: input.moveId,
      });
    }
    if (row.state === "aborted") {
      return yield* new ProjectMoveError({
        code: "move_tombstoned",
        message: "This move has been aborted.",
        moveId: input.moveId,
      });
    }
    if (row.state === "committing" || row.state === "dir_moved") {
      return yield* new ProjectMoveError({
        code: "commit_in_progress",
        message: "Cannot upload chunks after commit has started.",
        moveId: input.moveId,
      });
    }
    if (row.state === "committed") {
      return yield* new ProjectMoveError({
        code: "invalid_state",
        message: "This move has already been committed.",
        moveId: input.moveId,
      });
    }
    if (input.index >= row.total_chunks) {
      return yield* new ProjectMoveError({
        code: "invalid_request",
        message: `Chunk index ${input.index} is out of range (totalChunks=${row.total_chunks}).`,
        moveId: input.moveId,
      });
    }
    if (
      input.contentLength !== undefined &&
      (input.contentLength < 0 || input.contentLength > row.chunk_size)
    ) {
      return yield* new ProjectMoveError({
        code: "too_large",
        message: `Chunk size ${input.contentLength} exceeds maximum ${row.chunk_size} bytes.`,
        moveId: input.moveId,
      });
    }
    if (row.staging_dir === null) {
      return yield* new ProjectMoveError({
        code: "invalid_state",
        message: "Incoming staging directory is missing.",
        moveId: input.moveId,
      });
    }

    const chunksDir = NodePath.join(row.staging_dir, "chunks");
    const nonce = yield* nextNonce();
    const tmpPath = NodePath.join(chunksDir, `${input.index}.part.tmp.${nonce}`);
    const finalPath = NodePath.join(chunksDir, `${input.index}.part`);

    yield* Effect.tryPromise({
      try: () => NodeFSP.mkdir(chunksDir, { recursive: true, mode: 0o700 }),
      catch: (cause) =>
        asProjectMoveError(
          cause,
          "internal_error",
          "Could not create chunks directory",
          input.moveId,
        ),
    });

    const hash = NodeCrypto.createHash("sha256");
    let sizeBytes = 0;

    yield* Effect.acquireUseRelease(
      Effect.tryPromise({
        try: () => NodeFSP.open(tmpPath, "w", 0o600),
        catch: (cause) =>
          asProjectMoveError(
            cause,
            "internal_error",
            "Could not open temporary chunk file",
            input.moveId,
          ),
      }),
      (handle) =>
        Stream.runForEach(input.bodyStream, (piece) =>
          Effect.suspend(() => {
            sizeBytes += piece.byteLength;
            if (sizeBytes > row.chunk_size) {
              return Effect.fail(
                new ProjectMoveError({
                  code: "too_large",
                  message: `Chunk ${input.index} exceeded ${row.chunk_size} bytes.`,
                  moveId: input.moveId,
                }),
              );
            }
            hash.update(piece);
            return Effect.tryPromise({
              try: () => handle.write(piece).then(() => undefined),
              catch: (cause) =>
                asProjectMoveError(
                  cause,
                  "internal_error",
                  "Failed writing chunk bytes",
                  input.moveId,
                ),
            });
          }),
        ).pipe(
          Effect.mapError((cause) =>
            asProjectMoveError(
              cause,
              "invalid_request",
              "Failed reading chunk upload stream",
              input.moveId,
            ),
          ),
        ),
      (handle) => Effect.promise(() => handle.close().catch(() => undefined)),
    ).pipe(
      Effect.tapError(() => Effect.promise(() => NodeFSP.unlink(tmpPath).catch(() => undefined))),
    );

    const actualSha256 = hash.digest("hex");
    if (actualSha256 !== expectedSha256) {
      yield* Effect.promise(() => NodeFSP.unlink(tmpPath).catch(() => undefined));
      return yield* new ProjectMoveError({
        code: "chunk_hash_mismatch",
        message: `Chunk ${input.index} SHA-256 mismatch.`,
        moveId: input.moveId,
      });
    }

    yield* Effect.tryPromise({
      try: () => NodeFSP.rename(tmpPath, finalPath),
      catch: (cause) =>
        asProjectMoveError(cause, "internal_error", "Could not finalize chunk file", input.moveId),
    }).pipe(
      Effect.tapError(() => Effect.promise(() => NodeFSP.unlink(tmpPath).catch(() => undefined))),
    );

    const nowIso = DateTime.formatIso(yield* DateTime.now);
    yield* withIncomingTx(
      Effect.gen(function* () {
        const current = yield* readIncomingRow(input.moveId);
        if (current === null) {
          return yield* new ProjectMoveError({
            code: "not_found",
            message: "Move session disappeared during upload.",
            moveId: input.moveId,
          });
        }
        if (current.state === "aborted") {
          return yield* new ProjectMoveError({
            code: "move_tombstoned",
            message: "Move was aborted during chunk upload.",
            moveId: input.moveId,
          });
        }
        if (current.state !== "receiving") {
          return yield* new ProjectMoveError({
            code: current.state === "committed" ? "invalid_state" : "commit_in_progress",
            message: `Move state changed to ${current.state} during chunk upload.`,
            moveId: input.moveId,
          });
        }
        const received = new Set(parseReceivedChunks(current.received_chunks_json));
        received.add(input.index);
        const sorted = [...received].sort((a, b) => a - b);
        yield* sql`
          UPDATE bottega_project_move_incoming
          SET received_chunks_json = ${serializeJson(sorted)},
              updated_at = ${nowIso}
          WHERE move_id = ${input.moveId}
        `;
      }),
      input.moveId,
    ).pipe(
      Effect.tapError((error) =>
        error.code === "move_tombstoned"
          ? Effect.promise(() => NodeFSP.unlink(finalPath).catch(() => undefined))
          : Effect.void,
      ),
    );

    return {
      moveId: input.moveId,
      index: input.index,
      sha256: actualSha256,
      sizeBytes,
    } satisfies ProjectMovePeerChunkResponse;
  });

  /**
   * Atomically reserves a unique `finalDir` and stable `targetProjectId` inside `withIncomingTx`,
   * transitioning the move from `committing` to `dir_moved` so concurrent same-title imports can
   * never claim the same directory.
   */
  const reserveDirMovedInTx = Effect.fn("ProjectMoveReceiver.reserveDirMovedInTx")(function* (
    moveId: ProjectMoveId,
    title: string,
  ) {
    yield* Effect.tryPromise({
      try: () => NodeFSP.mkdir(managedFolders.namedProjectsRoot, { recursive: true }),
      catch: (cause) =>
        asProjectMoveError(cause, "internal_error", "Could not create named projects root", moveId),
    });

    const dirMovedAt = DateTime.formatIso(yield* DateTime.now);
    return yield* withIncomingTx(
      Effect.gen(function* () {
        const current = yield* readIncomingRow(moveId);
        if (current === null || current.state !== "committing") {
          return yield* new ProjectMoveError({
            code: "invalid_state",
            message: `Move ${moveId} is no longer committing.`,
            moveId,
          });
        }
        const activeProjects = yield* projectStore
          .list()
          .pipe(
            Effect.mapError((cause) =>
              asProjectMoveError(
                cause,
                "internal_error",
                "Could not inspect existing projects",
                moveId,
              ),
            ),
          );
        const reservedRoots = new Set<string>(
          activeProjects.map((project) => normalizePathSafe(project.workspaceRoot)),
        );
        const incomingFinalDirs = yield* sql<{ final_dir: string | null }>`
          SELECT final_dir FROM bottega_project_move_incoming
          WHERE final_dir IS NOT NULL
            AND move_id <> ${moveId}
            AND state IN ('committing', 'dir_moved', 'committed')
        `;
        for (const entry of incomingFinalDirs) {
          if (entry.final_dir !== null) {
            reservedRoots.add(normalizePathSafe(entry.final_dir));
          }
        }

        const baseSlug = newProjectFolderName(title);
        let finalDir: string | undefined;
        for (let attempt = 1; attempt <= MAX_FOLDER_COLLISION_ATTEMPTS; attempt += 1) {
          const folderName = attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`;
          const candidate = NodePath.join(managedFolders.namedProjectsRoot, folderName);
          const normalized = normalizePathSafe(candidate);
          if (reservedRoots.has(normalized)) continue;
          if (projectMoveFence?.getMovedOutByWorkspaceRoot(candidate) !== undefined) continue;
          if (NodeFS.existsSync(candidate)) continue;
          finalDir = candidate;
          break;
        }
        if (finalDir === undefined) {
          const suffix = (yield* nextNonce()).slice(0, 8);
          finalDir = NodePath.join(managedFolders.namedProjectsRoot, `${baseSlug}-${suffix}`);
        }

        const targetProjectId =
          current.target_project_id !== null
            ? ProjectId.make(current.target_project_id)
            : ProjectId.make(
                yield* random
                  .uuidV4()
                  .pipe(
                    Effect.mapError((cause) =>
                      asProjectMoveError(
                        cause,
                        "internal_error",
                        "Could not generate target project ID",
                        moveId,
                      ),
                    ),
                  ),
              );

        yield* sql`
          UPDATE bottega_project_move_incoming
          SET state = 'dir_moved',
              final_dir = ${finalDir},
              target_project_id = ${targetProjectId},
              updated_at = ${dirMovedAt}
          WHERE move_id = ${moveId} AND state = 'committing'
        `;
        if (projectMoveFence !== undefined) {
          yield* projectMoveFence.reserveIncomingWorkspace({
            workspaceRoot: finalDir,
            moveId,
            allowedProjectId: targetProjectId,
          });
        }
        return { finalDir, targetProjectId };
      }),
      moveId,
    ).pipe(
      Effect.onError(() =>
        projectMoveFence === undefined
          ? Effect.void
          : projectMoveFence.releaseIncomingWorkspace(moveId),
      ),
    );
  });

  const resolveDisplayTitle = Effect.fn("ProjectMoveReceiver.resolveDisplayTitle")(function* (
    title: string,
    sourceLabel: string,
  ) {
    const rows = yield* projectStore
      .list()
      .pipe(
        Effect.mapError((cause) =>
          asProjectMoveError(cause, "internal_error", "Could not inspect active project titles"),
        ),
      );
    const normalizedTarget = title.trim().toLowerCase();
    const hasCollision = rows.some(
      (row) =>
        !projectMoveFence?.isMovedOut(row.projectId) &&
        row.title.trim().toLowerCase() === normalizedTarget,
    );
    return hasCollision ? `${title} (from ${sourceLabel})` : title;
  });

  const finalizeDirMoved = Effect.fn("ProjectMoveReceiver.finalizeDirMoved")(function* (input: {
    readonly moveId: ProjectMoveId;
    readonly finalDir: string;
    readonly targetProjectId: ProjectId | null;
    readonly manifest: ProjectMoveManifest;
    readonly stagingDir: string | null;
  }) {
    const normalizedFinalDir = normalizePathSafe(input.finalDir);

    if (projectMoveFence?.getMovedOutByWorkspaceRoot(input.finalDir) !== undefined) {
      yield* sql`
        DELETE FROM bottega_project_move_moved_out
        WHERE workspace_root = ${input.finalDir}
      `.pipe(Effect.ignore);
      yield* projectMoveFence.clearMovedOutByWorkspaceRoot(input.finalDir);
    }

    const existingProjects = yield* projectStore
      .list()
      .pipe(
        Effect.mapError((cause) =>
          asProjectMoveError(
            cause,
            "internal_error",
            "Could not read projects during commit",
            input.moveId,
          ),
        ),
      );
    const alreadyRegistered = existingProjects.find(
      (row) => normalizePathSafe(row.workspaceRoot) === normalizedFinalDir,
    );
    if (
      alreadyRegistered !== undefined &&
      input.targetProjectId !== null &&
      alreadyRegistered.projectId !== input.targetProjectId
    ) {
      return yield* new ProjectMoveError({
        code: "invalid_state",
        message: `Target folder ${input.finalDir} is unexpectedly owned by project ${alreadyRegistered.projectId}.`,
        moveId: input.moveId,
      });
    }

    let newProjectId: ProjectId;
    if (alreadyRegistered !== undefined) {
      newProjectId = alreadyRegistered.projectId;
    } else if (input.targetProjectId !== null) {
      newProjectId = input.targetProjectId;
    } else {
      newProjectId = ProjectId.make(
        yield* random
          .uuidV4()
          .pipe(
            Effect.mapError((cause) =>
              asProjectMoveError(
                cause,
                "internal_error",
                "Could not generate project ID",
                input.moveId,
              ),
            ),
          ),
      );
      const idRecordedAt = DateTime.formatIso(yield* DateTime.now);
      yield* withIncomingTx(
        sql`
          UPDATE bottega_project_move_incoming
          SET target_project_id = ${newProjectId},
              updated_at = ${idRecordedAt}
          WHERE move_id = ${input.moveId} AND target_project_id IS NULL
        `,
        input.moveId,
      );
    }

    // Apply mandatory settings, forced disables, quarantine, and Open Artifact registration BEFORE publishing the project.
    const whitelistedSettings = pickProjectMoveSettingsWhitelist(input.manifest.settingsWhitelist);
    yield* serverSettings
      .updateSettings({
        projectSettingsOverrides: {
          [newProjectId]: {
            ...whitelistedSettings,
            defaultAutoPull: false,
            defaultProjectScripts: [],
          },
        },
      })
      .pipe(
        Effect.mapError((cause) =>
          asProjectMoveError(
            cause,
            "internal_error",
            "Could not apply moved project settings whitelist",
            input.moveId,
          ),
        ),
      );

    const nowIso = DateTime.formatIso(yield* DateTime.now);
    yield* Effect.tryPromise({
      try: () =>
        writeProjectMoveQuarantine({
          baseDir: config.baseDir,
          projectId: newProjectId,
          moveId: input.moveId,
          finalDir: input.finalDir,
          deferredConfirmation: input.manifest.deferredConfirmation,
          createdAt: nowIso,
        }),
      catch: (cause) =>
        asProjectMoveError(
          cause,
          "internal_error",
          "Could not persist shared agent config quarantine record",
          input.moveId,
        ),
    });

    if (input.manifest.openArtifacts.length > 0) {
      yield* Effect.tryPromise({
        try: () =>
          registerMovedOpenArtifacts({
            openArtifactHome,
            finalDir: input.finalDir,
            records: input.manifest.openArtifacts,
          }),
        catch: (cause) =>
          asProjectMoveError(
            cause,
            "internal_error",
            "Could not register moved Open Artifacts",
            input.moveId,
          ),
      });
    }

    if (alreadyRegistered === undefined) {
      const displayTitle = yield* resolveDisplayTitle(
        input.manifest.project.title,
        input.manifest.sourceLabel,
      );
      const createdId = yield* projectService
        .create({
          commandId: CommandId.make(`project-move-import:${input.moveId}`),
          projectId: newProjectId,
          title: displayTitle,
          workspaceRoot: input.finalDir,
          deferProjectFolder: true,
        })
        .pipe(
          Effect.provideService(IncomingProjectCreateMoveId, input.moveId),
          Effect.map((project) => project.id),
          Effect.catchTags({
            ProjectConflictError: (conflict) =>
              conflict.conflictingProjectId === newProjectId
                ? Effect.succeed(newProjectId)
                : Effect.fail(
                    new ProjectMoveError({
                      code: "invalid_state",
                      message: `Target folder ${input.finalDir} is unexpectedly owned by project ${conflict.conflictingProjectId}.`,
                      moveId: input.moveId,
                    }),
                  ),
          }),
          Effect.mapError((cause) =>
            asProjectMoveError(
              cause,
              "internal_error",
              "Could not register moved project on target",
              input.moveId,
            ),
          ),
        );
      newProjectId = createdId;

      if (input.manifest.project.projectIcon !== null || input.manifest.project.pinnedAt !== null) {
        yield* projectService
          .update({
            commandId: CommandId.make(`project-move-import-meta:${input.moveId}`),
            projectId: newProjectId,
            ...(input.manifest.project.projectIcon === null
              ? {}
              : { projectIcon: input.manifest.project.projectIcon }),
            ...(input.manifest.project.pinnedAt === null ? {} : { pinned: true }),
          })
          .pipe(Effect.ignore);
      }
    }

    if (options.onCommitStage !== undefined) {
      yield* options.onCommitStage("after_registered", input.moveId);
    }

    const committedAt = DateTime.formatIso(yield* DateTime.now);
    yield* withIncomingTx(
      Effect.gen(function* () {
        yield* sql`
          DELETE FROM bottega_project_move_origin
          WHERE project_id = ${newProjectId}
             OR move_id = ${input.moveId}
             OR (source_environment_id = ${input.manifest.sourceEnvironmentId}
                 AND source_project_id = ${input.manifest.sourceProjectId})
        `;
        yield* sql`
          INSERT INTO bottega_project_move_origin (
            project_id, move_id, source_environment_id, source_label, source_project_id, moved_at
          ) VALUES (
            ${newProjectId},
            ${input.moveId},
            ${input.manifest.sourceEnvironmentId},
            ${input.manifest.sourceLabel},
            ${input.manifest.sourceProjectId},
            ${committedAt}
          )
        `;
        yield* sql`
          UPDATE bottega_project_move_incoming
          SET state = 'committed',
              target_project_id = ${newProjectId},
              final_dir = ${input.finalDir},
              error_code = NULL,
              error_message = NULL,
              updated_at = ${committedAt}
          WHERE move_id = ${input.moveId}
        `;
      }),
      input.moveId,
    );

    if (projectMoveFence !== undefined) {
      yield* projectMoveFence.releaseIncomingWorkspace(input.moveId);
    }

    yield* Effect.promise(() => removeMoveOwnerMarkerQuietly(input.finalDir, input.moveId));

    if (options.onCommitStage !== undefined) {
      yield* options.onCommitStage("after_committed", input.moveId);
    }

    if (openArtifact !== undefined) {
      yield* openArtifact.notifyLibrary();
    }
    yield* removeDirectoryQuietly(input.stagingDir);
    return newProjectId;
  });

  const executeCommit = Effect.fn("ProjectMoveReceiver.executeCommit")(function* (
    row: IncomingRow,
  ) {
    const moveId = ProjectMoveId.make(row.move_id);
    let reachedRenamedDir = false;
    const run = Effect.gen(function* () {
      const manifest = yield* Effect.try({
        try: () => parseManifestJson(row.manifest_json),
        catch: (cause) =>
          asProjectMoveError(
            cause,
            "invalid_manifest",
            "Stored incoming manifest is invalid",
            moveId,
          ),
      });
      if (row.staging_dir === null) {
        return yield* new ProjectMoveError({
          code: "invalid_state",
          message: "Staging directory missing for commit.",
          moveId,
        });
      }
      const chunkPaths = Array.from({ length: row.total_chunks }, (_, index) =>
        NodePath.join(row.staging_dir!, "chunks", `${index}.part`),
      );
      const unpackedDir = NodePath.join(row.staging_dir, "unpacked");
      yield* removeDirectoryQuietly(unpackedDir);

      yield* Effect.tryPromise({
        try: () =>
          unpackProjectArchive({
            source: { kind: "chunks", chunkPaths },
            targetDir: unpackedDir,
            manifest,
          }),
        catch: (cause) =>
          asProjectMoveError(
            cause,
            "invalid_archive",
            "Archive unpack or verification failed",
            moveId,
          ),
      });

      if (manifest.git.included) {
        yield* Effect.tryPromise({
          try: () => protectProjectFolder(unpackedDir),
          catch: (cause) =>
            asProjectMoveError(
              cause,
              "internal_error",
              "Could not protect moved project metadata folder",
              moveId,
            ),
        });
      }

      // Stamp ownership inside `unpackedDir` before reserving `finalDir` so crash recovery never adopts a foreign directory.
      yield* Effect.tryPromise({
        try: () => writeMoveOwnerMarker(unpackedDir, moveId),
        catch: (cause) =>
          asProjectMoveError(
            cause,
            "internal_error",
            "Could not write move ownership marker",
            moveId,
          ),
      });

      if (options.onCommitStage !== undefined) {
        yield* options.onCommitStage("before_dir_moved", moveId);
      }

      // Phase 1 of two-phase atomic commit: reserve `final_dir` + `target_project_id` and persist `dir_moved` inside one tx.
      const { finalDir, targetProjectId } = yield* reserveDirMovedInTx(
        moveId,
        manifest.project.title,
      );

      if (options.onCommitStage !== undefined) {
        yield* options.onCommitStage("after_dir_moved_persisted", moveId);
      }

      yield* Effect.tryPromise({
        try: async () => {
          await NodeFSP.mkdir(NodePath.dirname(finalDir), { recursive: true });
          await NodeFSP.rename(unpackedDir, finalDir);
        },
        catch: (cause) =>
          asProjectMoveError(
            cause,
            "internal_error",
            "Could not move unpacked project into place",
            moveId,
          ),
      });
      reachedRenamedDir = true;

      if (options.onCommitStage !== undefined) {
        yield* options.onCommitStage("after_dir_moved", moveId);
      }

      yield* finalizeDirMoved({
        moveId,
        finalDir,
        targetProjectId,
        manifest,
        stagingDir: row.staging_dir,
      });
    });

    yield* run.pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          const moveError = asProjectMoveError(
            error,
            "internal_error",
            "Target commit failed",
            moveId,
          );
          yield* Effect.logWarning("Project move commit failed on target", {
            moveId,
            code: moveError.code,
            message: moveError.message,
            reachedRenamedDir,
          });
          if (!reachedRenamedDir) {
            const failedAt = DateTime.formatIso(yield* DateTime.now);
            yield* withIncomingTx(
              sql`
                UPDATE bottega_project_move_incoming
                SET state = 'aborted',
                    error_code = ${moveError.code},
                    error_message = ${moveError.message},
                    updated_at = ${failedAt}
                WHERE move_id = ${moveId} AND state IN ('receiving', 'committing', 'dir_moved')
              `,
              moveId,
            ).pipe(Effect.ignore);
            if (projectMoveFence !== undefined) {
              yield* projectMoveFence.releaseIncomingWorkspace(moveId);
            }
            yield* removeDirectoryQuietly(row.staging_dir);
          }
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          commitFibers.delete(moveId);
        }),
      ),
    );
  });

  const commit: ProjectMoveReceiver["Service"]["commit"] = Effect.fn("ProjectMoveReceiver.commit")(
    function* (moveId) {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const decision = yield* withIncomingTx(
        Effect.gen(function* () {
          const row = yield* readIncomingRow(moveId);
          if (row === null) {
            return yield* new ProjectMoveError({
              code: "not_found",
              message: "Move session was not found.",
              moveId,
            });
          }
          if (row.state === "committed") {
            return {
              kind: "already_committed" as const,
              targetProjectId:
                row.target_project_id === null ? undefined : ProjectId.make(row.target_project_id),
            };
          }
          if (row.state === "aborted") {
            return yield* new ProjectMoveError({
              code: "move_tombstoned",
              message: "Move has already been aborted on target.",
              moveId,
            });
          }
          if (row.state === "committing" || row.state === "dir_moved") {
            return { kind: "already_committing" as const };
          }
          const received = new Set(parseReceivedChunks(row.received_chunks_json));
          for (let index = 0; index < row.total_chunks; index += 1) {
            if (!received.has(index)) {
              return yield* new ProjectMoveError({
                code: "incomplete_chunks",
                message: `Chunk ${index} of ${row.total_chunks} has not been uploaded.`,
                moveId,
              });
            }
          }
          yield* sql`
          UPDATE bottega_project_move_incoming
          SET state = 'committing',
              updated_at = ${nowIso}
          WHERE move_id = ${moveId} AND state = 'receiving'
        `;
          return {
            kind: "start_commit" as const,
            row: { ...row, state: "committing" as const, updated_at: nowIso },
          };
        }),
        moveId,
      );

      if (decision.kind === "already_committed") {
        return {
          httpStatus: 200 as const,
          response: {
            moveId,
            state: "committed" as const,
            ...(decision.targetProjectId === undefined
              ? {}
              : { targetProjectId: decision.targetProjectId }),
          },
        };
      }

      if (decision.kind === "start_commit") {
        const fiber = yield* Effect.forkIn(executeCommit(decision.row), serviceScope);
        commitFibers.set(moveId, fiber);
      }

      return {
        httpStatus: 202 as const,
        response: {
          moveId,
          state: "committing" as const,
        },
      };
    },
  );

  const getStatus: ProjectMoveReceiver["Service"]["getStatus"] = Effect.fn(
    "ProjectMoveReceiver.getStatus",
  )(function* (moveId) {
    const row = yield* readIncomingRow(moveId).pipe(NodeSqliteClient.readOnly);
    if (row === null) {
      return {
        moveId,
        state: "not_found",
      } satisfies ProjectMovePeerStatusResponse;
    }
    const receivedChunks = parseReceivedChunks(row.received_chunks_json);
    return {
      moveId,
      state: row.state,
      ...(row.target_project_id === null
        ? {}
        : { targetProjectId: ProjectId.make(row.target_project_id) }),
      ...(row.state === "receiving" ? { receivedChunks } : {}),
      ...(row.error_code === null ? {} : { errorCode: row.error_code as ProjectMoveErrorCode }),
      ...(row.error_message === null ? {} : { errorMessage: row.error_message }),
    } satisfies ProjectMovePeerStatusResponse;
  });

  const abort: ProjectMoveReceiver["Service"]["abort"] = Effect.fn("ProjectMoveReceiver.abort")(
    function* (moveId) {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const outcome = yield* withIncomingTx(
        Effect.gen(function* () {
          const row = yield* readIncomingRow(moveId);
          if (row === null) {
            yield* sql`
            INSERT INTO bottega_project_move_incoming (
              move_id, source_environment_id, source_label, source_project_id, source_title,
              state, staging_dir, final_dir, target_project_id, manifest_json,
              total_bytes, chunk_size, total_chunks, received_chunks_json,
              error_code, error_message, created_at, updated_at
            ) VALUES (
              ${moveId}, '', '', '', '',
              'aborted', NULL, NULL, NULL, '{}',
              0, ${PROJECT_MOVE_CHUNK_BYTES}, 0, '[]',
              'move_tombstoned', 'Aborted before init.', ${nowIso}, ${nowIso}
            )
          `;
            return {
              response: { moveId, state: "aborted" as const },
              stagingDirToClean: null as string | null,
            };
          }
          if (row.state === "committed") {
            return {
              response: {
                moveId,
                state: "committed" as const,
                ...(row.target_project_id === null
                  ? {}
                  : { targetProjectId: ProjectId.make(row.target_project_id) }),
              },
              stagingDirToClean: null as string | null,
            };
          }
          if (row.state === "committing" || row.state === "dir_moved") {
            return yield* new ProjectMoveError({
              code: "commit_in_progress",
              message: "Move commit is already in progress on target; keep polling status.",
              moveId,
            });
          }
          if (row.state === "aborted") {
            return {
              response: { moveId, state: "aborted" as const },
              stagingDirToClean: row.staging_dir,
            };
          }
          yield* sql`
          UPDATE bottega_project_move_incoming
          SET state = 'aborted',
              error_code = 'move_tombstoned',
              error_message = 'Aborted by source.',
              updated_at = ${nowIso}
          WHERE move_id = ${moveId} AND state = 'receiving'
        `;
          return {
            response: { moveId, state: "aborted" as const },
            stagingDirToClean: row.staging_dir,
          };
        }),
        moveId,
      );

      yield* removeDirectoryQuietly(outcome.stagingDirToClean);
      return outcome.response;
    },
  );

  const recoverIncomingOnStartup: ProjectMoveReceiver["Service"]["recoverIncomingOnStartup"] =
    Effect.gen(function* () {
      const pending = yield* sql<IncomingRow>`
        SELECT move_id, source_environment_id, source_label, source_project_id, source_title,
               state, staging_dir, final_dir, target_project_id, manifest_json,
               total_bytes, chunk_size, total_chunks, received_chunks_json,
               error_code, error_message, created_at, updated_at
        FROM bottega_project_move_incoming
        WHERE state IN ('receiving', 'committing', 'dir_moved')
      `.pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<IncomingRow>));

      const nowIso = DateTime.formatIso(yield* DateTime.now);
      for (const row of pending) {
        const moveId = ProjectMoveId.make(row.move_id);
        if (row.state === "receiving" || row.state === "committing") {
          yield* removeDirectoryQuietly(row.staging_dir);
          yield* withIncomingTx(
            sql`
              UPDATE bottega_project_move_incoming
              SET state = 'aborted',
                  error_code = 'invalid_state',
                  error_message = 'Incoming move interrupted by server restart.',
                  updated_at = ${nowIso}
              WHERE move_id = ${moveId} AND state IN ('receiving', 'committing')
            `,
            moveId,
          ).pipe(Effect.ignore);
          if (projectMoveFence !== undefined) {
            yield* projectMoveFence.releaseIncomingWorkspace(moveId);
          }
          continue;
        }

        if (row.final_dir !== null && NodeFS.existsSync(row.final_dir)) {
          const normalizedFinalDir = normalizePathSafe(row.final_dir);
          const ownedByMarker = isDirectoryOwnedByMoveSync(row.final_dir, moveId);
          const ownedByRegisteredProject =
            row.target_project_id !== null &&
            (yield* projectStore.get(ProjectId.make(row.target_project_id)).pipe(
              Effect.map(
                (opt) =>
                  Option.isSome(opt) &&
                  normalizePathSafe(opt.value.workspaceRoot) === normalizedFinalDir,
              ),
              Effect.orElseSucceed(() => false),
            ));
          if (ownedByMarker || ownedByRegisteredProject) {
            const manifest = yield* Effect.try({
              try: () => parseManifestJson(row.manifest_json),
              catch: () => null,
            }).pipe(Effect.orElseSucceed(() => null));
            if (manifest !== null) {
              yield* finalizeDirMoved({
                moveId,
                finalDir: row.final_dir,
                targetProjectId:
                  row.target_project_id === null ? null : ProjectId.make(row.target_project_id),
                manifest,
                stagingDir: row.staging_dir,
              }).pipe(
                Effect.catch((error) =>
                  Effect.logWarning("Failed to recover dir_moved project move on startup", {
                    moveId,
                    finalDir: row.final_dir,
                    error,
                  }),
                ),
              );
              continue;
            }
          }
        }

        yield* removeDirectoryQuietly(row.staging_dir);
        yield* withIncomingTx(
          sql`
            UPDATE bottega_project_move_incoming
            SET state = 'aborted',
                error_code = 'invalid_state',
                error_message = 'Moved directory missing or unowned on startup recovery.',
                updated_at = ${nowIso}
            WHERE move_id = ${moveId} AND state = 'dir_moved'
          `,
          moveId,
        ).pipe(Effect.ignore);
        if (projectMoveFence !== undefined) {
          yield* projectMoveFence.releaseIncomingWorkspace(moveId);
        }
      }
    }).pipe(Effect.withSpan("ProjectMoveReceiver.recoverIncomingOnStartup"));

  const listOrigins: ProjectMoveReceiver["Service"]["listOrigins"] = Effect.gen(function* () {
    const rows = yield* sql<OriginRow>`
      SELECT project_id, move_id, source_environment_id, source_label, source_project_id, moved_at
      FROM bottega_project_move_origin
      ORDER BY moved_at DESC
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError((cause) =>
        asProjectMoveError(cause, "internal_error", "Could not list project move origins"),
      ),
    );
    return rows.map((row): ProjectMoveOriginMapping => {
      const projectId = ProjectId.make(row.project_id);
      const quarantine = readProjectMoveQuarantineSync(config.baseDir, projectId);
      const deferredConfirmation = toOriginDeferredConfirmation(quarantine);
      return {
        projectId,
        moveId: ProjectMoveId.make(row.move_id),
        sourceEnvironmentId: EnvironmentId.make(row.source_environment_id),
        sourceLabel: row.source_label,
        sourceProjectId: ProjectId.make(row.source_project_id),
        movedAt: IsoDateTime.make(row.moved_at),
        ...(deferredConfirmation === undefined ? {} : { deferredConfirmation }),
      };
    });
  }).pipe(Effect.withSpan("ProjectMoveReceiver.listOrigins"));

  const awaitCommit: ProjectMoveReceiver["Service"]["awaitCommit"] = (moveId) =>
    Effect.suspend(() => {
      const fiber = commitFibers.get(moveId);
      return fiber === undefined ? Effect.void : Fiber.join(fiber);
    });

  return {
    capabilities,
    init,
    receiveChunk,
    commit,
    getStatus,
    abort,
    recoverIncomingOnStartup,
    listOrigins,
    awaitCommit,
  };
});

export const layer = Layer.effect(ProjectMoveReceiver, makeProjectMoveReceiver());

/**
 * [INPUT]: Filtered workspace scans, external VACUUM INTO database snapshots, cleaned `.git/` staging directories, `AppVersions.readCurrent`, `BaseTableIndex`, `node:sqlite`, `tar` Header/Parser primitives, and Bottega project move contracts.
 * [OUTPUT]: Streaming tar packer (`packProjectArchive`), sequential chunk stream adapter (`createChunkedArchiveStream`), and independent streaming security-hardened unpacker (`unpackProjectArchive`).
 * [POS]: Archive creation and target-side streaming extraction/verification for Bottega project move. Never reuses `HandoffScratch.unpack`, never reads live `data.db`/WAL sidecars, verifies SQLite integrity + published Apps + manifest invariants, requires fresh staging directories, and keeps target disk peak at 2.0x.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Streaming tar packing, chunked extraction, and read-only SQLite integrity checks require direct Node fs/stream/crypto/sqlite primitives.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeStream from "node:stream";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  PROJECT_MOVE_MAX_BYTES,
  PROJECT_MOVE_MAX_ENTRIES,
  ProjectMoveError,
  ProjectMoveManifest,
  type ProjectMoveId,
  type ProjectMoveRelativePath,
  type ProjectMoveSettingsWhitelist,
  type SanitizedOpenArtifactRecord,
} from "@t3tools/contracts/bottega";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as Tar from "tar";
import * as AppVersions from "../../apps/AppVersions.ts";
import { baseIndexMaxBytes, decodeBaseIndex } from "../../projectDb/tableIndex/BaseTableIndex.ts";
import {
  findCaseInsensitivePathCollisions,
  isSharedAgentConfigPath,
  scanProjectWorkspace,
  validateProjectMoveRelativePath,
  type ScanProjectWorkspaceResult,
} from "./filter.ts";
import {
  findDangerousGitConfigEntries,
  isForbiddenGitCheckpointPath,
  stripCheckpointPackedRefs,
} from "./gitClean.ts";
import { preflightProjectDbReadOnly } from "./preflightDb.ts";

const decodeManifest = Schema.decodeUnknownSync(ProjectMoveManifest);
const isProjectMoveError = Schema.is(ProjectMoveError);
const EPOCH_DATE = DateTime.toDate(DateTime.makeUnsafe(0));

const STREAM_CHUNK_BYTES = 64 * 1024;
const TAR_BLOCK_BYTES = 512;
const TAR_EOF_BYTES = 1_024;
const MAX_APP_POINTER_BYTES = 64;
const MAX_GIT_INSPECT_FILE_BYTES = 2 * 1024 * 1024;
const APP_ID_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;
const APP_CURRENT_PATH_PATTERN = /^\.bottega\/app-versions\/([^/]+)\/current$/i;

const READ_ONLY_NOFOLLOW_FLAGS =
  NodeFS.constants.O_RDONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0) |
  (NodeFS.constants.O_NONBLOCK ?? 0);

const CREATE_EXCLUSIVE_WRITE_FLAGS =
  NodeFS.constants.O_CREAT |
  NodeFS.constants.O_EXCL |
  NodeFS.constants.O_WRONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0);

const FORBIDDEN_SQLITE_SIDECARS: ReadonlySet<string> = new Set([
  ".bottega/data.db-wal",
  ".bottega/data.db-shm",
  ".bottega/data.db-journal",
]);

export interface PackProjectArchiveDatabaseInput {
  readonly hasDatabase: boolean;
  /** External VACUUM INTO snapshot path packed as `.bottega/data.db` when `hasDatabase` is true. */
  readonly snapshotPath?: string;
  readonly pinnedTables: readonly {
    readonly name: string;
    readonly tableId?: string;
  }[];
}

export interface PackProjectArchiveGitInput {
  readonly included: boolean;
  readonly strippedForGitlessTarget: boolean;
  readonly strippedCheckpointRefs: number;
  /** Cleaned staged `.git` directory produced by `stageCleanGitDirectory` when `included` is true. */
  readonly stagedGitDir: string | null;
}

export interface PackProjectArchiveOptions {
  readonly workspaceRoot: string;
  readonly outputTarPath: string;
  readonly moveId: ProjectMoveId;
  readonly sourceEnvironmentId: EnvironmentId;
  readonly sourceLabel: string;
  readonly sourceProjectId: ProjectId;
  readonly project: ProjectMoveManifest["project"];
  readonly database: PackProjectArchiveDatabaseInput;
  readonly git: PackProjectArchiveGitInput;
  readonly openArtifacts: readonly SanitizedOpenArtifactRecord[];
  readonly settingsWhitelist: ProjectMoveSettingsWhitelist;
  readonly deferredConfirmation: Omit<
    ProjectMoveManifest["deferredConfirmation"],
    "sharedAgentConfigPaths"
  >;
  /** Optional pre-computed workspace scan from `scanProjectWorkspace`. */
  readonly scan?: ScanProjectWorkspaceResult;
  readonly maxBytes?: number;
  readonly maxEntries?: number;
}

export interface PackProjectArchiveResult {
  readonly tarPath: string;
  readonly manifest: ProjectMoveManifest;
  readonly entryCount: number;
}

export type ProjectMoveArchiveSource =
  | { readonly kind: "chunks"; readonly chunkPaths: readonly string[] }
  | { readonly kind: "stream"; readonly stream: NodeStream.Readable };

export interface UnpackProjectArchiveOptions {
  readonly source: ProjectMoveArchiveSource;
  readonly targetDir: string;
  readonly manifest: ProjectMoveManifest;
  readonly maxBytes?: number;
  readonly maxEntries?: number;
}

export interface UnpackProjectArchiveResult {
  readonly targetDir: string;
  readonly fileCount: number;
  readonly directoryCount: number;
  readonly entryCount: number;
  readonly totalExtractedBytes: number;
  readonly totalStreamBytes: number;
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isGitPath(rel: string): boolean {
  const lower = rel.toLowerCase();
  return lower === ".git" || lower.startsWith(".git/");
}

function errorCodeOf(cause: unknown): string | undefined {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    const code = (cause as { readonly code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

async function sha256FileNoFollow(filePath: string): Promise<string> {
  let handle: NodeFSP.FileHandle | undefined;
  try {
    handle = await NodeFSP.open(filePath, READ_ONLY_NOFOLLOW_FLAGS);
    const stat = await handle.stat();
    if (!stat.isFile()) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `Expected regular file at ${filePath}.`,
      });
    }
    const hash = NodeCrypto.createHash("sha256");
    const buf = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
    let pos = 0;
    while (true) {
      const { bytesRead } = await handle.read(buf, 0, buf.byteLength, pos);
      if (bytesRead === 0) break;
      pos += bytesRead;
      hash.update(buf.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function formatPaxRecord(key: string, value: string): string {
  const suffix = ` ${key}=${value}\n`;
  const suffixBytes = Buffer.byteLength(suffix, "utf8");
  let digits = String(suffixBytes).length;
  let total = digits + suffixBytes;
  while (String(total).length !== digits) {
    digits = String(total).length;
    total = digits + suffixBytes;
  }
  return `${total}${suffix}`;
}

function encodeSafePaxHeader(fields: { readonly path?: string; readonly size?: number }): Buffer {
  let body = "";
  if (fields.path !== undefined) {
    body += formatPaxRecord("path", fields.path);
  }
  if (fields.size !== undefined) {
    body += formatPaxRecord("size", String(fields.size));
  }
  if (body.length === 0) {
    return Buffer.alloc(0);
  }
  const bodyBuf = Buffer.from(body, "utf8");
  const totalBlocks = 1 + Math.ceil(bodyBuf.byteLength / TAR_BLOCK_BYTES);
  const out = Buffer.alloc(totalBlocks * TAR_BLOCK_BYTES, 0);
  const header = new Tar.Header({
    path: "PaxHeader/entry",
    mode: 0o644,
    size: bodyBuf.byteLength,
    type: "ExtendedHeader",
    mtime: EPOCH_DATE,
    uid: 0,
    gid: 0,
    uname: "",
    gname: "",
  });
  header.encode(out, 0);
  bodyBuf.copy(out, TAR_BLOCK_BYTES);
  return out;
}

function encodeTarEntryHeader(options: {
  readonly archivePath: string;
  readonly type: "File" | "Directory";
  readonly mode: number;
  readonly size: number;
  readonly mtime: Date;
}): Buffer {
  const cleanMode = options.mode & 0o777;
  const pathByteLength = Buffer.byteLength(options.archivePath, "utf8");
  const isPureAscii = pathByteLength === options.archivePath.length;
  const needsPaxPath = !isPureAscii || pathByteLength >= 100;
  const needsPaxSize = options.size > 0o77777777777;

  // When PAX provides `path`, use a short ASCII placeholder with no USTAR prefix so decoders
  // never prepend a USTAR prefix onto the PAX path or split multi-byte UTF-8 sequences.
  const ustarPath = needsPaxPath
    ? options.type === "Directory"
      ? "./pax/"
      : "./pax"
    : options.archivePath;

  const header = new Tar.Header({
    path: ustarPath,
    mode: cleanMode,
    size: options.size,
    type: options.type,
    mtime: options.mtime,
    uid: 0,
    gid: 0,
    uname: "",
    gname: "",
  });
  header.encode();
  const block = header.block!;

  if (needsPaxPath || needsPaxSize || header.needPax) {
    const paxBuf = encodeSafePaxHeader({
      ...(needsPaxPath || header.needPax ? { path: options.archivePath } : {}),
      ...(needsPaxSize ? { size: options.size } : {}),
    });
    return Buffer.concat([paxBuf, block]);
  }
  return block;
}

async function writeAllToHandle(handle: NodeFSP.FileHandle, data: Uint8Array): Promise<void> {
  let offset = 0;
  while (offset < data.byteLength) {
    const { bytesWritten } = await handle.write(data, offset, data.byteLength - offset);
    if (bytesWritten <= 0) {
      throw new ProjectMoveError({
        code: "internal_error",
        message: "Failed to write unpacked file bytes to disk.",
      });
    }
    offset += bytesWritten;
  }
}

async function ensureWritableTree(dirPath: string): Promise<void> {
  async function walk(current: string): Promise<void> {
    let st: NodeFS.Stats;
    try {
      st = await NodeFSP.lstat(current);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      await NodeFSP.chmod(current, 0o700).catch(() => undefined);
      const entries = await NodeFSP.readdir(current).catch(() => []);
      for (const entry of entries) {
        await walk(NodePath.join(current, entry));
      }
    } else if (st.isFile()) {
      await NodeFSP.chmod(current, 0o600).catch(() => undefined);
    }
  }
  await walk(dirPath);
}

async function removeTreeSafely(dirPath: string): Promise<void> {
  await ensureWritableTree(dirPath).catch(() => undefined);
  await NodeFSP.rm(dirPath, { recursive: true, force: true }).catch(() => undefined);
}

interface PackEntrySource {
  readonly rel: ProjectMoveRelativePath;
  readonly absPath: string;
}

async function collectStagedGitEntries(stagedGitDir: string): Promise<{
  readonly directories: readonly { readonly rel: ProjectMoveRelativePath; readonly mode: number }[];
  readonly files: readonly PackEntrySource[];
}> {
  const directories: Array<{ readonly rel: ProjectMoveRelativePath; readonly mode: number }> = [];
  const files: PackEntrySource[] = [];

  const rootStat = await NodeFSP.lstat(stagedGitDir);
  if (!rootStat.isDirectory()) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: "Staged .git path is not a regular directory.",
    });
  }
  directories.push({ rel: ".git" as ProjectMoveRelativePath, mode: rootStat.mode & 0o777 });

  async function walk(subDir: string): Promise<void> {
    const absDir = subDir ? NodePath.join(stagedGitDir, subDir) : stagedGitDir;
    const names = (await NodeFSP.readdir(absDir)).sort(compareCodeUnits);
    for (const name of names) {
      const subRel = subDir ? `${subDir}/${name}` : name;
      const rel = `.git/${subRel}`;
      const absPath = NodePath.join(absDir, name);
      const st = await NodeFSP.lstat(absPath);

      if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) {
        continue;
      }

      const lower = rel.toLowerCase();
      if (lower === ".git/hooks" || lower.startsWith(".git/hooks/")) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Staged .git still contains forbidden hooks path: ${rel}`,
        });
      }
      if (isForbiddenGitCheckpointPath(rel)) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Staged .git still contains forbidden checkpoint artifact: ${rel}`,
        });
      }
      if (
        lower === ".git/config.worktree" ||
        lower === ".git/worktrees" ||
        lower.startsWith(".git/worktrees/")
      ) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Staged .git still contains forbidden worktree metadata: ${rel}`,
        });
      }

      const validated = validateProjectMoveRelativePath(rel);
      if (validated === null) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Staged .git contains an unsafe path: ${rel}`,
        });
      }

      if (st.isDirectory()) {
        directories.push({ rel: validated, mode: st.mode & 0o777 });
        await walk(subRel);
      } else {
        files.push({ rel: validated, absPath });
      }
    }
  }

  await walk("");
  return { directories, files };
}

/**
 * Streams filtered files, external `VACUUM INTO` DB snapshot, and cleaned `.git/` into an
 * uncompressed POSIX tar archive, returning a validated `ProjectMoveManifest`.
 * @public
 */
export async function packProjectArchive(
  options: PackProjectArchiveOptions,
): Promise<PackProjectArchiveResult> {
  const maxBytes = options.maxBytes ?? PROJECT_MOVE_MAX_BYTES;
  const maxEntries = options.maxEntries ?? PROJECT_MOVE_MAX_ENTRIES;

  if (options.database.hasDatabase && !options.database.snapshotPath) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: "database.snapshotPath is required when database.hasDatabase is true.",
    });
  }
  if (!options.database.hasDatabase && options.database.snapshotPath) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: "database.snapshotPath must be omitted when database.hasDatabase is false.",
    });
  }
  if (options.git.included && !options.git.stagedGitDir) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: "git.stagedGitDir is required when git.included is true.",
    });
  }
  if (options.git.included && options.git.strippedForGitlessTarget) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: "git cannot be both included and strippedForGitlessTarget.",
    });
  }

  const scan =
    options.scan ?? (await scanProjectWorkspace(options.workspaceRoot, { stripGit: true }));
  if (scan.nestedBottegaProjectPaths.length > 0) {
    throw new ProjectMoveError({
      code: "preflight_blocked",
      message: `Nested Bottega projects cannot be packed: ${scan.nestedBottegaProjectPaths.join(", ")}`,
    });
  }
  if (scan.unsafePaths.length > 0) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: `Workspace contains cross-platform unsafe paths: ${scan.unsafePaths.join(", ")}`,
    });
  }
  if (scan.caseCollisions.length > 0) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: `Workspace contains case-insensitive path collisions: ${scan.caseCollisions.map((c) => c.paths.join(" <-> ")).join(", ")}`,
    });
  }
  if (scan.hasGit && !options.git.included && !options.git.strippedForGitlessTarget) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: "Workspace contains .git but git is neither included nor explicitly stripped.",
    });
  }

  const dirModes = new Map<ProjectMoveRelativePath, number>();
  for (const dir of scan.directories) {
    if (isGitPath(dir)) {
      if (
        (dir !== ".git" && !dir.startsWith(".git/")) ||
        (!options.git.included && !options.git.strippedForGitlessTarget)
      ) {
        throw new ProjectMoveError({
          code: "invalid_request",
          message: `Unaccounted reserved Git path cannot be excluded: ${dir}`,
        });
      }
      continue;
    }
    const st = await NodeFSP.lstat(NodePath.join(options.workspaceRoot, dir));
    dirModes.set(dir, st.mode & 0o777);
  }
  if (options.database.hasDatabase) {
    const bottegaDir = ".bottega" as ProjectMoveRelativePath;
    if (!dirModes.has(bottegaDir)) {
      dirModes.set(bottegaDir, 0o755);
    }
  }

  const fileSources = new Map<ProjectMoveRelativePath, string>();
  for (const file of scan.files) {
    if (isGitPath(file.path)) {
      if (
        !file.path.startsWith(".git/") ||
        (!options.git.included && !options.git.strippedForGitlessTarget)
      ) {
        throw new ProjectMoveError({
          code: "invalid_request",
          message: `Unaccounted reserved Git path cannot be excluded: ${file.path}`,
        });
      }
      continue;
    }
    if (file.path.toLowerCase() === ".bottega/data.db") {
      if (file.path !== ".bottega/data.db" || !options.database.hasDatabase) {
        throw new ProjectMoveError({
          code: "invalid_request",
          message: `Unaccounted reserved database path cannot be excluded: ${file.path}`,
        });
      }
      // Never read the live active database directly; only the external VACUUM INTO snapshot is packed.
      continue;
    }
    if (FORBIDDEN_SQLITE_SIDECARS.has(file.path.toLowerCase())) {
      continue;
    }
    fileSources.set(file.path, NodePath.join(options.workspaceRoot, file.path));
  }

  if (options.database.hasDatabase && options.database.snapshotPath) {
    fileSources.set(".bottega/data.db" as ProjectMoveRelativePath, options.database.snapshotPath);
  }

  if (options.git.included && options.git.stagedGitDir) {
    const stagedGit = await collectStagedGitEntries(options.git.stagedGitDir);
    for (const dir of stagedGit.directories) {
      dirModes.set(dir.rel, dir.mode);
    }
    for (const file of stagedGit.files) {
      fileSources.set(file.rel, file.absPath);
    }
  }

  const sortedDirs = [...dirModes.keys()].sort(compareCodeUnits);
  const sortedFiles = [...fileSources.keys()].sort(compareCodeUnits);
  const entryCount = sortedDirs.length + sortedFiles.length;

  if (entryCount > maxEntries) {
    throw new ProjectMoveError({
      code: "too_large",
      message: `Project archive exceeds maximum entry count (${entryCount} > ${maxEntries}).`,
    });
  }

  const combinedCollisions = findCaseInsensitivePathCollisions([...sortedDirs, ...sortedFiles]);
  if (combinedCollisions.length > 0) {
    throw new ProjectMoveError({
      code: "invalid_request",
      message: `Archive contains case-insensitive path collisions: ${combinedCollisions.map((c) => c.paths.join(" <-> ")).join(", ")}`,
    });
  }

  await NodeFSP.mkdir(NodePath.dirname(options.outputTarPath), { recursive: true, mode: 0o700 });
  let createdOutputTar = false;
  let outHandle: NodeFSP.FileHandle | undefined;
  try {
    outHandle = await NodeFSP.open(options.outputTarPath, CREATE_EXCLUSIVE_WRITE_FLAGS, 0o600);
    createdOutputTar = true;
  } catch (cause) {
    if (errorCodeOf(cause) === "EEXIST") {
      throw new ProjectMoveError({
        code: "invalid_request",
        message: "Output archive path already exists; provide a fresh staging path.",
      });
    }
    throw new ProjectMoveError({
      code: "internal_error",
      message: `Failed to create output archive: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }

  let totalArchiveBytes = 0;
  const manifestFiles: Array<{
    readonly path: ProjectMoveRelativePath;
    readonly sizeBytes: number;
    readonly sha256: string;
    readonly mode: number;
  }> = [];
  const packedMetaByPath = new Map<
    string,
    { readonly sha256: string; readonly sizeBytes: number }
  >();
  const appPointerContent = new Map<string, string | null>();

  const writeChecked = async (buf: Uint8Array) => {
    totalArchiveBytes += buf.byteLength;
    if (totalArchiveBytes + TAR_EOF_BYTES > maxBytes) {
      throw new ProjectMoveError({
        code: "too_large",
        message: `Project archive exceeds maximum size of ${maxBytes} bytes.`,
      });
    }
    await writeAllToHandle(outHandle!, buf);
  };

  try {
    // Emit root directory entry first so the archive always starts with "./".
    await writeChecked(
      encodeTarEntryHeader({
        archivePath: "./",
        type: "Directory",
        mode: 0o755,
        size: 0,
        mtime: EPOCH_DATE,
      }),
    );

    for (const dir of sortedDirs) {
      await writeChecked(
        encodeTarEntryHeader({
          archivePath: `./${dir}/`,
          type: "Directory",
          mode: dirModes.get(dir) ?? 0o755,
          size: 0,
          mtime: EPOCH_DATE,
        }),
      );
    }

    const readBuffer = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
    const zeroPad = Buffer.alloc(TAR_BLOCK_BYTES, 0);

    for (const rel of sortedFiles) {
      const absPath = fileSources.get(rel)!;
      const appCurrentMatch = APP_CURRENT_PATH_PATTERN.exec(rel);

      let handle: NodeFSP.FileHandle | undefined;
      try {
        handle = await NodeFSP.open(absPath, READ_ONLY_NOFOLLOW_FLAGS);
        const stat = await handle.stat();
        if (!stat.isFile()) {
          throw new ProjectMoveError({
            code: "workspace_modified",
            message: `Expected regular file while packing ${rel}.`,
          });
        }
        const sizeBytes = stat.size;
        const cleanMode = stat.mode & 0o777;
        const headerBuf = encodeTarEntryHeader({
          archivePath: `./${rel}`,
          type: "File",
          mode: cleanMode,
          size: sizeBytes,
          mtime: stat.mtime,
        });
        const padBytes = (TAR_BLOCK_BYTES - (sizeBytes % TAR_BLOCK_BYTES)) % TAR_BLOCK_BYTES;

        // Fail fast before writing a giant file's header or body if it cannot fit within maxBytes.
        if (
          totalArchiveBytes + headerBuf.byteLength + sizeBytes + padBytes + TAR_EOF_BYTES >
          maxBytes
        ) {
          throw new ProjectMoveError({
            code: "too_large",
            message: `Project archive exceeds maximum size of ${maxBytes} bytes.`,
          });
        }

        await writeChecked(headerBuf);

        const hash = NodeCrypto.createHash("sha256");
        const capturePointer = appCurrentMatch !== null && sizeBytes <= MAX_APP_POINTER_BYTES;
        const capturedChunks: Buffer[] = [];
        let readTotal = 0;

        while (true) {
          const { bytesRead } = await handle.read(readBuffer, 0, readBuffer.byteLength, readTotal);
          if (bytesRead === 0) break;
          readTotal += bytesRead;
          if (readTotal > sizeBytes) {
            throw new ProjectMoveError({
              code: "workspace_modified",
              message: `File grew while packing: ${rel}`,
            });
          }
          const slice = readBuffer.subarray(0, bytesRead);
          hash.update(slice);
          if (capturePointer) {
            capturedChunks.push(Buffer.from(slice));
          }
          await writeChecked(slice);
        }

        if (readTotal !== sizeBytes) {
          throw new ProjectMoveError({
            code: "workspace_modified",
            message: `File shrank while packing: ${rel}`,
          });
        }

        if (padBytes > 0) {
          await writeChecked(zeroPad.subarray(0, padBytes));
        }

        const sha256 = hash.digest("hex");
        manifestFiles.push({
          path: rel,
          sizeBytes,
          sha256,
          mode: cleanMode,
        });
        packedMetaByPath.set(rel, { sha256, sizeBytes });

        if (appCurrentMatch !== null) {
          appPointerContent.set(
            appCurrentMatch[1]!,
            capturePointer ? Buffer.concat(capturedChunks).toString("utf8").trim() : null,
          );
        }
      } finally {
        await handle?.close().catch(() => undefined);
      }
    }

    // Write standard 1024-byte EOF trailer.
    totalArchiveBytes += TAR_EOF_BYTES;
    if (totalArchiveBytes > maxBytes) {
      throw new ProjectMoveError({
        code: "too_large",
        message: `Project archive exceeds maximum size of ${maxBytes} bytes.`,
      });
    }
    await writeAllToHandle(outHandle, Buffer.alloc(TAR_EOF_BYTES, 0));
    await outHandle.close();
    outHandle = undefined;

    // Validate every published App using AppVersions.readCurrent so broken publications fail loudly
    // instead of silently disappearing from `publishedApps`.
    const publishedApps: Array<{
      readonly appId: string;
      readonly currentLabel: string;
      readonly entry: ProjectMoveRelativePath;
      readonly manifestSha256: string;
      readonly entrySha256: string;
    }> = [];

    for (const [appId, packedCurrentLabel] of [...appPointerContent.entries()].sort(([a], [b]) =>
      compareCodeUnits(a, b),
    )) {
      if (!APP_ID_PATTERN.test(appId) || appId.startsWith("bottega.") || !packedCurrentLabel) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Published App "${appId}" has an invalid ID or current version pointer.`,
        });
      }

      let current: Awaited<ReturnType<typeof AppVersions.readCurrent>>;
      try {
        current = await AppVersions.readCurrent(options.workspaceRoot, appId);
      } catch (cause) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Published App "${appId}" failed validation: ${cause instanceof Error ? cause.message : String(cause)}`,
        });
      }
      if (current === undefined) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Published App "${appId}" references a missing current version directory.`,
        });
      }

      const currentLabel = NodePath.basename(current.directory);
      if (currentLabel !== packedCurrentLabel) {
        throw new ProjectMoveError({
          code: "workspace_modified",
          message: `Published App "${appId}" changed while packing (${packedCurrentLabel} -> ${currentLabel}).`,
        });
      }

      const entryPath = validateProjectMoveRelativePath(current.manifest.entry);
      if (entryPath === null) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Published App "${appId}" has an unsafe entry path: ${current.manifest.entry}`,
        });
      }

      const versionRel = `.bottega/app-versions/${appId}/${currentLabel}/version.json`;
      const manifestRel = `.bottega/app-versions/${appId}/${currentLabel}/app.json`;
      const entryRel = `.bottega/app-versions/${appId}/${currentLabel}/${entryPath}`;
      const versionFileMeta = packedMetaByPath.get(versionRel);
      const manifestFileMeta = packedMetaByPath.get(manifestRel);
      const entryFileMeta = packedMetaByPath.get(entryRel);
      if (!versionFileMeta || !manifestFileMeta || !entryFileMeta) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `Published App "${appId}" is missing packed bundle files for version ${currentLabel}.`,
        });
      }

      const [diskVersionSha, diskManifestSha, diskEntrySha] = await Promise.all([
        sha256FileNoFollow(NodePath.join(current.directory, "version.json")),
        sha256FileNoFollow(NodePath.join(current.directory, "app.json")),
        sha256FileNoFollow(NodePath.join(current.directory, ...entryPath.split("/"))),
      ]);
      if (
        diskVersionSha !== versionFileMeta.sha256 ||
        diskManifestSha !== manifestFileMeta.sha256 ||
        diskEntrySha !== entryFileMeta.sha256
      ) {
        throw new ProjectMoveError({
          code: "workspace_modified",
          message: `Published App "${appId}" bundle changed while packing.`,
        });
      }

      publishedApps.push({
        appId,
        currentLabel,
        entry: entryPath,
        manifestSha256: manifestFileMeta.sha256,
        entrySha256: entryFileMeta.sha256,
      });
    }

    const dbMeta = options.database.hasDatabase
      ? packedMetaByPath.get(".bottega/data.db")
      : undefined;
    if (options.database.hasDatabase && !dbMeta) {
      throw new ProjectMoveError({
        code: "internal_error",
        message: "Expected .bottega/data.db snapshot to be included in packed files.",
      });
    }

    // Derive sharedAgentConfigPaths directly from the exact packed files so no packed config can
    // bypass deferred confirmation on the target host.
    const packedSharedAgentConfigPaths = sortedFiles.filter((rel) => isSharedAgentConfigPath(rel));

    const manifest = decodeManifest({
      version: 1,
      moveId: options.moveId,
      sourceEnvironmentId: options.sourceEnvironmentId,
      sourceLabel: options.sourceLabel,
      sourceProjectId: options.sourceProjectId,
      project: options.project,
      database: options.database.hasDatabase
        ? {
            hasDatabase: true,
            sha256: dbMeta!.sha256,
            sizeBytes: dbMeta!.sizeBytes,
            pinnedTables: options.database.pinnedTables,
          }
        : {
            hasDatabase: false,
            pinnedTables: options.database.pinnedTables,
          },
      git: {
        included: options.git.included,
        strippedForGitlessTarget: options.git.strippedForGitlessTarget,
        strippedCheckpointRefs: options.git.strippedCheckpointRefs,
      },
      publishedApps,
      openArtifacts: options.openArtifacts,
      settingsWhitelist: options.settingsWhitelist,
      deferredConfirmation: {
        disabledScripts: options.deferredConfirmation.disabledScripts,
        hadAutoPull: options.deferredConfirmation.hadAutoPull,
        sharedAgentConfigPaths: packedSharedAgentConfigPaths,
      },
      files: manifestFiles,
      totalArchiveBytes,
    });

    return {
      tarPath: options.outputTarPath,
      manifest,
      entryCount,
    };
  } catch (cause) {
    if (outHandle !== undefined) {
      await outHandle.close().catch(() => undefined);
      outHandle = undefined;
    }
    if (createdOutputTar) {
      await NodeFSP.rm(options.outputTarPath, { force: true }).catch(() => undefined);
    }
    if (isProjectMoveError(cause)) {
      throw cause;
    }
    throw new ProjectMoveError({
      code: "internal_error",
      message: `Failed to pack project archive: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }
}

/**
 * Chains ordered chunk files into a single sequential Readable stream without concatenating them
 * on disk or buffering the archive in memory. Closes each chunk handle deterministically on abort.
 * @public
 */
export function createChunkedArchiveStream(chunkPaths: readonly string[]): NodeStream.Readable {
  return NodeStream.Readable.from(
    (async function* () {
      const readBuffer = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
      for (const chunkPath of chunkPaths) {
        const handle = await NodeFSP.open(chunkPath, READ_ONLY_NOFOLLOW_FLAGS);
        try {
          let position = 0;
          while (true) {
            const { bytesRead } = await handle.read(readBuffer, 0, readBuffer.byteLength, position);
            if (bytesRead === 0) break;
            position += bytesRead;
            yield Buffer.from(readBuffer.subarray(0, bytesRead));
          }
        } finally {
          await handle.close().catch(() => undefined);
        }
      }
    })(),
  );
}

function detectCompressedMagic(prefix: Buffer): string | null {
  if (prefix.byteLength >= 2 && prefix[0] === 0x1f && prefix[1] === 0x8b) {
    return "gzip";
  }
  if (prefix.byteLength >= 3 && prefix[0] === 0x42 && prefix[1] === 0x5a && prefix[2] === 0x68) {
    return "bzip2";
  }
  if (
    prefix.byteLength >= 4 &&
    prefix[0] === 0x28 &&
    prefix[1] === 0xb5 &&
    prefix[2] === 0x2f &&
    prefix[3] === 0xfd
  ) {
    return "zstd";
  }
  if (
    prefix.byteLength >= 4 &&
    prefix[0] === 0x50 &&
    prefix[1] === 0x4b &&
    prefix[2] === 0x03 &&
    prefix[3] === 0x04
  ) {
    return "zip";
  }
  if (
    prefix.byteLength >= 6 &&
    prefix[0] === 0xfd &&
    prefix[1] === 0x37 &&
    prefix[2] === 0x7a &&
    prefix[3] === 0x58 &&
    prefix[4] === 0x5a &&
    prefix[5] === 0x00
  ) {
    return "xz";
  }
  return null;
}

type ValidatedEntryPath =
  | { readonly ok: true; readonly rel: string; readonly isRoot: boolean }
  | { readonly ok: false; readonly reason: string };

function validateUnpackEntryPath(
  rawName: string,
  entryType: "File" | "Directory",
): ValidatedEntryPath {
  if (rawName.includes("\0")) {
    return { ok: false, reason: "nul_byte" };
  }
  if (rawName.startsWith("/") || rawName.startsWith("\\") || /^[A-Za-z]:/.test(rawName)) {
    return { ok: false, reason: "absolute_path" };
  }
  if (rawName.includes("\\")) {
    return { ok: false, reason: "backslash" };
  }

  if (entryType === "Directory" && (rawName === "./" || rawName === ".")) {
    return { ok: true, rel: "", isRoot: true };
  }
  if (entryType === "File" && rawName.endsWith("/")) {
    return { ok: false, reason: "file_trailing_slash" };
  }

  let normalized = rawName.startsWith("./") ? rawName.slice(2) : rawName;
  if (entryType === "Directory" && normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  if (normalized.length === 0) {
    return { ok: false, reason: "empty_path" };
  }
  if (normalized.length > 4_096) {
    return { ok: false, reason: "path_too_long" };
  }

  const segments = normalized.split("/");
  for (const segment of segments) {
    if (segment.length === 0) {
      return { ok: false, reason: "empty_segment" };
    }
    if (segment === "." || segment === "..") {
      return { ok: false, reason: `path_traversal:${segment}` };
    }
    if (segment.trim().length === 0) {
      return { ok: false, reason: "blank_segment" };
    }
    if (segment.includes(":")) {
      return { ok: false, reason: "colon_in_path" };
    }
  }

  const lower = normalized.toLowerCase();
  if (lower === ".git/hooks" || lower.startsWith(".git/hooks/")) {
    return { ok: false, reason: "forbidden_git_hooks" };
  }
  if (isForbiddenGitCheckpointPath(normalized)) {
    return { ok: false, reason: "forbidden_git_checkpoints" };
  }
  if (
    lower === ".git/config.worktree" ||
    lower === ".git/worktrees" ||
    lower.startsWith(".git/worktrees/")
  ) {
    return { ok: false, reason: "forbidden_git_worktree_metadata" };
  }
  if (FORBIDDEN_SQLITE_SIDECARS.has(lower)) {
    return { ok: false, reason: `forbidden_sqlite_sidecar:${normalized}` };
  }

  return { ok: true, rel: normalized, isRoot: false };
}

async function verifyUnpackedDatabase(
  resolvedTargetDir: string,
  manifest: ProjectMoveManifest,
  unpackedFiles: ReadonlyMap<
    string,
    { readonly sizeBytes: number; readonly sha256: string; readonly mode: number }
  >,
): Promise<void> {
  if (!manifest.database.hasDatabase) {
    for (const rel of unpackedFiles.keys()) {
      if (rel.toLowerCase() === ".bottega/data.db") {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `unexpected_database_file:${rel}`,
        });
      }
    }
    const preflight = await preflightProjectDbReadOnly(resolvedTargetDir);
    if (preflight.status !== "blank_never_used_base") {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `invalid_database_state:${preflight.status}`,
      });
    }
    return;
  }

  const dbPath = NodePath.join(resolvedTargetDir, ".bottega", "data.db");
  let db: NodeSqlite.DatabaseSync | undefined;
  try {
    db = new NodeSqlite.DatabaseSync(dbPath, { readOnly: true });
    const integrityRows = db.prepare("PRAGMA integrity_check;").all() as Array<{
      readonly integrity_check?: unknown;
    }>;
    if (integrityRows.length !== 1 || integrityRows[0]?.integrity_check !== "ok") {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: "database_integrity_check_failed",
      });
    }

    const metaTable = db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = '_bottega_tables';")
      .get();
    if (!metaTable) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: "database_missing_base_metadata:_bottega_tables",
      });
    }
    db.prepare("SELECT name, description FROM _bottega_tables;").all();
  } catch (cause) {
    if (isProjectMoveError(cause)) throw cause;
    throw new ProjectMoveError({
      code: "invalid_archive",
      message: `invalid_database_snapshot:${cause instanceof Error ? cause.message : String(cause)}`,
    });
  } finally {
    db?.close();
  }

  const baseIndexRel = [...unpackedFiles.keys()].find(
    (rel) => rel.toLowerCase() === ".bottega/base-index.json",
  );
  if (baseIndexRel !== undefined) {
    const indexPath = NodePath.join(resolvedTargetDir, ...baseIndexRel.split("/"));
    let handle: NodeFSP.FileHandle | undefined;
    try {
      handle = await NodeFSP.open(indexPath, READ_ONLY_NOFOLLOW_FLAGS);
      const st = await handle.stat();
      if (!st.isFile() || st.size > baseIndexMaxBytes) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: "invalid_base_index_size",
        });
      }
      decodeBaseIndex(await handle.readFile("utf8"));
    } catch (cause) {
      if (isProjectMoveError(cause)) throw cause;
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `invalid_base_index:${cause instanceof Error ? cause.message : String(cause)}`,
      });
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }
}

async function verifyUnpackedPublishedApps(
  resolvedTargetDir: string,
  manifest: ProjectMoveManifest,
  unpackedFiles: ReadonlyMap<
    string,
    { readonly sizeBytes: number; readonly sha256: string; readonly mode: number }
  >,
): Promise<void> {
  const unpackedAppIds = new Set<string>();
  for (const rel of unpackedFiles.keys()) {
    const match = APP_CURRENT_PATH_PATTERN.exec(rel);
    if (match?.[1]) {
      unpackedAppIds.add(match[1]);
    }
  }

  const manifestAppIds = new Set<string>();
  for (const expectedApp of manifest.publishedApps) {
    if (manifestAppIds.has(expectedApp.appId)) {
      throw new ProjectMoveError({
        code: "invalid_manifest",
        message: `duplicate_published_app:${expectedApp.appId}`,
      });
    }
    manifestAppIds.add(expectedApp.appId);

    if (!unpackedAppIds.has(expectedApp.appId)) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `missing_published_app:${expectedApp.appId}`,
      });
    }

    let current: Awaited<ReturnType<typeof AppVersions.readCurrent>>;
    try {
      current = await AppVersions.readCurrent(resolvedTargetDir, expectedApp.appId);
    } catch (cause) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `invalid_published_app:${expectedApp.appId}:${cause instanceof Error ? cause.message : String(cause)}`,
      });
    }
    if (current === undefined) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `invalid_published_app:${expectedApp.appId}:missing_current`,
      });
    }

    const actualLabel = NodePath.basename(current.directory);
    if (actualLabel !== expectedApp.currentLabel) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `published_app_label_mismatch:${expectedApp.appId}`,
      });
    }
    if (current.manifest.entry !== expectedApp.entry) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `published_app_entry_mismatch:${expectedApp.appId}`,
      });
    }

    const versionRel = `.bottega/app-versions/${expectedApp.appId}/${expectedApp.currentLabel}/version.json`;
    const manifestRel = `.bottega/app-versions/${expectedApp.appId}/${expectedApp.currentLabel}/app.json`;
    const entryRel = `.bottega/app-versions/${expectedApp.appId}/${expectedApp.currentLabel}/${expectedApp.entry}`;
    if (!unpackedFiles.has(versionRel)) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `published_app_missing_version_record:${expectedApp.appId}`,
      });
    }
    const manifestMeta = unpackedFiles.get(manifestRel);
    if (!manifestMeta || manifestMeta.sha256 !== expectedApp.manifestSha256) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `published_app_manifest_hash_mismatch:${expectedApp.appId}`,
      });
    }
    const entryMeta = unpackedFiles.get(entryRel);
    if (!entryMeta || entryMeta.sha256 !== expectedApp.entrySha256) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `published_app_entry_hash_mismatch:${expectedApp.appId}`,
      });
    }
  }

  for (const appId of unpackedAppIds) {
    if (!manifestAppIds.has(appId)) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `unlisted_published_app:${appId}`,
      });
    }
  }
}

/**
 * Independent streaming tar unpacker backed by `tar.Parser` (never reuses `HandoffScratch.unpack`).
 * Streams chunk files or a `Readable` directly to `targetDir` with real-time security & bomb guards,
 * then verifies every unpacked file 1-to-1 against `manifest.files` (cleaning `targetDir` on any failure).
 * @public
 */
export async function unpackProjectArchive(
  options: UnpackProjectArchiveOptions,
): Promise<UnpackProjectArchiveResult> {
  const maxBytes = options.maxBytes ?? PROJECT_MOVE_MAX_BYTES;
  const maxEntries = options.maxEntries ?? PROJECT_MOVE_MAX_ENTRIES;

  let manifest: ProjectMoveManifest;
  try {
    manifest = decodeManifest(options.manifest);
  } catch (cause) {
    throw new ProjectMoveError({
      code: "invalid_manifest",
      message: `Project move manifest failed validation: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }

  if (manifest.files.length > maxEntries) {
    throw new ProjectMoveError({
      code: "too_large",
      message: `Manifest exceeds maximum entry count (${manifest.files.length} > ${maxEntries}).`,
    });
  }
  if (manifest.totalArchiveBytes > maxBytes) {
    throw new ProjectMoveError({
      code: "too_large",
      message: `Manifest totalArchiveBytes exceeds maximum size (${manifest.totalArchiveBytes} > ${maxBytes}).`,
    });
  }

  const manifestFilesByPath = new Map<string, ProjectMoveManifest["files"][number]>();
  for (const file of manifest.files) {
    if (manifestFilesByPath.has(file.path)) {
      throw new ProjectMoveError({
        code: "invalid_manifest",
        message: `Manifest contains duplicate file path: ${file.path}`,
      });
    }
    if (!manifest.git.included && isGitPath(file.path)) {
      throw new ProjectMoveError({
        code: "invalid_manifest",
        message: `Manifest lists .git path while git.included is false: ${file.path}`,
      });
    }
    manifestFilesByPath.set(file.path, file);
  }
  if (manifest.git.included && !manifestFilesByPath.has(".git/HEAD")) {
    throw new ProjectMoveError({
      code: "invalid_manifest",
      message: "Manifest sets git.included=true but omits .git/HEAD.",
    });
  }

  const manifestCaseCollisions = findCaseInsensitivePathCollisions(
    manifest.files.map((file) => file.path),
  );
  if (manifestCaseCollisions.length > 0) {
    throw new ProjectMoveError({
      code: "invalid_manifest",
      message: `Manifest contains case-insensitive path collisions: ${manifestCaseCollisions.map((c) => c.paths.join(" <-> ")).join(", ")}`,
    });
  }

  const resolvedTargetDir = NodePath.resolve(options.targetDir);
  let createdTargetDir = false;
  await NodeFSP.mkdir(NodePath.dirname(resolvedTargetDir), { recursive: true, mode: 0o700 });
  try {
    await NodeFSP.mkdir(resolvedTargetDir, { mode: 0o700 });
    createdTargetDir = true;
  } catch (cause) {
    if (errorCodeOf(cause) === "EEXIST") {
      throw new ProjectMoveError({
        code: "invalid_request",
        message: "Unpack target directory already exists; provide a fresh staging directory.",
      });
    }
    throw cause;
  }

  const inputStream =
    options.source.kind === "chunks"
      ? createChunkedArchiveStream(options.source.chunkPaths)
      : options.source.stream;

  const parser = new Tar.Parser({
    strict: true,
    brotli: false,
    zstd: false,
  });

  const isWin32 = HostProcess.Platform.defaultValue() === "win32";
  const seenExact = new Set<string>();
  const seenLower = new Map<string, string>();
  const unpackedFiles = new Map<
    string,
    { readonly sizeBytes: number; readonly sha256: string; readonly mode: number }
  >();
  const unpackedDirModes = new Map<string, number>();

  let abortedError: ProjectMoveError | null = null;
  let parserAborted = false;
  let totalStreamBytes = 0;
  let totalDeclaredBytes = 0;
  let totalExtractedBytes = 0;
  let entryCount = 0;
  let directoryCount = 0;
  let sawEof = false;
  let activeDiskOperations = 0;
  let needsParserDrain = false;
  let entryWaitingForInput = false;
  let entryChain = Promise.resolve();
  let wakeWaiters: Array<() => void> = [];

  const notifyWake = () => {
    const waiters = wakeWaiters;
    wakeWaiters = [];
    for (const wake of waiters) wake();
  };

  const waitForWake = () =>
    new Promise<void>((resolve) => {
      wakeWaiters.push(resolve);
    });

  const abortWithError = (err: ProjectMoveError): ProjectMoveError => {
    if (abortedError === null) {
      abortedError = err;
      parserAborted = true;
      try {
        parser.abort(abortedError);
      } catch {
        // Parser may already be aborted or emit synchronously in strict mode.
      }
      inputStream.destroy();
      notifyWake();
    }
    return abortedError;
  };

  const failExtraction = (
    code: "too_large" | "invalid_archive",
    message: string,
  ): ProjectMoveError => abortWithError(new ProjectMoveError({ code, message }));

  parser.on("eof", () => {
    sawEof = true;
  });

  parser.on("drain", () => {
    needsParserDrain = false;
    notifyWake();
  });

  parser.on("meta", (meta: string) => {
    if (meta.replace(/\0+$/, "").includes("\0")) {
      failExtraction("invalid_archive", "nul_byte_in_tar_meta");
    }
  });

  parser.on("ignoredEntry", (entry: Tar.ReadEntry) => {
    failExtraction("invalid_archive", `Unexpected ignored tar entry: ${entry.path}`);
  });

  parser.on("error", (err: Error) => {
    if (abortedError === null) {
      failExtraction("invalid_archive", `Invalid tar archive: ${err.message}`);
    }
  });

  parser.on("abort", () => {
    parserAborted = true;
    notifyWake();
  });

  parser.on("close", () => {
    notifyWake();
  });

  parser.on("entry", (entry: Tar.ReadEntry) => {
    entry.pause();

    if (abortedError !== null) {
      entry.resume();
      return;
    }

    const entryType = entry.type;
    if (entryType !== "File" && entryType !== "Directory") {
      failExtraction("invalid_archive", `forbidden_entry_type:${String(entryType)}`);
      entry.resume();
      return;
    }

    const rawMode = entry.mode ?? 0;
    if ((rawMode & 0o7000) !== 0) {
      failExtraction(
        "invalid_archive",
        `forbidden_special_mode:0${(rawMode & 0o7777).toString(8)}`,
      );
      entry.resume();
      return;
    }

    const pathCheck = validateUnpackEntryPath(entry.path, entryType);
    if (!pathCheck.ok) {
      failExtraction("invalid_archive", pathCheck.reason);
      entry.resume();
      return;
    }

    if (pathCheck.isRoot) {
      entry.resume();
      return;
    }

    const rel = pathCheck.rel;
    const lower = rel.toLowerCase();

    if (!manifest.git.included && isGitPath(rel)) {
      failExtraction("invalid_archive", `unexpected_git_entry:${rel}`);
      entry.resume();
      return;
    }

    if (seenExact.has(rel)) {
      failExtraction("invalid_archive", `duplicate_path:${rel}`);
      entry.resume();
      return;
    }

    const collided = seenLower.get(lower);
    if (collided !== undefined) {
      failExtraction("invalid_archive", `case_collision:${collided}<->${rel}`);
      entry.resume();
      return;
    }

    entryCount += 1;
    if (entryCount > maxEntries) {
      failExtraction("too_large", `too_many_entries:${entryCount}>${maxEntries}`);
      entry.resume();
      return;
    }

    const declaredSize = entry.size ?? 0;
    if (!Number.isSafeInteger(declaredSize) || declaredSize < 0) {
      failExtraction("invalid_archive", `invalid_entry_size:${rel}`);
      entry.resume();
      return;
    }
    if (entryType === "Directory" && declaredSize !== 0) {
      failExtraction("invalid_archive", `directory_with_body:${rel}`);
      entry.resume();
      return;
    }
    if (declaredSize > maxBytes || totalDeclaredBytes + declaredSize > maxBytes) {
      failExtraction(
        "too_large",
        `exceeds_max_bytes:${totalDeclaredBytes + declaredSize}>${maxBytes}`,
      );
      entry.resume();
      return;
    }
    totalDeclaredBytes += declaredSize;

    seenExact.add(rel);
    seenLower.set(lower, rel);

    const absTarget = NodePath.resolve(resolvedTargetDir, ...rel.split("/"));
    if (
      absTarget === resolvedTargetDir ||
      !absTarget.startsWith(`${resolvedTargetDir}${NodePath.sep}`)
    ) {
      failExtraction("invalid_archive", `path_escapes_target:${rel}`);
      entry.resume();
      return;
    }

    activeDiskOperations += 1;
    entryWaitingForInput = false;
    entryChain = entryChain.then(async () => {
      let openPending = true;
      const releaseOpenSlot = () => {
        if (!openPending) return;
        openPending = false;
        activeDiskOperations -= 1;
        notifyWake();
      };

      try {
        if (abortedError !== null) {
          entry.resume();
          return;
        }

        const cleanMode = rawMode & 0o777;

        if (entryType === "Directory") {
          directoryCount += 1;
          const dirMode = cleanMode > 0 ? cleanMode : 0o755;
          unpackedDirModes.set(rel, dirMode);
          await NodeFSP.mkdir(absTarget, { recursive: true, mode: 0o700 });
          entry.resume();
          return;
        }

        await NodeFSP.mkdir(NodePath.dirname(absTarget), { recursive: true, mode: 0o700 });
        const fileMode = cleanMode > 0 ? cleanMode : 0o600;
        const inspectGitConfig = lower === ".git/config" || lower === ".git/config.worktree";
        const inspectGitRefs = lower === ".git/packed-refs" || lower === ".git/info/refs";
        const inspectedChunks: Buffer[] = [];
        const hash = NodeCrypto.createHash("sha256");
        let actualFileBytes = 0;

        let handle: NodeFSP.FileHandle | undefined;
        try {
          handle = await NodeFSP.open(absTarget, CREATE_EXCLUSIVE_WRITE_FLAGS, 0o600);
          releaseOpenSlot();

          if (abortedError !== null || parserAborted) {
            entry.resume();
            return;
          }

          await new Promise<void>((resolve, reject) => {
            let chunkQueue = Promise.resolve();
            let settled = false;

            const finish = (err?: unknown) => {
              if (settled) return;
              settled = true;
              entryWaitingForInput = false;
              cleanup();
              if (err !== undefined) {
                reject(err);
              } else {
                resolve();
              }
            };

            const signalIfHungry = () => {
              if (abortedError === null && entry.bufferLength === 0 && !entry.emittedEnd) {
                entryWaitingForInput = true;
                notifyWake();
              }
            };

            const onData = (chunk: Buffer | string) => {
              const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
              entry.pause();
              entryWaitingForInput = false;
              activeDiskOperations += 1;
              chunkQueue = chunkQueue
                .then(async () => {
                  if (abortedError !== null) {
                    throw abortedError;
                  }
                  actualFileBytes += buf.byteLength;
                  totalExtractedBytes += buf.byteLength;
                  if (actualFileBytes > declaredSize) {
                    throw failExtraction("invalid_archive", `entry_size_overflow:${rel}`);
                  }
                  if (totalExtractedBytes > maxBytes) {
                    throw failExtraction(
                      "too_large",
                      `exceeds_max_bytes:${totalExtractedBytes}>${maxBytes}`,
                    );
                  }
                  hash.update(buf);
                  if (inspectGitConfig || inspectGitRefs) {
                    if (actualFileBytes > MAX_GIT_INSPECT_FILE_BYTES) {
                      throw failExtraction("invalid_archive", `oversized_git_metadata:${rel}`);
                    }
                    inspectedChunks.push(Buffer.from(buf));
                  }
                  await writeAllToHandle(handle!, buf);
                })
                .then(() => {
                  activeDiskOperations -= 1;
                  if (abortedError === null) {
                    entry.resume();
                    signalIfHungry();
                  }
                  notifyWake();
                })
                .catch((err) => {
                  activeDiskOperations -= 1;
                  notifyWake();
                  finish(err);
                });
            };

            const onEnd = () => {
              chunkQueue.then(() => finish(), finish);
            };

            const onError = (err: unknown) => {
              finish(err);
            };

            const onAbort = () => {
              const err =
                abortedError ??
                new ProjectMoveError({
                  code: "invalid_archive",
                  message: "Archive extraction aborted.",
                });
              void chunkQueue.finally(() => finish(err));
            };

            const cleanup = () => {
              entry.off("data", onData);
              entry.off("end", onEnd);
              entry.off("error", onError);
              parser.off("abort", onAbort);
            };

            entry.on("data", onData);
            entry.once("end", onEnd);
            entry.once("error", onError);
            parser.once("abort", onAbort);
            if (abortedError !== null || parserAborted) {
              onAbort();
              return;
            }
            entry.resume();
            signalIfHungry();
          });

          // Explicitly restore archived file permissions on the open handle so process umask
          // never silently strips bits such as group-write (e.g. 0664 -> 0644).
          if (!isWin32 && abortedError === null) {
            await handle.chmod(fileMode);
          }
        } finally {
          await handle?.close().catch(() => undefined);
        }

        if (abortedError !== null) return;

        if (actualFileBytes !== declaredSize) {
          throw failExtraction("invalid_archive", `truncated_entry:${rel}`);
        }

        if (inspectGitConfig) {
          const text = Buffer.concat(inspectedChunks).toString("utf8");
          const dangerous = findDangerousGitConfigEntries(text);
          if (dangerous.length > 0) {
            throw failExtraction("invalid_archive", `forbidden_git_config:${dangerous.join(",")}`);
          }
        }

        if (inspectGitRefs) {
          const text = Buffer.concat(inspectedChunks).toString("utf8");
          const stripped = stripCheckpointPackedRefs(text);
          if (stripped.strippedRefs.length > 0) {
            throw failExtraction("invalid_archive", "forbidden_git_checkpoints");
          }
        }

        unpackedFiles.set(rel, {
          sizeBytes: actualFileBytes,
          sha256: hash.digest("hex"),
          mode: cleanMode,
        });
      } catch (cause) {
        if (isProjectMoveError(cause)) {
          failExtraction(
            cause.code === "too_large" ? "too_large" : "invalid_archive",
            cause.message,
          );
        } else {
          failExtraction(
            "invalid_archive",
            `Failed to unpack ${rel}: ${cause instanceof Error ? cause.message : String(cause)}`,
          );
        }
        entry.resume();
      } finally {
        releaseOpenSlot();
      }
    });
  });

  const parserFinished = new Promise<void>((resolve) => {
    const done = () => {
      cleanup();
      resolve();
    };
    const cleanup = () => {
      parser.off("end", done);
      parser.off("close", done);
      parser.off("abort", done);
      parser.off("error", done);
    };
    parser.once("end", done);
    parser.once("close", done);
    parser.once("abort", done);
    parser.once("error", done);
  });

  let headerVerified = false;
  let initialBlock: Buffer = Buffer.alloc(0);

  const feedToParser = async (buf: Buffer): Promise<void> => {
    if (abortedError !== null || buf.byteLength === 0) return;
    while (
      abortedError === null &&
      (activeDiskOperations > 0 || (needsParserDrain && !entryWaitingForInput))
    ) {
      await waitForWake();
    }
    if (abortedError !== null) return;
    entryWaitingForInput = false;
    const canContinue = parser.write(buf);
    if (!canContinue) {
      needsParserDrain = true;
    }
    while (
      abortedError === null &&
      (activeDiskOperations > 0 || (needsParserDrain && !entryWaitingForInput))
    ) {
      await waitForWake();
    }
  };

  try {
    for await (const rawChunk of inputStream) {
      if (abortedError !== null) break;
      const chunk =
        typeof rawChunk === "string"
          ? Buffer.from(rawChunk, "utf8")
          : Buffer.isBuffer(rawChunk)
            ? rawChunk
            : Buffer.from(rawChunk as Uint8Array);

      totalStreamBytes += chunk.byteLength;
      if (totalStreamBytes > maxBytes) {
        throw failExtraction(
          "too_large",
          `Archive stream exceeds maximum size of ${maxBytes} bytes.`,
        );
      }

      if (!headerVerified) {
        initialBlock = initialBlock.byteLength === 0 ? chunk : Buffer.concat([initialBlock, chunk]);
        const compressed = detectCompressedMagic(initialBlock);
        if (compressed !== null) {
          throw failExtraction("invalid_archive", `unexpected_compression:${compressed}`);
        }
        if (initialBlock.byteLength < TAR_BLOCK_BYTES) {
          continue;
        }
        const firstHeader = new Tar.Header(initialBlock.subarray(0, TAR_BLOCK_BYTES));
        if (!firstHeader.nullBlock && !firstHeader.cksumValid) {
          throw failExtraction("invalid_archive", "invalid_tar_header_checksum");
        }
        headerVerified = true;
        const toFeed = initialBlock;
        initialBlock = Buffer.alloc(0);
        await feedToParser(toFeed);
      } else {
        await feedToParser(chunk);
      }
    }

    if (abortedError === null) {
      if (!headerVerified) {
        if (initialBlock.byteLength > 0) {
          const compressed = detectCompressedMagic(initialBlock);
          if (compressed !== null) {
            throw failExtraction("invalid_archive", `unexpected_compression:${compressed}`);
          }
          throw failExtraction("invalid_archive", "truncated_tar_archive");
        }
        if (manifest.files.length > 0) {
          throw failExtraction("invalid_archive", "empty_tar_archive");
        }
      } else {
        parser.end();
        await parserFinished;
        await entryChain;
      }
    }

    if (abortedError !== null) {
      await entryChain.catch(() => undefined);
      throw abortedError;
    }

    if (headerVerified && !sawEof) {
      throw failExtraction("invalid_archive", "missing_tar_eof_blocks");
    }

    // Post-unpack 1-to-1 verification against ProjectMoveManifest.files (size, SHA-256, mode).
    for (const expected of manifest.files) {
      const actual = unpackedFiles.get(expected.path);
      if (!actual) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `missing_file:${expected.path}`,
        });
      }
      if (actual.sizeBytes !== expected.sizeBytes) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `size_mismatch:${expected.path}:${actual.sizeBytes}!=${expected.sizeBytes}`,
        });
      }
      if (actual.sha256 !== expected.sha256) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `hash_mismatch:${expected.path}`,
        });
      }
      if (actual.mode !== expected.mode) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `mode_mismatch:${expected.path}:0${actual.mode.toString(8)}!=0${expected.mode.toString(8)}`,
        });
      }
    }

    for (const actualPath of unpackedFiles.keys()) {
      if (!manifestFilesByPath.has(actualPath)) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: `unexpected_file:${actualPath}`,
        });
      }
    }

    if (totalStreamBytes !== manifest.totalArchiveBytes) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `archive_size_mismatch:${totalStreamBytes}!=${manifest.totalArchiveBytes}`,
      });
    }

    // Verify Git inclusion state matches extracted tree.
    if (manifest.git.included) {
      if (!unpackedFiles.has(".git/HEAD")) {
        throw new ProjectMoveError({
          code: "invalid_archive",
          message: "missing_git_head",
        });
      }
      for (const requiredGitDir of ["objects", "refs"] as const) {
        const st = await NodeFSP.lstat(
          NodePath.join(resolvedTargetDir, ".git", requiredGitDir),
        ).catch(() => null);
        if (!st || !st.isDirectory()) {
          throw new ProjectMoveError({
            code: "invalid_archive",
            message: `missing_git_dir:.git/${requiredGitDir}`,
          });
        }
      }
    }

    // Verify manifest.deferredConfirmation.sharedAgentConfigPaths matches exact unpacked configs.
    const expectedSharedConfigs = [...unpackedFiles.keys()]
      .filter((rel) => isSharedAgentConfigPath(rel))
      .sort(compareCodeUnits);
    const declaredSharedSet = new Set(manifest.deferredConfirmation.sharedAgentConfigPaths);
    if (
      declaredSharedSet.size !== manifest.deferredConfirmation.sharedAgentConfigPaths.length ||
      declaredSharedSet.size !== expectedSharedConfigs.length ||
      expectedSharedConfigs.some((rel) => !declaredSharedSet.has(rel))
    ) {
      throw new ProjectMoveError({
        code: "invalid_manifest",
        message: "shared_agent_config_mismatch",
      });
    }

    // Verify destination filesystem tree survived with zero symlinks, extra files, or OS name folding.
    const diskFiles = new Set<string>();
    async function verifyDiskTree(relDir: string): Promise<void> {
      const absDir = relDir ? NodePath.join(resolvedTargetDir, relDir) : resolvedTargetDir;
      const entries = await NodeFSP.readdir(absDir);
      for (const name of entries) {
        const rel = relDir ? `${relDir}/${name}` : name;
        const st = await NodeFSP.lstat(NodePath.join(absDir, name));
        if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) {
          throw new ProjectMoveError({
            code: "invalid_archive",
            message: `unexpected_disk_entry_type:${rel}`,
          });
        }
        if (st.isDirectory()) {
          await verifyDiskTree(rel);
        } else {
          const expected = manifestFilesByPath.get(rel);
          if (!expected) {
            throw new ProjectMoveError({
              code: "invalid_archive",
              message: `unexpected_disk_file:${rel}`,
            });
          }
          if (st.size !== expected.sizeBytes) {
            throw new ProjectMoveError({
              code: "invalid_archive",
              message: `disk_size_mismatch:${rel}`,
            });
          }
          if (!isWin32) {
            const expectedDiskMode = expected.mode > 0 ? expected.mode : 0o600;
            const actualDiskMode = st.mode & 0o777;
            if (actualDiskMode !== expectedDiskMode) {
              throw new ProjectMoveError({
                code: "invalid_archive",
                message: `disk_mode_mismatch:${rel}:0${actualDiskMode.toString(8)}!=0${expectedDiskMode.toString(8)}`,
              });
            }
          }
          diskFiles.add(rel);
        }
      }
    }

    await verifyDiskTree("");
    if (diskFiles.size !== manifestFilesByPath.size) {
      throw new ProjectMoveError({
        code: "invalid_archive",
        message: `disk_file_count_mismatch:${diskFiles.size}!=${manifestFilesByPath.size}`,
      });
    }

    await verifyUnpackedDatabase(resolvedTargetDir, manifest, unpackedFiles);
    await verifyUnpackedPublishedApps(resolvedTargetDir, manifest, unpackedFiles);

    // Restore archived directory modes deepest-first after all children have been written and
    // verified (bypassing process umask and supporting read-only directories such as 0555).
    if (!isWin32 && unpackedDirModes.size > 0) {
      const dirsDeepestFirst = [...unpackedDirModes.entries()].sort(
        ([a], [b]) => b.split("/").length - a.split("/").length || compareCodeUnits(a, b),
      );
      for (const [dirRel, expectedDirMode] of dirsDeepestFirst) {
        const absDir = NodePath.join(resolvedTargetDir, ...dirRel.split("/"));
        await NodeFSP.chmod(absDir, expectedDirMode);
        const dirStat = await NodeFSP.lstat(absDir);
        const actualDirMode = dirStat.mode & 0o777;
        if (!dirStat.isDirectory() || actualDirMode !== expectedDirMode) {
          throw new ProjectMoveError({
            code: "invalid_archive",
            message: `disk_dir_mode_mismatch:${dirRel}:0${actualDirMode.toString(8)}!=0${expectedDirMode.toString(8)}`,
          });
        }
      }
    }

    return {
      targetDir: resolvedTargetDir,
      fileCount: unpackedFiles.size,
      directoryCount,
      entryCount,
      totalExtractedBytes,
      totalStreamBytes,
    };
  } catch (cause) {
    const finalError =
      abortedError ??
      (isProjectMoveError(cause)
        ? cause
        : new ProjectMoveError({
            code: "invalid_archive",
            message: `Failed to unpack project archive: ${cause instanceof Error ? cause.message : String(cause)}`,
          }));
    // Abort parser BEFORE awaiting entryChain so any in-flight entry listener unwinds immediately.
    abortWithError(finalError);
    await entryChain.catch(() => undefined);
    if (createdTargetDir) {
      await removeTreeSafely(resolvedTargetDir);
    }
    throw finalError;
  }
}

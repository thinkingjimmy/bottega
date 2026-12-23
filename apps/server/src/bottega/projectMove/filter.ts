/**
 * [INPUT]: A project workspace root path, optional scan options, Bottega project move contract types, and shared Git checkpoint path predicates.
 * [OUTPUT]: Read-only lstat workspace scanner (`scanProjectWorkspace`), case-collision detector (`findCaseInsensitivePathCollisions`), path validator (`validateProjectMoveRelativePath`), shared-agent-config predicate (`isSharedAgentConfigPath`), and pre-commit external modification fingerprint (`computeProjectWorkspaceFingerprint`).
 * [POS]: Pre-pack scanning, filtering, and modification detection for Bottega project move. Never follows symlinks or opens SQLite.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Read-only workspace traversal uses lstat directly to avoid following symlinks or opening SQLite.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  ProjectMoveRelativePath,
  type ProjectMoveLargestEntry,
  type ProjectMoveSkippedItem,
  type ProjectMoveSkippedReason,
} from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { isForbiddenGitCheckpointPath } from "./gitClean.ts";

const isProjectMoveRelativePath = Schema.is(ProjectMoveRelativePath);

const CACHE_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".nuxt",
  "target",
  ".turbo",
  ".parcel-cache",
]);

const ENV_FILE_PATTERN = /^\.env(?:\..+)?$/i;
const LOCAL_AGENT_EXACT_PATHS: ReadonlySet<string> = new Set([
  ".claude/settings.local.json",
  ".codex/config.local.toml",
  ".cursor/mcp.json",
]);
const LOCAL_JSON_OVERRIDE_PATTERN = /\.local\.json$/i;

const SHARED_AGENT_CONFIG_PATHS: ReadonlySet<string> = new Set([
  ".mcp.json",
  ".claude/settings.json",
  ".codex/config.toml",
  "opencode.json",
  "opencode.jsonc",
  ".opencode/opencode.json",
  ".opencode/opencode.jsonc",
]);

const BOTTEGA_SQLITE_SIDECAR_PATTERN = /^\.bottega\/data\.db-(?:wal|shm|journal)$/;
const BOTTEGA_UPLOAD_TEMP_PATTERN = /^\.bottega\/files\/\.upload-/;
const BOTTEGA_APP_STAGE_TEMP_PATTERN =
  /^\.bottega\/app-versions\/[^/]+\/(?:[0-9]{4}|\.[0-9]{4}(?:-[0-9a-f-]+)?)\.tmp$/;
const BOTTEGA_APP_CURRENT_TEMP_PATTERN = /^\.bottega\/app-versions\/[^/]+\/\.current-/;
const BOTTEGA_APP_RESTORE_TEMP_PATTERN = /^\.bottega\/app-versions\/[^/]+\/\.restore-/;
const BOTTEGA_BACKUP_TEMP_PATTERN =
  /^\.bottega\/backups\/\.backup-[0-9a-f-]{36}\.tmp(?:-(?:journal|wal|shm))?$/;

const DEFAULT_LARGEST_ENTRIES_LIMIT = 10;

/**
 * Returns true when a normalized workspace-relative path is a repository-shared agent config file
 * (matched case-insensitively for APFS/NTFS parity) that must be declared in
 * `manifest.deferredConfirmation.sharedAgentConfigPaths`.
 */
export function isSharedAgentConfigPath(rel: string): boolean {
  return SHARED_AGENT_CONFIG_PATHS.has(rel.toLowerCase());
}

export interface ProjectMoveScannedFile {
  readonly path: ProjectMoveRelativePath;
  readonly sizeBytes: number;
  /** Regular permission bits (`0o7000` cleared). */
  readonly mode: number;
  /** Original permission bits (`st.mode & 0o7777`) as seen on disk. */
  readonly rawMode: number;
}

export interface ProjectMoveCaseCollision {
  readonly lowerPath: string;
  readonly paths: readonly [string, string, ...string[]];
}

export interface ScanProjectWorkspaceOptions {
  /** Skip `.git` completely when targeting a Git-less host (Option A). */
  readonly stripGit?: boolean;
  /** Maximum number of top space-consuming entries returned in `largestEntries`. */
  readonly largestEntriesLimit?: number;
}

export interface ScanProjectWorkspaceResult {
  readonly files: readonly ProjectMoveScannedFile[];
  readonly directories: readonly ProjectMoveRelativePath[];
  readonly skippedItems: readonly ProjectMoveSkippedItem[];
  readonly estimatedBytes: number;
  readonly entryCount: number;
  readonly largestEntries: readonly ProjectMoveLargestEntry[];
  readonly sharedAgentConfigPaths: readonly ProjectMoveRelativePath[];
  readonly nestedBottegaProjectPaths: readonly string[];
  readonly unsafePaths: readonly string[];
  readonly caseCollisions: readonly ProjectMoveCaseCollision[];
  readonly hasGit: boolean;
  readonly gitIsFile: boolean;
  readonly workspaceFingerprint: string;
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isAmbiguousReservedCasePath(rel: string): boolean {
  const lower = rel.toLowerCase();
  if (lower === ".git" && rel !== ".git") return true;
  if (lower === ".bottega" && rel !== ".bottega") return true;
  if (lower === ".bottega/data.db" && rel !== ".bottega/data.db") return true;
  if (lower === ".bottega/base-index.json" && rel !== ".bottega/base-index.json") return true;
  if (lower === ".bottega/app-versions" && rel !== ".bottega/app-versions") return true;
  if (/^\.bottega\/app-versions\/[^/]+\/current$/i.test(rel) && !rel.endsWith("/current")) {
    return true;
  }
  return false;
}

function isInsideBottegaApps(rel: string): boolean {
  const lower = rel.toLowerCase();
  return lower === ".bottega/apps" || lower.startsWith(".bottega/apps/");
}

function isInsideBottegaAppWorkingDir(rel: string): boolean {
  return /^\.bottega\/apps\/[^/]+\/.+/i.test(rel);
}

function stripBottegaAppPrefix(rel: string): string {
  const match = /^\.bottega\/apps\/[^/]+\/(.+)$/i.exec(rel);
  return match?.[1] ?? rel;
}

function isBottegaRuntimeTemp(rel: string, base: string, isDir: boolean): boolean {
  const lower = rel.toLowerCase();
  if (!lower.startsWith(".bottega/")) return false;
  if (BOTTEGA_SQLITE_SIDECAR_PATTERN.test(lower)) return true;
  if (BOTTEGA_UPLOAD_TEMP_PATTERN.test(lower)) return true;
  if (BOTTEGA_APP_STAGE_TEMP_PATTERN.test(lower)) return true;
  if (BOTTEGA_APP_CURRENT_TEMP_PATTERN.test(lower)) return true;
  if (BOTTEGA_APP_RESTORE_TEMP_PATTERN.test(lower)) return true;
  if (BOTTEGA_BACKUP_TEMP_PATTERN.test(lower)) return true;
  // proper-lockfile creates `<target>.lock` directories beside locked Bottega paths.
  // Never match user files inside `.bottega/files/` or `.bottega/artifacts/`.
  if (
    isDir &&
    base.toLowerCase().endsWith(".lock") &&
    !lower.startsWith(".bottega/files/") &&
    !lower.startsWith(".bottega/artifacts/")
  ) {
    return true;
  }
  return false;
}

function isLocalAgentConfigFile(rel: string, base: string): boolean {
  const lower = rel.toLowerCase();
  const scopedLower = stripBottegaAppPrefix(rel).toLowerCase();
  if (LOCAL_AGENT_EXACT_PATHS.has(scopedLower)) {
    return true;
  }
  if (lower.startsWith(".bottega/files/") || lower.startsWith(".bottega/artifacts/")) {
    return false;
  }
  return LOCAL_JSON_OVERRIDE_PATTERN.test(base);
}

/**
 * Validates that a relative POSIX path is cross-platform safe while preserving edge whitespace.
 * @public
 */
export function validateProjectMoveRelativePath(rel: string): ProjectMoveRelativePath | null {
  if (!isProjectMoveRelativePath(rel)) {
    return null;
  }
  const segments = rel.split("/");
  for (const segment of segments) {
    if (
      segment.length === 0 ||
      segment.trim().length === 0 ||
      segment === "." ||
      segment === ".."
    ) {
      return null;
    }
  }
  return rel;
}

/**
 * Finds groups of relative paths that collide on case-insensitive filesystems (APFS/NTFS).
 * @public
 */
export function findCaseInsensitivePathCollisions(
  paths: readonly string[],
): readonly ProjectMoveCaseCollision[] {
  const groups = new Map<string, string[]>();
  for (const path of paths) {
    const key = path.toLowerCase();
    const bucket = groups.get(key);
    if (bucket) {
      if (!bucket.includes(path)) {
        bucket.push(path);
      }
    } else {
      groups.set(key, [path]);
    }
  }
  const collisions: ProjectMoveCaseCollision[] = [];
  for (const [lowerPath, entries] of groups) {
    if (entries.length >= 2) {
      entries.sort(compareCodeUnits);
      collisions.push({
        lowerPath,
        paths: entries as [string, string, ...string[]],
      });
    }
  }
  collisions.sort((left, right) => compareCodeUnits(left.lowerPath, right.lowerPath));
  return collisions;
}

function classifySkippedEntry(
  rel: string,
  base: string,
  isDir: boolean,
): ProjectMoveSkippedReason | "git_checkpoint" | null {
  const lower = rel.toLowerCase();
  const inGit = lower === ".git" || lower.startsWith(".git/");
  if (inGit) {
    if (lower === ".git/hooks" || lower.startsWith(".git/hooks/")) {
      return "git_hooks";
    }
    if (isForbiddenGitCheckpointPath(rel)) {
      return "git_checkpoint";
    }
    return null;
  }

  const inBottega = lower === ".bottega" || lower.startsWith(".bottega/");
  if (inBottega && isBottegaRuntimeTemp(rel, base, isDir)) {
    return "runtime_temp";
  }

  if (
    isDir &&
    CACHE_DIRECTORY_NAMES.has(base.toLowerCase()) &&
    (!inBottega || isInsideBottegaAppWorkingDir(rel))
  ) {
    return "cache_directory";
  }

  if (!isDir) {
    if (ENV_FILE_PATTERN.test(base)) {
      return "env_file";
    }
    if (isLocalAgentConfigFile(rel, base)) {
      return "local_agent_config";
    }
  }

  return null;
}

function largestEntryBucketFor(rel: string): {
  readonly path: string;
  readonly kind: "file" | "directory";
} {
  const segments = rel.split("/");
  if (segments[0]!.toLowerCase() === ".bottega" && segments.length >= 2) {
    return {
      path: `${segments[0]!}/${segments[1]!}`,
      kind: segments.length === 2 ? "file" : "directory",
    };
  }
  return {
    path: segments[0]!,
    kind: segments.length === 1 ? "file" : "directory",
  };
}

interface FingerprintRecord {
  readonly path: string;
  readonly kind: "file" | "dir" | "db_sidecar";
  readonly size: bigint;
  readonly mtimeNs: bigint;
  readonly mode: number;
  readonly ino: bigint;
}

function digestFingerprint(records: readonly FingerprintRecord[]): string {
  const sorted = [...records].sort((left, right) => compareCodeUnits(left.path, right.path));
  const hash = NodeCrypto.createHash("sha256");
  for (const record of sorted) {
    hash
      .update(record.kind)
      .update("\0")
      .update(record.path)
      .update("\0")
      .update(record.size.toString())
      .update("\0")
      .update(record.mtimeNs.toString())
      .update("\0")
      .update(String(record.mode))
      .update("\0")
      .update(record.ino.toString())
      .update("\n");
  }
  return hash.digest("hex");
}

function makeSkippedItem(
  rel: string,
  reason: ProjectMoveSkippedReason,
  sizeBytes?: number,
): ProjectMoveSkippedItem {
  const insideApp = isInsideBottegaApps(rel);
  return {
    path: rel,
    reason,
    ...(insideApp ? { insideApp: true } : {}),
    ...(sizeBytes !== undefined ? { sizeBytes } : {}),
  };
}

/**
 * Walks a single-directory project workspace read-only via `lstat`, classifying included files,
 * skipped sensitive/cache/runtime entries, nested `.bottega/` blockers, unsafe/colliding paths,
 * top space consumers, shared agent config paths, and a workspace modification fingerprint.
 * @public
 */
export async function scanProjectWorkspace(
  workspaceRoot: string,
  options?: ScanProjectWorkspaceOptions,
): Promise<ScanProjectWorkspaceResult> {
  const stripGit = options?.stripGit === true;
  const largestEntriesLimit = options?.largestEntriesLimit ?? DEFAULT_LARGEST_ENTRIES_LIMIT;

  const rootStat = await NodeFSP.lstat(workspaceRoot);
  if (!rootStat.isDirectory()) {
    throw new Error(`Workspace root is not a regular directory: ${workspaceRoot}`);
  }

  const files: ProjectMoveScannedFile[] = [];
  const directories: ProjectMoveRelativePath[] = [];
  const skippedItems: ProjectMoveSkippedItem[] = [];
  const sharedAgentConfigPaths: ProjectMoveRelativePath[] = [];
  const nestedBottegaProjectPaths: string[] = [];
  const unsafePaths: string[] = [];
  const allIncludedRawPaths: string[] = [];
  const fingerprintRecords: FingerprintRecord[] = [];
  const largestBuckets = new Map<string, { kind: "file" | "directory"; sizeBytes: number }>();

  let estimatedBytes = 0;
  let hasGit = false;
  let gitIsFile = false;

  async function walk(relDir: string): Promise<void> {
    const absDir = relDir ? NodePath.join(workspaceRoot, relDir) : workspaceRoot;
    const rawNames = await NodeFSP.readdir(absDir);
    rawNames.sort(compareCodeUnits);

    for (const name of rawNames) {
      const rel = relDir ? `${relDir}/${name}` : name;
      const absPath = NodePath.join(absDir, name);
      const st = await NodeFSP.lstat(absPath, { bigint: true });
      const sizeBytes = Number(st.size);
      const rawMode = Number(st.mode) & 0o7777;
      const cleanMode = rawMode & 0o777;

      const relLower = rel.toLowerCase();
      const relDirLower = relDir.toLowerCase();

      // Reject non-canonical casing of reserved Bottega/Git roots and files (e.g. `.GIT`, `.bottega/DATA.DB`)
      // before staging/stripping so case-sensitive filesystems never silently drop user data.
      if (isAmbiguousReservedCasePath(rel)) {
        unsafePaths.push(rel);
        continue;
      }

      // Top-level canonical `.git` handling.
      if (rel === ".git") {
        hasGit = true;
        if (st.isFile()) {
          gitIsFile = true;
          if (!stripGit) {
            fingerprintRecords.push({
              path: rel,
              kind: "file",
              size: st.size,
              mtimeNs: st.mtimeNs,
              mode: rawMode,
              ino: st.ino,
            });
          }
          continue;
        }
        if (stripGit) {
          continue;
        }
      }

      // Nested `.bottega/` directory inside any subdirectory (outside `.git/`).
      if (
        relDir !== "" &&
        relDirLower !== ".git" &&
        !relDirLower.startsWith(".git/") &&
        name.toLowerCase() === ".bottega" &&
        st.isDirectory()
      ) {
        nestedBottegaProjectPaths.push(rel);
        continue;
      }

      if (st.isSymbolicLink()) {
        skippedItems.push(makeSkippedItem(rel, "symlink"));
        continue;
      }

      const isDir = st.isDirectory();
      const isFile = st.isFile();
      if (!isDir && !isFile) {
        skippedItems.push(makeSkippedItem(rel, "special_file"));
        continue;
      }

      // Hardlinks (nlink > 1) are skipped everywhere EXCEPT `.git/objects/` where Git clones share
      // immutable object files and packing copies them as independent regular files.
      if (isFile && st.nlink > 1n && !relLower.startsWith(".git/objects/")) {
        skippedItems.push(makeSkippedItem(rel, "hardlink", sizeBytes));
        continue;
      }

      const skipReason = classifySkippedEntry(rel, name, isDir);
      if (skipReason !== null) {
        if (skipReason !== "git_checkpoint") {
          skippedItems.push(makeSkippedItem(rel, skipReason, isFile ? sizeBytes : undefined));
        }
        // Track SQLite WAL and rollback journal metadata in the workspace fingerprint so external
        // SQLite writes after VACUUM INTO are still detected before commit.
        if (
          isFile &&
          (relLower === ".bottega/data.db-wal" || relLower === ".bottega/data.db-journal")
        ) {
          fingerprintRecords.push({
            path: rel,
            kind: "db_sidecar",
            size: st.size,
            mtimeNs: st.mtimeNs,
            mode: rawMode,
            ino: st.ino,
          });
        }
        continue;
      }

      const validatedPath = validateProjectMoveRelativePath(rel);
      if (validatedPath === null) {
        unsafePaths.push(rel);
        continue;
      }

      allIncludedRawPaths.push(validatedPath);

      if (isDir) {
        directories.push(validatedPath);
        fingerprintRecords.push({
          path: validatedPath,
          kind: "dir",
          size: 0n,
          mtimeNs: 0n,
          mode: cleanMode,
          ino: st.ino,
        });
        await walk(validatedPath);
        continue;
      }

      files.push({
        path: validatedPath,
        sizeBytes,
        mode: cleanMode,
        rawMode,
      });
      estimatedBytes += sizeBytes;

      if (isSharedAgentConfigPath(validatedPath)) {
        sharedAgentConfigPaths.push(validatedPath);
      }

      const bucketInfo = largestEntryBucketFor(validatedPath);
      const existingBucket = largestBuckets.get(bucketInfo.path);
      if (existingBucket) {
        existingBucket.sizeBytes += sizeBytes;
        if (bucketInfo.kind === "directory") {
          existingBucket.kind = "directory";
        }
      } else {
        largestBuckets.set(bucketInfo.path, {
          kind: bucketInfo.kind,
          sizeBytes,
        });
      }

      fingerprintRecords.push({
        path: validatedPath,
        kind: "file",
        size: st.size,
        mtimeNs: st.mtimeNs,
        mode: rawMode,
        ino: st.ino,
      });
    }
  }

  await walk("");

  const largestEntries: ProjectMoveLargestEntry[] = [...largestBuckets.entries()]
    .filter(([, value]) => value.sizeBytes > 0)
    .map(([path, value]) => ({
      path,
      kind: value.kind,
      sizeBytes: value.sizeBytes,
    }))
    .sort(
      (left, right) => right.sizeBytes - left.sizeBytes || compareCodeUnits(left.path, right.path),
    )
    .slice(0, Math.max(0, largestEntriesLimit));

  const caseCollisions = findCaseInsensitivePathCollisions(allIncludedRawPaths);

  return {
    files,
    directories,
    skippedItems,
    estimatedBytes,
    entryCount: files.length + directories.length,
    largestEntries,
    sharedAgentConfigPaths,
    nestedBottegaProjectPaths,
    unsafePaths,
    caseCollisions,
    hasGit,
    gitIsFile,
    workspaceFingerprint: digestFingerprint(fingerprintRecords),
  };
}

/**
 * Computes a deterministic read-only fingerprint of the project workspace's included files and
 * SQLite WAL/journal state to detect external modifications between snapshot and commit.
 * @public
 */
export async function computeProjectWorkspaceFingerprint(
  workspaceRoot: string,
  options?: Pick<ScanProjectWorkspaceOptions, "stripGit">,
): Promise<string> {
  const scan = await scanProjectWorkspace(workspaceRoot, {
    ...(options?.stripGit !== undefined ? { stripGit: options.stripGit } : {}),
    largestEntriesLimit: 0,
  });
  return scan.workspaceFingerprint;
}

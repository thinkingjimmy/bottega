/**
 * [INPUT]: Open Artifact daemon home directories, project workspace roots, and desensitized project move artifact contracts.
 * [OUTPUT]: Source-side Open Artifact scanning/desensitization (`scanProjectOpenArtifacts`), target-side zero-restart idempotent atomic no-overwrite registration with ID collision handling and batch-owned rollback (`registerMovedOpenArtifacts`), and ID generation (`generateOpenArtifactId`).
 * [POS]: Handles Step 1 Open Artifact migration for Bottega project move without modifying `@openartifactsai/cli` patches, relaxing managed-mode 409 guards, or restarting the target daemon.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Reads and atomically writes Open Artifact JSON records on disk directly.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  OpenArtifactId,
  ProjectMoveError,
  SanitizedOpenArtifactRecord,
  isOpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { validateProjectMoveRelativePath } from "./filter.ts";

const isOpenArtifactId = Schema.is(OpenArtifactId);
const isProjectMoveError = Schema.is(ProjectMoveError);
const decodeSanitizedRecord = Schema.decodeUnknownSync(SanitizedOpenArtifactRecord);

const READ_ONLY_NOFOLLOW_FLAGS =
  NodeFS.constants.O_RDONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0) |
  (NodeFS.constants.O_NONBLOCK ?? 0);

const MAX_ARTIFACT_RECORD_BYTES = 1024 * 1024;
const MAX_ID_COLLISION_ATTEMPTS = 32;

const artifactRootLockChains = new Map<string, Promise<void>>();

async function withSortedArtifactRootLocks<T>(
  keys: readonly string[],
  fn: () => Promise<T>,
): Promise<T> {
  const uniqueSorted = [...new Set(keys)].sort(compareCodeUnits);
  const releases: Array<() => void> = [];
  for (const key of uniqueSorted) {
    const previous = artifactRootLockChains.get(key) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    const tail = previous.then(() => current);
    artifactRootLockChains.set(key, tail);
    await previous;
    releases.push(() => {
      releaseCurrent();
      if (artifactRootLockChains.get(key) === tail) {
        artifactRootLockChains.delete(key);
      }
    });
  }
  try {
    return await fn();
  } finally {
    for (let i = releases.length - 1; i >= 0; i -= 1) {
      releases[i]!();
    }
  }
}

export interface ScanProjectOpenArtifactsOptions {
  /** Open Artifact daemon home directory on the source host (e.g. `<baseDir>/open-artifact`). */
  readonly openArtifactHome: string;
  /** Workspace root of the project being moved. */
  readonly workspaceRoot: string;
  /** Optional known thread IDs belonging to this project (catches worktree artifacts owned by project threads). */
  readonly projectThreadIds?: ReadonlySet<string>;
  /** Optional known Git worktree roots associated with this project. */
  readonly worktreeRoots?: readonly string[];
  /** Optional workspace roots of other projects on this machine to preserve nested-project isolation. */
  readonly otherProjectRoots?: readonly string[];
}

export interface ScanProjectOpenArtifactsResult {
  readonly artifacts: readonly SanitizedOpenArtifactRecord[];
  /** Artifact root paths belonging to this project that live outside `<workspaceRoot>/.bottega/artifacts/`. */
  readonly externalArtifactPaths: readonly string[];
  /** True when any migrated artifact is a `data` or `design-system` type that may need reconfiguration on the target host. */
  readonly hasExternalDependencyNotice: boolean;
}

export interface RegisterMovedOpenArtifactsOptions {
  /** Open Artifact daemon home directory on target host B (e.g. `<baseDirB>/open-artifact`). */
  readonly openArtifactHome: string;
  /** Final committed project workspace directory on target host B. */
  readonly finalDir: string;
  /** Desensitized artifact records carried in `ProjectMoveManifest.openArtifacts`. */
  readonly records: readonly SanitizedOpenArtifactRecord[];
  /** Optional ID generator override (defaults to `generateOpenArtifactId`). */
  readonly generateId?: () => string;
}

export interface RegisterMovedOpenArtifactsResult {
  /** Final target-host Open Artifact IDs written for this batch, in registration order. */
  readonly registeredIds: readonly string[];
  /** Maps original source artifact ID -> newly allocated target ID when an ID collision required remapping. */
  readonly idRemap: ReadonlyMap<string, string>;
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function errorCodeOf(cause: unknown): string | undefined {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    const code = (cause as { readonly code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

function normalizePath(target: string): string {
  const resolved = NodePath.resolve(target);
  return resolved.endsWith(NodePath.sep) && resolved.length > 1 ? resolved.slice(0, -1) : resolved;
}

function isInsideOrEqual(candidate: string, root: string): boolean {
  const normalizedCandidate = normalizePath(candidate);
  const normalizedRoot = normalizePath(root);
  return (
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(`${normalizedRoot}${NodePath.sep}`)
  );
}

function isStrictlyInside(candidate: string, root: string): boolean {
  const normalizedCandidate = normalizePath(candidate);
  const normalizedRoot = normalizePath(root);
  return (
    normalizedCandidate !== normalizedRoot &&
    normalizedCandidate.startsWith(`${normalizedRoot}${NodePath.sep}`)
  );
}

/**
 * Resolves symlinks on the deepest existing ancestor of `target`, falling back to `path.resolve`.
 * Ensures macOS `/var/...` vs `/private/var/...` paths compare identically even for missing leaves.
 */
async function realOrResolved(target: string): Promise<string> {
  let current = NodePath.resolve(target);
  const trailing: string[] = [];
  while (true) {
    try {
      const real = await NodeFSP.realpath(current);
      return trailing.length > 0 ? NodePath.join(real, ...trailing.toReversed()) : real;
    } catch {
      const parent = NodePath.dirname(current);
      if (parent === current) {
        return NodePath.resolve(target);
      }
      trailing.push(NodePath.basename(current));
      current = parent;
    }
  }
}

async function readRegularJsonFileNoFollow(
  filePath: string,
): Promise<Record<string, unknown> | null> {
  let handle: NodeFSP.FileHandle | undefined;
  try {
    handle = await NodeFSP.open(filePath, READ_ONLY_NOFOLLOW_FLAGS);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_ARTIFACT_RECORD_BYTES) {
      return null;
    }
    const raw = await handle.readFile("utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function readNullableString(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value === "string") return value;
  return undefined;
}

function extractSessionRef(value: unknown): {
  readonly harness: string | undefined;
  readonly session: string | undefined;
  readonly workspace: string | undefined;
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { harness: undefined, session: undefined, workspace: undefined };
  }
  const obj = value as Record<string, unknown>;
  return {
    harness: readOptionalString(obj.harness),
    session: readOptionalString(obj.session),
    workspace: readOptionalString(obj.workspace),
  };
}

/**
 * Generates a fresh Open Artifact identifier matching `@openartifactsai/cli` (`art_<time36><16hex>`).
 * @public
 */
export function generateOpenArtifactId(): typeof OpenArtifactId.Type {
  const timePart = DateTime.toEpochMillis(DateTime.nowUnsafe()).toString(36).padStart(9, "0");
  const randomPart = NodeCrypto.randomBytes(8).toString("hex");
  return OpenArtifactId.make(`art_${timePart}${randomPart}`);
}

/**
 * Scans `<openArtifactHome>/artifacts/*.json` read-only on the source host, identifies all records
 * belonging to the project at `workspaceRoot`, blocks any artifact stored outside
 * `<workspaceRoot>/.bottega/artifacts/`, and returns desensitized `SanitizedOpenArtifactRecord` entries.
 * @public
 */
export async function scanProjectOpenArtifacts(
  options: ScanProjectOpenArtifactsOptions,
): Promise<ScanProjectOpenArtifactsResult> {
  const artifactsStoreDir = NodePath.join(options.openArtifactHome, "artifacts");
  let entries: string[];
  try {
    entries = (await NodeFSP.readdir(artifactsStoreDir)).sort(compareCodeUnits);
  } catch (cause) {
    if (errorCodeOf(cause) === "ENOENT") {
      return {
        artifacts: [],
        externalArtifactPaths: [],
        hasExternalDependencyNotice: false,
      };
    }
    throw cause;
  }

  const realWorkspace = normalizePath(await realOrResolved(options.workspaceRoot));
  const realArtifactsBase = normalizePath(
    await realOrResolved(NodePath.join(realWorkspace, ".bottega", "artifacts")),
  );
  const realWorktrees = await Promise.all(
    (options.worktreeRoots ?? []).map(async (root) => normalizePath(await realOrResolved(root))),
  );
  const realOtherProjects = await Promise.all(
    (options.otherProjectRoots ?? []).map(async (root) =>
      normalizePath(await realOrResolved(root)),
    ),
  );

  const isClaimedByDeeperProject = (candidateReal: string): boolean =>
    realOtherProjects.some(
      (otherRoot) =>
        otherRoot !== realWorkspace &&
        isStrictlyInside(otherRoot, realWorkspace) &&
        isInsideOrEqual(candidateReal, otherRoot),
    );

  const artifacts: SanitizedOpenArtifactRecord[] = [];
  const externalPaths = new Set<string>();
  let hasExternalDependencyNotice = false;

  for (const name of entries) {
    if (!name.endsWith(".json")) continue;
    const recordPath = NodePath.join(artifactsStoreDir, name);
    const record = await readRegularJsonFileNoFollow(recordPath);
    if (!record) continue;

    const id = readOptionalString(record.id);
    const root = readOptionalString(record.root);
    if (!id || !root) continue;

    const projectField = readOptionalString(record.project);
    const owner = extractSessionRef(record.owner);
    const createdBy = extractSessionRef(record.createdBy);

    const [realRoot, realProjectField, realOwnerWorkspace] = await Promise.all([
      realOrResolved(root).then(normalizePath),
      projectField ? realOrResolved(projectField).then(normalizePath) : Promise.resolve(null),
      owner.workspace ? realOrResolved(owner.workspace).then(normalizePath) : Promise.resolve(null),
    ]);

    const belongsByThread =
      (owner.harness === "bottega" &&
        owner.session !== undefined &&
        options.projectThreadIds?.has(owner.session) === true) ||
      (createdBy.harness === "bottega" &&
        createdBy.session !== undefined &&
        options.projectThreadIds?.has(createdBy.session) === true);

    const belongsByProjectField =
      realProjectField !== null &&
      isInsideOrEqual(realProjectField, realWorkspace) &&
      !isClaimedByDeeperProject(realProjectField);

    const belongsByOwnerWorkspace =
      realOwnerWorkspace !== null &&
      ((isInsideOrEqual(realOwnerWorkspace, realWorkspace) &&
        !isClaimedByDeeperProject(realOwnerWorkspace)) ||
        realWorktrees.some((wt) => isInsideOrEqual(realOwnerWorkspace, wt)));

    const belongsByRoot =
      (isInsideOrEqual(realRoot, realWorkspace) && !isClaimedByDeeperProject(realRoot)) ||
      realWorktrees.some((wt) => isInsideOrEqual(realRoot, wt));

    if (!belongsByThread && !belongsByProjectField && !belongsByOwnerWorkspace && !belongsByRoot) {
      continue;
    }

    // Any artifact belonging to this project whose folder is outside `<workspaceRoot>/.bottega/artifacts/`
    // blocks Step 1 project move with `external_open_artifact`.
    if (!isStrictlyInside(realRoot, realArtifactsBase)) {
      externalPaths.add(root);
      continue;
    }

    const subRel = NodePath.relative(realArtifactsBase, realRoot).split(NodePath.sep).join("/");
    const relativeRoot = validateProjectMoveRelativePath(`.bottega/artifacts/${subRel}`);
    if (relativeRoot === null || !isOpenArtifactId(id) || !isOpenArtifactTypeId(record.type)) {
      externalPaths.add(root);
      continue;
    }

    if (record.type === "data" || record.type === "design-system") {
      hasExternalDependencyNotice = true;
    }

    const nowFallback = DateTime.formatIso(DateTime.nowUnsafe());
    const createdAt = readOptionalString(record.createdAt) ?? nowFallback;
    const updatedAt = readOptionalString(record.updatedAt) ?? createdAt;
    const pinnedAt = readNullableString(record.pinnedAt) ?? null;
    const typeSource = readNullableString(record.typeSource);
    const typeRelease = readNullableString(record.typeRelease);
    const agentSeenAt = readNullableString(record.agentSeenAt);
    const lastUserEditAt = readNullableString(record.lastUserEditAt);
    const title = typeof record.title === "string" ? record.title.slice(0, 500) : "Untitled";

    const hasValidTypeSource =
      typeSource === null || (typeof typeSource === "string" && typeSource.trim().length > 0);
    const hasValidTypeRelease =
      typeRelease === null || (typeof typeRelease === "string" && typeRelease.trim().length > 0);

    const sanitized = decodeSanitizedRecord({
      id,
      type: record.type,
      ...(hasValidTypeSource ? { typeSource } : {}),
      ...(hasValidTypeRelease ? { typeRelease } : {}),
      relativeRoot,
      title,
      pinnedAt,
      createdAt,
      updatedAt,
      ...(agentSeenAt !== undefined ? { agentSeenAt } : {}),
      ...(lastUserEditAt !== undefined ? { lastUserEditAt } : {}),
    });

    artifacts.push(sanitized);
  }

  artifacts.sort((left, right) => compareCodeUnits(left.id, right.id));

  return {
    artifacts,
    externalArtifactPaths: [...externalPaths].sort(compareCodeUnits),
    hasExternalDependencyNotice,
  };
}

async function pathExistsLstat(target: string): Promise<boolean> {
  try {
    await NodeFSP.lstat(target);
    return true;
  } catch (cause) {
    if (errorCodeOf(cause) === "ENOENT") return false;
    throw cause;
  }
}

async function atomicWriteFile(targetPath: string, content: string, mode: number): Promise<void> {
  const dir = NodePath.dirname(targetPath);
  const base = NodePath.basename(targetPath);
  // Temp file intentionally does NOT end in `.json` so ArtifactStore.list() ignores it before rename.
  const tempPath = NodePath.join(dir, `.${base}.tmp-${NodeCrypto.randomBytes(8).toString("hex")}`);
  try {
    await NodeFSP.writeFile(tempPath, content, { encoding: "utf8", flag: "wx", mode });
    await NodeFSP.rename(tempPath, targetPath);
  } catch (cause) {
    await NodeFSP.rm(tempPath, { force: true }).catch(() => undefined);
    throw cause;
  }
}

/**
 * Publishes `targetPath` atomically with strict no-overwrite semantics (`wx` temp + POSIX `link`).
 * Returns `true` when this call exclusively created `targetPath`, or `false` on `EEXIST`.
 */
async function atomicWriteExclusiveFile(
  targetPath: string,
  content: string,
  mode: number,
): Promise<boolean> {
  const dir = NodePath.dirname(targetPath);
  const base = NodePath.basename(targetPath);
  // Temp file intentionally does NOT end in `.json` so ArtifactStore.list() ignores it before link.
  const tempPath = NodePath.join(dir, `.${base}.tmp-${NodeCrypto.randomBytes(8).toString("hex")}`);
  try {
    await NodeFSP.writeFile(tempPath, content, { encoding: "utf8", flag: "wx", mode });
    try {
      await NodeFSP.link(tempPath, targetPath);
      return true;
    } catch (cause) {
      if (errorCodeOf(cause) === "EEXIST") {
        return false;
      }
      throw cause;
    }
  } finally {
    await NodeFSP.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

/**
 * Atomically registers migrated Open Artifacts on target host B without restarting Daemon B,
 * recognizing replayed registrations for the same artifact directory, publishing new records with
 * atomic no-overwrite semantics on ID collisions, and rolling back only records owned by this batch.
 * @public
 */
export async function registerMovedOpenArtifacts(
  options: RegisterMovedOpenArtifactsOptions,
): Promise<RegisterMovedOpenArtifactsResult> {
  if (options.records.length === 0) {
    return {
      registeredIds: [],
      idRemap: new Map<string, string>(),
    };
  }

  const resolvedFinalDir = normalizePath(options.finalDir);
  const finalArtifactsBase = normalizePath(
    NodePath.join(resolvedFinalDir, ".bottega", "artifacts"),
  );
  const realOpenArtifactHome = normalizePath(await realOrResolved(options.openArtifactHome));
  const realFinalDir = normalizePath(await realOrResolved(resolvedFinalDir));
  const realFinalArtifactsBase = normalizePath(
    await realOrResolved(NodePath.join(realFinalDir, ".bottega", "artifacts")),
  );
  const storeArtifactsDir = NodePath.join(options.openArtifactHome, "artifacts");
  const storeTrashDir = NodePath.join(options.openArtifactHome, "trash");

  await NodeFSP.mkdir(storeArtifactsDir, { recursive: true, mode: 0o700 });

  const prepared = await Promise.all(
    options.records.map(async (rawRecord) => {
      const record = decodeSanitizedRecord(rawRecord);
      const artifactDir = normalizePath(
        NodePath.resolve(resolvedFinalDir, ...record.relativeRoot.split("/")),
      );
      const realArtifactDir = normalizePath(await realOrResolved(artifactDir));
      return { record, artifactDir, realArtifactDir };
    }),
  );

  // Serialize concurrent registrations targeting the same resolved artifact root(s) in sorted
  // order (deadlock-free) while keeping distinct projects' artifact roots fully concurrent.
  const lockKeys = prepared.map((item) => `${realOpenArtifactHome}\0${item.realArtifactDir}`);

  return withSortedArtifactRootLocks(lockKeys, async () => {
    const readExistingForFinalDir = async (): Promise<Map<string, string>> => {
      const map = new Map<string, string>();
      const existingNames = (await NodeFSP.readdir(storeArtifactsDir)).sort(compareCodeUnits);
      for (const name of existingNames) {
        if (!name.endsWith(".json")) continue;
        const existing = await readRegularJsonFileNoFollow(NodePath.join(storeArtifactsDir, name));
        if (!existing) continue;
        const existingId = readOptionalString(existing.id);
        const existingRoot = readOptionalString(existing.root);
        if (
          !existingId ||
          !existingRoot ||
          !isOpenArtifactId(existingId) ||
          name !== `${existingId}.json`
        ) {
          continue;
        }
        const realExistingRoot = normalizePath(await realOrResolved(existingRoot));
        if (isStrictlyInside(realExistingRoot, realFinalArtifactsBase)) {
          if (!map.has(realExistingRoot)) {
            map.set(realExistingRoot, existingId);
          }
        }
      }
      return map;
    };

    // Re-read existing registrations INSIDE the per-root lock so concurrent calls for the same
    // artifact root observe the first call's committed registration and reuse its ID.
    const existingByRealRoot = await readExistingForFinalDir();

    const generateId = options.generateId ?? generateOpenArtifactId;
    const reservedIds = new Set<string>();
    const registeredIds: string[] = [];
    const idRemap = new Map<string, string>();
    const writtenRecordPaths: string[] = [];
    const markerBackups: Array<{
      readonly markerPath: string;
      readonly previousContent: string | null;
    }> = [];

    const syncArtifactMarkerId = async (
      artifactDir: string,
      record: SanitizedOpenArtifactRecord,
      finalId: string,
    ): Promise<void> => {
      const markerPath = NodePath.join(artifactDir, ".artifact.json");
      let previousContent: string | null = null;
      let markerObject: Record<string, unknown> = {
        type: record.type,
        id: finalId,
        release: record.typeRelease ?? null,
      };

      try {
        const markerStat = await NodeFSP.lstat(markerPath);
        if (!markerStat.isFile()) {
          throw new ProjectMoveError({
            code: "invalid_archive",
            message: `.artifact.json is not a regular file in ${record.relativeRoot}.`,
          });
        }
        previousContent = await NodeFSP.readFile(markerPath, "utf8");
        const parsed: unknown = JSON.parse(previousContent);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          throw new ProjectMoveError({
            code: "invalid_archive",
            message: `.artifact.json is corrupt in ${record.relativeRoot}.`,
          });
        }
        const existingObj = parsed as Record<string, unknown>;
        if (existingObj.id === finalId) {
          return;
        }
        markerObject = {
          ...existingObj,
          id: finalId,
        };
      } catch (cause) {
        if (isProjectMoveError(cause)) throw cause;
        if (errorCodeOf(cause) !== "ENOENT") {
          throw new ProjectMoveError({
            code: "invalid_archive",
            message: `Failed to read .artifact.json in ${record.relativeRoot}.`,
          });
        }
      }

      markerBackups.push({ markerPath, previousContent });
      await atomicWriteFile(markerPath, `${JSON.stringify(markerObject, null, 2)}\n`, 0o600);
    };

    try {
      for (const { record, artifactDir, realArtifactDir } of prepared) {
        if (!isStrictlyInside(artifactDir, finalArtifactsBase)) {
          throw new ProjectMoveError({
            code: "invalid_manifest",
            message: `Open Artifact relativeRoot escapes .bottega/artifacts/: ${record.relativeRoot}`,
          });
        }

        const dirStat = await NodeFSP.lstat(artifactDir).catch(() => null);
        if (!dirStat || !dirStat.isDirectory()) {
          throw new ProjectMoveError({
            code: "invalid_archive",
            message: `Open Artifact folder is missing on target: ${record.relativeRoot}`,
          });
        }

        const existingId = existingByRealRoot.get(realArtifactDir);
        if (existingId !== undefined) {
          reservedIds.add(existingId);
          if (existingId !== record.id) {
            idRemap.set(record.id, existingId);
            await syncArtifactMarkerId(artifactDir, record, existingId);
          }
          registeredIds.push(existingId);
          continue;
        }

        let finalId: string | null = null;
        for (let attempt = 0; attempt <= MAX_ID_COLLISION_ATTEMPTS; attempt += 1) {
          const candidate: string = attempt === 0 ? record.id : generateId();
          if (!isOpenArtifactId(candidate) || reservedIds.has(candidate)) {
            continue;
          }
          if (await pathExistsLstat(NodePath.join(storeTrashDir, `${candidate}.json`))) {
            continue;
          }

          const targetRecordPath = NodePath.join(storeArtifactsDir, `${candidate}.json`);
          const targetRecord = {
            id: candidate,
            root: artifactDir,
            project: resolvedFinalDir,
            type: record.type,
            typeSource: record.typeSource ?? null,
            typeRelease: record.typeRelease ?? null,
            owner: null,
            createdBy: null,
            title: record.title || "Untitled",
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
            pinnedAt: record.pinnedAt,
            openedAt: null,
            agentSeenAt: record.agentSeenAt ?? record.updatedAt,
            lastUserEditAt: record.lastUserEditAt ?? null,
          };

          const claimed = await atomicWriteExclusiveFile(
            targetRecordPath,
            `${JSON.stringify(targetRecord, null, 2)}\n`,
            0o600,
          );
          if (claimed) {
            writtenRecordPaths.push(targetRecordPath);
            reservedIds.add(candidate);
            existingByRealRoot.set(realArtifactDir, candidate);
            finalId = candidate;
            break;
          }
        }

        if (finalId === null) {
          throw new ProjectMoveError({
            code: "internal_error",
            message: `Could not allocate a unique Open Artifact ID after colliding on ${record.id}.`,
          });
        }

        if (finalId !== record.id) {
          idRemap.set(record.id, finalId);
          await syncArtifactMarkerId(artifactDir, record, finalId);
        }

        registeredIds.push(finalId);
      }

      return {
        registeredIds,
        idRemap,
      };
    } catch (cause) {
      // Roll back only registration records and `.artifact.json` edits owned by this batch.
      for (const recordPath of writtenRecordPaths) {
        await NodeFSP.rm(recordPath, { force: true }).catch(() => undefined);
      }
      for (let i = markerBackups.length - 1; i >= 0; i -= 1) {
        const backup = markerBackups[i]!;
        if (backup.previousContent === null) {
          await NodeFSP.rm(backup.markerPath, { force: true }).catch(() => undefined);
        } else {
          await atomicWriteFile(backup.markerPath, backup.previousContent, 0o600).catch(
            () => undefined,
          );
        }
      }
      if (isProjectMoveError(cause)) {
        throw cause;
      }
      throw new ProjectMoveError({
        code: "internal_error",
        message: `Failed to register moved Open Artifacts: ${cause instanceof Error ? cause.message : String(cause)}`,
      });
    }
  });
}

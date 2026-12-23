/**
 * [INPUT]: A workspace or worktree root path, or a project/worktree scope with server workspace guards.
 * [OUTPUT]: Canonical project-owned workspace resolution, safe realpath-contained ./DESIGN.md reads, and fence escaping.
 * [POS]: Shared server boundary for probing and injecting project ./DESIGN.md files for Bottega Design.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Bounded O_NOFOLLOW/O_NONBLOCK reads require Node fs constants and file handles.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  OpenArtifactProjectDesignInput,
  OpenArtifactProjectDesignResult,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import type * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";

const PROJECT_DESIGN_FILE_NAME = "DESIGN.md";
export const PROJECT_DESIGN_FILE_MAX_BYTES = 16 * 1024;

const OPEN_READ_FLAGS =
  NodeFS.constants.O_RDONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0) |
  (NodeFS.constants.O_NONBLOCK ?? 0);

function isRealPathInsideRoot(realWorkspaceRoot: string, realTarget: string): boolean {
  const relative = NodePath.relative(realWorkspaceRoot, realTarget);
  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${NodePath.sep}`) &&
    !NodePath.isAbsolute(relative)
  );
}

/**
 * Resolves `<workspaceRoot>/DESIGN.md` and rejects any symlink that escapes `workspaceRoot`.
 */
async function resolveContainedDesignFilePath(workspaceRoot: string): Promise<string | null> {
  if (!workspaceRoot.trim()) return null;
  let realWorkspaceRoot: string;
  try {
    realWorkspaceRoot = await NodeFSP.realpath(workspaceRoot);
  } catch {
    return null;
  }
  const candidate = NodePath.join(realWorkspaceRoot, PROJECT_DESIGN_FILE_NAME);
  let realTarget: string;
  try {
    realTarget = await NodeFSP.realpath(candidate);
  } catch {
    return null;
  }
  if (!isRealPathInsideRoot(realWorkspaceRoot, realTarget)) {
    return null;
  }
  return realTarget;
}

/** Trim any trailing partial UTF-8 sequence when slicing a buffer at a byte boundary. */
export function trimIncompleteUtf8Tail(buffer: Buffer): Buffer {
  let end = buffer.length;
  // Walk back at most 3 continuation bytes (0b10xxxxxx) to inspect the lead byte.
  let continuationCount = 0;
  while (end > 0 && continuationCount < 3 && (buffer[end - 1]! & 0xc0) === 0x80) {
    end -= 1;
    continuationCount += 1;
  }
  if (end === 0) return buffer.subarray(0, 0);
  const lead = buffer[end - 1]!;
  let expectedLength = 1;
  if ((lead & 0x80) === 0x00) expectedLength = 1;
  else if ((lead & 0xe0) === 0xc0) expectedLength = 2;
  else if ((lead & 0xf0) === 0xe0) expectedLength = 3;
  else if ((lead & 0xf8) === 0xf0) expectedLength = 4;
  else return buffer.subarray(0, end - 1);
  const actualLength = continuationCount + 1;
  return actualLength < expectedLength ? buffer.subarray(0, end - 1) : buffer;
}

export async function readProjectDesignFile(
  workspaceRoot: string,
): Promise<{ readonly content: string; readonly truncated: boolean } | null> {
  const realTarget = await resolveContainedDesignFilePath(workspaceRoot);
  if (realTarget === null) return null;
  const handle = await NodeFSP.open(realTarget, OPEN_READ_FLAGS).catch(() => null);
  if (handle === null) return null;
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return null;
    const buffer = Buffer.alloc(PROJECT_DESIGN_FILE_MAX_BYTES + 1);
    let totalRead = 0;
    while (totalRead < buffer.length) {
      const { bytesRead } = await handle.read(buffer, totalRead, buffer.length - totalRead, null);
      if (bytesRead === 0) break;
      totalRead += bytesRead;
    }
    const truncated = totalRead > PROJECT_DESIGN_FILE_MAX_BYTES;
    const rawSlice = buffer.subarray(0, Math.min(totalRead, PROJECT_DESIGN_FILE_MAX_BYTES));
    const safeSlice = truncated ? trimIncompleteUtf8Tail(rawSlice) : rawSlice;
    const content = safeSlice.toString("utf8").trim();
    if (content.length === 0) return null;
    return { content, truncated };
  } catch {
    return null;
  } finally {
    await handle.close().catch(() => {});
  }
}

export async function hasProjectDesignFile(workspaceRoot: string): Promise<boolean> {
  return (await readProjectDesignFile(workspaceRoot)) !== null;
}

export function escapeUntrustedDesignFence(content: string): string {
  return content.replace(/<(?=\/?project_design_reference\b)/gi, "&lt;");
}

async function resolveRealDirectoryPath(target: string): Promise<string | null> {
  if (!target.trim()) return null;
  try {
    return await NodeFSP.realpath(NodePath.resolve(target));
  } catch {
    return null;
  }
}

export interface ProjectDesignWorkspaceDeps {
  readonly projectStore: ProjectStore.ProjectStoreV2["Service"] | undefined;
  readonly knownWorkspaces?: KnownWorkspaces.KnownWorkspaces["Service"] | undefined;
  readonly listProjectWorktrees?:
    | ((workspaceRoot: string) => Effect.Effect<ReadonlyArray<string>>)
    | undefined;
}

/**
 * Canonical workspace resolver shared by `./DESIGN.md` probing and `design-options` skill injection.
 * Only authorizes `project.workspaceRoot`, `project.trackedFolders`, or Git worktrees owned by `project`.
 */
export const resolveProjectDesignWorkspaceRoot = Effect.fn("ProjectDesignFile.resolveWorkspace")(
  function* (
    input: { readonly projectId: ProjectId; readonly worktreePath?: string | null | undefined },
    deps: ProjectDesignWorkspaceDeps,
  ): Effect.fn.Return<string | undefined> {
    if (!deps.projectStore) return undefined;
    const project = yield* deps.projectStore
      .get(input.projectId)
      .pipe(Effect.option, Effect.map(Option.flatten));
    if (Option.isNone(project)) return undefined;

    const requestedWorktree = input.worktreePath?.trim();
    if (!requestedWorktree) return project.value.workspaceRoot;

    if (deps.knownWorkspaces) {
      const allowed = yield* deps.knownWorkspaces.assertContains(requestedWorktree).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (!allowed) return undefined;
    }

    const realRequested = yield* Effect.promise(() => resolveRealDirectoryPath(requestedWorktree));
    if (realRequested === null) return undefined;

    const directCandidates = [
      project.value.workspaceRoot,
      ...(project.value.trackedFolders ?? []).map((folder) => folder.path),
    ];
    for (const candidate of directCandidates) {
      const realCandidate = yield* Effect.promise(() => resolveRealDirectoryPath(candidate));
      if (realCandidate !== null && realCandidate === realRequested) {
        return realRequested;
      }
    }

    if (deps.listProjectWorktrees) {
      const gitWorktrees = yield* deps.listProjectWorktrees(project.value.workspaceRoot);
      for (const worktree of gitWorktrees) {
        const realGitWorktree = yield* Effect.promise(() => resolveRealDirectoryPath(worktree));
        if (realGitWorktree !== null && realGitWorktree === realRequested) {
          return realRequested;
        }
      }
    }

    return undefined;
  },
);

export const probeWorkspaceDesignFile = Effect.fn("ProjectDesignFile.probe")(function* (
  input: OpenArtifactProjectDesignInput,
  deps: ProjectDesignWorkspaceDeps,
): Effect.fn.Return<OpenArtifactProjectDesignResult> {
  const targetRoot = yield* resolveProjectDesignWorkspaceRoot(input, deps);
  if (targetRoot === undefined) return { hasDesignFile: false };
  const hasDesignFile = yield* Effect.tryPromise({
    try: () => hasProjectDesignFile(targetRoot),
    catch: () => false,
  }).pipe(Effect.orElseSucceed(() => false));
  return { hasDesignFile };
});

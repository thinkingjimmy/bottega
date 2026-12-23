/**
 * [INPUT]: A project's workspaceRoot plus a raw relative path from an App or Base cell.
 * [OUTPUT]: Strict lexical and realpath-verified project file resolution returning safe relative paths or typed refusal statuses.
 * [POS]: Server-side workspace boundary enforcement for App/Base project file opening.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Realpath and lstat boundary checks operate directly on host filesystem entries.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  parseProjectFilePath,
  type AppResolveProjectFileResult,
  type AppResolveProjectFileStatus,
} from "@t3tools/contracts/bottega";

function errorCode(cause: unknown): string | undefined {
  return cause instanceof Error && "code" in cause && typeof cause.code === "string"
    ? cause.code
    : undefined;
}

function isStrictlyWithinRoot(realRoot: string, target: string): boolean {
  const relative = NodePath.relative(realRoot, target);
  return (
    relative !== "" &&
    relative !== "." &&
    relative !== ".." &&
    !relative.startsWith(`..${NodePath.sep}`) &&
    !NodePath.isAbsolute(relative)
  );
}

/**
 * Inspects ancestor segments and broken symlinks when `realpath(candidate)` throws ENOENT/ENOTDIR,
 * distinguishing an escaping symlink from an ordinary missing file.
 */
async function classifyMissingTarget(
  realRoot: string,
  segments: readonly string[],
): Promise<"outside_workspace" | "not_found" | "unauthorized"> {
  let current = realRoot;
  for (const segment of segments) {
    const next = NodePath.join(current, segment);
    let stat: Awaited<ReturnType<typeof NodeFSP.lstat>>;
    try {
      stat = await NodeFSP.lstat(next);
    } catch (cause) {
      const code = errorCode(cause);
      if (code === "EACCES" || code === "EPERM") return "unauthorized";
      return "not_found";
    }
    if (stat.isSymbolicLink()) {
      try {
        const resolved = await NodeFSP.realpath(next);
        if (!isStrictlyWithinRoot(realRoot, resolved)) {
          return "outside_workspace";
        }
        current = resolved;
        continue;
      } catch (cause) {
        const code = errorCode(cause);
        if (code === "EACCES" || code === "EPERM") return "unauthorized";
        try {
          const linkTarget = await NodeFSP.readlink(next);
          const resolvedLink = NodePath.resolve(current, linkTarget);
          if (!isStrictlyWithinRoot(realRoot, resolvedLink)) {
            return "outside_workspace";
          }
        } catch {
          return "outside_workspace";
        }
        return "not_found";
      }
    }
    current = next;
  }
  return "not_found";
}

async function resolveWithinRoot(
  rootPath: string,
  normalizedPath: string,
): Promise<AppResolveProjectFileStatus | "root_unavailable"> {
  let realRoot: string;
  try {
    realRoot = await NodeFSP.realpath(rootPath);
  } catch (cause) {
    const code = errorCode(cause);
    if (code === "EACCES" || code === "EPERM") return "unauthorized";
    return "root_unavailable";
  }

  const segments = normalizedPath.split("/");
  const candidate = NodePath.resolve(realRoot, ...segments);
  if (!isStrictlyWithinRoot(realRoot, candidate)) {
    return "outside_workspace";
  }

  let realTarget: string;
  try {
    realTarget = await NodeFSP.realpath(candidate);
  } catch (cause) {
    const code = errorCode(cause);
    if (code === "ENOENT" || code === "ENOTDIR") {
      return classifyMissingTarget(realRoot, segments);
    }
    if (code === "ELOOP") return "invalid_path";
    if (code === "EACCES" || code === "EPERM") return "unauthorized";
    return "unavailable";
  }

  if (!isStrictlyWithinRoot(realRoot, realTarget)) {
    return "outside_workspace";
  }

  try {
    const stat = await NodeFSP.stat(realTarget);
    if (!stat.isFile()) {
      return "not_a_file";
    }
  } catch (cause) {
    const code = errorCode(cause);
    if (code === "ENOENT" || code === "ENOTDIR") return "not_found";
    if (code === "EACCES" || code === "EPERM") return "unauthorized";
    return "unavailable";
  }

  return "ok";
}

export async function resolveProjectFile(input: {
  readonly workspaceRoot: string;
  readonly path: string;
}): Promise<AppResolveProjectFileResult> {
  const parsed = parseProjectFilePath(input.path);
  if (!parsed.ok) {
    return { status: parsed.reason };
  }
  const normalizedPath = parsed.path;

  const projectStatus = await resolveWithinRoot(input.workspaceRoot, normalizedPath);
  if (projectStatus === "ok") {
    return { status: "ok", relativePath: normalizedPath };
  }
  return {
    status: projectStatus === "root_unavailable" ? "unavailable" : projectStatus,
  };
}

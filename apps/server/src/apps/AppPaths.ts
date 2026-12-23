/**
 * [INPUT]: A known project root, validated path segments, and Node filesystem operations.
 * [OUTPUT]: Directory, file, and error helpers shared by the App and attachment services.
 * [POS]: Confines app access to the project's managed folders.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- App roots and reads must reject symbolic links.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as Schema from "effect/Schema";
import { AppRuntimeError, type BottegaErrorCode } from "@t3tools/contracts/bottega";

export function appError(message: string, code: BottegaErrorCode = "invalid_request") {
  return new AppRuntimeError({ code, message });
}

const isRuntimeError = Schema.is(AppRuntimeError);

export function mapAppError(cause: unknown) {
  return isRuntimeError(cause)
    ? cause
    : appError("The App files could not be accessed.", "host_unavailable");
}

const isMissing = (cause: unknown) =>
  cause instanceof Error && "code" in cause && cause.code === "ENOENT";

export async function statIfPresent(filename: string) {
  try {
    return await NodeFSP.lstat(filename);
  } catch (cause) {
    if (!isMissing(cause)) throw cause;
  }
}

export async function appDirectory(root: string, parts: readonly string[], create = false) {
  let directory = root;
  for (const segment of parts) {
    directory = NodePath.join(directory, segment);
    let stat = await statIfPresent(directory);
    if (stat === undefined && create) {
      try {
        await NodeFSP.mkdir(directory, { mode: 0o700 });
      } catch (cause) {
        if (!(cause instanceof Error && "code" in cause && cause.code === "EEXIST")) throw cause;
      }
      stat = await statIfPresent(directory);
    }
    if (stat === undefined) return;
    if (!stat.isDirectory()) throw appError("The App path contains an invalid directory.");
  }
  return directory;
}

export async function appFile(directory: string, relative: string) {
  const parts = relative.split("/");
  const basename = parts.pop()!;
  const parent = await appDirectory(directory, parts);
  if (parent === undefined) return;
  const filename = NodePath.join(parent, basename);
  if ((await statIfPresent(filename))?.isFile()) return filename;
}

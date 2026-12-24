/**
 * [INPUT]: Project paths, validated manual upload payloads, and verified or project-scoped source file paths.
 * [OUTPUT]: Content-addressed attachments with server-sniffed MIME types and sizes, plus safe HTTP file resolution.
 * [POS]: AppRegistry checks project scope before accessing these files; manual and agent uploads share mediaSniff.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Uploads use an atomic file link, fd-pinned streaming, and a native content hash.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  APP_AGENT_FILE_LIMIT,
  APP_FILE_LIMIT,
  appFileUrl,
  type AppFilePutInput,
} from "@t3tools/contracts/bottega";
import { sniffMediaType } from "../bottega/mediaSniff.ts";
import { appDirectory, appError, appFile } from "./AppPaths.ts";

const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]{1,}:/i;
const STREAM_CHUNK_BYTES = 64 * 1024;
const SNIFF_HEAD_BYTES = 32;
const INVALID_SOURCE_ERRNOS = new Set(["ENOENT", "ENOTDIR", "EISDIR", "ELOOP", "EINVAL", "ENXIO"]);

function errorCode(cause: unknown): string | undefined {
  return cause instanceof Error && "code" in cause && typeof cause.code === "string"
    ? cause.code
    : undefined;
}

function tooLargeMessage(maxBytes: number): string {
  const mib = Math.round(maxBytes / (1024 * 1024));
  return mib > 0 ? `The file exceeds ${mib} MB.` : `The file exceeds ${maxBytes} bytes.`;
}

function isWithinRoot(realRoot: string, realTarget: string): boolean {
  const relative = NodePath.relative(realRoot, realTarget);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${NodePath.sep}`) &&
    !NodePath.isAbsolute(relative)
  );
}

export async function readUpTo(
  handle: NodeFSP.FileHandle,
  maxBytes: number,
  position: number,
): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(maxBytes);
  let filled = 0;
  while (filled < maxBytes) {
    const { bytesRead } = await handle.read(buffer, filled, maxBytes - filled, position + filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return buffer.subarray(0, filled);
}

export async function writeAll(handle: NodeFSP.FileHandle, data: Uint8Array): Promise<void> {
  let offset = 0;
  while (offset < data.length) {
    const { bytesWritten } = await handle.write(data, offset, data.length - offset);
    if (bytesWritten === 0)
      throw appError("The attachment could not be written.", "host_unavailable");
    offset += bytesWritten;
  }
}

async function linkDeduplicated(directory: string, temporary: string, id: string): Promise<void> {
  const filename = NodePath.join(directory, id);
  try {
    await NodeFSP.link(temporary, filename);
  } catch (cause) {
    if (!(errorCode(cause) === "EEXIST" && (await appFile(directory, id)))) throw cause;
  }
}

export async function putAttachment(
  root: string,
  { projectId, name, bytes }: typeof AppFilePutInput.Type,
) {
  const data = Buffer.from(bytes, "base64");
  if (data.length > APP_FILE_LIMIT) throw appError("The file exceeds 25 MB.", "too_large");
  if (data.toString("base64") !== bytes) throw appError("The file contents must be Base64.");
  const { type, storageExt } = sniffMediaType(data.subarray(0, SNIFF_HEAD_BYTES), {
    sourcePath: name,
  });
  const id = `${NodeCrypto.createHash("sha256").update(data).digest("hex")}.${storageExt}`;
  const directory = (await appDirectory(root, [".bottega", "files"], true))!;
  if (!(await appFile(directory, id))) {
    const temporary = NodePath.join(directory, `.upload-${NodeCrypto.randomUUID()}`);
    try {
      await NodeFSP.writeFile(temporary, data, { flag: "wx", mode: 0o600 });
      await linkDeduplicated(directory, temporary, id);
    } finally {
      await NodeFSP.rm(temporary, { force: true });
    }
  }
  return { id, url: appFileUrl(projectId, id), type, size: data.length };
}

export interface VerifiedFileAttachmentInput {
  readonly projectId: ProjectId;
  readonly sourcePath: string;
  readonly trustedMimeType?: string | undefined;
  readonly maxBytes?: number | undefined;
}

/**
 * Ingests an already-trusted local file path into `.bottega/files` via an open file descriptor,
 * sniffing real media type from the first 32 bytes and enforcing a single-pass streaming size ceiling.
 * @public
 */
export async function putAttachmentFromVerifiedFile(
  root: string,
  {
    projectId,
    sourcePath,
    trustedMimeType,
    maxBytes = APP_AGENT_FILE_LIMIT,
  }: VerifiedFileAttachmentInput,
) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw appError("The maximum attachment size is invalid.", "invalid_request");
  }
  const openFlags =
    NodeFS.constants.O_RDONLY |
    (NodeFS.constants.O_NOFOLLOW ?? 0) |
    (NodeFS.constants.O_NONBLOCK ?? 0);
  let sourceHandle: NodeFSP.FileHandle;
  try {
    sourceHandle = await NodeFSP.open(sourcePath, openFlags);
  } catch (cause) {
    const code = errorCode(cause);
    if (code !== undefined && INVALID_SOURCE_ERRNOS.has(code)) {
      throw appError("The file must be an existing regular file.", "invalid_request");
    }
    throw cause;
  }

  try {
    const stat = await sourceHandle.stat();
    if (!stat.isFile()) {
      throw appError("The file must be a regular file.", "invalid_request");
    }
    if (stat.size > maxBytes) {
      throw appError(tooLargeMessage(maxBytes), "too_large");
    }

    const headBytes = await readUpTo(sourceHandle, SNIFF_HEAD_BYTES, 0);
    if (headBytes.length > maxBytes) {
      throw appError(tooLargeMessage(maxBytes), "too_large");
    }
    const { type, storageExt } = sniffMediaType(headBytes, {
      sourcePath,
      trustedMimeType,
    });

    const directory = (await appDirectory(root, [".bottega", "files"], true))!;
    const temporary = NodePath.join(directory, `.upload-${NodeCrypto.randomUUID()}`);
    const writeFlags =
      NodeFS.constants.O_CREAT | NodeFS.constants.O_EXCL | NodeFS.constants.O_WRONLY;
    let outHandle: NodeFSP.FileHandle | undefined;
    try {
      outHandle = await NodeFSP.open(temporary, writeFlags, 0o600);
      const hash = NodeCrypto.createHash("sha256");
      let totalBytes = 0;

      if (headBytes.length > 0) {
        hash.update(headBytes);
        await writeAll(outHandle, headBytes);
        totalBytes = headBytes.length;
      }

      const chunk = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
      while (true) {
        const { bytesRead } = await sourceHandle.read(chunk, 0, chunk.length, totalBytes);
        if (bytesRead === 0) break;
        totalBytes += bytesRead;
        if (totalBytes > maxBytes) {
          throw appError(tooLargeMessage(maxBytes), "too_large");
        }
        const slice = chunk.subarray(0, bytesRead);
        hash.update(slice);
        await writeAll(outHandle, slice);
      }

      await outHandle.close();
      outHandle = undefined;

      const id = `${hash.digest("hex")}.${storageExt}`;
      await linkDeduplicated(directory, temporary, id);
      return { id, url: appFileUrl(projectId, id), type, size: totalBytes };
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

export interface ProjectFileAttachmentInput {
  readonly projectId: ProjectId;
  readonly path: string;
  readonly name?: string | undefined;
  readonly allowedRoots?: readonly string[] | undefined;
}

async function resolveRealTarget(
  rawPath: string,
  realRoots: readonly string[],
): Promise<string | undefined> {
  const candidates = NodePath.isAbsolute(rawPath)
    ? [rawPath]
    : realRoots.map((root) => NodePath.resolve(root, rawPath));
  for (const candidate of candidates) {
    let realTarget: string;
    try {
      realTarget = await NodeFSP.realpath(candidate);
    } catch (cause) {
      const code = errorCode(cause);
      if (code === "ENOENT" || code === "ENOTDIR") continue;
      if (code !== undefined && INVALID_SOURCE_ERRNOS.has(code)) {
        throw appError("The file path must stay inside the project.", "invalid_request");
      }
      throw cause;
    }
    if (realRoots.some((allowedRoot) => isWithinRoot(allowedRoot, realTarget))) {
      return realTarget;
    }
    throw appError("The file path must stay inside the project.", "invalid_request");
  }
  return undefined;
}

export async function putAttachmentFromProjectFile(
  projectRoot: string,
  { projectId, path: rawPath, name, allowedRoots }: ProjectFileAttachmentInput,
) {
  if (rawPath.trim().length === 0 || rawPath.includes("\0") || URL_SCHEME_PATTERN.test(rawPath)) {
    throw appError("The file path must be a local path inside the project.", "invalid_request");
  }
  let displayName: string | undefined;
  if (name !== undefined) {
    const trimmed = name.trim();
    if (name.includes("\0") || trimmed.length === 0 || trimmed.length > 255) {
      throw appError("The attachment name must be 1 to 255 characters.", "invalid_request");
    }
    displayName = trimmed;
  }

  const rootCandidates = allowedRoots && allowedRoots.length > 0 ? allowedRoots : [projectRoot];
  const realRoots: string[] = [];
  for (const rootCandidate of rootCandidates) {
    try {
      const resolved = await NodeFSP.realpath(rootCandidate);
      if (!realRoots.includes(resolved)) realRoots.push(resolved);
    } catch (cause) {
      if (rootCandidate === projectRoot) throw cause;
    }
  }
  if (realRoots.length === 0) {
    throw appError("The project folder could not be resolved.", "invalid_request");
  }

  const realTarget = await resolveRealTarget(rawPath, realRoots);
  if (realTarget === undefined) {
    throw appError("The file was not found inside the project.", "invalid_request");
  }

  const stored = await putAttachmentFromVerifiedFile(projectRoot, {
    projectId,
    sourcePath: realTarget,
  });
  return {
    ...stored,
    name: displayName ?? NodePath.basename(realTarget),
  };
}

export async function readAttachment(root: string, id: string) {
  const directory = await appDirectory(root, [".bottega", "files"]);
  return directory === undefined ? undefined : appFile(directory, id);
}

export async function inspectAttachment(
  root: string,
  id: string,
): Promise<{ readonly type: string; readonly size: number } | undefined> {
  const filename = await readAttachment(root, id);
  if (filename === undefined) return undefined;
  const openFlags =
    NodeFS.constants.O_RDONLY |
    (NodeFS.constants.O_NOFOLLOW ?? 0) |
    (NodeFS.constants.O_NONBLOCK ?? 0);
  let handle: NodeFSP.FileHandle;
  try {
    handle = await NodeFSP.open(filename, openFlags);
  } catch (cause) {
    const code = errorCode(cause);
    if (code !== undefined && INVALID_SOURCE_ERRNOS.has(code)) return undefined;
    throw cause;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return undefined;
    const headBytes = await readUpTo(handle, SNIFF_HEAD_BYTES, 0);
    const { type } = sniffMediaType(headBytes, { sourcePath: filename });
    return { type, size: stat.size };
  } finally {
    await handle.close().catch(() => {});
  }
}

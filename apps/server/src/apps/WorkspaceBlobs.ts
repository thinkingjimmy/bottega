/**
 * [INPUT]: A bounded transfer, a verified project root and one chunk at a time.
 * [OUTPUT]: Verified blob bytes or a complete new image linked without replacing any file.
 * [POS]: Workspace service disk operations. The staging name is never an attachment or an SDK path.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Publication needs descriptor chmod, stat identity and atomic no-replace links.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { WORKSPACE_CHUNK_BYTES, WORKSPACE_BLOB_BYTES } from "@t3tools/contracts/bottega";
import { imageMimeTypeFromBytes } from "@t3tools/shared/image";
import { protectProjectFolder } from "../projectDb/ProjectFolder.ts";
import {
  checkedFile,
  directory,
  exactRead,
  exactWrite,
  fail,
  identity,
  openVerified,
  plainPermissions,
  stamp,
  stat,
  withFile,
  type Root,
} from "./WorkspaceDisk.ts";

export type Download = { fingerprint?: string; hash: NodeCrypto.Hash; mime?: string };
export async function download(root: Root, relative: string, source: Download, offset: number) {
  const result = await withFile(root, relative, false, async (handle, s, verify) => {
    if (source.fingerprint && source.fingerprint !== stamp(s)) fail("conflict");
    if (s.size > WORKSPACE_BLOB_BYTES) fail("too_large");
    const size = Number(s.size);
    const bytes = await exactRead(handle, offset, Math.min(WORKSPACE_CHUNK_BYTES, size - offset));
    if (stamp(s) !== stamp(await verify())) fail("conflict");
    source.fingerprint = stamp(s);
    source.mime ??= imageMimeTypeFromBytes(bytes) ?? "application/octet-stream";
    const done = offset + bytes.length === size;
    if (size > WORKSPACE_CHUNK_BYTES) {
      source.hash.update(bytes);
      if (done) {
        const check = NodeCrypto.createHash("sha256");
        for (let pos = 0; pos < size; pos += WORKSPACE_CHUNK_BYTES) {
          check.update(await exactRead(handle, pos, Math.min(WORKSPACE_CHUNK_BYTES, size - pos)));
        }
        if (!source.hash.digest().equals(check.digest()) || stamp(await verify()) !== stamp(s))
          fail("conflict");
      }
    }
    return {
      data: bytes.toString("base64"),
      size,
      offset: offset + bytes.length,
      done,
      mime: source.mime,
    };
  });
  if (stamp((await checkedFile(root, relative)).s) !== source.fingerprint) fail("conflict");
  return result;
}
const managed = ".bottega/files";
const prefix = ".upload-workspace-";
const staged = /^\.upload-workspace-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
export type Upload = {
  size: number;
  mime: string;
  parent: string;
  name: string;
  file: string;
  fingerprint: string;
};
export async function cleanupUpload(root: Root, upload: Upload) {
  const { real } = await directory(root, managed);
  const name = NodePath.join(real, upload.name);
  const s = await stat(name).catch(() => undefined);
  if (s?.isFile() && identity(s) === upload.file) await NodeFSP.unlink(name);
}
export async function sweepUploads(root: Root, active: ReadonlySet<string>) {
  const { real } = await directory(root, managed);
  for (const name of await NodeFSP.readdir(real)) {
    if (!staged.test(name) || active.has(name)) continue;
    const file = NodePath.join(real, name);
    const s = await stat(file).catch(() => undefined);
    if (s?.isFile() && !active.has(name)) await NodeFSP.unlink(file);
  }
}
const extMime = new Map([
  [".gif", "image/gif"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);
export async function stage(
  root: Root,
  relative: string,
  size: number,
  mime: string,
  name: string,
) {
  if (size < 1 || extMime.get(NodePath.extname(relative).toLowerCase()) !== mime)
    fail("unsupported_format");
  if (size > WORKSPACE_BLOB_BYTES) fail("too_large");
  const parent = identity((await directory(root, NodePath.posix.dirname(relative))).s);
  await protectProjectFolder(root.path);
  for (const dir of [".bottega", managed]) {
    await NodeFSP.mkdir(NodePath.join(root.path, dir), { mode: 0o700 }).catch(
      (e: NodeJS.ErrnoException) => {
        if (e.code !== "EEXIST") throw e;
      },
    );
    await directory(root, dir);
  }
  const filename = NodePath.join(root.path, managed, name);
  const handle = await NodeFSP.open(filename, "wx", 0o600);
  try {
    const s = await handle.stat({ bigint: true });
    if (!s.ino || s.nlink !== 1n || !s.isFile() || identity(await stat(filename)) !== identity(s))
      fail("unsupported_filesystem");
    return { name, size, mime, parent, file: identity(s), fingerprint: stamp(s) };
  } catch (error) {
    await NodeFSP.unlink(filename).catch(() => {});
    throw error;
  } finally {
    await handle.close();
  }
}
export const stagingName = () => prefix + NodeCrypto.randomUUID();
async function openStage(root: Root, upload: Upload, offset: number) {
  const { real } = await directory(root, managed);
  const filename = NodePath.join(real, upload.name);
  const s = await stat(filename);
  if (!s.isFile() || stamp(s) !== upload.fingerprint || s.size !== BigInt(offset) || s.nlink !== 1n)
    fail("conflict");
  return { filename, handle: await openVerified(filename, s, true) };
}
export async function appendChunk(root: Root, upload: Upload, offset: number, data: string) {
  const bytes = Buffer.from(data, "base64");
  if (
    !bytes.length ||
    bytes.length > WORKSPACE_CHUNK_BYTES ||
    bytes.toString("base64") !== data ||
    offset + bytes.length > upload.size
  )
    fail("conflict");
  const { handle } = await openStage(root, upload, offset);
  try {
    await exactWrite(handle, bytes, offset);
    const s = await handle.stat({ bigint: true });
    if (s.nlink !== 1n || s.size !== BigInt(offset + bytes.length)) fail("conflict");
    upload.fingerprint = stamp(s);
    return offset + bytes.length;
  } finally {
    await handle.close();
  }
}
export async function publish(
  root: Root,
  relative: string,
  upload: Upload,
  check: () => Promise<void>,
  platform: NodeJS.Platform,
) {
  const parent = NodePath.posix.dirname(relative);
  const target = await directory(root, parent);
  if (identity(target.s) !== upload.parent) fail("conflict");
  await plainPermissions(target.real, platform);
  await plainPermissions((await directory(root, managed)).real, platform);
  const { filename, handle } = await openStage(root, upload, upload.size);
  let fingerprint: string;
  try {
    const header = await exactRead(handle, 0, Math.min(upload.size, 32));
    if (imageMimeTypeFromBytes(header) !== upload.mime) fail("unsupported_format");
    const mode = 0o666 & ~process.umask();
    await handle.chmod(mode);
    await handle.sync();
    const s = await handle.stat({ bigint: true });
    if (
      Number(s.mode & 0o7777n) !== mode ||
      s.nlink !== 1n ||
      identity(s) !== upload.file ||
      s.size !== BigInt(upload.size)
    )
      fail("unsupported_filesystem");
    fingerprint = stamp(s);
  } finally {
    await handle.close();
  }
  await check();
  const confirmed = await directory(root, parent);
  if (identity(confirmed.s) !== upload.parent || confirmed.s.mode !== target.s.mode)
    fail("conflict");
  await directory(root, managed);
  if (stamp(await stat(filename)) !== fingerprint) fail("conflict");
  await NodeFSP.link(filename, NodePath.join(confirmed.real, NodePath.posix.basename(relative)));
  return { status: "ok" as const, path: relative, size: upload.size };
}

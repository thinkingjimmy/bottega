/**
 * [INPUT]: An authorized canonical workspace root and project-relative paths.
 * [OUTPUT]: Metadata-only pages, byte revisions and staged replacements of existing documents.
 * [POS]: Restricted disk primitives shared by versioned text and chunked binary operations.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- Bigint inode identity and O_NOFOLLOW are required at this boundary.
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  validAppPath,
  WORKSPACE_TEXT_BYTES,
  type WorkspaceEntry,
  type WorkspaceFailure,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";

export function fail(status: WorkspaceFailure["status"]): never {
  throw { status } satisfies WorkspaceFailure;
}
function diskError(error: unknown): WorkspaceFailure {
  if (typeof error === "object" && error !== null && "status" in error)
    return error as WorkspaceFailure;
  switch ((error as NodeJS.ErrnoException)?.code) {
    case "ENOENT":
    case "ENOTDIR":
      return { status: "not_found" };
    case "EEXIST":
      return { status: "already_exists" };
    case "EPERM":
    case "EACCES":
    case "ELOOP":
      return { status: "permission_denied" };
    default:
      return { status: "unsupported_filesystem" };
  }
}
export const disk = <A>(action: () => Promise<A>) =>
  Effect.tryPromise({ try: action, catch: diskError }).pipe(Effect.uninterruptible);
export const identity = (s: NodeFS.BigIntStats) => [s.dev, s.ino].join(":");
export const stamp = (s: NodeFS.BigIntStats) =>
  [identity(s), s.size, s.mtimeNs, s.ctimeNs].join(":");
export const stat = (name: string) => NodeFSP.lstat(name, { bigint: true });
export type Root = { readonly path: string; readonly identity: string };
export async function resolveRoot(workspace: string): Promise<Root> {
  const root = await NodeFSP.realpath(workspace);
  const s = await stat(root);
  if (!s.isDirectory() || !s.ino) fail("unsupported_filesystem");
  return { path: root, identity: identity(s) };
}
export async function directory(root: Root, relative: string) {
  let real = root.path;
  let s = await stat(real);
  if (!s.isDirectory() || identity(s) !== root.identity || (await NodeFSP.realpath(real)) !== real)
    fail("stale_snapshot");
  for (const part of relative === "." ? [] : relative.split("/")) {
    real = NodePath.join(real, part);
    s = await stat(real);
    if (!s.isDirectory() || !s.ino || (await NodeFSP.realpath(real)) !== real)
      fail("permission_denied");
  }
  return { real, s };
}
export async function checkedFile(root: Root, relative: string) {
  const { real } = await directory(root, NodePath.posix.dirname(relative));
  const name = NodePath.join(real, NodePath.posix.basename(relative));
  const s = await stat(name);
  if (!s.isFile() || s.nlink !== 1n || !s.ino || (await NodeFSP.realpath(name)) !== name)
    fail("permission_denied");
  return { s, name };
}
export async function openVerified(name: string, s: NodeFS.BigIntStats, write = false) {
  if (!NodeFS.constants.O_NOFOLLOW) fail("unsupported_filesystem");
  const handle = await NodeFSP.open(
    name,
    (write ? NodeFS.constants.O_RDWR : NodeFS.constants.O_RDONLY) |
      NodeFS.constants.O_NOFOLLOW |
      NodeFS.constants.O_NONBLOCK,
  );
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile() || opened.nlink !== 1n || stamp(opened) !== stamp(s)) fail("conflict");
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}
export async function withFile<A>(
  root: Root,
  relative: string,
  write: boolean,
  run: (
    handle: NodeFSP.FileHandle,
    s: NodeFS.BigIntStats,
    verify: () => Promise<NodeFS.BigIntStats>,
  ) => Promise<A>,
) {
  const { s, name } = await checkedFile(root, relative);
  const handle = await openVerified(name, s, write);
  try {
    const verify = async () => {
      const after = await handle.stat({ bigint: true });
      if (after.nlink !== 1n || stamp(after) !== stamp((await checkedFile(root, relative)).s))
        fail("conflict");
      return after;
    };
    return await run(handle, s, verify);
  } finally {
    await handle.close();
  }
}
export async function exactRead(handle: NodeFSP.FileHandle, offset: number, count: number) {
  const bytes = Buffer.allocUnsafe(count);
  for (let n = 0; n < count;) {
    const { bytesRead } = await handle.read(bytes, n, count - n, offset + n);
    if (!bytesRead) fail("conflict");
    n += bytesRead;
  }
  return bytes;
}
export async function exactWrite(handle: NodeFSP.FileHandle, bytes: Buffer, offset: number) {
  for (let n = 0; n < bytes.length;) {
    const { bytesWritten } = await handle.write(bytes, n, bytes.length - n, offset + n);
    if (!bytesWritten) fail("unsupported_filesystem");
    n += bytesWritten;
  }
}
const revision = (bytes: Buffer) =>
  NodeCrypto.createHash("sha256").update(bytes).digest("base64url");
const metadata = (s: NodeFS.BigIntStats, bytes: Buffer) => ({
  size: bytes.length,
  mtimeMs: Number(s.mtimeNs) / 1e6,
  revision: revision(bytes),
});
function endings(text: string) {
  const crlf = text.includes("\r\n");
  const single = text.replaceAll("\r\n", "");
  const cr = single.includes("\r"),
    lf = single.includes("\n");
  if (Number(crlf) + Number(cr) + Number(lf) > 1) return "mixed" as const;
  return crlf ? ("crlf" as const) : cr ? ("cr" as const) : lf ? ("lf" as const) : ("none" as const);
}
const bom = Buffer.from([0xef, 0xbb, 0xbf]);
const invalidText = (text: string) =>
  text.startsWith("\uFEFF") || /[\u0000-\u0008\u000e-\u001f]/u.test(text);
function decode(bytes: Buffer) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    fail("unsupported_format");
  }
  if (invalidText(text)) fail("unsupported_format");
  return { text, eol: endings(text) };
}
async function original(
  handle: NodeFSP.FileHandle,
  s: NodeFS.BigIntStats,
  verify: () => Promise<NodeFS.BigIntStats>,
) {
  if (s.size > WORKSPACE_TEXT_BYTES) fail("too_large");
  const bytes = await exactRead(handle, 0, Number(s.size));
  if (stamp(s) !== stamp(await verify())) fail("conflict");
  return { bytes, ...decode(bytes) };
}
export const readText = (root: Root, relative: string) =>
  withFile(root, relative, false, async (handle, s, verify) => {
    const { bytes, text, eol } = await original(handle, s, verify);
    return { status: "ok" as const, text, eol, ...metadata(s, bytes) };
  });
// POSIX ACL inheritance cannot be reproduced by chmod. Fail closed on ACLs or
// hosts where we cannot verify their absence. Inspect only the mode field.
export async function plainPermissions(name: string, platform: NodeJS.Platform) {
  if (platform !== "linux" && platform !== "darwin") fail("unsupported_filesystem");
  const { stdout } = await NodeUtil.promisify(NodeChildProcess.execFile)(
    "/bin/ls",
    [platform === "darwin" ? "-lde" : "-ld", name],
    {
      env: { LC_ALL: "C" },
      timeout: 5000,
    },
  );
  if (stdout.trimEnd().includes("\n") || !/^[-d][rwxstST-]{9}[.@]?\s/u.test(stdout))
    fail("unsupported_filesystem");
}

export const writeText = (
  root: Root,
  relative: string,
  text: string,
  expectedRevision: string,
  check: () => Promise<void>,
  platform: NodeJS.Platform,
) =>
  withFile(root, relative, true, async (handle, s, verify) => {
    const { bytes, eol } = await original(handle, s, verify);
    if (eol === "mixed" || endings(text) === "mixed" || invalidText(text) || !text.isWellFormed())
      fail("unsupported_format");
    const body = Buffer.from(text);
    const next = bytes.subarray(0, 3).equals(bom) ? Buffer.concat([bom, body]) : body;
    if (next.length > WORKSPACE_TEXT_BYTES) fail("too_large");
    if (bytes.equals(next)) return { status: "ok" as const, ...metadata(s, bytes) };
    if (revision(bytes) !== expectedRevision) fail("conflict");
    // A short write, ENOSPC or a failed sync must leave the original intact.
    const target = NodePath.join(root.path, relative);
    if (s.mode & 0o7000n) fail("unsupported_filesystem");
    await plainPermissions(target, platform);
    const staging = NodePath.join(
      NodePath.dirname(target),
      ".bottega-save-" + NodeCrypto.randomUUID(),
    );
    const temp = await NodeFSP.open(staging, "wx", 0o600);
    let committed = false;
    try {
      await plainPermissions(staging, platform);
      const created = await temp.stat({ bigint: true });
      if (created.uid !== s.uid || created.gid !== s.gid)
        await temp.chown(Number(s.uid), Number(s.gid));
      await exactWrite(temp, next, 0);
      await temp.chmod(Number(s.mode & 0o777n));
      await temp.sync();
      const saved = await temp.stat({ bigint: true });
      if (saved.uid !== s.uid || saved.gid !== s.gid || saved.mode !== s.mode)
        fail("unsupported_filesystem");
      if (saved.size !== BigInt(next.length) || saved.nlink !== 1n) fail("conflict");
      await check();
      if (stamp(await stat(staging)) !== stamp(saved) || stamp(await verify()) !== stamp(s))
        fail("conflict");
      await NodeFSP.rename(staging, target);
      committed = true;
      return { status: "ok" as const, ...metadata(saved, next) };
    } finally {
      await temp.close().catch(() => {});
      if (!committed) await NodeFSP.unlink(staging).catch(() => {});
    }
  });

export function makePager() {
  const secret = NodeCrypto.randomBytes(32);
  return async (
    root: Root,
    scope: string,
    relative: string,
    limit: number,
    cursor: string | undefined,
    canList: (name: string) => boolean,
  ) => {
    const { real, s } = await directory(root, relative);
    const names = (await NodeFSP.readdir(real)).sort();
    const mac = (offset: number) =>
      NodeCrypto.createHmac("sha256", secret)
        .update(JSON.stringify([scope, relative, stamp(s), offset]))
        .digest("base64url");
    const token = (offset: number) => offset + "." + mac(offset);
    const start = cursor ? Number(cursor.split(".")[0]) : 0;
    if (
      cursor &&
      (!Number.isSafeInteger(start) ||
        start < 1 ||
        start >= names.length ||
        cursor !== token(start))
    )
      fail("stale_cursor");
    const entries: WorkspaceEntry[] = [];
    const end = Math.min(names.length, start + limit);
    for (const name of names.slice(start, end)) {
      const child = relative === "." ? name : relative + "/" + name;
      if (!validAppPath(child) || child.length > 4096 || !canList(child)) continue;
      const full = NodePath.join(real, name);
      const info = await stat(full).catch(() => undefined);
      if (!info?.ino || (!info.isDirectory() && !(info.isFile() && info.nlink === 1n))) continue;
      if ((await NodeFSP.realpath(full).catch(() => undefined)) !== full) continue;
      entries.push(
        info.isDirectory()
          ? { path: child, type: "directory" }
          : {
              path: child,
              type: "file",
              size: Number(info.size),
              mtimeMs: Number(info.mtimeNs) / 1e6,
            },
      );
    }
    if (stamp((await directory(root, relative)).s) !== stamp(s)) fail("stale_cursor");
    return { status: "ok" as const, entries, nextCursor: end < names.length ? token(end) : null };
  };
}

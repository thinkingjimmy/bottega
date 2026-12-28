/**
 * [INPUT]: Temporary projects, real disk handles and a scoped workspace service.
 * [OUTPUT]: Boundary, transfer protocol, conflict, expiry and no-overwrite coverage.
 * [POS]: Exercises the shared RPC handlers without touching a user's project or device.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- These tests use real links, binary files and temporary roots.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import { ProjectId, AuthSessionId } from "@t3tools/contracts/baseSchemas";
import {
  WORKSPACE_BLOB_BYTES,
  WORKSPACE_CHUNK_BYTES,
  WORKSPACE_TEXT_BYTES,
  WorkspaceReadResult,
  WorkspaceWriteResult,
  type WorkspaceRead,
  type WorkspaceWrite,
  type ProjectWriteLimit,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { WRITE_APP_ENTRY } from "../bottega/installedApps/OfficialAppAllowlist.ts";
import { makeWorkspaceFiles } from "./WorkspaceFiles.ts";
import { workspaceFileLockLayer } from "./WorkspaceFileLock.ts";
import {
  authorizeFile,
  decide,
  describe,
  publishedLimits,
  type WorkspaceState,
} from "./WorkspacePermissions.ts";
import { resolveRoot } from "./WorkspaceDisk.ts";

const encodeRead = Schema.encodeEffect(WorkspaceReadResult);
const encodeWrite = Schema.encodeEffect(WorkspaceWriteResult);
const fixture = Effect.fn(function* (limits: readonly ProjectWriteLimit[] = publishedLimits) {
  const dir = yield* Effect.acquireRelease(
    Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "app-workspace-"))),
    (name) => Effect.promise(() => NodeFSP.rm(name, { recursive: true, force: true })),
  );
  const root = yield* Effect.promise(() => resolveRoot(dir));
  const files = yield* makeWorkspaceFiles.pipe(Effect.provide(workspaceFileLockLayer));
  const version = { snapshotId: "s1", activationId: "a1", grantRevision: 1 };
  const ref = {
    kind: "project" as const,
    projectId: ProjectId.make("temporary"),
    appId: "notebook",
  };
  const state: WorkspaceState = {
    root,
    version,
    files: { read: ["."], write: ["."] },
    prior: { reads: ["."], writes: ["."], deniedReads: [], deniedWrites: [], viewOnly: false },
    limits,
    save: () => Effect.void,
  };
  const client = {
    sessionId: AuthSessionId.make("test"),
    connection: "one",
    canRead: true,
    canManage: true,
    surface: Effect.succeed("desktop" as const),
  };
  const handlers = (connection: string) =>
    files.handlers({ ...client, connection }, () =>
      Effect.succeed({ load: Effect.succeed(state), locked: (run) => run }),
    );
  const api = handlers("one");
  const read = (request: WorkspaceRead["request"], connection = "one") => {
    const dispatch = handlers(connection)[WS_METHODS.appsWorkspaceRead];
    return dispatch({ ref, version, request }).pipe(Effect.tap(encodeRead));
  };
  const write = (request: WorkspaceWrite["request"]) =>
    api[WS_METHODS.appsWorkspaceWrite]({ ref, version, request }).pipe(Effect.tap(encodeWrite));
  const start = (name: string, size: number) =>
    write({ operation: "createBlob", path: name, mime: "image/png", size });
  const file = (name: string) => NodePath.join(dir, name);
  return { dir, file, files, read, write, start, client };
});
const png = Buffer.from("89504e470d0a1a0a", "hex");

it.effect(
  "lists only metadata, binds cursors to their directory and skips hidden names and links even on empty pages",
  () =>
    Effect.gen(function* () {
      const { file, read } = yield* fixture();
      yield* Effect.promise(async () => {
        await NodeFSP.mkdir(file(".bottega"));
        await NodeFSP.writeFile(file(".ENV.local"), "hidden");
        await NodeFSP.writeFile(file("binary"), Buffer.from([255]));
        await NodeFSP.writeFile(file("hard"), "linked");
        await NodeFSP.link(file("hard"), file("twin"));
        await NodeFSP.symlink(file("binary"), file("link"));
        await NodeFSP.symlink(file(".bottega"), file("jump"));
        await NodeFSP.mkdir(file("notes"));
      });
      const first = yield* read({ operation: "list", path: ".", limit: 2 });
      if (!("entries" in first) || !first.nextCursor) throw new Error(first.status);
      expect(first.entries).toEqual([]);
      const next = { operation: "list" as const, path: ".", cursor: first.nextCursor };
      expect((yield* read(next, "two")).status).toBe("stale_cursor");
      expect((yield* read({ ...next, path: "notes" })).status).toBe("stale_cursor");
      const second = yield* read(next);
      if (!("entries" in second)) throw new Error(second.status);
      expect(second.entries).toEqual([
        { path: "binary", type: "file", size: 1, mtimeMs: expect.any(Number) },
        { path: "notes", type: "directory" },
      ]);
      expect(second.nextCursor).toBeNull();
      yield* Effect.promise(() => NodeFSP.writeFile(file("another"), "x"));
      expect((yield* read(next)).status).toBe("stale_cursor");
      for (const name of [
        ".",
        "..",
        "/etc",
        "a\\b",
        "a//b",
        "a/./b",
        "notes/../binary",
        "notes/.git/head",
        "．ｅｎｖ.local",
        ".BOTTEGA/test",
        "a:meta",
        "x. ",
        "link",
        "hard",
        "jump/x",
      ]) {
        expect((yield* read({ operation: "readText", path: name })).status).toBe(
          "permission_denied",
        );
      }
      expect((yield* read({ operation: "readText", path: "binary" })).status).toBe(
        "unsupported_format",
      );
    }).pipe(Effect.scoped),
);

it.effect(
  "uses exact bytes, including BOM, rejects mixed EOL and never recreates a deleted file",
  () =>
    Effect.gen(function* () {
      const { read, write, file } = yield* fixture();
      const target = file("note");
      const load = () => read({ operation: "readText", path: "note" });
      const replace = (text: string) => Effect.promise(() => NodeFSP.writeFile(target, text));
      yield* replace("a\r\nb\n");
      expect(yield* load()).toMatchObject({ eol: "mixed" });
      const save = (text: string, expectedRevision = "old") =>
        write({ operation: "writeText", path: "note", text, expectedRevision });
      expect((yield* save("changed")).status).toBe("unsupported_format");
      for (const text of ["\uFEFF\uFEFFx", "abc\0", "a".repeat(WORKSPACE_TEXT_BYTES + 1)]) {
        yield* replace(text);
        expect((yield* load()).status).toBe(
          text.length > WORKSPACE_TEXT_BYTES ? "too_large" : "unsupported_format",
        );
      }
      yield* replace("\uFEFFa");
      const setTime = () => Effect.promise(() => NodeFSP.utimes(target, 100, 100));
      yield* setTime();
      const before = yield* load();
      if (!("text" in before)) throw new Error(before.status);
      const sample = yield* Effect.promise(() => NodeFSP.open(target, "r"));
      const proto: NodeFSP.FileHandle = Object.getPrototypeOf(sample);
      yield* Effect.promise(() => sample.close());
      {
        using write = vi.spyOn(proto, "write").mockImplementationOnce(async function (
          this: NodeFSP.FileHandle,
        ) {
          await this.writeFile("partial");
          throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
        });
        expect((yield* save("changed", before.revision)).status).not.toBe("ok");
        expect(write).toHaveBeenCalledOnce();
        expect(yield* load()).toMatchObject({ text: "a", revision: before.revision });
      }
      yield* Effect.promise(() => NodeFSP.chmod(target, 0o640));
      const original = yield* Effect.promise(() => NodeFSP.stat(target));
      expect((yield* save("updated", before.revision)).status).toBe("ok");
      expect(yield* Effect.promise(() => NodeFSP.stat(target))).toMatchObject({
        uid: original.uid,
        gid: original.gid,
        mode: original.mode,
      });
      yield* replace("\uFEFFb");
      yield* setTime();
      expect((yield* save("new", before.revision)).status).toBe("conflict");
      expect((yield* save("\uFEFFnew")).status).toBe("unsupported_format");
      expect((yield* save("a\nb\r")).status).toBe("unsupported_format");
      expect((yield* save("a".repeat(WORKSPACE_TEXT_BYTES))).status).toBe("too_large");
      yield* Effect.promise(() => NodeFSP.unlink(target));
      expect((yield* save("new", before.revision)).status).toBe("not_found");
      expect(yield* Effect.promise(() => NodeFSP.readdir(NodePath.dirname(target)))).toEqual([]);
    }).pipe(Effect.scoped),
);

it.effect("enforces the writing package ceiling even with whole-project consent", () =>
  Effect.gen(function* () {
    const { write, start, file } = yield* fixture(WRITE_APP_ENTRY.project!.writeLimits);
    for (const name of [
      "AGENTS.md",
      "package.json",
      "content/zh/file.json",
      "content/zh-other/entry.mdx",
      "public/images/websites/file.mdx",
      "apps/zhuanxie/annotations/zh/a.json",
    ]) {
      expect(
        (yield* write({ operation: "writeText", path: name, text: "new", expectedRevision: "old" }))
          .status,
      ).toBe("permission_denied");
    }
    expect(
      (yield* write({
        operation: "writeText",
        path: "content/zh/page.mdx",
        text: "new",
        expectedRevision: "old",
      })).status,
    ).toBe("not_found");
    for (const name of [
      "content/zh/file.png",
      "public/images/websites/sub/image.png",
      "public/images/websites/code.js",
    ]) {
      expect((yield* start(name, 10)).status).toBe("permission_denied");
    }
    const name = "public/images/websites/image.png";
    expect((yield* start(name, 6 * 1024 * 1024 + 1)).status).toBe("too_large");
    expect((yield* start(name, 8)).status).toBe("not_found");
    yield* Effect.promise(() => NodeFSP.mkdir(file("public/images/websites"), { recursive: true }));
    expect((yield* start(name, 8)).status).toBe("ok");
  }).pipe(Effect.scoped),
);

it.effect(
  "checks transfer ownership, progress, deadline and cleanup including a partially published link",
  () =>
    Effect.gen(function* () {
      const { start, read, write, dir, file, files, client } = yield* fixture();
      const a = yield* start("a.png", 8),
        b = yield* start("b.png", 8);
      if (!("transferId" in a) || !("transferId" in b)) throw new Error("missing upload");
      expect((yield* start("third.png", 8)).status).toBe("busy");
      const request = { operation: "cancel" as const, transferId: a.transferId };
      expect((yield* read(request, "different")).status).toBe("transfer_expired");
      expect((yield* read(request)).status).toBe("cancelled");
      const chunk = {
        operation: "writeChunk" as const,
        transferId: b.transferId,
        offset: 0,
        data: png.toString("base64"),
      };
      yield* TestClock.adjust("50 seconds");
      expect((yield* write(chunk)).status).toBe("ok");
      yield* TestClock.adjust("50 seconds");
      expect((yield* write(chunk)).status).toBe("conflict");
      yield* TestClock.adjust("11 seconds");
      expect(
        (yield* write({ operation: "finishBlob", transferId: b.transferId, offset: 8 })).status,
      ).toBe("transfer_expired");
      const tmp = file(".bottega/files");
      yield* start("other.png", 8);
      yield* files.sweep(dir);
      expect(yield* Effect.promise(() => NodeFSP.readdir(tmp))).toHaveLength(1);
      yield* files.disconnect(client);
      expect(yield* Effect.promise(() => NodeFSP.readdir(tmp))).toEqual([]);
      yield* Effect.promise(async () => {
        await NodeFSP.writeFile(file("done.png"), png);
        await NodeFSP.link(
          file("done.png"),
          NodePath.join(tmp, ".upload-workspace-6bfa5214-159e-4e0a-afe0-85a42d7bba82"),
        );
        await NodeFSP.writeFile(NodePath.join(tmp, ".upload-other"), "keep");
      });
      yield* files.sweep(dir);
      expect(yield* Effect.promise(() => NodeFSP.readdir(tmp))).toEqual([".upload-other"]);
      expect(yield* read({ operation: "readBlob", path: "done.png" })).toMatchObject({
        status: "ok",
        size: 8,
        data: png.toString("base64"),
        done: true,
      });
    }).pipe(Effect.scoped),
);

it.effect(
  "verifies bytes on publication, never replaces an existing name, and detects source changes across chunks",
  () =>
    Effect.gen(function* () {
      const { start, write, file, read } = yield* fixture();
      const put = Effect.fn(function* (bytes: Buffer) {
        const begin = yield* start("image.png", bytes.length);
        if (!("transferId" in begin)) throw new Error(begin.status);
        const { transferId } = begin;
        for (let offset = 0; offset < bytes.length; offset += WORKSPACE_CHUNK_BYTES) {
          const data = bytes.subarray(offset, offset + WORKSPACE_CHUNK_BYTES).toString("base64");
          const piece = yield* write({ operation: "writeChunk", transferId, offset, data });
          if (piece.status !== "ok") throw new Error(piece.status);
        }
        return yield* write({ operation: "finishBlob", transferId, offset: bytes.length });
      });
      expect((yield* put(Buffer.from("not a png"))).status).toBe("unsupported_format");
      expect((yield* start("huge.png", WORKSPACE_BLOB_BYTES + 1)).status).toBe("too_large");
      const bytes = Buffer.alloc(WORKSPACE_BLOB_BYTES, 5);
      png.copy(bytes);
      expect(yield* put(bytes)).toMatchObject({ status: "ok", size: bytes.length });
      const info = yield* Effect.promise(() => NodeFSP.stat(file("image.png")));
      expect(info.mode & 0o777).toBe(0o666 & ~process.umask());
      expect(info.nlink).toBe(1);
      expect((yield* put(png)).status).toBe("already_exists");
      expect(yield* Effect.promise(() => NodeFSP.readdir(file(".bottega/files")))).toEqual([]);
      const get = { operation: "readBlob" as const, path: "image.png" };
      let result = yield* read(get);
      let count = 0;
      while ("data" in result) {
        const decoded = Buffer.from(result.data, "base64");
        expect(decoded.equals(bytes.subarray(count, count + decoded.length))).toBe(true);
        count += decoded.length;
        if (result.done) break;
        result = yield* read({
          operation: "readChunk",
          transferId: result.transferId,
          offset: count,
        });
      }
      expect(count).toBe(WORKSPACE_BLOB_BYTES);
      const first = yield* read(get);
      if (!("data" in first)) throw new Error(first.status);
      yield* Effect.promise(() => NodeFSP.writeFile(file("image.png"), png));
      expect(
        (yield* read({
          operation: "readChunk",
          transferId: first.transferId,
          offset: first.offset,
        })).status,
      ).toBe("conflict");
    }).pipe(Effect.scoped),
);
it("keeps read and write decisions separate when a package expands its scope", () => {
  const version = { snapshotId: "s2", activationId: "a2", grantRevision: 2 };
  const state: WorkspaceState = {
    root: { path: "unused", identity: "unused" },
    version,
    files: { read: ["."], write: ["."] },
    limits: WRITE_APP_ENTRY.project!.writeLimits!,
    prior: {
      reads: ["content/zh"],
      deniedReads: [],
      writes: ["content/zh"],
      deniedWrites: [],
      viewOnly: false,
    },
    save: () => Effect.void,
  };
  const accepted = [{ directory: "content/zh", effect: "include" }];
  const old = state.limits.map((l) => ({ ...l, maxBytes: 100 }));
  const wider = {
    ...state,
    prior: {
      ...state.prior,
      reads: ["."],
      writes: ["."],
      policy: { approved: old, reviewed: old },
    },
  };
  expect(describe(wider, true).prompt).toBe("upgrade");
  const keptLimits = describe({ ...wider, prior: decide(wider, "keep_current")! }, true);
  expect(keptLimits.prompt).toBe("none");
  expect(
    authorizeFile(keptLimits, "public/images/websites/test.png", "createBlob", 100),
  ).toBeUndefined();
  expect(authorizeFile(keptLimits, "public/images/websites/test.png", "createBlob", 101)).toEqual({
    status: "too_large",
  });
  const textOnly = old.filter((limit) => limit.operation === "writeText");
  const extra = {
    ...wider,
    prior: { ...wider.prior, policy: { approved: textOnly, reviewed: textOnly } },
  };
  const declined = describe({ ...extra, prior: decide(extra, "keep_current")! }, true);
  expect(declined.declinedWriteLimits?.some((l) => l.operation === "createBlob")).toBe(true);
  expect(authorizeFile(declined, "public/images/websites/test.png", "createBlob", 1)).toEqual({
    status: "permission_denied",
  });
  const limited = { ...wider, prior: decide(wider, "keep_current")! };
  const paused = { ...limited, prior: decide(limited, "view_only")! };
  const resumed = { ...paused, prior: decide(paused, "allow_writes")! };
  const access = describe(resumed, true);
  expect(authorizeFile(access, "public/images/websites/test.png", "createBlob", 101)).toEqual({
    status: "too_large",
  });
  expect(access.declinedWriteLimits).toEqual(state.limits);
  const expanded = describe({ ...resumed, prior: decide(resumed, "allow_all_writes")! }, true);
  expect(
    authorizeFile(expanded, "public/images/websites/test.png", "createBlob", 101),
  ).toBeUndefined();
  const additional = [{ directory: "public/images/websites", effect: "include" }];
  expect(describe(state, true)).toMatchObject({
    prompt: "upgrade",
    write: accepted,
    pendingWrites: additional,
  });
  expect(describe(state, false)).toMatchObject({ read: accepted, write: [], prompt: "none" });
  const kept = { ...state, prior: decide(state, "keep_current")! };
  expect(describe(kept, true)).toMatchObject({
    write: accepted,
    pendingWrites: [],
    prompt: "none",
  });
  const onlyWrites = { ...kept, prior: decide(kept, "allow_writes")! };
  expect(describe(onlyWrites, true)).toMatchObject({ read: accepted, write: accepted });
  const allRead = { ...kept, prior: decide(kept, "allow_reads")! };
  expect(describe(allRead, true)).toMatchObject({ write: accepted, declinedWrites: additional });
  const restored = { ...allRead, prior: decide(allRead, "allow_writes")! };
  expect(describe(restored, true).write).toEqual([...accepted, ...additional]);
  const view = { ...state, prior: decide(state, "view_only")! };
  expect(describe(view, true).pendingWrites).toEqual([]);
  const readUpgrade = { ...view, prior: decide(view, "allow_new")! };
  expect(describe(readUpgrade, true)).toMatchObject({
    read: [{ directory: ".", effect: "include" }],
    write: [],
    reason: "view_only",
  });
  expect(decide(readUpgrade, "allow_current")).toBeUndefined();
  const readingOnly = {
    ...view,
    prior: {
      ...view.prior,
      reads: ["content/zh", "public/images/websites"],
      deniedWrites: ["public/images/websites"],
      policy: { approved: old, reviewed: state.limits },
    },
  };
  const resumeAfter = (answer: "keep_current" | "allow_new") => {
    const reviewed = { ...readingOnly, prior: decide(readingOnly, answer)! };
    return describe({ ...reviewed, prior: decide(reviewed, "allow_writes")! }, true);
  };
  for (const enabled of [resumeAfter("keep_current"), resumeAfter("allow_new")]) {
    expect(enabled.write).toEqual(accepted);
    expect(enabled.declinedWrites).toEqual(additional);
    expect(authorizeFile(enabled, "content/zh/lesson.mdx", "writeText", 100)).toBeUndefined();
    expect(authorizeFile(enabled, "content/zh/lesson.mdx", "writeText", 101)).toEqual({
      status: "too_large",
    });
    expect(authorizeFile(enabled, "public/images/websites/test.png", "createBlob", 1)).toEqual({
      status: "permission_denied",
    });
  }
});

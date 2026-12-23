/**
 * [INPUT]: Project attachment storage, temporary project workspaces, and media payloads up to 50 MiB.
 * [OUTPUT]: Verifies shared media sniffing, AppFile type/size fields, 50 MiB streaming limits, zero temp leftovers, and path containment.
 * [POS]: Unit tests for manual and agent attachment ingestion in AppFiles.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Attachment tests exercise real files, symlinks, and FIFOs on disk.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { APP_AGENT_FILE_LIMIT, APP_FILE_LIMIT } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import {
  inspectAttachment,
  putAttachment,
  putAttachmentFromProjectFile,
  putAttachmentFromVerifiedFile,
  readAttachment,
} from "./AppFiles.ts";

const projectId = ProjectId.make("media-project");
const pngHeader = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const flacHeader = new TextEncoder().encode("fLaC\x00\x00\x00\x22payload");

async function listTempUploads(root: string): Promise<string[]> {
  const dir = NodePath.join(root, ".bottega", "files");
  try {
    const entries = await NodeFSP.readdir(dir);
    return entries.filter((name) => name.startsWith(".upload-"));
  } catch {
    return [];
  }
}

it("sniffs real media types on manual putAttachment and returns server-verified type and size", async () => {
  await using temp = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "appfiles-"));
  const uploaded = await putAttachment(temp.path, {
    projectId,
    name: "misleading.html",
    bytes: Buffer.from(pngHeader).toString("base64"),
  });
  const expectedHash = NodeCrypto.createHash("sha256").update(pngHeader).digest("hex");
  expect(uploaded).toEqual({
    id: `${expectedHash}.png`,
    url: `/api/app-files/${encodeURIComponent(projectId)}/${expectedHash}.png`,
    type: "image/png",
    size: pngHeader.length,
  });
  expect(await readAttachment(temp.path, uploaded.id)).toBeDefined();
  expect(await inspectAttachment(temp.path, uploaded.id)).toEqual({
    type: "image/png",
    size: pngHeader.length,
  });
  expect(await inspectAttachment(temp.path, `${"f".repeat(64)}.png`)).toBeUndefined();

  const flac = await putAttachment(temp.path, {
    projectId,
    name: "audio.bin",
    bytes: Buffer.from(flacHeader).toString("base64"),
  });
  expect(flac.id.endsWith(".flac")).toBe(true);
  expect(flac.type).toBe("audio/flac");
  expect(flac.size).toBe(flacHeader.length);
  expect(await inspectAttachment(temp.path, flac.id)).toEqual({
    type: "audio/flac",
    size: flacHeader.length,
  });

  // Client manual upload remains capped at APP_FILE_LIMIT (25 MiB).
  const overClientLimit = Buffer.alloc(APP_FILE_LIMIT + 1);
  await expect(
    putAttachment(temp.path, {
      projectId,
      name: "too-big.bin",
      bytes: overClientLimit.toString("base64"),
    }),
  ).rejects.toMatchObject({ code: "too_large" });
  expect(await listTempUploads(temp.path)).toEqual([]);
});

it("ingests project files up to 50 MiB without letting display name spoof storageExt and leaves zero temp files", async () => {
  await using temp = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "appfiles-agent-"),
  );
  const projectRoot = NodePath.join(temp.path, "project");
  await NodeFSP.mkdir(NodePath.join(projectRoot, "renders"), { recursive: true });

  const imgPath = NodePath.join(projectRoot, "renders", "frame01.bin");
  await NodeFSP.writeFile(imgPath, pngHeader);

  // Relative path + display name with misleading extension: storageExt and type come from magic bytes.
  const first = await putAttachmentFromProjectFile(projectRoot, {
    projectId,
    path: "renders/frame01.bin",
    name: "镜头01.html",
  });
  const expectedHash = NodeCrypto.createHash("sha256").update(pngHeader).digest("hex");
  expect(first).toEqual({
    id: `${expectedHash}.png`,
    url: `/api/app-files/${encodeURIComponent(projectId)}/${expectedHash}.png`,
    name: "镜头01.html",
    type: "image/png",
    size: pngHeader.length,
  });

  // Valid project paths whose basename or parent directory starts with ".." stay inside the project.
  const dotDotFile = NodePath.join(projectRoot, "..draft.csv");
  const dotDotDirFile = NodePath.join(projectRoot, "..assets", "frame.png");
  await NodeFSP.mkdir(NodePath.dirname(dotDotDirFile), { recursive: true });
  await NodeFSP.writeFile(dotDotFile, "a,b\n1,2\n");
  await NodeFSP.writeFile(dotDotDirFile, pngHeader);

  const storedDotDotFile = await putAttachmentFromProjectFile(projectRoot, {
    projectId,
    path: "..draft.csv",
  });
  expect(storedDotDotFile.name).toBe("..draft.csv");
  const storedDotDotDirFile = await putAttachmentFromProjectFile(projectRoot, {
    projectId,
    path: "..assets/frame.png",
  });
  expect(storedDotDotDirFile.name).toBe("frame.png");
  expect(storedDotDotDirFile.type).toBe("image/png");

  // Deduplicates when called again with absolute path and defaults display name to source basename.
  const second = await putAttachmentFromProjectFile(projectRoot, {
    projectId,
    path: imgPath,
  });
  expect(second.id).toBe(first.id);
  expect(second.name).toBe("frame01.bin");
  expect(second.type).toBe("image/png");
  expect(second.size).toBe(pngHeader.length);

  // Exact 50 MiB succeeds with zero temp leftovers.
  const exact50 = NodePath.join(projectRoot, "renders", "exact-50mb.mp4");
  const fhExact = await NodeFSP.open(exact50, "w");
  try {
    await fhExact.truncate(APP_AGENT_FILE_LIMIT);
    await fhExact.write(pngHeader, 0, pngHeader.length, 0);
  } finally {
    await fhExact.close();
  }
  const exactResult = await putAttachmentFromProjectFile(projectRoot, {
    projectId,
    path: exact50,
    name: "exact-50mb.png",
  });
  expect(exactResult.size).toBe(APP_AGENT_FILE_LIMIT);
  expect(exactResult.id.endsWith(".png")).toBe(true);
  expect(exactResult.type).toBe("image/png");
  expect(await listTempUploads(projectRoot)).toEqual([]);

  // 50 MiB + 1 byte is rejected with too_large and zero temp leftovers.
  const over50 = NodePath.join(projectRoot, "renders", "over-50mb.bin");
  const fhOver = await NodeFSP.open(over50, "w");
  try {
    await fhOver.truncate(APP_AGENT_FILE_LIMIT + 1);
  } finally {
    await fhOver.close();
  }
  await expect(
    putAttachmentFromProjectFile(projectRoot, {
      projectId,
      path: over50,
    }),
  ).rejects.toMatchObject({ code: "too_large" });
  expect(await listTempUploads(projectRoot)).toEqual([]);

  // Reusable verified-file helper respects trustedMimeType and custom byte ceiling with zero temp leftovers.
  const unknownBytesPath = NodePath.join(projectRoot, "renders", "opaque.dat");
  await NodeFSP.writeFile(unknownBytesPath, Buffer.alloc(64, 0x01));
  const verified = await putAttachmentFromVerifiedFile(projectRoot, {
    projectId,
    sourcePath: unknownBytesPath,
    trustedMimeType: "audio/x-flac",
  });
  expect(verified.type).toBe("audio/flac");
  expect(verified.id.endsWith(".flac")).toBe(true);
  expect(verified.size).toBe(64);
  await expect(
    putAttachmentFromVerifiedFile(projectRoot, {
      projectId,
      sourcePath: unknownBytesPath,
      maxBytes: 32,
    }),
  ).rejects.toMatchObject({ code: "too_large" });
  expect(await listTempUploads(projectRoot)).toEqual([]);
});

it("rejects URLs, NUL bytes, path traversal, escaping symlinks, directories, and FIFOs", async () => {
  await using temp = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "appfiles-sec-"),
  );
  const projectRoot = NodePath.join(temp.path, "project");
  const outsideFile = NodePath.join(temp.path, "secret.png");
  await NodeFSP.mkdir(NodePath.join(projectRoot, "subdir"), { recursive: true });
  await NodeFSP.writeFile(outsideFile, pngHeader);

  const escapingLink = NodePath.join(projectRoot, "escape.png");
  await NodeFSP.symlink(outsideFile, escapingLink);

  for (const rejected of [
    "https://example.com/image.png",
    "http://127.0.0.1/image.png",
    "file:///etc/passwd",
    "data:image/png;base64,AAAA",
    "renders/bad\0name.png",
    "../secret.png",
    outsideFile,
    escapingLink,
    "subdir",
    ".",
  ]) {
    await expect(
      putAttachmentFromProjectFile(projectRoot, { projectId, path: rejected }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  }

  // oxlint-disable-next-line t3code/no-global-process-runtime -- Plain vitest test checks POSIX mkfifo availability without an Effect runtime.
  if (NodeOS.platform() !== "win32") {
    const fifoPath = NodePath.join(projectRoot, "pipe.png");
    NodeChildProcess.execFileSync("mkfifo", [fifoPath]);
    await expect(
      putAttachmentFromProjectFile(projectRoot, { projectId, path: fifoPath }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  }

  expect(await listTempUploads(projectRoot)).toEqual([]);
});

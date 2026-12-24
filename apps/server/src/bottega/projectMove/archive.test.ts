/**
 * [INPUT]: Temporary project workspaces with VACUUM INTO SQLite snapshots, cleaned `.git/`, published Apps, edge-whitespace/UTF-8 paths, and raw malicious tar buffers/streams.
 * [OUTPUT]: Verifies streaming tar packing, chunked multi-part streaming unpacking, all 10 security attack vector rejections, archive bomb early abort, and manifest mismatch cleanup.
 * [POS]: Unit tests for apps/server/src/bottega/projectMove/archive.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Constructs real temporary tar archives, chunks, SQLite snapshots, and crafted attack streams.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeStream from "node:stream";
import * as NodeZlib from "node:zlib";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProjectMoveId, type ProjectMoveManifest } from "@t3tools/contracts/bottega";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Tar from "tar";

const FIXED_EPOCH_DATE = DateTime.toDate(DateTime.makeUnsafe(0));
import { describe, expect, it } from "vite-plus/test";
import * as AppVersions from "../../apps/AppVersions.ts";
import { packProjectArchive, unpackProjectArchive } from "./archive.ts";
import { stageCleanGitDirectory } from "./gitClean.ts";

async function makeWritableForCleanup(dirPath: string): Promise<void> {
  const walk = async (current: string): Promise<void> => {
    const st = await NodeFSP.lstat(current).catch(() => null);
    if (!st) return;
    if (st.isDirectory()) {
      await NodeFSP.chmod(current, 0o700).catch(() => undefined);
      const entries = await NodeFSP.readdir(current).catch(() => []);
      for (const entry of entries) {
        await walk(NodePath.join(current, entry));
      }
    } else if (st.isFile()) {
      await NodeFSP.chmod(current, 0o600).catch(() => undefined);
    }
  };
  await walk(dirPath);
}

async function makeTempDir(stack: AsyncDisposableStack, prefix: string): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix));
  stack.defer(async () => {
    await makeWritableForCleanup(dir);
    await NodeFSP.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function writeFile(
  root: string,
  rel: string,
  content: string | Buffer,
  mode?: number,
): Promise<void> {
  const abs = NodePath.join(root, ...rel.split("/"));
  await NodeFSP.mkdir(NodePath.dirname(abs), { recursive: true });
  await NodeFSP.writeFile(abs, content, mode !== undefined ? { mode } : undefined);
}

function sha256Hex(data: Buffer | string): string {
  return NodeCrypto.createHash("sha256").update(data).digest("hex");
}

function makeRawTar(
  entries: ReadonlyArray<{
    readonly name: string;
    readonly typeflag: string;
    readonly content?: Buffer;
    readonly linkname?: string;
    readonly mode?: number;
    readonly declaredSize?: number;
    readonly usePaxPath?: boolean;
  }>,
  options?: { readonly omitEof?: boolean },
): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const data = entry.content ?? Buffer.alloc(0);
    const size = entry.declaredSize ?? data.byteLength;

    if (entry.usePaxPath) {
      const suffix = ` path=${entry.name}\n`;
      const suffixBytes = Buffer.byteLength(suffix, "utf8");
      let digits = String(suffixBytes).length;
      let total = digits + suffixBytes;
      while (String(total).length !== digits) {
        digits = String(total).length;
        total = digits + suffixBytes;
      }
      const paxBody = Buffer.from(`${total}${suffix}`, "utf8");
      const paxHeader = new Tar.Header({
        path: "PaxHeader/test",
        mode: 0o644,
        size: paxBody.byteLength,
        type: "ExtendedHeader",
        mtime: FIXED_EPOCH_DATE,
      });
      paxHeader.encode();
      blocks.push(paxHeader.block!, paxBody);
      const paxRem = paxBody.byteLength % 512;
      if (paxRem !== 0) blocks.push(Buffer.alloc(512 - paxRem, 0));
    }

    const header = Buffer.alloc(512, 0);
    header.write(entry.usePaxPath ? "./pax" : entry.name, 0, 100, "utf8");
    const modeOctal = `${(entry.mode ?? 0o644).toString(8).padStart(7, "0")}\0`;
    header.write(modeOctal, 100, 8, "ascii");
    header.write("0000000\0", 108, 8, "ascii");
    header.write("0000000\0", 116, 8, "ascii");
    header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
    header.write("00000000000\0", 136, 12, "ascii");
    header.fill(0x20, 148, 156);
    header.write(entry.typeflag, 156, 1, "ascii");
    if (entry.linkname) {
      header.write(entry.linkname, 157, 100, "utf8");
    }
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");
    let chksum = 0;
    for (let i = 0; i < 512; i += 1) chksum += header[i]!;
    header.write(`${chksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
    blocks.push(header);

    if (data.byteLength > 0) {
      blocks.push(data);
      const rem = data.byteLength % 512;
      if (rem !== 0) blocks.push(Buffer.alloc(512 - rem, 0));
    }
  }
  if (!options?.omitEof) {
    blocks.push(Buffer.alloc(1024, 0));
  }
  return Buffer.concat(blocks);
}

function makeMinimalManifest(
  files: ReadonlyArray<{
    readonly path: string;
    readonly content: Buffer | string;
    readonly mode?: number;
  }>,
  overrides?: {
    readonly totalArchiveBytes?: number;
    readonly database?: ProjectMoveManifest["database"];
    readonly git?: ProjectMoveManifest["git"];
    readonly publishedApps?: ProjectMoveManifest["publishedApps"];
    readonly sharedAgentConfigPaths?: ProjectMoveManifest["deferredConfirmation"]["sharedAgentConfigPaths"];
  },
): ProjectMoveManifest {
  const manifestFiles = files.map((file) => {
    const buf = typeof file.content === "string" ? Buffer.from(file.content, "utf8") : file.content;
    return {
      path: file.path as ProjectMoveManifest["files"][number]["path"],
      sizeBytes: buf.byteLength,
      sha256: sha256Hex(buf),
      mode: file.mode ?? 0o644,
    };
  });
  const computedTarBytes =
    manifestFiles.reduce((sum, file) => sum + 512 + Math.ceil(file.sizeBytes / 512) * 512, 0) +
    1024;
  return {
    version: 1,
    moveId: ProjectMoveId.make("pmv_test_archive_01"),
    sourceEnvironmentId: EnvironmentId.make("env-a"),
    sourceLabel: "MacBook",
    sourceProjectId: ProjectId.make("proj-a"),
    project: {
      title: "Accounting",
      hasCustomTitle: false,
      projectIcon: null,
      pinnedAt: null,
    },
    database: overrides?.database ?? {
      hasDatabase: false,
      pinnedTables: [],
    },
    git: overrides?.git ?? {
      included: false,
      strippedForGitlessTarget: false,
      strippedCheckpointRefs: 0,
    },
    publishedApps: overrides?.publishedApps ?? [],
    openArtifacts: [],
    settingsWhitelist: {},
    deferredConfirmation: {
      disabledScripts: [],
      hadAutoPull: false,
      sharedAgentConfigPaths: overrides?.sharedAgentConfigPaths ?? [],
    },
    files: manifestFiles,
    totalArchiveBytes: overrides?.totalArchiveBytes ?? computedTarBytes,
  };
}

describe("projectMove archive", () => {
  it("round-trips workspace files, VACUUM INTO snapshot, cleaned .git, published Apps, edge-whitespace/UTF-8 paths, and .tmp attachments across split chunks", async () => {
    await using stack = new AsyncDisposableStack();
    const workspace = await makeTempDir(stack, "bottega-pm-arch-src-");
    const work = await makeTempDir(stack, "bottega-pm-arch-work-");

    // Initialize local git repo with commit + hook + checkpoint to verify clean packing.
    NodeChildProcess.execFileSync("git", ["init", "--initial-branch=main"], { cwd: workspace });
    await writeFile(workspace, "README.md", "# 记账项目\n");
    NodeChildProcess.execFileSync("git", ["add", "README.md"], { cwd: workspace });
    NodeChildProcess.execFileSync("git", ["commit", "-m", "Initial commit"], {
      cwd: workspace,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Bottega",
        GIT_AUTHOR_EMAIL: "test@bottega.local",
        GIT_COMMITTER_NAME: "Bottega",
        GIT_COMMITTER_EMAIL: "test@bottega.local",
      },
    });
    await writeFile(workspace, ".git/hooks/post-checkout", "#!/bin/sh\necho bad\n", 0o755);

    // Edge-whitespace, Chinese UTF-8, long (>100 bytes) path, shared agent config, and legitimate .tmp attachment.
    const longPath = `nested/${"segment-".repeat(16)}deep-file.txt`;
    const legitTmpAttachment = `.bottega/files/${"a".repeat(64)}.tmp`;
    await writeFile(workspace, " report .md ", "edge whitespace preserved\n");
    await writeFile(workspace, " padded dir / 记账说明 .txt", "中文边缘空白\n");
    await writeFile(workspace, longPath, "long-pax-path-content");
    await writeFile(workspace, legitTmpAttachment, "legit-tmp-attachment");
    await writeFile(
      workspace,
      ".mcp.json",
      JSON.stringify({ mcpServers: { demo: { command: "echo" } } }),
    );
    await writeFile(workspace, ".env", "SHOULD_NOT_BE_PACKED=1\n");
    if (HostProcess.Platform.defaultValue() !== "win32") {
      await writeFile(workspace, "script.sh", "#!/bin/sh\necho ok\n");
      await NodeFSP.chmod(NodePath.join(workspace, "script.sh"), 0o1755);
      // Group-writable directory & file (masked by default umask 0022) and read-only directory & file.
      await writeFile(workspace, "group-shared/ledger.txt", "group writable\n");
      await NodeFSP.chmod(NodePath.join(workspace, "group-shared", "ledger.txt"), 0o664);
      await NodeFSP.chmod(NodePath.join(workspace, "group-shared"), 0o775);
      await writeFile(workspace, "readonly-dir/locked.txt", "read-only file\n");
      await NodeFSP.chmod(NodePath.join(workspace, "readonly-dir", "locked.txt"), 0o444);
      await NodeFSP.chmod(NodePath.join(workspace, "readonly-dir"), 0o555);
    }

    // Authentic published App produced via AppVersions.publishVersion (writes current, latest, version.json, app.json, entry).
    const appManifestJson = JSON.stringify(
      {
        version: 1,
        id: "ledger-app",
        name: "Ledger",
        description: "Tracks expenses",
        entry: "index.html",
        tables: ["expenses"],
        sdk: "1",
      },
      null,
      2,
    );
    const appEntryHtml = "<!doctype html><html><body>Ledger App</body></html>";
    await writeFile(workspace, ".bottega/apps/ledger-app/app.json", appManifestJson);
    await writeFile(workspace, ".bottega/apps/ledger-app/index.html", appEntryHtml);
    await AppVersions.publishVersion(workspace, "ledger-app", "2026-12-20T00:00:00.000Z");
    const publishedCurrent = await AppVersions.readCurrent(workspace, "ledger-app");
    expect(publishedCurrent).toBeDefined();
    const appLabel = NodePath.basename(publishedCurrent!.directory);

    // Real SQLite database in WAL mode with Bottega Base metadata + external VACUUM INTO snapshot.
    const liveDbPath = NodePath.join(workspace, ".bottega", "data.db");
    await NodeFSP.mkdir(NodePath.dirname(liveDbPath), { recursive: true });
    const snapshotPath = NodePath.join(work, "vacuum-snapshot.db");
    {
      using db = new NodeSqlite.DatabaseSync(liveDbPath);
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec(`
        CREATE TABLE _bottega_tables (
          name TEXT PRIMARY KEY,
          description TEXT NOT NULL,
          table_id TEXT,
          created_at TEXT NOT NULL
        ) WITHOUT ROWID;
      `);
      db.exec(
        "CREATE TABLE expenses (id INTEGER PRIMARY KEY, item TEXT NOT NULL, amount REAL NOT NULL);",
      );
      db.exec(
        "INSERT INTO _bottega_tables (name, description, table_id, created_at) VALUES ('expenses', 'Daily expenses', 'tbl-1', '2026-12-20T00:00:00.000Z');",
      );
      db.exec("INSERT INTO expenses (item, amount) VALUES ('Coffee', 35.5), ('Lunch', 48.0);");
      db.exec(`VACUUM INTO '${snapshotPath.replaceAll("'", "''")}'`);
    }
    // Overwrite live data.db with corrupted garbage AFTER snapshot to prove packer reads ONLY snapshotPath!
    await NodeFSP.writeFile(liveDbPath, "CORRUPTED_LIVE_DB_MUST_NOT_BE_READ");
    await NodeFSP.writeFile(`${liveDbPath}-wal`, "WAL_MUST_NOT_BE_PACKED");

    const stagedGit = await stageCleanGitDirectory({
      workspaceRoot: workspace,
      stagingGitDir: NodePath.join(work, "staged-git"),
      stripGit: false,
    });

    const tarPath = NodePath.join(work, "bundle.tar");
    const packed = await packProjectArchive({
      workspaceRoot: workspace,
      outputTarPath: tarPath,
      moveId: ProjectMoveId.make("pmv_roundtrip_01"),
      sourceEnvironmentId: EnvironmentId.make("env-macbook"),
      sourceLabel: "MacBook",
      sourceProjectId: ProjectId.make("proj-ledger"),
      project: {
        title: "记账",
        hasCustomTitle: true,
        projectIcon: null,
        pinnedAt: null,
      },
      database: {
        hasDatabase: true,
        snapshotPath,
        pinnedTables: [{ name: "expenses", tableId: "tbl-1" }],
      },
      git: {
        included: stagedGit.included,
        strippedForGitlessTarget: stagedGit.strippedForGitlessTarget,
        strippedCheckpointRefs: stagedGit.strippedCheckpointRefs,
        stagedGitDir: stagedGit.stagedGitDir,
      },
      openArtifacts: [],
      settingsWhitelist: { branchNamingMode: "semantic" },
      deferredConfirmation: {
        disabledScripts: [],
        hadAutoPull: false,
      },
    });

    const tarStat = await NodeFSP.stat(tarPath);
    expect(packed.manifest.totalArchiveBytes).toBe(tarStat.size);
    expect(packed.manifest.database.hasDatabase).toBe(true);
    expect(packed.manifest.deferredConfirmation.sharedAgentConfigPaths).toEqual([".mcp.json"]);
    if (HostProcess.Platform.defaultValue() !== "win32") {
      const packedScript = packed.manifest.files.find((f) => f.path === "script.sh");
      expect(packedScript?.mode).toBe(0o755);
    }
    expect(packed.manifest.publishedApps).toEqual([
      {
        appId: "ledger-app",
        currentLabel: appLabel,
        entry: "index.html",
        manifestSha256: sha256Hex(appManifestJson),
        entrySha256: sha256Hex(appEntryHtml),
      },
    ]);

    // Split tar into small chunks (including an exact 512-byte first chunk to exercise header-boundary streaming!).
    const fullTar = await NodeFSP.readFile(tarPath);
    const chunksDir = NodePath.join(work, "chunks");
    await NodeFSP.mkdir(chunksDir, { recursive: true });
    const chunkPaths: string[] = [];
    const cutPoints = [0, 512, 1024, 3000, 12000, fullTar.byteLength];
    for (let i = 0; i < cutPoints.length - 1; i += 1) {
      const start = cutPoints[i]!;
      const end = Math.min(cutPoints[i + 1]!, fullTar.byteLength);
      if (start >= end) continue;
      const chunkPath = NodePath.join(chunksDir, `${String(i).padStart(4, "0")}.part`);
      await NodeFSP.writeFile(chunkPath, fullTar.subarray(start, end));
      chunkPaths.push(chunkPath);
    }

    // Missing second chunk strictly mid-file (cutting inside the multi-block archive body) must
    // abort promptly without hanging `entryChain` and clean up `targetDir`.
    const midFileCut = Math.floor(fullTar.byteLength / 2);
    const midFileChunk0 = NodePath.join(chunksDir, "mid-file-0.part");
    await NodeFSP.writeFile(midFileChunk0, fullTar.subarray(0, midFileCut));
    const missingChunkTarget = NodePath.join(work, "missing-chunk-target");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "chunks",
          chunkPaths: [midFileChunk0, NodePath.join(chunksDir, "does-not-exist.part")],
        },
        targetDir: missingChunkTarget,
        manifest: packed.manifest,
      }),
    ).rejects.toThrow(/ENOENT|Failed to unpack/i);
    expect(NodeFS.existsSync(missingChunkTarget)).toBe(false);

    // Tampered publishedApps entrySha256 on an otherwise valid archive must be rejected.
    const badAppHashTarget = NodePath.join(work, "bad-app-hash-target");
    await expect(
      unpackProjectArchive({
        source: { kind: "chunks", chunkPaths },
        targetDir: badAppHashTarget,
        manifest: {
          ...packed.manifest,
          publishedApps: packed.manifest.publishedApps.map((app) => ({
            ...app,
            entrySha256: "0".repeat(64),
          })),
        },
      }),
    ).rejects.toThrow(/published_app_entry_hash_mismatch:ledger-app/);
    expect(NodeFS.existsSync(badAppHashTarget)).toBe(false);

    // Existing non-fresh targetDir must be rejected without touching existing files.
    const occupiedTarget = NodePath.join(work, "occupied-target");
    await writeFile(occupiedTarget, "precious.txt", "keep-me\n");
    await expect(
      unpackProjectArchive({
        source: { kind: "chunks", chunkPaths },
        targetDir: occupiedTarget,
        manifest: packed.manifest,
      }),
    ).rejects.toThrow(/already exists/i);
    expect(await NodeFSP.readFile(NodePath.join(occupiedTarget, "precious.txt"), "utf8")).toBe(
      "keep-me\n",
    );

    const targetDir = NodePath.join(work, "unpacked");
    const unpacked = await unpackProjectArchive({
      source: { kind: "chunks", chunkPaths },
      targetDir,
      manifest: packed.manifest,
    });

    expect(unpacked.fileCount).toBe(packed.manifest.files.length);
    expect(await NodeFSP.readFile(NodePath.join(targetDir, " report .md "), "utf8")).toBe(
      "edge whitespace preserved\n",
    );
    expect(
      await NodeFSP.readFile(NodePath.join(targetDir, " padded dir ", " 记账说明 .txt"), "utf8"),
    ).toBe("中文边缘空白\n");
    expect(await NodeFSP.readFile(NodePath.join(targetDir, ...longPath.split("/")), "utf8")).toBe(
      "long-pax-path-content",
    );
    expect(
      await NodeFSP.readFile(NodePath.join(targetDir, ...legitTmpAttachment.split("/")), "utf8"),
    ).toBe("legit-tmp-attachment");
    expect(NodeFS.existsSync(NodePath.join(targetDir, ".env"))).toBe(false);
    expect(NodeFS.existsSync(NodePath.join(targetDir, ".bottega", "data.db-wal"))).toBe(false);
    expect(NodeFS.existsSync(NodePath.join(targetDir, ".git", "hooks"))).toBe(false);
    if (HostProcess.Platform.defaultValue() !== "win32") {
      expect((await NodeFSP.lstat(NodePath.join(targetDir, "script.sh"))).mode & 0o777).toBe(0o755);
      expect(
        (await NodeFSP.lstat(NodePath.join(targetDir, "group-shared", "ledger.txt"))).mode & 0o777,
      ).toBe(0o664);
      expect((await NodeFSP.lstat(NodePath.join(targetDir, "group-shared"))).mode & 0o777).toBe(
        0o775,
      );
      expect(
        (await NodeFSP.lstat(NodePath.join(targetDir, "readonly-dir", "locked.txt"))).mode & 0o777,
      ).toBe(0o444);
      expect((await NodeFSP.lstat(NodePath.join(targetDir, "readonly-dir"))).mode & 0o777).toBe(
        0o555,
      );
    }
    expect((await AppVersions.readCurrent(targetDir, "ledger-app"))?.manifest.id).toBe(
      "ledger-app",
    );

    // Unpacked SQLite database must come from the VACUUM INTO snapshot and pass integrity_check.
    {
      using unpackedDb = new NodeSqlite.DatabaseSync(
        NodePath.join(targetDir, ".bottega", "data.db"),
        {
          readOnly: true,
        },
      );
      const check = unpackedDb.prepare("PRAGMA integrity_check;").get() as {
        integrity_check: string;
      };
      expect(check.integrity_check).toBe("ok");
      const rows = unpackedDb
        .prepare("SELECT item, amount FROM expenses ORDER BY id ASC;")
        .all() as Array<{ item: string; amount: number }>;
      expect(rows).toEqual([
        { item: "Coffee", amount: 35.5 },
        { item: "Lunch", amount: 48.0 },
      ]);
    }

    // Unpacked git repository preserves commit history.
    const log = NodeChildProcess.execFileSync("git", ["log", "--format=%s"], {
      cwd: targetDir,
      encoding: "utf8",
    }).trim();
    expect(log).toBe("Initial commit");
  });

  it("blocks all security attack vectors (traversal, unsafe chars, links/specials, setuid/setgid/sticky, case collision, forbidden .git/WAL, duplicates) and cleans targetDir", async () => {
    await using stack = new AsyncDisposableStack();
    const work = await makeTempDir(stack, "bottega-pm-attacks-");
    const safeBody = Buffer.from("hello\n");
    const safeManifest = makeMinimalManifest([{ path: "notes.md", content: safeBody }]);

    const cases: ReadonlyArray<{
      readonly label: string;
      readonly tar: Buffer;
      readonly expectedMessage: RegExp;
    }> = [
      {
        label: "1a. top-level path traversal",
        tar: makeRawTar([{ name: "../escaped.txt", typeflag: "0", content: safeBody }]),
        expectedMessage: /path_traversal/,
      },
      {
        label: "1b. nested path traversal",
        tar: makeRawTar([{ name: "./sub/../../escaped.txt", typeflag: "0", content: safeBody }]),
        expectedMessage: /path_traversal/,
      },
      {
        label: "1c. absolute path",
        tar: makeRawTar([{ name: "/tmp/abs-evil.txt", typeflag: "0", content: safeBody }]),
        expectedMessage: /absolute_path/,
      },
      {
        label: "2a. backslash in path",
        tar: makeRawTar([{ name: "sub\\evil.txt", typeflag: "0", content: safeBody }]),
        expectedMessage: /backslash/,
      },
      {
        label: "2b. colon in path",
        tar: makeRawTar([{ name: "sub/bad:file.txt", typeflag: "0", content: safeBody }]),
        expectedMessage: /colon_in_path/,
      },
      {
        label: "2c. NUL byte in PAX path even when truncated prefix matches manifest file",
        tar: makeRawTar([
          { name: "notes.md\0hidden.txt", typeflag: "0", content: safeBody, usePaxPath: true },
        ]),
        expectedMessage: /nul_byte/,
      },
      {
        label: "3a. symlink entry",
        tar: makeRawTar([{ name: "./link.txt", typeflag: "2", linkname: "/etc/passwd" }]),
        expectedMessage: /forbidden_entry_type:SymbolicLink/,
      },
      {
        label: "3b. hardlink entry",
        tar: makeRawTar([{ name: "./hard.txt", typeflag: "1", linkname: "./notes.md" }]),
        expectedMessage: /forbidden_entry_type:Link/,
      },
      {
        label: "3c. FIFO entry",
        tar: makeRawTar([{ name: "./pipe", typeflag: "6" }]),
        expectedMessage: /forbidden_entry_type:FIFO/,
      },
      {
        label: "4a. setuid bit",
        tar: makeRawTar([{ name: "./notes.md", typeflag: "0", content: safeBody, mode: 0o4755 }]),
        expectedMessage: /forbidden_special_mode:04755/,
      },
      {
        label: "4b. setgid bit",
        tar: makeRawTar([{ name: "./notes.md", typeflag: "0", content: safeBody, mode: 0o2755 }]),
        expectedMessage: /forbidden_special_mode:02755/,
      },
      {
        label: "4c. sticky bit",
        tar: makeRawTar([{ name: "./notes.md", typeflag: "0", content: safeBody, mode: 0o1755 }]),
        expectedMessage: /forbidden_special_mode:01755/,
      },
      {
        label: "5. case-insensitive path collision",
        tar: makeRawTar([
          { name: "./Notes.md", typeflag: "0", content: safeBody },
          { name: "./notes.md", typeflag: "0", content: safeBody },
        ]),
        expectedMessage: /case_collision/,
      },
      {
        label: "6a. forbidden .git/hooks",
        tar: makeRawTar([{ name: "./.git/hooks/post-checkout", typeflag: "0", content: safeBody }]),
        expectedMessage: /forbidden_git_hooks/,
      },
      {
        label: "6b. forbidden .git checkpoint ref",
        tar: makeRawTar([
          {
            name: "./.git/refs/t3/orchestration-v2/checkpoints/t1/turn-1",
            typeflag: "0",
            content: safeBody,
          },
        ]),
        expectedMessage: /forbidden_git_checkpoints/,
      },
      {
        label: "6b2. forbidden legacy .git checkpoint ref",
        tar: makeRawTar([
          {
            name: "./.git/refs/t3/checkpoints/legacy/turn/1",
            typeflag: "0",
            content: safeBody,
          },
        ]),
        expectedMessage: /forbidden_git_checkpoints/,
      },
      {
        label: "6b3. forbidden .git/t3-checkpoint-indexes",
        tar: makeRawTar([
          {
            name: "./.git/t3-checkpoint-indexes/deadbeef-1/meta.json",
            typeflag: "0",
            content: safeBody,
          },
        ]),
        expectedMessage: /forbidden_git_checkpoints/,
      },
      {
        label: "6c. forbidden checkpoint in .git/packed-refs",
        tar: makeRawTar([
          {
            name: "./.git/packed-refs",
            typeflag: "0",
            content: Buffer.from(`${"a".repeat(40)} refs/t3/checkpoints/legacy/turn/1\n`),
          },
        ]),
        expectedMessage: /forbidden_git_checkpoints/,
      },
      {
        label: "6d. residual dangerous .git/config",
        tar: makeRawTar([
          {
            name: "./.git/config",
            typeflag: "0",
            content: Buffer.from("[core]\n\tworktree = /tmp/host-a\n"),
          },
        ]),
        expectedMessage: /forbidden_git_config/,
      },
      {
        label: "6e. forbidden .git/config.worktree",
        tar: makeRawTar([
          {
            name: "./.git/config.worktree",
            typeflag: "0",
            content: Buffer.from("[core]\n\tsparseCheckout = true\n"),
          },
        ]),
        expectedMessage: /forbidden_git_worktree_metadata/,
      },
      {
        label: "7. forbidden SQLite WAL sidecar",
        tar: makeRawTar([{ name: "./.bottega/data.db-wal", typeflag: "0", content: safeBody }]),
        expectedMessage: /forbidden_sqlite_sidecar/,
      },
      {
        label: "9. duplicate entry path",
        tar: makeRawTar([
          { name: "./notes.md", typeflag: "0", content: safeBody },
          { name: "./notes.md", typeflag: "0", content: safeBody },
        ]),
        expectedMessage: /duplicate_path/,
      },
    ];

    // Use a git-included manifest for `.git/*` payload tests so the `.git` entry checks are reached.
    const gitIncludedManifest = makeMinimalManifest(
      [
        { path: ".git/HEAD", content: "ref: refs/heads/main\n" },
        { path: "notes.md", content: safeBody },
      ],
      {
        git: {
          included: true,
          strippedForGitlessTarget: false,
          strippedCheckpointRefs: 0,
        },
      },
    );

    for (let i = 0; i < cases.length; i += 1) {
      const testCase = cases[i]!;
      const targetDir = NodePath.join(work, `case-${i}`);
      await expect(
        unpackProjectArchive({
          source: { kind: "stream", stream: NodeStream.Readable.from([testCase.tar]) },
          targetDir,
          manifest: testCase.label.startsWith("6") ? gitIncludedManifest : safeManifest,
        }),
        testCase.label,
      ).rejects.toThrow(testCase.expectedMessage);

      expect(NodeFS.existsSync(targetDir), `${testCase.label} must clean up targetDir`).toBe(false);
    }
  });

  it("aborts early on gzip bombs, streaming archive bombs, and entry-count bombs without filling disk, and rejects manifest file mismatches", async () => {
    await using stack = new AsyncDisposableStack();
    const work = await makeTempDir(stack, "bottega-pm-bombs-");
    const safeBody = Buffer.from("hello\n");
    const safeManifest = makeMinimalManifest([{ path: "notes.md", content: safeBody }]);

    // 8a. Compressed gzip stream rejected BEFORE decompression.
    const gzipped = NodeZlib.gzipSync(
      makeRawTar([{ name: "./notes.md", typeflag: "0", content: safeBody }]),
    );
    const gzipTarget = NodePath.join(work, "gzip-bomb");
    await expect(
      unpackProjectArchive({
        source: { kind: "stream", stream: NodeStream.Readable.from([gzipped]) },
        targetDir: gzipTarget,
        manifest: safeManifest,
      }),
    ).rejects.toThrow(/unexpected_compression:gzip/);
    expect(NodeFS.existsSync(gzipTarget)).toBe(false);

    // 8b. Uncompressed archive bomb: stream yields up to 10 MiB, maxBytes is 16 KiB -> stops immediately!
    let chunksGenerated = 0;
    const bombHeader = makeRawTar(
      [{ name: "./huge.bin", typeflag: "0", declaredSize: 10 * 1024 * 1024 }],
      { omitEof: true },
    );
    const bombStream = NodeStream.Readable.from(
      (async function* () {
        yield bombHeader;
        const block = Buffer.alloc(64 * 1024, 0x42);
        for (let i = 0; i < 160; i += 1) {
          chunksGenerated += 1;
          yield block;
        }
      })(),
    );
    const bombTarget = NodePath.join(work, "size-bomb");
    await expect(
      unpackProjectArchive({
        source: { kind: "stream", stream: bombStream },
        targetDir: bombTarget,
        manifest: safeManifest,
        maxBytes: 16 * 1024,
      }),
    ).rejects.toThrow(/exceeds_max_bytes|exceeds maximum size/);
    expect(chunksGenerated).toBeLessThan(3);
    expect(NodeFS.existsSync(bombTarget)).toBe(false);

    // 8c. Entry count limit enforced during unpack AND pack.
    const manyEntriesTar = makeRawTar([
      { name: "./a.txt", typeflag: "0", content: Buffer.from("a") },
      { name: "./b.txt", typeflag: "0", content: Buffer.from("b") },
      { name: "./c.txt", typeflag: "0", content: Buffer.from("c") },
    ]);
    const entriesTarget = NodePath.join(work, "entries-bomb");
    await expect(
      unpackProjectArchive({
        source: { kind: "stream", stream: NodeStream.Readable.from([manyEntriesTar]) },
        targetDir: entriesTarget,
        manifest: makeMinimalManifest([
          { path: "a.txt", content: "a" },
          { path: "b.txt", content: "b" },
        ]),
        maxEntries: 2,
      }),
    ).rejects.toThrow(/too_many_entries/);
    expect(NodeFS.existsSync(entriesTarget)).toBe(false);

    // Pack maxBytes enforcement cleans up partial tar file.
    const overLimitSrc = await makeTempDir(stack, "bottega-pm-pack-limit-");
    await writeFile(overLimitSrc, "big.bin", Buffer.alloc(32 * 1024, 0x55));
    const overLimitTar = NodePath.join(work, "over-limit.tar");
    await expect(
      packProjectArchive({
        workspaceRoot: overLimitSrc,
        outputTarPath: overLimitTar,
        moveId: ProjectMoveId.make("pmv_limit_01"),
        sourceEnvironmentId: EnvironmentId.make("env-a"),
        sourceLabel: "MacBook",
        sourceProjectId: ProjectId.make("proj-a"),
        project: { title: "Big", hasCustomTitle: false, projectIcon: null, pinnedAt: null },
        database: { hasDatabase: false, pinnedTables: [] },
        git: {
          included: false,
          strippedForGitlessTarget: false,
          strippedCheckpointRefs: 0,
          stagedGitDir: null,
        },
        openArtifacts: [],
        settingsWhitelist: {},
        deferredConfirmation: {
          disabledScripts: [],
          hadAutoPull: false,
        },
        maxBytes: 8 * 1024,
      }),
    ).rejects.toThrow(/exceeds maximum size/);
    expect(NodeFS.existsSync(overLimitTar)).toBe(false);

    // 10. Post-unpack verification against manifest.files: missing, extra, size mismatch, hash mismatch.
    const manifestTwoFiles = makeMinimalManifest([
      { path: "a.txt", content: "alpha" },
      { path: "b.txt", content: "bravo" },
    ]);

    // 10a. Missing file.
    const missingTarget = NodePath.join(work, "missing-file");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([{ name: "./a.txt", typeflag: "0", content: Buffer.from("alpha") }]),
          ]),
        },
        targetDir: missingTarget,
        manifest: manifestTwoFiles,
      }),
    ).rejects.toThrow(/missing_file:b\.txt/);
    expect(NodeFS.existsSync(missingTarget)).toBe(false);

    // 10b. Extra unexpected file.
    const extraTarget = NodePath.join(work, "extra-file");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([
              { name: "./a.txt", typeflag: "0", content: Buffer.from("alpha") },
              { name: "./b.txt", typeflag: "0", content: Buffer.from("bravo") },
              { name: "./sneaky.txt", typeflag: "0", content: Buffer.from("extra") },
            ]),
          ]),
        },
        targetDir: extraTarget,
        manifest: manifestTwoFiles,
      }),
    ).rejects.toThrow(/unexpected_file:sneaky\.txt/);
    expect(NodeFS.existsSync(extraTarget)).toBe(false);

    // 10c. Size mismatch.
    const sizeTarget = NodePath.join(work, "size-mismatch");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([
              { name: "./a.txt", typeflag: "0", content: Buffer.from("alpha-longer") },
              { name: "./b.txt", typeflag: "0", content: Buffer.from("bravo") },
            ]),
          ]),
        },
        targetDir: sizeTarget,
        manifest: manifestTwoFiles,
      }),
    ).rejects.toThrow(/size_mismatch:a\.txt/);
    expect(NodeFS.existsSync(sizeTarget)).toBe(false);

    // 10d. Same length, tampered content (SHA-256 mismatch).
    const hashTarget = NodePath.join(work, "hash-mismatch");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([
              { name: "./a.txt", typeflag: "0", content: Buffer.from("ALPHA") },
              { name: "./b.txt", typeflag: "0", content: Buffer.from("bravo") },
            ]),
          ]),
        },
        targetDir: hashTarget,
        manifest: manifestTwoFiles,
      }),
    ).rejects.toThrow(/hash_mismatch:a\.txt/);
    expect(NodeFS.existsSync(hashTarget)).toBe(false);

    // 10e. Declared totalArchiveBytes mismatch (2048-byte tar declaring 1024).
    const badTotalTarget = NodePath.join(work, "bad-total-bytes");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([{ name: "./notes.md", typeflag: "0", content: safeBody }]),
          ]),
        },
        targetDir: badTotalTarget,
        manifest: makeMinimalManifest([{ path: "notes.md", content: safeBody }], {
          totalArchiveBytes: 1024,
        }),
      }),
    ).rejects.toThrow(/archive_size_mismatch:2048!=1024/);
    expect(NodeFS.existsSync(badTotalTarget)).toBe(false);

    // 10f. File mode mismatch and unexpected .git entry when manifest.git.included is false.
    const modeTarget = NodePath.join(work, "mode-mismatch");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([{ name: "./notes.md", typeflag: "0", content: safeBody, mode: 0o755 }]),
          ]),
        },
        targetDir: modeTarget,
        manifest: makeMinimalManifest([{ path: "notes.md", content: safeBody, mode: 0o644 }]),
      }),
    ).rejects.toThrow(/mode_mismatch:notes\.md/);
    expect(NodeFS.existsSync(modeTarget)).toBe(false);

    const unexpectedGitTarget = NodePath.join(work, "unexpected-git");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([
              {
                name: "./.git/HEAD",
                typeflag: "0",
                content: Buffer.from("ref: refs/heads/main\n"),
              },
            ]),
          ]),
        },
        targetDir: unexpectedGitTarget,
        manifest: safeManifest,
      }),
    ).rejects.toThrow(/unexpected_git_entry:\.git\/HEAD/);
    expect(NodeFS.existsSync(unexpectedGitTarget)).toBe(false);

    // Mixed-case `.GIT/HEAD` must also be rejected when git.included is false (APFS/NTFS parity).
    const upperGitTarget = NodePath.join(work, "unexpected-upper-git");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([
              {
                name: "./.GIT/HEAD",
                typeflag: "0",
                content: Buffer.from("ref: refs/heads/main\n"),
              },
            ]),
          ]),
        },
        targetDir: upperGitTarget,
        manifest: safeManifest,
      }),
    ).rejects.toThrow(/unexpected_git_entry:\.GIT\/HEAD/);
    expect(NodeFS.existsSync(upperGitTarget)).toBe(false);

    // 10g. Packed shared agent config (.mcp.json and mixed-case .MCP.json) omitted from sharedAgentConfigPaths.
    const mcpBody = Buffer.from('{"mcpServers":{}}\n');
    const omittedSharedTarget = NodePath.join(work, "omitted-shared-config");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([{ name: "./.mcp.json", typeflag: "0", content: mcpBody }]),
          ]),
        },
        targetDir: omittedSharedTarget,
        manifest: makeMinimalManifest([{ path: ".mcp.json", content: mcpBody }], {
          sharedAgentConfigPaths: [],
        }),
      }),
    ).rejects.toThrow(/shared_agent_config_mismatch/);
    expect(NodeFS.existsSync(omittedSharedTarget)).toBe(false);

    const omittedUpperMcpTarget = NodePath.join(work, "omitted-upper-mcp");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([{ name: "./.MCP.json", typeflag: "0", content: mcpBody }]),
          ]),
        },
        targetDir: omittedUpperMcpTarget,
        manifest: makeMinimalManifest([{ path: ".MCP.json", content: mcpBody }], {
          sharedAgentConfigPaths: [],
        }),
      }),
    ).rejects.toThrow(/shared_agent_config_mismatch/);
    expect(NodeFS.existsSync(omittedUpperMcpTarget)).toBe(false);

    // 10h. Corrupt SQLite snapshot whose SHA-256 MATCHES the manifest must be rejected by PRAGMA integrity_check.
    const corruptDbBytes = Buffer.from("NOT A VALID SQLITE DATABASE FILE AT ALL");
    const corruptDbTarget = NodePath.join(work, "corrupt-db");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([{ name: "./.bottega/data.db", typeflag: "0", content: corruptDbBytes }]),
          ]),
        },
        targetDir: corruptDbTarget,
        manifest: makeMinimalManifest([{ path: ".bottega/data.db", content: corruptDbBytes }], {
          database: {
            hasDatabase: true,
            sha256: sha256Hex(corruptDbBytes),
            sizeBytes: corruptDbBytes.byteLength,
            pinnedTables: [],
          },
        }),
      }),
    ).rejects.toThrow(/invalid_database_snapshot|database_integrity_check_failed/);
    expect(NodeFS.existsSync(corruptDbTarget)).toBe(false);

    // 10i. Broken published App is rejected on pack (not silently dropped) and missing/tampered published App is rejected on unpack.
    const brokenAppSrc = await makeTempDir(stack, "bottega-pm-broken-app-");
    const badLabel = "0001-12345678-1234-4123-8123-1234567890ab";
    await writeFile(brokenAppSrc, ".bottega/app-versions/broken-app/current", `${badLabel}\n`);
    await writeFile(
      brokenAppSrc,
      `.bottega/app-versions/broken-app/${badLabel}/app.json`,
      JSON.stringify({
        version: 1,
        id: "broken-app",
        name: "Broken",
        description: "Missing version.json",
        entry: "index.html",
        tables: [],
        sdk: "1",
      }),
    );
    await writeFile(
      brokenAppSrc,
      `.bottega/app-versions/broken-app/${badLabel}/index.html`,
      "<html></html>",
    );
    await expect(
      packProjectArchive({
        workspaceRoot: brokenAppSrc,
        outputTarPath: NodePath.join(work, "broken-app.tar"),
        moveId: ProjectMoveId.make("pmv_broken_app_01"),
        sourceEnvironmentId: EnvironmentId.make("env-a"),
        sourceLabel: "MacBook",
        sourceProjectId: ProjectId.make("proj-a"),
        project: { title: "Broken", hasCustomTitle: false, projectIcon: null, pinnedAt: null },
        database: { hasDatabase: false, pinnedTables: [] },
        git: {
          included: false,
          strippedForGitlessTarget: false,
          strippedCheckpointRefs: 0,
          stagedGitDir: null,
        },
        openArtifacts: [],
        settingsWhitelist: {},
        deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
      }),
    ).rejects.toThrow(/Published App "broken-app" failed validation/);

    const missingAppTarget = NodePath.join(work, "missing-published-app");
    await expect(
      unpackProjectArchive({
        source: {
          kind: "stream",
          stream: NodeStream.Readable.from([
            makeRawTar([{ name: "./notes.md", typeflag: "0", content: safeBody }]),
          ]),
        },
        targetDir: missingAppTarget,
        manifest: makeMinimalManifest([{ path: "notes.md", content: safeBody }], {
          publishedApps: [
            {
              appId: "ghost-app",
              currentLabel: badLabel,
              entry: "index.html",
              manifestSha256: sha256Hex("{}"),
              entrySha256: sha256Hex("<html></html>"),
            },
          ],
        }),
      }),
    ).rejects.toThrow(/missing_published_app:ghost-app/);
    expect(NodeFS.existsSync(missingAppTarget)).toBe(false);

    // 10j. Ambiguous or unaccounted reserved paths (`.bottega/DATA.DB` with hasDatabase=false,
    // `.GIT/` or `.git/` without staging or explicit stripping) must be rejected instead of dropped.
    const ambiguousDbSrc = await makeTempDir(stack, "bottega-pm-ambig-db-");
    await writeFile(ambiguousDbSrc, ".bottega/DATA.DB", "user-data-file");
    await expect(
      packProjectArchive({
        workspaceRoot: ambiguousDbSrc,
        outputTarPath: NodePath.join(work, "ambig-db.tar"),
        moveId: ProjectMoveId.make("pmv_ambig_db_01"),
        sourceEnvironmentId: EnvironmentId.make("env-a"),
        sourceLabel: "MacBook",
        sourceProjectId: ProjectId.make("proj-a"),
        project: { title: "AmbigDb", hasCustomTitle: false, projectIcon: null, pinnedAt: null },
        database: { hasDatabase: false, pinnedTables: [] },
        git: {
          included: false,
          strippedForGitlessTarget: false,
          strippedCheckpointRefs: 0,
          stagedGitDir: null,
        },
        openArtifacts: [],
        settingsWhitelist: {},
        deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
      }),
    ).rejects.toThrow(/unsafe paths.*\.bottega\/DATA\.DB/i);

    const ambiguousGitSrc = await makeTempDir(stack, "bottega-pm-ambig-git-");
    await writeFile(ambiguousGitSrc, ".GIT/notes.txt", "important-notes");
    await expect(
      packProjectArchive({
        workspaceRoot: ambiguousGitSrc,
        outputTarPath: NodePath.join(work, "ambig-git.tar"),
        moveId: ProjectMoveId.make("pmv_ambig_git_01"),
        sourceEnvironmentId: EnvironmentId.make("env-a"),
        sourceLabel: "MacBook",
        sourceProjectId: ProjectId.make("proj-a"),
        project: { title: "AmbigGit", hasCustomTitle: false, projectIcon: null, pinnedAt: null },
        database: { hasDatabase: false, pinnedTables: [] },
        git: {
          included: false,
          strippedForGitlessTarget: false,
          strippedCheckpointRefs: 0,
          stagedGitDir: null,
        },
        openArtifacts: [],
        settingsWhitelist: {},
        deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
      }),
    ).rejects.toThrow(/unsafe paths.*\.GIT/i);

    const unaccountedGitSrc = await makeTempDir(stack, "bottega-pm-unaccounted-git-");
    await writeFile(unaccountedGitSrc, ".git/HEAD", "ref: refs/heads/main\n");
    await expect(
      packProjectArchive({
        workspaceRoot: unaccountedGitSrc,
        outputTarPath: NodePath.join(work, "unaccounted-git.tar"),
        moveId: ProjectMoveId.make("pmv_unaccounted_git_01"),
        sourceEnvironmentId: EnvironmentId.make("env-a"),
        sourceLabel: "MacBook",
        sourceProjectId: ProjectId.make("proj-a"),
        project: { title: "UnaccGit", hasCustomTitle: false, projectIcon: null, pinnedAt: null },
        database: { hasDatabase: false, pinnedTables: [] },
        git: {
          included: false,
          strippedForGitlessTarget: false,
          strippedCheckpointRefs: 0,
          stagedGitDir: null,
        },
        openArtifacts: [],
        settingsWhitelist: {},
        deferredConfirmation: { disabledScripts: [], hadAutoPull: false },
      }),
    ).rejects.toThrow(/neither included nor explicitly stripped/i);
  });
});

/**
 * [INPUT]: Temporary project workspaces exercising cache directories, sensitive local configs, `.bottega/` attachments/runtime temp files, symlinks/hardlinks, nested projects, edge whitespace, unsafe paths, and fingerprints.
 * [OUTPUT]: Verifies `scanProjectWorkspace`, `findCaseInsensitivePathCollisions`, `validateProjectMoveRelativePath`, and `computeProjectWorkspaceFingerprint`.
 * [POS]: Unit tests for apps/server/src/bottega/projectMove/filter.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates real temporary files, symlinks, hardlinks, and FIFOs to verify lstat traversal.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { describe, expect, it } from "vite-plus/test";
import {
  computeProjectWorkspaceFingerprint,
  findCaseInsensitivePathCollisions,
  scanProjectWorkspace,
  validateProjectMoveRelativePath,
} from "./filter.ts";

async function makeWorkspace(stack: AsyncDisposableStack): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-pm-filter-"));
  stack.defer(() => NodeFSP.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeFile(root: string, rel: string, content: string | Buffer): Promise<void> {
  const abs = NodePath.join(root, ...rel.split("/"));
  await NodeFSP.mkdir(NodePath.dirname(abs), { recursive: true });
  await NodeFSP.writeFile(abs, content);
}

describe("projectMove filter", () => {
  it("skips cache directories, sensitive env/local-agent files (with insideApp), and records shared agent configs", async () => {
    await using stack = new AsyncDisposableStack();
    const root = await makeWorkspace(stack);

    // Included regular files, shared agent configs, and Apps whose ID matches a cache dir name.
    await writeFile(root, "notes.md", "accounting notes\n");
    await writeFile(
      root,
      ".mcp.json",
      JSON.stringify({ mcpServers: { demo: { command: "echo" } } }),
    );
    await writeFile(root, ".claude/settings.json", JSON.stringify({ permissions: {} }));
    await writeFile(root, "opencode.jsonc", '{ /* comment */ "mcp": {} }');
    await writeFile(root, ".opencode/opencode.jsonc", '{ "mcp": {} }');
    await writeFile(root, ".bottega/apps/ledger/index.html", "<html>ledger</html>");
    await writeFile(root, ".bottega/apps/target/index.html", "<html>target-app</html>");
    await writeFile(root, ".bottega/apps/venv/app.json", '{"id":"venv"}');

    // Skipped cache directories (root and below each App ID working directory).
    for (const cacheDir of [
      "node_modules",
      ".venv",
      "venv",
      "__pycache__",
      ".next",
      ".nuxt",
      "target",
      ".turbo",
      ".parcel-cache",
    ]) {
      await writeFile(root, `${cacheDir}/huge.bin`, Buffer.alloc(1_024, 0x41));
    }
    await writeFile(
      root,
      ".bottega/apps/ledger/node_modules/pkg/index.js",
      "module.exports = 1;\n",
    );
    await writeFile(root, ".bottega/apps/target/target/debug.bin", Buffer.alloc(128, 0x42));

    // Skipped sensitive env & local agent config files (root and inside .bottega/apps/).
    await writeFile(root, ".env", "SECRET=top-secret\n");
    await writeFile(root, ".env.local", "LOCAL=1\n");
    await writeFile(root, ".bottega/apps/ledger/.env", "APP_SECRET=hidden\n");
    await writeFile(root, ".bottega/apps/ledger/.env.production", "PROD_SECRET=hidden\n");
    await writeFile(root, ".claude/settings.local.json", JSON.stringify({ env: { KEY: "x" } }));
    await writeFile(root, ".codex/config.local.toml", "model = 'local'\n");
    await writeFile(root, ".cursor/mcp.json", JSON.stringify({ mcpServers: {} }));
    await writeFile(root, ".opencode/agent.local.json", JSON.stringify({ token: "secret" }));
    await writeFile(
      root,
      ".bottega/apps/ledger/.claude/settings.local.json",
      JSON.stringify({ local: true }),
    );

    // Branch folder named "target" inside .git/refs/heads/ must NOT be misclassified as Rust cache.
    // Both checkpoint namespaces and .git/t3-checkpoint-indexes/ must be excluded.
    await writeFile(root, ".git/HEAD", "ref: refs/heads/main\n");
    await writeFile(root, ".git/refs/heads/target/feature", `${"a".repeat(40)}\n`);
    await writeFile(root, ".git/hooks/post-checkout", "#!/bin/sh\necho hi\n");
    await writeFile(root, ".git/refs/t3/checkpoints/legacy/turn/1", `${"b".repeat(40)}\n`);
    await writeFile(
      root,
      ".git/t3-checkpoint-indexes/deadbeef-1/meta.json",
      JSON.stringify({ scope: "t1", cwd: root }),
    );

    const scan = await scanProjectWorkspace(root);
    const includedPaths = scan.files.map((f) => f.path);

    expect(includedPaths).toContain("notes.md");
    expect(includedPaths).toContain(".mcp.json");
    expect(includedPaths).toContain(".claude/settings.json");
    expect(includedPaths).toContain(".bottega/apps/ledger/index.html");
    expect(includedPaths).toContain(".bottega/apps/target/index.html");
    expect(includedPaths).toContain(".bottega/apps/venv/app.json");
    expect(includedPaths).toContain(".git/refs/heads/target/feature");

    expect(includedPaths.some((p) => p.includes("node_modules"))).toBe(false);
    expect(includedPaths).not.toContain(".bottega/apps/target/target/debug.bin");
    expect(includedPaths.some((p) => p.endsWith(".env") || p.includes(".env."))).toBe(false);
    expect(includedPaths).not.toContain(".claude/settings.local.json");
    expect(includedPaths).not.toContain(".codex/config.local.toml");
    expect(includedPaths).not.toContain(".cursor/mcp.json");
    expect(includedPaths).not.toContain(".opencode/agent.local.json");
    expect(includedPaths).not.toContain(".git/hooks/post-checkout");
    expect(includedPaths).not.toContain(".git/refs/t3/checkpoints/legacy/turn/1");
    expect(includedPaths).not.toContain(".git/t3-checkpoint-indexes/deadbeef-1/meta.json");

    expect(scan.sharedAgentConfigPaths).toEqual([
      ".claude/settings.json",
      ".mcp.json",
      ".opencode/opencode.jsonc",
      "opencode.jsonc",
    ]);

    const skippedByPath = new Map(scan.skippedItems.map((item) => [item.path, item]));
    expect(skippedByPath.get("node_modules")).toMatchObject({ reason: "cache_directory" });
    expect(skippedByPath.get("node_modules")?.insideApp).toBeUndefined();
    expect(skippedByPath.get(".bottega/apps/ledger/node_modules")).toMatchObject({
      reason: "cache_directory",
      insideApp: true,
    });
    expect(skippedByPath.get(".bottega/apps/target/target")).toMatchObject({
      reason: "cache_directory",
      insideApp: true,
    });
    expect(skippedByPath.get(".env")).toMatchObject({ reason: "env_file" });
    expect(skippedByPath.get(".bottega/apps/ledger/.env")).toMatchObject({
      reason: "env_file",
      insideApp: true,
    });
    expect(skippedByPath.get(".claude/settings.local.json")).toMatchObject({
      reason: "local_agent_config",
    });
    expect(skippedByPath.get(".codex/config.local.toml")).toMatchObject({
      reason: "local_agent_config",
    });
    expect(skippedByPath.get(".cursor/mcp.json")).toMatchObject({
      reason: "local_agent_config",
    });
    expect(skippedByPath.get(".opencode/agent.local.json")).toMatchObject({
      reason: "local_agent_config",
    });
    expect(skippedByPath.get(".bottega/apps/ledger/.claude/settings.local.json")).toMatchObject({
      reason: "local_agent_config",
      insideApp: true,
    });
    expect(skippedByPath.get(".git/hooks")).toMatchObject({ reason: "git_hooks" });

    // Skipped items must never carry file contents and cache dirs must not pollute largestEntries.
    expect(JSON.stringify(scan.skippedItems)).not.toContain("top-secret");
    expect(scan.largestEntries.some((e) => e.path === "node_modules")).toBe(false);
    expect(
      scan.largestEntries.some((e) => e.path === ".bottega/apps" && e.kind === "directory"),
    ).toBe(true);
    // Case-insensitive reserved path classification preserves original filenames.
    const mixedCaseRoot = await makeWorkspace(stack);
    await writeFile(mixedCaseRoot, ".MCP.json", JSON.stringify({ mcpServers: {} }));
    await writeFile(mixedCaseRoot, ".ENV.local", "SECRET=1\n");
    await writeFile(mixedCaseRoot, "Node_Modules/pkg.js", "x");
    const mixedScan = await scanProjectWorkspace(mixedCaseRoot);
    expect(mixedScan.sharedAgentConfigPaths).toEqual([".MCP.json"]);
    expect(mixedScan.files.map((f) => f.path)).toEqual([".MCP.json"]);
    expect(mixedScan.skippedItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ".ENV.local", reason: "env_file" }),
        expect.objectContaining({ path: "Node_Modules", reason: "cache_directory" }),
      ]),
    );

    // Non-canonical reserved paths (`.GIT`, `.bottega/DATA.DB`) must be flagged as unsafePaths
    // rather than silently stripped or omitted on case-sensitive filesystems.
    const ambiguousRoot = await makeWorkspace(stack);
    await writeFile(ambiguousRoot, ".GIT/notes.txt", "do-not-drop");
    await writeFile(ambiguousRoot, ".bottega/DATA.DB", "not-real-db");
    const ambiguousScan = await scanProjectWorkspace(ambiguousRoot, { stripGit: true });
    expect(ambiguousScan.unsafePaths).toEqual([".GIT", ".bottega/DATA.DB"]);
  });

  it("excludes exact .bottega runtime temporary and lock artifacts while preserving legitimate .tmp attachments", async () => {
    await using stack = new AsyncDisposableStack();
    const root = await makeWorkspace(stack);

    const legitAttachment = `.bottega/files/${"1".repeat(64)}.tmp`;
    const legitJpg = `.bottega/files/${"2".repeat(64)}.jpg`;
    await writeFile(root, ".bottega/data.db", "sqlite-placeholder");
    await writeFile(root, ".bottega/data.db-wal", "wal-bytes");
    await writeFile(root, ".bottega/data.db-shm", "shm-bytes");
    await writeFile(root, ".bottega/data.db-journal", "journal-bytes");
    await writeFile(root, legitAttachment, "user uploaded raw scan .tmp");
    await writeFile(root, legitJpg, "jpg-bytes");
    await writeFile(root, "notes/draft.tmp", "user temp note");
    await writeFile(root, ".bottega/files/.upload-12345678-1234-4123-8123-1234567890ab", "partial");
    await writeFile(
      root,
      ".bottega/app-versions/ledger/.0002-12345678-1234-4123-8123-1234567890ab.tmp/app.json",
      "{}",
    );
    await writeFile(root, ".bottega/app-versions/ledger/.0003.tmp/app.json", "{}");
    await writeFile(
      root,
      ".bottega/app-versions/ledger/.current-12345678-1234-4123-8123-1234567890ab",
      "0002",
    );
    await NodeFSP.mkdir(NodePath.join(root, ".bottega/app-versions/ledger.lock"), {
      recursive: true,
    });
    await writeFile(
      root,
      ".bottega/backups/.backup-12345678-1234-4123-8123-1234567890ab.tmp",
      "half-backup",
    );
    await writeFile(root, ".bottega/app-versions/ledger/current", "0001-abc\n");
    await writeFile(root, ".bottega/app-versions/ledger/0001-abc/index.html", "<h1>v1</h1>");

    const scan = await scanProjectWorkspace(root);
    const includedPaths = new Set(scan.files.map((f) => f.path));

    expect(includedPaths.has(legitAttachment)).toBe(true);
    expect(includedPaths.has(legitJpg)).toBe(true);
    expect(includedPaths.has("notes/draft.tmp")).toBe(true);
    expect(includedPaths.has(".bottega/data.db")).toBe(true);
    expect(includedPaths.has(".bottega/app-versions/ledger/current")).toBe(true);
    expect(includedPaths.has(".bottega/app-versions/ledger/0001-abc/index.html")).toBe(true);

    for (const excluded of [
      ".bottega/data.db-wal",
      ".bottega/data.db-shm",
      ".bottega/data.db-journal",
      ".bottega/files/.upload-12345678-1234-4123-8123-1234567890ab",
      ".bottega/app-versions/ledger/.0002-12345678-1234-4123-8123-1234567890ab.tmp",
      ".bottega/app-versions/ledger/.0003.tmp",
      ".bottega/app-versions/ledger/.current-12345678-1234-4123-8123-1234567890ab",
      ".bottega/app-versions/ledger.lock",
      ".bottega/backups/.backup-12345678-1234-4123-8123-1234567890ab.tmp",
    ]) {
      expect(includedPaths.has(excluded)).toBe(false);
      expect(
        scan.skippedItems.some((item) => item.path === excluded && item.reason === "runtime_temp"),
      ).toBe(true);
    }
  });

  it("detects nested .bottega projects, preserves edge whitespace, and skips symlinks, special files, and non-git-object hardlinks", async () => {
    await using stack = new AsyncDisposableStack();
    const root = await makeWorkspace(stack);
    const outside = await makeWorkspace(stack);

    // Nested Bottega project inside a subdirectory (and another inside skipped node_modules that must not trigger).
    await writeFile(root, "child-app/.bottega/project.json", JSON.stringify({ version: 1 }));
    await writeFile(
      root,
      "node_modules/some-pkg/.bottega/project.json",
      JSON.stringify({ version: 1 }),
    );

    // Edge whitespace filenames and directory names (must not be trimmed).
    await writeFile(root, " leading.txt", "lead");
    await writeFile(root, "trailing.txt ", "trail");
    await writeFile(root, " padded dir / inner file .md ", "nested");

    // Symlink to outside file and outside directory (never followed).
    await writeFile(outside, "secret.txt", "outside-secret");
    await NodeFSP.symlink(
      NodePath.join(outside, "secret.txt"),
      NodePath.join(root, "link-file.txt"),
    );
    await NodeFSP.symlink(outside, NodePath.join(root, "link-dir"));

    // Hardlink outside .git/objects/ -> skipped; hardlink inside .git/objects/ -> included!
    await writeFile(root, "hard-a.txt", "shared-inode");
    await NodeFSP.link(NodePath.join(root, "hard-a.txt"), NodePath.join(root, "hard-b.txt"));

    await writeFile(root, ".git/objects/ab/1234567890", "git-object-bytes");
    await NodeFSP.link(
      NodePath.join(root, ".git/objects/ab/1234567890"),
      NodePath.join(outside, "shared-git-object-link"),
    );

    if (HostProcess.Platform.defaultValue() !== "win32") {
      NodeChildProcess.execFileSync("mkfifo", [NodePath.join(root, "pipe.fifo")]);
    }

    const scan = await scanProjectWorkspace(root);
    const includedPaths = scan.files.map((f) => f.path);

    expect(scan.nestedBottegaProjectPaths).toEqual(["child-app/.bottega"]);
    expect(includedPaths).toContain(" leading.txt");
    expect(includedPaths).toContain("trailing.txt ");
    expect(includedPaths).toContain(" padded dir / inner file .md ");
    expect(scan.directories).toContain(" padded dir ");

    expect(includedPaths).toContain(".git/objects/ab/1234567890");
    expect(includedPaths).not.toContain("hard-a.txt");
    expect(includedPaths).not.toContain("hard-b.txt");
    expect(includedPaths).not.toContain("link-file.txt");
    expect(includedPaths.some((p) => p.startsWith("link-dir"))).toBe(false);

    const skippedByPath = new Map(scan.skippedItems.map((item) => [item.path, item]));
    expect(skippedByPath.get("link-file.txt")?.reason).toBe("symlink");
    expect(skippedByPath.get("link-dir")?.reason).toBe("symlink");
    expect(skippedByPath.get("hard-a.txt")?.reason).toBe("hardlink");
    expect(skippedByPath.get("hard-b.txt")?.reason).toBe("hardlink");
    if (HostProcess.Platform.defaultValue() !== "win32") {
      expect(skippedByPath.get("pipe.fifo")?.reason).toBe("special_file");
    }
  });

  it("flags cross-platform unsafe paths and detects case-insensitive path collisions", async () => {
    await using stack = new AsyncDisposableStack();
    const root = await makeWorkspace(stack);

    await writeFile(root, "safe.txt", "ok");
    if (HostProcess.Platform.defaultValue() !== "win32") {
      await writeFile(root, "bad:colon.txt", "unsafe");
      await writeFile(root, "   ", "blank-name");
    }

    const scan = await scanProjectWorkspace(root);
    expect(scan.files.map((f) => f.path)).toEqual(["safe.txt"]);
    if (HostProcess.Platform.defaultValue() !== "win32") {
      expect(scan.unsafePaths).toEqual(["   ", "bad:colon.txt"]);
    }

    expect(validateProjectMoveRelativePath(" report.md ")).toBe(" report.md ");
    expect(validateProjectMoveRelativePath("   ")).toBeNull();
    expect(validateProjectMoveRelativePath("a:b.txt")).toBeNull();
    expect(validateProjectMoveRelativePath("a\\b.txt")).toBeNull();
    expect(validateProjectMoveRelativePath("../escape.txt")).toBeNull();

    expect(
      findCaseInsensitivePathCollisions([
        "Notes.md",
        "notes.md",
        "sub/Report.txt",
        "sub/report.txt",
        "unique.txt",
      ]),
    ).toEqual([
      { lowerPath: "notes.md", paths: ["Notes.md", "notes.md"] },
      { lowerPath: "sub/report.txt", paths: ["sub/Report.txt", "sub/report.txt"] },
    ]);
  });

  it("computes workspace fingerprints that change on file edits or external WAL writes and respect stripGit", async () => {
    await using stack = new AsyncDisposableStack();
    const root = await makeWorkspace(stack);

    await writeFile(root, "notes.md", "v1\n");
    await writeFile(root, ".bottega/data.db", "db-v1");
    await writeFile(root, ".git/HEAD", "ref: refs/heads/main\n");

    const fp1 = await computeProjectWorkspaceFingerprint(root);
    const fp1StripGit = await computeProjectWorkspaceFingerprint(root, { stripGit: true });
    expect(fp1).not.toBe(fp1StripGit);

    // Modifying .git changes full fingerprint but not stripGit fingerprint.
    await writeFile(root, ".git/HEAD", "ref: refs/heads/dev\n");
    expect(await computeProjectWorkspaceFingerprint(root)).not.toBe(fp1);
    expect(await computeProjectWorkspaceFingerprint(root, { stripGit: true })).toBe(fp1StripGit);

    // External SQLite WAL write must change fingerprint even though WAL is not packed.
    const fpBeforeWal = await computeProjectWorkspaceFingerprint(root);
    await writeFile(root, ".bottega/data.db-wal", "external-sqlite-write");
    expect(await computeProjectWorkspaceFingerprint(root)).not.toBe(fpBeforeWal);

    // Modifying a normal file changes fingerprint.
    const fpBeforeEdit = await computeProjectWorkspaceFingerprint(root);
    await writeFile(root, "notes.md", "v2 with more content\n");
    expect(await computeProjectWorkspaceFingerprint(root)).not.toBe(fpBeforeEdit);
  });
});

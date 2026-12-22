/**
 * [INPUT]: Temporary folders with and without Git repositories.
 * [OUTPUT]: Checks the .bottega/ Git protection: local exclude, tracked-entry refusal, untouched user files.
 * [POS]: The unit test for ProjectFolder.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The protection logic is a real filesystem boundary.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { describe, expect, it } from "vite-plus/test";
import { ensureProjectFolder, protectProjectFolder } from "./ProjectFolder.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const git = (cwd: string, args: string[]) =>
  execFile("git", args, { cwd, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } });

const project = { workspaceRoot: "", title: "Ledger", createdAt: "2026-01-01T00:00:00.000Z" };

async function makeRoot(files: AsyncDisposableStack, gitInit = false) {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-folder-"));
  files.defer(() => NodeFSP.rm(root, { recursive: true, force: true }));
  if (gitInit) {
    await git(root, ["init", "-q"]);
    await git(root, [
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "init",
    ]);
  }
  return root;
}

it("writes the local exclude in a Git folder and leaves the user's gitignore alone", async () => {
  await using files = new AsyncDisposableStack();
  const root = await makeRoot(files, true);
  await NodeFSP.writeFile(NodePath.join(root, ".gitignore"), "user-file\n");

  await ensureProjectFolder({ ...project, workspaceRoot: root });

  const exclude = await NodeFSP.readFile(NodePath.join(root, ".git", "info", "exclude"), "utf8");
  expect(exclude.split("\n")).toContain(".bottega/");
  expect(await NodeFSP.readFile(NodePath.join(root, ".gitignore"), "utf8")).toBe("user-file\n");
  const marker = JSON.parse(
    await NodeFSP.readFile(NodePath.join(root, ".bottega", "project.json"), "utf8"),
  );
  expect(marker.name).toBe("Ledger");
});

it("does not repeat the exclude line on a second initialization", async () => {
  await using files = new AsyncDisposableStack();
  const root = await makeRoot(files, true);
  await ensureProjectFolder({ ...project, workspaceRoot: root });
  await ensureProjectFolder({ ...project, workspaceRoot: root });
  const exclude = await NodeFSP.readFile(NodePath.join(root, ".git", "info", "exclude"), "utf8");
  expect(exclude.split("\n").filter((line) => line === ".bottega/")).toHaveLength(1);
});

it("refuses the database when .bottega/ is tracked in the Git index", async () => {
  await using files = new AsyncDisposableStack();
  const root = await makeRoot(files, true);
  await NodeFSP.mkdir(NodePath.join(root, ".bottega"));
  await NodeFSP.writeFile(NodePath.join(root, ".bottega", "tracked.txt"), "secret rows");
  await git(root, ["add", ".bottega/tracked.txt"]);

  await expect(ensureProjectFolder({ ...project, workspaceRoot: root })).rejects.toThrow(
    "may include .bottega/ in commits",
  );
});

it("creates the marker without any Git file in a plain folder", async () => {
  await using files = new AsyncDisposableStack();
  const root = await makeRoot(files);
  await ensureProjectFolder({ ...project, workspaceRoot: root });
  await NodeFSP.access(NodePath.join(root, ".bottega", "project.json"));
});

it("protects a nested project through the parent repository's exclude", async () => {
  await using files = new AsyncDisposableStack();
  const parent = await makeRoot(files, true);
  const nested = NodePath.join(parent, "nested");
  await NodeFSP.mkdir(nested);

  await protectProjectFolder(nested);

  const exclude = await NodeFSP.readFile(NodePath.join(parent, ".git", "info", "exclude"), "utf8");
  expect(exclude.split("\n")).toContain(".bottega/");
});

it("reports verification failure instead of ignore failure when git is missing from PATH", async () => {
  await using files = new AsyncDisposableStack();
  const root = await makeRoot(files, true);
  const emptyBin = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-empty-bin-"));
  files.defer(() => NodeFSP.rm(emptyBin, { recursive: true, force: true }));

  await expect(protectProjectFolder(root, { env: { PATH: emptyBin } })).rejects.toThrow(
    "Could not verify that Git ignores .bottega/.",
  );
});

describe.skipIf(HostProcess.Platform.defaultValue() === "win32")(
  "macOS Apple Git stub protection",
  () => {
    it("classifies an unavailable Apple git stub exit code 1 as a verification error instead of unignored .bottega/", async () => {
      await using files = new AsyncDisposableStack();
      const root = await makeRoot(files, true);
      const excludePath = NodePath.join(root, ".git", "info", "exclude");
      const excludeBefore = await NodeFSP.readFile(excludePath, "utf8");
      const stubBin = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-stub-bin-"));
      files.defer(() => NodeFSP.rm(stubBin, { recursive: true, force: true }));
      await NodeFSP.writeFile(
        NodePath.join(stubBin, "git"),
        `#!/bin/sh\necho "xcode-select: note: No developer tools were found, requesting install." >&2\nexit 1\n`,
        { mode: 0o755 },
      );

      await expect(protectProjectFolder(root, { env: { PATH: stubBin } })).rejects.toThrow(
        "Could not verify that Git ignores .bottega/.",
      );
      expect(await NodeFSP.readFile(excludePath, "utf8")).toBe(excludeBefore);
    });
  },
);

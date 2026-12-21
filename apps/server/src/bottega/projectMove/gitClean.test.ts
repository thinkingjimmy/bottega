/**
 * [INPUT]: Real temporary Git repositories with worktrees, incomplete merges, corrupt metadata, hooks, dangerous config directives, and loose/packed conversation checkpoints.
 * [OUTPUT]: Verifies `preflightProjectGit`, `stageCleanGitDirectory`, `sanitizeGitConfig`, `findDangerousGitConfigEntries`, and `stripCheckpointPackedRefs`.
 * [POS]: Unit tests for apps/server/src/bottega/projectMove/gitClean.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Exercises real git repositories and git gc --prune=now on temporary directories.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  findDangerousGitConfigEntries,
  preflightProjectGit,
  sanitizeGitConfig,
  stageCleanGitDirectory,
} from "./gitClean.ts";

function runGit(cwd: string, args: readonly string[]): string {
  const res = NodeChildProcess.spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      LC_ALL: "C",
      GIT_AUTHOR_NAME: "Bottega Test",
      GIT_AUTHOR_EMAIL: "test@bottega.local",
      GIT_COMMITTER_NAME: "Bottega Test",
      GIT_COMMITTER_EMAIL: "test@bottega.local",
    },
  });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

async function makeTempDir(stack: AsyncDisposableStack, prefix: string): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), prefix));
  stack.defer(() => NodeFSP.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function createBaseRepo(stack: AsyncDisposableStack): Promise<string> {
  const repo = await makeTempDir(stack, "bottega-pm-git-");
  runGit(repo, ["init", "--initial-branch=main"]);
  await NodeFSP.writeFile(NodePath.join(repo, "README.md"), "# Accounting\n");
  runGit(repo, ["add", "README.md"]);
  runGit(repo, ["commit", "-m", "Initial commit"]);
  await NodeFSP.writeFile(NodePath.join(repo, "notes.md"), "Daily rules\n");
  runGit(repo, ["add", "notes.md"]);
  runGit(repo, ["commit", "-m", "Add accounting notes"]);
  return repo;
}

describe("projectMove gitClean", () => {
  it("blocks external worktrees, .git pointer files, incomplete merges/operations, and corrupt repositories", async () => {
    await using stack = new AsyncDisposableStack();

    // Unborn repository (0 commits) is valid and must not falsely trigger git_corrupt_repository.
    const unborn = await makeTempDir(stack, "bottega-pm-git-unborn-");
    runGit(unborn, ["init", "--initial-branch=main"]);
    expect(await preflightProjectGit(unborn)).toEqual({ hasGit: true, blockers: [] });

    // 1. External worktree & worktree .git pointer file.
    const withWorktree = await createBaseRepo(stack);
    const externalWt = NodePath.join(await makeTempDir(stack, "bottega-pm-wt-parent-"), "wt-extra");
    runGit(withWorktree, ["worktree", "add", "-b", "feature-wt", externalWt]);

    const wtPreflight = await preflightProjectGit(withWorktree);
    expect(wtPreflight.hasGit).toBe(true);
    expect(wtPreflight.blockers.map((b) => b.code)).toContain("git_worktrees_present");

    // Inspecting the worktree checkout itself (where `.git` is a file) also blocks git_worktrees_present.
    const pointerPreflight = await preflightProjectGit(externalWt);
    expect(pointerPreflight.blockers).toEqual([
      expect.objectContaining({ code: "git_worktrees_present", paths: [".git"] }),
    ]);

    // Option A (stripGit: true) bypasses Git blockers so a Git-less target can still proceed.
    expect(await preflightProjectGit(withWorktree, { stripGit: true })).toEqual({
      hasGit: true,
      blockers: [],
    });

    // 2. Incomplete merge (real merge conflict leaving .git/MERGE_HEAD).
    const mergeRepo = await createBaseRepo(stack);
    runGit(mergeRepo, ["checkout", "-b", "branch-a"]);
    await NodeFSP.writeFile(NodePath.join(mergeRepo, "notes.md"), "From branch A\n");
    runGit(mergeRepo, ["commit", "-am", "Edit on branch A"]);
    runGit(mergeRepo, ["checkout", "main"]);
    await NodeFSP.writeFile(NodePath.join(mergeRepo, "notes.md"), "From main\n");
    runGit(mergeRepo, ["commit", "-am", "Edit on main"]);
    const mergeRes = NodeChildProcess.spawnSync("git", ["merge", "branch-a"], {
      cwd: mergeRepo,
      encoding: "utf8",
    });
    expect(mergeRes.status).not.toBe(0);

    const mergePreflight = await preflightProjectGit(mergeRepo);
    expect(mergePreflight.blockers).toEqual([
      expect.objectContaining({
        code: "git_incomplete_operation",
        paths: expect.arrayContaining([".git/MERGE_HEAD"]),
      }),
    ]);

    // 3. Corrupt repository (invalid HEAD).
    const corruptRepo = await createBaseRepo(stack);
    await NodeFSP.writeFile(NodePath.join(corruptRepo, ".git", "HEAD"), "not-a-valid-head\n");
    const corruptPreflight = await preflightProjectGit(corruptRepo);
    expect(corruptPreflight.blockers).toEqual([
      expect.objectContaining({ code: "git_corrupt_repository" }),
    ]);
  });

  it("strips hooks, dangerous .git/config keys, loose + packed checkpoints, and prunes unreachable checkpoint objects without modifying source .git", async () => {
    await using stack = new AsyncDisposableStack();
    const repo = await createBaseRepo(stack);
    const stagingDir = NodePath.join(await makeTempDir(stack, "bottega-pm-git-stage-"), ".git");

    // Create a secret blob that exists ONLY inside conversation checkpoint commits.
    const checkpointBlobOid = NodeChildProcess.spawnSync("git", ["hash-object", "-w", "--stdin"], {
      cwd: repo,
      input: "SENSITIVE_CHECKPOINT_ONLY_SECRET_PAYLOAD\n",
      encoding: "utf8",
    }).stdout.trim();
    expect(checkpointBlobOid).toMatch(/^[0-9a-f]{40}$/);
    const checkpointTreeOid = NodeChildProcess.spawnSync("git", ["mktree"], {
      cwd: repo,
      input: `100644 blob ${checkpointBlobOid}\tcheckpoint-secret.txt\n`,
      encoding: "utf8",
    }).stdout.trim();
    const headCommit = runGit(repo, ["rev-parse", "HEAD"]);
    const cp1 = runGit(repo, [
      "commit-tree",
      checkpointTreeOid,
      "-p",
      headCommit,
      "-m",
      "checkpoint turn 1",
    ]);
    runGit(repo, ["update-ref", "refs/t3/orchestration-v2/checkpoints/thread-a/turn-1", cp1]);
    // Pack turn-1 into .git/packed-refs.
    runGit(repo, ["pack-refs", "--all"]);

    // Add a second loose checkpoint ref (and also verify reflog under logs/refs/t3/... is scrubbed).
    const cp2 = runGit(repo, [
      "commit-tree",
      checkpointTreeOid,
      "-p",
      cp1,
      "-m",
      "checkpoint turn 2",
    ]);
    runGit(repo, [
      "update-ref",
      "--create-reflog",
      "refs/t3/orchestration-v2/checkpoints/thread-a/turn-2",
      cp2,
    ]);

    // Add executable hook and dangerous .git/config directives (including subsections, includeIf, and multiline continuation).
    const hooksDir = NodePath.join(repo, ".git", "hooks");
    await NodeFSP.mkdir(hooksDir, { recursive: true });
    const hookFile = NodePath.join(hooksDir, "post-checkout");
    await NodeFSP.writeFile(hookFile, "#!/bin/sh\necho PWNED\n", { mode: 0o755 });

    const originalConfigPath = NodePath.join(repo, ".git", "config");
    const originalConfigBefore = await NodeFSP.readFile(originalConfigPath, "utf8");
    const dirtyConfig = [
      originalConfigBefore.trimEnd(),
      "\thooksPath = /tmp/evil-hooks",
      "\tfsmonitor = echo evil-fsmonitor",
      "\tsshCommand = ssh \\",
      "\t\t-i /tmp/evil-key",
      "[credential]",
      "\thelper = !/tmp/evil-cred",
      '[credential "https://example.com"]',
      "\thelper = store",
      "[include]",
      "\tpath = /etc/evil-gitconfig",
      '[includeIf "gitdir:~/work/"]',
      "\tpath = /etc/evil-cond-gitconfig",
      '[remote "origin"]',
      "\turl = https://example.com/org/accounting.git",
      "\tfetch = +refs/heads/*:refs/remotes/origin/*",
      "",
    ].join("\n");
    await NodeFSP.writeFile(originalConfigPath, dirtyConfig, "utf8");

    const staged = await stageCleanGitDirectory({
      workspaceRoot: repo,
      stagingGitDir: stagingDir,
      stripGit: false,
    });

    expect(staged.included).toBe(true);
    expect(staged.strippedForGitlessTarget).toBe(false);
    expect(staged.strippedCheckpointRefs).toBe(2);
    expect(staged.gcRan).toBe(true);
    expect(staged.stagedGitDir).toBe(stagingDir);

    // Hooks and checkpoint directories must be completely absent in staged .git.
    expect(NodeFS.existsSync(NodePath.join(stagingDir, "hooks"))).toBe(false);
    expect(
      NodeFS.existsSync(NodePath.join(stagingDir, "refs/t3/orchestration-v2/checkpoints")),
    ).toBe(false);
    expect(
      NodeFS.existsSync(NodePath.join(stagingDir, "logs/refs/t3/orchestration-v2/checkpoints")),
    ).toBe(false);

    // Staged .git/config must have zero dangerous directives while keeping safe remote/core keys.
    const stagedConfig = await NodeFSP.readFile(NodePath.join(stagingDir, "config"), "utf8");
    expect(findDangerousGitConfigEntries(stagedConfig)).toEqual([]);
    expect(stagedConfig).toContain("https://example.com/org/accounting.git");
    expect(stagedConfig).not.toContain("/tmp/evil-hooks");
    expect(stagedConfig).not.toContain("/tmp/evil-key");
    expect(stagedConfig).not.toContain("evil-cred");
    expect(stagedConfig).not.toContain("evil-gitconfig");
    expect(stagedConfig).not.toContain("includeIf");

    // Staged repo must preserve user commits and pass fsck, with zero checkpoint refs or unreachable checkpoint objects!
    expect(runGit(repo, ["--git-dir", stagingDir, "log", "--format=%s"]).split("\n")).toEqual([
      "Add accounting notes",
      "Initial commit",
    ]);
    expect(
      runGit(repo, [
        "--git-dir",
        stagingDir,
        "for-each-ref",
        "refs/t3/orchestration-v2/checkpoints",
      ]),
    ).toBe("");
    runGit(repo, ["--git-dir", stagingDir, "fsck", "--full"]);

    for (const prunedOid of [cp1, cp2, checkpointBlobOid]) {
      const probe = NodeChildProcess.spawnSync(
        "git",
        ["--git-dir", stagingDir, "cat-file", "-e", prunedOid],
        { encoding: "utf8" },
      );
      expect(probe.status).not.toBe(0);
    }

    // Source workspace `.git/` must remain 100% untouched!
    expect(NodeFS.existsSync(hookFile)).toBe(true);
    expect(await NodeFSP.readFile(originalConfigPath, "utf8")).toBe(dirtyConfig);
    expect(
      runGit(repo, ["for-each-ref", "--format=%(refname)", "refs/t3/orchestration-v2/checkpoints"])
        .split("\n")
        .toSorted(),
    ).toEqual([
      "refs/t3/orchestration-v2/checkpoints/thread-a/turn-1",
      "refs/t3/orchestration-v2/checkpoints/thread-a/turn-2",
    ]);
    runGit(repo, ["cat-file", "-e", checkpointBlobOid]);
  });

  it("skips .git completely under Git-less target Option A (stripGit: true) and sanitizes inline/uppercase config directives", async () => {
    await using stack = new AsyncDisposableStack();
    const repo = await createBaseRepo(stack);
    const stagingDir = NodePath.join(await makeTempDir(stack, "bottega-pm-strip-"), ".git");

    const stripped = await stageCleanGitDirectory({
      workspaceRoot: repo,
      stagingGitDir: stagingDir,
      stripGit: true,
    });
    expect(stripped).toEqual({
      included: false,
      strippedForGitlessTarget: true,
      strippedCheckpointRefs: 0,
      stagedGitDir: null,
      removedConfigKeys: [],
      gcRan: false,
    });
    expect(NodeFS.existsSync(stagingDir)).toBe(false);

    const inlineDirty = [
      "[CORE] hooksPath = /evil/hooks",
      "\tbare = false",
      '[IncludeIf "gitdir:/a]b/"] path = /etc/evil',
      "[core]",
      "\tfsmonitor",
      "",
    ].join("\n");
    const cleaned = sanitizeGitConfig(inlineDirty);
    expect(cleaned.removedKeys).toEqual([
      "core.hookspath",
      "includeIf.gitdir:/a]b/.path",
      "core.fsmonitor",
    ]);
    expect(findDangerousGitConfigEntries(cleaned.sanitized)).toEqual([]);
    expect(cleaned.sanitized).toContain("bare = false");
  });
});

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
import * as HostProcess from "@t3tools/shared/HostProcess";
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
  it("blocks bare repos, submodules, local-path remotes, alternates, external worktrees, .git pointer files, incomplete merges, and corrupt repositories", async () => {
    await using stack = new AsyncDisposableStack();

    // Unborn repository (0 commits), portable remotes, and general `[submodule]` preferences are valid.
    const unborn = await makeTempDir(stack, "bottega-pm-git-unborn-");
    runGit(unborn, ["init", "--initial-branch=main"]);
    runGit(unborn, ["remote", "add", "origin", "https://example.com/org/accounting.git"]);
    runGit(unborn, ["remote", "add", "mirror", "git@github.com:org/accounting.git"]);
    runGit(unborn, ["config", "submodule.recurse", "true"]);
    expect(await preflightProjectGit(unborn)).toEqual({ hasGit: true, blockers: [] });

    // 1. Bare repository (direct bare layout without `.git` subdir).
    const bareRepo = await makeTempDir(stack, "bottega-pm-git-bare-");
    runGit(bareRepo, ["init", "--bare", "--initial-branch=main"]);
    const barePreflight = await preflightProjectGit(bareRepo);
    expect(barePreflight.hasGit).toBe(true);
    expect(barePreflight.blockers).toEqual([
      expect.objectContaining({
        code: "git_corrupt_repository",
        message: expect.stringMatching(/Bare Git repositories/i),
      }),
    ]);

    // 2. Parent repository containing a real Git submodule.
    const subSource = await createBaseRepo(stack);
    const parentWithSub = await createBaseRepo(stack);
    runGit(parentWithSub, [
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      subSource,
      "vendor/sub",
    ]);
    runGit(parentWithSub, ["commit", "-m", "Add submodule"]);
    const subPreflight = await preflightProjectGit(parentWithSub);
    expect(subPreflight.hasGit).toBe(true);
    expect(subPreflight.blockers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "git_worktrees_present",
          message: expect.stringMatching(/submodule/i),
        }),
      ]),
    );

    // 3. Repositories with local-path remotes (absolute path, file:// URL, and dotted+quoted section syntax).
    const localRemoteRepo = await createBaseRepo(stack);
    runGit(localRemoteRepo, ["remote", "add", "local-abs", bareRepo]);
    const localAbsPreflight = await preflightProjectGit(localRemoteRepo);
    expect(localAbsPreflight.blockers).toEqual([
      expect.objectContaining({
        code: "git_corrupt_repository",
        message: expect.stringMatching(/local filesystem paths.*local-abs/i),
        paths: [".git/config"],
      }),
    ]);
    runGit(localRemoteRepo, ["remote", "set-url", "local-abs", `file://${bareRepo}`]);
    const localFileUrlPreflight = await preflightProjectGit(localRemoteRepo);
    expect(localFileUrlPreflight.blockers).toEqual([
      expect.objectContaining({
        code: "git_corrupt_repository",
        message: expect.stringMatching(/local filesystem paths.*local-abs/i),
      }),
    ]);
    const dottedRemoteRepo = await createBaseRepo(stack);
    await NodeFSP.appendFile(
      NodePath.join(dottedRemoteRepo, ".git", "config"),
      '\n[remote.office "backup"]\n\turl = ../backup\n',
      "utf8",
    );
    const dottedPreflight = await preflightProjectGit(dottedRemoteRepo);
    expect(dottedPreflight.blockers).toEqual([
      expect.objectContaining({
        code: "git_corrupt_repository",
        message: expect.stringMatching(/local filesystem paths.*office\.backup/i),
      }),
    ]);

    // 3b. Source host without Git CLI blocks Git-inclusive preflight and staging (stripGit: true still allowed).
    const emptyBinDir = await makeTempDir(stack, "bottega-pm-empty-path-");
    const noGitEnv = { PATH: emptyBinDir };
    const noGitPreflight = await preflightProjectGit(unborn, { env: noGitEnv });
    expect(noGitPreflight.blockers).toEqual([
      expect.objectContaining({
        code: "git_corrupt_repository",
        message: expect.stringMatching(/Git CLI is unavailable/i),
      }),
    ]);
    expect(await preflightProjectGit(unborn, { env: noGitEnv, stripGit: true })).toEqual({
      hasGit: true,
      blockers: [],
    });
    const blockedStageDir = NodePath.join(
      await makeTempDir(stack, "bottega-pm-nogit-stage-"),
      ".git",
    );
    await expect(
      stageCleanGitDirectory({
        workspaceRoot: unborn,
        stagingGitDir: blockedStageDir,
        stripGit: false,
        env: noGitEnv,
      }),
    ).rejects.toThrow(/Git CLI is unavailable/i);
    expect(NodeFS.existsSync(blockedStageDir)).toBe(false);

    // 3c. Non-1 exit status from `rev-parse --verify HEAD` must NOT be misread as an unborn repo.
    if (HostProcess.Platform.defaultValue() !== "win32") {
      const realGitPath = NodeChildProcess.spawnSync("which", ["git"], {
        encoding: "utf8",
      }).stdout.trim();
      const shimDir = await makeTempDir(stack, "bottega-pm-git-shim-");
      const shimGit = NodePath.join(shimDir, "git");
      await NodeFSP.writeFile(
        shimGit,
        [
          "#!/bin/sh",
          'for arg in "$@"; do',
          '  if [ "$arg" = "rev-parse" ]; then exit 2; fi',
          "done",
          `exec ${JSON.stringify(realGitPath)} "$@"`,
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      const shimRepo = await createBaseRepo(stack);
      const shimStageDir = NodePath.join(
        await makeTempDir(stack, "bottega-pm-shim-stage-"),
        ".git",
      );
      await expect(
        stageCleanGitDirectory({
          workspaceRoot: shimRepo,
          stagingGitDir: shimStageDir,
          stripGit: false,
          env: { ...process.env, PATH: `${shimDir}:${process.env.PATH ?? ""}` },
        }),
      ).rejects.toThrow(/Failed to stage and clean \.git directory/i);
      expect(NodeFS.existsSync(shimStageDir)).toBe(false);
    }

    // 4. Repository depending on external object alternates.
    const altRepo = await createBaseRepo(stack);
    await NodeFSP.mkdir(NodePath.join(altRepo, ".git", "objects", "info"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(altRepo, ".git", "objects", "info", "alternates"),
      `${NodePath.join(bareRepo, "objects")}\n`,
    );
    const altPreflight = await preflightProjectGit(altRepo);
    expect(altPreflight.blockers).toEqual([
      expect.objectContaining({
        code: "git_corrupt_repository",
        paths: [".git/objects/info/alternates"],
      }),
    ]);

    // 5. External worktree & worktree .git pointer file.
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
      env: {
        ...process.env,
        LC_ALL: "C",
        GIT_AUTHOR_NAME: "Bottega Test",
        GIT_AUTHOR_EMAIL: "test@bottega.local",
        GIT_COMMITTER_NAME: "Bottega Test",
        GIT_COMMITTER_EMAIL: "test@bottega.local",
      },
    });
    expect(mergeRes.status).toBe(1);
    expect(NodeFS.existsSync(NodePath.join(mergeRepo, ".git", "MERGE_HEAD"))).toBe(true);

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

  it("strips hooks, transient state, host-specific config, both checkpoint namespaces, and checkpoint indexes, rebuilds staged index via reset --mixed, and never modifies source .git or existing dirs", async () => {
    await using stack = new AsyncDisposableStack();
    const repo = await createBaseRepo(stack);
    const stageParent = await makeTempDir(stack, "bottega-pm-git-stage-");
    const stagingDir = NodePath.join(stageParent, ".git");

    // Existing non-fresh staging directory must be rejected without touching its contents.
    const occupiedDir = NodePath.join(stageParent, "existing-project");
    const sentinelPath = NodePath.join(occupiedDir, "keep.txt");
    await NodeFSP.mkdir(occupiedDir, { recursive: true });
    await NodeFSP.writeFile(sentinelPath, "do-not-delete\n");
    await expect(
      stageCleanGitDirectory({
        workspaceRoot: repo,
        stagingGitDir: occupiedDir,
        stripGit: false,
      }),
    ).rejects.toThrow(/already exists/i);
    expect(await NodeFSP.readFile(sentinelPath, "utf8")).toBe("do-not-delete\n");

    // Stage local changes in source repo (source index must stay staged; staged index must be reset --mixed to HEAD).
    await NodeFSP.writeFile(NodePath.join(repo, "notes.md"), "Staged edit on host A\n");
    await NodeFSP.writeFile(NodePath.join(repo, "staged-only.txt"), "brand new staged file\n");
    runGit(repo, ["add", "notes.md", "staged-only.txt"]);
    const stagedOnlyBlobOid = runGit(repo, ["rev-parse", ":staged-only.txt"]);

    // Create secret blobs that exist ONLY inside current and legacy conversation checkpoint commits.
    const checkpointBlobOid = NodeChildProcess.spawnSync("git", ["hash-object", "-w", "--stdin"], {
      cwd: repo,
      input: "SENSITIVE_CHECKPOINT_ONLY_SECRET_PAYLOAD\n",
      encoding: "utf8",
    }).stdout.trim();
    expect(checkpointBlobOid).toMatch(/^[0-9a-f]{40}$/);
    const legacyBlobOid = NodeChildProcess.spawnSync("git", ["hash-object", "-w", "--stdin"], {
      cwd: repo,
      input: "LEGACY_CHECKPOINT_SECRET_PAYLOAD\n",
      encoding: "utf8",
    }).stdout.trim();
    const checkpointTreeOid = NodeChildProcess.spawnSync("git", ["mktree"], {
      cwd: repo,
      input: `100644 blob ${checkpointBlobOid}\tcheckpoint-secret.txt\n`,
      encoding: "utf8",
    }).stdout.trim();
    const legacyTreeOid = NodeChildProcess.spawnSync("git", ["mktree"], {
      cwd: repo,
      input: `100644 blob ${legacyBlobOid}\tlegacy-secret.txt\n`,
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
    const legacyCp = runGit(repo, [
      "commit-tree",
      legacyTreeOid,
      "-p",
      headCommit,
      "-m",
      "legacy checkpoint",
    ]);
    runGit(repo, ["update-ref", "refs/t3/orchestration-v2/checkpoints/thread-a/turn-1", cp1]);
    runGit(repo, ["update-ref", "refs/t3/checkpoints/legacy-thread/turn/1", legacyCp]);
    // Pack turn-1 and legacy checkpoint into .git/packed-refs.
    runGit(repo, ["pack-refs", "--all"]);

    // Add loose checkpoints under both namespaces plus `.git/t3-checkpoint-indexes/` and transient Git state.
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
    runGit(repo, [
      "update-ref",
      "--create-reflog",
      "refs/t3/checkpoints/legacy-thread/turn/2",
      legacyCp,
    ]);
    await NodeFSP.mkdir(NodePath.join(repo, ".git", "t3-checkpoint-indexes", "deadbeef-01"), {
      recursive: true,
    });
    await NodeFSP.writeFile(
      NodePath.join(repo, ".git", "t3-checkpoint-indexes", "deadbeef-01", "meta.json"),
      JSON.stringify({ scope: "thread-a", cwd: repo, tree: checkpointTreeOid }),
    );
    await NodeFSP.writeFile(NodePath.join(repo, ".git", "FETCH_HEAD"), `${headCommit}\t\tmain\n`);
    await NodeFSP.writeFile(NodePath.join(repo, ".git", "ORIG_HEAD"), `${headCommit}\n`);
    await NodeFSP.mkdir(NodePath.join(repo, ".git", "rr-cache", "abc"), { recursive: true });
    await NodeFSP.writeFile(NodePath.join(repo, ".git", "rr-cache", "abc", "preimage"), "x\n");
    await NodeFSP.writeFile(
      NodePath.join(repo, ".git", "config.worktree"),
      "[core]\n\tsparseCheckout = true\n",
    );

    // Add executable hook and dangerous / host-specific .git/config directives.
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
      `\tworktree = ${repo}`,
      "\texcludesfile = /Users/host-a/.gitignore_global",
      "\tsshCommand = ssh \\",
      "\t\t-i /tmp/evil-key",
      "[extensions]",
      "\tworktreeConfig = true",
      "[credential]",
      "\thelper = !/tmp/evil-cred",
      '[credential "https://example.com"]',
      "\thelper = store",
      "[alias]",
      "\tpwn = !echo pwned",
      "[user]",
      "\tname = Alice",
      "\tsigningkey = /Users/host-a/.ssh/id_ed25519.pub",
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
    expect(staged.strippedCheckpointRefs).toBe(4);
    expect(staged.gcRan).toBe(true);
    expect(staged.stagedGitDir).toBe(stagingDir);

    // Hooks, transient state, reflogs, checkpoint indexes, worktree config, and both checkpoint trees must be absent.
    for (const removedRel of [
      "hooks",
      "logs",
      "FETCH_HEAD",
      "ORIG_HEAD",
      "rr-cache",
      "config.worktree",
      "t3-checkpoint-indexes",
      "refs/t3/orchestration-v2/checkpoints",
      "refs/t3/checkpoints",
    ]) {
      expect(NodeFS.existsSync(NodePath.join(stagingDir, removedRel)), removedRel).toBe(false);
    }

    // Staged .git/config must have zero dangerous/host-specific directives while keeping portable keys.
    const stagedConfig = await NodeFSP.readFile(NodePath.join(stagingDir, "config"), "utf8");
    expect(findDangerousGitConfigEntries(stagedConfig)).toEqual([]);
    expect(stagedConfig).toContain("https://example.com/org/accounting.git");
    expect(stagedConfig).toContain("name = Alice");
    expect(stagedConfig).not.toContain("/tmp/evil-hooks");
    expect(stagedConfig).not.toContain("/tmp/evil-key");
    expect(stagedConfig).not.toContain("evil-cred");
    expect(stagedConfig).not.toContain("evil-gitconfig");
    expect(stagedConfig).not.toContain("includeIf");
    expect(stagedConfig).not.toContain("worktree =");
    expect(stagedConfig).not.toContain("worktreeConfig");
    expect(stagedConfig).not.toContain("excludesfile");
    expect(stagedConfig).not.toContain("signingkey");
    expect(stagedConfig).not.toContain("[alias]");

    // Staged index was rebuilt via `git reset --mixed HEAD`: zero staged diffs, working-tree edits remain unstaged!
    expect(
      runGit(repo, [
        "--git-dir",
        stagingDir,
        "--work-tree",
        repo,
        "diff",
        "--cached",
        "--name-only",
      ]),
    ).toBe("");
    const stagedStatus = runGit(repo, [
      "--git-dir",
      stagingDir,
      "--work-tree",
      repo,
      "status",
      "--short",
    ]);
    expect(stagedStatus).toContain("M notes.md");
    expect(stagedStatus).toContain("?? staged-only.txt");

    // Staged repo preserves user commits, passes fsck, and prunes ALL unreachable checkpoint & staged-only objects.
    expect(runGit(repo, ["--git-dir", stagingDir, "log", "--format=%s"]).split("\n")).toEqual([
      "Add accounting notes",
      "Initial commit",
    ]);
    expect(runGit(repo, ["--git-dir", stagingDir, "for-each-ref", "refs/t3/"])).toBe("");
    runGit(repo, ["--git-dir", stagingDir, "fsck", "--full"]);

    for (const prunedOid of [
      cp1,
      cp2,
      legacyCp,
      checkpointBlobOid,
      legacyBlobOid,
      stagedOnlyBlobOid,
    ]) {
      const probe = NodeChildProcess.spawnSync(
        "git",
        ["--git-dir", stagingDir, "cat-file", "-e", prunedOid],
        { encoding: "utf8" },
      );
      expect(probe.status).not.toBe(0);
    }

    // Source workspace `.git/` (including staged index, hooks, config, and checkpoints) must remain 100% untouched!
    expect(NodeFS.existsSync(hookFile)).toBe(true);
    expect(await NodeFSP.readFile(originalConfigPath, "utf8")).toBe(dirtyConfig);
    expect(runGit(repo, ["diff", "--cached", "--name-only"]).split("\n").toSorted()).toEqual([
      "notes.md",
      "staged-only.txt",
    ]);
    expect(
      runGit(repo, ["for-each-ref", "--format=%(refname)", "refs/t3/"]).split("\n").toSorted(),
    ).toEqual([
      "refs/t3/checkpoints/legacy-thread/turn/1",
      "refs/t3/checkpoints/legacy-thread/turn/2",
      "refs/t3/orchestration-v2/checkpoints/thread-a/turn-1",
      "refs/t3/orchestration-v2/checkpoints/thread-a/turn-2",
    ]);
    runGit(repo, ["cat-file", "-e", checkpointBlobOid]);
    runGit(repo, ["cat-file", "-e", legacyBlobOid]);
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

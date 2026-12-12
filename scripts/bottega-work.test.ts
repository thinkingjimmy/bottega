/**
 * [INPUT]: Temporary git repositories with a bare origin.
 * [OUTPUT]: Checks the sweep rule `plan`, the work-root resolution, the name check, and one real sweep end to end.
 * [POS]: Unit tests for the work-directory tool.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Wall-clock mtimes age the fixture git files.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

import {
  checkName,
  plan,
  workRoot,
  type Artifacts,
  type Branch,
  type Tree,
  type WorkState,
} from "./bottega-work.ts";

const HOUR = 60 * 60 * 1000;
const NOW = 1_000_000_000_000;
const ACTIVE = NOW - 1 * HOUR;
const IDLE = NOW - 24 * HOUR;

const tree = (overrides: Partial<Tree> & Pick<Tree, "path" | "branch">): Tree => ({
  main: false,
  current: false,
  dirty: false,
  lastActiveMs: IDLE,
  ...overrides,
});
const branch = (name: string, merged: boolean): Branch => ({ name, merged });
const artifacts = (name: string, branchName: string | null, lastActiveMs = IDLE): Artifacts => ({
  name,
  branch: branchName,
  lastActiveMs,
});

const state = (overrides: Partial<WorkState>): WorkState => ({
  trees: [],
  branches: [],
  artifacts: [],
  remoteBranches: [],
  nowMs: NOW,
  ...overrides,
});

const stepFor = (steps: ReadonlyArray<ReturnType<typeof plan>[number]>, target: string) =>
  steps.find((step) => step.target === target);

it("a merged, clean, idle worktree is removed and its branch is deleted", () => {
  const steps = plan(
    state({
      trees: [tree({ path: "/work/trees/old", branch: "chore/old" })],
      branches: [branch("chore/old", true)],
    }),
  );
  expect(steps).toEqual([
    { kind: "remove-tree", target: "/work/trees/old" },
    { kind: "delete-branch", target: "chore/old" },
  ]);
});

it("a merged worktree with uncommitted changes stays, and so does its branch", () => {
  const steps = plan(
    state({
      trees: [tree({ path: "/work/trees/dirty", branch: "chore/dirty", dirty: true })],
      branches: [branch("chore/dirty", true)],
    }),
  );
  expect(stepFor(steps, "/work/trees/dirty")).toMatchObject({ kind: "keep" });
  expect(stepFor(steps, "chore/dirty")).toMatchObject({ kind: "keep" });
});

it("a worktree made a few minutes ago from origin/main with no commit of its own stays", () => {
  const steps = plan(
    state({
      trees: [tree({ path: "/work/trees/fresh", branch: "chore/fresh", lastActiveMs: ACTIVE })],
      branches: [branch("chore/fresh", true)],
    }),
  );
  expect(stepFor(steps, "/work/trees/fresh")).toMatchObject({
    kind: "keep",
    reason: "used in the last 6 hours",
  });
});

it("a merged, clean, idle worktree that is the current one stays, and so does its branch", () => {
  const steps = plan(
    state({
      trees: [tree({ path: "/work/trees/here", branch: "chore/here", current: true })],
      branches: [branch("chore/here", true)],
    }),
  );
  expect(stepFor(steps, "/work/trees/here")).toMatchObject({
    kind: "keep",
    reason: "the worktree this command runs in",
  });
  expect(stepFor(steps, "chore/here")).toMatchObject({ kind: "keep" });
});

it("a worktree whose branch is not in origin/main stays", () => {
  const steps = plan(
    state({
      trees: [tree({ path: "/work/trees/open", branch: "chore/open" })],
      branches: [branch("chore/open", false)],
    }),
  );
  expect(stepFor(steps, "/work/trees/open")).toMatchObject({ kind: "keep" });
  expect(stepFor(steps, "chore/open")).toMatchObject({ kind: "keep" });
});

it("a detached worktree stays", () => {
  const steps = plan(state({ trees: [tree({ path: "/work/trees/detached", branch: null })] }));
  expect(stepFor(steps, "/work/trees/detached")).toMatchObject({
    kind: "keep",
    reason: "detached; a detached worktree is removed by hand",
  });
});

it("the main checkout and the branch checked out in it are never removed, also when that branch is merged", () => {
  const steps = plan(
    state({
      trees: [
        tree({ path: "/main", branch: "chore/editing", main: true, lastActiveMs: ACTIVE }),
        tree({ path: "/work/trees/old", branch: "chore/old" }),
      ],
      branches: [branch("chore/editing", true), branch("chore/old", true)],
    }),
  );
  expect(stepFor(steps, "/main")).toMatchObject({ kind: "keep" });
  expect(stepFor(steps, "chore/editing")).toMatchObject({ kind: "keep" });
  expect(stepFor(steps, "chore/old")).toMatchObject({ kind: "delete-branch" });
});

it("a merged local branch without a worktree is deleted; main is not; an unmerged one is not", () => {
  const steps = plan(
    state({
      branches: [branch("main", true), branch("chore/done", true), branch("chore/wip", false)],
    }),
  );
  expect(stepFor(steps, "chore/done")).toMatchObject({ kind: "delete-branch" });
  expect(stepFor(steps, "main")).toMatchObject({ kind: "keep" });
  expect(stepFor(steps, "chore/wip")).toMatchObject({ kind: "keep" });
});

it("artifacts follow their branch: deleted with it, kept while it is open, kept without one, kept when fresh", () => {
  const steps = plan(
    state({
      branches: [branch("chore/done", true), branch("chore/wip", false)],
      artifacts: [
        artifacts("done", "chore/done"),
        artifacts("wip", "chore/wip"),
        artifacts("notes", null),
        artifacts("forgotten", "chore/gone-everywhere"),
        artifacts("review", "chore/on-origin"),
        artifacts("fresh", "chore/gone-everywhere", ACTIVE),
      ],
      remoteBranches: ["chore/on-origin"],
    }),
  );
  expect(stepFor(steps, "artifacts/done")).toMatchObject({ kind: "remove-artifacts" });
  expect(stepFor(steps, "artifacts/wip")).toMatchObject({ kind: "keep" });
  expect(stepFor(steps, "artifacts/notes")).toMatchObject({
    kind: "keep",
    reason: "no branch recorded",
  });
  expect(stepFor(steps, "artifacts/forgotten")).toMatchObject({ kind: "remove-artifacts" });
  expect(stepFor(steps, "artifacts/review")).toMatchObject({
    kind: "keep",
    reason: "its branch is open on origin",
  });
  expect(stepFor(steps, "artifacts/fresh")).toMatchObject({
    kind: "keep",
    reason: "used in the last 6 hours",
  });
});

it("a merged, clean, idle worktree outside the work root is removed too", () => {
  const steps = plan(
    state({
      trees: [tree({ path: "/elsewhere/bottega-old-sibling", branch: "chore/old" })],
      branches: [branch("chore/old", true)],
    }),
  );
  expect(stepFor(steps, "/elsewhere/bottega-old-sibling")).toMatchObject({
    kind: "remove-tree",
  });
});

function scratchClone() {
  const root = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "work-")));
  const gitIn = (cwd: string, args: ReadonlyArray<string>) => {
    const result = NodeChildProcess.spawnSync("git", args, { cwd, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.trim()}`);
    return result.stdout;
  };
  const bare = NodePath.join(root, "origin.git");
  NodeFS.mkdirSync(bare);
  gitIn(bare, ["init", "-q", "--bare", "-b", "main"]);
  const seed = NodePath.join(root, "seed");
  NodeFS.mkdirSync(seed);
  gitIn(seed, ["init", "-q", "-b", "main"]);
  gitIn(seed, ["config", "user.email", "test@example.com"]);
  gitIn(seed, ["config", "user.name", "Test"]);
  NodeFS.writeFileSync(NodePath.join(seed, "one.txt"), "one");
  gitIn(seed, ["add", "one.txt"]);
  gitIn(seed, ["commit", "-q", "-m", "one"]);
  gitIn(seed, ["remote", "add", "origin", bare]);
  gitIn(seed, ["push", "-q", "origin", "main"]);
  const main = NodePath.join(root, "main");
  gitIn(root, ["clone", "-q", bare, main]);
  gitIn(main, ["config", "user.email", "test@example.com"]);
  gitIn(main, ["config", "user.name", "Test"]);
  const script = NodePath.join(root, "scripts", "bottega-work.ts");
  NodeFS.mkdirSync(NodePath.join(root, "scripts"), { recursive: true });
  const source = new URL(import.meta.url).pathname.replace(
    /bottega-work\.test\.ts$/,
    "bottega-work.ts",
  );
  NodeFS.copyFileSync(source, script);
  return { root, main, gitIn, script };
}

it("the work root is bottega-work beside the main checkout, also from inside a linked worktree", () => {
  const { root, main, gitIn } = scratchClone();
  gitIn(main, ["worktree", "add", NodePath.join(root, "linked"), "--detach"]);
  expect(workRoot(NodePath.join(root, "linked"))).toBe(NodePath.join(root, "bottega-work"));
  expect(workRoot(main)).toBe(NodePath.join(root, "bottega-work"));
});

it("a bad name is rejected", () => {
  expect(checkName("../x")).toBeDefined();
  expect(checkName("A b")).toBeDefined();
  expect(checkName("")).toBeDefined();
  expect(checkName("lane-1.x_y")).toBeUndefined();
});

it("a real sweep removes a merged idle worktree and keeps a dirty one", () => {
  const { root, main, gitIn, script } = scratchClone();
  const trees = NodePath.join(root, "bottega-work", "trees");
  NodeFS.mkdirSync(trees, { recursive: true });
  gitIn(main, ["branch", "chore/merged"]);
  gitIn(main, ["worktree", "add", NodePath.join(trees, "merged"), "chore/merged"]);
  gitIn(main, ["branch", "chore/dirty"]);
  gitIn(main, ["worktree", "add", NodePath.join(trees, "dirty"), "chore/dirty"]);
  NodeFS.writeFileSync(NodePath.join(trees, "dirty", "untracked.txt"), "scratch");
  // Age the git files of both worktrees beyond the idle time.
  const old = new Date(0);
  for (const name of ["merged", "dirty"]) {
    const gitDir = gitIn(NodePath.join(trees, name), ["rev-parse", "--absolute-git-dir"]).trim();
    for (const file of ["HEAD", "index", NodePath.join("logs", "HEAD")]) {
      const path = NodePath.join(gitDir, file);
      if (NodeFS.existsSync(path)) NodeFS.utimesSync(path, old, old);
    }
  }
  const sweep = NodeChildProcess.spawnSync("node", [script, "sweep"], {
    cwd: main,
    encoding: "utf8",
  });
  expect(sweep.status).toBe(0);
  expect(NodeFS.existsSync(NodePath.join(trees, "merged"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(trees, "dirty"))).toBe(true);
  const branches = gitIn(main, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
  expect(branches).not.toContain("chore/merged");
});

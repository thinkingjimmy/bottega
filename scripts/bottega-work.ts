#!/usr/bin/env node
/**
 * [INPUT]: Git (worktrees, branches, the refs of origin), the `bottega-work` directory beside the main checkout.
 * [OUTPUT]: The `tree`, `artifacts`, `runs`, `list` and `sweep` commands; the pure sweep rule `plan`.
 * [POS]: One place for agent work directories. Worktrees live in `bottega-work/trees`, captures and reports in `bottega-work/artifacts`, disposable copies in `bottega-work/runs`; `sweep` removes what merged work left behind.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date -- A one-shot maintainer tool; synchronous Node APIs keep it small.
//
//   node scripts/bottega-work.ts tree <name> [git worktree add arguments…]   sweep, then add a worktree in bottega-work/trees
//   node scripts/bottega-work.ts artifacts <name>                            make bottega-work/artifacts/<name>, print its path
//   node scripts/bottega-work.ts runs <name>                                 make bottega-work/runs/<name>, print its path
//   node scripts/bottega-work.ts list                                        every worktree, artifact, run and branch, with what the sweep would do
//   node scripts/bottega-work.ts sweep [--dry-run]                           remove the worktrees, artifacts and branches of merged work
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const IDLE_MS = 6 * 60 * 60 * 1000;
const NAME = /^[a-z0-9][a-z0-9._-]*$/;

export type Tree = {
  readonly path: string;
  readonly branch: string | null;
  readonly main: boolean;
  readonly current: boolean;
  readonly dirty: boolean;
  readonly lastActiveMs: number;
};
export type Branch = { readonly name: string; readonly merged: boolean };
export type Artifacts = {
  readonly name: string;
  readonly branch: string | null;
  readonly lastActiveMs: number;
};
export type WorkState = {
  readonly trees: ReadonlyArray<Tree>;
  readonly branches: ReadonlyArray<Branch>;
  readonly artifacts: ReadonlyArray<Artifacts>;
  readonly remoteBranches: ReadonlyArray<string>;
  readonly nowMs: number;
};
export type Step =
  | { readonly kind: "remove-tree" | "delete-branch" | "remove-artifacts"; readonly target: string }
  | { readonly kind: "keep"; readonly target: string; readonly reason: string };

const keep = (target: string, reason: string): Step => ({ kind: "keep", target, reason });

/** What one sweep would do, as one pure decision so it is tested without git. */
export function plan(state: WorkState): ReadonlyArray<Step> {
  const merged = new Map(state.branches.map((branch) => [branch.name, branch.merged]));
  const steps: Array<Step> = [];
  const treeSteps = new Map<string, Step>();
  for (const tree of state.trees) {
    let step: Step;
    if (tree.main) step = keep(tree.path, "the main checkout");
    else if (tree.current) step = keep(tree.path, "the worktree this command runs in");
    else if (tree.branch === null)
      step = keep(tree.path, "detached; a detached worktree is removed by hand");
    else if (tree.dirty) step = keep(tree.path, "uncommitted changes");
    else if (!merged.get(tree.branch)) step = keep(tree.path, "its branch is not in origin/main");
    else if (state.nowMs - tree.lastActiveMs < IDLE_MS)
      step = keep(tree.path, "used in the last 6 hours");
    else step = { kind: "remove-tree", target: tree.path };
    treeSteps.set(tree.path, step);
    steps.push(step);
  }
  const stayedBranches = new Set(
    state.trees.flatMap((tree) => {
      const step = treeSteps.get(tree.path);
      return tree.branch !== null && step?.kind === "keep" ? [tree.branch] : [];
    }),
  );
  const branchSteps = new Map<string, Step>();
  for (const branch of state.branches) {
    let step: Step;
    if (branch.name === "main") step = keep(branch.name, "the main branch");
    else if (stayedBranches.has(branch.name))
      step = keep(branch.name, "checked out in a worktree that stays");
    else if (!branch.merged) step = keep(branch.name, "not in origin/main");
    else step = { kind: "delete-branch", target: branch.name };
    branchSteps.set(branch.name, step);
    steps.push(step);
  }
  const localBranches = new Set(state.branches.map((branch) => branch.name));
  const remoteBranches = new Set(state.remoteBranches);
  for (const artifact of state.artifacts) {
    let step: Step;
    if (artifact.branch === null) step = keep(`artifacts/${artifact.name}`, "no branch recorded");
    else if (state.nowMs - artifact.lastActiveMs < IDLE_MS)
      step = keep(`artifacts/${artifact.name}`, "used in the last 6 hours");
    else if (localBranches.has(artifact.branch)) {
      const branchStep = branchSteps.get(artifact.branch);
      step =
        branchStep?.kind === "delete-branch"
          ? { kind: "remove-artifacts", target: `artifacts/${artifact.name}` }
          : keep(`artifacts/${artifact.name}`, "its branch stays");
    } else if (!remoteBranches.has(artifact.branch)) {
      step = { kind: "remove-artifacts", target: `artifacts/${artifact.name}` };
    } else step = keep(`artifacts/${artifact.name}`, "its branch is open on origin");
    steps.push(step);
  }
  return steps;
}

function git(cwd: string, args: ReadonlyArray<string>): string {
  const result = NodeChildProcess.spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
  if (result.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${result.stderr.trim() || result.stdout.trim()}`);
  return result.stdout;
}

function gitMaybe(cwd: string, args: ReadonlyArray<string>): string | undefined {
  const result = NodeChildProcess.spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
  return result.status === 0 ? result.stdout : undefined;
}

/** The main checkout is the first entry of `git worktree list`, from whatever worktree the question is asked. */
export function mainCheckout(cwd: string): string {
  const first = git(cwd, ["worktree", "list", "--porcelain"]).match(/^worktree (.+)$/m);
  if (!first?.[1]) throw new Error("git worktree list names no checkout.");
  return first[1];
}

/** `bottega-work` beside the main checkout. */
export function workRoot(cwd: string): string {
  return NodePath.join(NodePath.dirname(mainCheckout(cwd)), "bottega-work");
}

export function checkName(name: string): string | undefined {
  if (!NAME.test(name)) return `bad name ${JSON.stringify(name)}: use small letters, digits, . _ -`;
  return undefined;
}

const newestMtime = (paths: ReadonlyArray<string>): number => {
  let newest = 0;
  for (const path of paths) {
    try {
      const mtime = NodeFS.statSync(path).mtimeMs;
      if (mtime > newest) newest = mtime;
    } catch {
      // A git file that does not exist (no index yet, no logs) does not count.
    }
  }
  return newest;
};

export function readTrees(cwd: string): ReadonlyArray<Tree> {
  const porcelain = git(cwd, ["worktree", "list", "--porcelain"]);
  const trees: Array<Tree> = [];
  const cwdReal = NodeFS.realpathSync(cwd);
  let first = true;
  for (const block of porcelain.split("\n\n")) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (!path) continue;
    const main = first;
    first = false;
    if (!NodeFS.existsSync(path)) continue; // git worktree prune collects a gone directory.
    const branchRef = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    const gitDir = gitMaybe(path, ["rev-parse", "--absolute-git-dir"])?.trim();
    const lastActiveMs = gitDir
      ? newestMtime(
          ["HEAD", "index", NodePath.join("logs", "HEAD")].map((name) =>
            NodePath.join(gitDir, name),
          ),
        )
      : 0;
    // --no-optional-locks: refreshing the index may rewrite it, and that write would move the
    // index mtime and reset the idle clock of every tree on every sweep.
    const status = gitMaybe(path, ["--no-optional-locks", "status", "--porcelain"]);
    const treeReal = NodeFS.realpathSync(path);
    trees.push({
      path,
      branch: branchRef ?? null,
      main,
      current: cwdReal === treeReal || cwdReal.startsWith(treeReal + NodePath.sep),
      // A tree whose status cannot be read (broken .git file, permissions) is dirty: kept, not swept.
      dirty: status === undefined || status.trim() !== "",
      lastActiveMs,
    });
  }
  return trees;
}

export function readBranches(cwd: string): ReadonlyArray<Branch> {
  const names = git(cwd, ["for-each-ref", "--format=%(refname:short)", "refs/heads"])
    .split("\n")
    .filter((line) => line !== "");
  return names.map((name) => ({
    name,
    merged:
      NodeChildProcess.spawnSync("git", ["merge-base", "--is-ancestor", name, "origin/main"], {
        cwd,
      }).status === 0,
  }));
}

export function readRemoteBranches(cwd: string): ReadonlyArray<string> {
  return git(cwd, ["for-each-ref", "--format=%(refname:short)", "refs/remotes/origin"])
    .split("\n")
    .filter((line) => line.startsWith("origin/") && line !== "origin/HEAD")
    .map((line) => line.slice("origin/".length));
}

export function readArtifacts(root: string): ReadonlyArray<Artifacts> {
  const directory = NodePath.join(root, "artifacts");
  if (!NodeFS.existsSync(directory)) return [];
  return NodeFS.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const path = NodePath.join(directory, entry.name);
      const branchFile = NodePath.join(path, ".branch");
      const branch = NodeFS.existsSync(branchFile)
        ? NodeFS.readFileSync(branchFile, "utf8").trim() || null
        : null;
      return {
        name: entry.name,
        branch,
        lastActiveMs: newestMtime([
          path,
          ...NodeFS.readdirSync(path).map((child) => NodePath.join(path, child)),
        ]),
      };
    });
}

export function readState(cwd: string, root: string, nowMs: number): WorkState {
  return {
    trees: readTrees(cwd),
    branches: readBranches(cwd),
    artifacts: readArtifacts(root),
    remoteBranches: readRemoteBranches(cwd),
    nowMs,
  };
}

const showStep = (step: Step): string =>
  step.kind === "keep" ? `keep\t${step.target}\t${step.reason}` : `${step.kind}\t${step.target}`;

function executeStep(cwd: string, root: string, step: Step): string | undefined {
  if (step.kind === "keep") return undefined;
  try {
    if (step.kind === "remove-tree") {
      // No --force: git itself refuses a dirty tree, the second guard after the plan's dirty check.
      git(cwd, ["worktree", "remove", step.target]);
    } else if (step.kind === "delete-branch") {
      // -D, not -d: the plan already checked the tip is an ancestor of origin/main, while -d
      // compares with whatever the main checkout happens to have checked out.
      git(cwd, ["branch", "-D", step.target]);
    } else {
      const artifacts = NodePath.join(root, "artifacts");
      const name = step.target.slice("artifacts/".length);
      const target = NodePath.join(artifacts, name);
      if (
        !step.target.startsWith("artifacts/") ||
        !NAME.test(name) ||
        !target.startsWith(artifacts + NodePath.sep)
      )
        return `refusing to remove ${target}: outside ${artifacts}`;
      NodeFS.rmSync(target, { recursive: true, force: true });
    }
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** One sweep: fetch (best effort), plan, print, execute unless dry, prune. Returns the number of failed steps. */
export function sweep(cwd: string, root: string, dryRun: boolean): number {
  const fetch = NodeChildProcess.spawnSync("git", ["fetch", "origin", "--prune"], {
    cwd,
    encoding: "utf8",
  });
  if (fetch.status !== 0)
    console.error(`warning: git fetch origin --prune failed; sweeping with the refs at hand`);
  const steps = plan(readState(cwd, root, Date.now()));
  for (const step of steps) console.log(showStep(step));
  let failures = 0;
  if (!dryRun) {
    for (const step of steps) {
      const error = executeStep(cwd, root, step);
      if (error !== undefined) {
        failures += 1;
        console.error(`failed: ${step.kind} ${step.target}: ${error}`);
      }
    }
    gitMaybe(cwd, ["worktree", "prune"]);
  }
  return failures;
}

const runDir = (root: string, kind: "artifacts" | "runs", name: string): string =>
  NodePath.join(root, kind, name);

/** The valid name, or undefined once the problem is printed. */
function validName(name: string | undefined): string | undefined {
  if (name === undefined) return undefined;
  const problem = checkName(name);
  if (problem !== undefined) {
    console.error(problem);
    return undefined;
  }
  return name;
}

function main(command: string | undefined, args: ReadonlyArray<string>, cwd: string): boolean {
  const root = workRoot(cwd);
  if (command === "artifacts" || command === "runs") {
    const [name, ...rest] = args;
    const valid = validName(name);
    if (valid === undefined || rest.length > 0) return false;
    const directory = runDir(root, command, valid);
    NodeFS.mkdirSync(directory, { recursive: true });
    if (command === "artifacts") {
      const branch = gitMaybe(cwd, ["branch", "--show-current"])?.trim();
      if (branch !== undefined && branch !== "" && branch !== "main")
        NodeFS.writeFileSync(NodePath.join(directory, ".branch"), `${branch}\n`);
    }
    console.log(directory);
    return true;
  }
  if (command === "tree") {
    const [name, ...gitArgs] = args;
    const valid = validName(name);
    if (valid === undefined) return false;
    try {
      if (sweep(cwd, root, false) > 0)
        console.error("warning: the sweep had failures; making the worktree anyway");
    } catch (error) {
      console.error(
        `warning: the sweep failed (${error instanceof Error ? error.message : error}); making the worktree anyway`,
      );
    }
    const directory = NodePath.join(root, "trees", valid);
    const add = NodeChildProcess.spawnSync("git", ["worktree", "add", directory, ...gitArgs], {
      cwd,
      encoding: "utf8",
    });
    if (add.status !== 0) {
      console.error(add.stderr.trim() || add.stdout.trim());
      process.exitCode = 1;
      return true;
    }
    process.stdout.write(add.stdout);
    if (add.stderr.trim() !== "") console.error(add.stderr.trim());
    console.log(NodePath.resolve(directory));
    return true;
  }
  if (command === "sweep" || command === "list") {
    const dryRun = command === "sweep" && args.includes("--dry-run");
    if (
      (command === "sweep" && args.some((arg) => arg !== "--dry-run")) ||
      (command === "list" && args.length > 0)
    )
      return false;
    if (command === "sweep") {
      if (sweep(cwd, root, dryRun) > 0) process.exitCode = 1;
      return true;
    }
    for (const step of plan(readState(cwd, root, Date.now()))) console.log(showStep(step));
    const runsDirectory = NodePath.join(root, "runs");
    if (NodeFS.existsSync(runsDirectory))
      for (const entry of NodeFS.readdirSync(runsDirectory, { withFileTypes: true }))
        if (entry.isDirectory()) console.log(`keep\truns/${entry.name}\truns are never swept`);
    return true;
  }
  return false;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (!main(command, args, process.cwd())) {
      console.error(
        "Usage: node scripts/bottega-work.ts tree <name> [git worktree add arguments…] | artifacts <name> | runs <name> | list | sweep [--dry-run]",
      );
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

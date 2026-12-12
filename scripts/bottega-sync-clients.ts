#!/usr/bin/env node
/**
 * [INPUT]: Git (upstream history, the lane worktree), `bottega-sync.ts` for `classify`, `readCommits`, `upstreamValue` and `revision`, `bottega-sync-ledger.ts` for the ledger rules, UPSTREAM.md for the baseline, "Engine synced to" and the rows under "Not picked".
 * [OUTPUT]: The `list`, `triage` and `run` commands; the pure rules `surfaceOf`, `isRefused` and `isOwned`.
 * [POS]: Upstream sync tool for client-only commits. It sorts the ones still out and picks them into a lane worktree in rounds; `bottega-sync.ts` owns the engine side and the catalog steps, `bottega-sync-review.ts` the page for the owner.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date -- A one-shot maintainer tool; synchronous Node APIs keep it small.
//
//   node scripts/bottega-sync-clients.ts list [--to <rev>] [--surface web|mobile|desktop|cross]
//   node scripts/bottega-sync-clients.ts triage [--to <rev>] [--surface …]   sort them: auto, hand, review, settled
//   node scripts/bottega-sync-clients.ts run --worktree <path> [--to <rev>] [--surface …] [--rounds <n>] [--limit <n>] [--log <file>] [--take-unowned]
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { classify, readCommits, revision, upstreamValue, type Commit } from "./bottega-sync.ts";
import { ledgerCounts, readLedger, unionPicked, MECHANICAL } from "./bottega-sync-ledger.ts";

type Surface = "web" | "mobile" | "desktop" | "cross";

const CLIENT_PATH = /^apps\/(web|mobile|desktop)\//;
const CATALOG = /\/i18n\/translations\//;
const REFUSED = /observab|mobileTelemetry|posthog|relayTracing|expo-observe|^apps\/marketing\//;

/** Which client apps a commit changes; `cross` when it touches more than one. */
export function surfaceOf(files: ReadonlyArray<readonly [status: string, path: string]>): Surface {
  const surfaces = new Set(
    files.map(([, path]) => CLIENT_PATH.exec(path)?.[1]).filter((surface) => surface !== undefined),
  );
  return surfaces.size === 1 ? ([...surfaces][0] as Surface) : "cross";
}

/** A commit that reports to the maker or touches the marketing site is never picked. */
export function isRefused(files: ReadonlyArray<readonly [status: string, path: string]>): boolean {
  return files.some(([, path]) => REFUSED.test(path));
}

/** Bottega owns a file when an own commit changed it or it carries a `// bottega:` line. */
export function isOwned(path: string, ownedSet: ReadonlySet<string>, fileText: string): boolean {
  return ownedSet.has(path) || fileText.includes("bottega:");
}

const runProcess = (command: string, args: ReadonlyArray<string>, cwd: string) =>
  NodeChildProcess.spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 1 << 30 });

const gitIn = (cwd: string, args: ReadonlyArray<string>) => {
  const result = runProcess("git", args, cwd);
  if (result.status !== 0)
    throw new Error(`git ${args.join(" ")} failed in ${cwd}:\n${result.stderr}`);
  return result.stdout;
};

const lines = (text: string) => text.split("\n").filter(Boolean);
const short = (sha: string) => sha.slice(0, 10);

/** Commits named by a `(cherry picked from commit <40 hex>)` line in the worktree's own history. */
function pickedIn(cwd: string): ReadonlySet<string> {
  const messages = gitIn(cwd, ["log", "--format=%B", `${upstreamValue("Baseline commit")}..HEAD`]);
  const marks = messages.matchAll(/^\(cherry picked from commit ([0-9a-f]{40})\)$/gm);
  const history = new Set(Array.from(marks, (mark) => mark[1] ?? ""));
  return unionPicked(history, readLedger(cwd));
}

function clientCommits(to: string, picked: ReadonlySet<string>) {
  const commits = readCommits(upstreamValue("Baseline commit"), to).filter(
    (commit) => classify(commit).kind === "client" && !picked.has(commit.sha),
  );
  const refused = commits.filter((commit) => isRefused(commit.files));
  const rest = commits.filter((commit) => !isRefused(commit.files));
  return { rest, refused: refused.length };
}

function list(to: string, surface: Surface | undefined): void {
  const { rest, refused } = clientCommits(to, pickedIn(root));
  const shown = surface === undefined ? rest : rest.filter((c) => surfaceOf(c.files) === surface);
  for (const commit of shown)
    console.log(`${short(commit.sha)}  ${surfaceOf(commit.files).padEnd(8)}  ${commit.subject}`);
  console.log(
    `\n${shown.length} client-only commits not in Bottega (${refused} refused not listed).`,
  );
}

const WAITS = "Features that wait for a product decision";
const SETTLED_SECTIONS: ReadonlySet<string> = new Set([
  "Features that are refused",
  WAITS,
  "Does not apply to Bottega",
  "Parts left out",
]);

/** The section under "Not picked" whose table row starts with a commit's short id. */
function settledSections(): ReadonlyMap<string, string> {
  const text = NodeFS.readFileSync(NodePath.join(root, "UPSTREAM.md"), "utf8");
  const sections = new Map<string, string>();
  let notPicked = false;
  let heading = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) {
      notPicked = line.trim() === "## Not picked";
      heading = "";
    } else if (notPicked && line.startsWith("### ")) heading = line.slice(4).trim();
    else if (SETTLED_SECTIONS.has(heading) && line.startsWith("|")) {
      // Only the first cell names the row's own commits; later cells name what it waits for.
      for (const mark of (line.split("|")[1] ?? "").matchAll(/`([0-9a-f]{10})`/g)) {
        const id = mark[1] ?? "";
        if (!sections.has(id) || heading === WAITS) sections.set(id, heading);
      }
    }
  }
  return sections;
}

/** The files a pick of `sha` onto HEAD would leave in conflict. It reads only; nothing is checked out. */
function conflictsOf(sha: string): ReadonlyArray<string> {
  const trial = runProcess(
    "git",
    // Renames stay off, as in `pickOne`.
    [
      "merge-tree",
      "--write-tree",
      "--name-only",
      "-X",
      "no-renames",
      `--merge-base=${sha}^`,
      "HEAD",
      sha,
    ],
    root,
  );
  if (trial.status === 0) return [];
  if (trial.status !== 1) throw new Error(`git merge-tree failed for ${sha}:\n${trial.stderr}`);
  // After the tree id come the conflicted paths, then an empty line and the messages.
  const rows = trial.stdout.split("\n");
  const end = rows.indexOf("", 1);
  return rows.slice(1, end === -1 ? rows.length : end);
}

type Sort = "auto" | "hand" | "review" | "settled";

/**
 * Where each client commit that is still out goes: `review` to the owner (a `feat`, or a row that
 * waits for a decision), `settled` to nobody (UPSTREAM.md says why it is out), `auto` to a lane
 * (it applies, or conflicts only where `run` settles by itself), `hand` to a hand pass.
 * The trial is one commit against HEAD, so an `auto` commit can still need a commit before it.
 */
function triage(to: string, surface: Surface | undefined): void {
  const { rest, refused } = clientCommits(to, pickedIn(root));
  const shown = surface === undefined ? rest : rest.filter((c) => surfaceOf(c.files) === surface);
  const sections = settledSections();
  const counts: Record<Sort, number> = { auto: 0, hand: 0, review: 0, settled: 0 };
  for (const commit of shown) {
    const section = sections.get(short(commit.sha));
    let sort: Sort;
    let detail = section ?? "";
    if (section === WAITS || (section === undefined && /^feat\b/.test(commit.subject)))
      sort = "review";
    else if (section !== undefined) sort = "settled";
    else {
      const blocking = conflictsOf(commit.sha).filter(
        (path) => !CATALOG.test(path) && path !== "pnpm-lock.yaml" && !path.startsWith("docs/"),
      );
      sort = blocking.length === 0 ? "auto" : "hand";
      detail =
        blocking.slice(0, 3).join(", ") +
        (blocking.length > 3 ? ` and ${blocking.length - 3} more` : "");
    }
    counts[sort] += 1;
    console.log(
      `${short(commit.sha)}  ${sort.padEnd(7)}  ${surfaceOf(commit.files).padEnd(8)}  ${commit.subject}`,
    );
    if (detail) console.log(`${" ".repeat(12)}${detail}`);
  }
  console.log(
    `\n${shown.length} client-only commits not in Bottega: ${counts.auto} auto, ${counts.hand} hand, ${counts.review} review, ${counts.settled} settled (${refused} refused not listed).`,
  );
}

/** Files of Bottega's own commits since the baseline, mass and mechanical commits left out. */
function ownedFiles(cwd: string): ReadonlySet<string> {
  const baseline = upstreamValue("Baseline commit");
  // Two passes: the body is multi-line, so it cannot share a record with the name-status list.
  const messages = gitIn(cwd, [
    "log",
    "--no-merges",
    "--format=%x1e%H%x1f%s%x1f%B",
    `${baseline}..HEAD`,
  ]);
  const ownShas = new Set<string>();
  const mechanical = new Set<string>();
  for (const record of messages.split("\x1e").slice(1)) {
    const separator = record.indexOf("\x1f");
    if (separator === -1) continue;
    const sha = record.slice(0, separator);
    const rest = record.slice(separator + 1);
    const second = rest.indexOf("\x1f");
    const subject = rest.slice(0, second);
    const body = rest.slice(second + 1);
    if (/^\(cherry picked from commit [0-9a-f]{40}\)$/m.test(body)) continue;
    if (MECHANICAL.test(subject)) mechanical.add(sha);
    else ownShas.add(sha);
  }
  if (ownShas.size === 0) return new Set();
  const files = gitIn(cwd, [
    "-c",
    "core.quotePath=false",
    "log",
    "--no-merges",
    "--no-renames",
    "--name-status",
    "--format=%x1e%H",
    `${baseline}..HEAD`,
  ]);
  const owned = new Set<string>();
  for (const record of files.split("\x1e").slice(1)) {
    const rows = lines(record);
    const [sha = "", ...changes] = rows;
    if (!ownShas.has(sha) || mechanical.has(sha)) continue;
    if (changes.length > 60) continue;
    for (const change of changes) {
      const file = change.split("\t")[1] ?? "";
      if (file) owned.add(file);
    }
  }
  const ledger = readLedger(cwd);
  if (ledger) for (const path of ledgerCounts(ledger, 1).keys()) owned.add(path);
  return owned;
}

type Outcome = "clean" | "auto" | "theirs" | "conflict" | "hook";

function pickOne(
  cwd: string,
  commit: Commit,
  owned: ReadonlySet<string>,
  takeUnowned: boolean,
): readonly [outcome: Outcome, files: string] {
  // Rename detection stays off: following a rename once deleted a live file of ours.
  const attempt = runProcess("git", ["cherry-pick", "-x", "-Xno-renames", commit.sha], cwd);
  if (attempt.status === 0) return ["clean", ""];
  const inProgress =
    runProcess("git", ["rev-parse", "--verify", "--quiet", "CHERRY_PICK_HEAD"], cwd).status === 0;
  const unmerged = lines(runProcess("git", ["diff", "--name-only", "--diff-filter=U"], cwd).stdout);
  const abandon = (): void => {
    runProcess("git", ["cherry-pick", "--abort"], cwd);
    runProcess("git", ["reset", "--hard", "-q", "HEAD"], cwd);
  };
  if (!inProgress || unmerged.length === 0) {
    abandon();
    return ["hook", ""];
  }
  const ownedConflicted: string[] = [];
  let theirs = false;
  for (const path of unmerged) {
    if (CATALOG.test(path) || path === "pnpm-lock.yaml") {
      gitIn(cwd, ["checkout", "--ours", "--", path]);
      gitIn(cwd, ["add", "--", path]);
      continue;
    }
    if (path.startsWith("docs/")) {
      runProcess("git", ["rm", "-q", "-f", "--", path], cwd);
      continue;
    }
    const text = NodeFS.existsSync(NodePath.join(cwd, path))
      ? NodeFS.readFileSync(NodePath.join(cwd, path), "utf8")
      : "";
    if (!takeUnowned || isOwned(path, owned, text)) {
      ownedConflicted.push(path);
      continue;
    }
    if (runProcess("git", ["cat-file", "-e", `${commit.sha}:${path}`], cwd).status === 0) {
      gitIn(cwd, ["checkout", "--theirs", "--", path]);
      gitIn(cwd, ["add", "--", path]);
      theirs = true;
    } else if (runProcess("git", ["cat-file", "-e", `HEAD:${path}`], cwd).status === 0) {
      // The commit deletes or renames a file Bottega has: hand work, never automatic.
      ownedConflicted.push(path);
    } else runProcess("git", ["rm", "-q", "-f", "--", path], cwd);
  }
  if (ownedConflicted.length > 0) {
    abandon();
    return ["conflict", ownedConflicted.join(",")];
  }
  const continued = runProcess("git", ["-c", "core.editor=true", "cherry-pick", "--continue"], cwd);
  if (continued.status !== 0) {
    abandon();
    return ["hook", ""];
  }
  return [theirs ? "theirs" : "auto", ""];
}

function runLanes(
  worktree: string,
  to: string,
  surface: Surface | undefined,
  maxRounds: number,
  limit: number,
  logFile: string,
  takeUnowned: boolean,
): void {
  const cwd = NodePath.resolve(worktree);
  if (!NodeFS.existsSync(NodePath.join(cwd, ".git"))) throw new Error(`${cwd} is not a worktree`);
  const own = NodePath.resolve(import.meta.dirname, "..");
  if (cwd === own && worktree !== ".")
    throw new Error("the worktree is the script's own checkout; pass --worktree . to mean it");
  const dirty = gitIn(cwd, ["status", "--porcelain"]).trim();
  if (dirty) throw new Error(`${cwd} is not clean`);
  const owned = ownedFiles(cwd);
  NodeFS.mkdirSync(NodePath.dirname(logFile), { recursive: true });
  const totals: Record<Outcome, number> = { clean: 0, auto: 0, theirs: 0, conflict: 0, hook: 0 };
  for (let round = 1; round <= maxRounds; round += 1) {
    const picked = pickedIn(cwd);
    const { rest } = clientCommits(to, picked);
    const todo = (
      surface === undefined ? rest : rest.filter((commit) => surfaceOf(commit.files) === surface)
    ).slice(0, limit);
    if (todo.length === 0) {
      console.log(`round ${round}: nothing left to pick`);
      break;
    }
    const counts: Record<Outcome, number> = { clean: 0, auto: 0, theirs: 0, conflict: 0, hook: 0 };
    for (const commit of todo) {
      const [outcome, files] = pickOne(cwd, commit, owned, takeUnowned);
      counts[outcome] += 1;
      totals[outcome] += 1;
      NodeFS.appendFileSync(logFile, `${short(commit.sha)}\t${outcome}\t${round}\t${files}\n`);
      if (outcome === "conflict")
        console.log(`${short(commit.sha)}  conflict  ${files.slice(0, 120)}`);
    }
    const landed = counts.clean + counts.auto + counts.theirs;
    console.log(
      `round ${round}: ${landed} in (${counts.clean} clean, ${counts.auto} auto, ${counts.theirs} theirs), ${counts.conflict} conflict, ${counts.hook} hook.`,
    );
    if (landed === 0) break;
  }
  console.log(
    `total: ${totals.clean + totals.auto + totals.theirs} in (${totals.clean} clean, ${totals.auto} auto, ${totals.theirs} theirs), ${totals.conflict} conflict, ${totals.hook} hook. Log: ${logFile}`,
  );
}

const root = NodePath.resolve(import.meta.dirname, "..");

function main(command: string | undefined, args: ReadonlyArray<string>): boolean {
  const options = new Map<string, string>();
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--take-unowned") {
      options.set(arg, "yes");
    } else if (["--to", "--surface", "--rounds", "--limit", "--log", "--worktree"].includes(arg)) {
      options.set(arg, args[index + 1] ?? "");
      index += 1;
    } else rest.push(arg);
  }
  if (rest.length > 0 || [...options.values()].includes("")) return false;
  const surface = options.get("--surface") as Surface | undefined;
  if (surface !== undefined && !["web", "mobile", "desktop", "cross"].includes(surface))
    return false;
  const to = revision(options.get("--to") ?? upstreamValue("Engine synced to"));
  if (command === "list") {
    list(to, surface);
    return true;
  }
  if (command === "triage") {
    triage(to, surface);
    return true;
  }
  if (command === "run") {
    const worktree = options.get("--worktree");
    if (worktree === undefined) return false;
    const rounds = Number(options.get("--rounds") ?? 5);
    const limit = Number(options.get("--limit") ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isInteger(rounds) || rounds < 1 || !Number.isInteger(limit) || limit < 1)
      return false;
    const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
    const logFile = NodePath.resolve(
      options.get("--log") ?? NodePath.join(root, ".bottega/sync", `clients-${stamp}.tsv`),
    );
    runLanes(worktree, to, surface, rounds, limit, logFile, options.has("--take-unowned"));
    return true;
  }
  return false;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (!main(command, args)) {
      console.error(
        "Usage: node scripts/bottega-sync-clients.ts list [--to <rev>] [--surface web|mobile|desktop|cross] | triage [--to <rev>] [--surface …] | run --worktree <path> [--to <rev>] [--surface …] [--rounds <n>] [--limit <n>] [--log <file>] [--take-unowned]",
      );
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

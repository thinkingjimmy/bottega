#!/usr/bin/env node
/**
 * [INPUT]: Git (upstream history and the state of a pick), UPSTREAM.md for the baseline and "Engine synced to", `bottega-rebrand.ts` for `resolve` and the rename rules.
 * [OUTPUT]: The `status`, `list`, `pick`, `catalog`, `catalogs`, `surface` and `ledger` commands; the pure rules `classify`, `missingMigration`, `surface`, and `catalogAdditions`.
 * [POS]: Upstream sync tool. It chooses the upstream commits of a sync and picks them one by one; `bottega-rebrand.ts` gives them the Bottega names.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date -- A one-shot maintainer tool; synchronous Node APIs keep it small.
//
//   node scripts/bottega-sync.ts status [--to <rev>]                count what is in Bottega and what is not
//   node scripts/bottega-sync.ts list [--from <rev>] [--to <rev>]   show the commits of the next sync
//   node scripts/bottega-sync.ts pick [--from <rev>] [--to <rev>] [--feats] [--limit <n>] [--log <file>]
//   node scripts/bottega-sync.ts catalog <upstream-sha>…            add the catalog entries that a pick lost
//   node scripts/bottega-sync.ts surface [--to <rev>]               measure own edits in inherited files that upstream also changes
//   node scripts/bottega-sync.ts catalogs <rev>                       fail when a catalog lost translations since <rev>
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { rebrandText } from "./bottega-rebrand.ts";
import { sortCatalogs } from "./i18n-catalog.ts";
import {
  ledgerCounts,
  ledgerFile,
  ownPathCounts,
  readLedger,
  unionPicked,
} from "./bottega-sync-ledger.ts";

export interface Commit {
  readonly sha: string;
  readonly subject: string;
  readonly files: ReadonlyArray<readonly [status: string, path: string]>;
}
type Kind = "pick" | "feat" | "not-followed" | "client" | "other";
type Catalog = Record<string, unknown>;

const ENGINE = /^(apps\/server|packages|infra)\//;
const CLIENT = /^apps\/(web|mobile|desktop)\//;
const PRODUCT = /^(apps|packages|infra)\//;
const MIGRATIONS = "apps/server/src/persistence/Migrations";
const MIGRATION_FILE = /^(\d{3})_[^/.]+\.ts$/;
const CATALOG = /\/i18n\/translations\/[^/]+\.json$/;

// The features that UPSTREAM.md lists under "Features that are not followed". A directory matches as
// a path prefix and a name matches inside the file name, so `.github/workflows/` matches neither.
const NOT_FOLLOWED_DIRECTORIES = [
  "packages/source-control-tanstack-source/",
  // Reporting to the maker: docs/bottega/privacy.md.
  "apps/server/src/telemetry/",
  "infra/relay/src/mobileTelemetry/",
];
const NOT_FOLLOWED_FILE_NAMES = [
  "TanStackSource",
  "tanstack-source",
  "relayTracing",
  "traceRelayRequest",
  "telemetryId",
];
const isNotFollowed = (path: string) =>
  NOT_FOLLOWED_DIRECTORIES.some((directory) => path.startsWith(directory)) ||
  NOT_FOLLOWED_FILE_NAMES.some((name) => NodePath.posix.basename(path).includes(name));

export function classify({ subject, files }: Commit): {
  readonly kind: Kind;
  readonly migrations: ReadonlyArray<number>;
} {
  const paths = files.map(([, path]) => path);
  if (!paths.some((path) => ENGINE.test(path)))
    return { kind: paths.some((path) => CLIENT.test(path)) ? "client" : "other", migrations: [] };
  const migrations = files.flatMap(([status, path]) => {
    const number = MIGRATION_FILE.exec(NodePath.posix.relative(MIGRATIONS, path))?.[1];
    return status === "A" && number ? [Number(number)] : [];
  });
  const product = files.filter(([, path]) => PRODUCT.test(path));
  // A file that a pick adds to a refused feature arrives with no conflict, so that commit is refused
  // too. A commit that only changes such files next to other engine code is picked.
  const notFollowed =
    product.every(([, path]) => isNotFollowed(path)) ||
    product.some(([status, path]) => status === "A" && isNotFollowed(path));
  return {
    kind: notFollowed ? "not-followed" : /^feat\b/.test(subject) ? "feat" : "pick",
    migrations: [...new Set(migrations)].toSorted((left, right) => left - right),
  };
}

// The server refuses to start when a lower migration number is missing (UPSTREAM.md). Returns the
// first number that Bottega must have before the commit that adds `numbers` can follow.
export function missingMigration(
  numbers: ReadonlyArray<number>,
  highest: number,
  notFollowed: ReadonlySet<number>,
): number | undefined {
  for (let number = highest + 1; number < Math.max(...numbers); number += 1)
    if (!numbers.includes(number) && !notFollowed.has(number)) return number;
  return undefined;
}

// A translation can join the product name to the next word ("T3-Home") or end a sentence with it
// ("equipo de T3."), which the rename rules leave alone.
const catalogText = (text: string, path: string) =>
  rebrandText(text, path)
    .replace(/\bT3-(?!Code)(?=\p{L})/gu, "Bottega-")
    .replace(/(?<![\w@/.-])T3(?=\.(?:\s|"))/gu, "Bottega");

// The entries that an upstream commit added to a catalog and that the fork's catalog lacks.
export function catalogAdditions(
  before: Catalog,
  after: Catalog,
  fork: Catalog,
  path: string,
): Catalog {
  return Object.fromEntries(
    Object.entries(after)
      .filter(([key]) => !Object.hasOwn(before, key) && !Object.hasOwn(fork, key))
      .map(([key, value]) => [key, JSON.parse(catalogText(JSON.stringify(value), path))]),
  );
}

const root = NodePath.resolve(import.meta.dirname, "..");
const run = (command: string, args: ReadonlyArray<string>, input?: string) =>
  NodeChildProcess.spawnSync(command, args, {
    cwd: root,
    input,
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
const git = (args: ReadonlyArray<string>) => {
  const result = run("git", args);
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed:\n${result.stderr}`);
  return result.stdout;
};
const lines = (text: string) => text.split("\n").filter(Boolean);
const short = (sha: string) => sha.slice(0, 10);
const label = ({ kind, migrations }: ReturnType<typeof classify>) =>
  migrations.length > 0 ? `migration ${migrations.join("+")} (${kind})` : kind;

export function upstreamValue(name: string): string {
  const text = NodeFS.readFileSync(NodePath.join(root, "UPSTREAM.md"), "utf8");
  const sha = new RegExp(`${name}\\s*\\|\\s*\`([0-9a-f]{40})\``).exec(text)?.[1];
  if (!sha) throw new Error(`UPSTREAM.md does not name "${name}".`);
  return sha;
}

export function revision(name: string): string {
  const result = run("git", ["rev-parse", "--verify", "--quiet", `${name}^{commit}`]);
  if (result.status !== 0)
    throw new Error(`Git does not know ${name}. Run \`git fetch upstream\` first.`);
  return result.stdout.trim();
}

// A commit is in Bottega when a commit after the baseline names it, as `git cherry-pick -x` writes it.
export function pickedCommits(): ReadonlySet<string> {
  const messages = git(["log", "--format=%B", `${upstreamValue("Baseline commit")}..HEAD`]);
  const marks = messages.matchAll(/^\(cherry picked from commit ([0-9a-f]{40})\)$/gm);
  const history = new Set(Array.from(marks, (mark) => mark[1] ?? ""));
  return unionPicked(history, readLedger(root));
}

export function readCommits(from: string, to: string): ReadonlyArray<Commit> {
  const log = git([
    "-c",
    "core.quotePath=false",
    "log",
    "--no-merges",
    "--reverse",
    "--no-renames",
    "--name-status",
    "--format=%x1e%H%x1f%s",
    `${from}..${to}`,
  ]);
  return log
    .split("\x1e")
    .slice(1)
    .map((record) => {
      const [head = "", ...changes] = lines(record);
      const [sha = "", subject = ""] = head.split("\x1f");
      const files = changes.map((change) => {
        const [status = "", path = ""] = change.split("\t");
        return [status, path] as const;
      });
      return { sha, subject, files };
    });
}

function countKinds(commits: ReadonlyArray<Commit>) {
  const counts: Record<Kind, number> = {
    pick: 0,
    feat: 0,
    "not-followed": 0,
    client: 0,
    other: 0,
  };
  for (const commit of commits) counts[classify(commit).kind] += 1;
  return counts;
}

const toolSettled = (path: string) =>
  CATALOG.test(path) ||
  path === "pnpm-lock.yaml" ||
  NodePath.posix.basename(path) === "agentContextBudget.json" ||
  path.endsWith(".graphql.ts");

const countFileTouches = (commits: ReadonlyArray<Commit>, keep: (path: string) => boolean) => {
  const counts = new Map<string, number>();
  for (const commit of commits)
    for (const path of new Set(commit.files.map(([, file]) => file).filter(keep)))
      counts.set(path, (counts.get(path) ?? 0) + 1);
  return counts;
};

const areaOf = (path: string) => {
  const parts = path.split("/");
  if (parts.length === 1) return "(root)";
  if (["apps", "packages", "infra"].includes(parts[0] ?? "") && parts.length > 1)
    return `${parts[0]}/${parts[1]}`;
  return `${parts[0]}/`;
};

// The conflict surface after a sync: Bottega's own edits in files that upstream still owns, and the
// unpicked engine commits that also touch those files. Mass commits are mechanical snapshots and are
// left out by the caller's count as well as here.
export function surface(
  own: ReadonlyArray<Commit>,
  upstream: ReadonlyArray<Commit>,
  inherited: ReadonlySet<string>,
  extraOwnCounts?: ReadonlyMap<string, number>,
): {
  readonly ownFiles: number;
  readonly sharedFiles: number;
  readonly upstreamCommits: number;
  readonly byArea: ReadonlyArray<readonly [area: string, files: number]>;
  readonly hottest: ReadonlyArray<readonly [path: string, own: number, upstream: number]>;
} {
  const keep = (path: string) => inherited.has(path) && !toolSettled(path);
  const ownRest = own.filter((commit) => commit.files.length <= 60);
  const ownCounts = countFileTouches(ownRest, keep);
  if (extraOwnCounts)
    for (const [path, count] of extraOwnCounts)
      if (keep(path)) ownCounts.set(path, (ownCounts.get(path) ?? 0) + count);
  const engine = upstream.filter((commit) => {
    const kind = classify(commit).kind;
    return kind === "pick" || kind === "feat";
  });
  const upstreamCounts = countFileTouches(engine, keep);
  const shared = [...ownCounts.keys()].filter((path) => upstreamCounts.has(path));
  const sharedSet = new Set(shared);
  const upstreamCommits = engine.filter((commit) =>
    commit.files.some(([, path]) => sharedSet.has(path)),
  ).length;
  const areas = new Map<string, number>();
  for (const path of shared) {
    const area = areaOf(path);
    areas.set(area, (areas.get(area) ?? 0) + 1);
  }
  const byArea = [...areas.entries()].toSorted(
    (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
  );
  const hottest = shared
    .map((path) => [path, ownCounts.get(path) ?? 0, upstreamCounts.get(path) ?? 0] as const)
    .toSorted(
      (left, right) =>
        right[1] * right[2] - left[1] * left[2] ||
        right[1] - left[1] ||
        right[2] - left[2] ||
        left[0].localeCompare(right[0]),
    )
    .slice(0, 15);
  return {
    ownFiles: ownCounts.size,
    sharedFiles: shared.length,
    upstreamCommits,
    byArea,
    hottest,
  };
}

function status(to: string) {
  const baseline = upstreamValue("Baseline commit");
  const picked = pickedCommits();
  const commits = readCommits(baseline, to);
  const rest = commits.filter((commit) => !picked.has(commit.sha));
  const counts = countKinds(rest);
  const engine = counts.pick + counts.feat + counts["not-followed"];
  console.log(`Upstream ${short(baseline)}..${short(to)}: ${commits.length} commits.`);
  console.log(`In Bottega: ${commits.length - rest.length}.`);
  console.log(
    `Not in Bottega: ${rest.length} (${engine} engine, ${counts.client} client, ${counts.other} other).`,
  );
}

function list(from: string, to: string) {
  const picked = pickedCommits();
  const rest = readCommits(from, to).filter((commit) => !picked.has(commit.sha));
  for (const commit of rest) {
    const group = classify(commit);
    if (group.kind === "client" || group.kind === "other") continue;
    console.log(`${short(commit.sha)}  ${label(group).padEnd(28)}  ${commit.subject}`);
  }
  const counts = countKinds(rest);
  console.log(
    `\n${short(from)}..${short(to)}: ${counts.pick} pick, ${counts.feat} feat, ${counts["not-followed"]} not-followed.`,
  );
  console.log(`Not listed: ${counts.client} client, ${counts.other} other.`);
}

function ownCommitsWithoutPicks(): ReadonlyArray<Commit> {
  const baseline = upstreamValue("Baseline commit");
  const commits = readCommits(baseline, "HEAD");
  const messages = git(["log", "--no-merges", "--format=%x1e%H%x1f%B", `${baseline}..HEAD`]);
  const own = new Set<string>();
  for (const record of messages.split("\x1e").slice(1)) {
    const separator = record.indexOf("\x1f");
    if (separator === -1) continue;
    const body = record.slice(separator + 1);
    if (!/^\(cherry picked from commit [0-9a-f]{40}\)$/m.test(body))
      own.add(record.slice(0, separator));
  }
  return commits.filter((commit) => own.has(commit.sha));
}

// The ledger carries what a repository without this history cannot read from `git log`: the
// picked upstream shas and, per path, how many own commits changed it. It is written when the
// public repository is made; in this repository the history is present and the file is absent.
function writeLedger() {
  const through = git(["rev-parse", "HEAD"]).trim();
  const counts = ownPathCounts(ownCommitsWithoutPicks());
  const own = Object.fromEntries(
    [...counts.entries()].toSorted(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
  const ledger = {
    through,
    picked: [...pickedCommits()].toSorted(),
    own,
  };
  const file = ledgerFile(root);
  NodeFS.writeFileSync(file, JSON.stringify(ledger, null, 2) + "\n");
  console.log(
    `Wrote ${NodePath.relative(root, file)}: through ${short(through)}, ${ledger.picked.length} picked, ${Object.keys(own).length} owned paths.`,
  );
}

function showSurface(to: string) {
  const own = ownCommitsWithoutPicks();
  const mass = own.filter((commit) => commit.files.length > 60).length;
  const inherited = new Set(
    lines(git(["-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", to])),
  );
  const picked = pickedCommits();
  const upstream = readCommits(upstreamValue("Engine synced to"), to).filter(
    (commit) => !picked.has(commit.sha),
  );
  const engine = upstream.filter((commit) => {
    const kind = classify(commit).kind;
    return kind === "pick" || kind === "feat";
  }).length;
  const ledger = readLedger(root);
  const measured = surface(own, upstream, inherited, ledger ? ledgerCounts(ledger, 0) : undefined);
  console.log(`Own commits: ${own.length} (${mass} mass commits over 60 files are left out).`);
  console.log(`Inherited files that own commits changed: ${measured.ownFiles}.`);
  console.log(`Of these, unpicked engine commits also change: ${measured.sharedFiles}.`);
  console.log(
    `Unpicked engine commits that change such a file: ${measured.upstreamCommits} of ${engine}.`,
  );
  console.log("\nBy area:");
  for (const [area, files] of measured.byArea) console.log(`  ${files}  ${area}`);
  console.log("Hottest files (own changes / upstream changes):");
  for (const [path, ownChanges, upstreamChanges] of measured.hottest)
    console.log(`  ${path}  (${ownChanges} / ${upstreamChanges})`);
}

const pickInProgress = () =>
  run("git", ["rev-parse", "--verify", "--quiet", "CHERRY_PICK_HEAD"]).status === 0;

function highestMigration(): number {
  const numbers = NodeFS.readdirSync(NodePath.join(root, MIGRATIONS)).map((name) =>
    Number(MIGRATION_FILE.exec(name)?.[1] ?? 0),
  );
  return Math.max(0, ...numbers);
}

// One round of the sync loop. It ends with the pick committed, skipped, or aborted.
function pickOne(sha: string): readonly [outcome: string, detail: string] {
  const picked = run("git", ["cherry-pick", "-x", sha]);
  if (picked.status === 0) return ["clean", ""];
  if (!pickInProgress()) throw new Error(`git cherry-pick ${sha} did not start:\n${picked.stderr}`);
  try {
    const resolved = run(process.execPath, ["scripts/bottega-rebrand.ts", "resolve"]);
    const unmerged = lines(git(["diff", "--name-only", "--diff-filter=U"]));
    if (unmerged.length > 0) return ["open", unmerged.join(",")];
    if (run("git", ["diff", "--cached", "--quiet"]).status === 0) {
      git(["cherry-pick", "--skip"]);
      return ["empty", ""];
    }
    // Git wrote this message when the pick stopped. Its notes on the conflict follow the `-x` line.
    const message = NodeFS.readFileSync(
      NodePath.resolve(root, git(["rev-parse", "--git-path", "MERGE_MSG"]).trim()),
      "utf8",
    );
    const mark = `(cherry picked from commit ${sha})`;
    if (!message.includes(mark)) throw new Error(`Git wrote no message for the pick of ${sha}.`);
    // Git takes the author and the date from the commit that is picked.
    const commit = run(
      "git",
      ["commit", "--quiet", "-F", "-"],
      `${message.slice(0, message.lastIndexOf(mark))}${mark}\n`,
    );
    if (commit.status !== 0)
      return ["hook-failed", lines(`${commit.stdout}\n${commit.stderr}`).at(-1) ?? ""];
    const settled = lines(resolved.stdout).filter((line) => !line.startsWith(" "));
    return ["auto", settled.map((line) => line.replace(/\s+/g, " ")).join("; ")];
  } finally {
    if (pickInProgress()) git(["cherry-pick", "--abort"]);
  }
}

function pick(from: string, to: string, feats: boolean, limit: number, logFile: string) {
  if (pickInProgress())
    throw new Error("A pick is in progress. End it with `git cherry-pick --abort`.");
  if (git(["status", "--porcelain"]) !== "")
    throw new Error("The working tree is not clean. Commit or remove the changes first.");
  NodeFS.mkdirSync(NodePath.dirname(logFile), { recursive: true });
  const log = new Map<string, readonly [outcome: string, detail: string]>();
  if (NodeFS.existsSync(logFile))
    for (const row of lines(NodeFS.readFileSync(logFile, "utf8"))) {
      const [sha = "", outcome = "", detail = ""] = row.split("\t");
      log.set(sha, [outcome, detail]);
    }
  const record = (sha: string, outcome: string, detail: string) => {
    log.set(sha, [outcome, detail]);
    NodeFS.appendFileSync(logFile, `${sha}\t${outcome}\t${detail.replace(/\s+/g, " ")}\n`);
  };
  // The first row keeps the commit before the sync: the steps after a rerun need the same one.
  const started = [...log].find(([, [outcome]]) => outcome === "start")?.[0];
  const start = started ?? git(["rev-parse", "HEAD"]).trim();
  if (!started) record(start, "start", `${from}..${to}`);

  const picked = pickedCommits();
  const commits = readCommits(from, to);
  const subjects = new Map(commits.map((commit) => [commit.sha, commit.subject]));
  const notFollowedMigrations = new Set(
    commits
      .map(classify)
      .flatMap(({ kind, migrations }) => (kind === "not-followed" ? migrations : [])),
  );
  let handled = 0;
  let skipped = 0;
  let featsLeft = 0;
  for (const commit of commits) {
    if (handled >= limit) break;
    if (log.has(commit.sha)) {
      handled += 1;
      skipped += 1;
      continue;
    }
    const { kind, migrations } = classify(commit);
    if (picked.has(commit.sha) || (kind !== "pick" && kind !== "feat")) continue;
    const missing = missingMigration(migrations, highestMigration(), notFollowedMigrations);
    if (missing === undefined && kind === "feat" && !feats) {
      featsLeft += 1;
      continue;
    }
    handled += 1;
    const [outcome, detail] =
      missing === undefined
        ? pickOne(commit.sha)
        : ["held-migration", `migration ${migrations.join("+")} waits for ${missing}`];
    record(commit.sha, outcome, detail);
    console.log(`${outcome.padEnd(14)}  ${short(commit.sha)}  ${commit.subject}`);
  }

  const results = [...log].filter(([, [outcome]]) => outcome !== "start");
  const count = (outcome: string) => results.filter(([, [name]]) => name === outcome).length;
  const outcomes = ["clean", "auto", "empty", "open", "hook-failed", "held-migration"];
  console.log(`\n${outcomes.map((outcome) => `${count(outcome)} ${outcome}`).join(", ")}.`);
  if (skipped > 0) console.log(`${skipped} of them were in the log before this run.`);
  if (handled >= limit) console.log(`Stopped at --limit ${limit}.`);
  if (featsLeft > 0) console.log(`${featsLeft} feat commits were not tried. Use --feats.`);
  console.log(`Log: ${logFile}`);
  for (const [sha, [outcome, detail]] of results) {
    if (outcome !== "open" && outcome !== "hook-failed" && outcome !== "held-migration") continue;
    console.log(`\n${outcome}  ${short(sha)}  ${subjects.get(sha) ?? ""}`);
    for (const part of outcome === "open" ? detail.split(",") : [detail])
      console.log(`    ${part}`);
  }
  console.log(`\nNext steps (${short(start)} is the commit before this sync):`);
  console.log("  1. Settle each open commit by hand: git cherry-pick -x <sha>");
  console.log(`  2. node scripts/bottega-rebrand.ts apply ${short(start)}`);
  console.log("  3. pnpm install");
  console.log("  4. Measure apps/server/src/provider/agentContextBudget.json again.");
  console.log(
    `  5. pnpm run check:changed ${short(start)}   (a large sync: CHECK_CHANGED_TIMEOUT=3000)`,
  );
  console.log("  6. pnpm run i18n:check   (lost entries: bottega-sync.ts catalog <sha>…)");
  console.log("  7. Run the end-to-end tests of the areas that the picks touch.");
  console.log('  8. Update "Engine synced to" and "Not picked" in UPSTREAM.md.');
}

function catalog(shas: ReadonlyArray<string>) {
  const blob = (commit: string, path: string): Catalog => {
    const result = run("git", ["cat-file", "blob", `${commit}:${path}`]);
    return result.status === 0 ? JSON.parse(result.stdout) : {};
  };
  for (const sha of shas.map(revision)) {
    const changed = git(["diff-tree", "--no-commit-id", "--name-only", "--no-renames", "-r", sha]);
    let keys = 0;
    let files = 0;
    for (const path of lines(changed).filter((name) => CATALOG.test(name))) {
      const file = NodePath.join(root, path);
      if (!NodeFS.existsSync(file)) continue;
      const text = NodeFS.readFileSync(file, "utf8");
      const fork: Catalog = JSON.parse(text);
      const upstream = blob(sha, path);
      const added = catalogAdditions(blob(`${sha}^`, path), upstream, fork, path);
      if (Object.keys(added).length === 0) continue;
      keys += Object.keys(added).length;
      files += 1;
      // The entries are appended at the end of the text and `sortCatalogs` then sorts the catalog by
      // entry, so the lines that the formatter wrote do not change.
      const entries = JSON.stringify(added, null, 2).slice(2, -2);
      const body = text.trimEnd().slice(0, -1).trimEnd();
      NodeFS.writeFileSync(file, `${body}${body.endsWith("{") ? "" : ","}\n${entries}\n}\n`);
    }
    console.log(`${short(sha)}: added ${keys} keys in ${files} catalogs.`);
  }
  rekeyCatalogs();
  sortCatalogs(root);
}

// A key is the hash of the English text, so an entry whose text got a Bottega name sits under a
// key that the source no longer makes. `i18n:check` names both keys; the entry moves to the new one.
function rekeyCatalogs() {
  const check = run(process.execPath, ["scripts/i18n-check.ts"]);
  const report = `${check.stdout}\n${check.stderr}`;
  const entries = (pattern: RegExp) =>
    lines(report).flatMap((line) => {
      const match = pattern.exec(line);
      return match ? [{ app: match[1] ?? "", key: match[2] ?? "", text: match[3] ?? "" }] : [];
    });
  const stale = entries(/^(apps\/\w+): (\w+) (.+) in en\.json is stale$/);
  let moved = 0;
  for (const wanted of entries(/^(apps\/\w+): (\w+) (.+) is missing from en\.json$/)) {
    const old = stale.find(({ app, text }) => app === wanted.app && text === wanted.text);
    if (!old) continue;
    const config = JSON.parse(
      NodeFS.readFileSync(NodePath.join(root, wanted.app, "gt.config.json"), "utf8"),
    );
    const dir = NodePath.join(root, wanted.app, NodePath.dirname(config.files.gt.output));
    for (const name of NodeFS.readdirSync(dir).filter((file) => file.endsWith(".json"))) {
      const file = NodePath.join(dir, name);
      const text = NodeFS.readFileSync(file, "utf8");
      NodeFS.writeFileSync(file, text.replace(`"${old.key}":`, `"${wanted.key}":`));
    }
    moved += 1;
  }
  if (moved > 0) console.log(`moved ${moved} entries to the key of their Bottega text.`);
}

// Read-only guard: a parse-merge or a regeneration must not empty a catalog. Compares every
// translation catalog at <rev> with the working tree and exits 1 when a translated entry now
// equals the English text, or a translated key is gone while en.json still has it.
function catalogs(rev: string): number {
  const at = (commit: string, path: string): Catalog | null => {
    const result = run("git", ["cat-file", "blob", `${commit}:${path}`]);
    return result.status === 0 ? JSON.parse(result.stdout) : null;
  };
  const tree = (path: string): Catalog | null =>
    NodeFS.existsSync(NodePath.join(root, path))
      ? JSON.parse(NodeFS.readFileSync(NodePath.join(root, path), "utf8"))
      : null;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const isCatalog = /^apps\/[^/]+\/src\/i18n\/translations\/[^/]+\.json$/;
  const paths = new Set([
    ...lines(git(["ls-tree", "-r", "--name-only", rev])).filter((name) => isCatalog.test(name)),
    ...lines(git(["ls-files"])).filter((name) => isCatalog.test(name)),
  ]);
  let failures = 0;
  for (const app of [...new Set([...paths].map((name) => name.split("/")[1] ?? ""))].sort()) {
    const dir = `apps/${app}/src/i18n/translations`;
    const enBefore = at(rev, `${dir}/en.json`) ?? {};
    const enNow = tree(`${dir}/en.json`) ?? {};
    for (const path of [...paths]
      .filter((name) => name.startsWith(`${dir}/`) && !name.endsWith("/en.json"))
      .sort()) {
      const before = at(rev, path);
      const now = tree(path);
      const label = path.replace(`${dir}/`, `${app}/`);
      if (!before || !now) {
        console.log(`${label}: ${before ? "gone" : "new"}, keys ${Object.keys(now ?? {}).length}`);
        continue;
      }
      let lost = 0;
      let dropped = 0;
      let untranslated = 0;
      for (const [key, value] of Object.entries(before)) {
        if (same(value, enBefore[key])) continue;
        if (!(key in now)) {
          if (key in enNow) dropped += 1;
          continue;
        }
        if (same(now[key], enNow[key])) lost += 1;
      }
      for (const [key, value] of Object.entries(now)) {
        if (same(value, enNow[key])) untranslated += 1;
      }
      if (lost + dropped > 0) failures += 1;
      const flag = lost + dropped > 0 ? "  <-- LOSS" : "";
      console.log(
        `${label}: keys ${Object.keys(before).length} -> ${Object.keys(now).length}, equal to English now ${untranslated}, translations lost ${lost}, translated keys dropped while English keeps them ${dropped}${flag}`,
      );
    }
  }
  return failures;
}

function main(command: string | undefined, args: ReadonlyArray<string>): boolean {
  const options = new Map<string, string>();
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--feats") options.set(arg, "yes");
    else if (["--from", "--to", "--limit", "--log"].includes(arg)) {
      options.set(arg, args[index + 1] ?? "");
      index += 1;
    } else rest.push(arg);
  }
  const limit = Number(options.get("--limit") ?? Number.MAX_SAFE_INTEGER);
  if ([...options.values()].includes("") || !Number.isInteger(limit) || limit < 1) return false;
  if (command === "catalog" && rest.length > 0 && rest.every((sha) => !sha.startsWith("-"))) {
    catalog(rest);
    return true;
  }
  if (
    command === "catalogs" &&
    rest.length === 1 &&
    rest[0] !== undefined &&
    !rest[0].startsWith("-")
  ) {
    process.exitCode = catalogs(revision(rest[0])) > 0 ? 1 : 0;
    return true;
  }
  if (rest.length > 0) return false;
  const synced = upstreamValue("Engine synced to");
  const from = revision(options.get("--from") ?? synced);
  if (command === "status") status(revision(options.get("--to") ?? synced));
  else if (command === "surface") showSurface(revision(options.get("--to") ?? "upstream/main"));
  else if (command === "ledger") writeLedger();
  else if (command === "list") list(from, revision(options.get("--to") ?? "upstream/main"));
  else if (command === "pick") {
    const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
    const logFile = options.get("--log") ?? NodePath.join(root, ".bottega/sync", `${stamp}.tsv`);
    pick(
      from,
      revision(options.get("--to") ?? "upstream/main"),
      options.has("--feats"),
      limit,
      NodePath.resolve(logFile),
    );
  } else return false;
  return true;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (!main(command, args)) {
      console.error(
        "Usage: node scripts/bottega-sync.ts status [--to <rev>] | list [--from <rev>] [--to <rev>] | pick [--from <rev>] [--to <rev>] [--feats] [--limit <n>] [--log <file>] | catalog <upstream-sha>… | catalogs <rev> | surface [--to <rev>] | ledger",
      );
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

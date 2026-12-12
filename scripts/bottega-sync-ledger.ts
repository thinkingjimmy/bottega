/**
 * [INPUT]: Git (whether the ledger's `through` commit is an ancestor of HEAD), `scripts/bottega-sync-ledger.json` when it exists.
 * [OUTPUT]: The ledger's type, parser and reader; the pure counting rules `ownPathCounts`, `unionPicked` and `ledgerCounts`; the MECHANICAL subject rule.
 * [POS]: Shared ledger rules of the upstream sync tools. A repository whose history is one root commit reads what was picked and which files Bottega owns from the ledger file instead of `git log`; `bottega-sync.ts` and `bottega-sync-clients.ts` add it to what the history carries.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- A one-shot maintainer tool; synchronous Node APIs keep it small.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

/** Own commits with these subjects are mechanical snapshots and do not make a file owned. */
export const MECHANICAL =
  /Bottega names|rebrand|regenerate|catalog|i18n|lockfile|measure the agent context/;

export type SyncLedger = {
  readonly through: string;
  readonly picked: ReadonlyArray<string>;
  /** Per path: [own commits that changed it, the same without mechanical subjects]. */
  readonly own: Readonly<Record<string, readonly [number, number]>>;
};

export function ledgerFile(cwd: string): string {
  return NodePath.join(cwd, "scripts", "bottega-sync-ledger.json");
}

/** Parses the ledger file, with a message that names what is wrong when it is not one. */
export function parseLedger(text: string): SyncLedger {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("bottega-sync-ledger.json is not valid JSON.");
  }
  if (typeof data !== "object" || data === null)
    throw new Error("bottega-sync-ledger.json is not an object.");
  const ledger = data as Record<string, unknown>;
  if (typeof ledger.through !== "string" || !/^[0-9a-f]{40}$/.test(ledger.through))
    throw new Error('bottega-sync-ledger.json: "through" is not a 40-hex commit id.');
  if (
    !Array.isArray(ledger.picked) ||
    ledger.picked.some((sha) => typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha))
  )
    throw new Error('bottega-sync-ledger.json: "picked" is not a list of 40-hex commit ids.');
  if (typeof ledger.own !== "object" || ledger.own === null || Array.isArray(ledger.own))
    throw new Error('bottega-sync-ledger.json: "own" is not an object of path counts.');
  for (const [path, counts] of Object.entries(ledger.own))
    if (
      !Array.isArray(counts) ||
      counts.length !== 2 ||
      counts.some((count) => !Number.isInteger(count) || count < 0)
    )
      throw new Error(`bottega-sync-ledger.json: "own.${path}" is not a pair of counts.`);
  return ledger as unknown as SyncLedger;
}

const gitStatus = (cwd: string, args: ReadonlyArray<string>) =>
  NodeChildProcess.spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 30 }).status;

/**
 * The ledger of a repository, or nothing when there is none — or when the history already carries
 * it: `through` naming a commit that exists here and is an ancestor of HEAD means every commit the
 * ledger counts is in `git log` already, and counting it again would double every count.
 */
export function readLedger(cwd: string): SyncLedger | undefined {
  const file = ledgerFile(cwd);
  if (!NodeFS.existsSync(file)) return undefined;
  const ledger = parseLedger(NodeFS.readFileSync(file, "utf8"));
  const known = gitStatus(cwd, ["cat-file", "-e", `${ledger.through}^{commit}`]) === 0;
  if (known && gitStatus(cwd, ["merge-base", "--is-ancestor", ledger.through, "HEAD"]) === 0)
    return undefined;
  return ledger;
}

/** The picked upstream shas of the history and the ledger together. */
export function unionPicked(
  history: ReadonlySet<string>,
  ledger: SyncLedger | undefined,
): ReadonlySet<string> {
  if (!ledger) return history;
  return new Set([...history, ...ledger.picked]);
}

/**
 * Counts per path over own commits (no pick mark, at most 60 files), as `surface()` counts them:
 * the first count of each pair. The second leaves out mechanical subjects, as `ownedFiles()` decides.
 */
export function ownPathCounts(
  commits: ReadonlyArray<{
    readonly subject: string;
    readonly files: ReadonlyArray<readonly [string, string]>;
  }>,
): Map<string, [number, number]> {
  const counts = new Map<string, [number, number]>();
  for (const commit of commits) {
    if (commit.files.length > 60) continue;
    const mechanical = MECHANICAL.test(commit.subject);
    for (const path of new Set(commit.files.map(([, file]) => file))) {
      const entry = counts.get(path) ?? [0, 0];
      entry[0] += 1;
      if (!mechanical) entry[1] += 1;
      counts.set(path, entry);
    }
  }
  return counts;
}

/** The ledger's counts of one kind (`0` for surface, `1` for owned) as a map. */
export function ledgerCounts(ledger: SyncLedger, kind: 0 | 1): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const [path, pair] of Object.entries(ledger.own)) {
    const count = pair[kind] ?? 0;
    if (count > 0) counts.set(path, count);
  }
  return counts;
}

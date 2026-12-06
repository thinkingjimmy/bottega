#!/usr/bin/env node
/**
 * [INPUT]: The logs of the `server-tests` jobs of one or more CI runs, read with `gh`.
 * [OUTPUT]: `apps/server/src/bottega/ciShardWeights.json`; the pure rules `parseShardLog` and `shardWeights`.
 * [POS]: Records how long each server test file takes on Bottega's CI runners, so the weighted sequencer gives each shard the same load.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - A one-shot maintainer tool; synchronous Node APIs keep it small.
//
//   node scripts/ci-shard-weights.ts <run id> [<run id> ...]
//
// Give runs of the CI workflow in which every server shard passed. More than one run of the
// same commit evens out the difference between two runners.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const WEIGHTS_PATH = "apps/server/src/bottega/ciShardWeights.json";
const ANSI = /\u001B\[[0-9;]*m/g;
const LOG_TIMESTAMP = /^\S+Z /;
const FILE_LINE = /^\s*✓\s+(\S+\.test\.tsx?)\s+\(\d+ tests?[^)]*\)\s+(\d+)ms\s*$/;
const FILE_COUNT = /^\s*Test Files\s+(\d+) passed \(\d+\)\s*$/;
const DURATION = /^\s*Duration\s+([\d.]+)s\b/;
const SHARD = /--shard=(\d+)\/(\d+)\b/;

export interface ShardLog {
  /** Which shard this is, and of how many. */
  readonly index: number;
  readonly count: number;
  /** Seconds that the tests of each file took. */
  readonly files: ReadonlyMap<string, number>;
  /** Seconds that the whole shard took, with imports and setup. */
  readonly duration: number;
}

// The reporter's file count guards the pattern: a file line that stops matching fails here
// instead of leaving that file without a weight.
export function parseShardLog(log: string): ShardLog {
  const files = new Map<string, number>();
  let shard: RegExpExecArray | null = null;
  let fileCount: number | undefined;
  let duration: number | undefined;
  for (const raw of log.split("\n")) {
    const line = raw.replace(ANSI, "").replace(LOG_TIMESTAMP, "");
    shard ??= SHARD.exec(line);
    const file = FILE_LINE.exec(line);
    if (file) files.set(file[1]!, Number(file[2]) / 1000);
    const count = FILE_COUNT.exec(line);
    if (count) fileCount = Number(count[1]);
    const total = DURATION.exec(line);
    if (total) duration = Number(total[1]);
  }
  if (shard === null) throw new Error("the log does not say which shard it is");
  if (fileCount === undefined || duration === undefined)
    throw new Error("the log has no test summary; every server shard must have passed");
  if (files.size !== fileCount)
    throw new Error(`read ${files.size} test files, but the summary counts ${fileCount}`);
  return { index: Number(shard[1]), count: Number(shard[2]), files, duration };
}

// A file runs alone, so a shard takes its tests plus a fixed cost for each file (import,
// transform, setup). A weight is the file's mean test time plus that mean cost.
// Each run must hold every shard once, and all runs the same test files: a run in which
// only one shard ran again would otherwise replace every weight with that shard's files.
export function shardWeights(runs: ReadonlyArray<ReadonlyArray<ShardLog>>): Record<string, number> {
  const fileSets = runs.map((run, position) => {
    const indexes = run.map((shard) => shard.index).toSorted((a, b) => a - b);
    const count = run[0]?.count ?? 0;
    if (count === 0 || indexes.length !== count || indexes.some((index, at) => index !== at + 1))
      throw new Error(`run ${position + 1} has shards ${indexes.join(", ")} of ${count}`);
    return new Set(run.flatMap((shard) => [...shard.files.keys()]));
  });
  if (fileSets.some((files) => files.symmetricDifference(fileSets[0]!).size > 0))
    throw new Error("the runs ran different test files; use runs of one commit");
  const shards = runs.flat();
  const perFileCost =
    shards
      .map(({ files, duration }) => {
        const tests = [...files.values()].reduce((sum, seconds) => sum + seconds, 0);
        return (duration - tests) / files.size;
      })
      .reduce((sum, cost) => sum + cost, 0) / shards.length;
  const samples = new Map<string, number[]>();
  for (const { files } of shards)
    for (const [file, seconds] of files) samples.set(file, [...(samples.get(file) ?? []), seconds]);
  return Object.fromEntries(
    [...samples]
      .map(([file, seconds]) => {
        const mean = seconds.reduce((sum, value) => sum + value, 0) / seconds.length;
        return [file, Math.round((mean + perFileCost) * 10) / 10] as const;
      })
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

function run(command: string, args: ReadonlyArray<string>): string {
  const result = NodeChildProcess.spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(" ")} failed:\n${result.stderr}`);
  return result.stdout;
}

if (import.meta.main) {
  const runIds = process.argv.slice(2);
  if (runIds.length === 0 || runIds.some((id) => !/^\d+$/.test(id))) {
    console.error("Usage: node scripts/ci-shard-weights.ts <run id> [<run id> ...]");
    process.exit(1);
  }
  const root = run("git", ["rev-parse", "--show-toplevel"]).trim();
  // `gh` can choose the upstream remote by itself, so name the origin repository.
  const origin = /[:/]([^/:]+\/[^/]+?)(?:\.git)?$/.exec(
    run("git", ["remote", "get-url", "origin"]).trim(),
  )?.[1];
  if (origin === undefined) throw new Error("cannot read the repository from the origin remote");

  const runs = runIds.map((runId) => {
    const jobs: ReadonlyArray<{ id: number; name: string }> = JSON.parse(
      run("gh", [
        "api",
        "--jq",
        "[.jobs[] | {id, name}]",
        `repos/${origin}/actions/runs/${runId}/jobs?per_page=100`,
      ]),
    );
    return jobs
      .filter((job) => job.name.startsWith("server-tests ("))
      .map((job) =>
        parseShardLog(run("gh", ["api", `repos/${origin}/actions/jobs/${job.id}/logs`])),
      );
  });

  const weights = shardWeights(runs);
  NodeFS.writeFileSync(NodePath.join(root, WEIGHTS_PATH), `${JSON.stringify(weights, null, 2)}\n`);
  const total = Object.values(weights).reduce((sum, seconds) => sum + seconds, 0);
  console.log(
    `Wrote ${Object.keys(weights).length} weights to ${WEIGHTS_PATH}: ${Math.round(total / 60)} minutes in all.`,
  );
}

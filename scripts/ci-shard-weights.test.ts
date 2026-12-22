/**
 * [INPUT]: Lines in the form of a `server-tests` job log.
 * [OUTPUT]: Checks that a shard log is read completely, that weights add the cost of each file, and that a run without every shard is refused.
 * [POS]: Unit tests for the rules of the CI shard weight recorder.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";

import { parseShardLog, shardWeights } from "./ci-shard-weights.ts";

const stamp = "2026-12-06T12:30:06.4674953Z ";
const fileLine = (file: string, tests: string, ms: number) =>
  `${stamp} \u001B[32m✓\u001B[39m ${file} \u001B[2m(\u001B[22m\u001B[2m${tests}\u001B[22m\u001B[2m)\u001B[22m\u001B[33m ${ms}\u001B[2mms\u001B[22m\u001B[39m`;
const summary = (files: number, skipped = 0) => [
  `${stamp}\u001B[2m Test Files \u001B[22m \u001B[1m\u001B[32m${files} passed\u001B[39m\u001B[22m${skipped > 0 ? `\u001B[2m | \u001B[22m\u001B[33m${skipped} skipped\u001B[39m` : ""}\u001B[90m (${files + skipped})\u001B[39m`,
  `${stamp}\u001B[2m   Duration \u001B[22m 734.53s\u001B[2m (tests 77%, import 16%, transform 4%, setup 3%)\u001B[22m`,
];

it("reads the shard, each file's test time and the share of time in tests from a job log", () => {
  const log = [
    `${stamp}##[group]Run pnpm --dir apps/server run test --shard=2/4 --fileParallelism --maxWorkers=3`,
    `${stamp}stdout | src/a.test.ts > prints a line that names a test file`,
    fileLine("src/vcs/GitVcsDriverCore.test.ts", "446 tests", 221396),
    fileLine("src/one.test.ts", "1 test", 17),
    fileLine("integration/skips.integration.test.ts", "3 tests | 1 skipped", 2500),
    // A story has no `.test` in its name, and a file that skips every test has no time.
    fileLine("stories/RunExecution.story.ts", "29 tests", 28277),
    `${stamp} \u001B[2m\u001B[90m↓\u001B[39m\u001B[22m src/process/windowsOnly.test.ts \u001B[2m(1 test | 1 skipped)\u001B[22m`,
    ...summary(4, 1),
  ].join("\n");

  expect(parseShardLog(log)).toEqual({
    index: 2,
    count: 4,
    files: new Map([
      ["src/vcs/GitVcsDriverCore.test.ts", 221.396],
      ["src/one.test.ts", 0.017],
      ["integration/skips.integration.test.ts", 2.5],
      ["stories/RunExecution.story.ts", 28.277],
    ]),
    testShare: 0.77,
  });
});

it("refuses a log in which a file line no longer matches the summary's count", () => {
  const log = [
    `${stamp}$ vp test run --shard=1/4 --fileParallelism --maxWorkers=3`,
    fileLine("src/one.test.ts", "1 test", 17),
    ...summary(2),
  ].join("\n");

  expect(() => parseShardLog(log)).toThrow("read 1 test files, but the summary counts 2");
});

it("weights a file by its mean test time plus the mean cost of running one file", () => {
  // Run one spends 2 s and 3 s outside tests for each file, run two 1 s and 2 s: 2 s on average.
  const twoFiles = (b: number, c: number) =>
    new Map([
      ["src/b.test.ts", b],
      ["src/c.test.ts", c],
    ]);
  const weights = shardWeights([
    [
      { index: 1, count: 2, files: twoFiles(10, 2), testShare: 12 / 16 },
      { index: 2, count: 2, files: new Map([["src/a.test.ts", 4]]), testShare: 4 / 7 },
    ],
    [
      { index: 2, count: 2, files: twoFiles(20, 4), testShare: 24 / 26 },
      { index: 1, count: 2, files: new Map([["src/a.test.ts", 6]]), testShare: 6 / 8 },
    ],
  ]);

  expect(weights).toEqual({ "src/a.test.ts": 7, "src/b.test.ts": 17, "src/c.test.ts": 5 });
  expect(Object.keys(weights)).toEqual(["src/a.test.ts", "src/b.test.ts", "src/c.test.ts"]);
});

it("refuses a run that does not hold every shard", () => {
  const rerun = [{ index: 3, count: 4, files: new Map([["src/a.test.ts", 4]]), testShare: 0.8 }];

  expect(() => shardWeights([rerun])).toThrow("run 1 has shards 3 of 4");
  // A run that skipped the server tests has no shard at all.
  expect(() => shardWeights([[]])).toThrow("run 1 has shards  of 0");
});

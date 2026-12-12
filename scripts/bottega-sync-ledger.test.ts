/**
 * [INPUT]: Temporary git repositories and ledger files.
 * [OUTPUT]: Checks the ledger parser, the counting rules, and when a ledger is ignored.
 * [POS]: Unit tests for the upstream sync ledger.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Standalone script or test operates outside the Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

import {
  ledgerCounts,
  ledgerFile,
  ownPathCounts,
  parseLedger,
  readLedger,
  unionPicked,
  type SyncLedger,
} from "./bottega-sync-ledger.ts";

const ledger: SyncLedger = {
  through: "a".repeat(40),
  picked: ["b".repeat(40), "c".repeat(40)],
  own: {
    "apps/web/src/foo.ts": [3, 2],
    "apps/server/src/bar.ts": [1, 0],
    "docs/internals/baz.md": [4, 4],
  },
};

it("unions the picked shas of the history and the ledger", () => {
  const history = new Set(["c".repeat(40), "d".repeat(40)]);
  expect([...unionPicked(history, ledger)].sort()).toEqual(
    ["b", "c", "d"].map((letter) => letter.repeat(40)),
  );
  expect(unionPicked(history, undefined)).toBe(history);
});

it("counts own commits per path, with mechanical subjects only in the first count", () => {
  const counts = ownPathCounts([
    {
      subject: "fix(web): real work",
      files: [
        ["M", "apps/web/src/foo.ts"],
        ["M", "apps/web/src/foo.ts"],
      ],
    },
    { subject: "chore: regenerate catalogs", files: [["M", "apps/web/src/foo.ts"]] },
    {
      subject: "chore: mass commit",
      files: Array.from({ length: 61 }, (_, index) => ["M", `file-${index}.ts`] as const),
    },
  ]);
  expect(counts.get("apps/web/src/foo.ts")).toEqual([2, 1]);
  expect(counts.has("file-0.ts")).toBe(false);
});

it("reads one kind of counts out of the ledger", () => {
  expect(ledgerCounts(ledger, 0).get("apps/server/src/bar.ts")).toBe(1);
  expect(ledgerCounts(ledger, 1).has("apps/server/src/bar.ts")).toBe(false);
  expect(ledgerCounts(ledger, 1).get("docs/internals/baz.md")).toBe(4);
});

function scratchRepo() {
  const root = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ledger-")));
  const git = (args: ReadonlyArray<string>) =>
    NodeChildProcess.spawnSync("git", args, { cwd: root, encoding: "utf8" });
  git(["init", "-q"]);
  git(["config", "user.email", "test@example.com"]);
  git(["config", "user.name", "Test"]);
  NodeFS.mkdirSync(NodePath.join(root, "scripts"), { recursive: true });
  const commit = (name: string) => {
    NodeFS.writeFileSync(NodePath.join(root, name), name);
    git(["add", name]);
    git(["commit", "-q", "-m", name]);
  };
  commit("one.txt");
  const first = git(["rev-parse", "HEAD"]).stdout.trim();
  commit("two.txt");
  return { root, first };
}

const writeLedger = (root: string, through: string) =>
  NodeFS.writeFileSync(ledgerFile(root), JSON.stringify({ through, picked: [], own: {} }, null, 2));

it("ignores the ledger when its through commit is an ancestor of HEAD", () => {
  const { root, first } = scratchRepo();
  writeLedger(root, first);
  expect(readLedger(root)).toBeUndefined();
});

it("reads the ledger when its through commit is not in the repository", () => {
  const { root } = scratchRepo();
  writeLedger(root, "f".repeat(40));
  expect(readLedger(root)?.through).toBe("f".repeat(40));
});

it("rejects a malformed ledger with a message that names what is wrong", () => {
  expect(() => parseLedger("not json")).toThrow("not valid JSON");
  expect(() => parseLedger(JSON.stringify({ through: "short", picked: [], own: {} }))).toThrow(
    '"through" is not a 40-hex commit id',
  );
  expect(() =>
    parseLedger(
      JSON.stringify({ through: "a".repeat(40), picked: [], own: { "x.ts": [1, 2, 3] } }),
    ),
  ).toThrow('"own.x.ts" is not a pair of counts');
});

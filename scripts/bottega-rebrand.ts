#!/usr/bin/env node
/**
 * [INPUT]: Git (conflict stages and baseline blobs), UPSTREAM.md for the baseline commit, and the rename rules below.
 * [OUTPUT]: The `resolve`, `apply`, and `verify` commands; `rebrandText` for `bottega-sync.ts`.
 * [POS]: Upstream sync tool. It gives upstream text the Bottega names, so a picked commit conflicts only where the logic differs.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot maintainer tool; synchronous Node APIs keep it small.
//
//   node scripts/bottega-rebrand.ts resolve        settle the mechanical conflicts of a stopped pick
//   node scripts/bottega-rebrand.ts apply <rev>    rename the lines added since <rev>, the commit before the sync
//   node scripts/bottega-rebrand.ts verify         measure each rule against the renames the fork made by hand
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

type Rule = readonly [pattern: RegExp, replacement: string];

// Tags and keys that go to a provider with a message. The provider stores them, so its own app
// shows them to the user. Recorded transcripts hold them too, as the adapters send them.
const PROVIDER_VISIBLE_RULES: ReadonlyArray<Rule> = [
  [/\bt3_context\b/g, "bottega_context"],
  [/\bt3_code_(instructions|orchestration|runtime|tools)/g, "bottega_$1"],
];
// Names the fork replaced nearly everywhere. A name the fork kept in many places (`@t3tools/`,
// `T3CODE_*`, `t3-code`, `.t3`, `pingdotgg/t3code`) has no rule: a wrong rename in new upstream
// code is worse than a conflict. `verify` prints the evidence per rule.
const EXACT_RULES: ReadonlyArray<Rule> = [
  ...PROVIDER_VISIBLE_RULES,
  [/mcp__t3-code__/g, "mcp__bottega__"],
  [/\bT3 Chat\b/g, "Bottega account"],
  [/\bT3 Code\b/g, "Bottega"],
  [/\bT3CODE_HOME\b/g, "BOTTEGA_HOME"],
  [/\bT3CODE_RELEASE_BASE_URL\b/g, "BOTTEGA_RELEASE_BASE_URL"],
  [/\bT3_(SERVICE_LAUNCHER_CONTEXT|BOOT_SERVICE_UNIT)\b/g, "BOTTEGA_$1"],
  [/\bt3code(-dev|-preview)?:\/\//g, "bottega$1://"],
  [/\bapp\.t3\.codes\b/g, "app.getbottega.app"],
];
// The fork renamed these in text that users and agents read, and left many code comments as they
// were. `resolve` tries them first and falls back to the exact rules when they add a conflict.
const BARE_T3: Rule = [/\bT3\b(?![\w.-])/g, "Bottega"];
// A workflow script reads its API from a global named `T3`. That name is an identifier, in the
// code and in the texts that teach an agent to write a workflow, so the bare word stays there.
const SCRIPT_GLOBAL_T3 =
  /^apps\/server\/src\/(workflows|mcp\/toolkits\/workflow)\/|^apps\/web\/src\/components\/workflows\/|^skills\/t3-workflows\//;
const LOOSE_RULES: ReadonlyArray<Rule> = [
  [/\bT3 Connect\b/g, "Bottega Connect"],
  [/\bt3-code-thread_/g, "bottega-thread_"],
  BARE_T3,
];
const RULES: ReadonlyArray<Rule> = [...EXACT_RULES, ...LOOSE_RULES];

// Recorded provider transcripts, vendored references, dependency patches, and the evals keep their own
// names: the eval harness still calls the tools `mcp__t3-code__`.
const UNTOUCHED = /\.ndjson$|^\.repos\/|^patches\/|^evals\/|^pnpm-lock\.yaml$/;
// A recorded transcript outside the evals keeps its names, except those the adapters send.
const TRANSCRIPT = /^(?!evals\/).*\.ndjson$/;
// Files a tool measures or writes from the rest of the tree. Merging them by line has no meaning.
const REGENERATED =
  /^apps\/server\/src\/provider\/agentContextBudget\.json$|^pnpm-lock\.yaml$|\/i18n\/translations\/[^/]+\.json$/;

const root = NodePath.resolve(import.meta.dirname, "..");
const git = (args: ReadonlyArray<string>, input?: string | Buffer) =>
  NodeChildProcess.execFileSync("git", args, { cwd: root, input, maxBuffer: 1 << 30 });
const lines = (output: Buffer) => output.toString("utf8").split("\n").filter(Boolean);

export function rebrandText(text: string, path = "", rules: ReadonlyArray<Rule> = RULES): string {
  if (TRANSCRIPT.test(path)) rules = PROVIDER_VISIBLE_RULES;
  else if (UNTOUCHED.test(path)) return text;
  return rules
    .filter((rule) => rule !== BARE_T3 || !SCRIPT_GLOBAL_T3.test(path))
    .reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
}

// A pick that applies cleanly brings upstream's names with it. Only added lines change, so a name
// the fork kept on an older line stays as it is.
function apply(revision: string) {
  const changed = lines(git(["diff", "--name-only", "--no-renames", "--diff-filter=AM", revision]));
  for (const path of changed) {
    if (
      (UNTOUCHED.test(path) && !TRANSCRIPT.test(path)) ||
      REGENERATED.test(path) ||
      path === "scripts/bottega-rebrand.ts"
    )
      continue;
    const added = new Set<number>();
    for (const hunk of lines(git(["diff", "--unified=0", "--no-renames", revision, "--", path]))) {
      const range = /^@@ [^+]*\+(\d+)(?:,(\d+))? @@/.exec(hunk);
      if (!range) continue;
      const start = Number(range[1]);
      for (let line = start; line < start + Number(range[2] ?? 1); line += 1) added.add(line);
    }
    const file = NodePath.join(root, path);
    const before = NodeFS.readFileSync(file, "utf8").split("\n");
    const after = before.map((line, index) =>
      added.has(index + 1) ? rebrandText(line, path) : line,
    );
    after.forEach((line, index) => {
      if (line !== before[index]) console.log(`${path}:${index + 1}: ${line.trim()}`);
    });
    if (after.some((line, index) => line !== before[index]))
      NodeFS.writeFileSync(file, after.join("\n"));
  }
}

// A pick is a three-way merge of the fork's file, upstream's file before the commit, and upstream's
// file after it. Renaming both upstream sides first removes the fork's renames from the comparison.
function resolve() {
  const stages = new Map<string, Record<string, string>>();
  for (const entry of lines(git(["ls-files", "--unmerged"]))) {
    const [meta = "", path = ""] = entry.split("\t");
    const [, oid = "", stage = ""] = meta.split(" ");
    stages.set(path, { ...stages.get(path), [stage]: oid });
  }
  const scratch = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "bottega-rebrand-"));
  let open = 0;
  try {
    for (const [path, { 1: base, 2: ours, 3: theirs }] of stages) {
      if (base && theirs && !ours) {
        git(["rm", "--quiet", "--", path]);
        console.log(`kept deleted  ${path}`);
        continue;
      }
      if (ours && REGENERATED.test(path)) {
        git(["checkout", "--ours", "--", path]);
        git(["add", "--", path]);
        console.log(`kept the fork's copy  ${path} (write it again after the sync)`);
        continue;
      }
      if (!base || !ours || !theirs) {
        open += 1;
        console.log(`left open     ${path} (one side added or deleted it)`);
        continue;
      }
      const side = (name: string, oid: string, rules?: ReadonlyArray<Rule>) => {
        const text = git(["cat-file", "blob", oid]).toString("utf8");
        const file = NodePath.join(scratch, name);
        NodeFS.writeFileSync(file, rules ? rebrandText(text, path, rules) : text);
        return { file, text };
      };
      const fork = side("ours", ours);
      const merge = (rules: ReadonlyArray<Rule>) =>
        NodeChildProcess.spawnSync(
          "git",
          [
            "merge-file",
            "--stdout",
            fork.file,
            side("base", base, rules).file,
            side("theirs", theirs, rules).file,
          ],
          { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 },
        );
      const merged = [merge(RULES), merge(EXACT_RULES)].find((result) => result.status === 0);
      if (!merged) {
        open += 1;
        console.log(`left open     ${path} (the logic conflicts, not only the names)`);
        continue;
      }
      NodeFS.writeFileSync(NodePath.join(root, path), merged.stdout);
      git(["add", "--", path]);
      console.log(`resolved      ${path}`);
      // Renamed lines that upstream wrote in this commit reach the fork without a human edit: show them.
      const known = new Set(fork.text.split("\n"));
      for (const line of merged.stdout.split("\n")) {
        if (!known.has(line) && /bottega/i.test(line)) console.log(`    renamed: ${line.trim()}`);
      }
    }
  } finally {
    NodeFS.rmSync(scratch, { recursive: true, force: true });
  }
  if (open > 0) process.exitCode = 1;
}

// Replays the rules on the baseline of every inherited file the fork changed, and compares the
// result with the fork. "wrong" lines are renames the fork did not make: they show an unsafe rule.
function verify() {
  const upstream = NodeFS.readFileSync(NodePath.join(root, "UPSTREAM.md"), "utf8");
  const baseline = /Baseline commit\s*\|\s*`([0-9a-f]{40})`/.exec(upstream)?.[1];
  if (!baseline) throw new Error("UPSTREAM.md does not name the baseline commit.");
  const files = lines(
    git([
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=M",
      baseline,
      "HEAD",
      "--",
      "apps",
      "packages",
      "infra",
      "scripts",
    ]),
  ).filter((path) => !UNTOUCHED.test(path) && !path.includes("/translations/"));
  const blobs = (revision: string) => {
    const output = git(
      ["cat-file", "--batch"],
      files.map((path) => `${revision}:${path}`).join("\n") + "\n",
    );
    const texts: string[] = [];
    for (let offset = 0; texts.length < files.length;) {
      const headerEnd = output.indexOf(10, offset);
      const size = Number(output.subarray(offset, headerEnd).toString().split(" ")[2]);
      texts.push(output.subarray(headerEnd + 1, headerEnd + 1 + size).toString("utf8"));
      offset = headerEnd + 1 + size + 1;
    }
    return texts;
  };
  const before = blobs(baseline);
  const after = blobs("HEAD");
  const tally = RULES.map(() => ({ right: 0, wrong: 0, sample: "" }));
  let reproduced = 0;
  let renamedOnly = 0;
  files.forEach((path, index) => {
    const forkLines = new Set((after[index] ?? "").split("\n"));
    const baseText = before[index] ?? "";
    if (rebrandText(baseText, path) === after[index]) reproduced += 1;
    if (
      (after[index] ?? "")
        .split("\n")
        .every((line) => baseText.includes(line) || /bottega/i.test(line))
    )
      renamedOnly += 1;
    for (const line of baseText.split("\n")) {
      RULES.forEach(([pattern, replacement], rule) => {
        const renamed = line.replace(pattern, replacement);
        if (renamed === line) return;
        const entry = tally[rule];
        if (!entry) return;
        if (forkLines.has(rebrandText(line, path))) entry.right += 1;
        else if (forkLines.has(line)) {
          entry.wrong += 1;
          entry.sample ||= `${path}: ${line.trim().slice(0, 100)}`;
        }
      });
    }
  });
  console.log(
    `Baseline ${baseline.slice(0, 10)}; ${files.length} inherited files changed by the fork.`,
  );
  console.log(
    `${renamedOnly} of them changed only by renames; the rules reproduce ${reproduced} exactly.\n`,
  );
  console.log("right  wrong  rule");
  RULES.forEach(([pattern, replacement], rule) => {
    const { right = 0, wrong = 0, sample = "" } = tally[rule] ?? {};
    console.log(
      `${String(right).padStart(5)}  ${String(wrong).padStart(5)}  ${pattern.source} -> ${replacement}`,
    );
    if (sample) console.log(`              kept by the fork, e.g. ${sample}`);
  });
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "apply" && rest[0]) apply(rest[0]);
  else if (command === "resolve") resolve();
  else if (command === "verify") verify();
  else {
    console.error("Usage: node scripts/bottega-rebrand.ts resolve | apply <rev> | verify");
    process.exitCode = 2;
  }
}

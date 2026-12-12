#!/usr/bin/env node
/**
 * [INPUT]: Translation catalogs on disk, git stages of a conflicted merge.
 * [OUTPUT]: The `sort` and `merge` commands; the pure rules `sortCatalog`, `isSortedCatalog` and `mergeCatalog`.
 * [POS]: Keeps catalog keys sorted so two branches rarely change the same lines, and merges a conflicted catalog key by key.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot maintainer tool; synchronous Node APIs keep it small.
//
//   node scripts/i18n-catalog.ts sort     sort every catalog by key, in place
//   node scripts/i18n-catalog.ts merge    merge every conflicted catalog key by key
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const APPS = ["apps/web", "apps/mobile", "apps/desktop"];
const CATALOG_PATH = /^apps\/[^/]+\/src\/i18n\/translations\/[^/]+\.json$/;
const ENTRY_HEAD = /^  "((?:[^"\\]|\\.)*)": /;

interface CatalogEntry {
  readonly key: string;
  readonly text: string;
  readonly value: unknown;
}

// A catalog is text the formatter wrote; an entry's lines are never re-serialized, so sorting
// and merging keep its bytes and the output is already formatted.
function splitCatalog(text: string): CatalogEntry[] {
  if (text === "{}\n") return [];
  const lines = text.split("\n");
  if (lines[0] !== "{") throw new Error("catalog does not start with a line `{`");
  if (lines[lines.length - 1] !== "" || lines[lines.length - 2] !== "}")
    throw new Error("catalog does not end with a line `}` and a newline");
  const body = lines.slice(1, -2);
  const entries: CatalogEntry[] = [];
  let current: string[] = [];
  let key = "";
  const close = () => {
    if (current.length === 0) return;
    const last = current[current.length - 1] ?? "";
    if (last.endsWith(",")) current[current.length - 1] = last.slice(0, -1);
    const entryText = current.join("\n");
    const head = ENTRY_HEAD.exec(current[0] ?? "");
    if (!head) throw new Error(`entry lines do not start with a key: ${current[0]}`);
    const valueText = entryText.slice(head[0].length);
    let value: unknown;
    try {
      value = JSON.parse(valueText);
    } catch {
      throw new Error(`entry "${key}" does not hold a JSON value`);
    }
    entries.push({ key, text: entryText, value });
    current = [];
  };
  for (const line of body) {
    const head = ENTRY_HEAD.exec(line);
    if (head) {
      close();
      current = [line];
      key = JSON.parse(`"${head[1]}"`);
    } else {
      if (current.length === 0) throw new Error(`line outside any entry: ${line}`);
      current.push(line);
    }
  }
  close();
  return entries;
}

function joinCatalog(entries: ReadonlyArray<CatalogEntry>): string {
  if (entries.length === 0) return "{}\n";
  return `{\n${entries.map((entry) => entry.text).join(",\n")}\n}\n`;
}

export function sortCatalog(text: string): string {
  const entries = splitCatalog(text);
  return joinCatalog([...entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)));
}

export function isSortedCatalog(text: string): boolean {
  return sortCatalog(text) === text;
}

export interface CatalogConflict {
  readonly key: string;
  readonly ours: unknown;
  readonly theirs: unknown;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function mergeCatalog(
  sides: { readonly base: string | null; readonly ours: string; readonly theirs: string },
  english: { readonly ours: string | null; readonly theirs: string | null } | null,
): { readonly text: string; readonly conflicts: ReadonlyArray<CatalogConflict> } {
  const base = splitCatalog(sides.base ?? "{}\n");
  const ours = splitCatalog(sides.ours);
  const theirs = splitCatalog(sides.theirs);
  const byKey = (entries: ReadonlyArray<CatalogEntry>) => {
    const map = new Map<string, CatalogEntry>();
    for (const entry of entries) map.set(entry.key, entry);
    return map;
  };
  const b = byKey(base);
  const o = byKey(ours);
  const t = byKey(theirs);
  const seed = new Map<string, { ours?: unknown; theirs?: unknown }>();
  if (english) {
    const seeds = (text: string | null, side: "ours" | "theirs") => {
      if (text === null) return;
      for (const entry of splitCatalog(text)) {
        const row = seed.get(entry.key) ?? {};
        seed.set(entry.key, { ...row, [side]: entry.value });
      }
    };
    seeds(english.ours, "ours");
    seeds(english.theirs, "theirs");
  }
  const keys = [...new Set([...b.keys(), ...o.keys(), ...t.keys()])].sort((x, y) =>
    x < y ? -1 : x > y ? 1 : 0,
  );
  const out: CatalogEntry[] = [];
  const conflicts: CatalogConflict[] = [];
  for (const key of keys) {
    const eb = b.get(key);
    const eo = o.get(key);
    const et = t.get(key);
    const pick = (() => {
      if (same(eo?.value, et?.value)) return eo;
      if (same(eo?.value, eb?.value)) return et;
      if (same(et?.value, eb?.value)) return eo;
      if ((eo === undefined) !== (et === undefined)) return eo ?? et;
      // A side still holding the English seed did not translate the key; the translated side wins.
      const seeds = seed.get(key);
      if (seeds) {
        const oIsSeed = seeds.ours !== undefined && same(eo?.value, seeds.ours);
        const tIsSeed = seeds.theirs !== undefined && same(et?.value, seeds.theirs);
        if (oIsSeed && !tIsSeed) return et;
        if (tIsSeed && !oIsSeed) return eo;
      }
      conflicts.push({ key, ours: eo?.value, theirs: et?.value });
      return eo;
    })();
    if (pick !== undefined) out.push(pick);
  }
  return { text: joinCatalog(out), conflicts };
}

const posix = (path: string) => path.split(NodePath.sep).join("/");

export function catalogFiles(root: string): string[] {
  const files: string[] = [];
  for (const app of APPS) {
    const dir = NodePath.join(root, app, "src/i18n/translations");
    if (!NodeFS.existsSync(dir)) continue;
    for (const name of NodeFS.readdirSync(dir).filter((file) => file.endsWith(".json"))) {
      files.push(posix(NodePath.join(app, "src/i18n/translations", name)));
    }
  }
  return files.sort();
}

export function unsortedCatalogs(root: string): string[] {
  return catalogFiles(root).filter((file) => {
    try {
      return !isSortedCatalog(NodeFS.readFileSync(NodePath.join(root, file), "utf8"));
    } catch (error) {
      throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
  });
}

export function sortCatalogs(root: string): string[] {
  const rewritten: string[] = [];
  for (const file of unsortedCatalogs(root)) {
    const path = NodePath.join(root, file);
    NodeFS.writeFileSync(path, sortCatalog(NodeFS.readFileSync(path, "utf8")));
    rewritten.push(file);
  }
  return rewritten;
}

export function mergeConflictedCatalogs(root: string): {
  readonly merged: string[];
  readonly conflicts: Array<CatalogConflict & { readonly file: string }>;
  readonly open: string[];
} {
  const git = (args: ReadonlyArray<string>) =>
    NodeChildProcess.spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 });
  const blob = (oid: string): string | null => {
    const result = git(["cat-file", "blob", oid]);
    return result.status === 0 ? result.stdout : null;
  };
  const blobAt = (rev: string, path: string): string | null => {
    const result = git(["cat-file", "blob", `${rev}:${path}`]);
    return result.status === 0 ? result.stdout : null;
  };
  const other = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REBASE_HEAD", "REVERT_HEAD"].find(
    (name) => git(["rev-parse", "--verify", "--quiet", name]).status === 0,
  );
  const unmerged = new Map<string, Map<number, string>>();
  for (const line of git(["ls-files", "--unmerged"]).stdout.split("\n")) {
    const match = /^\d+ ([0-9a-f]+) (\d)\t(.+)$/.exec(line);
    if (!match) continue;
    const [, oid, stage, path] = match;
    const row = unmerged.get(path ?? "") ?? new Map<number, string>();
    row.set(Number(stage), oid ?? "");
    unmerged.set(path ?? "", row);
  }
  const merged: string[] = [];
  const conflicts: Array<CatalogConflict & { readonly file: string }> = [];
  const open: string[] = [];
  for (const [path, stages] of unmerged) {
    if (!CATALOG_PATH.test(path)) continue;
    const oursBlob = stages.get(2);
    const theirsBlob = stages.get(3);
    const ours = oursBlob === undefined ? null : blob(oursBlob);
    const theirs = theirsBlob === undefined ? null : blob(theirsBlob);
    if (ours === null || theirs === null) {
      open.push(path);
      continue;
    }
    const baseOid = stages.get(1);
    const base = baseOid === undefined ? null : blob(baseOid);
    const dir = posix(NodePath.dirname(path));
    let english: { ours: string | null; theirs: string | null } | null = null;
    if (!path.endsWith("/en.json")) {
      const enPath = `${dir}/en.json`;
      const enStages = unmerged.get(enPath);
      if (enStages) {
        const enOurs = enStages.get(2);
        const enTheirs = enStages.get(3);
        english = {
          ours: enOurs === undefined ? null : blob(enOurs),
          theirs: enTheirs === undefined ? null : blob(enTheirs),
        };
      } else {
        english = {
          ours: blobAt("HEAD", enPath),
          theirs: other === undefined ? null : blobAt(other, enPath),
        };
      }
    }
    const result = mergeCatalog({ base, ours, theirs }, english);
    NodeFS.writeFileSync(NodePath.join(root, path), result.text);
    if (result.conflicts.length === 0) {
      git(["add", "--", path]);
      merged.push(path);
    } else {
      for (const conflict of result.conflicts) conflicts.push({ ...conflict, file: path });
    }
  }
  return { merged, conflicts, open };
}

if (import.meta.main) {
  const root = NodePath.resolve(import.meta.dirname, "..");
  const command = process.argv[2];
  const run = (command: string, args: ReadonlyArray<string>) =>
    NodeChildProcess.spawnSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 });
  if (command === "sort") {
    const rewritten = sortCatalogs(root);
    console.log(
      rewritten.length === 0 ? "all catalogs are sorted." : `sorted ${rewritten.length} catalogs.`,
    );
  } else if (command === "merge") {
    const result = mergeConflictedCatalogs(root);
    for (const file of result.merged) console.log(`merged ${file}`);
    for (const conflict of result.conflicts) {
      console.log(
        `conflict ${conflict.file} ${conflict.key}: ours ${JSON.stringify(conflict.ours)} theirs ${JSON.stringify(conflict.theirs)}`,
      );
    }
    for (const file of result.open)
      console.log(`open ${file}: a side is missing, settle it by hand`);
    if (result.conflicts.length > 0 || result.open.length > 0) {
      console.error(
        "\nEdit these keys or files, `git add` them, and run `node scripts/i18n-catalog.ts merge` again.",
      );
      process.exitCode = 1;
    } else if (run("git", ["ls-files", "--unmerged"]).stdout.trim() !== "") {
      console.log(
        "\nOther files are still unmerged. Settle them first, then run `vp run i18n:generate` in apps/web, apps/mobile and apps/desktop.",
      );
    } else {
      for (const app of APPS) {
        const generated = NodeChildProcess.spawnSync(
          process.execPath,
          ["node_modules/gt/bin/main.js", "generate"],
          { cwd: NodePath.join(root, app), encoding: "utf8" },
        );
        if (generated.status !== 0)
          throw new Error(`gt generate failed in ${app}:\n${generated.stdout}${generated.stderr}`);
      }
      sortCatalogs(root);
      const files = catalogFiles(root);
      if (files.length > 0) run("git", ["add", "--", ...files]);
      console.log("\nCatalogs regenerated and staged. Run `vp run i18n:check` before committing.");
    }
  } else {
    console.error("Usage: node scripts/i18n-catalog.ts sort | merge");
    process.exitCode = 1;
  }
}

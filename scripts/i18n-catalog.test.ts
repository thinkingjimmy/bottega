/**
 * [INPUT]: Catalog texts and temporary git repositories.
 * [OUTPUT]: Checks the catalog sort, the key-by-key merge rules, and the merge of a conflicted pick.
 * [POS]: Unit tests for the catalog merge tool.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Standalone script or test operates outside the Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

import {
  isSortedCatalog,
  mergeCatalog,
  mergeConflictedCatalogs,
  sortCatalog,
  unsortedCatalogs,
} from "./i18n-catalog.ts";

const UNSORTED = `{
  "bb": "two",
  "aa": ["Hello ", ["name"]],
  "cc": [
    ["organization"],
    " manages updates."
  ]
}
`;
const SORTED = `{
  "aa": ["Hello ", ["name"]],
  "bb": "two",
  "cc": [
    ["organization"],
    " manages updates."
  ]
}
`;

it("sorts entries by key without changing their bytes", () => {
  expect(sortCatalog(UNSORTED)).toBe(SORTED);
  expect(JSON.parse(sortCatalog(UNSORTED))).toEqual(JSON.parse(UNSORTED));
  expect(sortCatalog(SORTED)).toBe(SORTED);
  expect(isSortedCatalog(UNSORTED)).toBe(false);
  expect(isSortedCatalog(SORTED)).toBe(true);
  expect(sortCatalog("{}\n")).toBe("{}\n");
});

it("sorts the JSON.stringify layout too", () => {
  const text = `{
  "bb": "two",
  "aa": [
    "Hello ",
    [
      "name"
    ]
  ]
}
`;
  const sorted = `{
  "aa": [
    "Hello ",
    [
      "name"
    ]
  ],
  "bb": "two"
}
`;
  expect(sortCatalog(text)).toBe(sorted);
  expect(isSortedCatalog(sorted)).toBe(true);
});

const catalog = (entries: ReadonlyArray<readonly [string, unknown]>) =>
  entries.length === 0
    ? "{}\n"
    : `{\n${entries.map(([key, value]) => `  "${key}": ${JSON.stringify(value)}`).join(",\n")}\n}\n`;

const mergeRows: Array<{
  readonly name: string;
  readonly base: string | null;
  readonly ours: string;
  readonly theirs: string;
  readonly english?: { ours: string | null; theirs: string | null };
  readonly keys: ReadonlyArray<string>;
  readonly value?: (key: string) => unknown;
  readonly conflicts: ReadonlyArray<string>;
}> = [
  {
    name: "both sides add different keys, sorted in the output",
    base: catalog([["aa", "A"]]),
    ours: catalog([
      ["aa", "A"],
      ["zz", "ours added"],
    ]),
    theirs: catalog([
      ["aa", "A"],
      ["mm", "theirs added"],
    ]),
    keys: ["aa", "mm", "zz"],
    conflicts: [],
  },
  {
    name: "theirs changes a key ours left alone",
    base: catalog([["aa", "A"]]),
    ours: catalog([["aa", "A"]]),
    theirs: catalog([["aa", "changed"]]),
    keys: ["aa"],
    value: () => "changed",
    conflicts: [],
  },
  {
    name: "ours deletes a key theirs left alone",
    base: catalog([
      ["aa", "A"],
      ["bb", "B"],
    ]),
    ours: catalog([["aa", "A"]]),
    theirs: catalog([
      ["aa", "A"],
      ["bb", "B"],
    ]),
    keys: ["aa"],
    conflicts: [],
  },
  {
    name: "ours deletes a key theirs changed",
    base: catalog([
      ["aa", "A"],
      ["bb", "B"],
    ]),
    ours: catalog([["aa", "A"]]),
    theirs: catalog([
      ["aa", "A"],
      ["bb", "changed"],
    ]),
    keys: ["aa", "bb"],
    value: (key) => (key === "bb" ? "changed" : "A"),
    conflicts: [],
  },
  {
    name: "both add the same key, ours is the English seed and theirs a translation",
    base: null,
    ours: catalog([["aa", "Hello"]]),
    theirs: catalog([["aa", "Hallo"]]),
    english: { ours: catalog([["aa", "Hello"]]), theirs: catalog([["aa", "Hello"]]) },
    keys: ["aa"],
    value: () => "Hallo",
    conflicts: [],
  },
  {
    name: "mirror: theirs is the seed and ours the translation",
    base: null,
    ours: catalog([["aa", "Hallo"]]),
    theirs: catalog([["aa", "Hello"]]),
    english: { ours: catalog([["aa", "Hello"]]), theirs: catalog([["aa", "Hello"]]) },
    keys: ["aa"],
    value: () => "Hallo",
    conflicts: [],
  },
  {
    name: "both translate the same key differently",
    base: catalog([["aa", "Hello"]]),
    ours: catalog([["aa", "Hallo"]]),
    theirs: catalog([["aa", "Bonjour"]]),
    english: { ours: catalog([["aa", "Hello"]]), theirs: catalog([["aa", "Hello"]]) },
    keys: ["aa"],
    value: () => "Hallo",
    conflicts: ["aa"],
  },
];

it.each(mergeRows)("mergeCatalog: $name", (row) => {
  const result = mergeCatalog(
    { base: row.base, ours: row.ours, theirs: row.theirs },
    row.english === undefined ? null : row.english,
  );
  const parsed = JSON.parse(result.text) as Record<string, unknown>;
  expect(Object.keys(parsed)).toEqual([...row.keys]);
  if (row.value) for (const key of row.keys) expect(parsed[key]).toEqual(row.value(key));
  expect(result.conflicts.map((conflict) => conflict.key)).toEqual([...row.conflicts]);
  expect(isSortedCatalog(result.text)).toBe(true);
});

it("mergeCatalog: a conflict names both values", () => {
  const result = mergeCatalog(
    {
      base: catalog([["aa", "Hello"]]),
      ours: catalog([["aa", "Hallo"]]),
      theirs: catalog([["aa", "Bonjour"]]),
    },
    null,
  );
  expect(result.conflicts).toEqual([{ key: "aa", ours: "Hallo", theirs: "Bonjour" }]);
});

function scratchCatalogRepo() {
  const root = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "catalog-")));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
  const git = (args: ReadonlyArray<string>) =>
    NodeChildProcess.spawnSync("git", args, { cwd: root, encoding: "utf8", env });
  git(["init", "-q", "-b", "main"]);
  const dir = NodePath.join(root, "apps/web/src/i18n/translations");
  NodeFS.mkdirSync(dir, { recursive: true });
  const write = (name: string, entries: ReadonlyArray<readonly [string, string]>) => {
    const body = entries.map(([key, value]) => `  "${key}": ${JSON.stringify(value)}`).join(",\n");
    NodeFS.writeFileSync(NodePath.join(dir, name), `{\n${body}\n}\n`);
  };
  const commitAll = (message: string) => {
    git(["add", "apps"]);
    git(["commit", "-q", "-m", message]);
  };
  write("en.json", [
    ["m0", "Middle"],
    ["a0", "Alpha"],
    ["z0", "Zulu"],
  ]);
  write("de.json", [
    ["m0", "Mitte"],
    ["a0", "Alpha-de"],
    ["z0", "Zulu-de"],
  ]);
  commitAll("base");
  git(["checkout", "-q", "-b", "branchA"]);
  write("en.json", [
    ["m0", "Middle"],
    ["a0", "Alpha"],
    ["z0", "Zulu"],
    ["da", "Added on A"],
  ]);
  write("de.json", [
    ["m0", "Mitte"],
    ["a0", "Alpha-de"],
    ["z0", "Zulu-de"],
    ["da", "Hinzugefügt auf A"],
  ]);
  commitAll("branch A");
  git(["checkout", "-q", "main"]);
  git(["checkout", "-q", "-b", "branchB"]);
  write("en.json", [
    ["m0", "Middle"],
    ["a0", "Alpha"],
    ["z0", "Zulu"],
    ["db", "Added on B"],
  ]);
  write("de.json", [
    ["m0", "Mitte"],
    ["a0", "Alpha-de neu"],
    ["z0", "Zulu-de"],
    ["db", "Added on B"],
  ]);
  commitAll("branch B");
  const merge = git(["merge", "--no-edit", "branchA"]);
  return { root, git, merge };
}

it("merges the conflicted catalogs of a stopped merge key by key", () => {
  const { root, git, merge } = scratchCatalogRepo();
  expect(merge.status).not.toBe(0);
  expect(() => unsortedCatalogs(root)).toThrow(/apps\/web\/src\/i18n\/translations\//);
  const unmergedBefore = git(["ls-files", "--unmerged"]).stdout;
  expect(unmergedBefore).toContain("apps/web/src/i18n/translations/de.json");
  expect(unmergedBefore).toContain("apps/web/src/i18n/translations/en.json");

  const result = mergeConflictedCatalogs(root);
  expect(result.conflicts).toEqual([]);
  expect(result.open).toEqual([]);
  expect([...result.merged].sort()).toEqual([
    "apps/web/src/i18n/translations/de.json",
    "apps/web/src/i18n/translations/en.json",
  ]);
  expect(git(["ls-files", "--unmerged"]).stdout.trim()).toBe("");

  const read = (name: string) =>
    NodeFS.readFileSync(NodePath.join(root, "apps/web/src/i18n/translations", name), "utf8");
  for (const name of ["en.json", "de.json"]) {
    const text = read(name);
    expect(isSortedCatalog(text)).toBe(true);
    const parsed = JSON.parse(text) as Record<string, string>;
    expect(parsed["da"]).toBeDefined();
    expect(parsed["db"]).toBeDefined();
  }
  const de = JSON.parse(read("de.json")) as Record<string, string>;
  expect(de["da"]).toBe("Hinzugefügt auf A");
  expect(de["a0"]).toBe("Alpha-de neu");
});

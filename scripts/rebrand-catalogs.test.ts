// oxlint-disable effecttsgo/node-builtin-import -- Standalone script or test operates outside the Effect runtime.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

const ROOT = NodePath.join(import.meta.dirname, "..");
const ENGLISH_CATALOGS = [
  "apps/web/src/i18n/translations/en.json",
  "apps/mobile/src/i18n/translations/en.json",
];

function collectStrings(value: unknown, found: string[] = []): string[] {
  if (typeof value === "string") found.push(value);
  else if (value !== null && typeof value === "object")
    for (const entry of Object.values(value)) collectStrings(entry, found);
  return found;
}

it("the user-facing English catalogs of web and mobile never name the old product", () => {
  for (const catalog of ENGLISH_CATALOGS) {
    const strings = collectStrings(
      JSON.parse(NodeFS.readFileSync(NodePath.join(ROOT, catalog), "utf8")),
    );
    const offenders = strings.filter((text) => /\bT3 Code\b/.test(text));
    expect(offenders, `${catalog}: ${offenders.join(" | ")}`).toEqual([]);
  }
});

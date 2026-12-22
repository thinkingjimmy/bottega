/**
 * [INPUT]: Uses node:test/assert, five catalogs, the list prices, and five static Changelog snapshots
 * [OUTPUT]: Verifies runtime catalog shape, non-empty copy, placeholders, that no catalog repeats a list price, and Changelog parity
 * [POS]: Content-integrity gate complementing compile-time CatalogShape enforcement
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { en } from "./catalogs/en.ts";
import { es } from "./catalogs/es.ts";
import { fr } from "./catalogs/fr.ts";
import { ja } from "./catalogs/ja.ts";
import { zhCN } from "./catalogs/zh-cn.ts";
import { compareEn } from "../compare/en.ts";
import { compareEs } from "../compare/es.ts";
import { compareFr } from "../compare/fr.ts";
import { compareJa } from "../compare/ja.ts";
import { compareZhCN } from "../compare/zh-cn.ts";
import { pricingEn } from "../pricing/en.ts";
import { pricingEs } from "../pricing/es.ts";
import { pricingFr } from "../pricing/fr.ts";
import { pricingJa } from "../pricing/ja.ts";
import { pricingZhCN } from "../pricing/zh-cn.ts";
import { LIST_PRICES_USD } from "../pricing/prices.ts";

const catalogs = { en, "zh-CN": zhCN, ja, fr, es };
const compareCatalogs = {
  en: compareEn,
  "zh-CN": compareZhCN,
  ja: compareJa,
  fr: compareFr,
  es: compareEs,
};
const pricingCatalogs = {
  en: pricingEn,
  "zh-CN": pricingZhCN,
  ja: pricingJa,
  fr: pricingFr,
  es: pricingEs,
};

function inspect(value, path = "root", output = []) {
  if (typeof value === "string") {
    assert.notEqual(value.trim(), "", `${path} must not be empty`);
    output.push({
      path,
      type: "string",
      placeholders: [...value.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]).sort(),
    });
    return output;
  }
  assert.ok(value && typeof value === "object", `${path} must be an object, array, or string`);
  output.push({ path, type: Array.isArray(value) ? "array" : "object", keys: Object.keys(value) });
  for (const [key, child] of Object.entries(value)) inspect(child, `${path}.${key}`, output);
  return output;
}

const catalogSuites = [
  { name: "catalog", baseline: en, entries: catalogs },
  { name: "compare catalog", baseline: compareEn, entries: compareCatalogs },
  { name: "pricing catalog", baseline: pricingEn, entries: pricingCatalogs },
];

for (const suite of catalogSuites) {
  test(`all ${suite.name}s are non-empty and structurally identical`, () => {
    const baseline = inspect(suite.baseline);
    for (const [locale, catalog] of Object.entries(suite.entries)) {
      assert.deepEqual(inspect(catalog), baseline, `${locale} ${suite.name} diverges from English`);
    }
  });
}

test("the list prices are in lib/pricing/prices.ts and in no catalog", () => {
  const amounts = [LIST_PRICES_USD.basic, LIST_PRICES_USD.pro].join("|");
  const currency = String.raw`\$|US\$|USD|€|美元|美金|ドル|dollars?|dólares`;
  const price = new RegExp(
    String.raw`(?:${currency})\s?(?:${amounts})(?!\d)|(?<!\d)(?:${amounts})\s?(?:${currency})`,
    "i",
  );
  for (const suite of catalogSuites) {
    for (const [locale, catalog] of Object.entries(suite.entries)) {
      const strings = [];
      JSON.stringify(catalog, (_key, value) => {
        if (typeof value === "string") strings.push(value);
        return value;
      });
      for (const text of strings) {
        assert.doesNotMatch(text, price, `${locale} ${suite.name} repeats a list price: ${text}`);
      }
    }
  }
});

function changelogShape(locale) {
  const raw = readFileSync(
    new URL(`../../content/changelog.${locale}.md`, import.meta.url),
    "utf8",
  );
  return [...raw.matchAll(/^##\s+(.+)$/gm)].map((match, index, heads) => {
    const start = match.index + match[0].length;
    const end = heads[index + 1]?.index ?? raw.length;
    const dateTokens = match[1].match(/\d{4}-\d{2}-\d{2}/g) ?? [];
    const itemCount = (raw.slice(start, end).match(/^[-*]\s+/gm) ?? []).length;
    return { dateTokens, itemCount };
  });
}

test("all Changelog snapshots preserve dates, order, and item counts", () => {
  const baseline = changelogShape("en");
  for (const locale of Object.keys(catalogs)) {
    assert.deepEqual(changelogShape(locale), baseline, `${locale} Changelog diverges from English`);
  }
});

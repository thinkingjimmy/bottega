/**
 * [INPUT]: Physical SQLite column names, optional _base_fields.label values, all five Base i18n catalogs, and defaultKind.
 * [OUTPUT]: Checks humanization, common-column localization, explicit-label priority, live locale switching, and default kind inference.
 * [POS]: Unit tests for Base column display labels and default field kind inference.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import type { BaseColumn } from "./base-values";
import {
  commonColumnI18nKey,
  defaultColumnKind as defaultKind,
  humanizeColumnName,
  localizeTableColumns,
  normalizeColumnLabel,
  resolveColumnLabel,
  type CommonColumnLabelKey,
} from "./column-labels";
import { en } from "../../ui/i18n/en";
import { es } from "../../ui/i18n/es";
import { fr } from "../../ui/i18n/fr";
import { ja } from "../../ui/i18n/ja";
import { zh_cn } from "../../ui/i18n/zh-cn";

const enT = (key: CommonColumnLabelKey) => en[key];
const zhT = (key: CommonColumnLabelKey) => zh_cn[key];

it("humanizes ASCII programmatic identifiers while preserving human names and brands", () => {
  expect(humanizeColumnName("entry_type")).toBe("Entry type");
  expect(humanizeColumnName("raw_content")).toBe("Raw content");
  expect(humanizeColumnName("cover_image_url")).toBe("Cover image URL");
  expect(humanizeColumnName("user_id")).toBe("User ID");
  expect(humanizeColumnName("api_key")).toBe("API key");
  expect(humanizeColumnName("entryType")).toBe("Entry type");
  expect(humanizeColumnName("httpUrl")).toBe("HTTP URL");
  expect(humanizeColumnName("memo")).toBe("Memo");
  expect(humanizeColumnName("sku")).toBe("SKU");
  expect(humanizeColumnName("_internal_note")).toBe("Internal note");

  // Human-authored names, brands, uppercase acronyms, and non-ASCII names stay untouched.
  expect(humanizeColumnName("GitHub")).toBe("GitHub");
  expect(humanizeColumnName("iPhone")).toBe("iPhone");
  expect(humanizeColumnName("BGM")).toBe("BGM");
  expect(humanizeColumnName("A-Roll")).toBe("A-Roll");
  expect(humanizeColumnName("Due Date")).toBe("Due Date");
  expect(humanizeColumnName("镜头编号")).toBe("镜头编号");
  expect(humanizeColumnName("___")).toBe("___");
});

it("applies explicit label > localized common key > humanized fallback and updates live on locale change", () => {
  expect(normalizeColumnLabel("  来源网址  ")).toBe("来源网址");
  expect(normalizeColumnLabel("   ")).toBeUndefined();
  expect(commonColumnI18nKey("created_at")).toBe("col_created_at");
  expect(commonColumnI18nKey("createdAt")).toBe("col_created_at");
  expect(commonColumnI18nKey("entry_type")).toBeUndefined();
  expect(commonColumnI18nKey("constructor")).toBeUndefined();
  expect(resolveColumnLabel("constructor", undefined, enT)).toBe("Constructor");

  expect(resolveColumnLabel("created_at", undefined, enT)).toBe("Created");
  expect(resolveColumnLabel("created_at", undefined, zhT)).toBe("创建时间");
  expect(resolveColumnLabel("created_at", "收录时间", zhT)).toBe("收录时间");
  expect(resolveColumnLabel("raw_content", undefined, zhT)).toBe("Raw content");
  expect(resolveColumnLabel("raw_content", "原文内容", enT)).toBe("原文内容");

  const makeColumn = (id: string, label?: string): BaseColumn => ({
    id,
    name: resolveColumnLabel(id, label, enT),
    ...(label ? { label } : {}),
    type: "text",
    sqlType: "TEXT",
    notNull: false,
    primaryKey: id === "id",
    hidden: false,
    options: [],
  });
  const tables = [
    {
      name: "clippings",
      columns: [
        makeColumn("id"),
        makeColumn("title"),
        makeColumn("url"),
        makeColumn("raw_content", "原文内容"),
        makeColumn("entry_type"),
      ],
    },
  ];

  const localizedZh = localizeTableColumns(tables, zhT);
  expect(localizedZh[0]?.columns.map(({ id, name }) => [id, name])).toEqual([
    ["id", "编号"],
    ["title", "标题"],
    ["url", "网址"],
    ["raw_content", "原文内容"],
    ["entry_type", "Entry type"],
  ]);

  const backToEn = localizeTableColumns(localizedZh, enT);
  expect(backToEn[0]?.columns.map(({ id, name }) => [id, name])).toEqual([
    ["id", "ID"],
    ["title", "Title"],
    ["url", "URL"],
    ["raw_content", "原文内容"],
    ["entry_type", "Entry type"],
  ]);
});

it("defines displayName, fieldKeyHint, and every common column key across all five Base locales", () => {
  const keys = Object.keys(en).filter(
    (key) => key === "displayName" || key === "fieldKeyHint" || key.startsWith("col_"),
  ) as Array<keyof typeof en>;
  expect(keys.length).toBeGreaterThanOrEqual(31);
  for (const catalog of [en, zh_cn, ja, fr, es]) {
    for (const key of keys) {
      expect(typeof catalog[key]).toBe("string");
      expect(catalog[key].trim().length).toBeGreaterThan(0);
    }
  }
});

it("infers sensible default kinds for url, date, checkbox, number, and text columns", () => {
  expect(defaultKind({ name: "url", type: "TEXT" })).toBe("url");
  expect(defaultKind({ name: "source_url", type: "TEXT" })).toBe("url");
  expect(defaultKind({ name: "articleLink", type: "TEXT" })).toBe("url");
  expect(defaultKind({ name: "website", type: "TEXT" })).toBe("url");
  expect(defaultKind({ name: "homepage", type: "TEXT" })).toBe("url");

  expect(defaultKind({ name: "created_at", type: "TEXT" })).toBe("date");
  expect(defaultKind({ name: "updatedAt", type: "TEXT" })).toBe("date");
  expect(defaultKind({ name: "due_date", type: "TEXT" })).toBe("date");
  expect(defaultKind({ name: "published", type: "DATETIME" })).toBe("date");
  expect(defaultKind({ name: "event_day", type: "DATE" })).toBe("date");

  expect(defaultKind({ name: "is_archived", type: "INTEGER" })).toBe("checkbox");
  expect(defaultKind({ name: "hasAttachment", type: "INTEGER" })).toBe("checkbox");
  expect(defaultKind({ name: "pinned", type: "BOOLEAN" })).toBe("checkbox");

  expect(defaultKind({ name: "url_count", type: "INTEGER" })).toBe("number");
  expect(defaultKind({ name: "skill_path", type: "TEXT" })).toBe("file");
  expect(defaultKind({ name: "filePath", type: "TEXT" })).toBe("file");
  expect(defaultKind({ name: "entryScriptPath", type: "TEXT" })).toBe("file");
  expect(defaultKind({ name: "projectFile", type: "TEXT" })).toBe("file");
  expect(defaultKind({ name: "api_path", type: "TEXT" })).toBe("text");
  expect(defaultKind({ name: "apiPath", type: "TEXT" })).toBe("text");
  expect(defaultKind({ name: "entry_type", type: "TEXT" })).toBe("text");
  expect(defaultKind({ name: "raw_content", type: "TEXT" })).toBe("text");
  expect(defaultKind({ name: "curator", type: "TEXT" })).toBe("text");
});

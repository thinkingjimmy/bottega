/**
 * [INPUT]: Synthetic byte sizes, SQL table schemas, ISO timestamps, URLs, and numeric input strings.
 * [OUTPUT]: Unit tests covering Space App Data formatting, safe URL parsing, and row-delete SQL generation.
 * [POS]: Pure unit coverage for appDataFormatting.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  buildAppDataSelectSql,
  buildClearTableStatement,
  buildRowDeleteStatement,
  formatAppDataBytes,
  formatAppDataTimestamp,
  isIsoUtcTimestamp,
  parsePositiveIntInput,
  parseSafeExternalUrl,
  quoteSqlIdent,
  SYNTHETIC_ROWID_COLUMN,
  type AppDataTableSchema,
} from "./appDataFormatting.logic";

it("formats byte sizes and quotes SQL identifiers safely", () => {
  expect(formatAppDataBytes(0)).toBe("0 B");
  expect(formatAppDataBytes(512)).toBe("512 B");
  expect(formatAppDataBytes(2048)).toBe("2.0 KB");
  expect(formatAppDataBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  expect(quoteSqlIdent('user "items"')).toBe('"user ""items"""');
  expect(buildClearTableStatement("history")).toBe('DELETE FROM "history"');
});

it("validates ISO-8601 UTC timestamps and safe http(s) URLs", () => {
  expect(isIsoUtcTimestamp("2026-12-27T08:15:00.000Z")).toBe(true);
  expect(isIsoUtcTimestamp("2026-12-27 08:15:00")).toBe(false);
  expect(isIsoUtcTimestamp(12345)).toBe(false);

  const formatted = formatAppDataTimestamp("2026-12-27T08:15:00.000Z", "America/New_York", "en-US");
  expect(formatted).toContain("2026");

  expect(parseSafeExternalUrl("https://example.com/post/1")).toBe("https://example.com/post/1");
  expect(parseSafeExternalUrl("http://localhost:8080/x")).toBe("http://localhost:8080/x");
  expect(parseSafeExternalUrl("javascript:alert(1)")).toBeNull();
  expect(parseSafeExternalUrl("data:text/html,hi")).toBeNull();
  expect(parseSafeExternalUrl("not a url")).toBeNull();
});

it("builds select and delete statements for PK, composite PK, and rowid tables", () => {
  const pkTable: AppDataTableSchema = {
    name: "records",
    description: "Main records",
    rowCount: 2,
    columns: [
      { name: "post_id", type: "TEXT", notNull: true, primaryKey: true },
      { name: "last_seen_at", type: "TEXT", notNull: true, primaryKey: false },
    ],
  };
  expect(buildAppDataSelectSql(pkTable, "last_seen_at")).toBe(
    'SELECT * FROM "records" ORDER BY "last_seen_at" DESC',
  );
  expect(
    buildRowDeleteStatement(pkTable, { post_id: "p1", last_seen_at: "2026-12-27T00:00:00Z" }),
  ).toEqual({
    sql: 'DELETE FROM "records" WHERE "post_id" = ?',
    params: ["p1"],
  });

  const compositeTable: AppDataTableSchema = {
    name: "pairs",
    description: "",
    rowCount: 1,
    columns: [
      { name: "a", type: "TEXT", notNull: true, primaryKey: true },
      { name: "b", type: "INTEGER", notNull: true, primaryKey: true },
    ],
  };
  expect(buildRowDeleteStatement(compositeTable, { a: "k", b: 42 })).toEqual({
    sql: 'DELETE FROM "pairs" WHERE "a" = ? AND "b" = ?',
    params: ["k", 42],
  });

  const rowidTable: AppDataTableSchema = {
    name: "logs",
    description: "",
    rowCount: 1,
    columns: [{ name: "body", type: "TEXT", notNull: false, primaryKey: false }],
  };
  expect(buildAppDataSelectSql(rowidTable)).toBe(
    `SELECT rowid AS "${SYNTHETIC_ROWID_COLUMN}", * FROM "logs" ORDER BY rowid DESC`,
  );
  expect(buildRowDeleteStatement(rowidTable, { [SYNTHETIC_ROWID_COLUMN]: 9, body: "ok" })).toEqual({
    sql: 'DELETE FROM "logs" WHERE rowid = ?',
    params: [9],
  });
});

it("validates optional positive integer inputs for retention controls", () => {
  expect(parsePositiveIntInput("")).toEqual({ ok: true, value: null });
  expect(parsePositiveIntInput("  ")).toEqual({ ok: true, value: null });
  expect(parsePositiveIntInput("30")).toEqual({ ok: true, value: 30 });
  expect(parsePositiveIntInput("0")).toEqual({ ok: false, value: null });
  expect(parsePositiveIntInput("-5")).toEqual({ ok: false, value: null });
  expect(parsePositiveIntInput("3.5")).toEqual({ ok: false, value: null });
  expect(parsePositiveIntInput("abc")).toEqual({ ok: false, value: null });
});

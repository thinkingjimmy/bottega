/**
 * [INPUT]: Base columnAggregations queries executed against an isolated SQLite database.
 * [OUTPUT]: Checks numeric, date, checkbox, percent, mode, empty-array, and grouped SQLite calculations.
 * [POS]: Unit tests for Base's SQLite aggregation engine.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeSqlite from "node:sqlite";
import { expect, it, vi } from "vite-plus/test";
import type { BaseColumn, ColumnKind, SqlRow, SqlValue } from "../core/model/base-values";
import type { BaseTable } from "./catalog";
import { columnAggregations } from "./columnAggregations";
import { sdk } from "./sdk";

vi.mock("./sdk", () => ({
  sdk: { db: { tables: vi.fn(), query: vi.fn(), exec: vi.fn() } },
}));

function bindings(params: SqlValue[]) {
  return params.map((value) => (typeof value === "boolean" ? Number(value) : value));
}

function mockQuery(database: NodeSqlite.DatabaseSync) {
  return vi
    .spyOn(sdk.db, "query")
    .mockImplementation(async <Row extends SqlRow>(sql: string, params: SqlValue[] = []) => {
      const statement = database.prepare(sql);
      statement.setReadBigInts(true);
      const rows = statement
        .all(...bindings(params))
        .map(
          (row) =>
            Object.fromEntries(
              Object.entries(row).map(([key, value]) => [
                key,
                typeof value === "bigint"
                  ? Number.isSafeInteger(Number(value))
                    ? Number(value)
                    : value.toString()
                  : value,
              ]),
            ) as Row,
        );
      return { rows, hasMore: false };
    });
}

const col = (id: string, type: ColumnKind, sqlType = "TEXT"): BaseColumn => ({
  id,
  name: id,
  type,
  sqlType,
  notNull: false,
  primaryKey: id === "id",
  hidden: false,
  options: [],
});

const tasksTable: BaseTable = {
  name: "tasks",
  description: "Tasks",
  rowCount: 4,
  columns: [
    col("id", "number", "INTEGER"),
    col("status", "select", "TEXT"),
    col("done", "checkbox", "INTEGER"),
    col("due_date", "date", "TEXT"),
    col("tags", "multiselect", "TEXT"),
    col("files", "attachment", "TEXT"),
    col("amount", "number", "REAL"),
  ],
  views: [],
};

it("computes percent, mode, checkbox, date, and empty-array aggregations in SQLite", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE tasks (
      id INTEGER PRIMARY KEY,
      status TEXT,
      done,
      due_date TEXT,
      tags TEXT,
      files TEXT,
      amount REAL
    );
    INSERT INTO tasks VALUES
      (1, 'todo', 1, '2024-02-28', '["a","b"]', '[{"id":"1"}]', 10),
      (2, 'done', 'true', '2024-03-01 12:00:00', '[]', '[]', 20),
      (3, 'done', 'TRUE', '2024-02-30', '', NULL, 30),
      (4, NULL, NULL, '2024-03-01extra', NULL, '[]', NULL);
  `);
  using _query = mockQuery(database);

  const results = await columnAggregations(tasksTable, undefined, [
    { column: "status", aggregate: "filled" },
    { column: "status", aggregate: "empty" },
    { column: "status", aggregate: "percentFilled" },
    { column: "status", aggregate: "percentEmpty" },
    { column: "status", aggregate: "unique" },
    { column: "status", aggregate: "mostCommon" },
    { column: "done", aggregate: "checked" },
    { column: "done", aggregate: "unchecked" },
    { column: "done", aggregate: "percentChecked" },
    { column: "done", aggregate: "percentUnchecked" },
    { column: "due_date", aggregate: "earliest" },
    { column: "due_date", aggregate: "latest" },
    { column: "due_date", aggregate: "dateRange" },
    { column: "tags", aggregate: "filled" },
    { column: "tags", aggregate: "empty" },
    { column: "tags", aggregate: "percentFilled" },
    { column: "tags", aggregate: "unique" },
    { column: "files", aggregate: "filled" },
    { column: "files", aggregate: "empty" },
    { column: "amount", aggregate: "percentFilled" },
    { column: "amount", aggregate: "sum" },
  ]);

  expect(results).toEqual([
    3,
    1,
    75,
    25,
    2,
    "done",
    2,
    2,
    50,
    50,
    "2024-02-28",
    "2024-03-01",
    2,
    1,
    3,
    25,
    1,
    1,
    3,
    75,
    60,
  ]);
});

it("handles empty matches, single dates, numeric-text modes, blobs, and grouped subsets", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE tasks (
      id INTEGER PRIMARY KEY,
      status TEXT,
      done INTEGER,
      due_date TEXT,
      tags TEXT,
      files TEXT,
      amount REAL
    );
    INSERT INTO tasks VALUES
      (1, '007', 1, '2026-05-10', '["a"]', NULL, 10),
      (2, '007', 0, '2026-05-15', '[]', NULL, 20),
      (3, 'done', 1, '2026-05-20', '["b"]', NULL, 30),
      (4, 'done', 1, '2026-05-20', NULL, NULL, 40),
      (5, X'CAFE', 0, NULL, NULL, NULL, 50);
  `);
  using _query = mockQuery(database);

  const empty = await columnAggregations(
    tasksTable,
    [{ column: "status", op: "eq", value: "missing" }],
    [
      { column: "status", aggregate: "filled" },
      { column: "status", aggregate: "percentFilled" },
      { column: "status", aggregate: "percentEmpty" },
      { column: "status", aggregate: "mostCommon" },
      { column: "done", aggregate: "checked" },
      { column: "done", aggregate: "unchecked" },
      { column: "done", aggregate: "percentChecked" },
      { column: "due_date", aggregate: "earliest" },
      { column: "due_date", aggregate: "latest" },
      { column: "due_date", aggregate: "dateRange" },
    ],
  );
  expect(empty).toEqual([0, null, null, null, 0, 0, null, null, null, null]);

  // Ties break ascending ('007' < 'done'), numeric-looking strings stay strings, and blobs are skipped.
  const tiedMode = await columnAggregations(tasksTable, undefined, [
    { column: "status", aggregate: "mostCommon" },
  ]);
  expect(tiedMode).toEqual(["007"]);

  const grouped = await columnAggregations(
    tasksTable,
    undefined,
    [
      { column: "done", aggregate: "checked" },
      { column: "done", aggregate: "percentChecked" },
      { column: "due_date", aggregate: "earliest" },
      { column: "due_date", aggregate: "dateRange" },
      { column: "tags", aggregate: "percentFilled" },
    ],
    { column: "status", storage: "text", value: "007" },
  );
  expect(grouped).toEqual([1, 50, "2026-05-10", 5, 50]);

  const singleDate = await columnAggregations(
    tasksTable,
    undefined,
    [
      { column: "due_date", aggregate: "earliest" },
      { column: "due_date", aggregate: "latest" },
      { column: "due_date", aggregate: "dateRange" },
    ],
    { column: "status", storage: "text", value: "done" },
  );
  expect(singleDate).toEqual(["2026-05-20", "2026-05-20", 0]);
});

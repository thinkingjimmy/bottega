/**
 * [INPUT]: Base queries and writes backed by an isolated SQLite database.
 * [OUTPUT]: Checks page order, exact row identity, stale writes, and catalog refresh.
 * [POS]: Unit tests for the Base data layer.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeSqlite from "node:sqlite";
import { expect, it, vi } from "vite-plus/test";
import type { SqlRow, SqlValue } from "../core/model/base-values";
import { readCatalog } from "./catalog";
import { deleteRows, updateRow } from "./mutations";
import { pageRows } from "./queries";
import { sdk, type TableSchema } from "./sdk";

vi.mock("./sdk", () => ({
  sdk: { db: { tables: vi.fn(), query: vi.fn(), exec: vi.fn() } },
}));

function bindings(params: SqlValue[]) {
  return params.map((value) => (typeof value === "boolean" ? Number(value) : value));
}

function mockQuery(database: NodeSqlite.DatabaseSync) {
  return vi
    .spyOn(sdk.db, "query")
    .mockImplementation(
      async <Row extends SqlRow>(
        sql: string,
        params: SqlValue[] = [],
        page?: { limit: number; offset?: number },
      ) => {
        const statement = database.prepare(sql);
        statement.setReadBigInts(true);
        const results = statement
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
        const offset = page?.offset ?? 0;
        const end = offset + (page?.limit ?? results.length);
        return { rows: results.slice(offset, end), hasMore: results.length > end };
      },
    );
}

const column = (name: string, type: string, primaryKey = false) => ({
  name,
  type,
  primaryKey,
  notNull: primaryKey,
});
const items: TableSchema = {
  name: "line items",
  description: "Expenses",
  columns: [
    column("number", "INTEGER", true),
    column("region", "TEXT", true),
    column("memo", "TEXT"),
  ],
  rowCount: 5,
};

it("pages tied records in key order and refuses to overwrite a newer composite-key row", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE "line items" (number INTEGER, region TEXT, memo TEXT, PRIMARY KEY (number, region));
    INSERT INTO "line items" VALUES
      (9007199254740993, 'A', 'refund'),
      (9007199254740992, 'B', 'refund'),
      (9007199254740992, 'A', 'refund'),
      (1, 'A', 'expense'),
      (2, 'A', 'reimbursement');
  `);
  using _query = mockQuery(database);
  using _tables = vi.spyOn(sdk.db, "tables").mockResolvedValue([items]);
  using _exec = vi.spyOn(sdk.db, "exec").mockImplementation(async (sql, params = []) => ({
    changes: Number(database.prepare(sql).run(...bindings(params)).changes),
    lastInsertRowid: 0,
  }));
  const [table] = await readCatalog(undefined, true);
  const options = {
    filter: [{ column: "memo", op: "eq", value: "refund" }],
    sort: [{ column: "memo", dir: "asc" }],
  } satisfies Parameters<typeof pageRows>[1];
  const first = await pageRows(table!, options, 2, 0);
  const second = await pageRows(table!, options, 2, 2);
  expect(first.more).toBe(true);
  expect(second.more).toBe(false);
  expect(
    [...first.rows, ...second.rows].map(({ values }) => [values.number, values.region]),
  ).toEqual([
    ["9007199254740992", "A"],
    ["9007199254740992", "B"],
    ["9007199254740993", "A"],
  ]);
  const [stale] = second.rows;
  database.exec(`UPDATE "line items" SET memo = 'newer' WHERE number = 9007199254740993`);
  await expect(updateRow(table!, stale!, { memo: "stale" })).rejects.toMatchObject({
    messageKey: "recordChanged",
  });
  const [current] = (await pageRows(table!, {}, 5, 0)).rows.filter(
    ({ values }) => values.number === "9007199254740993",
  );
  expect(current?.values.memo).toBe("newer");
  await updateRow(table!, current!, { memo: "saved" });
  expect(
    database.prepare(`SELECT memo FROM "line items" WHERE number = 9007199254740993`).get(),
  ).toEqual({ memo: "saved" });
  expect(
    database
      .prepare(`SELECT memo FROM "line items" WHERE number = 9007199254740992 AND region = 'A'`)
      .get(),
  ).toEqual({ memo: "refund" });
});

it("drops malformed views and resolves missing board columns after a schema refresh", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE _base_fields (table_name TEXT, column_name TEXT, kind TEXT, position INT, options TEXT);
    CREATE TABLE _base_views (id TEXT, table_name TEXT, name TEXT, kind TEXT, config TEXT, position INT);
    INSERT INTO _base_fields VALUES
      ('line items', 'region', 'select', 0, '[]'),
      ('line items', 'memo', 'old-kind', 1, 'invalid');
    INSERT INTO _base_views VALUES
      ('bad', 'line items', 'Bad', 'kanban', 'invalid', 0),
      ('board', 'line items', 'Board', 'kanban', '{"groupBy":"gone","cardTitle":"gone"}', 1);
  `);
  using _query = mockQuery(database);
  const meta = ["_base_fields", "_base_views"].map((name) => ({
    name,
    description: "",
    columns: [],
    rowCount: 0,
  }));
  using tables = vi.spyOn(sdk.db, "tables").mockResolvedValue([items, ...meta]);
  const before = await readCatalog(undefined, true);
  expect(before).toMatchObject([
    {
      columns: [{ id: "region", type: "select" }, { id: "memo", type: "text" }, { id: "number" }],
      views: [{ id: "board", config: { groupBy: "region", cardTitle: "memo" } }],
    },
  ]);
  tables.mockResolvedValue([
    {
      ...items,
      rowCount: 9,
      columns: items.columns.filter(({ name }) => name !== "memo").concat(column("title", "TEXT")),
    },
    ...meta,
  ]);
  expect(await readCatalog(before, false)).toMatchObject([
    { rowCount: 9, views: before[0]!.views },
  ]);
  const changed = await readCatalog(before, true);
  expect(changed[0]?.columns.map(({ id }) => id)).toEqual(["region", "number", "title"]);
  expect(changed[0]?.views).toMatchObject([
    { id: "board", config: { groupBy: "region", cardTitle: "title" } },
  ]);
});

it("deleteRows refuses a mixed-version selection before any write", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(
    'CREATE TABLE "line items" (number INTEGER, region TEXT, memo TEXT, PRIMARY KEY (number, region))',
  );
  database.exec("INSERT INTO \"line items\" VALUES (1, 'A', 'x'), (2, 'B', 'y')");
  using _query = mockQuery(database);
  using _tables = vi.spyOn(sdk.db, "tables").mockResolvedValue([items]);
  using _exec = vi.spyOn(sdk.db, "exec").mockImplementation(async (sql, params = []) => ({
    changes: Number(database.prepare(sql).run(...bindings(params)).changes),
    lastInsertRowid: 0,
  }));
  const [table] = await readCatalog(undefined, true);
  const row = (number: number, region: string, tableVersion: string) =>
    ({ number, region, tableVersion }) as never;
  await expect(deleteRows(table!, [row(1, "A", "v1"), row(2, "B", "v2")])).rejects.toThrow();
  expect(vi.mocked(sdk.db.exec).mock.calls.length).toBe(0);
  expect(database.prepare('SELECT COUNT(*) AS n FROM "line items"').get()).toEqual({ n: 2 });
});

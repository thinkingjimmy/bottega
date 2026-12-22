/**
 * [INPUT]: CSV import and export against an isolated in-memory SQLite database.
 * [OUTPUT]: Checks typed storage round trips, size and key refusals, and generated columns.
 * [POS]: Unit tests for the Base CSV boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeSqlite from "node:sqlite";
import { expect, it, vi } from "vite-plus/test";
import { RowWriteError } from "../../core/model/base-values";
import { tableHasPrimaryKey, type BaseTable } from "../catalog";
import { sdk } from "../sdk";
import { exportCsv, importCsv } from "./csv";

vi.mock("../sdk", () => ({
  sdk: { db: { query: vi.fn(), exec: vi.fn(), migrate: vi.fn() }, ui: {} },
}));

function bindings(params: unknown[]) {
  return params.map((value) => (typeof value === "boolean" ? Number(value) : value)) as never[];
}

function mockDatabase(database: NodeSqlite.DatabaseSync) {
  vi.spyOn(sdk.db, "query").mockImplementation((async (sql: string, params: unknown[] = []) => {
    const statement = database.prepare(sql);
    statement.setReadBigInts(true);
    const rows = statement.all(...bindings(params)) as Record<string, unknown>[];
    return { rows, hasMore: false, tableVersion: "v1" };
  }) as never);
  vi.spyOn(sdk.db, "exec").mockImplementation(
    async (sql: string, params: unknown[] = [], extra?: { expectedChanges?: number }) => {
      const result = database.prepare(sql).run(...bindings(params));
      if (extra?.expectedChanges !== undefined && Number(result.changes) !== extra.expectedChanges)
        return { changes: 0, lastInsertRowid: 0, rejected: "missing_primary_key" };
      return { changes: Number(result.changes), lastInsertRowid: 0 };
    },
  );
  vi.spyOn(sdk.db, "migrate").mockImplementation(async ({ sql }: { sql: string }) => {
    database.exec(sql);
    return { version: "v2" } as never;
  });
}

const csvFile = (text: string, bytes?: number) => {
  const file = new File([text], "import.csv", { type: "text/csv" });
  if (bytes !== undefined) Object.defineProperty(file, "size", { value: bytes });
  return file;
};

function rowsOf(database: NodeSqlite.DatabaseSync, sql: string) {
  const statement = database.prepare(sql);
  return statement.all() as Record<string, unknown>[];
}

it("CSV import keeps integer, real, text, blob, and null storage types", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec("CREATE TABLE TypedValues (id INTEGER PRIMARY KEY, value ANY) STRICT");
  database.exec(`INSERT INTO TypedValues (value) VALUES (42), ('42'), (1.25), (X'0102FF'), (NULL)`);
  mockDatabase(database);
  const before = rowsOf(
    database,
    "SELECT typeof(value) AS t, quote(value) AS q FROM TypedValues ORDER BY id",
  );
  database.exec("DELETE FROM TypedValues");
  const table = {
    name: "TypedValues",
    columns: [
      { id: "id", name: "id", type: "INTEGER", primaryKey: true, notNull: true },
      { id: "value", name: "value", type: "ANY", primaryKey: false, notNull: false },
    ],
  } as unknown as BaseTable;
  const csv = "id,value\n1,42\n2,\"42\"\n3,1.25\n4,X'0102FF'\n5,\n";
  await importCsv(csvFile(csv), table);
  expect(
    rowsOf(database, "SELECT typeof(value) AS t, quote(value) AS q FROM TypedValues ORDER BY id"),
  ).toEqual(before);
});

it("a CSV above the size limit is refused before any database write", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  mockDatabase(database);
  await expect(
    importCsv(csvFile("a\n1\n", 11 * 1024 * 1024), { name: "Big", description: "Too large." }),
  ).rejects.toBeInstanceOf(RowWriteError);
  expect(
    vi.mocked(sdk.db.exec).mock.calls.length + vi.mocked(sdk.db.migrate).mock.calls.length,
  ).toBe(0);
});

it("importing into a table without a primary key is refused", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec("CREATE TABLE Keyless (label TEXT)");
  mockDatabase(database);
  const table = {
    name: "Keyless",
    columns: [{ id: "label", name: "label", type: "TEXT", primaryKey: false, notNull: false }],
  } as unknown as BaseTable;
  await expect(importCsv(csvFile("label\nx\n"), table)).rejects.toBeInstanceOf(RowWriteError);
  expect(rowsOf(database, "SELECT * FROM Keyless")).toEqual([]);
});

it("CSV import lets SQLite recompute generated columns", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`CREATE TABLE Prices (
    id INTEGER PRIMARY KEY, price REAL NOT NULL,
    total REAL GENERATED ALWAYS AS (price * 2) STORED
  )`);
  database.exec("INSERT INTO Prices (price) VALUES (15), (20)");
  mockDatabase(database);
  database.exec("DELETE FROM Prices");
  const table = {
    name: "Prices",
    columns: [
      { id: "id", name: "id", type: "INTEGER", primaryKey: true, notNull: true },
      { id: "price", name: "price", type: "REAL", primaryKey: false, notNull: false },
      {
        id: "total",
        name: "total",
        type: "REAL",
        primaryKey: false,
        notNull: false,
        generated: "price * 2",
      },
    ],
  } as unknown as BaseTable;
  await importCsv(csvFile("id,price,total\n1,15,30\n2,20,40\n"), table);
  expect(rowsOf(database, "SELECT id, price, total FROM Prices ORDER BY id")).toEqual([
    { id: 1, price: 15, total: 30 },
    { id: 2, price: 20, total: 40 },
  ]);
});

it("CSV export quotes text and renders typed values for a round trip", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec("CREATE TABLE Items (id INTEGER PRIMARY KEY, label TEXT, amount REAL)");
  database.exec("INSERT INTO Items VALUES (1, 'say \"hi\"', 1.5), (2, NULL, 42)");
  mockDatabase(database);
  let shared = "";
  sdk.ui.shareCsv = async (_name: string, text: string) => {
    shared = text;
  };
  const table = {
    name: "Items",
    columns: [
      { id: "id", name: "id", type: "INTEGER", primaryKey: true, notNull: true },
      { id: "label", name: "label", type: "TEXT", primaryKey: false, notNull: false },
      { id: "amount", name: "amount", type: "REAL", primaryKey: false, notNull: false },
    ],
  } as unknown as BaseTable;
  await exportCsv(table);
  const lines = shared.trimEnd().split("\r\n");
  expect(lines[0]).toBe('"id","label","amount"');
  expect(lines[1]).toBe('1,"say ""hi""",1.5');
  expect(lines[2]).toBe("2,,42.0");
});

it("a concurrent table change during export fails the export instead of mixing rows", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec("CREATE TABLE Items (id INTEGER PRIMARY KEY)");
  database.exec("INSERT INTO Items VALUES (1), (2)");
  mockDatabase(database);
  // Every page read reports a newer version, as a concurrent write would cause.
  let calls = 0;
  vi.spyOn(sdk.db, "query").mockImplementation((async () => {
    calls += 1;
    return { rows: [], hasMore: false, tableVersion: "v" + calls };
  }) as never);
  sdk.ui.shareCsv = async () => {};
  const table = {
    name: "Items",
    columns: [{ id: "id", name: "id", type: "INTEGER", primaryKey: true, notNull: true }],
  } as unknown as BaseTable;
  await expect(exportCsv(table)).rejects.toBeInstanceOf(RowWriteError);
});

it("tableHasPrimaryKey decides the read-only rule from the columns", () => {
  const keyed = {
    columns: [{ primaryKey: false }, { primaryKey: true }],
  } as unknown as BaseTable;
  const keyless = {
    columns: [{ primaryKey: false }, { primaryKey: false }],
  } as unknown as BaseTable;
  expect(tableHasPrimaryKey(keyed)).toBe(true);
  expect(tableHasPrimaryKey(keyless)).toBe(false);
});

it("CSV export and import round-trip by physical id and match SQLite ASCII case rules", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec('CREATE TABLE Clippings (id INTEGER PRIMARY KEY, title TEXT, "É" TEXT, "é" TEXT)');
  database.exec("INSERT INTO Clippings VALUES (1, 'Guide', 'upper', 'lower')");
  mockDatabase(database);
  let shared = "";
  sdk.ui.shareCsv = async (_name: string, text: string) => {
    shared = text;
  };
  const table = {
    name: "Clippings",
    columns: [
      {
        id: "id",
        name: "编号",
        type: "number",
        sqlType: "INTEGER",
        primaryKey: true,
        notNull: true,
      },
      {
        id: "title",
        name: "标题",
        type: "text",
        sqlType: "TEXT",
        primaryKey: false,
        notNull: false,
      },
      {
        id: "É",
        name: "Upper accent",
        type: "text",
        sqlType: "TEXT",
        primaryKey: false,
        notNull: false,
      },
      {
        id: "é",
        name: "Lower accent",
        type: "text",
        sqlType: "TEXT",
        primaryKey: false,
        notNull: false,
      },
    ],
  } as unknown as BaseTable;

  await exportCsv(table);
  expect(shared.split("\r\n")[0]).toBe('"id","title","É","é"');

  // Re-importing physical headers preserves distinct non-ASCII case columns and ignores display labels.
  database.exec("DELETE FROM Clippings");
  await importCsv(csvFile(shared), table);
  expect(rowsOf(database, 'SELECT id, title, "É", "é" FROM Clippings ORDER BY id')).toEqual([
    { id: 1, title: "Guide", É: "upper", é: "lower" },
  ]);

  // ASCII case-insensitive match resolves physical columns (TITLE -> title), while É stays distinct from é.
  await importCsv(csvFile('ID,TITLE,"É"\n2,"Notes","only-upper"\n'), table);
  expect(rowsOf(database, 'SELECT id, title, "É", "é" FROM Clippings ORDER BY id')).toEqual([
    { id: 1, title: "Guide", É: "upper", é: "lower" },
    { id: 2, title: "Notes", É: "only-upper", é: null },
  ]);
});

/**
 * [INPUT]: Base queries and writes backed by an isolated SQLite database.
 * [OUTPUT]: Checks page order, exact row identity, stale writes, and catalog refresh.
 * [POS]: Unit tests for the Base data layer.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Reads the example skill SQL template and runs an isolated node:sqlite database in tests.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { expect, it, vi } from "vite-plus/test";
import { baseRecordToken } from "@t3tools/contracts/baseRoutes";
import type { Attachment, SqlRow, SqlValue } from "../core/model/base-values";
import { encodeDraft } from "../ui/editors/CellFields";
import { columnCalculations } from "../core/model/views";
import { mergeAttachmentDelta, parseAttachmentCellStrict, saveRowChanges } from "./attachments";
import { readCatalog } from "./catalog";
import { addColumn, deleteRows, insertRow, saveField, updateRow } from "./mutations";
import { mapRows, pageRows } from "./queries";
import { findRecord, recordSearchPredicate } from "./records/search";
import { sdk, type TableSchema, type UpdateRowInput, type UpdateRowResult } from "./sdk";

vi.mock("./sdk", () => ({
  sdk: {
    db: { tables: vi.fn(), query: vi.fn(), exec: vi.fn(), updateRow: vi.fn(), migrate: vi.fn() },
    files: { put: vi.fn(), url: vi.fn((id: string) => `/files/${id}`) },
  },
}));

function bindings(params: SqlValue[]) {
  return params.map((value) => (typeof value === "boolean" ? Number(value) : value));
}

function mockQuery(
  database: NodeSqlite.DatabaseSync,
  options?: {
    tableId?: string;
    tableEpoch?: number;
    tableVersion?: () => string;
    revisionFor?: (row: SqlRow, index: number, offset: number) => string;
  },
) {
  return vi.spyOn(sdk.db, "query").mockImplementation(
    async <Row extends SqlRow>(
      sql: string,
      params: SqlValue[] = [],
      page?: {
        limit: number;
        offset?: number;
        withTableVersion?: string;
        withRecordIdentity?: string;
      },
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
      const slice = results.slice(offset, end);
      return {
        rows: slice,
        hasMore: results.length > end,
        ...(page?.withTableVersion ? { tableVersion: options?.tableVersion?.() ?? "v1" } : {}),
        ...(page?.withRecordIdentity
          ? {
              recordIdentity: {
                tableId: options?.tableId ?? `tbl:${page.withRecordIdentity}`,
                tableEpoch: options?.tableEpoch ?? 0,
                rowRevisions: slice.map((row, index) =>
                  options?.revisionFor ? options.revisionFor(row, index, offset) : "0:0",
                ),
              },
            }
          : {}),
      };
    },
  );
}

function mockSqliteUpdateRow(
  database: NodeSqlite.DatabaseSync,
  options?: {
    tableId?: string;
    revisions?: Map<string, string>;
    fieldKinds?: Map<string, string>;
    triggerConflict?: boolean;
  },
) {
  const quoteId = (name: string) => `"${name.replaceAll('"', '""')}"`;
  const toBind = (storage: string | undefined, value: SqlValue) => {
    if (typeof value === "boolean") return Number(value);
    if (storage === "integer" && typeof value === "string") return BigInt(value);
    return value;
  };
  return vi.spyOn(sdk.db, "updateRow").mockImplementation(async (input: UpdateRowInput) => {
    const expectedTableId = options?.tableId ?? `tbl:${input.table}`;
    if (input.tableId !== expectedTableId) {
      return { status: "row_identity_changed" } satisfies UpdateRowResult;
    }
    const keyClause = input.key
      .map(
        ({ column }) => `typeof(${quoteId(column)}) = ? AND ${quoteId(column)} COLLATE BINARY IS ?`,
      )
      .join(" AND ");
    const keyParams = input.key.flatMap(({ storage, value }) => [storage, toBind(storage, value)]);
    const exists = database
      .prepare(`SELECT 1 FROM ${quoteId(input.table)} WHERE ${keyClause} LIMIT 1`)
      .get(...keyParams);
    if (!exists) return { status: "row_not_found" } satisfies UpdateRowResult;

    const keyId = JSON.stringify(input.key);
    const liveRev = options?.revisions?.get(keyId) ?? "0:0";
    if (liveRev !== input.recordRevision) {
      return { status: "row_identity_changed" } satisfies UpdateRowResult;
    }

    for (const col of input.columns) {
      const liveIsAttachment = options?.fieldKinds?.get(col.column) === "attachment";
      const expectedKind = col.kind ?? "non_attachment";
      if (
        (expectedKind === "attachment" && !liveIsAttachment) ||
        (expectedKind === "non_attachment" && liveIsAttachment)
      ) {
        return { status: "field_type_changed" } satisfies UpdateRowResult;
      }
    }

    const setClause = input.columns.map(({ column }) => `${quoteId(column)} = ?`).join(", ");
    const setParams = input.columns.map(({ next }) => toBind(next.storage, next.value));
    const expClause = input.columns
      .map(({ column, expected }) =>
        expected.storage === "null"
          ? `typeof(${quoteId(column)}) = 'null' AND ${quoteId(column)} IS NULL`
          : `typeof(${quoteId(column)}) = ? AND ${quoteId(column)} COLLATE BINARY IS ?`,
      )
      .join(" AND ");
    const expParams = input.columns.flatMap(({ expected }) =>
      expected.storage === "null"
        ? []
        : [expected.storage, toBind(expected.storage, expected.value)],
    );

    if (options?.triggerConflict) {
      return { status: "trigger_conflict" } satisfies UpdateRowResult;
    }

    const { changes } = database
      .prepare(
        `UPDATE ${quoteId(input.table)} SET ${setClause} WHERE ${keyClause} AND ${expClause}`,
      )
      .run(...setParams, ...keyParams, ...expParams);
    if (Number(changes) === 0) return { status: "conflict" } satisfies UpdateRowResult;

    const cells = Object.fromEntries(
      input.columns.map(({ column, next }) => [
        column,
        {
          storage:
            next.storage ??
            (next.value === null
              ? ("null" as const)
              : typeof next.value === "number"
                ? Number.isInteger(next.value)
                  ? ("integer" as const)
                  : ("real" as const)
                : typeof next.value === "boolean"
                  ? ("integer" as const)
                  : ("text" as const)),
          value: typeof next.value === "boolean" ? Number(next.value) : next.value,
        },
      ]),
    );
    return {
      status: "updated",
      committed: {
        key: input.key,
        recordRevision: liveRev,
        cells,
      },
    } satisfies UpdateRowResult;
  });
}

const column = (name: string, type: string, primaryKey = false) => ({
  name,
  type,
  primaryKey,
  notNull: primaryKey,
});
const items: TableSchema = {
  name: "line items",
  tableId: "tbl:line items",
  description: "Expenses",
  columns: [
    column("number", "INTEGER", true),
    column("region", "TEXT", true),
    column("memo", "TEXT"),
  ],
  rowCount: 5,
};

const hashId = (hex: string, ext = "png") => `${hex.repeat(64).slice(0, 64)}.${ext}`;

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
  using _updateRow = mockSqliteUpdateRow(database);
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
  expect(stale?.tableId).toBe("tbl:line items");
  expect(stale?.recordRevision).toBe("0:0");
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

it("drops malformed views, resolves missing board columns, and preserves tableId and view display configs", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE _base_fields (table_name TEXT, column_name TEXT, kind TEXT, position INT, options TEXT);
    CREATE TABLE _base_views (id TEXT, table_name TEXT, name TEXT, kind TEXT, config TEXT, position INT);
    INSERT INTO _base_fields VALUES
      ('line items', 'region', 'select', 0, '[]'),
      ('line items', 'memo', 'old-kind', 1, 'invalid');
    INSERT INTO _base_views VALUES
      ('bad', 'line items', 'Bad', 'kanban', 'invalid', 0),
      ('board', 'line items', 'Board', 'kanban', '{"groupBy":"gone","cardTitle":"gone"}', 1),
      ('grid', 'line items', 'Grid', 'table', '{"rowHeight":"tall","mediaAspect":"16:9","orderColumn":"number"}', 2),
      ('wall', 'line items', 'Wall', 'gallery', '{"image":"memo","title":"region","sort":[{"column":"number","dir":"asc"}]}', 3),
      ('excerpt', 'line items', 'Excerpt', 'gallery', '{"title":"region","coverMode":"text","coverColumn":"memo"}', 4),
      ('cards', 'line items', 'Cards', 'gallery', '{"title":"region"}', 5);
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
      tableId: "tbl:line items",
      columns: [{ id: "region", type: "select" }, { id: "memo", type: "text" }, { id: "number" }],
      views: [
        { id: "board", config: { groupBy: "region", cardTitle: "memo" } },
        {
          id: "grid",
          kind: "table",
          config: { rowHeight: "tall", mediaAspect: "16:9", orderColumn: "number" },
        },
        {
          id: "wall",
          kind: "gallery",
          config: { image: "memo", title: "region", sort: [{ column: "number", dir: "asc" }] },
        },
        {
          id: "excerpt",
          kind: "gallery",
          config: { title: "region", coverMode: "text", coverColumn: "memo" },
        },
        {
          id: "cards",
          kind: "gallery",
          config: { title: "region" },
        },
      ],
    },
  ]);
  tables.mockResolvedValue([
    {
      ...items,
      tableId: "tbl:line items:v2",
      rowCount: 9,
      columns: items.columns.filter(({ name }) => name !== "memo").concat(column("title", "TEXT")),
    },
    ...meta,
  ]);
  expect(await readCatalog(before, false)).toMatchObject([
    { tableId: "tbl:line items:v2", rowCount: 9, views: before[0]!.views },
  ]);
  const changed = await readCatalog(before, true);
  expect(changed[0]?.columns.map(({ id }) => id)).toEqual(["region", "number", "title"]);
  expect(changed[0]?.views).toMatchObject([
    { id: "board", config: { groupBy: "region", cardTitle: "title" } },
    { id: "grid", config: { rowHeight: "tall", mediaAspect: "16:9", orderColumn: "number" } },
    { id: "wall", config: { sort: [{ column: "number", dir: "asc" }] } },
    { id: "excerpt", config: { coverMode: "text", coverColumn: "memo" } },
    { id: "cards", config: { title: "region" } },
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

it("binds recordRevision across Kanban lanes, grouped select tables, 501+ map pages with concurrent reread, and findRecord", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE places (id INTEGER PRIMARY KEY, status TEXT, location TEXT, note TEXT);
    CREATE TABLE _base_fields (table_name TEXT, column_name TEXT, kind TEXT, position INT, options TEXT);
    CREATE TABLE _base_views (id TEXT, table_name TEXT, name TEXT, kind TEXT, config TEXT, position INT);
    INSERT INTO _base_fields VALUES
      ('places', 'status', 'select', 0, '[{"value":"open","label":"Open"},{"value":"done","label":"Done"}]'),
      ('places', 'location', 'location', 1, '[]');
  `);
  const insert = database.prepare("INSERT INTO places VALUES (?, ?, ?, ?)");
  for (let i = 1; i <= 505; i += 1) {
    insert.run(
      i,
      i % 2 === 0 ? "done" : "open",
      JSON.stringify({ lat: 10 + i * 0.01, lng: 20 }),
      `Place ${i}`,
    );
  }
  const placesSchema: TableSchema = {
    name: "places",
    tableId: "tbl-places",
    description: "Locations",
    columns: [
      column("id", "INTEGER", true),
      column("status", "TEXT"),
      column("location", "TEXT"),
      column("note", "TEXT"),
    ],
    rowCount: 505,
  };
  const meta = ["_base_fields", "_base_views"].map((name) => ({
    name,
    description: "",
    columns: [],
    rowCount: 0,
  }));
  using _tables = vi.spyOn(sdk.db, "tables").mockResolvedValue([placesSchema, ...meta]);

  let mapCall = 0;
  const seenSql: string[] = [];
  using querySpy = vi.spyOn(sdk.db, "query").mockImplementation(
    async <Row extends SqlRow>(
      sql: string,
      params: SqlValue[] = [],
      page?: {
        limit: number;
        offset?: number;
        withTableVersion?: string;
        withRecordIdentity?: string;
      },
    ) => {
      seenSql.push(sql);
      const statement = database.prepare(sql);
      statement.setReadBigInts(true);
      const all = statement
        .all(...bindings(params))
        .map(
          (r) =>
            Object.fromEntries(
              Object.entries(r).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v]),
            ) as Row,
        );
      const offset = page?.offset ?? 0;
      const slice = all.slice(offset, offset + (page?.limit ?? all.length));
      const isMapQuery = sql.includes("json_valid");
      if (isMapQuery) mapCall += 1;
      // Simulate a concurrent version bump between map page 1 (call 1) and page 2 (call 2), then stable on retry (calls 3 & 4).
      const tableVersion = isMapQuery && mapCall === 1 ? "v1" : "v2";
      const epoch = isMapQuery && mapCall >= 2 ? 1 : 0;
      return {
        rows: slice,
        hasMore: offset + slice.length < all.length,
        ...(page?.withTableVersion ? { tableVersion } : {}),
        ...(page?.withRecordIdentity
          ? {
              recordIdentity: {
                tableId: "tbl-places",
                tableEpoch: epoch,
                rowRevisions: slice.map((r) => `${epoch}:${Number(r.id)}`),
              },
            }
          : {}),
      };
    },
  );

  const [table] = await readCatalog(undefined, true);

  // 1. Kanban lane query binds recordRevision even with lane predicate.
  const laneResult = await pageRows(table!, {}, 5, 0, {
    column: "status",
    storage: "text",
    value: "open",
  });
  expect(laneResult.rows[0]?.tableId).toBe("tbl-places");
  expect(laneResult.rows[0]?.recordRevision).toBe("0:1");

  // 2. Grouped table on declared select column avoids SELECT-list subqueries and binds recordRevision.
  const grouped = await pageRows(table!, { groupBy: "status" }, 5, 0);
  const groupedSql = seenSql.at(-1)!;
  expect(groupedSql).not.toMatch(/SELECT[^]*\(SELECT/i);
  expect(grouped.rows[0]?.tableId).toBe("tbl-places");
  expect(grouped.rows[0]?.recordRevision).toMatch(/^0:\d+$/);

  // 3. Map query over 505 rows detects page 1/page 2 version mismatch, rereads both pages, and binds the 501st record accurately.
  const mapped = await mapRows(table!, { location: "location", title: "note" });
  expect(mapCall).toBe(4);
  expect(mapped.rows).toHaveLength(505);
  expect(mapped.rows[0]?.recordRevision).toBe("1:1");
  expect(mapped.rows[500]?.values.id).toBe(501);
  expect(mapped.rows[500]?.tableId).toBe("tbl-places");
  expect(mapped.rows[500]?.recordRevision).toBe("1:501");

  // 3b. Map query also detects tableId mismatch between page 1 and page 2 and triggers a full reread.
  let idMismatchCalls = 0;
  querySpy.mockImplementationOnce(
    async <Row extends SqlRow>(
      sql: string,
      params: SqlValue[] = [],
      page?: { limit: number; offset?: number },
    ) => {
      idMismatchCalls += 1;
      const all = database.prepare(sql).all(...bindings(params)) as Row[];
      const offset = page?.offset ?? 0;
      const slice = all.slice(offset, offset + (page?.limit ?? all.length));
      return {
        rows: slice,
        hasMore: offset + slice.length < all.length,
        tableVersion: "v3",
        recordIdentity: {
          tableId: "tbl-places-old",
          tableEpoch: 1,
          rowRevisions: slice.map((r) => `1:${Number(r.id)}`),
        },
      };
    },
  );
  querySpy.mockImplementationOnce(
    async <Row extends SqlRow>(
      sql: string,
      params: SqlValue[] = [],
      page?: { limit: number; offset?: number },
    ) => {
      idMismatchCalls += 1;
      const all = database.prepare(sql).all(...bindings(params)) as Row[];
      const offset = page?.offset ?? 0;
      const slice = all.slice(offset, offset + (page?.limit ?? all.length));
      return {
        rows: slice,
        hasMore: offset + slice.length < all.length,
        tableVersion: "v3",
        recordIdentity: {
          tableId: "tbl-places-new",
          tableEpoch: 1,
          rowRevisions: slice.map((r) => `1:${Number(r.id)}`),
        },
      };
    },
  );
  const rereadByTableId = await mapRows(table!, { location: "location", title: "note" });
  expect(idMismatchCalls).toBe(2);
  expect(rereadByTableId.rows).toHaveLength(505);
  expect(rereadByTableId.rows[0]?.tableId).toBe("tbl-places");
  expect(rereadByTableId.rows[500]?.tableId).toBe("tbl-places");

  // 4. findRecord (RecordTarget) passes withRecordIdentity and binds recordRevision.
  const token = baseRecordToken([{ column: "id", storage: "integer", value: 42 }]);
  const found = await findRecord(table!, token);
  expect(found?.tableId).toBe("tbl-places");
  expect(found?.recordRevision).toBe("0:42");
  expect(querySpy.mock.calls.at(-1)?.[2]).toMatchObject({ withRecordIdentity: "places" });

  // 5. Null primary-key rows suppress page-level recordIdentity in ProjectDb; Base recovers identity for keyed rows on both pageRows and 502-row mapRows.
  {
    using nullPkDb = new NodeSqlite.DatabaseSync(":memory:");
    nullPkDb.exec(`
      CREATE TABLE null_places (id TEXT PRIMARY KEY, location TEXT, note TEXT);
      CREATE TABLE _base_fields (table_name TEXT, column_name TEXT, kind TEXT, position INT, options TEXT);
      CREATE TABLE _base_views (id TEXT, table_name TEXT, name TEXT, kind TEXT, config TEXT, position INT);
      INSERT INTO _base_fields VALUES ('null_places', 'location', 'location', 0, '[]');
    `);
    const ins = nullPkDb.prepare("INSERT INTO null_places VALUES (?, ?, ?)");
    ins.run(null, JSON.stringify({ lat: 10, lng: 20 }), "Null key row");
    for (let i = 1; i <= 501; i += 1) {
      ins.run(
        `k-${String(i).padStart(3, "0")}`,
        JSON.stringify({ lat: 10 + i * 0.01, lng: 20 }),
        `Keyed ${i}`,
      );
    }
    const nullPlacesSchema: TableSchema = {
      name: "null_places",
      tableId: "tbl-null-places",
      description: "Nullable PK",
      columns: [
        { name: "id", type: "TEXT", primaryKey: true, notNull: false },
        column("location", "TEXT"),
        column("note", "TEXT"),
      ],
      rowCount: 502,
    };
    vi.spyOn(sdk.db, "tables").mockResolvedValue([nullPlacesSchema, ...meta]);
    querySpy.mockImplementation(
      async <Row extends SqlRow>(
        sql: string,
        params: SqlValue[] = [],
        page?: {
          limit: number;
          offset?: number;
          withTableVersion?: string;
          withRecordIdentity?: string;
        },
      ) => {
        const statement = nullPkDb.prepare(sql);
        statement.setReadBigInts(true);
        const all = statement
          .all(...bindings(params))
          .map(
            (r) =>
              Object.fromEntries(
                Object.entries(r).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v]),
              ) as Row,
          );
        const offset = page?.offset ?? 0;
        const slice = all.slice(offset, offset + (page?.limit ?? all.length));
        const hasNullPk = slice.some((r) => r.id === null || r.id === undefined);
        return {
          rows: slice,
          hasMore: offset + slice.length < all.length,
          ...(page?.withTableVersion ? { tableVersion: "v-stable" } : {}),
          ...(page?.withRecordIdentity && !hasNullPk
            ? {
                recordIdentity: {
                  tableId: "tbl-null-places",
                  tableEpoch: 0,
                  rowRevisions: slice.map((r) => `0:${String(r.id)}`),
                },
              }
            : {}),
        };
      },
    );
    using _nullUpdate = mockSqliteUpdateRow(nullPkDb, {
      tableId: "tbl-null-places",
      revisions: new Map(
        Array.from({ length: 501 }, (_, i) => [
          JSON.stringify([
            { column: "id", storage: "text", value: `k-${String(i + 1).padStart(3, "0")}` },
          ]),
          `0:k-${String(i + 1).padStart(3, "0")}`,
        ]),
      ),
    });

    const [nullTable] = await readCatalog(undefined, true);
    const paged = await pageRows(nullTable!, {}, 5, 0);
    expect(paged.rows[0]?.key).toBeNull();
    expect(paged.rows[0]?.recordRevision).toBeUndefined();
    expect(paged.rows[1]?.tableId).toBe("tbl-null-places");
    expect(paged.rows[1]?.recordRevision).toBe("0:k-001");
    await updateRow(nullTable!, paged.rows[1]!, { note: "Updated valid row" });
    expect(
      (
        nullPkDb.prepare("SELECT note FROM null_places WHERE id = 'k-001'").get() as {
          note: string;
        }
      ).note,
    ).toBe("Updated valid row");

    // Stable 502-row map with null PK on page 1 succeeds without tableChanged and binds all 501 keyed rows.
    const mappedWithNull = await mapRows(nullTable!, { location: "location", title: "note" });
    expect(mappedWithNull.rows).toHaveLength(502);
    expect(mappedWithNull.rows[0]?.key).toBeNull();
    expect(mappedWithNull.rows[1]?.recordRevision).toBe("0:k-001");
    expect(mappedWithNull.rows[501]?.recordRevision).toBe("0:k-501");
  }
});

it("merges concurrent attachment changes across mixed-form retries, rejects trigger/type/identity conflicts, and rejects corrupt attachments", async () => {
  const attA: Attachment = { id: hashId("a"), name: "a.png", type: "image/png", size: 100 };
  const attB: Attachment = { id: hashId("b"), name: "b.png", type: "image/png", size: 200 };
  const attC: Attachment = { id: hashId("c"), name: "c.png", type: "image/png", size: 300 };

  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE entries (id INTEGER PRIMARY KEY, notes TEXT, media TEXT);
    CREATE TABLE _base_fields (table_name TEXT, column_name TEXT, kind TEXT, position INT, options TEXT);
    CREATE TABLE _base_views (id TEXT, table_name TEXT, name TEXT, kind TEXT, config TEXT, position INT);
    INSERT INTO _base_fields VALUES ('entries', 'media', 'attachment', 0, '[]');
    INSERT INTO entries VALUES (1, 'old notes', '${JSON.stringify([attA])}');
    INSERT INTO entries VALUES (2, 'corrupt row', '[{"id":"not-a-hash","name":"bad"},{"id":"${attA.id}","name":"a.png","type":"image/png","size":100}]');
  `);
  const entriesSchema: TableSchema = {
    name: "entries",
    tableId: "tbl-entries",
    description: "Entries",
    columns: [column("id", "INTEGER", true), column("notes", "TEXT"), column("media", "TEXT")],
    rowCount: 2,
  };
  const meta = ["_base_fields", "_base_views"].map((name) => ({
    name,
    description: "",
    columns: [],
    rowCount: 0,
  }));
  const revisions = new Map<string, string>();
  const fieldKinds = new Map<string, string>([["media", "attachment"]]);
  using _tables = vi.spyOn(sdk.db, "tables").mockResolvedValue([entriesSchema, ...meta]);
  using _query = mockQuery(database, {
    tableId: "tbl-entries",
    revisionFor: (row) =>
      revisions.get(JSON.stringify([{ column: "id", storage: "integer", value: row.id }])) ?? "0:0",
  });
  using updateSpy = mockSqliteUpdateRow(database, {
    tableId: "tbl-entries",
    revisions,
    fieldKinds,
  });

  const [table] = await readCatalog(undefined, true);
  const { rows } = await pageRows(table!, {}, 10, 0);
  const openingRow1 = rows[0]!;
  const openingCorrupt = rows[1]!;

  // 1. Mixed form (notes + remove A & add B) when another writer concurrently prepended C to media:
  // retries with the original tableId & recordRevision, merges to [C, B] without resurrecting A, and commits atomically.
  database.prepare("UPDATE entries SET media = ? WHERE id = 1").run(JSON.stringify([attC, attA]));
  const mergedResult = await saveRowChanges({
    table: table!,
    row: openingRow1,
    values: { notes: "updated notes", media: JSON.stringify([attB]) },
  });
  expect(updateSpy).toHaveBeenCalledTimes(2);
  expect(updateSpy.mock.calls[0]?.[0].recordRevision).toBe("0:0");
  expect(updateSpy.mock.calls[1]?.[0].recordRevision).toBe("0:0");
  expect(mergedResult.committed?.recordRevision).toBe("0:0");
  const afterMerge = database.prepare("SELECT notes, media FROM entries WHERE id = 1").get() as {
    notes: string;
    media: string;
  };
  expect(afterMerge.notes).toBe("updated notes");
  expect(JSON.parse(afterMerge.media)).toEqual([attC, attB]);

  // 2. Mixed form hitting trigger_conflict rolls back everything and does not retry.
  const refreshedRow1 = (await pageRows(table!, {}, 10, 0)).rows[0]!;
  updateSpy.mockClear();
  using _triggerSpy = mockSqliteUpdateRow(database, {
    tableId: "tbl-entries",
    revisions,
    fieldKinds,
    triggerConflict: true,
  });
  await expect(
    saveRowChanges({
      table: table!,
      row: refreshedRow1,
      values: { notes: "should roll back", media: JSON.stringify([attC, attB, attA]) },
    }),
  ).rejects.toMatchObject({ messageKey: "triggerConflict" });
  expect(_triggerSpy).toHaveBeenCalledTimes(1);
  expect(
    (database.prepare("SELECT notes FROM entries WHERE id = 1").get() as { notes: string }).notes,
  ).toBe("updated notes");
  _triggerSpy.mockRestore();

  // 3. Forward (attachment -> text) and reverse (text -> attachment) field type changes abort cleanly.
  using typeSpy = mockSqliteUpdateRow(database, {
    tableId: "tbl-entries",
    revisions,
    fieldKinds,
  });
  fieldKinds.set("media", "text");
  await expect(
    saveRowChanges({
      table: table!,
      row: refreshedRow1,
      values: { media: JSON.stringify([attC]) },
    }),
  ).rejects.toMatchObject({ messageKey: "fieldTypeChanged" });
  fieldKinds.set("media", "attachment");
  fieldKinds.set("notes", "attachment");
  await expect(
    saveRowChanges({
      table: table!,
      row: refreshedRow1,
      values: { notes: "plain text" },
    }),
  ).rejects.toMatchObject({ messageKey: "fieldTypeChanged" });
  fieldKinds.delete("notes");

  // 3b. Opening field kind preserved across a live client metadata refresh rejects incompatible saves before touching SQLite.
  typeSpy.mockClear();
  const refreshedTableMediaAsText = {
    ...table!,
    columns: table!.columns.map((col) =>
      col.id === "media" ? { ...col, type: "text" as const } : col,
    ),
  };
  await expect(
    saveRowChanges({
      table: refreshedTableMediaAsText,
      row: refreshedRow1,
      values: { media: JSON.stringify([attC]) },
      fieldKinds: { media: "attachment" },
    }),
  ).rejects.toMatchObject({ messageKey: "fieldTypeChanged" });
  expect(typeSpy).not.toHaveBeenCalled();

  // 3c. Duplicate attachment IDs cannot retry safely via ID-only diff under concurrent addition (aborts as recordChanged instead of resurrecting removed entry).
  {
    const dupA1: Attachment = { id: hashId("a"), name: "copy-1.png", type: "image/png", size: 100 };
    const dupA2: Attachment = { id: hashId("a"), name: "copy-2.png", type: "image/png", size: 100 };
    database
      .prepare("UPDATE entries SET media = ? WHERE id = 1")
      .run(JSON.stringify([dupA1, dupA2]));
    const dupOpening = (await pageRows(table!, {}, 10, 0)).rows[0]!;
    database
      .prepare("UPDATE entries SET media = ? WHERE id = 1")
      .run(JSON.stringify([attC, dupA1, dupA2]));
    typeSpy.mockClear();
    await expect(
      saveRowChanges({
        table: table!,
        row: dupOpening,
        values: { media: JSON.stringify([dupA1, attB]) },
      }),
    ).rejects.toMatchObject({ messageKey: "recordChanged" });
    expect(typeSpy).toHaveBeenCalledTimes(1);
    database
      .prepare("UPDATE entries SET notes = 'updated notes', media = ? WHERE id = 1")
      .run(JSON.stringify([attC, attB]));
  }

  // 4. Row identity change (same PK replaced -> newer revision) aborts cleanly.
  revisions.set(JSON.stringify([{ column: "id", storage: "integer", value: 1 }]), "0:1");
  await expect(
    saveRowChanges({
      table: table!,
      row: refreshedRow1,
      values: { notes: "stale identity" },
    }),
  ).rejects.toMatchObject({ messageKey: "rowIdentityChanged" });
  revisions.clear();

  // 4b. Mixed form where a non-attachment column also changed concurrently aborts without retrying.
  typeSpy.mockClear();
  database.prepare("UPDATE entries SET notes = 'third party edit' WHERE id = 1").run();
  await expect(
    saveRowChanges({
      table: table!,
      row: refreshedRow1,
      values: { notes: "my edit", media: JSON.stringify([attC, attB, attA]) },
    }),
  ).rejects.toMatchObject({ messageKey: "recordChanged" });
  expect(typeSpy).toHaveBeenCalledTimes(1);

  // 4c. Deleted row returns row_not_found -> recordDeleted immediately without retry.
  typeSpy.mockClear();
  const latestRow1 = (await pageRows(table!, {}, 10, 0)).rows[0]!;
  database.prepare("DELETE FROM entries WHERE id = 1").run();
  await expect(
    saveRowChanges({
      table: table!,
      row: latestRow1,
      values: { notes: "after delete" },
    }),
  ).rejects.toMatchObject({ messageKey: "recordDeleted" });
  expect(typeSpy).toHaveBeenCalledTimes(1);

  // 5. Corrupted attachment cell refuses to silently discard valid items and preserves original DB value.
  typeSpy.mockClear();
  const corruptBefore = (
    database.prepare("SELECT media FROM entries WHERE id = 2").get() as { media: string }
  ).media;
  await expect(
    saveRowChanges({
      table: table!,
      row: openingCorrupt,
      attachmentDeltas: { media: { add: [attB] } },
    }),
  ).rejects.toMatchObject({ messageKey: "invalidAttachmentCell" });
  expect(typeSpy).not.toHaveBeenCalled();
  expect(
    (database.prepare("SELECT media FROM entries WHERE id = 2").get() as { media: string }).media,
  ).toBe(corruptBefore);
  expect(() => parseAttachmentCellStrict("not-json", "media")).toThrow();
  expect(mergeAttachmentDelta([attA], { add: [attC], position: "prepend" })).toEqual([attC, attA]);
});

it("encodeDraft adopts server-verified attachment type/size and caches uploaded IDs across retries", async () => {
  const uploadedId = hashId("f", "flac");
  using putSpy = vi.spyOn(sdk.files, "put").mockResolvedValue({
    id: uploadedId,
    url: `/files/${uploadedId}`,
    type: "audio/flac",
    size: 4096,
  });
  const mediaColumn = {
    id: "media",
    name: "Media",
    type: "attachment" as const,
    sqlType: "TEXT",
    notNull: false,
    primaryKey: false,
    hidden: false,
    options: [],
  };
  // Browser claims generic/wrong MIME and different size; server metadata must win.
  const file = new File(["bytes"], "clip.flac", { type: "application/octet-stream" });
  const draft = { value: "[]", files: [file] };

  const firstEncoded = await encodeDraft(mediaColumn, draft, "Invalid");
  expect(JSON.parse(String(firstEncoded))).toEqual([
    { id: uploadedId, name: "clip.flac", type: "audio/flac", size: 4096 },
  ]);

  // Second save attempt with the same draft reuses the cached uploaded attachment without re-uploading.
  const secondEncoded = await encodeDraft(mediaColumn, draft, "Invalid");
  expect(secondEncoded).toBe(firstEncoded);
  expect(putSpy).toHaveBeenCalledTimes(1);

  // Refuses to overwrite a corrupted attachment cell.
  await expect(
    encodeDraft(mediaColumn, { value: "corrupt-json", files: [file] }, "Invalid"),
  ).rejects.toMatchObject({ messageKey: "invalidAttachmentCell" });
});

it("canonicalizes unpadded Base64 BLOB edits before calling sdk.db.updateRow", async () => {
  const blobTable = {
    name: "blobs",
    tableId: "tbl-blobs",
    description: "Blobs",
    rowCount: 1,
    columns: [
      {
        id: "id",
        name: "ID",
        type: "number" as const,
        sqlType: "INTEGER",
        notNull: true,
        primaryKey: true,
        hidden: false,
        options: [],
      },
      {
        id: "raw",
        name: "Raw",
        type: "text" as const,
        sqlType: "BLOB",
        notNull: false,
        primaryKey: false,
        hidden: false,
        options: [],
      },
    ],
    views: [],
  };
  const blobCalls: UpdateRowInput[] = [];
  using _blobSpy = vi.spyOn(sdk.db, "updateRow").mockImplementation(async (input) => {
    blobCalls.push(input);
    return {
      status: "updated",
      committed: {
        key: input.key,
        recordRevision: input.recordRevision,
        cells: { raw: { storage: "blob", value: "AQI=" } },
      },
    };
  });
  await saveRowChanges({
    table: blobTable,
    row: {
      id: '[{"column":"id","storage":"integer","value":1}]',
      tableId: "tbl-blobs",
      recordRevision: "0:0",
      key: [{ column: "id", storage: "integer", value: 1 }],
      values: { id: 1, raw: "AQI=" },
      snapshot: [
        { column: "id", storage: "integer", value: 1 },
        { column: "raw", storage: "blob", value: "AQI=" },
      ],
    },
    values: { raw: "AQI" },
  });
  expect(blobCalls[0]?.columns[0]?.next).toEqual({ storage: "blob", value: "AQI=" });
});

it("insertRow rejects opening fieldKinds that disagree with live column types before writing", async () => {
  using execSpy = vi.spyOn(sdk.db, "exec").mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  const liveTable = {
    name: "entries",
    tableId: "tbl-entries",
    description: "Entries",
    rowCount: 0,
    columns: [
      {
        id: "id",
        name: "ID",
        type: "number" as const,
        sqlType: "INTEGER",
        notNull: true,
        primaryKey: true,
        rowIdAlias: true,
        hidden: false,
        options: [],
      },
      {
        id: "media",
        name: "Media",
        type: "attachment" as const,
        sqlType: "TEXT",
        notNull: false,
        primaryKey: false,
        hidden: false,
        options: [],
      },
    ],
    views: [],
  };
  await expect(
    insertRow(liveTable, { media: "plain text" }, undefined, { media: "non_attachment" }),
  ).rejects.toMatchObject({ messageKey: "fieldTypeChanged" });
  expect(execSpy).not.toHaveBeenCalled();
});

it("readCatalog resolves _base_fields.label, defaults, and saveField saves or clears label without altering position", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE clippings (
      id INTEGER PRIMARY KEY,
      entry_type TEXT,
      title TEXT,
      url TEXT,
      raw_content TEXT,
      is_pinned BOOLEAN,
      created_at TEXT
    );
    CREATE TABLE _base_fields (
      table_name TEXT NOT NULL,
      column_name TEXT NOT NULL,
      kind TEXT NOT NULL,
      options TEXT,
      position INTEGER,
      hidden INTEGER NOT NULL DEFAULT 0,
      label TEXT,
      PRIMARY KEY (table_name, column_name)
    ) WITHOUT ROWID;
    CREATE TABLE _base_views (
      id TEXT PRIMARY KEY,
      table_name TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      config TEXT NOT NULL,
      position INTEGER NOT NULL
    );
    INSERT INTO _base_fields VALUES
      ('clippings', 'entry_type', 'select', '[{"value":"article","label":"Article"}]', 1, 0, 'Entry category'),
      ('clippings', 'raw_content', 'text', '[]', 4, 0, 'Original text');
  `);
  using _query = mockQuery(database);
  const clippingsSchema: TableSchema = {
    name: "clippings",
    tableId: "tbl:clippings",
    description: "Saved clippings",
    rowCount: 0,
    columns: [
      column("id", "INTEGER", true),
      column("entry_type", "TEXT"),
      column("title", "TEXT"),
      column("url", "TEXT"),
      column("raw_content", "TEXT"),
      column("is_pinned", "BOOLEAN"),
      column("created_at", "TEXT"),
    ],
  };
  const metaTables: TableSchema[] = ["_base_fields", "_base_views"].map((name) => ({
    name,
    description: "",
    columns: [],
    rowCount: 0,
  }));
  using _tables = vi.spyOn(sdk.db, "tables").mockResolvedValue([clippingsSchema, ...metaTables]);
  using _exec = vi.spyOn(sdk.db, "exec").mockImplementation(async (sql, params = []) => ({
    changes: Number(database.prepare(sql).run(...bindings(params)).changes),
    lastInsertRowid: 0,
  }));

  const [initial] = await readCatalog(undefined, true);
  expect(initial?.columns.map(({ id, name, label, type }) => ({ id, name, label, type }))).toEqual([
    { id: "entry_type", name: "Entry category", label: "Entry category", type: "select" },
    { id: "raw_content", name: "Original text", label: "Original text", type: "text" },
    { id: "id", name: "ID", label: undefined, type: "number" },
    { id: "title", name: "Title", label: undefined, type: "text" },
    { id: "url", name: "URL", label: undefined, type: "url" },
    { id: "is_pinned", name: "Is pinned", label: undefined, type: "checkbox" },
    { id: "created_at", name: "Created", label: undefined, type: "date" },
  ]);

  // Updating without a label preserves existing label and position.
  await saveField(initial!, {
    id: "raw_content",
    type: "text",
    hidden: true,
    options: [],
  });
  expect(
    database
      .prepare("SELECT label, position, hidden FROM _base_fields WHERE column_name = 'raw_content'")
      .get(),
  ).toEqual({ label: "Original text", position: 4, hidden: 1 });

  // Saving an explicit label updates it and preserves position; passing null clears it back to default.
  await saveField(initial!, {
    id: "raw_content",
    type: "text",
    hidden: false,
    options: [],
    label: "  Body  ",
  });
  expect(
    database
      .prepare("SELECT label, position FROM _base_fields WHERE column_name = 'raw_content'")
      .get(),
  ).toEqual({ label: "Body", position: 4 });

  await saveField(initial!, {
    id: "raw_content",
    type: "text",
    hidden: false,
    options: [],
    label: null,
  });
  const [afterClear] = await readCatalog(undefined, true);
  const clearedCol = afterClear?.columns.find(({ id }) => id === "raw_content");
  expect(clearedCol?.label).toBeUndefined();
  expect(clearedCol?.name).toBe("Raw content");
  expect(
    database.prepare("SELECT position FROM _base_fields WHERE column_name = 'raw_content'").get(),
  ).toEqual({ position: 4 });
});

it("infers project file columns conservatively, preserves explicit text overrides, validates drafts, and includes file columns in search and stats", async () => {
  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE skills (
      id INTEGER PRIMARY KEY,
      skill_path TEXT,
      file_path TEXT,
      doc_path TEXT,
      project_file TEXT,
      api_path TEXT,
      path TEXT
    );
    CREATE TABLE _base_fields (
      table_name TEXT NOT NULL,
      column_name TEXT NOT NULL,
      kind TEXT NOT NULL,
      options TEXT,
      position INTEGER,
      hidden INTEGER NOT NULL DEFAULT 0,
      label TEXT,
      PRIMARY KEY (table_name, column_name)
    ) WITHOUT ROWID;
    CREATE TABLE _base_views (
      id TEXT PRIMARY KEY,
      table_name TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      config TEXT NOT NULL,
      position INTEGER NOT NULL
    );
  `);
  const schemaFromDb = (): TableSchema[] => {
    const tableNames = (
      database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>
    ).map((row) => row.name);
    return tableNames.map((name) => {
      const cols = database.prepare(`PRAGMA table_info("${name}")`).all() as Array<{
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }>;
      return {
        name,
        tableId: `tbl-${name}`,
        description: name === "skills" ? "Project skills" : "",
        rowCount: 0,
        columns: cols.map((col) => ({
          name: col.name,
          type: col.type,
          notNull: col.notnull === 1,
          primaryKey: col.pk > 0,
        })),
      };
    });
  };
  using _query = mockQuery(database);
  using _tablesSpy = vi.spyOn(sdk.db, "tables").mockImplementation(async () => schemaFromDb());
  using _migrateSpy = vi.spyOn(sdk.db, "migrate").mockImplementation(async ({ sql }) => {
    database.exec(sql);
    return { id: 1 };
  });
  using _execSpy = vi.spyOn(sdk.db, "exec").mockImplementation(async (sql, params = []) => ({
    changes: Number(database.prepare(sql).run(...bindings(params)).changes),
    lastInsertRowid: 1,
  }));

  const [skills] = await readCatalog(undefined, true);
  expect(skills?.columns.map(({ id, type }) => [id, type])).toEqual([
    ["id", "number"],
    ["skill_path", "file"],
    ["file_path", "file"],
    ["doc_path", "file"],
    ["project_file", "file"],
    ["api_path", "text"],
    ["path", "text"],
  ]);

  // Search and column statistics include project file columns.
  const search = recordSearchPredicate(skills!, "SKILL.md");
  expect(search.text).toContain('"skill_path"');
  expect(columnCalculations("file")).toContain("mostCommon");

  // Explicitly adding a text column named script_path stays text on catalog reread instead of inferring file.
  await addColumn(skills!, "script_path", "text", []);
  const [afterAdd] = await readCatalog(undefined, true);
  expect(afterAdd?.columns.find((col) => col.id === "script_path")?.type).toBe("text");

  // encodeDraft normalizes valid relative paths, clears blanks, and rejects escapes.
  const fileColumn = skills!.columns.find((col) => col.id === "skill_path")!;
  expect(
    await encodeDraft(fileColumn, { value: "  ./.agents/skills/demo/SKILL.md  " }, "invalid"),
  ).toBe(".agents/skills/demo/SKILL.md");
  expect(await encodeDraft(fileColumn, { value: "   " }, "invalid")).toBeNull();
  await expect(encodeDraft(fileColumn, { value: "../secret.md" }, "invalid")).rejects.toThrow(
    "invalid",
  );
  await expect(encodeDraft(fileColumn, { value: "/etc/passwd" }, "invalid")).rejects.toThrow(
    "invalid",
  );
});

it("parses the storyboard-base skill SQL metadata into valid rich-media table and gallery views", async () => {
  const skillPath = NodePath.resolve(
    import.meta.dirname,
    "../../../../docs/bottega/examples/skills/storyboard-base/SKILL.md",
  );
  const skill = NodeFS.readFileSync(skillPath, "utf8");
  const sql = /```sql\n([\s\S]+?)\n```/.exec(skill)?.[1];
  expect(sql).toBeTruthy();

  using database = new NodeSqlite.DatabaseSync(":memory:");
  database.exec(sql!);

  const tableInfo = database.prepare("PRAGMA table_info(storyboard_launch_video)").all() as Array<{
    name: string;
    type: string;
    notnull: number;
    pk: number;
  }>;
  expect(tableInfo.length).toBeGreaterThan(0);

  using _query = mockQuery(database);
  const storyboardSchema: TableSchema = {
    name: "storyboard_launch_video",
    tableId: "tbl:storyboard_launch_video",
    description: "Storyboard for Launch Video",
    rowCount: 0,
    columns: tableInfo.map((info) => ({
      ...column(info.name, info.type || "TEXT", info.pk > 0),
      notNull: info.notnull > 0,
    })),
  };
  const meta = ["_base_fields", "_base_views"].map((name) => ({
    name,
    description: "",
    columns: [],
    rowCount: 0,
  }));
  using _tables = vi.spyOn(sdk.db, "tables").mockResolvedValue([storyboardSchema, ...meta]);

  const [table] = await readCatalog(undefined, true);
  expect(table).toBeDefined();
  expect(table!.columns.slice(0, 4).map((col) => [col.id, col.type])).toEqual([
    ["frame", "attachment"],
    ["category", "select"],
    ["content", "text"],
    ["duration_sec", "number"],
  ]);
  expect(table!.columns[1]?.options).toEqual([
    { value: "A-ROLL", label: "A-ROLL", color: "blue" },
    { value: "B-ROLL", label: "B-ROLL", color: "green" },
  ]);
  expect(table!.views).toEqual([
    {
      id: "storyboard_launch_video_table",
      name: "Storyboard",
      kind: "table",
      config: {
        rowHeight: "tall",
        hiddenColumns: ["id", "position"],
        sort: [{ column: "position", dir: "asc" }],
      },
    },
    {
      id: "storyboard_launch_video_gallery",
      name: "Gallery",
      kind: "gallery",
      config: {
        image: "frame",
        title: "content",
        fields: ["category", "method", "duration_sec"],
        sort: [{ column: "position", dir: "asc" }],
      },
    },
  ]);

  const tableView = table!.views[0];
  expect(tableView?.kind).toBe("table");
  const visible = table!.columns.filter(
    (col) =>
      !col.hidden &&
      !(tableView?.kind === "table" && tableView.config.hiddenColumns?.includes(col.id)),
  );
  // Only duration_sec stays a visible number column so the table summary sums total duration only.
  expect(visible.filter((col) => col.type === "number").map((col) => col.id)).toEqual([
    "duration_sec",
  ]);
});

/**
 * [INPUT]: Synthetic datasets backed by real project and App workers.
 * [OUTPUT]: Checks field ceilings, event windows, snapshot paging and all-or-nothing writes.
 * [POS]: Exercises the restricted worker protocol through the normal service locks.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeSqlite from "node:sqlite";
import * as Option from "effect/Option";
import { make as makeProject } from "../../projectDb/ProjectDb.ts";
import { baseAnswer } from "./BaseAccessService.ts";
import { expect, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as FileSystem from "effect/FileSystem";
import { runMigrations } from "../../persistence/Migrations.ts";
import { fixture, projectId } from "../../projectDb/ProjectDb.process-fixture.ts";
import type { SourceInput, Batch } from "../../projectDb/worker/BaseSource.ts";
import { make as makeAppData } from "../appData/AppDataService.ts";
import { covers, dateBuckets, resolvePlan } from "./scope.ts";

const now = Date.parse("2026-12-30T04:55:00Z");
const base = { app: false, x: false, now };
const zone = "America/New_York";

it("uses the source calendar, including both DST boundaries", () => {
  for (const [date, hours] of [
    ["2026-03-08", 23],
    ["2026-11-01", 25],
  ] as const) {
    const [day] = dateBuckets({ start: date, end: date }, now, now, zone, null)!;
    expect(Date.parse(day!.end) - Date.parse(day!.start)).toBe(hours * 3_600_000);
  }
});

it("matches calendar dates by day and timestamps by the source time zone", async () => {
  await using db = await fixture();
  await db.migrate("dates", "CREATE TABLE entries(id INTEGER PRIMARY KEY, recorded TEXT)", [
    { name: "entries", description: "Entries" },
  ]);
  await db.exec(`INSERT INTO entries VALUES
    (1,'2026-12-28'),(2,'2026-12-29'),(3,'2026-12-30'),
    (4,'2026-12-29T00:00:00.000Z'),(5,'2026-12-30T00:00:00.000Z'),(6,NULL)`);
  const read = (args: Partial<SourceInput>) =>
    db.run((s) => s.accessBase(projectId, { ...base, action: "query", ...args }));
  const catalog = await read({ action: "catalog" });
  const table = catalog.tables[0]!;
  const noon = Date.parse("2026-12-29T12:00:00Z");
  for (const [timeZone, timestamp] of [
    ["UTC", 4],
    [zone, 5],
    ["Asia/Tokyo", 4],
  ] as const) {
    const plan = resolvePlan(
      { ...catalog, timeZone },
      table,
      { date: "today", dateField: "recorded", fields: ["id"] },
      noon,
      noon,
    );
    expect((await read({ plan })).rows).toEqual([{ id: 2 }, { id: timestamp }]);
  }
  const totals = resolvePlan(
    { ...catalog, timeZone: zone },
    table,
    {
      date: { start: "2026-12-28", end: "2026-12-29" },
      dateField: "recorded",
      aggregate: { group: "recorded", fn: "count" },
    },
    noon,
    noon,
  );
  expect((await read({ plan: totals })).rows.map((row) => row.category)).toEqual([
    "2026-12-28",
    "2026-12-29",
    "2026-12-29T00:00:00.000Z",
    "2026-12-30T00:00:00.000Z",
  ]);
});

it("lets a table without a primary key return a bounded result but never invents record identities", async () => {
  await using db = await fixture();
  await db.migrate("no_key", "CREATE TABLE notes(topic TEXT NOT NULL)", [
    { name: "notes", description: "Notes" },
  ]);
  await db.exec("INSERT INTO notes VALUES ('Lake'), ('Rain')");
  const read = (args: Partial<SourceInput>) =>
    db.run((s) => s.accessBase(projectId, { ...base, action: "query", ...args }));
  const catalog = await read({ action: "catalog" });
  const table = catalog.tables[0]!;
  const plan = resolvePlan(catalog, table, {}, now, now);
  expect((await read({ plan })).keys).toEqual([null, null]);
  await expect(read({ plan, limit: 1 })).rejects.toThrow();
  expect(() => resolvePlan(catalog, table, {}, now, now, [{ key: "1", revision: 0 }])).toThrow();
  const aggregate = resolvePlan(
    catalog,
    table,
    { aggregate: { group: "topic", fn: "count" } },
    now,
    now,
  );
  const response = await read({ plan: aggregate });
  expect(response.rows).toHaveLength(2);
  expect(response.keys).toEqual([]);
});

it("shares project grid identities and applies the chart's exact measure and empty filter", async () => {
  await using db = await fixture();
  await db.migrate(
    "grid",
    "CREATE TABLE expenses(topic TEXT, id INTEGER, amount REAL, note TEXT, PRIMARY KEY(id,topic))",
    [{ name: "expenses", description: "Expenses" }],
  );
  await db.exec("INSERT INTO expenses VALUES ('A',1,4,''),('A',2,NULL,NULL),('A',3,7,'misc')");
  const grid = await db.run((s) =>
    s.query({
      projectId,
      sql: "SELECT * FROM expenses WHERE id = 2",
      withRecordIdentity: "expenses",
      withBaseRecords: true,
    }),
  );
  const run = (args: Partial<SourceInput>) =>
    db.run((s) => s.accessBase(projectId, { ...base, action: "query", ...args }));
  const catalog = await run({ action: "catalog" });
  const table = catalog.tables[0]!;
  const records = grid.recordIdentity?.records;
  expect(records).toHaveLength(1);
  const plan = resolvePlan(catalog, table, { fields: ["id"] }, now, now, records);
  expect((await run({ plan })).rows).toEqual([{ id: 2 }]);
  await db.exec("INSERT OR REPLACE INTO expenses VALUES ('A',2,NULL,'')");
  expect((await run({ plan })).rows).toEqual([]);
  for (const [fn, op, amount] of [
    ["count", "empty", 1],
    ["avg", "notEmpty", 7],
  ] as const) {
    const chart = resolvePlan(
      catalog,
      table,
      {
        filters: [{ field: "note", op, value: null }],
        aggregate: { group: "topic", field: "amount", fn },
      },
      now,
      now,
    );
    expect((await run({ plan: chart })).rows).toEqual([{ category: "A", amount }]);
  }
});

it("refuses conflicting distinct and aggregate measures before approval", async () => {
  await using db = await fixture();
  await db.migrate(
    "init",
    "CREATE TABLE sales(id INTEGER PRIMARY KEY, customer TEXT, total REAL)",
    [{ name: "sales", description: "Sales" }],
  );
  const catalog = await db.run((s) => s.accessBase(projectId, { ...base, action: "catalog" }));
  for (const fn of ["count", "sum", "avg"] as const) {
    expect(() =>
      resolvePlan(
        catalog,
        catalog.tables[0]!,
        {
          distinct: "customer",
          aggregate: { group: "id", field: fn === "count" ? "total" : "customer", fn },
        },
        now,
        now,
      ),
    ).toThrow();
  }
});

it("filters before paging, binds revisions and refuses inferred detail or a different aggregate", async () => {
  await using db = await fixture();
  await db.migrate(
    "init",
    "CREATE TABLE expenses(id INTEGER PRIMARY KEY, amount INTEGER NOT NULL, category TEXT NOT NULL);CREATE TABLE notes(id INTEGER PRIMARY KEY)",
    [
      { name: "expenses", description: "Expenses" },
      { name: "notes", description: "Notes" },
    ],
  );
  await db.exec("INSERT INTO expenses VALUES (1,3,'a'),(2,8,'a'),(3,5,'b')");
  const read = (args: Partial<SourceInput>) =>
    db.run((s) => s.accessBase(projectId, { ...base, action: "query", ...args }));
  const catalog = await read({ action: "catalog" });
  expect(catalog.tables.map((t) => t.name)).toEqual(["expenses", "notes"]);
  const table = catalog.tables[0]!;
  const plan = resolvePlan(
    catalog,
    table,
    { fields: ["amount", "category"], sort: [{ field: "amount", desc: true }] },
    now,
    now,
  );
  const page = await read({ plan, limit: 1 });
  expect(page.rows).toEqual([{ amount: 8, category: "a" }]);
  expect(
    (await read({ plan: { ...plan, query: { ...plan.query, search: "b" } }, limit: 1 })).rows,
  ).toEqual([{ amount: 5, category: "b" }]);
  const summary = resolvePlan(
    catalog,
    table,
    { aggregate: { group: "category", fn: "sum", field: "amount" } },
    now,
    now,
  );
  expect((await read({ plan: summary })).rows).toEqual([
    { category: "a", amount: 11 },
    { category: "b", amount: 5 },
  ]);
  const distinct = {
    distinct: "category",
    aggregate: { group: "category", fn: "count" as const, field: "category" },
  };
  const unique = resolvePlan(catalog, table, distinct, now, now);
  expect((await read({ plan: unique })).rows).toEqual([
    { category: "a", amount: 1 },
    { category: "b", amount: 1 },
  ]);
  expect(covers(summary, plan)).toBe(false);
  expect(
    covers(summary, {
      ...summary,
      query: { ...summary.query, filters: [{ field: "amount", op: "gt", value: 4 }] },
    }),
  ).toBe(false);
  const selected = { ...plan, records: [page.keys[0]!] };
  expect((await read({ plan: selected })).rows).toEqual(page.rows);
  await db.exec("DELETE FROM expenses WHERE id=2");
  await db.exec("INSERT INTO expenses VALUES(2,9,'a')");
  expect((await read({ plan: selected })).rows).toEqual([]);
  await expect(read({ plan, cursor: page.cursor! })).rejects.toMatchObject({
    code: "base_cursor_invalid",
  });
  await expect(
    read({ plan: { ...plan, query: { ...plan.query, sort: [{ field: "id", desc: true }] } } }),
  ).rejects.toThrow();
  await expect(db.query("SELECT * FROM _bottega_base_write_ops")).rejects.toThrow();
});

it("retires only the replaced field through a managed migration, even after reopen", async () => {
  await using db = await fixture();
  const tables = [{ name: "books", description: "Books" }];
  await db.migrate(
    "books",
    "CREATE TABLE books(id INTEGER PRIMARY KEY, title TEXT, notes TEXT)",
    tables,
  );
  const read = (args: Partial<SourceInput>) =>
    db.run((s) => s.accessBase(projectId, { ...base, action: "catalog", ...args }));
  const catalog = await read({});
  const table = catalog.tables[0]!;
  const initial = (field: string) => resolvePlan(catalog, table, { fields: [field] }, now, now);
  await db.migrate(
    "replace_notes",
    "ALTER TABLE books DROP COLUMN notes; ALTER TABLE books ADD COLUMN notes TEXT",
    tables,
  );
  const current = (await read({})).tables[0]!;
  expect(current.fields[2]!.id).not.toEqual(table.fields[2]!.id);
  expect(current.fields[1]!.id).toEqual(table.fields[1]!.id);
  await expect(read({ action: "query", plan: initial("notes") })).rejects.toThrow();
  expect((await read({ action: "query", plan: initial("title") })).rows).toEqual([]);
  await db.restart();
  expect((await read({})).tables[0]!.fields).toEqual(current.fields);
});

it("limits dependencies to the exact approved predicate and ordering", async () => {
  await using db = await fixture();
  await db.migrate(
    "init",
    "CREATE TABLE expenses(id INTEGER PRIMARY KEY, title TEXT, amount INTEGER)",
    [{ name: "expenses", description: "Expenses" }],
  );
  const catalog = await db.run((s) => s.accessBase(projectId, { ...base, action: "catalog" }));
  const fixed = {
    fields: ["title"],
    filters: [{ field: "amount", op: "gt" as const, value: 0 }],
    sort: [{ field: "amount", desc: true }],
  };
  const plan = (q: Parameters<typeof resolvePlan>[2]) =>
    resolvePlan(catalog, catalog.tables[0]!, q, now, now);
  const grant = plan(fixed);
  expect(covers(grant, grant)).toBe(true);
  expect(
    covers(
      grant,
      plan({ ...fixed, filters: [...fixed.filters, { field: "amount", op: "gt", value: 7 }] }),
    ),
  ).toBe(false);
  expect(covers(grant, plan({ ...fixed, sort: [{ field: "amount", desc: false }] }))).toBe(false);
  expect(
    covers(
      grant,
      plan({ ...fixed, filters: [...fixed.filters, { field: "title", op: "eq", value: "Book" }] }),
    ),
  ).toBe(true);
});

it("records one atomic batch across a restart, rolls back conflicts and invalidates stale previews", async () => {
  await using db = await fixture();
  await db.create();
  const read = (args: Partial<SourceInput>) =>
    db.run((s) => s.accessBase(projectId, { ...base, action: "query", ...args }));
  const catalog = await read({ action: "catalog" });
  const plan = resolvePlan(catalog, catalog.tables[0]!, {}, now, now);
  const batch: Batch = {
    operationId: "insert",
    digest: "d",
    kind: "insert",
    expires: Number.MAX_SAFE_INTEGER,
    snapshot: catalog.snapshot,
    changes: [{ values: { amount: 4 } }, { values: { amount: 8 } }],
  };
  const commit = (b: Batch) => read({ action: "commit", plan, batch: b });
  await expect(
    commit({ ...batch, changes: [{ values: { amount: 3 } }, { values: { amount: null } }] }),
  ).rejects.toThrow();
  expect((await db.query("SELECT * FROM expenses")).rows).toHaveLength(0);
  expect((await commit(batch)).receipt?.count).toBe(2);
  await db.restart();
  expect((await commit(batch)).receipt?.count).toBe(2);
  await expect(commit({ ...batch, digest: "changed" })).rejects.toThrow();
  const page = await read({ plan });
  expect(page.rows).toHaveLength(2);
  const update: Batch = {
    ...batch,
    kind: "update",
    operationId: "change",
    snapshot: page.snapshot,
    changes: page.keys.map((record, i) => ({
      record: record!,
      before: page.rows[i]!,
      values: { amount: 12 },
    })),
  };
  await db.exec("UPDATE expenses SET amount=9 WHERE id=2");
  await expect(commit(update)).rejects.toThrow();
  const current = await read({ plan });
  expect(current.rows.map((r) => r.amount)).toEqual([4, 9]);
  const revised = {
    ...update,
    operationId: "new",
    snapshot: current.snapshot,
    changes: update.changes.map((change, i) => ({ ...change, before: current.rows[i]! })),
  };
  expect((await commit(revised)).receipt?.count).toBe(2);
  expect((await read({ plan })).rows.map((r) => r.amount)).toEqual([12, 12]);
  const cancelled = { ...batch, operationId: "cancel" };
  expect((await read({ action: "cancel", plan, batch: cancelled })).receipt?.status).toBe(
    "cancelled",
  );
  expect((await commit(cancelled)).receipt?.status).toBe("cancelled");
});

it.effect(
  "checks installation, excludes private tables and counts a post once per local day or once per author window",
  () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const sql = yield* SqlClient.SqlClient;
      const fs = yield* FileSystem.FileSystem;
      const rootDir = yield* fs.makeTempDirectoryScoped({ prefix: "base-x-" });
      const app = yield* makeAppData({ rootDir, retentionIntervalMs: 0, nowMs: () => now });
      const { dataId } = yield* app.create({ appId: "x-reader", name: "Reading", timeZone: zone });
      const access = (args: Partial<SourceInput>) =>
        app.accessBase(dataId, { ...base, action: "query", ...args });
      expect(yield* Effect.isFailure(access({ action: "catalog" }))).toBe(true);
      yield* sql`INSERT INTO bottega_base_app_origins VALUES(${dataId},'x-reader','thinkingjimmy/bottega-x','v1.2.0')`;
      yield* app.migrate({
        dataId,
        source: "app:x-reader",
        name: "001_x_history_init",
        tables: [
          { name: "x_history", description: "Posts" },
          { name: "x_views", description: "Events" },
        ],
        sql: `CREATE TABLE x_history(post_id TEXT PRIMARY KEY, handle TEXT, author_name TEXT, body TEXT, is_partial INTEGER, quote_handle TEXT, quote_body TEXT, quote_url TEXT, repost_context TEXT, url TEXT, first_seen_at TEXT, last_seen_at TEXT, view_count INTEGER);
      CREATE TABLE x_views(event_id TEXT PRIMARY KEY,post_id TEXT REFERENCES x_history(post_id) ON DELETE CASCADE,seen_at TEXT NOT NULL);`,
      });
      const obsolete = yield* Effect.flip(access({ action: "catalog" }));
      expect(obsolete.code).toBe("base_upgrade_required");
      // X 1.2 records the source calendar at initialization. A retention policy
      // only exists after the user changes how long to keep their history.
      yield* app.migrate({
        dataId,
        source: "app:x-reader",
        name: "fixture_history_state",
        tables: [{ name: "x_history_state", description: "Private settings" }],
        sql: `CREATE TABLE x_history_state(id INTEGER PRIMARY KEY, time_zone TEXT NOT NULL, keep_days INTEGER, max_posts INTEGER);
          INSERT INTO x_history_state(id,time_zone) VALUES(1,'${zone}');`,
      });
      const add = (post: string, events: string[]) =>
        app.transaction({
          dataId,
          source: "app",
          steps: [
            {
              sql: "INSERT INTO x_history(post_id,handle,body,is_partial,last_seen_at,first_seen_at,view_count) VALUES(?,'alice',?,1,?,?,?)",
              params: [post, post, events[events.length - 1]!, events[0]!, events.length],
            },
            ...events.map((e, i) => ({
              sql: "INSERT INTO x_views VALUES(?,?,?)",
              params: [post + i, post, e],
            })),
          ],
        });
      yield* add("A", ["2026-12-29T04:59:00.000Z", "2026-12-29T05:01:00.000Z"]);
      yield* add("B", ["2026-12-29T22:00:00.000Z", "2026-12-30T04:50:00.000Z"]);
      const defaults = yield* access({ action: "catalog" });
      expect(defaults.tables.map((t) => [t.name, t.events])).toEqual([["x_history", true]]);
      expect(defaults.keepDays).toBeNull();
      const initialPlan = resolvePlan(
        defaults,
        defaults.tables[0]!,
        { date: "today" },
        now,
        now + 600_000,
      );
      expect((yield* access({ plan: initialPlan })).rows).toHaveLength(2);
      expect((yield* app.getMetadata({ dataId })).retentionPolicy).toBeNull();
      const policy = {
        table: "x_history",
        keyColumn: "post_id",
        timeColumn: "last_seen_at",
        eventsTable: "x_views",
        eventsKeyColumn: "post_id",
        eventsTimeColumn: "seen_at",
        timeZone: zone,
        keepDays: null,
        maxRows: null,
      };
      const preview = yield* app.previewRetentionPolicy({ dataId, policy });
      yield* app.applyRetentionPolicy({
        dataId,
        policy,
        source: "user",
        expectedDayKey: preview.dayKey,
        expectedDataVersion: preview.dataVersion,
      });
      const catalog = yield* access({ action: "catalog" });
      expect(catalog.tables.map((t) => t.name)).toEqual(["x_history"]);
      const table = catalog.tables[0]!;
      const plan = resolvePlan(catalog, table, { date: "today" }, now, now + 600_000);
      expect(
        resolvePlan(catalog, table, { date: "today", distinct: "post" }, now, now + 600_000),
      ).toEqual(plan);
      expect(() =>
        resolvePlan(catalog, table, { date: "today", distinct: "view_count" }, now, now),
      ).toThrow();
      const posts = resolvePlan(
        catalog,
        table,
        {
          date: "today",
          distinct: "post_id",
          aggregate: { group: "handle", field: "post_id", fn: "count" },
        },
        now,
        now,
      );
      expect(posts.query.aggregate).toEqual({ group: "handle", fn: "count" });
      yield* app.migrate({
        dataId,
        source: "app:x-reader",
        name: "004_x_library",
        tables: ["x_opened", "x_bookmarks", "x_likes", "x_private"].map((name) => ({
          name,
          description: name,
        })),
        sql: `CREATE TABLE x_opened(account TEXT,post_id TEXT,first_opened_at TEXT,last_opened_at TEXT,open_count INTEGER, PRIMARY KEY(account,post_id));
             CREATE TABLE x_bookmarks(account TEXT,post_id TEXT,saved_at TEXT, PRIMARY KEY(account,post_id));
             CREATE TABLE x_likes(account TEXT,post_id TEXT,saved_at TEXT,private_note TEXT, PRIMARY KEY(account,post_id));
             CREATE TABLE x_private(token TEXT);
             INSERT INTO x_likes VALUES('alice','A','2026-12-29T05:00:00.000Z','private'),
               ('alice','B','2026-12-29T04:59:59.999Z','private'),('bob','A','2026-12-29T05:00:00.000Z','private'),
               ('alice','C',NULL,'private');
             INSERT INTO x_opened VALUES('alice','A','2026-12-29T15:00:00.000Z','2026-12-29T15:00:00.000Z',3);`,
      });
      const library = yield* access({ action: "catalog" });
      expect(library.tables.map((t) => t.name)).toEqual([
        "x_bookmarks",
        "x_history",
        "x_likes",
        "x_opened",
      ]);
      expect(library.tables.every((t) => !t.editable)).toBe(true);
      const opened = library.tables.find((t) => t.name === "x_opened")!;
      const likes = library.tables.find((t) => t.name === "x_likes")!;
      expect(likes.fields.map((field) => field.name)).toEqual(["account", "post_id", "saved_at"]);
      const likePlan = resolvePlan(library, likes, {}, now, now);
      const distinctLikes = resolvePlan(
        library,
        likes,
        {
          fields: ["post_id"],
          search: "A",
          distinct: "account",
          aggregate: { group: "post_id", fn: "count" },
        },
        now,
        now,
      );
      expect((yield* access({ plan: distinctLikes })).rows).toEqual([{ category: "A", amount: 2 }]);
      expect(
        covers(
          distinctLikes,
          resolvePlan(
            library,
            likes,
            {
              ...distinctLikes.query,
              fields: ["account"],
            },
            now,
            now,
          ),
        ),
      ).toBe(false);
      const bookmarks = library.tables.find((t) => t.name === "x_bookmarks")!;
      const bookmarkPlan = resolvePlan(library, bookmarks, {}, now, now);
      expect(covers(plan, likePlan)).toBe(false);
      expect(covers(plan, bookmarkPlan)).toBe(false);
      expect(covers(likePlan, bookmarkPlan)).toBe(false);
      const mine = {
        fields: ["post_id"],
        filters: [{ field: "account", op: "eq", value: "alice" }],
      } as const;
      const today = { ...mine, date: "today", dateField: "saved_at" } as const;
      const myLikes = resolvePlan(library, likes, today, now, now);
      expect((yield* access({ plan: myLikes })).rows).toEqual([{ post_id: "A" }]);
      expect(
        covers(myLikes, resolvePlan(library, likes, { ...today, filters: [] }, now, now)),
      ).toBe(false);
      expect(
        covers(myLikes, resolvePlan(library, likes, { ...today, date: "all" }, now, now)),
      ).toBe(false);
      const yesterday = resolvePlan(
        { ...library, keepDays: 1 },
        likes,
        { ...today, date: "yesterday" },
        now,
        now,
      );
      expect(yesterday.days?.[0]?.available).toBe(true);
      expect((yield* access({ plan: yesterday })).rows).toEqual([{ post_id: "B" }]);
      expect(() => resolvePlan(library, likes, { date: "today" }, now, now)).toThrow();
      expect(() =>
        resolvePlan(
          library,
          likes,
          { date: "today", dateField: "saved_at", aggregate: { group: "@viewed", fn: "count" } },
          now,
          now,
        ),
      ).toThrow();
      expect(() => resolvePlan(library, likes, { fields: ["private_note"] }, now, now)).toThrow();
      const summaryPlan = resolvePlan(
        library,
        opened,
        {
          date: "today",
          dateField: "last_opened_at",
          aggregate: { group: "account", fn: "sum", field: "open_count" },
        },
        now,
        now,
      );
      const details = resolvePlan(library, opened, {}, now, now);
      expect(covers(plan, details)).toBe(false);
      expect(covers(details, summaryPlan)).toBe(false);
      expect(covers(summaryPlan, details)).toBe(false);
      expect((yield* access({ plan: summaryPlan })).rows).toEqual([
        { category: "alice", amount: 3 },
      ]);
      expect(yield* Effect.isFailure(access({ plan: { ...plan, tableId: opened.id } }))).toBe(true);
      expect(
        (yield* app.get({ dataId })).tables
          .filter((t) => !t.hidden)
          .map((t) => t.name)
          .sort(),
      ).toEqual(["x_bookmarks", "x_history", "x_likes", "x_opened"]);
      const before = yield* app.get({ dataId });
      expect(table.editable).toBe(false);
      expect(table.fields.some((field) => field.writable)).toBe(false);
      expect(
        yield* Effect.isFailure(
          access({
            action: "commit",
            plan,
            batch: {
              kind: "insert",
              operationId: "x-write",
              digest: "intent",
              snapshot: catalog.snapshot,
              expires: Number.MAX_SAFE_INTEGER,
              changes: [{ values: { post_id: "C", body: "Must not be written" } }],
            },
          }),
        ),
      ).toBe(true);
      const result = yield* access({ plan });
      expect(result.rows.map((r) => r.body)).toEqual(["B", "A"]);
      expect(result.rows[0]).not.toHaveProperty("view_count");
      expect(result.rows[0]).not.toHaveProperty("post_id");
      expect(() => resolvePlan(catalog, table, { fields: ["view_count"] }, now, now)).toThrow();
      const daily = resolvePlan(
        catalog,
        table,
        { date: "last7", aggregate: { group: "@viewed", fn: "count" } },
        now,
        now,
      );
      const authors = resolvePlan(
        catalog,
        table,
        { date: "last30", aggregate: { group: "handle", fn: "count" } },
        now,
        now,
      );
      const check = (n: number) =>
        Effect.gen(function* () {
          expect((yield* access({ plan: daily })).rows.slice(-2).map((r) => r.amount)).toEqual([
            1,
            n,
          ]);
          expect((yield* access({ plan: authors })).rows).toEqual([
            { category: "alice", amount: n },
          ]);
        });
      yield* check(2);
      const after = yield* app.get({ dataId });
      expect(after.dataVersion).toBe(before.dataVersion);
      expect(after.sizeBytes).toBe(before.sizeBytes);
      expect((yield* access({ plan: authors })).keys).toEqual([]);
      const shorter = resolvePlan(catalog, table, { ...authors.query, date: "last7" }, now, now);
      expect(covers(authors, shorter)).toBe(false);
      yield* add("C", ["2026-12-30T04:51:00.000Z"]);
      yield* check(3);
      yield* app.exec({ dataId, source: "app", sql: "DELETE FROM x_history WHERE post_id='C'" });
      yield* check(2);
      yield* app.migrate({
        dataId,
        source: "app:x-reader",
        tables: [{ name: "x_likes", description: "Likes" }],
        name: "005_add_like_text",
        sql: "ALTER TABLE x_likes ADD COLUMN body TEXT;",
      });
      const extended = yield* access({ action: "catalog" });
      const amended = extended.tables.find((t) => t.name === "x_likes")!;
      expect(covers(likePlan, resolvePlan(extended, amended, { fields: ["body"] }, now, now))).toBe(
        false,
      );
      const beforeReplacement = resolvePlan(extended, amended, { fields: ["saved_at"] }, now, now);
      yield* app.migrate({
        dataId,
        source: "app:x-reader",
        tables: [{ name: "x_likes", description: "Likes" }],
        name: "006_replace_like_time",
        sql: "ALTER TABLE x_likes DROP COLUMN saved_at; ALTER TABLE x_likes ADD COLUMN saved_at TEXT;",
      });
      const replaced = yield* access({ action: "catalog" });
      const replacement = replaced.tables.find((t) => t.name === "x_likes")!;
      expect(
        covers(
          beforeReplacement,
          resolvePlan(replaced, replacement, { fields: ["saved_at"] }, now, now),
        ),
      ).toBe(false);
      expect(yield* Effect.isFailure(access({ plan: beforeReplacement }))).toBe(true);
      // A timestamp used only in a predicate must also expire, unlike the independent account filter.
      expect(yield* Effect.isFailure(access({ plan: myLikes }))).toBe(true);
      const unaffected = resolvePlan(library, likes, mine, now, now);
      expect(covers(unaffected, resolvePlan(replaced, replacement, mine, now, now))).toBe(true);
      expect((yield* access({ plan: unaffected })).rows.map((row) => row.post_id)).toEqual([
        "A",
        "B",
        "C",
      ]);
    }).pipe(
      Effect.provide([NodeSqliteClient.layer({ filename: ":memory:" }), NodeFileSystem.layer]),
    ),
);

it("encodes an undated selection as a JSON tool response without leaking physical identifiers", () => {
  const data = baseAnswer({
    rows: [{ title: "Book" }],
    records: ["record"],
    complete: true,
    cursor: undefined,
    source: {
      source: {
        environmentId: "synthetic",
        sourceId: "private",
        generation: 1,
        target: { kind: "project", projectId },
      },
      tableId: "private",
      table: "Books",
      label: "Shelf",
      timeZone: "UTC",
      query: {},
    },
  } as Parameters<typeof baseAnswer>[0]);
  expect(data).toStrictEqual(JSON.parse(JSON.stringify(data)));
  expect(data.source).toStrictEqual({ table: "Books", label: "Shelf", timeZone: "UTC" });
});

it.effect("requires an active App declaration for each writable field, including at commit", () =>
  Effect.gen(function* () {
    yield* runMigrations();
    const sql = yield* SqlClient.SqlClient;
    const rootDir = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped({
      prefix: "base-writable-",
    });
    const app = yield* makeAppData({ rootDir, retentionIntervalMs: 0, nowMs: () => now });
    const { dataId } = yield* app.create({
      appId: "reading",
      name: "Books",
      timeZone: zone,
      quotaBytes: 1048576,
    });
    yield* app.migrate({
      dataId,
      source: "app:reading",
      name: "001_books",
      tables: [{ name: "books", description: "Books" }],
      sql: "CREATE TABLE books(id INTEGER PRIMARY KEY,title TEXT NOT NULL, internal TEXT)",
    });
    const run = (args: Partial<SourceInput>) =>
      app.accessBase(dataId, { ...base, app: true, action: "catalog", ...args });
    expect((yield* run({})).tables[0]?.editable).toBe(false);
    const manifest =
      '{"version":1,"id":"reading","name":"Reading","description":"","entry":"index.html","tables":["books"],"sdk":"1","baseWrites":[{"table":"books","fields":["title"]}]}';
    yield* sql`INSERT INTO bottega_installed_apps(installation_id,package_id,name,publisher,repo,repo_id,active_snapshot_id,active_version,active_release_tag,active_sha256,data_id,manifest_json,installed_at,updated_at) VALUES ('book-install','reading','Reading','Test','example/books',1,'snapshot','1','v1','test',${dataId},${manifest},'','')`;
    const catalog = yield* run({});
    const table = catalog.tables[0]!;
    expect(table.editable).toBe(true);
    const plan = resolvePlan(catalog, table, {}, now, now);
    const batch: Batch = {
      operationId: "books",
      kind: "insert",
      digest: "1",
      snapshot: catalog.snapshot,
      expires: Number.MAX_SAFE_INTEGER,
      changes: [{ values: { title: "Rain" } }],
    };
    expect(
      yield* Effect.isFailure(
        run({
          action: "commit",
          plan,
          batch: { ...batch, changes: [{ values: { title: "Rain", internal: "private" } }] },
        }),
      ),
    ).toBe(true);
    expect((yield* run({ action: "commit", plan, batch })).receipt?.count).toBe(1);
    const earlier = yield* run({});
    const tooLarge = {
      ...batch,
      operationId: "oversize",
      snapshot: earlier.snapshot,
      changes: Array.from({ length: 64 }, () => ({ values: { title: "R".repeat(20_000) } })),
    };
    const before = yield* app.get({ dataId });
    const failure = yield* Effect.flip(run({ action: "commit", plan, batch: tooLarge }));
    expect(failure.code).toBe("quota_exceeded");
    expect((yield* run({ action: "query", plan })).rows).toHaveLength(1);
    expect((yield* run({ action: "status", plan, batch: tooLarge })).receipt).toEqual({
      status: "unknown",
      count: 0,
    });
    expect((yield* app.get({ dataId })).dataVersion).toBe(before.dataVersion);
    yield* sql`DELETE FROM bottega_installed_apps WHERE data_id=${dataId}`;
    expect(
      yield* Effect.isFailure(
        run({
          action: "commit",
          plan,
          batch: { ...batch, operationId: "second", snapshot: earlier.snapshot },
        }),
      ),
    ).toBe(true);
    expect((yield* run({ action: "query", plan })).rows).toHaveLength(1);
  }).pipe(Effect.provide([NodeSqliteClient.layer({ filename: ":memory:" }), NodeFileSystem.layer])),
);

it.live(
  "preserves managed reopens and rejects replacement rows and schema after an external commit",
  () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const db = yield* Effect.acquireDisposable(Effect.promise(() => fixture()));
      const open = () =>
        makeProject(() => Effect.succeed(Option.fromNullishOr(db.projects.get(projectId))));
      const plan = yield* Effect.scoped(
        Effect.gen(function* () {
          const project = yield* open();
          yield* project.createTable({
            projectId,
            name: "expenses",
            description: "Expenses",
            sql: "CREATE TABLE expenses(id INTEGER PRIMARY KEY, amount INTEGER NOT NULL)",
          });
          yield* project.exec({
            projectId,
            sql: "INSERT INTO expenses VALUES(1, 9)",
            source: "agent",
          });
          const catalog = yield* project.accessBase(projectId, { ...base, action: "catalog" });
          const scope = resolvePlan(catalog, catalog.tables[0]!, {}, now, now);
          const page = yield* project.accessBase(projectId, {
            ...base,
            action: "query",
            plan: scope,
          });
          return { ...scope, records: [page.keys[0]!] };
        }),
      );
      const reopen = Effect.scoped(
        Effect.gen(function* () {
          const project = yield* open();
          return yield* project.accessBase(projectId, { ...base, action: "query", plan });
        }),
      );
      expect((yield* reopen).rows).toEqual([{ id: 1, amount: 9 }]);
      {
        using external = new NodeSqlite.DatabaseSync(db.filename);
        external.exec("DELETE FROM expenses WHERE id=1; INSERT INTO expenses VALUES (1,99)");
      }
      expect(yield* Effect.isFailure(reopen)).toBe(true);
      const project = yield* open();
      const fresh = yield* project.accessBase(projectId, { ...base, action: "catalog" });
      const current = resolvePlan(fresh, fresh.tables[0]!, {}, now, now);
      const read = (input: typeof current) =>
        project.accessBase(projectId, { ...base, action: "query", plan: input });
      expect((yield* read({ ...current, records: plan.records })).rows).toEqual([]);
      expect((yield* read(current)).rows).toEqual([{ id: 1, amount: 99 }]);
      {
        using external = new NodeSqlite.DatabaseSync(db.filename);
        external.exec(
          "ALTER TABLE expenses DROP COLUMN amount; ALTER TABLE expenses ADD COLUMN amount INTEGER",
        );
      }
      expect(yield* Effect.isFailure(read(current))).toBe(true);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);

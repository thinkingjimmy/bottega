/**
 * [INPUT]: ProjectDb backed by an isolated SQLite database.
 * [OUTPUT]: Checks that failed schema and row writes leave a consistent database, and that a migration leaves a recoverable backup.
 * [POS]: Daily tests for the ProjectDb service.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The test opens native SQLite backup files and uses a deterministic preload barrier for busy-retry races.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeSqlite from "node:sqlite";
import { it as effectIt } from "@effect/vitest";
import {
  formatBaseSpaceFolderItemKey,
  ProjectDbUpdateAttachmentsInput,
  ProjectDbUpdateAttachmentsResult,
  ProjectDbUpdateRowInput,
} from "@t3tools/contracts/bottega";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { expect, it } from "vite-plus/test";
import { putAttachment } from "../apps/AppFiles.ts";
import {
  SpaceFolderService,
  make as makeSpaceFolderService,
} from "../bottega/spaceFolders/SpaceFolderService.ts";
import Migration0005 from "../persistence/bottega/005_SpaceFolders.ts";
import { WRITE_APP_ENTRY } from "../bottega/installedApps/OfficialAppAllowlist.ts";
import { makeConnectionWorkers } from "./ConnectionWorker.ts";
import { make as makeProjectDb, ProjectDb, ProjectReadMode, ProjectDbCaller } from "./ProjectDb.ts";
import { fixture, projectId, secondId } from "./ProjectDb.process-fixture.ts";
import { readBaseIndex } from "./tableIndex/BaseTableIndex.ts";

const inspect = Effect.provideService(ProjectReadMode, "inspect");

it("inspects an empty project and registers the first change without creating a database", async () => {
  await using db = await fixture();
  const empty = await db.run((service) =>
    Effect.gen(function* () {
      const tables = yield* service.tables({ projectId });
      const result = yield* service.query({ projectId, sql: "SELECT * FROM expenses" });
      const metadata = yield* service.getMetadata({ projectId });
      const tx = yield* service.transaction({
        projectId,
        source: "agent",
        readOnly: true,
        steps: [{ sql: "SELECT * FROM expenses" }],
      });
      return { tables, result, metadata, tx };
    }).pipe(inspect),
  );
  expect(empty).toMatchObject({
    tables: [],
    result: { rows: [], hasMore: false },
    metadata: { sizeBytes: 0 },
    tx: { results: [{ rows: [], changes: 0 }] },
  });
  expect(await NodeFSP.readdir(db.root)).toEqual([]);
  const event = await db.run((service) =>
    Effect.scoped(
      Effect.gen(function* () {
        const sub = yield* Stream.runHead(
          service.subscribe({ projectId, tables: ["expenses"] }),
        ).pipe(inspect, Effect.forkChild({ startImmediately: true }));
        expect(yield* Effect.promise(() => NodeFSP.readdir(db.root))).toEqual([]);
        yield* service.createTable({
          projectId,
          name: "expenses",
          description: "Expenses",
          sql: "CREATE TABLE expenses(amount INTEGER)",
        });
        return Option.getOrThrow(yield* Fiber.join(sub));
      }),
    ),
  );
  expect(event.tables).toContain("expenses");
});

it("reads a warm database and a cold copy without creating auxiliary files", async () => {
  await using db = await fixture();
  await db.create();
  await db.exec("INSERT INTO expenses (amount) VALUES (42)");
  const read = () =>
    db.run((service) =>
      Effect.gen(function* () {
        const sql = "SELECT amount FROM expenses";
        const tables = yield* service.tables({ projectId });
        const result = yield* service.query({ projectId, sql });
        const metadata = yield* service.getMetadata({ projectId });
        const tx = yield* service.transaction({
          projectId,
          source: "agent",
          readOnly: true,
          steps: [{ sql }],
        });
        return { tables, result, metadata, tx };
      }).pipe(inspect),
    );
  const warm = await read();
  expect(warm).toMatchObject({
    tables: [{ name: "expenses" }],
    result: { rows: [{ amount: 42 }] },
    tx: { results: [{ rows: [{ amount: 42 }], changes: 0 }] },
  });
  await db.restart();
  const names = await NodeFSP.readdir(db.folder);
  const before = await NodeFSP.readFile(db.filename);
  expect(await read()).toEqual(warm);
  expect(await NodeFSP.readdir(db.folder)).toEqual(names);
  expect(await NodeFSP.readFile(db.filename)).toEqual(before);
});

it("reports a corrupt cold database instead of treating it as an empty project", async () => {
  await using db = await fixture();
  await NodeFSP.mkdir(db.folder);
  await NodeFSP.writeFile(db.filename, "not a database");
  await expect(
    db.run((service) => service.tables({ projectId }).pipe(inspect)),
  ).rejects.toMatchObject({ code: "db_error" });
  expect(await NodeFSP.readdir(db.folder)).toEqual(["data.db"]);
});
it("verifies a project App owner on a cold legacy database without migrating or taking over its tables", async () => {
  await using db = await fixture();
  const spec = {
    ownerSource: "test:notes",
    packageId: "notebook",
    tables: [
      {
        name: "notes",
        primaryKey: "path",
        columns: [{ name: "path", type: "TEXT" as const, nullable: false }],
      },
    ],
  };
  const inspectStorage = () => db.run((service) => service.inspectAppStorage(projectId, spec));
  expect(await inspectStorage()).toBe("memory");
  expect(await NodeFSP.readdir(db.root)).toEqual([]);
  await NodeFSP.mkdir(db.folder);
  using writer = new NodeSqlite.DatabaseSync(db.filename);
  writer.exec(`
    CREATE TABLE _bottega_tables (name TEXT PRIMARY KEY,table_id TEXT);
    CREATE TABLE _bottega_trashed_tables (original_name TEXT,trashed_name TEXT);
    CREATE TABLE expenses(amount INTEGER);
  `);
  const bytes = await NodeFSP.readFile(db.filename);
  expect(await inspectStorage()).toBe("memory");
  expect(await NodeFSP.readFile(db.filename)).toEqual(bytes);
  writer.exec(`
    CREATE TABLE app_notebook__notes(path TEXT NOT NULL PRIMARY KEY);
    INSERT INTO _bottega_tables VALUES ('app_notebook__notes','row-1');
  `);
  expect(await inspectStorage()).toBe("conflict");
  const conflictBytes = await NodeFSP.readFile(db.filename);
  const permitted = [{ directory: ".", effect: "include" as const }];
  await expect(
    db.run((service) =>
      service.appRecords(projectId, {
        schema: spec,
        read: permitted,
        write: permitted,
        request: {
          operation: "put",
          table: "notes",
          args: { key: "a.md", expectedRevision: null, values: {} },
        },
      }),
    ),
  ).rejects.toMatchObject({ code: "reserved_table" });
  expect(await NodeFSP.readFile(db.filename)).toEqual(conflictBytes);
  expect(await NodeFSP.readdir(db.folder)).toEqual(["data.db"]);
  writer.exec(`ALTER TABLE _bottega_tables ADD COLUMN owner_source TEXT;
    ALTER TABLE _bottega_trashed_tables ADD COLUMN owner_source TEXT;
    UPDATE _bottega_tables SET owner_source='test:other';`);
  expect(await inspectStorage()).toBe("conflict");
  writer.exec("UPDATE _bottega_tables SET owner_source='test:notes'");
  expect(await inspectStorage()).toBe("project");
  writer.exec("INSERT INTO _bottega_trashed_tables VALUES('APP_NOTEBOOK__notes','trash_1',NULL)");
  expect(await inspectStorage()).toBe("conflict");
  writer.exec(
    "DELETE FROM _bottega_trashed_tables; ALTER TABLE app_notebook__notes ADD COLUMN other TEXT",
  );
  expect(await inspectStorage()).toBe("conflict");
  expect(await NodeFSP.readdir(db.folder)).toEqual(["data.db"]);
});
it("prepares owned tables on the first allowed write and filters every subsequent caller", async () => {
  await using db = await fixture();
  const schema = {
    ownerSource: "test:notes",
    packageId: "notebook",
    tables: [
      {
        name: "notes",
        primaryKey: "path",
        columns: [
          { name: "path", type: "TEXT" as const, nullable: false },
          { name: "body", type: "TEXT" as const, nullable: false },
        ],
      },
    ],
  };
  const rootRules = [{ directory: "notes", effect: "include" as const }];
  const input = { schema, read: rootRules, write: rootRules };
  const key = "notes/one.md",
    table = "notes";
  const get = { table, operation: "get" as const, args: { key } };
  const put = {
    table,
    operation: "put" as const,
    args: { key, values: { body: "First" }, expectedRevision: null },
  };
  const run = (request: import("@t3tools/contracts/bottega").ProjectRecordRequest, scope = input) =>
    db.run((service) => service.appRecords(projectId, { ...scope, request }));
  expect(await run(get)).toEqual({ storage: "memory", records: [] });
  expect(await NodeFSP.readdir(db.root)).toEqual([]);
  await expect(run(put, { ...input, write: [] })).rejects.toMatchObject({ code: "reserved_table" });
  expect(await NodeFSP.readdir(db.root)).toEqual([]);
  await expect(run({ ...put, args: { ...put.args, key: "outside/a.md" } })).rejects.toMatchObject({
    code: "reserved_table",
  });
  await expect(run({ ...put, args: { ...put.args, values: { body: 123 } } })).rejects.toMatchObject(
    { code: "invalid_request" },
  );
  expect(await NodeFSP.readdir(db.root)).toEqual([]);
  const saved = await run(put);
  expect(saved.records[0]?.values).toMatchObject({ body: "First" });
  expect(await run(get)).toEqual(saved);
  await expect(run(put)).rejects.toMatchObject({ code: "conflict" });
  const page = { operation: "page" as const, table, args: {} };
  expect(
    (await run(page, { ...input, read: [{ directory: "other", effect: "include" }] })).records,
  ).toEqual([]);
  expect((await db.query("SELECT body FROM app_notebook__notes")).rows).toEqual([
    { body: "First" },
  ]);
  const published = Effect.provideService(ProjectDbCaller, "app");
  await expect(
    db.run((s) =>
      s.query({ projectId, sql: "SELECT body FROM app_notebook__notes" }).pipe(published),
    ),
  ).rejects.toMatchObject({ code: "reserved_table" });
  await expect(
    db.run((s) => s.query({ projectId, sql: "SELECT name FROM sqlite_schema" }).pipe(published)),
  ).rejects.toMatchObject({ code: "reserved_table" });
  expect(await db.run((s) => s.tables({ projectId }).pipe(published))).toEqual([]);
  await expect(db.exec("DELETE FROM app_notebook__notes")).rejects.toMatchObject({
    code: "reserved_table",
  });
  const tableId = (await db.tables()).find((t) => t.name === "app_notebook__notes")!.tableId!;
  const target = {
    projectId,
    table: "app_notebook__notes",
    tableId,
    recordRevision: "0:1",
    key: [{ column: "path", storage: "text" as const, value: key }],
    column: "body",
  };
  await expect(db.run((service) => service.verifyAttachmentTarget(target))).rejects.toMatchObject({
    code: "reserved_table",
  });
  await expect(
    db.run((service) =>
      service.updateAttachments({ ...target, source: "app", operationId: "first", remove: [] }),
    ),
  ).rejects.toMatchObject({ code: "reserved_table" });
  await expect(
    db.run((service) => service.trashTable({ projectId, name: target.table })),
  ).rejects.toMatchObject({ code: "reserved_table" });
  await expect(db.migrate("remove_notes", "DROP TABLE app_notebook__notes")).rejects.toThrow();
  await db.create();
  await expect(
    db.run((s) =>
      s.transaction({
        projectId,
        source: "user",
        steps: [
          { sql: "INSERT INTO expenses(amount) VALUES(5)" },
          { sql: "DELETE FROM app_notebook__notes" },
        ],
      }),
    ),
  ).rejects.toThrow();
  expect((await db.query("SELECT * FROM expenses")).rows).toEqual([]);
  await db.restart();
  await expect(db.run((service) => service.verifyAttachmentTarget(target))).rejects.toMatchObject({
    code: "reserved_table",
  });
  await expect(
    db.run((service) =>
      service
        .query({ projectId, sql: "SELECT * FROM app_notebook__notes" })
        .pipe(inspect, published),
    ),
  ).rejects.toMatchObject({ code: "reserved_table" });
  expect(
    (await db.run((service) => service.tables({ projectId }).pipe(inspect, published))).map(
      (t) => t.name,
    ),
  ).toEqual(["expenses"]);
  expect(await run(get)).toEqual(saved);
  await run({
    table,
    operation: "delete",
    args: { key, expectedRevision: saved.records[0]!.revision },
  });
  expect((await run(get)).records).toEqual([]);
});
it("revalidates article dependencies, rotates draft revisions and exposes only committed logical data", async () => {
  await using db = await fixture();
  const { packageId, project } = WRITE_APP_ENTRY;
  const schema = {
    ownerSource: project!.ownerSource,
    packageId,
    tables: project!.tables,
    recordPaths: project!.recordPaths,
  };
  const access = [{ directory: "content/zh", effect: "include" as const }];
  const run = (request: import("@t3tools/contracts/bottega").ProjectRecordRequest, read = access) =>
    db.run((service) => service.appRecords(projectId, { schema, request, read, write: access }));
  const key = "content/zh/notes/a.mdx";
  const table = "zhuanxie_drafts";
  const values = { text: "Hello", base_revision: "one", eol: "lf", updated_at: "today" };
  const put = { table, operation: "put" as const, args: { key, values, expectedRevision: null } };
  const first = (await run(put)).records[0]!;
  const second = (await run({ ...put, args: { ...put.args, expectedRevision: first.revision } }))
    .records[0]!;
  expect(second.values.draft_rev).not.toBe(first.values.draft_rev);
  await expect(
    run({ ...put, args: { ...put.args, expectedRevision: first.revision } }),
  ).rejects.toMatchObject({ code: "conflict" });
  const review = {
    table: "zhuanxie_reviews",
    operation: "put" as const,
    args: {
      key: "request1",
      expectedRevision: null,
      values: {
        lesson_path: key,
        base_revision: "one",
        task_kind: "internal_links",
        selection_hash: "1",
        input_hash: "2",
        fn_version: "1",
        status: "pending",
        payload_json: JSON.stringify({ links: ["content/zh/其他课/第二章.mdx"] }),
        updated_at: "today",
      },
    },
  };
  const prefs = {
    table: "zhuanxie_prefs",
    operation: "put" as const,
    args: {
      key: "default",
      expectedRevision: null,
      values: {
        last_lesson: "content/zh/其他课/第二章.mdx",
        split_ratio: 0.5,
        nav_open: 1,
        rail_open: 0,
      },
    },
  };
  await run(prefs);
  const narrower = [{ directory: "content/zh/notes", effect: "include" as const }];
  const filtered = (
    await run({ table: prefs.table, operation: "get", args: { key: "default" } }, narrower)
  ).records[0]!;
  expect(filtered.values).toMatchObject({ last_lesson: null, split_ratio: 0.5 });
  expect(
    (
      await run(
        {
          ...prefs,
          args: {
            ...prefs.args,
            expectedRevision: filtered.revision,
            values: { ...prefs.args.values, last_lesson: key },
          },
        },
        narrower,
      )
    ).records[0]?.values.last_lesson,
  ).toBe(key);
  const pending = (await run(review)).records[0]!;
  expect(
    (
      await run({ table: review.table, operation: "page", args: {} }, [
        { directory: "content/zh/notes", effect: "include" },
      ])
    ).records,
  ).toEqual([]);
  await expect(
    run({
      ...review,
      args: {
        ...review.args,
        expectedRevision: pending.revision,
        values: { ...review.args.values, base_revision: "two" },
      },
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect((await db.tables()).map((t) => t.name)).toEqual([
    "app_zhuanxie__drafts",
    "app_zhuanxie__lesson_index",
    "app_zhuanxie__prefs",
    "app_zhuanxie__reviews",
  ]);
});
const decodeUpdateAttachmentsResult = Schema.decodeSync(ProjectDbUpdateAttachmentsResult);
const decodeUpdateRowInput = Schema.decodeSync(ProjectDbUpdateRowInput);
const decodeUpdateAttachmentsInput = Schema.decodeSync(ProjectDbUpdateAttachmentsInput);

it("keeps the catalog, migration number, and pre-migration data after a failed rename", async () => {
  await using db = await fixture();
  await db.create();
  await db.exec("INSERT INTO expenses (amount) VALUES (35)");
  const catalog = await db.tables();
  const backups = NodePath.join(db.folder, "backups");
  const previousBackups = await NodeFSP.readdir(backups);

  await expect(
    db.migrate(
      "rename_expenses",
      "ALTER TABLE expenses RENAME TO spending; INSERT INTO missing_table VALUES (1)",
    ),
  ).rejects.toMatchObject({ code: "migration_failed" });

  expect(await db.tables()).toEqual(catalog);
  expect(await NodeFSP.readdir(db.migrations)).toEqual(["0001_expenses.sql"]);
  expect((await db.query("SELECT amount FROM expenses")).rows).toEqual([{ amount: 35 }]);
  // The rollback left the database as it was, so the attempt keeps no copy of it.
  expect(await NodeFSP.readdir(backups)).toEqual(previousBackups);
  expect(
    await db.migrate("rename_expenses", "ALTER TABLE expenses RENAME TO spending"),
  ).toMatchObject({
    id: 2,
  });
  const newBackups = (await NodeFSP.readdir(backups)).filter(
    (name) => !previousBackups.includes(name),
  );
  expect(newBackups).toHaveLength(1);
  using backup = new NodeSqlite.DatabaseSync(NodePath.join(backups, newBackups[0]!), {
    readOnly: true,
  });
  expect(backup.prepare("SELECT amount FROM expenses").all()).toEqual([{ amount: 35 }]);
  expect(await db.tables()).toMatchObject([{ name: "spending", description: "Daily expenses" }]);
});

it("rolls back both the original write and a trigger's write on a SQLite FAIL", async () => {
  await using db = await fixture();
  await db.create();
  await db.exec("INSERT INTO expenses (amount) VALUES (35)");
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename);
    sqlite.exec(`
      CREATE TABLE audit (amount INTEGER);
      CREATE TRIGGER write_audit AFTER UPDATE ON expenses BEGIN
        INSERT INTO audit VALUES (NEW.amount);
        SELECT RAISE(FAIL, 'Audit rejected the expense') WHERE NEW.amount < 0;
      END;
    `);
  }

  await expect(db.exec("UPDATE expenses SET amount = -1")).rejects.toThrow(
    "Audit rejected the expense",
  );
  expect((await db.query("SELECT amount FROM expenses")).rows).toEqual([{ amount: 35 }]);
  expect((await db.query("SELECT amount FROM audit")).rows).toEqual([]);

  await db.exec("UPDATE expenses SET amount = 40");
  expect((await db.query("SELECT amount FROM audit")).rows).toEqual([{ amount: 40 }]);
});

it("creates a blank Base table, renames it, moves it to trash, and restores its rows and sidebar pin", async () => {
  await using db = await fixture();

  await expect(
    db.run((service) =>
      service.createBlankTable({
        projectId,
        name: "_bottega_secret",
      }),
    ),
  ).rejects.toMatchObject({ code: "reserved_table" });

  const created = await db.run((service) =>
    service.createBlankTable({
      projectId,
      name: "Release checklist",
      pinToSidebar: true,
    }),
  );
  expect(created).toEqual({
    name: "Release checklist",
    route: "table/Release%20checklist",
    pinned: true,
  });

  await db.exec('INSERT INTO "Release checklist" (name) VALUES (?)', ["Ship Space"]);
  expect(await readBaseIndex(db.root)).toMatchObject([{ name: "Release checklist", pinned: true }]);

  const renamed = await db.run((service) =>
    service.renameTable({
      projectId,
      from: "Release checklist",
      to: "Launch checklist",
    }),
  );
  expect(renamed).toEqual({
    name: "Launch checklist",
    route: "table/Launch%20checklist",
  });
  expect(await readBaseIndex(db.root)).toMatchObject([{ name: "Launch checklist", pinned: true }]);

  const trashed = await db.run((service) =>
    service.trashTable({
      projectId,
      name: "Launch checklist",
    }),
  );
  expect(trashed.name).toBe("Launch checklist");
  expect(trashed.wasPinned).toBe(true);
  expect(await db.tables()).toEqual([]);
  expect(await readBaseIndex(db.root)).toEqual([]);

  // Conflict check: restoring fails if another table takes the same name first.
  await db.run((service) =>
    service.createBlankTable({
      projectId,
      name: "Launch checklist",
      pinToSidebar: false,
    }),
  );
  await expect(
    db.run((service) =>
      service.restoreTable({
        projectId,
        trashId: trashed.trashId,
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });

  // Trash the conflicting empty table, then restore the original table with all rows and pin intact.
  await db.run((service) =>
    service.trashTable({
      projectId,
      name: "Launch checklist",
    }),
  );
  const restored = await db.run((service) =>
    service.restoreTable({
      projectId,
      trashId: trashed.trashId,
    }),
  );
  expect(restored).toEqual({
    name: "Launch checklist",
    route: "table/Launch%20checklist",
    pinned: true,
  });
  expect((await db.query('SELECT name FROM "Launch checklist"')).rows).toEqual([
    { name: "Ship Space" },
  ]);
  expect(await readBaseIndex(db.root)).toMatchObject([{ name: "Launch checklist", pinned: true }]);
});

it("refuses to trash a Base table when live foreign keys, views, or triggers depend on it", async () => {
  await using db = await fixture();
  await db.run((service) =>
    service.migrate({
      projectId,
      name: "create_parent_and_child",
      sql: `
        CREATE TABLE teams (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE members (
          id INTEGER PRIMARY KEY,
          team_id INTEGER NOT NULL REFERENCES teams(id),
          name TEXT NOT NULL
        );
        CREATE TABLE reports (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
        CREATE VIEW report_titles AS SELECT title FROM reports;
        CREATE TABLE quoted_reports (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
        CREATE VIEW quoted_report_titles AS SELECT title FROM 'quoted_reports';
        CREATE TABLE disposable (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
        CREATE VIEW unrelated_label AS SELECT 'disposable' AS label;
        CREATE TABLE log_source (id INTEGER PRIMARY KEY, val TEXT);
        CREATE TABLE log_target (id INTEGER PRIMARY KEY, val TEXT);
        CREATE TRIGGER copy_log AFTER INSERT ON log_source BEGIN
          INSERT INTO log_target (val) VALUES (NEW.val);
        END;
      `,
      tables: [
        { name: "teams", description: "Teams" },
        { name: "members", description: "Team members" },
        { name: "reports", description: "Reports" },
        { name: "quoted_reports", description: "Single-quoted view source" },
        { name: "disposable", description: "Disposable table with string-literal match elsewhere" },
        { name: "log_source", description: "Log source" },
        { name: "log_target", description: "Log target" },
      ],
      source: "user",
    }),
  );

  // Foreign key reference blocks trashing the parent table.
  await expect(
    db.run((service) => service.trashTable({ projectId, name: "teams" })),
  ).rejects.toMatchObject({ code: "invalid_request" });

  // View referencing a table (unquoted or single-quoted) blocks trashing it.
  await expect(
    db.run((service) => service.trashTable({ projectId, name: "reports" })),
  ).rejects.toMatchObject({ code: "invalid_request" });
  await expect(
    db.run((service) => service.trashTable({ projectId, name: "quoted_reports" })),
  ).rejects.toMatchObject({ code: "invalid_request" });

  // Trigger referencing a table (as target or subject) blocks trashing it.
  await expect(
    db.run((service) => service.trashTable({ projectId, name: "log_target" })),
  ).rejects.toMatchObject({ code: "invalid_request" });
  await expect(
    db.run((service) => service.trashTable({ projectId, name: "log_source" })),
  ).rejects.toMatchObject({ code: "invalid_request" });

  // String literals in an unrelated view must not block trashing a table with the same text.
  const trashedDisposable = await db.run((service) =>
    service.trashTable({ projectId, name: "disposable" }),
  );
  expect(trashedDisposable.name).toBe("disposable");

  // Dropping the dependent child table allows trashing the parent cleanly.
  await db.run((service) => service.trashTable({ projectId, name: "members" }));
  const trashedParent = await db.run((service) => service.trashTable({ projectId, name: "teams" }));
  expect(trashedParent.name).toBe("teams");
});

const baseMetadataMigration = `
  CREATE TABLE IF NOT EXISTS _base_fields (
    table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,
    options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (table_name, column_name)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS _base_views (
    id TEXT PRIMARY KEY, table_name TEXT NOT NULL, name TEXT NOT NULL,
    kind TEXT NOT NULL, config TEXT NOT NULL, position INTEGER NOT NULL
  );
`;

const baseMetadataTables = [
  { name: "_base_fields", description: "How Base displays each column." },
  { name: "_base_views", description: "Saved Base views for each table." },
];

const attachmentItem = (hexChar: string, name: string) => ({
  id: `${hexChar.repeat(64)}.png`,
  name,
  type: "image/png",
  size: 128,
});

const pngSample = (marker: number) =>
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, marker]);

async function storeTestAttachment(root: string, name: string, marker: number) {
  const stored = await putAttachment(root, {
    projectId,
    name,
    bytes: pngSample(marker).toString("base64"),
  });
  return { id: stored.id, name, type: stored.type, size: stored.size };
}

it("tracks row-level identity via TEMP triggers without polluting main.sqlite_schema", async () => {
  await using db = await fixture();
  await db.run((service) =>
    service.migrate({
      projectId,
      name: "identity_tables",
      sql: `
        CREATE TABLE replace_tbl (
          id INTEGER PRIMARY KEY ON CONFLICT REPLACE,
          title TEXT
        );
        CREATE TABLE auto_tbl (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT
        );
        CREATE TABLE comp_tbl (
          k1 BLOB NOT NULL,
          k2 TEXT NOT NULL,
          val TEXT,
          PRIMARY KEY (k1, k2)
        ) WITHOUT ROWID;
        CREATE TABLE src_tbl (
          id INTEGER PRIMARY KEY,
          mode TEXT,
          target_id INTEGER
        );
        CREATE TABLE other_tbl (
          id INTEGER PRIMARY KEY,
          title TEXT
        );
        CREATE TRIGGER mirror_only_nested AFTER INSERT ON src_tbl
        WHEN NEW.mode = 'nested' BEGIN
          INSERT OR REPLACE INTO replace_tbl (id, title) VALUES (NEW.target_id, 'from-trigger');
        END;
        CREATE TRIGGER mirror_only_other AFTER INSERT ON src_tbl
        WHEN NEW.mode = 'other' BEGIN
          INSERT INTO other_tbl (title) VALUES ('untouched-other');
        END;
      `,
      tables: [
        { name: "replace_tbl", description: "Table-level ON CONFLICT REPLACE" },
        { name: "auto_tbl", description: "Autoincrement table" },
        { name: "comp_tbl", description: "Composite BLOB/TEXT PK" },
        { name: "src_tbl", description: "Trigger source table" },
        { name: "other_tbl", description: "Mutually exclusive trigger target" },
      ],
      source: "agent",
    }),
  );

  // Zero pollution in main.sqlite_schema: no _bottega_rev_* trigger is persisted on disk.
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename, { readOnly: true });
    const persisted = sqlite
      .prepare(
        "SELECT name FROM main.sqlite_schema WHERE type = 'trigger' AND name LIKE '_bottega_rev_%'",
      )
      .all();
    expect(persisted).toEqual([]);
  }

  // tables() returns tableId for user tables.
  const tables = await db.tables();
  const replaceTable = tables.find((t) => t.name === "replace_tbl");
  const autoTable = tables.find((t) => t.name === "auto_tbl");
  expect(replaceTable?.tableId).toBeTruthy();
  expect(autoTable?.tableId).toBeTruthy();

  // SqlPolicy denies direct reads of _bottega_row_revisions and _bottega_attachment_ops,
  // while keeping _bottega_migrations readable.
  await expect(db.query("SELECT * FROM _bottega_row_revisions")).rejects.toMatchObject({
    code: "reserved_table",
  });
  await expect(db.query("SELECT * FROM _bottega_attachment_ops")).rejects.toMatchObject({
    code: "reserved_table",
  });
  expect((await db.query("SELECT id FROM _bottega_migrations")).rows.length).toBeGreaterThan(0);

  const readRevisions = async (table: string, sql: string) => {
    const res = await db.run((service) =>
      service.query({ projectId, sql, withRecordIdentity: table }),
    );
    return res.recordIdentity;
  };

  // Initial insert -> revision 0:1; ordinary non-PK UPDATE does not bump revision.
  await db.exec("INSERT INTO replace_tbl (id, title) VALUES (1, 'v1'), (2, 'v2')");
  const initial = await readRevisions(
    "replace_tbl",
    "SELECT id, title FROM replace_tbl ORDER BY id",
  );
  expect(initial).toEqual({
    tableId: replaceTable!.tableId,
    tableEpoch: 0,
    rowRevisions: ["0:1", "0:1"],
  });

  await db.exec("UPDATE replace_tbl SET title = 'v2-edit' WHERE id = 2");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl ORDER BY id"))
      ?.rowRevisions,
  ).toEqual(["0:1", "0:1"]);

  // Table-level ON CONFLICT REPLACE increments only the replaced key.
  await db.exec("INSERT INTO replace_tbl (id, title) VALUES (2, 'replaced-by-table-clause')");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl ORDER BY id"))
      ?.rowRevisions,
  ).toEqual(["0:1", "0:2"]);

  // updateRow uses UPDATE OR ABORT: moving PK onto an occupied key on an ON CONFLICT REPLACE table
  // must fail rather than silently deleting the occupant.
  await expect(
    db.run((service) =>
      service.updateRow({
        projectId,
        table: "replace_tbl",
        tableId: replaceTable!.tableId!,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: "0:1",
        columns: [
          {
            column: "id",
            expected: { storage: "integer", value: 1 },
            next: { storage: "integer", value: 2 },
          },
        ],
        source: "app",
      }),
    ),
  ).rejects.toThrow(/UNIQUE|PRIMARY KEY/i);
  expect((await db.query("SELECT id, title FROM replace_tbl ORDER BY id")).rows).toEqual([
    { id: 1, title: "v1" },
    { id: 2, title: "replaced-by-table-clause" },
  ]);

  // Explicit INSERT OR REPLACE with conflict vs without conflict.
  await db.exec("INSERT OR REPLACE INTO replace_tbl (id, title) VALUES (2, 'explicit-replace')");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl ORDER BY id"))
      ?.rowRevisions,
  ).toEqual(["0:1", "0:3"]);
  await db.exec("INSERT OR REPLACE INTO replace_tbl (id, title) VALUES (3, 'brand-new')");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl ORDER BY id"))
      ?.rowRevisions,
  ).toEqual(["0:1", "0:3", "0:1"]);

  // PK update via rowid alias (move 2 -> 9, then 9 -> 2) bumps both destination keys.
  await db.exec("UPDATE replace_tbl SET rowid = 9 WHERE id = 2");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl ORDER BY id"))
      ?.rowRevisions,
  ).toEqual(["0:1", "0:1", "0:1"]);
  await db.exec("UPDATE replace_tbl SET rowid = 2 WHERE id = 9");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl ORDER BY id"))
      ?.rowRevisions,
  ).toEqual(["0:1", "0:4", "0:1"]);

  // Mutually exclusive trigger (does not touch replace_tbl) leaves revision unchanged;
  // nested trigger writing to replace_tbl increments the target key.
  await db.exec("INSERT INTO src_tbl (id, mode, target_id) VALUES (1, 'other', 2)");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl WHERE id = 2"))
      ?.rowRevisions,
  ).toEqual(["0:4"]);
  await db.exec("INSERT INTO src_tbl (id, mode, target_id) VALUES (2, 'nested', 2)");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl WHERE id = 2"))
      ?.rowRevisions,
  ).toEqual(["0:5"]);

  // Failed transaction rollback leaves revision unchanged.
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename);
    sqlite.exec(`
      CREATE TRIGGER fail_bad_title AFTER INSERT ON replace_tbl
      WHEN NEW.title = 'boom' BEGIN
        SELECT RAISE(FAIL, 'rejected insert');
      END;
    `);
  }
  await expect(
    db.exec("INSERT OR REPLACE INTO replace_tbl (id, title) VALUES (2, 'boom')"),
  ).rejects.toThrow("rejected insert");
  expect(
    (await readRevisions("replace_tbl", "SELECT id, title FROM replace_tbl WHERE id = 2"))
      ?.rowRevisions,
  ).toEqual(["0:5"]);

  // AUTOINCREMENT delete + explicit re-insert of id=2 increments revision.
  await db.exec("INSERT INTO auto_tbl (id, title) VALUES (2, 'orig')");
  expect(
    (await readRevisions("auto_tbl", "SELECT id FROM auto_tbl WHERE id = 2"))?.rowRevisions,
  ).toEqual(["0:1"]);
  await db.exec("DELETE FROM auto_tbl WHERE id = 2");
  await db.exec("INSERT INTO auto_tbl (id, title) VALUES (2, 'reused')");
  expect(
    (await readRevisions("auto_tbl", "SELECT id FROM auto_tbl WHERE id = 2"))?.rowRevisions,
  ).toEqual(["0:2"]);

  // Composite BLOB/TEXT PK: x'616263' vs 'YWJj' stay isolated and track revisions independently.
  await db.exec(
    "INSERT INTO comp_tbl (k1, k2, val) VALUES (CAST(X'616263' AS BLOB), 'a', 'blob-row'), ('YWJj', 'a', 'text-row')",
  );
  const compBefore = await readRevisions(
    "comp_tbl",
    "SELECT k1, k2, val FROM comp_tbl ORDER BY val",
  );
  expect(compBefore?.rowRevisions).toEqual(["0:1", "0:1"]);
  await db.exec(
    "INSERT OR REPLACE INTO comp_tbl (k1, k2, val) VALUES (CAST(X'616263' AS BLOB), 'a', 'blob-row')",
  );
  const compAfter = await readRevisions(
    "comp_tbl",
    "SELECT k1, k2, val FROM comp_tbl ORDER BY val",
  );
  expect(compAfter?.rowRevisions).toEqual(["0:2", "0:1"]);

  // Rename and trash/restore preserve tableId and revision history, and keep tracking future writes.
  await db.migrate("rename_auto", "ALTER TABLE auto_tbl RENAME TO auto_renamed");
  const renamedInfo = await readRevisions(
    "auto_renamed",
    "SELECT id FROM auto_renamed WHERE id = 2",
  );
  expect(renamedInfo).toEqual({
    tableId: autoTable!.tableId,
    tableEpoch: 0,
    rowRevisions: ["0:2"],
  });
  const trashed = await db.run((service) =>
    service.trashTable({ projectId, name: "auto_renamed" }),
  );
  await db.run((service) => service.restoreTable({ projectId, trashId: trashed.trashId }));
  await db.exec("DELETE FROM auto_renamed WHERE id = 2");
  await db.exec("INSERT INTO auto_renamed (id, title) VALUES (2, 'post-restore')");
  expect(await readRevisions("auto_renamed", "SELECT id FROM auto_renamed WHERE id = 2")).toEqual({
    tableId: autoTable!.tableId,
    tableEpoch: 0,
    rowRevisions: ["0:3"],
  });

  // Table rebuild preserves tableId and increments table_epoch; PK rename also increments table_epoch.
  await db.migrate(
    "rebuild_auto",
    `CREATE TABLE auto_tmp (id INTEGER PRIMARY KEY, title TEXT, extra TEXT);
     INSERT INTO auto_tmp (id, title) SELECT id, title FROM auto_renamed;
     DROP TABLE auto_renamed;
     ALTER TABLE auto_tmp RENAME TO auto_renamed;`,
    [{ name: "auto_renamed", description: "Rebuilt auto table" }],
  );
  const rebuiltInfo = await readRevisions(
    "auto_renamed",
    "SELECT id FROM auto_renamed WHERE id = 2",
  );
  expect(rebuiltInfo?.tableId).toBe(autoTable!.tableId);
  expect(rebuiltInfo?.tableEpoch).toBe(1);

  await db.migrate("rename_pk_col", "ALTER TABLE auto_renamed RENAME COLUMN id TO item_id");
  const pkRenamedInfo = await readRevisions(
    "auto_renamed",
    "SELECT item_id FROM auto_renamed WHERE item_id = 2",
  );
  expect(pkRenamedInfo?.tableId).toBe(autoTable!.tableId);
  expect(pkRenamedInfo?.tableEpoch).toBe(2);
});

it("remaps and records dropped gallery coverColumn references in _base_views during schema migrations", async () => {
  await using db = await fixture();
  await db.migrate(
    "setup_gallery_cover_reconcile",
    `${baseMetadataMigration}
     CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, body TEXT);`,
    [...baseMetadataTables, { name: "notes", description: "Reading notes" }],
  );
  await db.exec(
    "INSERT INTO _base_views (id, table_name, name, kind, config, position) VALUES (?, ?, ?, ?, ?, ?)",
    [
      "gal-text",
      "notes",
      "Cards",
      "gallery",
      JSON.stringify({ title: "title", coverMode: "text", coverColumn: "body" }),
      0,
    ],
  );

  await db.migrate("rename_body_col", "ALTER TABLE notes RENAME COLUMN body TO summary");
  const afterRename = await db.query("SELECT config FROM _base_views WHERE id = 'gal-text'");
  expect(JSON.parse(String(afterRename.rows[0]?.config ?? ""))).toEqual({
    title: "title",
    coverMode: "text",
    coverColumn: "summary",
  });

  await db.migrate("drop_summary_col", "ALTER TABLE notes DROP COLUMN summary");
  const afterDrop = await db.query("SELECT config FROM _base_views WHERE id = 'gal-text'");
  expect(JSON.parse(String(afterDrop.rows[0]?.config ?? ""))).toEqual({
    title: "title",
    coverMode: "text",
    coverColumn: "",
    missingColumns: ["summary"],
  });
});

it("protects single-row edits with server-constructed ProjectDb.updateRow", async () => {
  await using db = await fixture();
  await db.migrate(
    "setup_storyboard",
    `${baseMetadataMigration}
     CREATE TABLE shots (
       id INTEGER PRIMARY KEY,
       title TEXT COLLATE NOCASE,
       note TEXT,
       media TEXT
     );
     CREATE TABLE audit (event TEXT);`,
    [
      ...baseMetadataTables,
      { name: "shots", description: "Storyboard shots" },
      { name: "audit", description: "Audit log" },
    ],
  );
  await db.exec(
    "INSERT INTO _base_fields (table_name, column_name, kind, position) VALUES ('shots', 'media', 'attachment', 3), ('shots', 'note', 'text', 2)",
  );
  await db.exec("INSERT INTO shots (id, title, note, media) VALUES (2, 'draft', NULL, ?)", [
    JSON.stringify([attachmentItem("a", "shot-a.png")]),
  ]);

  const tableId = (await db.tables()).find((t) => t.name === "shots")!.tableId!;
  const fetchRow = async (id = 2) => {
    const res = await db.run((service) =>
      service.query({
        projectId,
        sql: "SELECT id, title, note, media FROM shots WHERE id = ?",
        params: [id],
        withRecord: true,
        withRecordIdentity: "shots",
        withTableVersion: "shots",
      }),
    );
    return res;
  };

  const snap0 = await fetchRow(2);
  expect(snap0.record?.tableId).toBe(tableId);
  expect(snap0.record?.recordRevision).toBe("0:1");
  const rev0 = snap0.recordIdentity!.rowRevisions[0]!;
  const versionBeforeUpdate = snap0.tableVersion!;

  // 1. NULL vs empty string expected mismatch -> conflict; matching NULL -> updated.
  const nullMismatch = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "note",
          expected: { storage: "text", value: "" },
          next: { storage: "text", value: "filled" },
          kind: "non_attachment",
        },
      ],
      source: "app",
    }),
  );
  expect(nullMismatch).toEqual({ status: "conflict" });

  // 2. Editing another column (note) succeeds concurrently without clobbering title,
  //    and then editing title with original expected value still succeeds!
  const noteUpdated = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "note",
          expected: { storage: "null", value: null },
          next: { storage: "text", value: "" },
          kind: "non_attachment",
        },
      ],
      source: "app",
    }),
  );
  expect(noteUpdated.status).toBe("updated");
  expect(noteUpdated.committed?.cells.note).toEqual({ storage: "text", value: "" });
  expect(noteUpdated.record?.tableId).toBe(tableId);

  // Stale guarded DELETE using tableVersion from before updateRow is blocked by recordWrites.
  const staleDelete = await db.run((service) =>
    service.exec({
      projectId,
      sql: "DELETE FROM shots WHERE id = 2",
      source: "app",
      expectedChanges: 1,
      guard: { kind: "delete", table: "shots", version: versionBeforeUpdate },
    }),
  );
  expect(staleDelete.rejected).toBe("table_changed");

  // Empty string expected matches "" (and NULL expected does not).
  const emptyMismatch = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "note",
          expected: { storage: "null", value: null },
          next: { storage: "text", value: "nope" },
        },
      ],
      source: "agent",
    }),
  );
  expect(emptyMismatch).toEqual({ status: "conflict" });

  // Concurrent edit of title succeeds even though note changed!
  const titleUpdated = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "draft" },
          next: { storage: "text", value: "DRAFT" },
          kind: "non_attachment",
        },
      ],
      source: "agent",
    }),
  );
  expect(titleUpdated.status).toBe("updated");

  // 3. COLLATE NOCASE case-only difference ('draft' vs 'DRAFT') must still report conflict!
  const caseConflict = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "draft" },
          next: { storage: "text", value: "overwritten" },
        },
      ],
      source: "agent",
    }),
  );
  expect(caseConflict).toEqual({ status: "conflict" });

  // 4. Forward (attachment -> text) and reverse (text -> attachment) field type changes.
  const reverseFieldChange = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "media",
          expected: {
            storage: "text",
            value: JSON.stringify([attachmentItem("a", "shot-a.png")]),
          },
          next: { storage: "text", value: "plain text" },
          kind: "non_attachment",
        },
      ],
      source: "app",
    }),
  );
  expect(reverseFieldChange).toEqual({ status: "field_type_changed" });

  const forwardFieldChange = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "note",
          expected: { storage: "text", value: "" },
          next: { storage: "text", value: "[]" },
          kind: "attachment",
        },
      ],
      source: "app",
    }),
  );
  expect(forwardFieldChange).toEqual({ status: "field_type_changed" });

  // Omitting kind defaults to non_attachment and still blocks overwriting an attachment field.
  const omittedKindAttachment = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "media",
          expected: {
            storage: "text",
            value: JSON.stringify([attachmentItem("a", "shot-a.png")]),
          },
          next: { storage: "text", value: "plain text" },
        },
      ],
      source: "agent",
    }),
  );
  expect(omittedKindAttachment).toEqual({ status: "field_type_changed" });

  // 5. AFTER UPDATE triggers tampering with attachments, deleting, replacing same-key rows,
  //    or mutating _base_fields.kind roll back completely.
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename);
    sqlite.exec(`
      CREATE TRIGGER revert_media AFTER UPDATE ON shots
      WHEN NEW.title = 'trigger-revert' BEGIN
        INSERT INTO audit VALUES ('reverted');
        UPDATE shots SET media = '[]' WHERE id = NEW.id;
      END;
      CREATE TRIGGER delete_on_update AFTER UPDATE ON shots
      WHEN NEW.title = 'trigger-delete' BEGIN
        INSERT INTO audit VALUES ('deleted');
        DELETE FROM shots WHERE id = NEW.id;
      END;
      CREATE TRIGGER replace_same_key AFTER UPDATE ON shots
      WHEN NEW.title = 'trigger-replace' BEGIN
        INSERT INTO audit VALUES ('replaced');
        DELETE FROM shots WHERE id = NEW.id;
        INSERT INTO shots (id, title, note, media) VALUES (NEW.id, NEW.title, NEW.note, NEW.media);
      END;
      CREATE TRIGGER replace_moved_key AFTER UPDATE ON shots
      WHEN OLD.id = 2 AND NEW.id = 10 BEGIN
        INSERT INTO audit VALUES ('replaced-move');
        DELETE FROM shots WHERE id = NEW.id;
        INSERT INTO shots (id, title, note, media) VALUES (NEW.id, NEW.title, NEW.note, NEW.media);
      END;
      CREATE TRIGGER replace_before_pk_move BEFORE UPDATE ON shots
      WHEN OLD.id = 2 AND NEW.id = 11 BEGIN
        INSERT INTO audit VALUES ('replaced-before-move');
        DELETE FROM shots WHERE id = OLD.id;
        INSERT INTO shots (id, title, note, media) VALUES (OLD.id, OLD.title, OLD.note, OLD.media);
      END;
      CREATE TRIGGER retype_field_on_update AFTER UPDATE ON shots
      WHEN NEW.title = 'trigger-retype' BEGIN
        INSERT INTO audit VALUES ('retyped');
        UPDATE _base_fields SET kind = 'text' WHERE table_name = 'shots' AND column_name = 'media';
      END;
    `);
  }
  const origMedia = JSON.stringify([attachmentItem("a", "shot-a.png")]);
  const nextMedia = JSON.stringify([
    attachmentItem("a", "shot-a.png"),
    attachmentItem("b", "shot-b.png"),
  ]);
  const tamperResult = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "DRAFT" },
          next: { storage: "text", value: "trigger-revert" },
          kind: "non_attachment",
        },
        {
          column: "media",
          expected: { storage: "text", value: origMedia },
          next: { storage: "text", value: nextMedia },
          kind: "attachment",
        },
      ],
      source: "app",
    }),
  );
  expect(tamperResult).toEqual({ status: "trigger_conflict" });
  expect((await db.query("SELECT title, media FROM shots WHERE id = 2")).rows).toEqual([
    { title: "DRAFT", media: origMedia },
  ]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  const deleteTriggerResult = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "DRAFT" },
          next: { storage: "text", value: "trigger-delete" },
        },
      ],
      source: "app",
    }),
  );
  expect(deleteTriggerResult).toEqual({ status: "trigger_conflict" });
  expect((await db.query("SELECT title FROM shots WHERE id = 2")).rows).toEqual([
    { title: "DRAFT" },
  ]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  const replaceTriggerResult = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "DRAFT" },
          next: { storage: "text", value: "trigger-replace" },
        },
      ],
      source: "app",
    }),
  );
  expect(replaceTriggerResult).toEqual({ status: "trigger_conflict" });
  expect((await fetchRow(2)).recordIdentity?.rowRevisions).toEqual([rev0]);
  expect((await db.query("SELECT title FROM shots WHERE id = 2")).rows).toEqual([
    { title: "DRAFT" },
  ]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  const replaceMovedKeyResult = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "id",
          expected: { storage: "integer", value: 2 },
          next: { storage: "integer", value: 10 },
        },
      ],
      source: "app",
    }),
  );
  expect(replaceMovedKeyResult).toEqual({ status: "trigger_conflict" });
  expect((await fetchRow(2)).recordIdentity?.rowRevisions).toEqual([rev0]);
  expect((await db.query("SELECT id FROM shots ORDER BY id")).rows).toEqual([{ id: 2 }]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  const replaceBeforeMoveResult = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "id",
          expected: { storage: "integer", value: 2 },
          next: { storage: "integer", value: 11 },
        },
      ],
      source: "app",
    }),
  );
  expect(replaceBeforeMoveResult).toEqual({ status: "trigger_conflict" });
  expect((await fetchRow(2)).recordIdentity?.rowRevisions).toEqual([rev0]);
  expect((await db.query("SELECT id FROM shots ORDER BY id")).rows).toEqual([{ id: 2 }]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  const retypeTriggerResult = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "DRAFT" },
          next: { storage: "text", value: "trigger-retype" },
        },
        {
          column: "media",
          expected: { storage: "text", value: origMedia },
          next: { storage: "text", value: nextMedia },
          kind: "attachment",
        },
      ],
      source: "app",
    }),
  );
  expect(retypeTriggerResult).toEqual({ status: "trigger_conflict" });
  expect(
    (
      await db.query(
        "SELECT kind FROM _base_fields WHERE table_name = 'shots' AND column_name = 'media'",
      )
    ).rows,
  ).toEqual([{ kind: "attachment" }]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  // 6. Primary key update 2 -> 9 returns updated committed key and recordRevision.
  const pkMoved = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "id",
          expected: { storage: "integer", value: 2 },
          next: { storage: "integer", value: 9 },
        },
      ],
      source: "app",
    }),
  );
  expect(pkMoved.status).toBe("updated");
  expect(pkMoved.committed?.key).toEqual([{ column: "id", storage: "integer", value: 9 }]);
  expect(pkMoved.committed?.recordRevision).toBe("0:1");
  expect(pkMoved.record?.key).toEqual([{ column: "id", storage: "integer", value: 9 }]);

  // 7. Missing row -> row_not_found; PK reuse -> row_identity_changed.
  const missingRow = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "DRAFT" },
          next: { storage: "text", value: "new" },
        },
      ],
      source: "agent",
    }),
  );
  expect(missingRow).toEqual({ status: "row_not_found" });

  await db.exec("INSERT INTO shots (id, title, note, media) VALUES (2, 'DRAFT', '', ?)", [
    origMedia,
  ]);
  const reusedPk = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev0,
      columns: [
        {
          column: "title",
          expected: { storage: "text", value: "DRAFT" },
          next: { storage: "text", value: "should-not-write" },
        },
      ],
      source: "agent",
    }),
  );
  expect(reusedPk).toEqual({ status: "row_identity_changed" });
  expect((await db.query("SELECT title FROM shots WHERE id = 2")).rows).toEqual([
    { title: "DRAFT" },
  ]);

  // 8. NUMERIC PRIMARY KEY updated to a string with Unicode whitespace ("42\u3000") stays TEXT under
  //    SQLite affinity rules and commits cleanly without a false trigger_conflict.
  await db.migrate(
    "numeric_pk_table",
    "CREATE TABLE num_keys (k NUMERIC PRIMARY KEY, label TEXT);",
    [{ name: "num_keys", description: "Numeric primary key affinity table" }],
  );
  await db.exec("INSERT INTO num_keys (k, label) VALUES (1, 'one')");
  const numSnap = await db.run((service) =>
    service.query({
      projectId,
      sql: "SELECT k, label FROM num_keys WHERE k = 1",
      withRecordIdentity: "num_keys",
    }),
  );
  const numUpdated = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "num_keys",
      tableId: numSnap.recordIdentity!.tableId,
      key: [{ column: "k", storage: "integer", value: 1 }],
      recordRevision: numSnap.recordIdentity!.rowRevisions[0]!,
      columns: [
        {
          column: "k",
          expected: { storage: "integer", value: 1 },
          next: { storage: "text", value: "42\u3000" },
        },
      ],
      source: "app",
    }),
  );
  expect(numUpdated.status).toBe("updated");
  expect(numUpdated.committed?.key).toEqual([{ column: "k", storage: "text", value: "42\u3000" }]);
  expect(numUpdated.committed?.recordRevision).toBe("0:1");

  // 9. TEXT PRIMARY KEY with a BEFORE UPDATE trigger that deletes the original row and inserts
  //    a different key reusing the same rowid must roll back with trigger_conflict.
  await db.migrate(
    "text_pk_hijack_table",
    "CREATE TABLE text_keys (id TEXT PRIMARY KEY, val TEXT);",
    [{ name: "text_keys", description: "Text primary key trigger hijack table" }],
  );
  await db.exec("INSERT INTO text_keys (id, val) VALUES ('a', 'orig')");
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename);
    sqlite.exec(`
      CREATE TRIGGER hijack_text_pk BEFORE UPDATE ON text_keys
      WHEN OLD.id = 'a' AND NEW.id = 'b' BEGIN
        INSERT INTO audit VALUES ('text-pk-hijack');
        DELETE FROM text_keys WHERE id = 'a';
        INSERT INTO text_keys (id, val) VALUES ('x', 'replacement');
      END;
    `);
  }
  const textSnap = await db.run((service) =>
    service.query({
      projectId,
      sql: "SELECT id, val FROM text_keys WHERE id = 'a'",
      withRecordIdentity: "text_keys",
    }),
  );
  const textHijackRes = await db.run((service) =>
    service.updateRow({
      projectId,
      table: "text_keys",
      tableId: textSnap.recordIdentity!.tableId,
      key: [{ column: "id", storage: "text", value: "a" }],
      recordRevision: textSnap.recordIdentity!.rowRevisions[0]!,
      columns: [
        {
          column: "id",
          expected: { storage: "text", value: "a" },
          next: { storage: "text", value: "b" },
        },
      ],
      source: "app",
    }),
  );
  expect(textHijackRes).toEqual({ status: "trigger_conflict" });
  expect((await db.query("SELECT id, val FROM text_keys ORDER BY id")).rows).toEqual([
    { id: "a", val: "orig" },
  ]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);
});

it("applies atomic attachment deltas with idempotent tombstones, strict parsing, and trigger rollback", async () => {
  await using db = await fixture();
  await db.migrate(
    "setup_attachments",
    `${baseMetadataMigration}
     CREATE TABLE scenes (
       id INTEGER PRIMARY KEY,
       title TEXT,
       media TEXT
     );
     CREATE TABLE audit (event TEXT);`,
    [
      ...baseMetadataTables,
      { name: "scenes", description: "Scenes with rich media" },
      { name: "audit", description: "Audit log" },
    ],
  );
  await db.exec(
    "INSERT INTO _base_fields (table_name, column_name, kind, position) VALUES ('scenes', 'media', 'attachment', 2), ('scenes', 'title', 'text', 1)",
  );
  const itemA = await storeTestAttachment(db.root, "a.png", 1);
  const itemB = await storeTestAttachment(db.root, "b.png", 2);
  const itemC = await storeTestAttachment(db.root, "c.png", 3);
  await db.exec(
    "INSERT INTO scenes (id, title, media) VALUES (1, 'Scene 1', ?), (2, 'Scene 2', ?)",
    [JSON.stringify([itemA]), JSON.stringify([itemA])],
  );

  const tableId = (await db.tables()).find((t) => t.name === "scenes")!.tableId!;
  const readScene = async (id: number) =>
    db.run((service) =>
      service.query({
        projectId,
        sql: "SELECT id, title, media FROM scenes WHERE id = ?",
        params: [id],
        withRecordIdentity: "scenes",
        withTableVersion: "scenes",
      }),
    );

  const s1 = await readScene(1);
  const s2 = await readScene(2);
  const rev1 = s1.recordIdentity!.rowRevisions[0]!;
  const rev2 = s2.recordIdentity!.rowRevisions[0]!;
  const versionBefore = s1.tableVersion!;

  // Bidirectional merge commutativity: [A] + append B + prepend C == [A] + prepend C + append B == [C, A, B].
  const op1 = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      add: [itemB],
      position: "append",
      operationId: "op-append-b-1",
      source: "agent",
    }),
  );
  expect(op1.status).toBe("updated");
  expect(op1.attachments).toEqual([itemA, itemB]);
  expect(op1.record).toEqual({
    table: "scenes",
    tableId,
    recordRevision: rev1,
    key: [{ column: "id", storage: "integer", value: 1 }],
  });

  // Successful updateAttachments calls recordWrites and blocks stale guarded DELETE.
  const staleDelete = await db.run((service) =>
    service.exec({
      projectId,
      sql: "DELETE FROM scenes WHERE id = 1",
      source: "app",
      expectedChanges: 1,
      guard: { kind: "delete", table: "scenes", version: versionBefore },
    }),
  );
  expect(staleDelete.rejected).toBe("table_changed");

  const op2 = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      add: [itemC],
      position: "prepend",
      operationId: "op-prepend-c-1",
      source: "agent",
    }),
  );
  expect(op2.attachments).toEqual([itemC, itemA, itemB]);

  // Reverse order on row 2 produces identical [C, A, B].
  await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev2,
      column: "media",
      add: [itemC],
      position: "prepend",
      operationId: "op-prepend-c-2",
      source: "agent",
    }),
  );
  const op2b = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev2,
      column: "media",
      add: [itemB],
      position: "append",
      operationId: "op-append-b-2",
      source: "agent",
    }),
  );
  expect(op2b.attachments).toEqual([itemC, itemA, itemB]);

  // Remove itemB, then replay op-append-b-1 -> replayed without resurrecting itemB or bumping tableVersion!
  await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      remove: [itemB.id],
      operationId: "op-remove-b-1",
      source: "agent",
    }),
  );
  const versionAfterRemove = (await readScene(1)).tableVersion!;
  const replayed = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      add: [itemB],
      position: "append",
      operationId: "op-append-b-1",
      source: "agent",
    }),
  );
  expect(replayed.status).toBe("replayed");
  expect(replayed.attachmentsAtApply).toEqual([itemA, itemB]);
  expect((await readScene(1)).tableVersion).toBe(versionAfterRemove);
  expect(JSON.parse(String((await readScene(1)).rows[0]!.media))).toEqual([itemC, itemA]);

  // Same operationId with different payload -> conflict.
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "media",
        add: [itemC],
        position: "append",
        operationId: "op-append-b-1",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "conflict" });

  // Compact tombstones older than 7 days: replay immediately hides expired snapshots before any
  // compaction runs, and subsequent writes compact result_json to NULL without resurrecting items.
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename);
    sqlite
      .prepare(
        "UPDATE _bottega_attachment_ops SET applied_at = '2020-01-01T00:00:00.000Z' WHERE operation_id = 'op-append-b-1'",
      )
      .run();
  }
  const replayedBeforeCompact = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      add: [itemB],
      position: "append",
      operationId: "op-append-b-1",
      source: "agent",
    }),
  );
  expect(replayedBeforeCompact.status).toBe("replayed");
  expect(replayedBeforeCompact.attachmentsAtApply).toBeUndefined();

  await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev2,
      column: "media",
      remove: [itemA.id],
      operationId: "op-trigger-compact",
      source: "agent",
    }),
  );
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename, { readOnly: true });
    const row = sqlite
      .prepare(
        "SELECT result_json FROM _bottega_attachment_ops WHERE operation_id = 'op-append-b-1'",
      )
      .get() as { result_json: string | null };
    expect(row.result_json).toBeNull();
  }
  const replayedCompacted = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      add: [itemB],
      position: "append",
      operationId: "op-append-b-1",
      source: "agent",
    }),
  );
  expect(replayedCompacted.status).toBe("replayed");
  expect(replayedCompacted.attachmentsAtApply).toBeUndefined();
  expect(JSON.parse(String((await readScene(1)).rows[0]!.media))).toEqual([itemC, itemA]);

  // Missing project file is rejected; real project file with spoofed type/size uses server-verified metadata;
  // legacy cell item with empty MIME type ("") normalizes and encodes cleanly on updated and replayed results.
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "media",
        add: [attachmentItem("f", "missing.png")],
        operationId: "op-missing-file",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });

  const legacyItem = { id: itemA.id, name: "legacy.bin", type: "", size: 12 };
  await db.exec("INSERT INTO scenes (id, title, media) VALUES (4, 'Legacy', ?)", [
    JSON.stringify([legacyItem]),
  ]);
  const rev4 = (await readScene(4)).recordIdentity!.rowRevisions[0]!;
  const spoofedAdd = { id: itemB.id, name: "spoofed.png", type: "text/plain", size: 99_999 };
  const legacyMerged = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 4 }],
      recordRevision: rev4,
      column: "media",
      add: [spoofedAdd],
      operationId: "op-legacy-and-verified",
      source: "agent",
    }),
  );
  const decodedUpdated = decodeUpdateAttachmentsResult(legacyMerged);
  expect(decodedUpdated.attachments).toEqual([
    { id: itemA.id, name: "legacy.bin", type: "application/octet-stream", size: 12 },
    { id: itemB.id, name: "spoofed.png", type: itemB.type, size: itemB.size },
  ]);

  // Deleting the stored file afterwards still permits replaying the committed operationId.
  await NodeFSP.rm(NodePath.join(db.root, ".bottega", "files", itemB.id));
  const legacyReplayed = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 4 }],
      recordRevision: rev4,
      column: "media",
      add: [spoofedAdd],
      operationId: "op-legacy-and-verified",
      source: "agent",
    }),
  );
  const decodedReplayed = decodeUpdateAttachmentsResult(legacyReplayed);
  expect(decodedReplayed.status).toBe("replayed");
  expect(decodedReplayed.attachmentsAtApply).toEqual(decodedUpdated.attachments);
  await storeTestAttachment(db.root, "b.png", 2);

  // Non-attachment field -> field_type_changed.
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "title",
        add: [itemB],
        operationId: "op-wrong-col",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "field_type_changed" });

  // Malformed attachment cell rejects without silently swallowing valid items.
  const malformedJson = JSON.stringify([itemA, { broken: true }]);
  await db.exec("INSERT INTO scenes (id, title, media) VALUES (3, 'Broken', ?)", [malformedJson]);
  const rev3 = (await readScene(3)).recordIdentity!.rowRevisions[0]!;
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "media",
        add: [itemB],
        operationId: "op-malformed",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });
  expect((await readScene(3)).rows[0]!.media).toBe(malformedJson);

  // Trigger tampering, same-key replacement with identical JSON, or field retyping rolls back completely!
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename);
    sqlite.exec(`
      CREATE TRIGGER tamper_scene_media AFTER UPDATE ON scenes
      WHEN NEW.id = 2 BEGIN
        INSERT INTO audit VALUES ('tampered');
        UPDATE scenes SET media = '[]' WHERE id = 2;
      END;
      CREATE TRIGGER replace_scene_same_key AFTER UPDATE ON scenes
      WHEN NEW.id = 4 AND OLD.media <> NEW.media AND NEW.title = 'ReplaceMe' BEGIN
        INSERT INTO audit VALUES ('replaced-scene');
        DELETE FROM scenes WHERE id = 4;
        INSERT INTO scenes (id, title, media) VALUES (NEW.id, NEW.title, NEW.media);
      END;
      CREATE TRIGGER retype_scene_field AFTER UPDATE ON scenes
      WHEN NEW.id = 4 AND OLD.media <> NEW.media AND NEW.title = 'RetypeMe' BEGIN
        INSERT INTO audit VALUES ('retyped-scene');
        UPDATE _base_fields SET kind = 'text' WHERE table_name = 'scenes' AND column_name = 'media';
      END;
    `);
  }
  const beforeTamperMedia = (await readScene(2)).rows[0]!.media;
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "media",
        add: [itemA],
        operationId: "op-trigger-tamper",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "conflict" });
  expect((await readScene(2)).rows[0]!.media).toBe(beforeTamperMedia);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  await db.exec("UPDATE scenes SET title = 'ReplaceMe' WHERE id = 4");
  const beforeReplaceSceneMedia = (await readScene(4)).rows[0]!.media;
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 4 }],
        recordRevision: rev4,
        column: "media",
        add: [itemC],
        operationId: "op-trigger-replace-same-key",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "conflict" });
  expect((await readScene(4)).rows[0]!.media).toBe(beforeReplaceSceneMedia);
  expect((await readScene(4)).recordIdentity?.rowRevisions).toEqual([rev4]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  await db.exec("UPDATE scenes SET title = 'RetypeMe' WHERE id = 4");
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 4 }],
        recordRevision: rev4,
        column: "media",
        add: [itemC],
        operationId: "op-trigger-retype-field",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(
    (
      await db.query(
        "SELECT kind FROM _base_fields WHERE table_name = 'scenes' AND column_name = 'media'",
      )
    ).rows,
  ).toEqual([{ kind: "attachment" }]);
  expect((await db.query("SELECT * FROM audit")).rows).toEqual([]);

  // UNIQUE ON CONFLICT REPLACE on an attachment column must abort rather than delete another row.
  await db.migrate(
    "unique_replace_media",
    `CREATE TABLE unique_media (
       id INTEGER PRIMARY KEY,
       media TEXT UNIQUE ON CONFLICT REPLACE
     );`,
    [
      {
        name: "unique_media",
        description: "Unique attachment column with REPLACE conflict clause",
      },
    ],
  );
  await db.exec(
    "INSERT INTO _base_fields (table_name, column_name, kind, position) VALUES ('unique_media', 'media', 'attachment', 1)",
  );
  await db.exec("INSERT INTO unique_media (id, media) VALUES (1, ?), (2, ?)", [
    JSON.stringify([itemA]),
    JSON.stringify([]),
  ]);
  const uniqueTableId = (await db.tables()).find((t) => t.name === "unique_media")!.tableId!;
  const uniqueRow2Rev = (
    await db.run((service) =>
      service.query({
        projectId,
        sql: "SELECT id FROM unique_media WHERE id = 2",
        withRecordIdentity: "unique_media",
      }),
    )
  ).recordIdentity!.rowRevisions[0]!;
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "unique_media",
        tableId: uniqueTableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: uniqueRow2Rev,
        column: "media",
        add: [itemA],
        operationId: "op-unique-abort",
        source: "agent",
      }),
    ),
  ).rejects.toThrow(/UNIQUE/i);
  expect((await db.query("SELECT id FROM unique_media ORDER BY id")).rows).toEqual([
    { id: 1 },
    { id: 2 },
  ]);

  // Row deleted -> row_not_found; PK reused -> row_identity_uncertain.
  await db.exec("DELETE FROM scenes WHERE id = 1");
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "media",
        add: [itemB],
        operationId: "op-deleted-row",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "row_not_found" });

  await db.exec("INSERT INTO scenes (id, title, media) VALUES (1, 'Reused', '[]')");
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "media",
        add: [itemB],
        operationId: "op-reused-pk",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "row_identity_uncertain" });

  // After the attachment column changes type (or table metadata changes), an already-applied
  // operationId still replays for matching payloads and reports conflict for mismatched payloads.
  await db.exec(
    "UPDATE _base_fields SET kind = 'text' WHERE table_name = 'scenes' AND column_name = 'media'",
  );
  const replayedAfterTypeChange = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      add: [itemC],
      position: "prepend",
      operationId: "op-prepend-c-1",
      source: "agent",
    }),
  );
  expect(replayedAfterTypeChange.status).toBe("replayed");
  expect(replayedAfterTypeChange.attachmentsAtApply).toEqual([itemC, itemA, itemB]);

  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "media",
        add: [itemB],
        position: "prepend",
        operationId: "op-prepend-c-1",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "conflict" });

  // A brand-new operationId still fails with field_type_changed.
  await expect(
    db.run((service) =>
      service.updateAttachments({
        projectId,
        table: "scenes",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "media",
        add: [itemB],
        operationId: "op-new-after-type-change",
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "field_type_changed" });

  // Even after the table is renamed, retrying the original committed operationId still replays.
  await db.migrate("rename_scenes", "ALTER TABLE scenes RENAME TO archived_scenes");
  const replayedAfterRename = await db.run((service) =>
    service.updateAttachments({
      projectId,
      table: "scenes",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "media",
      add: [itemC],
      position: "prepend",
      operationId: "op-prepend-c-1",
      source: "agent",
    }),
  );
  expect(replayedAfterRename.status).toBe("replayed");
  expect(replayedAfterRename.attachmentsAtApply).toEqual([itemC, itemA, itemB]);

  // Expired snapshots are also compacted during database open maintenance without a new write.
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename);
    sqlite
      .prepare(
        "UPDATE _bottega_attachment_ops SET applied_at = '2020-01-01T00:00:00.000Z' WHERE operation_id = 'op-trigger-compact'",
      )
      .run();
  }
  await db.restart();
  await db.tables();
  {
    using sqlite = new NodeSqlite.DatabaseSync(db.filename, { readOnly: true });
    const row = sqlite
      .prepare(
        "SELECT result_json FROM _bottega_attachment_ops WHERE operation_id = 'op-trigger-compact'",
      )
      .get() as { result_json: string | null };
    expect(row.result_json).toBeNull();
  }
});

it("verifyAttachmentTarget checks row, identity, attachment column, and cell integrity without writing", async () => {
  await using db = await fixture();
  await db.migrate(
    "verify_attachment_target",
    `${baseMetadataMigration}
     CREATE TABLE shots (
       id INTEGER PRIMARY KEY,
       prompt TEXT NOT NULL,
       frames TEXT
     );`,
    [...baseMetadataTables, { name: "shots", description: "Storyboard shots" }],
  );
  await db.exec(
    "INSERT INTO _base_fields (table_name, column_name, kind, position) VALUES ('shots', 'frames', 'attachment', 2)",
  );
  await db.exec(
    "INSERT INTO shots (id, prompt, frames) VALUES (1, 'Opening', '[]'), (2, 'Broken', 'not-json')",
  );

  const tableId = (await db.tables()).find((t) => t.name === "shots")!.tableId!;
  const readShotRev = async (id: number) =>
    (
      await db.run((service) =>
        service.query({
          projectId,
          sql: "SELECT id, prompt, frames FROM shots WHERE id = ?",
          params: [id],
          withRecordIdentity: "shots",
        }),
      )
    ).recordIdentity!.rowRevisions[0]!;
  const rev1 = await readShotRev(1);
  const rev2 = await readShotRev(2);

  // Valid target succeeds and returns canonical verified BaseRecordRef without mutating data_version.
  const ok = await db.run((service) =>
    service.verifyAttachmentTarget({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "frames",
    }),
  );
  expect(ok).toEqual({
    ok: true,
    column: "frames",
    record: {
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
    },
  });

  // Non-attachment column -> field_type_changed.
  const wrongCol = await db.run((service) =>
    service.verifyAttachmentTarget({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "prompt",
    }),
  );
  expect(wrongCol).toMatchObject({ ok: false, code: "field_type_changed" });

  // Malformed attachment cell -> invalid_request before any file copy.
  const malformed = await db.run((service) =>
    service.verifyAttachmentTarget({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 2 }],
      recordRevision: rev2,
      column: "frames",
    }),
  );
  expect(malformed).toMatchObject({ ok: false, code: "invalid_request" });

  // Mismatched table name / tableId -> invalid_request.
  const wrongTable = await db.run((service) =>
    service.verifyAttachmentTarget({
      projectId,
      table: "other_table",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "frames",
    }),
  );
  expect(wrongTable).toMatchObject({ ok: false, code: "invalid_request" });

  // Deleted row -> row_not_found.
  await db.exec("DELETE FROM shots WHERE id = 1");
  const deleted = await db.run((service) =>
    service.verifyAttachmentTarget({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "frames",
    }),
  );
  expect(deleted).toMatchObject({ ok: false, code: "row_not_found" });

  // Reused PK -> row_identity_uncertain.
  await db.exec("INSERT INTO shots (id, prompt, frames) VALUES (1, 'Reused', '[]')");
  const reused = await db.run((service) =>
    service.verifyAttachmentTarget({
      projectId,
      table: "shots",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev1,
      column: "frames",
    }),
  );
  expect(reused).toMatchObject({ ok: false, code: "row_identity_uncertain" });
});

effectIt.effect(
  "verifyAttachmentTarget stays strictly read-only on cold connections and missing databases",
  () =>
    Effect.gen(function* () {
      // 1. Fresh ProjectDb service against a project with NO .bottega/data.db must NOT create it.
      const emptyDb = yield* Effect.promise(() => fixture());
      yield* Effect.addFinalizer(() => Effect.promise(() => emptyDb[Symbol.asyncDispose]()));
      const missing = yield* Effect.promise(() =>
        emptyDb.run((service) =>
          service.verifyAttachmentTarget({
            projectId,
            table: "shots",
            tableId: "tbl-missing",
            key: [{ column: "id", storage: "integer", value: 1 }],
            recordRevision: "0:1",
            column: "frames",
          }),
        ),
      );
      expect(missing).toMatchObject({ ok: false, code: "row_not_found" });
      expect(
        yield* Effect.promise(() =>
          NodeFSP.stat(NodePath.join(emptyDb.root, ".bottega")).then(
            () => true,
            () => false,
          ),
        ),
      ).toBe(false);

      // 2. Cold ProjectDb instance against an initialized data.db verifies read-only without opening a writer.
      const initializedDb = yield* Effect.promise(() => fixture());
      yield* Effect.addFinalizer(() => Effect.promise(() => initializedDb[Symbol.asyncDispose]()));
      yield* Effect.promise(() =>
        initializedDb.migrate(
          "cold_verify_table",
          `${baseMetadataMigration}
           CREATE TABLE shots (id INTEGER PRIMARY KEY, frames TEXT);
           INSERT INTO _base_fields (table_name, column_name, kind, position) VALUES ('shots', 'frames', 'attachment', 1);
           INSERT INTO shots (id, frames) VALUES (1, '[]');`,
          [...baseMetadataTables, { name: "shots", description: "Shots" }],
        ),
      );
      const tableId = (yield* Effect.promise(() => initializedDb.tables())).find(
        (t) => t.name === "shots",
      )!.tableId!;
      const rev1 = (yield* Effect.promise(() =>
        initializedDb.run((service) =>
          service.query({
            projectId,
            sql: "SELECT id FROM shots WHERE id = 1",
            withRecordIdentity: "shots",
          }),
        ),
      )).recordIdentity!.rowRevisions[0]!;

      // Spin up a separate cold ProjectDb instance pointing at the same workspaceRoot (no cached connection).
      const cold = yield* makeProjectDb((id) =>
        Effect.succeed(
          id === projectId
            ? Option.some({
                title: "Cold Project",
                workspaceRoot: initializedDb.root,
                createdAt: "2026-12-21T00:00:00.000Z",
              })
            : Option.none(),
        ),
      );
      const coldResult = yield* cold.verifyAttachmentTarget({
        projectId,
        table: "shots",
        tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
      });
      expect(coldResult).toEqual({
        ok: true,
        column: "frames",
        record: {
          table: "shots",
          tableId,
          recordRevision: rev1,
          key: [{ column: "id", storage: "integer", value: 1 }],
        },
      });
    }).pipe(Effect.scoped),
);

it("skips recordIdentity on compound queries and self-joins while preserving CTE/window queries", async () => {
  await using db = await fixture();
  await db.migrate(
    "compound_identity_tables",
    `CREATE TABLE alpha (id INTEGER PRIMARY KEY, label TEXT);
     CREATE TABLE beta (id INTEGER PRIMARY KEY, label TEXT);
     CREATE TABLE comp_join (k1 TEXT NOT NULL, k2 TEXT NOT NULL, label TEXT, PRIMARY KEY (k1, k2)) WITHOUT ROWID;
     CREATE VIEW comp_join_view AS SELECT a.k1, b.k2, a.label FROM comp_join a JOIN comp_join b ON a.k1 = 'a' AND b.k2 = '2';`,
    [
      { name: "alpha", description: "Primary table" },
      { name: "beta", description: "Secondary table" },
      { name: "comp_join", description: "Composite PK table for self-join test" },
    ],
  );
  await db.exec("INSERT INTO alpha (id, label) VALUES (1, 'union')");
  await db.exec("INSERT INTO beta (id, label) VALUES (2, 'other')");
  await db.exec(
    "INSERT INTO comp_join (k1, k2, label) VALUES ('a', '1', 'first'), ('b', '2', 'second'), ('a', '2', 'third')",
  );

  for (const sql of [
    "SELECT id, label FROM alpha UNION ALL SELECT id, label FROM beta",
    "SELECT id, label FROM alpha UNION SELECT id, label FROM beta",
    "SELECT id, label FROM alpha INTERSECT SELECT id, label FROM alpha",
    "SELECT id, label FROM alpha EXCEPT SELECT id, label FROM beta",
  ]) {
    const res = await db.run((service) =>
      service.query({ projectId, sql, withRecordIdentity: "alpha" }),
    );
    expect(res.recordIdentity, sql).toBeUndefined();
  }

  for (const sql of [
    "SELECT a.k1, b.k2, a.label FROM comp_join a JOIN comp_join b ON a.k1 = 'a' AND b.k2 = '2'",
    "SELECT a.k1, b.k2, a.label FROM comp_join a, comp_join b WHERE a.k1 = 'a' AND b.k2 = '2'",
    "SELECT a.k1, b.k2, a.label FROM (comp_join a, comp_join b) WHERE a.k1 = 'a' AND b.k2 = '2'",
    "SELECT window.k1, b.k2, window.label FROM comp_join AS window, comp_join b WHERE window.k1 = 'a' AND b.k2 = '2'",
    "SELECT window.k1, b.k2, window.label FROM comp_join window, comp_join b WHERE window.k1 = 'a' AND b.k2 = '2'",
    "SELECT a.k1, (SELECT b.k2 FROM comp_join b WHERE b.k2 = '2' LIMIT 1) AS k2, a.label FROM comp_join a WHERE a.k1 = 'a'",
    "SELECT k1, k2, label FROM comp_join_view",
  ]) {
    const res = await db.run((service) =>
      service.query({ projectId, sql, withRecordIdentity: "comp_join" }),
    );
    expect(res.recordIdentity, sql).toBeUndefined();
  }

  // Named WINDOW clause on a single table still preserves recordIdentity.
  const namedWindowQuery = await db.run((service) =>
    service.query({
      projectId,
      sql: "SELECT id, label, count(*) OVER w AS total FROM alpha WINDOW w AS (ORDER BY id)",
      withRecordIdentity: "alpha",
    }),
  );
  expect(namedWindowQuery.recordIdentity?.rowRevisions).toEqual(["0:1"]);

  // String literals containing compound keywords and CTE + window queries still receive recordIdentity.
  const literalQuery = await db.run((service) =>
    service.query({
      projectId,
      sql: "SELECT id, label FROM alpha WHERE label = 'union'",
      withRecordIdentity: "alpha",
    }),
  );
  expect(literalQuery.recordIdentity?.rowRevisions).toEqual(["0:1"]);

  const cteWindowQuery = await db.run((service) =>
    service.query({
      projectId,
      sql: "WITH members AS (SELECT id, label FROM alpha) SELECT id, label, count(*) OVER () AS total FROM members",
      withRecordIdentity: "alpha",
    }),
  );
  expect(cteWindowQuery.recordIdentity?.rowRevisions).toEqual(["0:1"]);
});

it("syncs TEMP revision triggers under the write lock for migrations and writes from a second connection", async () => {
  await using db = await fixture();
  await db.create();
  const peer = db.openPeer();
  try {
    // Open second connection BEFORE first connection creates the target table.
    expect(await peer.run((s) => s.tables({ projectId }))).toHaveLength(1);

    await db.migrate(
      "shared_items_table",
      `${baseMetadataMigration}
       CREATE TABLE shared_items (id INTEGER PRIMARY KEY, media TEXT);`,
      [...baseMetadataTables, { name: "shared_items", description: "Shared media items" }],
    );
    await db.exec(
      "INSERT INTO _base_fields (table_name, column_name, kind, position) VALUES ('shared_items', 'media', 'attachment', 1)",
    );
    const fileA = await storeTestAttachment(db.root, "shared.png", 9);
    await db.exec("INSERT INTO shared_items (id, media) VALUES (1, '[]')");
    const initial = await db.run((service) =>
      service.query({
        projectId,
        sql: "SELECT id FROM shared_items WHERE id = 1",
        withRecordIdentity: "shared_items",
      }),
    );
    const tableId = initial.recordIdentity!.tableId;
    expect(initial.recordIdentity!.rowRevisions).toEqual(["0:1"]);

    // Second connection runs a migration replacing row 1 while its cached schema_version was stale.
    await peer.run((s) =>
      s.migrate({
        projectId,
        name: "replace_shared_row",
        sql: "INSERT OR REPLACE INTO shared_items (id, media) VALUES (1, '[]')",
        source: "agent",
      }),
    );

    const afterMig = await db.run((service) =>
      service.query({
        projectId,
        sql: "SELECT id FROM shared_items WHERE id = 1",
        withRecordIdentity: "shared_items",
      }),
    );
    expect(afterMig.recordIdentity!.rowRevisions).toEqual(["0:2"]);

    // Stale attachment write holding 0:1 must fail with row_identity_uncertain.
    await expect(
      db.run((service) =>
        service.updateAttachments({
          projectId,
          table: "shared_items",
          tableId,
          key: [{ column: "id", storage: "integer", value: 1 }],
          recordRevision: "0:1",
          column: "media",
          add: [fileA],
          operationId: "op-stale-after-conn2-migrate",
          source: "agent",
        }),
      ),
    ).rejects.toMatchObject({ code: "row_identity_uncertain" });
  } finally {
    await peer.close();
  }
});

it("preserves whitespace in SQLite table and column identifiers across write contracts", async () => {
  await using db = await fixture();
  await db.migrate(
    "spaced_identifiers",
    `${baseMetadataMigration}
     CREATE TABLE spaced_cols (
       id INTEGER PRIMARY KEY,
       "title" TEXT,
       " title " TEXT,
       " media " TEXT
     );`,
    [...baseMetadataTables, { name: "spaced_cols", description: "Whitespace identifiers" }],
  );
  await db.exec(
    `INSERT INTO _base_fields (table_name, column_name, kind, position)
     VALUES ('spaced_cols', ' media ', 'attachment', 3)`,
  );
  await db.exec(
    `INSERT INTO spaced_cols (id, "title", " title ", " media ") VALUES (1, 'trimmed', 'spaced', '[]')`,
  );
  const fileA = await storeTestAttachment(db.root, "spaced.png", 7);
  const snap = await db.run((service) =>
    service.query({
      projectId,
      sql: 'SELECT id, "title", " title ", " media " FROM spaced_cols WHERE id = 1',
      withRecordIdentity: "spaced_cols",
    }),
  );
  const tableId = snap.recordIdentity!.tableId;
  const rev = snap.recordIdentity!.rowRevisions[0]!;

  // Both write contracts preserve edge whitespace on table and column identifiers.
  expect(
    decodeUpdateRowInput({
      projectId,
      table: " spaced table ",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev,
      columns: [
        {
          column: " title ",
          expected: { storage: "text", value: "spaced" },
          next: { storage: "text", value: "updated-spaced" },
        },
      ],
      source: "agent",
    }),
  ).toMatchObject({ table: " spaced table ", columns: [{ column: " title " }] });
  expect(
    decodeUpdateAttachmentsInput({
      projectId,
      table: " spaced table ",
      tableId,
      key: [{ column: "id", storage: "integer", value: 1 }],
      recordRevision: rev,
      column: " media ",
      add: [fileA],
      operationId: "op-spaced-schema-check",
      source: "agent",
    }),
  ).toMatchObject({ table: " spaced table ", column: " media " });

  const decodedRowInput = decodeUpdateRowInput({
    projectId,
    table: "spaced_cols",
    tableId,
    key: [{ column: "id", storage: "integer", value: 1 }],
    recordRevision: rev,
    columns: [
      {
        column: " title ",
        expected: { storage: "text", value: "spaced" },
        next: { storage: "text", value: "updated-spaced" },
      },
    ],
    source: "agent",
  });
  const rowRes = await db.run((service) => service.updateRow(decodedRowInput));
  expect(rowRes.status).toBe("updated");
  expect((await db.query('SELECT "title", " title " FROM spaced_cols WHERE id = 1')).rows).toEqual([
    { title: "trimmed", " title ": "updated-spaced" },
  ]);

  const decodedAttachInput = decodeUpdateAttachmentsInput({
    projectId,
    table: "spaced_cols",
    tableId,
    key: [{ column: "id", storage: "integer", value: 1 }],
    recordRevision: rev,
    column: " media ",
    add: [fileA],
    operationId: "op-spaced-col",
    source: "agent",
  });
  const attachRes = await db.run((service) => service.updateAttachments(decodedAttachInput));
  expect(attachRes.status).toBe("updated");
  expect(attachRes.attachments).toEqual([fileA]);
});

it("creates a consistent VACUUM INTO snapshot under an external read lock and preserves migration continuity", async () => {
  await using db = await fixture();
  await db.create();
  await db.exec("INSERT INTO expenses (amount) VALUES (10), (20)");
  const tableIdBefore = (await db.tables())[0]?.tableId;
  expect(tableIdBefore).toBeTruthy();

  const stageDir = NodePath.join(NodePath.dirname(db.root), "stage-active");
  await NodeFSP.mkdir(stageDir, { recursive: true });
  const snapPath = NodePath.join(stageDir, "data.db");

  // Hold an external read snapshot so WAL frames written afterward cannot be checkpointed.
  {
    using externalReader = new NodeSqlite.DatabaseSync(db.filename, { readOnly: true });
    externalReader.exec("BEGIN");
    expect(externalReader.prepare("SELECT count(*) AS c FROM expenses").get()).toEqual({ c: 2 });

    await db.exec("INSERT INTO expenses (amount) VALUES (30), (40), (50)");

    const result = await db.run((service) =>
      service.vacuumSnapshot({ projectId, destinationPath: snapPath }),
    );
    expect(result.sizeBytes).toBeGreaterThan(0);

    // Active worker stays alive and serves subsequent writes without restarting.
    await db.exec("INSERT INTO expenses (amount) VALUES (60)");
    expect((await db.query("SELECT count(*) AS c FROM expenses")).rows).toEqual([{ c: 6 }]);

    externalReader.exec("ROLLBACK");
  }

  // Snapshot is a clean single-file SQLite DB with delete journal mode and all 5 committed rows.
  {
    using snap = new NodeSqlite.DatabaseSync(snapPath, { readOnly: true });
    expect(snap.prepare("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
    expect(snap.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "delete" });
    expect(snap.prepare("SELECT amount FROM expenses ORDER BY id").all()).toEqual([
      { amount: 10 },
      { amount: 20 },
      { amount: 30 },
      { amount: 40 },
      { amount: 50 },
    ]);
  }

  // Move snapshot + migrations into a fresh workspace and verify migration continuity (id = 2).
  const destRoot = NodePath.join(NodePath.dirname(db.root), "moved-project");
  const destBottega = NodePath.join(destRoot, ".bottega");
  await NodeFSP.mkdir(NodePath.join(destBottega, "migrations"), { recursive: true });
  await NodeFSP.copyFile(snapPath, NodePath.join(destBottega, "data.db"));
  for (const file of await NodeFSP.readdir(db.migrations)) {
    await NodeFSP.copyFile(
      NodePath.join(db.migrations, file),
      NodePath.join(destBottega, "migrations", file),
    );
  }
  db.projects.set(secondId, {
    workspaceRoot: destRoot,
    title: "Expenses moved",
    createdAt: "2026-01-01T00:00:00.000Z",
  });

  const movedTables = await db.run((service) => service.tables({ projectId: secondId }));
  expect(movedTables).toMatchObject([{ name: "expenses", tableId: tableIdBefore, rowCount: 5 }]);

  const nextMigration = await db.run((service) =>
    service.migrate({
      projectId: secondId,
      name: "add_note",
      sql: "ALTER TABLE expenses ADD COLUMN note TEXT NOT NULL DEFAULT '';",
      source: "user",
    }),
  );
  expect(nextMigration.id).toBe(2);
  await db.run((service) =>
    service.exec({
      projectId: secondId,
      sql: "INSERT INTO expenses (amount, note) VALUES (?, ?)",
      params: [75, "moved"],
      source: "user",
    }),
  );
  expect(
    (
      await db.run((service) =>
        service.query({
          projectId: secondId,
          sql: "SELECT amount, note FROM expenses WHERE note = 'moved'",
        }),
      )
    ).rows,
  ).toEqual([{ amount: 75, note: "moved" }]);
});

it("snapshots an unopened database read-only after worker shutdown and rejects invalid destinations or missing DBs", async () => {
  await using db = await fixture();
  const stageDir = NodePath.join(NodePath.dirname(db.root), "stage-unopened");
  await NodeFSP.mkdir(stageDir, { recursive: true });

  // Blank project with no data.db must fail without creating .bottega/data.db.
  await expect(
    db.run((service) =>
      service.vacuumSnapshot({
        projectId,
        destinationPath: NodePath.join(stageDir, "blank.db"),
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });
  await expect(NodeFSP.lstat(db.filename)).rejects.toThrow();

  // Create data, then restart runtime (SIGKILLing the open worker while WAL frames exist).
  await db.create();
  await db.exec("INSERT INTO expenses (amount) VALUES (100), (200)");
  await db.restart();

  // No active worker is open in the restarted runtime; vacuumSnapshot uses read-only snapshot mode.
  const snapPath = NodePath.join(stageDir, "after-restart.db");
  const result = await db.run((service) =>
    service.vacuumSnapshot({ projectId, destinationPath: snapPath }),
  );
  expect(result.sizeBytes).toBeGreaterThan(0);

  // Verify snapshot integrity and rows.
  {
    using snap = new NodeSqlite.DatabaseSync(snapPath, { readOnly: true });
    expect(snap.prepare("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
    expect(snap.prepare("SELECT amount FROM expenses ORDER BY id").all()).toEqual([
      { amount: 100 },
      { amount: 200 },
    ]);
  }

  // Existing destination and dangling symlink must be rejected and left intact.
  const existingPath = NodePath.join(stageDir, "existing.db");
  await NodeFSP.writeFile(existingPath, "keep-me", "utf8");
  await expect(
    db.run((service) => service.vacuumSnapshot({ projectId, destinationPath: existingPath })),
  ).rejects.toMatchObject({ code: "invalid_request" });
  expect(await NodeFSP.readFile(existingPath, "utf8")).toBe("keep-me");

  const danglingPath = NodePath.join(stageDir, "dangling.db");
  await NodeFSP.symlink(NodePath.join(stageDir, "missing-target.db"), danglingPath);
  await expect(
    db.run((service) => service.vacuumSnapshot({ projectId, destinationPath: danglingPath })),
  ).rejects.toMatchObject({ code: "invalid_request" });
  expect((await NodeFSP.lstat(danglingPath)).isSymbolicLink()).toBe(true);

  // Symlinked parent directory (such as macOS /tmp -> /private/tmp) succeeds.
  const symlinkParent = NodePath.join(NodePath.dirname(db.root), "stage-symlink");
  await NodeFSP.symlink(stageDir, symlinkParent);
  const viaSymlinkPath = NodePath.join(symlinkParent, "via-symlink.db");
  expect(
    (
      await db.run((service) =>
        service.vacuumSnapshot({ projectId, destinationPath: viaSymlinkPath }),
      )
    ).sizeBytes,
  ).toBeGreaterThan(0);

  // Relative destination path and missing parent directory must be rejected.
  await expect(
    db.run((service) => service.vacuumSnapshot({ projectId, destinationPath: "relative.db" })),
  ).rejects.toMatchObject({ code: "invalid_request" });
  await expect(
    db.run((service) =>
      service.vacuumSnapshot({
        projectId,
        destinationPath: NodePath.join(stageDir, "nonexistent", "snap.db"),
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });
});

it("preserves a racing destination created during SQLITE_BUSY retry and leaves no temporary files", async () => {
  await using db = await fixture();
  await db.create();
  await db.exec("INSERT INTO expenses (amount) VALUES (42)");
  await db.restart();

  const stageDir = NodePath.join(NodePath.dirname(db.root), "stage-race");
  await NodeFSP.mkdir(stageDir, { recursive: true });
  const destinationPath = NodePath.join(stageDir, "race.db");

  const barrierPath = NodePath.join(NodePath.dirname(db.root), "vacuum-busy-barrier.cjs");
  await NodeFSP.writeFile(
    barrierPath,
    `
      const fs = require("node:fs");
      const { DatabaseSync } = require("node:sqlite");
      const prepare = DatabaseSync.prototype.prepare;
      let reported = false;
      DatabaseSync.prototype.prepare = function (sql) {
        const stmt = prepare.call(this, sql);
        if (sql === "VACUUM INTO ?") {
          const run = stmt.run.bind(stmt);
          stmt.run = (...args) => {
            try {
              return run(...args);
            } catch (cause) {
              if (!reported && cause && typeof cause.errcode === "number" && (cause.errcode & 0xff) === 5) {
                reported = true;
                fs.writeSync(1, "busy\\n");
              }
              throw cause;
            }
          };
        }
        return stmt;
      };
    `,
    "utf8",
  );

  let resolveBusy!: () => void;
  const busySeen = new Promise<void>((resolve) => {
    resolveBusy = resolve;
  });
  const workers = makeConnectionWorkers((command, args, options) => {
    const child = NodeChildProcess.spawn(command, ["--require", barrierPath, ...args], {
      ...options,
      stdio: ["ignore", "pipe", "ignore", "ipc"],
    });
    if (child.stdout) {
      const rl = NodeReadline.createInterface({ input: child.stdout });
      rl.on("line", (line) => {
        if (line === "busy") resolveBusy();
      });
    }
    return child;
  });
  const peer = db.openPeer(workers);

  try {
    using locker = new NodeSqlite.DatabaseSync(db.filename);
    locker.exec(
      "PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; INSERT INTO expenses (amount) VALUES (99);",
    );

    const snapshotPromise = peer.run((service) =>
      service.vacuumSnapshot({ projectId, destinationPath }),
    );
    await busySeen;

    // A concurrent writer claims destinationPath while vacuumSnapshot is retrying SQLITE_BUSY.
    await NodeFSP.writeFile(destinationPath, "concurrent-winner", "utf8");
    locker.exec("COMMIT");
    locker.close();

    await expect(snapshotPromise).rejects.toMatchObject({ code: "invalid_request" });
    expect(await NodeFSP.readFile(destinationPath, "utf8")).toBe("concurrent-winner");
    expect(await NodeFSP.readdir(stageDir)).toEqual(["race.db"]);
  } finally {
    await peer.close();
  }
});

it("cleans up temporary files and leaves no destination when vacuumSnapshot times out before or after VACUUM INTO", async () => {
  await using db = await fixture({ vacuumSnapshot: 500 });
  await db.create();
  await db.exec("INSERT INTO expenses (amount) VALUES (10)");
  await db.restart();

  const stageDir = NodePath.join(NodePath.dirname(db.root), "stage-timeout");
  await NodeFSP.mkdir(stageDir, { recursive: true });
  const destinationPath = NodePath.join(stageDir, "timed-out.db");

  // Case 1: timeout while VACUUM INTO is blocked on an exclusive lock.
  using blocker = new NodeSqlite.DatabaseSync(db.filename);
  blocker.exec(
    "PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; INSERT INTO expenses (amount) VALUES (20);",
  );
  try {
    await expect(
      db.run((service) => service.vacuumSnapshot({ projectId, destinationPath })),
    ).rejects.toMatchObject({ code: "db_error" });
  } finally {
    blocker.exec("ROLLBACK");
  }
  blocker.close();

  await expect(NodeFSP.lstat(destinationPath)).rejects.toThrow();
  expect(await NodeFSP.readdir(stageDir)).toEqual([]);

  // Case 2: timeout after the worker finishes and tries to send `done` over IPC.
  const delayBarrierPath = NodePath.join(NodePath.dirname(db.root), "vacuum-delay-barrier.cjs");
  await NodeFSP.writeFile(
    delayBarrierPath,
    `
      const fs = require("node:fs");
      const send = process.send.bind(process);
      process.send = (message, ...rest) => {
        if (
          message &&
          message.type === "done" &&
          message.value &&
          typeof message.value === "object" &&
          typeof message.value.sizeBytes === "number"
        ) {
          fs.writeSync(1, "snapshot-done-blocked\\n");
          return true;
        }
        return send(message, ...rest);
      };
    `,
    "utf8",
  );

  let resolveDoneBlocked!: () => void;
  const doneBlocked = new Promise<void>((resolve) => {
    resolveDoneBlocked = resolve;
  });
  const delayedWorkers = makeConnectionWorkers((command, args, options) => {
    const child = NodeChildProcess.spawn(command, ["--require", delayBarrierPath, ...args], {
      ...options,
      stdio: ["ignore", "pipe", "ignore", "ipc"],
    });
    if (child.stdout) {
      const rl = NodeReadline.createInterface({ input: child.stdout });
      rl.on("line", (line) => {
        if (line === "snapshot-done-blocked") resolveDoneBlocked();
      });
    }
    return child;
  });
  const peer = db.openPeer(delayedWorkers);
  try {
    // Warm the cached worker so the snapshot runs immediately and drops its `done` reply.
    await peer.run((service) => service.tables({ projectId }));
    const delayedSnapshot = peer.run((service) =>
      service.vacuumSnapshot({ projectId, destinationPath }),
    );
    await doneBlocked;
    await expect(delayedSnapshot).rejects.toMatchObject({ code: "db_error" });
  } finally {
    await peer.close();
  }

  await expect(NodeFSP.lstat(destinationPath)).rejects.toThrow();
  expect(await NodeFSP.readdir(stageDir)).toEqual([]);

  // Retrying on the same destination succeeds cleanly after the post-vacuum timeout.
  // Warm the worker under the open time limit so cold subprocess startup cannot trip the short snapshot limit.
  await db.tables();
  const retryResult = await db.run((service) =>
    service.vacuumSnapshot({ projectId, destinationPath }),
  );
  expect(retryResult.sizeBytes).toBeGreaterThan(0);
  {
    using snap = new NodeSqlite.DatabaseSync(destinationPath, { readOnly: true });
    expect(snap.prepare("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
    expect(snap.prepare("SELECT amount FROM expenses").all()).toEqual([{ amount: 10 }]);
  }
});

effectIt.live(
  "reconciles Space folder Base memberships across db.migrate renames, drops, name reuse, and soft-trash Undo",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const temporary = yield* Effect.acquireRelease(
          Effect.promise(() =>
            NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-db-folders-")),
          ),
          (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
        );
        const root = NodePath.join(temporary, "project");
        yield* Effect.promise(() => NodeFSP.mkdir(root, { recursive: true }));

        const spaceFoldersLayer = Layer.effect(
          SpaceFolderService,
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;
            yield* sql`PRAGMA foreign_keys = ON`;
            yield* Migration0005;
            return yield* makeSpaceFolderService();
          }),
        ).pipe(Layer.provide(NodeSqliteClient.layer({ filename: ":memory:" })));

        const projectDbLayer = Layer.effect(
          ProjectDb,
          makeProjectDb((id) =>
            Effect.succeed(
              id === projectId
                ? Option.some({
                    workspaceRoot: root,
                    title: "Expenses",
                    createdAt: "2026-01-01T00:00:00.000Z",
                  })
                : Option.none(),
            ),
          ),
        ).pipe(Layer.provideMerge(spaceFoldersLayer));

        yield* Effect.gen(function* () {
          const db = yield* ProjectDb;
          const spaceFolders = yield* SpaceFolderService;

          yield* db.createTable({
            projectId,
            name: "expenses",
            description: "Daily expenses",
            sql: "CREATE TABLE expenses (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL)",
          });
          yield* db.createTable({
            projectId,
            name: "v1:metrics",
            description: "Colon-bearing metrics table",
            sql: 'CREATE TABLE "v1:metrics" (id INTEGER PRIMARY KEY, score INTEGER NOT NULL)',
          });
          yield* db.createTable({
            projectId,
            name: "Ä",
            description: "Uppercase umlaut table",
            sql: 'CREATE TABLE "Ä" (id INTEGER PRIMARY KEY)',
          });
          yield* db.createTable({
            projectId,
            name: "ä",
            description: "Lowercase umlaut table",
            sql: 'CREATE TABLE "ä" (id INTEGER PRIMARY KEY)',
          });

          const initialTables = yield* db.tables({ projectId });
          const expensesId = initialTables.find((t) => t.name === "expenses")?.tableId;
          const metricsId = initialTables.find((t) => t.name === "v1:metrics")?.tableId;
          const upperUmlautId = initialTables.find((t) => t.name === "Ä")?.tableId;
          const lowerUmlautId = initialTables.find((t) => t.name === "ä")?.tableId;
          expect(expensesId).toBeTruthy();
          expect(metricsId).toBeTruthy();
          expect(upperUmlautId).toBeTruthy();
          expect(lowerUmlautId).toBeTruthy();
          expect(upperUmlautId).not.toBe(lowerUmlautId);

          const folder = yield* spaceFolders.createFolder({ projectId, name: "Finance" });

          // Nonexistent Base table is rejected (F7).
          expect(
            yield* spaceFolders
              .moveItems({
                folderId: folder.id,
                items: [{ kind: "base", projectId, tableName: "ghost_table" }],
              })
              .pipe(Effect.flip),
          ).toMatchObject({ code: "not_found" });

          // ASCII case-insensitive moves resolve to stable table_id while SQLite-distinct non-ASCII tables ("Ä" vs "ä") stay distinct (F3, F7).
          const moved = yield* spaceFolders.moveItems({
            folderId: folder.id,
            items: [
              { kind: "base", projectId, tableName: "EXPENSES" },
              { kind: "base", projectId, tableName: "V1:METRICS" },
              { kind: "base", projectId, tableName: "Ä" },
              { kind: "base", projectId, tableName: "ä" },
            ],
          });
          expect(moved.movedCount).toBe(4);
          expect((yield* spaceFolders.list()).memberships.map((m) => m.itemKey).sort()).toEqual(
            [
              formatBaseSpaceFolderItemKey(projectId, expensesId!),
              formatBaseSpaceFolderItemKey(projectId, metricsId!),
              formatBaseSpaceFolderItemKey(projectId, upperUmlautId!),
              formatBaseSpaceFolderItemKey(projectId, lowerUmlautId!),
            ].sort(),
          );

          // Real db.migrate rename preserves table_id automatically, so ledger keeps the exact Finance membership (F4).
          yield* db.migrate({
            projectId,
            name: "rename_expenses",
            sql: "ALTER TABLE expenses RENAME TO ledger",
            source: "agent",
          });
          const afterRenameTables = yield* db.tables({ projectId });
          expect(afterRenameTables.find((t) => t.name === "ledger")?.tableId).toBe(expensesId);

          // Creating a brand-new table reusing "expenses" gets a new table_id and NEVER inherits the old membership (F4).
          yield* db.createTable({
            projectId,
            name: "expenses",
            description: "Brand new expenses table",
            sql: "CREATE TABLE expenses (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL)",
          });
          const reusedExpensesId = (yield* db.tables({ projectId })).find(
            (t) => t.name === "expenses",
          )?.tableId;
          expect(reusedExpensesId).toBeTruthy();
          expect(reusedExpensesId).not.toBe(expensesId);
          expect(
            (yield* spaceFolders.list()).memberships.find(
              (m) => m.itemKey === formatBaseSpaceFolderItemKey(projectId, reusedExpensesId!),
            ),
          ).toBeUndefined();

          // Soft-trashing "ledger" and creating an unrelated replacement table named "ledger" gives the replacement
          // a brand-new table_id (never inherits Finance); restoring the trashed table recovers its original table_id in Finance (F4).
          const trashed = yield* db.trashTable({ projectId, name: "ledger" });
          yield* db.createTable({
            projectId,
            name: "ledger",
            description: "Unrelated replacement while original is trashed",
            sql: "CREATE TABLE ledger (id INTEGER PRIMARY KEY)",
          });
          const replacementLedgerId = (yield* db.tables({ projectId })).find(
            (t) => t.name === "ledger",
          )?.tableId;
          expect(replacementLedgerId).toBeTruthy();
          expect(replacementLedgerId).not.toBe(expensesId);
          expect(
            (yield* spaceFolders.list()).memberships.find(
              (m) => m.itemKey === formatBaseSpaceFolderItemKey(projectId, replacementLedgerId!),
            ),
          ).toBeUndefined();

          yield* db.migrate({
            projectId,
            name: "drop_replacement_ledger",
            sql: "DROP TABLE ledger",
            source: "agent",
          });
          yield* db.restoreTable({ projectId, trashId: trashed.trashId });
          const restoredLedgerId = (yield* db.tables({ projectId })).find(
            (t) => t.name === "ledger",
          )?.tableId;
          expect(restoredLedgerId).toBe(expensesId);
          expect(
            (yield* spaceFolders.list()).memberships.find(
              (m) => m.itemKey === formatBaseSpaceFolderItemKey(projectId, restoredLedgerId!),
            )?.folderId,
          ).toBe(folder.id);

          // Dropping ledger permanently and recreating it gets a fresh table_id and does NOT inherit Finance (F4).
          yield* db.migrate({
            projectId,
            name: "drop_ledger",
            sql: "DROP TABLE ledger",
            source: "agent",
          });
          yield* db.createTable({
            projectId,
            name: "ledger",
            description: "Recreated ledger",
            sql: "CREATE TABLE ledger (id INTEGER PRIMARY KEY)",
          });
          const recreatedLedgerId = (yield* db.tables({ projectId })).find(
            (t) => t.name === "ledger",
          )?.tableId;
          expect(recreatedLedgerId).toBeTruthy();
          expect(recreatedLedgerId).not.toBe(expensesId);
          expect(
            (yield* spaceFolders.list()).memberships.find(
              (m) => m.itemKey === formatBaseSpaceFolderItemKey(projectId, recreatedLedgerId!),
            ),
          ).toBeUndefined();
        }).pipe(Effect.provide(projectDbLayer));
      }),
    ),
);

it("creates _base_fields metadata from createTable fields, rolls back invalid fields, and auto-upgrades legacy 6-column _base_fields", async () => {
  await using db = await fixture();

  // Rejects unknown columns without creating the table or writing a migration file.
  await expect(
    db.run((service) =>
      service.createTable({
        projectId,
        name: "clippings",
        description: "Saved clippings",
        sql: "CREATE TABLE clippings (id INTEGER PRIMARY KEY, title TEXT, url TEXT)",
        fields: [{ column: "missing_col", label: "Missing" }],
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });
  expect(await db.tables()).toEqual([]);

  // Rejects duplicate field metadata for the same column (case-insensitive).
  await expect(
    db.run((service) =>
      service.createTable({
        projectId,
        name: "clippings",
        description: "Saved clippings",
        sql: "CREATE TABLE clippings (id INTEGER PRIMARY KEY, title TEXT)",
        fields: [
          { column: "title", label: "标题" },
          { column: "TITLE", label: "重复" },
        ],
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });
  expect(await db.tables()).toEqual([]);

  // Valid createTable with fields bootstraps _base_fields (with label), infers kind, and preserves column order (position NULL).
  await db.run((service) =>
    service.createTable({
      projectId,
      name: "clippings",
      description: "Saved clippings",
      sql: "CREATE TABLE clippings (id INTEGER PRIMARY KEY, entry_type TEXT, title TEXT, url TEXT, raw_content TEXT)",
      fields: [
        {
          column: "entry_type",
          label: "类型",
          options: [{ value: "article", label: "文章", color: "blue" }],
        },
        { column: "title", label: "标题" },
        { column: "url", label: "原文链接" },
        { column: "raw_content", label: "原始内容", hidden: true },
      ],
    }),
  );

  const savedFields = (
    await db.query(
      "SELECT table_name, column_name, kind, options, position, hidden, label FROM _base_fields ORDER BY column_name",
    )
  ).rows;
  expect(savedFields).toEqual([
    {
      table_name: "clippings",
      column_name: "entry_type",
      kind: "select",
      options: '[{"value":"article","label":"文章","color":"blue"}]',
      position: null,
      hidden: 0,
      label: "类型",
    },
    {
      table_name: "clippings",
      column_name: "raw_content",
      kind: "text",
      options: null,
      position: null,
      hidden: 1,
      label: "原始内容",
    },
    {
      table_name: "clippings",
      column_name: "title",
      kind: "text",
      options: null,
      position: null,
      hidden: 0,
      label: "标题",
    },
    {
      table_name: "clippings",
      column_name: "url",
      kind: "url",
      options: null,
      position: null,
      hidden: 0,
      label: "原文链接",
    },
  ]);

  // Renaming a physical column via migration keeps its _base_fields.label intact.
  await db.migrate(
    "rename_raw_content",
    "ALTER TABLE clippings RENAME COLUMN raw_content TO body_text",
  );
  expect(
    (
      await db.query(
        "SELECT column_name, label, hidden FROM _base_fields WHERE table_name = 'clippings' AND column_name = 'body_text'",
      )
    ).rows,
  ).toEqual([{ column_name: "body_text", label: "原始内容", hidden: 1 }]);

  // ALTER TABLE on an existing table validates and applies supplied fields, and label-only upserts preserve existing kind/hidden.
  await expect(
    db.run((service) =>
      service.migrate({
        projectId,
        name: "bad_existing_table_field",
        sql: "ALTER TABLE clippings ADD COLUMN cover TEXT",
        tables: [
          {
            name: "clippings",
            description: "Saved clippings",
            fields: [{ column: "no_such_col", label: "Nope" }],
          },
        ],
        source: "agent",
      }),
    ),
  ).rejects.toMatchObject({ code: "invalid_request" });
  await db.run((service) =>
    service.migrate({
      projectId,
      name: "add_cover_column",
      sql: "ALTER TABLE clippings ADD COLUMN cover TEXT",
      tables: [
        {
          name: "clippings",
          description: "Saved clippings",
          fields: [{ column: "cover", label: "封面", kind: "attachment", hidden: true }],
        },
      ],
      source: "agent",
    }),
  );
  await db.run((service) =>
    service.migrate({
      projectId,
      name: "relabel_cover_column",
      sql: "CREATE INDEX idx_clippings_title ON clippings(title)",
      tables: [
        {
          name: "clippings",
          description: "Saved clippings",
          fields: [{ column: "cover", label: "主图封面" }],
        },
      ],
      source: "agent",
    }),
  );
  expect(
    (
      await db.query(
        "SELECT column_name, kind, hidden, label FROM _base_fields WHERE table_name = 'clippings' AND column_name = 'cover'",
      )
    ).rows,
  ).toEqual([{ column_name: "cover", kind: "attachment", hidden: 1, label: "主图封面" }]);

  // Legacy 6-column _base_fields created with a 6-value positional INSERT in the same migration succeeds and is upgraded before commit.
  await using legacyDb = await fixture();
  await legacyDb.create();
  await legacyDb.migrate(
    "legacy_base_fields",
    `CREATE TABLE _base_fields (
      table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,
      options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (table_name, column_name)
    ) WITHOUT ROWID;
    INSERT INTO _base_fields VALUES ('expenses', 'amount', 'number', NULL, 0, 0);`,
    [{ name: "_base_fields", description: "Legacy Base field metadata" }],
  );
  await legacyDb.exec(
    "UPDATE _base_fields SET label = ? WHERE table_name = 'expenses' AND column_name = 'amount'",
    ["金额"],
  );
  expect((await legacyDb.query("SELECT column_name, kind, label FROM _base_fields")).rows).toEqual([
    { column_name: "amount", kind: "number", label: "金额" },
  ]);

  // An existing on-disk database with a 6-column _base_fields plus a pending legacy 6-value positional insert recovers cleanly and upgrades afterward.
  await using diskLegacy = await fixture();
  await diskLegacy.create();
  await diskLegacy.restart();
  {
    using raw = new NodeSqlite.DatabaseSync(diskLegacy.filename);
    raw.exec(`
      CREATE TABLE _base_fields (
        table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,
        options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (table_name, column_name)
      ) WITHOUT ROWID;
      INSERT INTO _base_fields (table_name, column_name, kind, hidden)
      VALUES ('expenses', 'amount', 'number', 0);
    `);
  }
  await NodeFSP.writeFile(
    NodePath.join(diskLegacy.migrations, "0002_legacy_positional_insert.sql"),
    `-- bottega: {"source":"agent"}\nINSERT INTO _base_fields VALUES ('expenses', 'id', 'number', NULL, 0, 1);\n`,
    "utf8",
  );
  await diskLegacy.exec(
    "UPDATE _base_fields SET label = ? WHERE table_name = 'expenses' AND column_name = 'amount'",
    ["消费金额"],
  );
  expect(
    (
      await diskLegacy.query(
        "SELECT column_name, hidden, label FROM _base_fields ORDER BY column_name",
      )
    ).rows,
  ).toEqual([
    { column_name: "amount", hidden: 0, label: "消费金额" },
    { column_name: "id", hidden: 1, label: null },
  ]);

  // A multi-file pending legacy sequence (creating 6-column _base_fields in file 1 and positional 6-value inserting in file 2) recovers cleanly and upgrades afterward.
  await using multiFileLegacy = await fixture();
  await NodeFSP.mkdir(multiFileLegacy.migrations, { recursive: true });
  await NodeFSP.writeFile(
    NodePath.join(multiFileLegacy.migrations, "0001_legacy_base_fields.sql"),
    `-- bottega: {"source":"agent","tables":[{"name":"expenses","description":"Daily expenses"},{"name":"_base_fields","description":"Legacy Base field metadata"}]}\nCREATE TABLE expenses (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL);\nCREATE TABLE _base_fields (\n  table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,\n  options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,\n  PRIMARY KEY (table_name, column_name)\n) WITHOUT ROWID;\n`,
    "utf8",
  );
  await NodeFSP.writeFile(
    NodePath.join(multiFileLegacy.migrations, "0002_legacy_seed.sql"),
    `-- bottega: {"source":"agent"}\nINSERT INTO _base_fields VALUES ('expenses', 'amount', 'number', NULL, 0, 0);\n`,
    "utf8",
  );
  await multiFileLegacy.exec(
    "UPDATE _base_fields SET label = ? WHERE table_name = 'expenses' AND column_name = 'amount'",
    ["支出金额"],
  );
  expect(
    (await multiFileLegacy.query("SELECT column_name, kind, label FROM _base_fields")).rows,
  ).toEqual([{ column_name: "amount", kind: "number", label: "支出金额" }]);
});

it("applies the storyboard-base skill SQL migration once and auto-appends rows that omit position", async () => {
  await using db = await fixture();
  const skillPath = NodePath.resolve(
    import.meta.dirname,
    "../../../../docs/bottega/examples/skills/storyboard-base/SKILL.md",
  );
  const skill = await NodeFSP.readFile(skillPath, "utf8");
  const sql = /```sql\n([\s\S]+?)\n```/.exec(skill)?.[1];
  expect(sql).toBeTruthy();

  await db.migrate("storyboard_launch_video", sql!, [
    { name: "_base_fields", description: "How Base displays each column." },
    { name: "_base_views", description: "Saved Base views for each table." },
    {
      name: "storyboard_launch_video",
      description: "Storyboard shots for the Launch Video script.",
    },
  ]);

  await db.exec(
    "INSERT INTO storyboard_launch_video (position, category, duration_sec, content) VALUES (?, ?, ?, ?)",
    [1000, "A-ROLL", 5, "Opening hook"],
  );
  await db.exec(
    "INSERT INTO storyboard_launch_video (position, category, duration_sec, content) VALUES (?, ?, ?, ?)",
    [2000, "B-ROLL", 7, "Product hero reveal"],
  );

  // Simulate Base "+ Add row" omitting position so the AFTER INSERT trigger appends at MAX(position) + 1000.
  const firstAuto = await db.run((service) =>
    service.exec({
      projectId,
      sql: "INSERT INTO storyboard_launch_video (category, duration_sec, content) VALUES (?, ?, ?)",
      params: ["B-ROLL", 4, "Closing CTA"],
      source: "app",
      guard: { kind: "insert", table: "storyboard_launch_video" },
    }),
  );
  expect(firstAuto.changes).toBe(1);
  expect(firstAuto.rejected).toBeUndefined();

  const secondAuto = await db.run((service) =>
    service.exec({
      projectId,
      sql: "INSERT INTO storyboard_launch_video (content) VALUES (?)",
      params: ["End slate"],
      source: "app",
      guard: { kind: "insert", table: "storyboard_launch_video" },
    }),
  );
  expect(secondAuto.changes).toBe(1);
  expect(secondAuto.rejected).toBeUndefined();

  const ordered = await db.run((service) =>
    service.query({
      projectId,
      sql: "SELECT id, position, content FROM storyboard_launch_video ORDER BY position ASC, id ASC",
      withRecordIdentity: "storyboard_launch_video",
    }),
  );
  expect(ordered.rows).toEqual([
    { id: 1, position: 1000, content: "Opening hook" },
    { id: 2, position: 2000, content: "Product hero reveal" },
    { id: 3, position: 3000, content: "Closing CTA" },
    { id: 4, position: 4000, content: "End slate" },
  ]);
  expect(ordered.recordIdentity?.tableId).toBeTruthy();
  expect(ordered.recordIdentity?.rowRevisions).toHaveLength(4);

  // Replacing only the table name token for a second script creates isolated views and fields
  // without overwriting the first script's saved views.
  const secondScriptSql = sql!.replaceAll("storyboard_launch_video", "storyboard_announcement");
  await db.migrate("storyboard_announcement", secondScriptSql, [
    {
      name: "storyboard_announcement",
      description: "Storyboard shots for the Announcement script.",
    },
  ]);
  const tables = await db.tables();
  expect(tables.map((table) => table.name)).toEqual(
    expect.arrayContaining(["storyboard_announcement", "storyboard_launch_video"]),
  );
  const views = await db.query(
    "SELECT id, table_name, kind FROM _base_views ORDER BY table_name ASC, position ASC",
  );
  expect(views.rows).toEqual([
    { id: "storyboard_announcement_table", table_name: "storyboard_announcement", kind: "table" },
    {
      id: "storyboard_announcement_gallery",
      table_name: "storyboard_announcement",
      kind: "gallery",
    },
    { id: "storyboard_launch_video_table", table_name: "storyboard_launch_video", kind: "table" },
    {
      id: "storyboard_launch_video_gallery",
      table_name: "storyboard_launch_video",
      kind: "gallery",
    },
  ]);
});

/**
 * [INPUT]: ProjectDb backed by an isolated SQLite database.
 * [OUTPUT]: Checks that failed schema and row writes leave a consistent database and recoverable backup.
 * [POS]: Daily tests for the ProjectDb service.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The test opens native SQLite backup files.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { fixture, projectId } from "./ProjectDb.process-fixture.ts";
import { readBaseIndex } from "./tableIndex/BaseTableIndex.ts";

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
  const newBackups = (await NodeFSP.readdir(backups)).filter(
    (name) => !previousBackups.includes(name),
  );
  expect(newBackups).toHaveLength(1);
  using backup = new NodeSqlite.DatabaseSync(NodePath.join(backups, newBackups[0]!), {
    readOnly: true,
  });
  expect(backup.prepare("SELECT amount FROM expenses").all()).toEqual([{ amount: 35 }]);
  expect(
    await db.migrate("rename_expenses", "ALTER TABLE expenses RENAME TO spending"),
  ).toMatchObject({
    id: 2,
  });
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

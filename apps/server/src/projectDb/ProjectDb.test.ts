/**
 * [INPUT]: ProjectDb backed by an isolated SQLite database.
 * [OUTPUT]: Checks that failed schema and row writes leave a consistent database and recoverable backup.
 * [POS]: Daily tests for the ProjectDb service.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off -- The test opens native SQLite backup files.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { expect, it } from "vite-plus/test";
import { fixture } from "./ProjectDb.process-fixture.ts";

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

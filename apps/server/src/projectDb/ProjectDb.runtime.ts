/**
 * [INPUT]: The isolated project fixture, subprocess fixtures, and node:sqlite.
 * [OUTPUT]: Repeatable checks for the SQL, migration, time limit, and file lifecycle contracts.
 * [POS]: Runs under both standalone Node and the Node bundled with Electron. ProjectDb.changes.runtime.ts holds the change subscription cases.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- Node's own test runner exercises the real filesystem, a separate SQLite process, and the timers of the main thread.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeTest from "node:test";
import * as NodeTimersPromises from "node:timers/promises";
import {
  ProjectDbExecResult,
  ProjectDbMigrateInput,
  type ProjectDbErrorCode,
} from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import {
  create,
  expense,
  fixture,
  projectId,
  secondId,
  slowCount,
  spawnProjectDb,
} from "./ProjectDb.process-fixture.ts";

const decodeExecResult = Schema.decodeSync(ProjectDbExecResult);
const decodeMigrationInput = Schema.decodeSync(ProjectDbMigrateInput);

const rejects = (operation: Promise<unknown>, code: ProjectDbErrorCode, message?: RegExp) =>
  NodeAssert.rejects(operation, (error: unknown) => {
    NodeAssert.equal((error as { code?: unknown }).code, code);
    if (message) NodeAssert.match((error as Error).message, message);
    return true;
  });

NodeTest.test("query refuses INSERT", async () => {
  await using db = await fixture();
  await db.create();
  await rejects(db.query("INSERT INTO expenses (amount) VALUES (35)"), "sql_not_allowed");
  NodeAssert.deepEqual((await db.query("SELECT * FROM expenses")).rows, []);
});

NodeTest.test("query rejects a second statement", async () => {
  await using db = await fixture();
  await rejects(db.query("SELECT 1; /* separator */ SELECT 2"), "multiple_statements");
});

NodeTest.test("exec rejects a second statement with no partial write", async () => {
  await using db = await fixture();
  await db.create();
  await rejects(
    db.exec("INSERT INTO expenses (amount) VALUES (35); DELETE FROM expenses"),
    "multiple_statements",
  );
  NodeAssert.deepEqual((await db.query("SELECT * FROM expenses")).rows, []);
});

NodeTest.test("a single terminator can have trailing whitespace and comments", async () => {
  await using db = await fixture();
  await db.create();
  await db.exec(" INSERT INTO expenses (amount) VALUES (35) /* before */ ; -- after\n ");
  NodeAssert.deepEqual((await db.query(" SELECT amount FROM expenses ; /* comment */ \r\n")).rows, [
    { amount: 35 },
  ]);
});

NodeTest.test("the write result preserves a row ID above the safe integer limit", async () => {
  await using db = await fixture();
  await db.create();
  const id = "9007199254740993";
  const result = await db.exec(`INSERT INTO expenses (id, amount) VALUES (${id}, 35)`);
  NodeAssert.deepEqual(decodeExecResult(result), {
    changes: 1,
    lastInsertRowid: id,
  });
  NodeAssert.deepEqual((await db.query("SELECT id FROM expenses")).rows, [{ id }]);
});

NodeTest.test("quoted semicolons and comment semicolons stay inside the statement", async () => {
  await using db = await fixture();
  NodeAssert.deepEqual(
    (
      await db.query(
        "WITH [a;b] AS (SELECT 'it''s; fine' AS \"semi;colon\") /* ; */ SELECT * FROM [a;b]",
      )
    ).rows,
    [{ "semi;colon": "it's; fine" }],
  );
});

NodeTest.test("exec refuses DROP TABLE and read or diagnostic statements", async () => {
  await using db = await fixture();
  await db.create();
  for (const sql of [
    "DROP TABLE expenses",
    "SELECT * FROM expenses",
    "EXPLAIN DELETE FROM expenses",
  ]) {
    await rejects(db.exec(sql), "sql_not_allowed");
  }
  NodeAssert.equal((await db.tables())[0]?.name, "expenses");
});

NodeTest.test("exec refuses direct writes to the catalog", async () => {
  await using db = await fixture();
  await db.create();
  await rejects(db.exec("DELETE FROM _BoTtEgA_tables"), "reserved_table");
  NodeAssert.equal((await db.tables())[0]?.description, expense.description);
});

NodeTest.test("exec refuses a trigger that writes to the catalog", async () => {
  await using db = await fixture();
  await db.create();
  {
    using external = new NodeSqlite.DatabaseSync(db.filename);
    external.exec(`CREATE TRIGGER forbidden AFTER INSERT ON expenses
      BEGIN DELETE FROM _bottega_tables; END;`);
  }
  await rejects(db.exec("INSERT INTO expenses (amount) VALUES (35)"), "reserved_table");
  NodeAssert.deepEqual((await db.query("SELECT * FROM expenses")).rows, []);
});

NodeTest.test(
  "a migration cannot delete the migration ledger or rename to a reserved table",
  async () => {
    await using db = await fixture();
    await db.create();
    for (const sql of [
      "DROP TABLE _bottega_migrations",
      "ALTER TABLE expenses RENAME TO _bottega_collision",
    ]) {
      await rejects(db.migrate("remove_ledger", sql), "migration_failed");
    }
    NodeAssert.equal((await db.query("SELECT id FROM _bottega_migrations")).rows.length, 1);
    NodeAssert.equal((await db.tables())[0]?.name, "expenses");
  },
);

const metadataPurposes = [
  { name: "_base_fields", description: "How Base displays each column." },
  { name: "_base_views", description: "Saved Base views for each table." },
];
const saveView =
  "INSERT INTO _base_views (id, table_name, name, kind, config, position) VALUES (?, ?, ?, ?, ?, ?)";
const view = ["by-amount", "expenses", "By amount", "table", "{}", 0];

// The use-base skill gives an agent this migration for a project without Base's metadata tables.
async function skillMetadataSql() {
  const skill = await NodeFSP.readFile(
    NodePath.join(import.meta.dirname, "../../skills/use-base/SKILL.md"),
    "utf8",
  );
  const sql = /```sql\n(CREATE TABLE IF NOT EXISTS _base_fields[^`]+)```/.exec(skill)?.[1];
  NodeAssert.ok(sql, "The use-base skill has no metadata migration.");
  return sql;
}

NodeTest.test(
  "an agent creates Base's metadata tables with the skill's migration and saves a view",
  async () => {
    await using db = await fixture();
    await db.create();
    const sql = await skillMetadataSql();
    await db.migrate("base_tables", sql, metadataPurposes);
    await db.exec(saveView, view);
    await db.migrate("base_tables_again", sql);
    NodeAssert.deepEqual((await db.query("SELECT id, table_name FROM _base_views")).rows, [
      { id: "by-amount", table_name: "expenses" },
    ]);
  },
);

NodeTest.test("an agent cannot define or change Base's tables in any other way", async () => {
  await using db = await fixture();
  await db.create();
  const [fields, views] = (await skillMetadataSql()).split(
    /(?=CREATE TABLE IF NOT EXISTS _base_views)/,
  );
  NodeAssert.ok(fields && views);
  const purposes = [...metadataPurposes, { name: "_base_notes", description: "Notes" }];
  const denied = (name: string, sql: string) =>
    rejects(db.migrate(name, sql, purposes), "migration_failed", /Base manages that table/);
  await denied("fewer_columns", "CREATE TABLE _base_views (id TEXT PRIMARY KEY, name TEXT)");
  await denied(
    "extra_column",
    views.replace("position INTEGER NOT NULL", "position INTEGER NOT NULL, owner TEXT"),
  );
  await denied("nullable_config", views.replace("config TEXT NOT NULL", "config TEXT"));
  await denied("rowid_fields", fields.replace(" WITHOUT ROWID", ""));
  await denied("unique_name", views.replace("name TEXT NOT NULL", "name TEXT NOT NULL UNIQUE"));
  await denied(
    "foreign_key",
    views.replace("table_name TEXT", "table_name TEXT REFERENCES expenses"),
  );
  await denied("strict_views", views.replace(");", ") STRICT;"));
  await denied("other_default", fields.replace("DEFAULT 0", "DEFAULT 1"));
  await denied("other_case", views.replace("_base_views", "_Base_Views"));
  await denied("other_table", "CREATE TABLE _base_notes (id INTEGER PRIMARY KEY)");
  await denied("renamed_table", "ALTER TABLE expenses RENAME TO _base_views");
  NodeAssert.deepEqual(
    (await db.tables()).map(({ name }) => name),
    ["expenses"],
  );

  await db.migrate("base_tables", fields + views, metadataPurposes);
  await denied("drop_fields", "DROP TABLE _base_fields");
  await denied("alter_fields", "ALTER TABLE _base_fields ADD COLUMN note TEXT");
  await denied("rename_fields", "ALTER TABLE _base_fields RENAME TO field_settings");
  await denied("rename_column", "ALTER TABLE _base_views RENAME COLUMN config TO settings");
  await denied("index_views", "CREATE INDEX views_by_table ON _base_views (table_name)");
  await denied("replace_views", "DROP TABLE _base_views; CREATE TABLE _base_views (id TEXT)");
  await db.exec(saveView, view);
  NodeAssert.equal((await db.query("SELECT id FROM _base_views")).rows.length, 1);
});

NodeTest.test(
  "a failing second migration statement rolls back SQL and removes the staged file",
  async () => {
    await using db = await fixture();
    await rejects(
      db.migrate("bad_migration", `${create}; INSERT INTO missing_table VALUES (0)`, [expense]),
      "migration_failed",
    );
    NodeAssert.deepEqual(await db.tables(), []);
    NodeAssert.deepEqual(await NodeFSP.readdir(db.migrations), []);
    // The rollback is certain, so the attempt's own backup is deleted with it.
    NodeAssert.equal((await NodeFSP.readdir(NodePath.join(db.folder, "backups"))).length, 0);
  },
);

NodeTest.test("new tables require a nonempty purpose", async () => {
  await using db = await fixture();
  await rejects(db.migrate("no_purpose", create), "invalid_request");
  NodeAssert.deepEqual(await db.tables(), []);
});

NodeTest.test(
  "a built-in app can apply a migration and retain its catalog attribution",
  async () => {
    await using db = await fixture();
    const input = decodeMigrationInput({
      projectId,
      name: "expenses",
      sql: create,
      tables: [expense],
      source: "app:bottega.base",
    });
    await db.run((service) => service.migrate(input));
    NodeAssert.deepEqual((await db.query("SELECT created_by_app FROM _bottega_tables")).rows, [
      { created_by_app: "bottega.base" },
    ]);
  },
);

NodeTest.test(
  "recreating a table requires a new purpose and replaces its catalog entry",
  async () => {
    await using db = await fixture();
    await db.create();
    const rebuild = "DROP TABLE expenses; CREATE TABLE expenses (total INTEGER)";
    await rejects(db.migrate("rebuild_without_purpose", rebuild), "invalid_request");
    NodeAssert.equal((await db.tables())[0]?.description, expense.description);
    await db.migrate("rebuild_expenses", rebuild, [
      { name: "expenses", description: "Annual totals" },
    ]);
    await db.migrate("ensure_expenses", "CREATE TABLE IF NOT EXISTS expenses (total INTEGER)");
    NodeAssert.equal((await db.tables())[0]?.description, "Annual totals");
  },
);

NodeTest.test("table purposes follow the underlying tables when they swap names", async () => {
  await using db = await fixture();
  await db.migrate("create_tables", `${create}; CREATE TABLE contacts (name TEXT)`, [
    expense,
    { name: "contacts", description: "People and organizations" },
  ]);
  await db.migrate(
    "swap_tables",
    `ALTER TABLE expenses RENAME TO previous_expenses;
     ALTER TABLE contacts RENAME TO expenses;
     ALTER TABLE previous_expenses RENAME TO contacts;`,
  );
  NodeAssert.deepEqual(
    (await db.tables()).map(({ name, description, columns }) => ({
      name,
      description,
      columns: columns.map((column) => column.name),
    })),
    [
      { name: "contacts", description: expense.description, columns: ["id", "amount"] },
      { name: "expenses", description: "People and organizations", columns: ["name"] },
    ],
  );
});

NodeTest.test(
  "a table recreated after dropping its alias gets a new purpose even if SQLite reuses the page",
  async () => {
    await using db = await fixture();
    await db.create();
    const before = await db.query("SELECT rootpage FROM sqlite_schema WHERE name = 'expenses'");
    const rebuild = `ALTER TABLE expenses RENAME TO temp_expenses;
    DROP TABLE temp_expenses;
    CREATE TABLE expenses (month TEXT, total INTEGER);`;
    await rejects(db.migrate("missing_purpose", rebuild), "invalid_request");
    await db.migrate("monthly_expenses", rebuild, [
      { name: "expenses", description: "Monthly totals" },
    ]);
    NodeAssert.deepEqual(
      await db.query("SELECT rootpage FROM sqlite_schema WHERE name = 'expenses'"),
      before,
    );
    const [table] = await db.tables();
    NodeAssert.equal(table?.description, "Monthly totals");
    NodeAssert.deepEqual(
      table?.columns.map(({ name }) => name),
      ["month", "total"],
    );
  },
);

NodeTest.test("concurrent migrations get consecutive IDs and keep both tables", async () => {
  await using db = await fixture();
  const ids = await Promise.all([
    db.migrate("expenses", create, [expense]),
    db.migrate("income", "CREATE TABLE income (value INTEGER)", [
      { name: "income", description: "Money received" },
    ]),
  ]);
  NodeAssert.deepEqual(ids.map(({ id }) => id).sort(), [1, 2]);
  NodeAssert.deepEqual(
    (await db.tables()).map(({ name }) => name),
    ["expenses", "income"],
  );
  NodeAssert.equal((await NodeFSP.readdir(NodePath.join(db.folder, "backups"))).length, 2);
});

NodeTest.test(
  "two running services assign distinct migration IDs on the same database",
  async () => {
    await using db = await fixture();
    await db.tables();
    // Each service opens the database alone, so the first lock it meets is the one taken below.
    await using first = spawnProjectDb(db.root, "expenses", "contend");
    NodeAssert.equal(await first.next(), "ready");
    await using second = spawnProjectDb(db.root, "income", "contend");
    NodeAssert.equal(await second.next(), "ready");
    using other = new NodeSqlite.DatabaseSync(db.filename);
    other.exec("BEGIN IMMEDIATE");
    first.start();
    second.start();
    NodeAssert.deepEqual(await Promise.all([first.next(), second.next()]), ["blocked", "blocked"]);
    other.exec("COMMIT");
    const result = await Promise.all([first.next(), second.next()]);
    NodeAssert.deepEqual(
      result
        .map((item) => {
          NodeAssert.ok(typeof item === "object");
          return item.id;
        })
        .sort(),
      [1, 2],
    );
    await Promise.all([first.exited, second.exited]);
    await db.restart();
    NodeAssert.deepEqual(
      (await db.tables()).map(({ name }) => name),
      ["expenses", "income"],
    );
  },
);

NodeTest.test(
  "opening a database detects modified files before applying pending migrations",
  async () => {
    await using db = await fixture();
    await db.create();
    const [first] = await NodeFSP.readdir(db.migrations);
    NodeAssert.ok(first);
    await NodeFSP.appendFile(NodePath.join(db.migrations, first), "\n-- changed after applying\n");
    await NodeFSP.writeFile(
      NodePath.join(db.migrations, "0002_pending.sql"),
      "DROP TABLE expenses;",
    );
    await db.restart();
    await rejects(db.tables(), "migration_modified");
    using check = new NodeSqlite.DatabaseSync(db.filename, { readOnly: true });
    NodeAssert.ok(check.prepare("SELECT name FROM sqlite_schema WHERE name = 'expenses'").get());
  },
);

NodeTest.test(
  "opening a database applies an unapplied migration with its recorded purpose",
  async () => {
    await using db = await fixture();
    await db.create();
    await NodeFSP.writeFile(
      NodePath.join(db.migrations, "0002_income.sql"),
      '-- bottega: {"source":"user","tables":[{"name":"income","description":"Money received"}]}\n' +
        "CREATE TABLE income (amount INTEGER);",
    );
    await db.restart();
    NodeAssert.equal((await db.tables())[1]?.description, "Money received");
    NodeAssert.deepEqual((await db.query("SELECT id FROM _bottega_migrations ORDER BY id")).rows, [
      { id: 1 },
      { id: 2 },
    ]);
  },
);

NodeTest.test(
  "a manual migration added after opening gets its ID before the next agent migration",
  async () => {
    await using db = await fixture();
    await db.create();
    await NodeFSP.writeFile(
      NodePath.join(db.migrations, "0002_income.sql"),
      '-- bottega: {"source":"user","tables":[{"name":"income","description":"Money received"}]}\n' +
        "CREATE TABLE income (amount INTEGER);",
    );
    const migration = await db.migrate("expense_note", "ALTER TABLE expenses ADD COLUMN note TEXT");
    NodeAssert.equal(migration.id, 3);
    await db.restart();
    NodeAssert.deepEqual(await NodeFSP.readdir(db.migrations), [
      "0001_expenses.sql",
      "0002_income.sql",
      "0003_expense_note.sql",
    ]);
    NodeAssert.deepEqual(
      (await db.tables()).map(({ name, description }) => ({ name, description })),
      [expense, { name: "income", description: "Money received" }],
    );
  },
);

NodeTest.test(
  "a write lock in one project leaves another project's database responsive",
  async () => {
    await using db = await fixture();
    await db.create();
    const other = db.root + "-other";
    await NodeFSP.mkdir(other);
    db.projects.set(secondId, { ...db.projects.get(projectId)!, workspaceRoot: other });
    await db.run((service) => service.tables({ projectId: secondId }));
    const locker = NodeChildProcess.spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import { DatabaseSync } from "node:sqlite"; const db = new DatabaseSync(process.argv[1]); db.exec("BEGIN IMMEDIATE"); process.stdout.write("locked\\n"); process.stdin.resume();',
        db.filename,
      ],
      { stdio: ["pipe", "pipe", "inherit"] },
    );
    const exited = NodeEvents.EventEmitter.once(locker, "exit");
    try {
      const locked = NodeEvents.EventEmitter.once(locker.stdout, "data");
      const status = await Promise.race([locked.then(() => "locked"), exited.then(() => "exited")]);
      NodeAssert.equal(status, "locked");
      const write = rejects(
        db.exec("INSERT INTO expenses (amount) VALUES (35)"),
        "db_error",
        /locked/i,
      );
      const read = NodeTimersPromises.setImmediate().then(() =>
        db.run((service) => service.query({ projectId: secondId, sql: "SELECT 42 AS n" })),
      );
      NodeAssert.deepEqual(await Promise.race([write.then(() => "write finished"), read]), {
        rows: [{ n: 42 }],
        hasMore: false,
      });
      await write;
    } finally {
      locker.stdin.end();
      await exited;
    }
    NodeAssert.deepEqual((await db.query("SELECT * FROM expenses")).rows, []);
  },
);

NodeTest.test("a backup failure prevents the migration from changing the database", async () => {
  await using db = await fixture();
  await db.tables();
  const backups = NodePath.join(db.folder, "backups");
  await NodeFSP.mkdir(backups, { recursive: true });
  await NodeFSP.chmod(backups, 0o500);
  try {
    await rejects(db.migrate("expenses", create, [expense]), "migration_failed");
    NodeAssert.deepEqual(await db.tables(), []);
  } finally {
    await NodeFSP.chmod(backups, 0o700);
  }
});

NodeTest.test(
  "a backup interrupted by a process exit never appears as a completed backup",
  async () => {
    await using db = await fixture();
    await db.create();
    await db.exec("INSERT INTO expenses (amount) VALUES (35)");
    const directory = NodePath.join(db.folder, "backups");
    const completed = (await NodeFSP.readdir(directory)).filter((name) => name.startsWith("data-"));
    await using child = spawnProjectDb(db.root, "interrupted", "interrupt-backup");
    NodeAssert.equal(await child.next(), "ready");
    child.start();
    NodeAssert.equal(await child.next(), "backup-started");
    await child.exited;
    NodeAssert.deepEqual(
      (await NodeFSP.readdir(directory)).filter((name) => name.startsWith("data-")),
      completed,
    );

    NodeAssert.deepEqual((await db.query("SELECT amount FROM expenses")).rows, [{ amount: 35 }]);
    await db.migrate("copy_after_exit", "ALTER TABLE expenses ADD COLUMN note TEXT");
    const retained = (await NodeFSP.readdir(directory)).sort();
    NodeAssert.equal(retained.length, completed.length + 1);
    using backup = new NodeSqlite.DatabaseSync(NodePath.join(directory, retained.at(-1)!), {
      readOnly: true,
    });
    NodeAssert.equal(backup.prepare("SELECT amount FROM expenses").get()?.amount, 35);
  },
);

NodeTest.test(
  "the migration backup includes a writer's last commit before the schema changes",
  async () => {
    await using db = await fixture();
    await db.create();
    await db.exec("INSERT INTO expenses (amount) VALUES (35)");
    await using migrator = spawnProjectDb(db.root, "income", "contend");
    NodeAssert.equal(await migrator.next(), "ready");
    using other = new NodeSqlite.DatabaseSync(db.filename);
    other.exec("BEGIN IMMEDIATE; INSERT INTO expenses (amount) VALUES (20)");

    migrator.start();
    NodeAssert.equal(await migrator.next(), "blocked");
    other.exec("COMMIT");
    NodeAssert.deepEqual(await migrator.next(), { id: 2 });
    await migrator.exited;

    const directory = NodePath.join(db.folder, "backups");
    const latest = (await NodeFSP.readdir(directory)).sort().at(-1);
    NodeAssert.ok(latest);
    using backup = new NodeSqlite.DatabaseSync(NodePath.join(directory, latest), {
      readOnly: true,
    });
    NodeAssert.deepEqual(
      backup
        .prepare("SELECT amount FROM expenses ORDER BY id")
        .all()
        .map(({ amount }) => amount),
      [35, 20],
    );
    NodeAssert.equal(
      backup.prepare("SELECT name FROM sqlite_schema WHERE name = 'income'").get(),
      undefined,
    );
  },
);

NodeTest.test("failed migration attempts do not grow the backups", async () => {
  await using db = await fixture();
  await db.create();
  const backups = NodePath.join(db.folder, "backups");
  const [original] = await NodeFSP.readdir(backups);
  for (let index = 0; index < 11; index++) {
    await rejects(db.migrate("bad_migration", "DROP TABLE missing_table"), "migration_failed");
  }
  // Each failure rolled its transaction back, so its backup duplicated the one before it and
  // was removed: the backup of the last committed migration survives every failure.
  const retained = await NodeFSP.readdir(backups);
  NodeAssert.equal(retained.length, 1);
  NodeAssert.ok(original && retained.includes(original));
  NodeAssert.deepEqual(await NodeFSP.readdir(db.migrations), ["0001_expenses.sql"]);
});

NodeTest.test("createTable reports an existing table and its purpose", async () => {
  await using db = await fixture();
  await db.create();
  await rejects(db.create(), "invalid_request", /Daily expenses/);
  NodeAssert.equal((await NodeFSP.readdir(db.migrations)).length, 1);
});

NodeTest.test("query limits rows and returns an accurate hasMore for offset pages", async () => {
  await using db = await fixture();
  const sql =
    "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<503) SELECT x FROM n";
  const first = await db.query(sql);
  NodeAssert.equal(first.rows.length, 100);
  NodeAssert.equal(first.hasMore, true);
  const rest = await db.query(sql, { limit: 500, offset: 100 });
  NodeAssert.equal(rest.rows.length, 403);
  NodeAssert.equal(rest.hasMore, false);
  NodeAssert.deepEqual(rest.rows[0], { x: 101 });
});

NodeTest.test("undefined bindings are rejected without a partial write", async () => {
  await using db = await fixture();
  await db.create();
  // Simulate a caller crossing into the service without RPC schema decoding.
  const invalid = [undefined] as unknown as ReadonlyArray<null>;
  await rejects(db.exec("INSERT INTO expenses (amount) VALUES (?)", invalid), "invalid_request");
  NodeAssert.deepEqual((await db.query("SELECT * FROM expenses")).rows, []);
});

NodeTest.test("a statement above the request size limit changes nothing", async () => {
  await using db = await fixture();
  await db.create();
  const insert = "INSERT INTO expenses (amount) SELECT length(?)";
  const limit = "x".repeat(40 * 1024 * 1024);
  const largest = limit.slice(insert.length);
  const tooLarge = (operation: Promise<unknown>) =>
    rejects(operation, "invalid_request", /larger than 40 MB/);
  await tooLarge(db.exec(insert, [largest + "x"]));
  await tooLarge(db.query(`SELECT '${limit}'`));
  await tooLarge(db.migrate("large_literal", `INSERT INTO expenses (amount) VALUES ('${limit}')`));
  NodeAssert.deepEqual((await db.query("SELECT amount FROM expenses")).rows, []);
  NodeAssert.deepEqual(await NodeFSP.readdir(db.migrations), ["0001_expenses.sql"]);
  NodeAssert.equal((await NodeFSP.readdir(NodePath.join(db.folder, "backups"))).length, 1);

  await db.exec(insert, [largest]);
  NodeAssert.deepEqual((await db.query("SELECT amount FROM expenses")).rows, [
    { amount: largest.length },
  ]);
});

NodeTest.test("a moved project stops using the open database until restored", async () => {
  await using db = await fixture();
  await db.create();
  await NodeFSP.rename(db.root, db.root + "-moved");
  try {
    await rejects(db.exec("INSERT INTO expenses (amount) VALUES (35)"), "db_error");
    await NodeAssert.rejects(NodeFSP.stat(db.root), { code: "ENOENT" });
  } finally {
    await NodeFSP.rename(db.root + "-moved", db.root);
  }
  NodeAssert.deepEqual((await db.query("SELECT * FROM expenses")).rows, []);
});

NodeTest.test("a new project at a previous project's path opens its own database", async () => {
  await using db = await fixture();
  await db.create();
  const moved = db.root + "-moved";
  await NodeFSP.rename(db.root, moved);
  await NodeFSP.mkdir(db.root);
  db.projects.set(secondId, db.projects.get(projectId)!);
  db.projects.delete(projectId);
  NodeAssert.deepEqual(await db.run((service) => service.tables({ projectId: secondId })), []);
  const previousFile = NodePath.join(moved, ".bottega", "data.db");
  using previous = new NodeSqlite.DatabaseSync(previousFile, { readOnly: true });
  NodeAssert.ok(previous.prepare("SELECT name FROM sqlite_schema WHERE name = 'expenses'").get());
  await rejects(db.tables(), "invalid_request", /Project not found/);
});

NodeTest.test("a query past its time limit fails while the main thread keeps running", async () => {
  await using db = await fixture({ query: 250 });
  await db.tables();
  let ticks = 0;
  const ticker = setInterval(() => ticks++, 5);
  try {
    await rejects(db.query(slowCount), "db_error", /time limit of 0\.25 seconds/);
  } finally {
    clearInterval(ticker);
  }
  NodeAssert.ok(ticks >= 10, `The main thread ran ${ticks} timer callbacks during the query.`);
});

NodeTest.test("the next query after a query past its time limit succeeds", async () => {
  await using db = await fixture({ query: 100 });
  await rejects(db.query(slowCount), "db_error", /time limit/);
  NodeAssert.deepEqual((await db.query("SELECT 42 AS n")).rows, [{ n: 42 }]);
});

NodeTest.test("an exec past its time limit leaves no partial write", async () => {
  await using db = await fixture({ exec: 100 });
  await db.create();
  await rejects(db.exec(`INSERT INTO expenses (amount) ${slowCount}`), "db_error", /time limit/);
  {
    using other = new NodeSqlite.DatabaseSync(db.filename);
    other.exec("BEGIN IMMEDIATE; ROLLBACK");
  }
  NodeAssert.deepEqual((await db.query("SELECT * FROM expenses")).rows, []);
  await db.exec("INSERT INTO expenses (amount) VALUES (35)");
  NodeAssert.deepEqual((await db.query("SELECT amount FROM expenses")).rows, [{ amount: 35 }]);
});

NodeTest.test("a project can recover after consecutive cancelled statements", async () => {
  await using db = await fixture({ query: 100 });
  await rejects(db.query(slowCount), "db_error", /time limit/);
  await rejects(db.query(slowCount), "db_error", /time limit/);
  NodeAssert.deepEqual((await db.query("SELECT 42 AS n")).rows, [{ n: 42 }]);
});

NodeTest.test("a timed-out migration cannot be reapplied when reopening the database", async () => {
  await using db = await fixture({ migrate: 600 });
  await db.create();
  await rejects(
    db.migrate("slow_write", `INSERT INTO expenses (amount) ${slowCount}`),
    "db_error",
    /time limit/,
  );
  await db.restart();
  NodeAssert.deepEqual((await db.query("SELECT amount FROM expenses")).rows, []);
  NodeAssert.deepEqual(await NodeFSP.readdir(db.migrations), ["0001_expenses.sql"]);
  NodeAssert.deepEqual(
    await db.migrate("add_amount", "ALTER TABLE expenses ADD COLUMN note TEXT"),
    { id: 2 },
  );
});

NodeTest.test(
  "an idle project closes its database process and the next call reopens it",
  async () => {
    await using db = await fixture({}, 20);
    await db.create();
    await db.exec("INSERT INTO expenses (amount) VALUES (35)");
    const opened = db.exits.length;
    NodeAssert.deepEqual(await db.exits.at(-1), [null, "SIGKILL"]);
    NodeAssert.deepEqual((await db.query("SELECT amount FROM expenses")).rows, [{ amount: 35 }]);
    NodeAssert.equal(db.exits.length, opened + 1);
  },
);

NodeTest.test("a call that outlasts the idle limit keeps its database process", async () => {
  await using db = await fixture({}, 20);
  NodeAssert.deepEqual((await db.query(slowCount)).rows, [{ "count(*)": 20_000_000 }]);
  NodeAssert.equal(db.exits.length, 1);
});

NodeTest.test("an insert batch with a missing primary key rejects and writes nothing", async () => {
  await using db = await fixture();
  await db.create();
  await db.migrate(
    "create_accounts",
    "CREATE TABLE Accounts (email TEXT PRIMARY KEY, label TEXT)",
    [{ name: "Accounts", description: "Account rows." }],
  );
  const batch = (sql: string) =>
    db.run((projectDb) =>
      projectDb.exec({
        projectId,
        sql,
        source: "app",
        expectedChanges: 2,
        guard: { kind: "insertBatch", table: "Accounts" },
      }),
    );
  const rejected = await batch(
    "INSERT INTO Accounts VALUES ('first@example.test', 'Valid'), ('', 'Blank')",
  );
  NodeAssert.equal((rejected as { rejected?: string }).rejected, "missing_primary_key");
  NodeAssert.equal((rejected as { changes: number }).changes, 0);
  NodeAssert.deepEqual((await db.query("SELECT email, label FROM Accounts")).rows, []);
  const accepted = await batch(
    "INSERT INTO Accounts VALUES ('first@example.test', 'Valid'), ('second@example.test', 'Second')",
  );
  NodeAssert.equal((accepted as { changes: number }).changes, 2);
  NodeAssert.equal((await db.query("SELECT COUNT(*) AS n FROM Accounts")).rows.length, 1);
});

NodeTest.test("an insert batch accepts primary keys an AFTER INSERT trigger assigns", async () => {
  await using db = await fixture();
  await db.create();
  await db.migrate(
    "create_auto_keys",
    `CREATE TABLE AutoKeys (id TEXT PRIMARY KEY, label TEXT NOT NULL);
     CREATE TRIGGER fill_key AFTER INSERT ON AutoKeys
     WHEN NEW.id IS NULL BEGIN
       UPDATE AutoKeys SET id = 'rec-' || NEW._rowid_ WHERE _rowid_ = NEW._rowid_;
     END;`,
    [{ name: "AutoKeys", description: "Rows keyed by a trigger." }],
  );
  const result = await db.run((projectDb) =>
    projectDb.exec({
      projectId,
      sql: "INSERT INTO AutoKeys (label) VALUES ('Imported first'), ('Imported second')",
      source: "app",
      expectedChanges: 2,
      guard: { kind: "insertBatch", table: "AutoKeys" },
    }),
  );
  NodeAssert.equal((result as { rejected?: string }).rejected, undefined);
  NodeAssert.equal((result as { changes: number }).changes, 2);
  NodeAssert.deepEqual((await db.query("SELECT id, label FROM AutoKeys ORDER BY _rowid_")).rows, [
    { id: "rec-1", label: "Imported first" },
    { id: "rec-2", label: "Imported second" },
  ]);
});

NodeTest.test(
  "an insert batch whose trigger blanks a key rejects with no partial write",
  async () => {
    await using db = await fixture();
    await db.create();
    await db.migrate(
      "create_accounts",
      `CREATE TABLE Accounts (email TEXT PRIMARY KEY, label TEXT);
     CREATE TRIGGER reject_email AFTER INSERT ON Accounts
     WHEN NEW.label = 'Trigger' BEGIN UPDATE Accounts SET email = NULL WHERE rowid = NEW.rowid; END;`,
      [{ name: "Accounts", description: "Account rows." }],
    );
    const result = await db.run((projectDb) =>
      projectDb.exec({
        projectId,
        sql: "INSERT INTO Accounts VALUES ('third@example.test', 'Valid'), ('fourth@example.test', 'Trigger')",
        source: "app",
        expectedChanges: 2,
        guard: { kind: "insertBatch", table: "Accounts" },
      }),
    );
    NodeAssert.equal((result as { rejected?: string }).rejected, "missing_primary_key");
    NodeAssert.equal((result as { changes: number }).changes, 0);
    NodeAssert.deepEqual((await db.query("SELECT email, label FROM Accounts")).rows, []);
  },
);

NodeTest.test(
  "TEMP revision triggers re-register across worker restarts and keep tracking row identity",
  async () => {
    await using db = await fixture();
    await db.create();
    await db.exec("INSERT INTO expenses (id, amount) VALUES (1, 10)");

    const beforeRestart = await db.run((service) =>
      service.query({
        projectId,
        sql: "SELECT id, amount FROM expenses ORDER BY id",
        withRecordIdentity: "expenses",
      }),
    );
    NodeAssert.deepEqual(beforeRestart.recordIdentity?.rowRevisions, ["0:1"]);
    const tableId = beforeRestart.recordIdentity?.tableId;
    NodeAssert.ok(tableId);

    // Restart worker process: TEMP triggers must be re-registered on open and keep incrementing.
    await db.restart();
    await db.exec("INSERT OR REPLACE INTO expenses (id, amount) VALUES (1, 99)");
    const afterRestart = await db.run((service) =>
      service.query({
        projectId,
        sql: "SELECT id, amount FROM expenses ORDER BY id",
        withRecordIdentity: "expenses",
      }),
    );
    NodeAssert.equal(afterRestart.recordIdentity?.tableId, tableId);
    NodeAssert.deepEqual(afterRestart.recordIdentity?.rowRevisions, ["0:2"]);
  },
);

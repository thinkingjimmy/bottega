/**
 * [INPUT]: Temporary project workspaces exercising all database presence and missing-database residual states.
 * [OUTPUT]: Verifies read-only classification (`has_db`, `blank_never_used_base`, `blocked_missing_db`) and zero database creation side effects.
 * [POS]: Unit tests for apps/server/src/bottega/projectMove/preflightDb.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Exercises real lstat and O_RDONLY|O_NOFOLLOW filesystem boundaries.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";
import { preflightProjectDbReadOnly } from "./preflightDb.ts";

async function makeWorkspace(stack: AsyncDisposableStack): Promise<string> {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-preflight-db-"));
  stack.defer(() => NodeFSP.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function assertNoDbCreated(workspaceRoot: string) {
  for (const name of ["data.db", "data.db-wal", "data.db-shm", "data.db-journal"]) {
    await expect(NodeFSP.lstat(NodePath.join(workspaceRoot, ".bottega", name))).rejects.toThrow();
  }
}

describe("preflightProjectDbReadOnly", () => {
  it("returns blank_never_used_base when .bottega does not exist or has no database artifacts", async () => {
    await using stack = new AsyncDisposableStack();

    // No .bottega directory at all.
    const plain = await makeWorkspace(stack);
    await NodeFSP.writeFile(NodePath.join(plain, "notes.md"), "hello\n");
    expect(await preflightProjectDbReadOnly(plain)).toEqual({ status: "blank_never_used_base" });
    await expect(NodeFSP.lstat(NodePath.join(plain, ".bottega"))).rejects.toThrow();

    // .bottega with project.json, empty migrations/backups, and valid empty base-index.json.
    const emptyBase = await makeWorkspace(stack);
    const bottega = NodePath.join(emptyBase, ".bottega");
    await NodeFSP.mkdir(NodePath.join(bottega, "migrations"), { recursive: true });
    await NodeFSP.mkdir(NodePath.join(bottega, "backups"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(bottega, "project.json"),
      JSON.stringify({ version: 1, name: "Notes", createdAt: "2026-12-20T00:00:00.000Z" }),
    );
    await NodeFSP.writeFile(
      NodePath.join(bottega, "base-index.json"),
      JSON.stringify({ version: 1, migrationId: 0, tables: [] }),
    );

    expect(await preflightProjectDbReadOnly(emptyBase)).toEqual({
      status: "blank_never_used_base",
    });
    await assertNoDbCreated(emptyBase);

    // Legacy empty base-index.json omitting migrationId also passes.
    await NodeFSP.writeFile(
      NodePath.join(bottega, "base-index.json"),
      JSON.stringify({ version: 1, tables: [] }),
    );
    expect(await preflightProjectDbReadOnly(emptyBase)).toEqual({
      status: "blank_never_used_base",
    });
    await assertNoDbCreated(emptyBase);
  });

  it("returns has_db with byte counts when data.db exists without mutating sidecar files", async () => {
    await using stack = new AsyncDisposableStack();
    const root = await makeWorkspace(stack);
    const bottega = NodePath.join(root, ".bottega");
    await NodeFSP.mkdir(bottega, { recursive: true });
    const dbPath = NodePath.join(bottega, "data.db");
    {
      using db = new NodeSqlite.DatabaseSync(dbPath);
      db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items VALUES (1);");
    }
    const stat = await NodeFSP.stat(dbPath);

    const result = await preflightProjectDbReadOnly(root);
    expect(result).toEqual({ status: "has_db", dbBytes: stat.size, walBytes: 0 });
    await expect(NodeFSP.lstat(`${dbPath}-wal`)).rejects.toThrow();
    await expect(NodeFSP.lstat(`${dbPath}-shm`)).rejects.toThrow();
  });

  it("blocks when data.db is missing and base-index.json has tables, migrationId > 0, or is corrupt", async () => {
    await using stack = new AsyncDisposableStack();

    // Case 1: base-index.json with tables.
    const withTables = await makeWorkspace(stack);
    await NodeFSP.mkdir(NodePath.join(withTables, ".bottega"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(withTables, ".bottega", "base-index.json"),
      JSON.stringify({
        version: 1,
        migrationId: 0,
        tables: [{ name: "expenses", description: "Daily expenses", pinned: true }],
      }),
    );
    expect(await preflightProjectDbReadOnly(withTables)).toMatchObject({
      status: "blocked_missing_db",
      residualPaths: [".bottega/base-index.json"],
    });
    await assertNoDbCreated(withTables);

    // Case 2: base-index.json with empty tables but migrationId > 0.
    const withMigrationId = await makeWorkspace(stack);
    await NodeFSP.mkdir(NodePath.join(withMigrationId, ".bottega"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(withMigrationId, ".bottega", "base-index.json"),
      JSON.stringify({ version: 1, migrationId: 2, tables: [] }),
    );
    expect(await preflightProjectDbReadOnly(withMigrationId)).toMatchObject({
      status: "blocked_missing_db",
      residualPaths: [".bottega/base-index.json"],
    });
    await assertNoDbCreated(withMigrationId);

    // Case 3: syntactically corrupt JSON and schema-invalid JSON.
    for (const badContent of ["{not-json", JSON.stringify({ version: 2, tables: [] }), "{}"]) {
      const corrupt = await makeWorkspace(stack);
      await NodeFSP.mkdir(NodePath.join(corrupt, ".bottega"), { recursive: true });
      await NodeFSP.writeFile(NodePath.join(corrupt, ".bottega", "base-index.json"), badContent);
      expect(await preflightProjectDbReadOnly(corrupt)).toMatchObject({
        status: "blocked_missing_db",
        residualPaths: [".bottega/base-index.json"],
      });
      await assertNoDbCreated(corrupt);
    }
  });

  it("blocks and lists every residual path for migrations, backups, orphan WAL, and symlinks", async () => {
    await using stack = new AsyncDisposableStack();

    // Combined residuals: migrations + backups + orphan WAL + populated base-index.json.
    const combined = await makeWorkspace(stack);
    const bottega = NodePath.join(combined, ".bottega");
    await NodeFSP.mkdir(NodePath.join(bottega, "migrations"), { recursive: true });
    await NodeFSP.mkdir(NodePath.join(bottega, "backups"), { recursive: true });
    await NodeFSP.writeFile(
      NodePath.join(bottega, "migrations", "0001_expenses.sql"),
      "CREATE TABLE expenses (id INTEGER PRIMARY KEY);\n",
    );
    await NodeFSP.writeFile(
      NodePath.join(bottega, "backups", "data-2026-12-20T08-00-00.000Z.db"),
      "backup-bytes",
    );
    await NodeFSP.writeFile(NodePath.join(bottega, "backups", ".DS_Store"), "");
    await NodeFSP.writeFile(NodePath.join(bottega, "data.db-wal"), "orphan-wal");

    const result = await preflightProjectDbReadOnly(combined);
    expect(result).toMatchObject({
      status: "blocked_missing_db",
      residualPaths: [
        ".bottega/data.db-wal",
        ".bottega/migrations/0001_expenses.sql",
        ".bottega/backups/.DS_Store",
        ".bottega/backups/data-2026-12-20T08-00-00.000Z.db",
      ],
    });
    await expect(NodeFSP.lstat(NodePath.join(bottega, "data.db"))).rejects.toThrow();

    // Symlinked data.db and symlinked base-index.json are both refused without following symlinks.
    const symlinkedDb = await makeWorkspace(stack);
    const external = NodePath.join(symlinkedDb, "outside.db");
    await NodeFSP.writeFile(external, "outside");
    await NodeFSP.mkdir(NodePath.join(symlinkedDb, ".bottega"), { recursive: true });
    await NodeFSP.symlink(external, NodePath.join(symlinkedDb, ".bottega", "data.db"));
    expect(await preflightProjectDbReadOnly(symlinkedDb)).toMatchObject({
      status: "blocked_missing_db",
      residualPaths: [".bottega/data.db"],
    });

    const symlinkedIndex = await makeWorkspace(stack);
    const outsideIndex = NodePath.join(symlinkedIndex, "outside-index.json");
    await NodeFSP.writeFile(
      outsideIndex,
      JSON.stringify({ version: 1, migrationId: 0, tables: [] }),
    );
    await NodeFSP.mkdir(NodePath.join(symlinkedIndex, ".bottega"), { recursive: true });
    await NodeFSP.symlink(
      outsideIndex,
      NodePath.join(symlinkedIndex, ".bottega", "base-index.json"),
    );
    expect(await preflightProjectDbReadOnly(symlinkedIndex)).toMatchObject({
      status: "blocked_missing_db",
      residualPaths: [".bottega/base-index.json"],
    });
    await assertNoDbCreated(symlinkedIndex);
  });
});

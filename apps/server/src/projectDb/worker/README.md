# worker/

> L2 | Parent [projectDb README](../README.md)

This code runs inside the subprocess of one project database.

- `Host.ts` is the subprocess entry. It answers IPC requests from `../ConnectionWorker.ts` and asks the parent for permission before each commit.
- `Connection.ts` serves table catalogs, identifies individual records for Base tool results, checks persisted primary keys after triggers, guards deletes, and opens check copies in memory. The catalog includes committed table moves after the index's last migration.
- `SqlPolicy.ts` authorizes SQL, protects Base read-only tables from schema changes, holds the one definition that a new `_base_fields` or `_base_views` table must match, collects touched tables, and retries busy SQLite operations.
- `Migrator.ts` reconciles migration IDs under the SQLite write lock, publishes backups atomically, commits table moves, remaps Base view fields and widths after column changes, and reports new tables.

## Rule for this directory

`Host.ts` sends `serve`, `makeConnection`, `makeSqlPolicy`, `makeMigrator`, and `nameKey` to Node or Electron as source text over IPC. The single-file CLI uses the same code through its internal subprocess entry point.

Inside these functions, use only parameters, local declarations, and globals. Do not use a module-level constant or an imported value: the worker fails with a `ReferenceError`, and `pnpm run test:m1:sqlite` shows it. Type imports are safe. Get Node built-ins from the `require` that `serve` receives, and get shared services from the `parts` argument.

Delete guards include the connection identity, the table's local write count, and SQLite's schema and data versions. The writer checks the guard after it acquires the transaction lock. A connection restart or a commit from another SQLite connection can make a guard stale.

[PROTOCOL]: Update this header when making changes.

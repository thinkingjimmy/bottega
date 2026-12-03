# projectDb/

> L2 | Parent [Server README](../../README.md)

- `ProjectDb.ts` owns the project database, its per-project lock, catalog refreshes, idle close, and change publishing. After an agent creates tables, it records them in the conversation.
- `ThreadBaseTables.ts` persists a card for each new Base table in the originating turn.
- `ConnectionWorker.ts` starts a SQLite subprocess for each open project or isolated App check, limits each call, and waits for a terminated process to exit.
- `Changes.ts` filters committed writes by project and table before combining pending notifications, and reports whether a project has a subscriber and when its last one leaves.
- `ProjectFolder.ts` verifies repository-local ignore rules and the Git index during project setup, database open, and Git initialization.
- `ProjectDb.runtime.ts` exercises SQLite behavior against the real Node and Electron engines.
- `ProjectDb.changes.runtime.ts` exercises change subscriptions and the idle close of a watched project against the same engines.
- `ProjectDb.process-fixture.ts` holds the isolated project fixture that both runtime files share, records the exit of each SQLite process, and starts isolated writers for contention and process-exit tests.
- [`BaseTableIndex.ts`](./tableIndex/BaseTableIndex.ts) holds the Base index used by the directory without opening a database.
- [`worker/`](./worker/README.md) holds the code that runs inside the SQLite subprocess: the SQLite connections, the SQL policy, and the migrations.

## Size limit

`query`, `exec`, `createTable`, and `migrate` reject a request whose SQL text and string parameters together exceed 40 MiB (counted in UTF-16 code units) with `invalid_request`, before the database opens a transaction, takes a backup, or writes a migration file. The WebSocket transport drops a message above 100 MiB without a reply, and the largest CSV import that Base sends is 33 MiB.

## Time limits

`query`, `exec`, and `tables` have 10 seconds. `migrate`, `createTable`, and the first open of a database have 60 seconds. A call that passes its limit fails with `db_error`, and the next call opens a new connection.

On timeout the server terminates the SQLite process and waits for its exit. The next call starts a new process. The child asks the parent before committing, so a timed-out write cannot commit after the caller receives an error.

A project with no change subscriber and no call in flight or waiting for 5 minutes closes its SQLite process under the project lock; the next call opens a new one. A project with a change subscriber keeps its process, because a new process invalidates the table versions that guard deletes, and its 5 minutes start when the last subscriber leaves.

## Process failure cases

Check an open failure, a child crash or disconnect, and service shutdown. A long query must release its CPU and allow the next query. A long write must release the SQLite lock and leave no partial data. A terminated migration must leave its backup usable and must not apply its numbered file on the next open. If commit has started, wait for the child to report the result. Keep recovery serialized with the SQLite write lock.

[PROTOCOL]: Update this header when making changes.

# persistence/bottega/

> L2 | Parent: [Repository README](../../../../../README.md)

Bottega's own migrations of the host state database. They have their own numbers and their own ledger table, `bottega_host_migrations`, so they never take an id of the upstream sequence in `../Migrations/`.

- `BottegaMigrations.ts`: The sequence. It lists the migrations, runs the pending ones after the upstream sequence, and repairs the upstream ledger of a database that an earlier Bottega build wrote.
- `lateUpstreamMigrations.ts`: The upstream migrations that an earlier Bottega build left out (108, agent feedback). A database that ran later ids without one runs it late and records it.
- `BottegaMigrations.test.ts`: Checks new databases, databases from before the split, an interrupted move, databases without migration 108, partial upstream runs, and the service preflight.
- `001_AppAiCalls.ts` – `007_BasePendingWritebacks.ts`: Bottega's host tables (App AI call metadata, prompt stash, auth session peer metadata, Space folders, project move leases, and pending Base attachment writebacks).

To add a migration, add `NNN_Name.ts` here with the next number and register it in `BottegaMigrations.ts`. Do not add a file to `../Migrations/`: upstream uses those numbers.

[PROTOCOL]: Update this header when making changes.

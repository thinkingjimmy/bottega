/**
 * [INPUT]: The upstream ledger `effect_sql_migrations` and the upstream migrations that an earlier Bottega build left out.
 * [OUTPUT]: withLateUpstreamMigrations (the history as startup leaves it), hasLateUpstreamMigrations, and runLateUpstreamMigrations.
 * [POS]: Repairs a database that ran later upstream migrations without an earlier one. `BottegaMigrations.ts` runs it before the upstream sequence reads its ledger.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import Migration0108 from "../Migrations/108_AgentFeedback.ts";

// Earlier Bottega builds ran 109 to 111 without 108. The upstream migrator runs only the ids above
// the highest one recorded, so 108 would never run there, and startup refuses such a history.
// A migration belongs here only when no other migration reads what it creates.
const LATE = [
  { id: 108, name: "AgentFeedback", table: "agent_feedback", migration: Migration0108 },
] as const;

// Only the gap that those builds left: both neighbours ran. Any other missing id stays an error.
const missing = (recorded: ReadonlyArray<{ readonly id: number }>) => {
  const ids = new Set(recorded.map((row) => row.id));
  return LATE.filter(({ id }) => !ids.has(id) && ids.has(id - 1) && ids.has(id + 1));
};

/** Upstream history with the late migrations that startup adds before it checks the history. */
export function withLateUpstreamMigrations(
  recorded: ReadonlyArray<{ readonly id: number; readonly name: string }>,
): ReadonlyArray<{ readonly id: number; readonly name: string }> {
  const late = missing(recorded);
  return late.length === 0
    ? recorded
    : [...recorded, ...late.map(({ id, name }) => ({ id, name }))].toSorted((a, b) => a.id - b.id);
}

const tableExists = Effect.fn("lateUpstreamMigrations.tableExists")(function* (table: string) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ${table}`;
  return rows.length > 0;
});

const missingInLedger = Effect.fn("lateUpstreamMigrations.missingInLedger")(function* () {
  const sql = yield* SqlClient.SqlClient;
  if (!(yield* tableExists("effect_sql_migrations"))) return [];
  const rows = yield* sql<{ readonly id: number }>`
    SELECT migration_id AS id FROM effect_sql_migrations
  `;
  return missing(rows);
});

export const hasLateUpstreamMigrations = Effect.fn("hasLateUpstreamMigrations")(function* () {
  return (yield* missingInLedger()).length > 0;
});

/** Runs each left-out migration and records it, in one transaction each. Returns their labels. */
export const runLateUpstreamMigrations = Effect.fn("runLateUpstreamMigrations")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const executed: string[] = [];
  for (const { id, name, table, migration } of yield* missingInLedger()) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        // The table without its ledger row: only the row is missing.
        if (!(yield* tableExists(table))) yield* migration;
        yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (${id}, ${name})`;
      }),
    );
    executed.push(`${id}_${name} (run late)`);
  }
  return executed;
});

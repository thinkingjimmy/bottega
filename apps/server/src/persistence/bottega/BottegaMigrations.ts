/**
 * [INPUT]: The host state database and the migration files of this directory.
 * [OUTPUT]: The Bottega migration sequence: its manifest, its ledger name, the pending check, the refusal of a newer ledger, the repair of the upstream ledger, and the runner.
 * [POS]: Keeps Bottega's host tables out of the upstream migration ids. `../Migrations.ts` calls it after the upstream sequence.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";

import Migration0001 from "./001_AppAiCalls.ts";
import Migration0002 from "./002_PromptStash.ts";
import Migration0003 from "./003_AuthSessionClientEnvironmentId.ts";
import Migration0004 from "./004_AuthSessionPeerLink.ts";
import Migration0005 from "./005_SpaceFolders.ts";
import Migration0006 from "./006_ProjectMove.ts";
import Migration0007 from "./007_BasePendingWritebacks.ts";
import Migration0008 from "./008_ActionRegistry.ts";
import Migration0009 from "./009_ConnectAccess.ts";
import Migration0010 from "./010_ConnectDeviceNotices.ts";
import Migration0011 from "./011_PeerRecovery.ts";
import Migration0012 from "./012_RevokedPeerLinks.ts";
import Migration0013 from "./013_SignOutDelegation.ts";
import Migration0014 from "./014_InlineQuestions.ts";
import Migration0015 from "./015_AppData.ts";
import Migration0016 from "./016_InstalledApps.ts";
import Migration0028 from "./028_BaseSuspensions.ts";
import Migration0027 from "./027_BaseEnrollments.ts";
import Migration0026 from "./026_BasePages.ts";
import Migration0025 from "./025_BaseChannelExpiry.ts";
import Migration0024 from "./024_BaseLifetimes.ts";
import Migration0023 from "./023_BaseReferences.ts";
import Migration0022 from "./022_BaseAccess.ts";
import Migration0021 from "./021_AppAiSources.ts";
import Migration0020 from "./020_WorkspaceGrants.ts";
import Migration0019 from "./019_ProjectAppInstalls.ts";
import Migration0018 from "./018_AppClientSurface.ts";
import Migration0017 from "./017_AppDataSchemaFloor.ts";
import { hasLateUpstreamMigrations, runLateUpstreamMigrations } from "./lateUpstreamMigrations.ts";

// Upstream numbers its migrations in `effect_sql_migrations`, and its migrator runs only the ids
// above the highest one recorded. A Bottega migration in that ledger takes an id that upstream
// uses later, and that upstream migration then never runs. Bottega counts from 1 in this ledger.
export const BOTTEGA_LEDGER = "bottega_host_migrations";

const entries = [
  [1, "AppAiCalls", Migration0001],
  [2, "PromptStash", Migration0002],
  [3, "AuthSessionClientEnvironmentId", Migration0003],
  [4, "AuthSessionPeerLink", Migration0004],
  [5, "SpaceFolders", Migration0005],
  [6, "ProjectMove", Migration0006],
  [7, "BasePendingWritebacks", Migration0007],
  [8, "ActionRegistry", Migration0008],
  [9, "ConnectAccess", Migration0009],
  [10, "ConnectDeviceNotices", Migration0010],
  [11, "PeerRecovery", Migration0011],
  [12, "RevokedPeerLinks", Migration0012],
  [13, "SignOutDelegation", Migration0013],
  [14, "InlineQuestions", Migration0014],
  [15, "AppData", Migration0015],
  [16, "InstalledApps", Migration0016],
  [17, "AppDataSchemaFloor", Migration0017],
  [18, "AppClientSurface", Migration0018],
  [19, "ProjectAppInstalls", Migration0019],
  [20, "WorkspaceGrants", Migration0020],
  [21, "AppAiSources", Migration0021],
  [22, "BaseAccess", Migration0022],
  [23, "BaseReferences", Migration0023],
  [24, "BaseLifetimes", Migration0024],
  [25, "BaseChannelExpiry", Migration0025],
  [26, "BasePages", Migration0026],
  [27, "BaseEnrollments", Migration0027],
  [28, "BaseSuspensions", Migration0028],
] as const;

export const bottegaMigrationManifest = entries.map(([id, name]) => [id, name] as const);
const latestId = Math.max(...entries.map(([id]) => id));

// Builds before the split recorded this Bottega migration under an upstream id.
const ADOPTED = { upstreamId: 103, id: 1, name: "AppAiCalls" } as const;

/** Upstream history without the row that belongs to the Bottega sequence. */
export function withoutAdoptedMigration<Row extends { readonly id: number; readonly name: string }>(
  recorded: ReadonlyArray<Row>,
): ReadonlyArray<Row> {
  return recorded.filter((row) => row.id !== ADOPTED.upstreamId || row.name !== ADOPTED.name);
}

/** Recorded Bottega migrations that this build does not have. A newer build wrote them. */
export function unknownBottegaMigrations(
  recorded: ReadonlyArray<{ readonly id: number; readonly name: string }>,
): string[] {
  return recorded.filter(({ id }) => id > latestId).map(({ id, name }) => `${id}_${name}`);
}

/**
 * Refuses a database whose Bottega ledger records migrations this build does not have: a newer
 * build wrote them, and an older app would read its tables as an ordinary project. Reads only;
 * callers are startup, the WAL precheck and maintenance, through `../Migrations.ts`.
 */
export const checkBottegaMigrationHistory = Effect.fn("BottegaMigrations.check")(function* () {
  const sql = yield* SqlClient.SqlClient;
  if (!(yield* tableExists(BOTTEGA_LEDGER))) return;
  const recorded = yield* sql<{ readonly id: number; readonly name: string }>`
    SELECT migration_id AS id, name FROM ${sql(BOTTEGA_LEDGER)} ORDER BY migration_id
  `;
  const unknown = unknownBottegaMigrations(recorded);
  if (unknown.length === 0) return;
  return yield* new Migrator.MigrationError({
    kind: "BadState",
    message: `This Bottega build does not support database migration bottega ${unknown[0]}. Its latest migration is ${latestId}. Start the build that wrote the database or update to a release that includes this migration.`,
  });
});

const tableExists = Effect.fn("BottegaMigrations.tableExists")(function* (table: string) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ${table}`;
  return rows.length > 0;
});

const hasAdoptableRow = Effect.fn("BottegaMigrations.hasAdoptableRow")(function* () {
  const sql = yield* SqlClient.SqlClient;
  if (!(yield* tableExists("effect_sql_migrations"))) return false;
  const rows = yield* sql`
    SELECT 1 FROM effect_sql_migrations
    WHERE migration_id = ${ADOPTED.upstreamId} AND name = ${ADOPTED.name}
  `;
  return rows.length > 0;
});

const latestRecordedId = Effect.fn("BottegaMigrations.latestRecordedId")(function* () {
  const sql = yield* SqlClient.SqlClient;
  if (!(yield* tableExists(BOTTEGA_LEDGER))) return 0;
  const [row] = yield* sql<{ readonly id: number | null }>`
    SELECT MAX(migration_id) AS id FROM ${sql(BOTTEGA_LEDGER)}
  `;
  return row?.id ?? 0;
});

export const hasPendingBottegaMigrations = Effect.fn("hasPendingBottegaMigrations")(function* () {
  return (
    (yield* hasAdoptableRow()) ||
    (yield* hasLateUpstreamMigrations()) ||
    (yield* latestRecordedId()) < latestId
  );
});

/**
 * Moves the ledger row of a database from before the split. The table it records stays as it is.
 * Run it before the upstream sequence reads its ledger: the row would otherwise hide upstream's
 * own migration with that id.
 */
const adoptBottegaMigrations = Effect.fn("adoptBottegaMigrations")(function* () {
  const sql = yield* SqlClient.SqlClient;
  if (!(yield* hasAdoptableRow())) return [];
  yield* sql.withTransaction(
    Effect.gen(function* () {
      // The same shape as the ledger the migrator creates.
      yield* sql`
        CREATE TABLE IF NOT EXISTS ${sql(BOTTEGA_LEDGER)} (
          migration_id integer PRIMARY KEY NOT NULL,
          created_at datetime NOT NULL DEFAULT current_timestamp,
          name VARCHAR(255) NOT NULL
        )
      `;
      // A move that stopped after this insert left both rows.
      yield* sql`
        INSERT OR IGNORE INTO ${sql(BOTTEGA_LEDGER)} (migration_id, created_at, name)
        SELECT ${ADOPTED.id}, created_at, name FROM effect_sql_migrations
        WHERE migration_id = ${ADOPTED.upstreamId} AND name = ${ADOPTED.name}
      `;
      yield* sql`
        DELETE FROM effect_sql_migrations
        WHERE migration_id = ${ADOPTED.upstreamId} AND name = ${ADOPTED.name}
      `;
    }),
  );
  return [`bottega ${ADOPTED.id}_${ADOPTED.name} (moved from ${ADOPTED.upstreamId})`];
});

/**
 * Makes the upstream ledger one that the upstream sequence accepts: moves the Bottega row out of
 * it, then runs the upstream migrations that an earlier Bottega build left out.
 */
export const repairUpstreamLedger = Effect.fn("repairUpstreamLedger")(function* () {
  return [...(yield* adoptBottegaMigrations()), ...(yield* runLateUpstreamMigrations())];
});

const run = Migrator.make({});

/** Runs the pending Bottega migrations, one transaction each, and returns their labels. */
export const runBottegaMigrations = Effect.fn("runBottegaMigrations")(function* () {
  const recorded = yield* latestRecordedId();
  const executed: string[] = [];
  for (const [id] of entries.filter(([entryId]) => entryId > recorded)) {
    const loader = Migrator.fromRecord(
      Object.fromEntries(
        entries
          .filter(([entryId]) => entryId <= id)
          .map(([entryId, name, migration]) => [`${entryId}_${name}`, migration]),
      ),
    );
    for (const [ranId, name] of yield* run({ loader, table: BOTTEGA_LEDGER })) {
      executed.push(`bottega ${ranId}_${name}`);
    }
  }
  return executed;
});

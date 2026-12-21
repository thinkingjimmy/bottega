/**
 * [INPUT]: drizzle-orm's Postgres table builders and the inherited relay schema.
 * [OUTPUT]: The relay's whole schema for migration generation: the inherited tables re-exported, plus Bottega's own tables (remote control reservations and swaps).
 * [POS]: Bottega-owned relay tables. db.ts names this file as the drizzle schema, so persistence/schema.ts stays as upstream wrote it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { sql } from "drizzle-orm";
import { index, pgTable, uniqueIndex, varchar } from "drizzle-orm/pg-core";

// drizzle-kit reads one module: every table it does not find here is dropped by the next migration.
export * from "../persistence/schema.ts";

// A computer's place to turn remote control on at sign-in. It is not a tunnel allocation and
// does not count as "on": it only keeps the account's other sign-ins from turning on while this
// computer installs the tunnel program. The link that uses it deletes it; the cron prunes the rest.
export const relayBottegaRemoteControlReservations = pgTable(
  "relay_bottega_remote_control_reservations",
  {
    requestId: varchar("request_id", { length: 64 }).primaryKey(),
    userId: varchar("user_id", { length: 191 }).notNull(),
    environmentId: varchar("environment_id", { length: 191 }).notNull(),
    createdAt: varchar("created_at", { length: 64 }).notNull(),
    expiresAt: varchar("expires_at", { length: 64 }).notNull(),
  },
  (table) => [index("idx_relay_bottega_remote_control_reservations_user").on(table.userId)],
);

// "Switch to this computer": `environmentId` takes the place of `replacedEnvironmentId`. The
// one unconfirmed swap of an account keeps its new computer unusable. `linkCredentialId` is the
// credential that the link made for the swap issued; only a new link replaces it. A confirmed
// swap stays until `expiresAt`, so a repeated confirmation gets the same answer.
export const relayBottegaRemoteControlSwaps = pgTable(
  "relay_bottega_remote_control_swaps",
  {
    requestId: varchar("request_id", { length: 64 }).primaryKey(),
    userId: varchar("user_id", { length: 191 }).notNull(),
    environmentId: varchar("environment_id", { length: 191 }).notNull(),
    replacedEnvironmentId: varchar("replaced_environment_id", { length: 191 }).notNull(),
    createdAt: varchar("created_at", { length: 64 }).notNull(),
    expiresAt: varchar("expires_at", { length: 64 }).notNull(),
    linkCredentialId: varchar("link_credential_id", { length: 64 }),
    confirmedAt: varchar("confirmed_at", { length: 64 }),
  },
  (table) => [
    index("idx_relay_bottega_remote_control_swaps_user").on(table.userId),
    uniqueIndex("idx_relay_bottega_remote_control_swaps_unconfirmed")
      .on(table.userId)
      .where(sql`${table.confirmedAt} is null`),
  ],
);

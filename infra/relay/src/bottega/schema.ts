/**
 * [INPUT]: drizzle-orm's Postgres table builders and the inherited relay schema.
 * [OUTPUT]: The relay's whole schema for migration generation: the inherited tables re-exported, plus Bottega's own tables (login revocations, device notices, remote control reservations and swaps, and what the relay keeps for billing: an account's state, the deletions to tell, the computers a purchase was started on, the computers that wait for a plan notice, and where the plan pass goes on).
 * [POS]: Bottega-owned relay tables. db.ts names this file as the drizzle schema, so persistence/schema.ts stays as upstream wrote it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

// drizzle-kit reads one module: every table it does not find here is dropped by the next migration.
export * from "../persistence/schema.ts";
export * from "./revocationSchema.ts";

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

// An account's billing state, written only while billing is on. `entitlement` is the billing
// service's last answer, a row so that every Worker isolate reads the same one. `version` is the
// highest version the relay heard of, from an answer or a change notice; a row can hold it with
// no answer. `trialReportedAt` is set when the service accepted `firstOpenedAt` as the trial's start.
export const relayBottegaBillingAccounts = pgTable(
  "relay_bottega_billing_accounts",
  {
    userId: varchar("user_id", { length: 191 }).primaryKey(),
    entitlement: jsonb("entitlement"),
    version: integer("version").notNull().default(0),
    fetchedAt: varchar("fetched_at", { length: 64 }),
    usableUntil: varchar("usable_until", { length: 64 }),
    firstOpenedAt: varchar("first_opened_at", { length: 64 }),
    trialReportedAt: varchar("trial_reported_at", { length: 64 }),
    // When the service last refused the report, so the cron tries the other accounts first.
    trialReportAttemptedAt: varchar("trial_report_attempted_at", { length: 64 }),
  },
  (table) => [
    index("idx_relay_bottega_billing_accounts_trial_unreported")
      .on(table.trialReportAttemptedAt, table.firstOpenedAt)
      .where(sql`${table.firstOpenedAt} is not null and ${table.trialReportedAt} is null`),
  ],
);

// Accounts the relay deleted while the billing service could not be told, written only while
// billing is on. The cron tells it again and removes the row when the service answered.
export const relayBottegaBillingAccountDeletions = pgTable(
  "relay_bottega_billing_account_deletions",
  {
    userId: varchar("user_id", { length: 191 }).primaryKey(),
    requestedAt: varchar("requested_at", { length: 64 }).notNull(),
    // When the service last refused the request, so the cron tries the other accounts first.
    attemptedAt: varchar("attempted_at", { length: 64 }),
  },
);

// A computer a purchase was started on, and when, written only while billing is on. For half
// an hour that computer is told to ask for its tunnel again within seconds, so a payment
// shows on it soon. A newer purchase on the same computer replaces the row, and the cron
// removes a row that is older than that.
export const relayBottegaBillingPurchaseStarts = pgTable(
  "relay_bottega_billing_purchase_starts",
  {
    userId: varchar("user_id", { length: 191 }).notNull(),
    environmentId: varchar("environment_id", { length: 191 }).notNull(),
    startedAt: varchar("started_at", { length: 64 }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.environmentId] })],
);

// A computer that is on and has not read its plan since `since`: it holds no time, or an old
// one, at which to ask again. Written only while billing is on. The plan endpoint removes the
// row when the computer reads; until then the cron tells the computer through its tunnel,
// the one it told longest ago first (`toldAt`).
export const relayBottegaBillingPendingNotices = pgTable(
  "relay_bottega_billing_pending_notices",
  {
    userId: varchar("user_id", { length: 191 }).notNull(),
    environmentId: varchar("environment_id", { length: 191 }).notNull(),
    since: varchar("since", { length: 64 }).notNull(),
    toldAt: varchar("told_at", { length: 64 }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.environmentId] })],
);

// Where the cron's plan pass goes on: the last account it is done with. The next pass begins
// behind that account, so with the account that a run was at when it ran out of time or
// stopped. One row at most; a pass that finished its round removes it, and so does the
// deletion of the account it names.
export const relayBottegaBillingPassCursor = pgTable("relay_bottega_billing_pass_cursor", {
  scan: varchar("scan", { length: 32 }).primaryKey(),
  userId: varchar("user_id", { length: 191 }).notNull(),
});

// One receipt for one grant. A retired receipt blocks a delayed confirmation until the
// event itself expires. It has no relationship to the host revocation acknowledgements.
export const deviceNotices = pgTable(
  "bottega_device_notices",
  {
    userId: varchar("user_id", { length: 191 }).notNull(),
    signInId: varchar("sign_in_id", { length: 32 }).notNull(),
    proofKeyThumbprint: varchar("proof_key_thumbprint", { length: 43 }).notNull(),
    environmentId: varchar("environment_id", { length: 191 }).notNull(),
    eventId: varchar("event_id", { length: 32 }).notNull(),
    state: varchar("state", { length: 12 }).notNull().$type<"read" | "confirmed" | "retired">(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  },
  (row) => [
    primaryKey({
      columns: [row.userId, row.signInId, row.proofKeyThumbprint, row.environmentId, row.eventId],
    }),
    index("bottega_device_notices_expiry").on(row.expiresAt),
  ],
);

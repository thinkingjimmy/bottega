/**
 * [INPUT]: The account id, opaque sign-in id, proof key and linked host identities.
 * [OUTPUT]: A per-login version and the set of hosts that have yet to confirm it.
 * [POS]: Connect relay state, independent of device notices, tunnel lifetime and billing.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const revocations = pgTable(
  "bottega_connect_revocations",
  {
    userId: varchar("user_id", { length: 191 }).notNull(),
    version: integer("version").notNull(),
    signInId: varchar("sign_in_id", { length: 191 }).notNull(),
    proofKeyThumbprint: varchar("proof_key_thumbprint", { length: 191 }).notNull(),
    targetEnvironmentId: varchar("target_environment_id", { length: 191 }),
  },
  (row) => [
    primaryKey({ columns: [row.userId, row.version] }),
    uniqueIndex("bottega_revoked_login").on(row.userId, row.proofKeyThumbprint, row.signInId),
  ],
);

// A positive receipt removes its row. A negative one can never recreate a confirmed row.
export const outstanding = pgTable(
  "bottega_connect_revocation_hosts",
  {
    userId: varchar("user_id", { length: 191 }).notNull(),
    version: integer("version").notNull(),
    environmentId: varchar("environment_id", { length: 191 }).notNull(),
    hostKey: varchar("host_key", { length: 64 }).notNull(),
    failed: boolean("failed").notNull().default(false),
  },
  (row) => [
    primaryKey({ columns: [row.userId, row.version, row.environmentId] }),
    index("bottega_revocations_for_host").on(row.userId, row.environmentId),
  ],
);

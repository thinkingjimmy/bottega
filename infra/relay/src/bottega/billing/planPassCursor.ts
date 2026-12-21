/**
 * [INPUT]: The relay database: Bottega's one-row table of the plan pass's position.
 * [OUTPUT]: read, write, clear and forget: the account behind which the cron's plan pass goes on.
 * [POS]: Bottega Connect billing: what lets a plan pass that ran out of time, or stopped, go on with the next batch of accounts, so the accounts at the end of the scan get their turn. A file of its own, so Billing.ts removes the row of a deleted account without importing the cron.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type * as RelayDb from "../../db.ts";
import { relayBottegaBillingPassCursor } from "../schema.ts";

const cursor = relayBottegaBillingPassCursor;
const SCAN = "accounts";

type Db = RelayDb.RelayDb["Service"];

/** The account the next pass begins behind, or null when the last pass finished its round. */
export const read = (db: Db) =>
  db
    .select({ userId: cursor.userId })
    .from(cursor)
    .where(eq(cursor.scan, SCAN))
    .limit(1)
    .pipe(Effect.map((rows) => rows[0]?.userId ?? null));

/** Behind a finished batch, and at the account the pass works on: the next pass begins behind it. */
export const write = (db: Db, userId: string) =>
  db
    .insert(cursor)
    .values({ scan: SCAN, userId })
    .onConflictDoUpdate({ target: cursor.scan, set: { userId } });

/** The pass finished its round: the next one begins at the start, and no account id is kept. */
export const clear = (db: Db) => db.delete(cursor).where(eq(cursor.scan, SCAN));

/** An account's deletion takes the row that names it. */
export const forget = (db: Db, userId: string) =>
  db.delete(cursor).where(and(eq(cursor.scan, SCAN), eq(cursor.userId, userId)));

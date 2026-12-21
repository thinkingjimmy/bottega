/**
 * [INPUT]: The relay database: Bottega's table of purchase starts and the record of an account's deletion.
 * [OUTPUT]: remember, startedAt and forget: the computer the account's last purchase was started on and when, written in one statement that writes nothing for a deleted account.
 * [POS]: Bottega Connect billing: what lets the relay tell the computer a purchase was started on to ask for its tunnel again within seconds. A file of its own, so Billing.ts does not import the module that imports it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type * as RelayDb from "../../db.ts";
import { relayAccountDeletions } from "../../persistence/schema.ts";
import { relayBottegaBillingPurchaseStarts } from "../schema.ts";

const purchaseStart = relayBottegaBillingPurchaseStarts;

type Db = RelayDb.RelayDb["Service"];

/**
 * Keeps the computer and the time of the account's newest purchase. The statement checks the
 * record of the account's deletion itself, so a write that races the deletion writes nothing.
 */
export const remember = (
  db: Db,
  input: { readonly userId: string; readonly environmentId: string; readonly startedAt: string },
) =>
  db.execute(
    sql`insert into ${purchaseStart} (user_id, environment_id, started_at)
      select ${input.userId}::varchar, ${input.environmentId}::varchar, ${input.startedAt}::varchar
      where not exists (
        select 1 from ${relayAccountDeletions}
        where ${relayAccountDeletions.userId} = ${input.userId}
      )
      on conflict (user_id) do update
        set environment_id = excluded.environment_id, started_at = excluded.started_at`,
  );

/** When the account's newest purchase was started on this computer; null when it was not. */
export const startedAt = (
  db: Db,
  owner: { readonly userId: string; readonly environmentId: string },
) =>
  db
    .select({ startedAt: purchaseStart.startedAt })
    .from(purchaseStart)
    .where(
      and(
        eq(purchaseStart.userId, owner.userId),
        eq(purchaseStart.environmentId, owner.environmentId),
      ),
    )
    .limit(1)
    .pipe(Effect.map((rows) => rows[0]?.startedAt ?? null));

export const forget = (db: Db, userId: string) =>
  db.delete(purchaseStart).where(eq(purchaseStart.userId, userId));

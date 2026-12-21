/**
 * [INPUT]: The relay database: Bottega's table of purchase starts and the record of an account's deletion.
 * [OUTPUT]: FOLLOW_UP_MILLIS, remember, startedAt and forget: the computers of an account a purchase was started on and when, written in one statement that writes nothing for a deleted account.
 * [POS]: Bottega Connect billing: what lets the relay tell a computer a purchase was started on to ask for its tunnel again within seconds. A file of its own, so Billing.ts does not import the module that imports it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq, lte, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type * as RelayDb from "../../db.ts";
import { relayAccountDeletions } from "../../persistence/schema.ts";
import { relayBottegaBillingPurchaseStarts } from "../schema.ts";

/** For this long after a purchase link was made for a computer, that computer asks again fast. */
export const FOLLOW_UP_MILLIS = 30 * 60 * 1_000;

const purchaseStart = relayBottegaBillingPurchaseStarts;

type Db = RelayDb.RelayDb["Service"];
type Computer = { readonly userId: string; readonly environmentId: string };

/**
 * Keeps the time of the newest purchase that was started on this computer; the starts of
 * the account's other computers stay. The statement checks the record of the account's
 * deletion itself, so a write that races the deletion writes nothing. The account's starts
 * that no longer make a computer ask fast go first, so the table keeps no old rows.
 */
export const remember = Effect.fnUntraced(function* (db: Db, computer: Computer) {
  const now = yield* DateTime.now;
  const startedAt = DateTime.formatIso(now);
  const stale = DateTime.formatIso(DateTime.subtract(now, { milliseconds: FOLLOW_UP_MILLIS }));
  yield* db
    .delete(purchaseStart)
    .where(and(eq(purchaseStart.userId, computer.userId), lte(purchaseStart.startedAt, stale)));
  yield* db.execute(
    sql`insert into ${purchaseStart} (user_id, environment_id, started_at)
      select ${computer.userId}::varchar, ${computer.environmentId}::varchar, ${startedAt}::varchar
      where not exists (
        select 1 from ${relayAccountDeletions}
        where ${relayAccountDeletions.userId} = ${computer.userId}
      )
      on conflict (user_id, environment_id) do update set started_at = excluded.started_at`,
  );
});

/** When the newest purchase was started on this computer; null when none was. */
export const startedAt = (db: Db, computer: Computer) =>
  db
    .select({ startedAt: purchaseStart.startedAt })
    .from(purchaseStart)
    .where(
      and(
        eq(purchaseStart.userId, computer.userId),
        eq(purchaseStart.environmentId, computer.environmentId),
      ),
    )
    .limit(1)
    .pipe(Effect.map((rows) => rows[0]?.startedAt ?? null));

export const forget = (db: Db, userId: string) =>
  db.delete(purchaseStart).where(eq(purchaseStart.userId, userId));

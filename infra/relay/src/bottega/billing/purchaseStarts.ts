/**
 * [INPUT]: The relay database: Bottega's table of purchase starts and the record of an account's deletion.
 * [OUTPUT]: FOLLOW_UP_MILLIS, remember, startedAt, forget and pruneExpired: the computers of an account a purchase was started on and when, written in one statement that writes nothing for a deleted account, and removed by the cron when their half hour is over.
 * [POS]: Bottega Connect billing: what lets the relay tell a computer a purchase was started on to ask for its tunnel again within seconds. A file of its own, so Billing.ts does not import the module that imports it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq, lte, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as RelayDb from "../../db.ts";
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
 * deletion itself, so a write that races the deletion writes nothing.
 */
export const remember = Effect.fnUntraced(function* (db: Db, computer: Computer) {
  const startedAt = DateTime.formatIso(yield* DateTime.now);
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

/** The cron's part: a start whose half hour is over makes no computer ask fast and goes. */
export const pruneExpired = Effect.gen(function* () {
  const db = yield* RelayDb.RelayDb;
  const over = DateTime.formatIso(
    DateTime.subtract(yield* DateTime.now, { milliseconds: FOLLOW_UP_MILLIS }),
  );
  yield* db.delete(purchaseStart).where(lte(purchaseStart.startedAt, over));
}).pipe(Effect.withSpan("relay.bottega.billing.purchase_starts.prune_expired"));

/**
 * [INPUT]: The relay database: Bottega's pending notice table, the link table, the allocation table and the record of account deletions; and what an unconfirmed swap means for a link.
 * [OUTPUT]: queue (the account's computers that are on must read their plan again), clearedByReading (the stamp of the plan endpoint: the computer has read), forget (an account's deletion), and for the cron pruneStale, nextToTell and markTold.
 * [POS]: Bottega Connect billing: the computers that hold no time, or an old one, at which to ask for their plan. A computer asks only at the time the relay gave it, so the relay keeps a row for each computer that must ask once more, and the cron tells those through their tunnels until they read. A file of its own, so Billing.ts and the plan endpoint write rows without importing the cron.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq, isNotNull, isNull, lte, not, notExists, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as RelayDb from "../../db.ts";
import {
  relayAccountDeletions,
  relayEnvironmentLinks,
  relayManagedEndpointAllocations,
} from "../../persistence/schema.ts";
import { awaitsSwapConfirmation } from "../remoteControlSwapPlaces.ts";
import { relayBottegaBillingPendingNotices } from "../schema.ts";
import type { PlanReading } from "./Billing.ts";

const allocation = relayManagedEndpointAllocations;
const link = relayEnvironmentLinks;
const notice = relayBottegaBillingPendingNotices;

type Db = RelayDb.RelayDb["Service"];
type Computer = { readonly userId: string; readonly environmentId: string };

const sameComputer = (computer: Computer) =>
  and(eq(notice.userId, computer.userId), eq(notice.environmentId, computer.environmentId));

/**
 * The account's computers that are on must read their plan again. A row that waits already
 * gets the new time, so a reading that began before this notice does not clear it. Nothing
 * is written for a deleted account. Call it only with billing on, and after the relay's
 * cached answer of the account was replaced or dropped.
 */
export const queue = (db: Db, userId: string, since: string) => {
  const computersOn = and(
    eq(link.userId, userId),
    isNull(link.revokedAt),
    eq(link.managedTunnelsEnabled, true),
    not(awaitsSwapConfirmation),
    notExists(
      new QueryBuilder()
        .select({ userId: relayAccountDeletions.userId })
        .from(relayAccountDeletions)
        .where(eq(relayAccountDeletions.userId, link.userId)),
    ),
  );
  return db.execute(
    sql`insert into ${notice} (user_id, environment_id, since)
      select ${link.userId}, ${link.environmentId}, ${since}::varchar from ${link}
      where ${computersOn}
      on conflict (user_id, environment_id) do update set since = excluded.since`,
  );
};

/**
 * Around the plan endpoint's reading for a computer: an answer clears the computer's row,
 * unless the row was queued after this reading began. A row that cannot be removed stays,
 * and the computer is told once more.
 */
export const clearedByReading =
  (computer: Computer) =>
  <E, R>(read: Effect.Effect<PlanReading, E, R>) =>
    Effect.gen(function* () {
      const askedAt = DateTime.formatIso(yield* DateTime.now);
      const reading = yield* read;
      if (reading._tag !== "answer") return reading;
      const db = yield* RelayDb.RelayDb;
      yield* db
        .delete(notice)
        .where(and(sameComputer(computer), lte(notice.since, askedAt)))
        .pipe(
          Effect.catch(() =>
            Effect.logWarning("Could not clear the plan notice of a computer", {
              environmentId: computer.environmentId,
            }),
          ),
        );
      return reading;
    });

/** An account's deletion takes its rows. */
export const forget = (db: Db, userId: string) =>
  db.delete(notice).where(eq(notice.userId, userId));

/** A computer that is no longer on has nothing to read: its next link answers with the time. */
export const pruneStale = (db: Db) =>
  db.delete(notice).where(
    notExists(
      new QueryBuilder()
        .select({ userId: link.userId })
        .from(link)
        .where(
          and(
            eq(link.userId, notice.userId),
            eq(link.environmentId, notice.environmentId),
            isNull(link.revokedAt),
            eq(link.managedTunnelsEnabled, true),
          ),
        ),
    ),
  );

/**
 * The computers that wait and can be told: each has a tunnel. The one that was never told
 * comes first, then the one told longest ago, so a computer that does not read cannot keep
 * the others from being told. A computer without a tunnel keeps its row until it reads.
 */
export const nextToTell = (db: Db, limit: number) =>
  db
    .select({
      userId: notice.userId,
      environmentId: notice.environmentId,
      hostname: allocation.hostname,
    })
    .from(notice)
    .innerJoin(
      allocation,
      and(eq(allocation.userId, notice.userId), eq(allocation.environmentId, notice.environmentId)),
    )
    .where(
      and(
        isNotNull(allocation.tunnelId),
        isNotNull(allocation.readyAt),
        isNull(allocation.tunnelReleasedAt),
      ),
    )
    .orderBy(
      sql`${notice.toldAt} asc nulls first`,
      notice.since,
      notice.userId,
      notice.environmentId,
    )
    .limit(limit);

/** Before the computer is told: a pass that is cut off has still moved it behind the others. */
export const markTold = (db: Db, computer: Computer, toldAt: string) =>
  db.update(notice).set({ toldAt }).where(sameComputer(computer));

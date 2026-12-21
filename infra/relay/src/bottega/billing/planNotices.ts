/**
 * [INPUT]: The relay database (Bottega's pending notice table, the link table, the allocation table and the record of account deletions), RelayConfiguration for the billing switch, and what an unconfirmed swap means for a link.
 * [OUTPUT]: queuePlanNotice and queuePlanNotices (a computer that is on must read its plan again), clearsPlanNotice (the stamp of the plan endpoint: the computer has read), forgetPlanNotices (an account's deletion), and for the cron pruneStalePlanNotices and computersToNotify.
 * [POS]: Bottega Connect billing: the computers that hold no time, or an old one, at which to ask for their plan. A computer asks only at the time the relay gave it, so the relay keeps a row for each computer that must ask once more, and the cron tells those through their tunnels until they read. A file of its own, so Billing.ts and the plan endpoint write rows without importing the cron.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, eq, isNotNull, isNull, lte, not, notExists, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as RelayConfiguration from "../../Config.ts";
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

type Computer = { readonly userId: string; readonly environmentId: string };

/**
 * One statement: a row for each computer of the account that is on, or for the one named.
 * A row that waits already gets the new time, so a reading that started before this notice
 * does not clear it. Nothing is written with billing off, for a computer that is not on, or
 * for an account whose deletion is recorded.
 */
const queue = Effect.fnUntraced(function* (userId: string, environmentId?: string) {
  const config = yield* RelayConfiguration.RelayConfiguration;
  if ((config.billing?.service ?? null) === null) return;
  const db = yield* RelayDb.RelayDb;
  const since = DateTime.formatIso(yield* DateTime.now);
  const computersOn = and(
    eq(link.userId, userId),
    environmentId === undefined ? undefined : eq(link.environmentId, environmentId),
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
  yield* db.execute(
    sql`insert into ${notice} (user_id, environment_id, since)
      select ${link.userId}, ${link.environmentId}, ${since}::varchar from ${link}
      where ${computersOn}
      on conflict (user_id, environment_id) do update set since = excluded.since`,
  );
});

/**
 * The computer must read its plan again: what it holds is older than a change that has no
 * time of its own. Call it after the relay's cached answer of the account was replaced or
 * dropped, so the computer's next reading is a new one.
 */
export const queuePlanNotice = (userId: string, environmentId: string) =>
  queue(userId, environmentId);

/** The same for every computer of the account that is on. */
export const queuePlanNotices = (userId: string) => queue(userId);

/**
 * Around the plan endpoint's reading for a computer: an answer clears the computer's row,
 * unless the row was queued after this reading began. A row that cannot be removed stays,
 * and the computer is told once more.
 */
export const clearsPlanNotice =
  (computer: Computer) =>
  <E, R>(read: Effect.Effect<PlanReading, E, R>) =>
    Effect.gen(function* () {
      const askedAt = DateTime.formatIso(yield* DateTime.now);
      const reading = yield* read;
      if (reading._tag !== "answer") return reading;
      const db = yield* RelayDb.RelayDb;
      yield* db
        .delete(notice)
        .where(
          and(
            eq(notice.userId, computer.userId),
            eq(notice.environmentId, computer.environmentId),
            lte(notice.since, askedAt),
          ),
        )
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
export const forgetPlanNotices = Effect.fnUntraced(function* (userId: string) {
  const db = yield* RelayDb.RelayDb;
  yield* db.delete(notice).where(eq(notice.userId, userId));
});

/** A computer that is no longer on has nothing to read: its next link answers with the time. */
export const pruneStalePlanNotices = Effect.gen(function* () {
  const db = yield* RelayDb.RelayDb;
  yield* db.delete(notice).where(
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
});

/**
 * The computers that wait and can be told: each has a tunnel. The longest wait comes first.
 * A computer without a tunnel keeps its row until it reads.
 */
export const computersToNotify = Effect.fnUntraced(function* (limit: number) {
  const db = yield* RelayDb.RelayDb;
  return yield* db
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
    .orderBy(notice.since, notice.userId, notice.environmentId)
    .limit(limit);
});

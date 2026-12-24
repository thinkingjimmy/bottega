/**
 * [INPUT]: Billing (the plans of a batch of accounts, one account's plan asked now, and the check that a reading is still current), the relay database (links, allocations, swaps, reservations, the pending notices and the pass's cursor), ManagedEndpointProvider (release and deprovision, each pinned to an allocation), the guarded teardown of remoteControlCleanupQueue.ts, the Cloudflare tunnel client for a tunnel's connection state, and from remoteControl.ts the two halves of a turn-off and the check-state notice.
 * [OUTPUT]: runPlanPass, what the relay does by itself every five minutes when a plan ends or shrinks: it takes the tunnels of an expired account, withdraws its allocations a day later, turns off the computers a smaller plan has no place for, removes the allocations that links which are off or gone left behind, and tells the computers that wait for a plan notice.
 * [POS]: Bottega Connect billing: the scheduled work. runtime.ts adds the pass to the five-minute cron. With billing off it does nothing. It takes the accounts batch by batch from a cursor, and stops where the billing service cannot be asked or Cloudflare limits its requests. Nothing is removed or turned off on an old look: each target is pinned when it is chosen, and the plan is asked again before each removal and each turn-off. No request to the billing service runs inside a transaction, and every step repeats safely.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, asc, eq, gt, inArray, isNull, lte, notExists, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as RelayDb from "../../db.ts";
import { managedEndpointForHostname } from "../../deploymentConfig.ts";
import * as ManagedEndpointProvider from "../../environments/ManagedEndpointProvider.ts";
import { accountLock } from "../../environments/ManagedTunnelLimits.ts";
import {
  relayEnvironmentLinks,
  relayManagedEndpointAllocations,
} from "../../persistence/schema.ts";
import {
  finishRemoteControlOff,
  tellComputerToCheckState,
  turnLinkOffUnderLock,
} from "../remoteControl.ts";
import { removeTunnelNobodyUses } from "../remoteControlCleanupQueue.ts";
import { awaitsSwapConfirmation } from "../remoteControlSwapPlaces.ts";
import {
  relayBottegaRemoteControlReservations,
  relayBottegaRemoteControlSwaps,
} from "../schema.ts";
import { Billing } from "./Billing.ts";
import { type BatchEntitlement, type Entitlement, ENTITLEMENT_BATCH_SIZE } from "./client.ts";
import * as PlanNotices from "./planNotices.ts";
import * as PlanPassCursor from "./planPassCursor.ts";

// An expired account keeps its hostnames and DNS records this long: a payment within the day
// brings the tunnel back at the address the devices know.
const ALLOCATION_GRACE_HOURS = 24;
// An allocation whose link is off or gone is a leftover when nothing wrote it for this long.
// A link that is being made writes it within seconds, and the queue's retries of a teardown
// have ended by then.
const LEFTOVER_MINUTES = 10;
// The cron runs again in five minutes. The three budgets together end before that.
const ACCOUNTS_BUDGET: Duration.Input = "150 seconds";
const LEFTOVERS_BUDGET: Duration.Input = "45 seconds";
const NOTICES_BUDGET: Duration.Input = "45 seconds";
const LEFTOVERS_PER_PASS = 100;
const NOTICES_PER_PASS = 500;
const NOTICES_AT_ONCE = 10;
// How often an account is looked at again when its computers changed under the pass.
const LOOKS_AGAIN = 2;

const allocation = relayManagedEndpointAllocations;
const link = relayEnvironmentLinks;
const reservation = relayBottegaRemoteControlReservations;
const swap = relayBottegaRemoteControlSwaps;

// The allocation as the provider's teardown takes it: the row is the pin.
const allocationRow = {
  userId: allocation.userId,
  environmentId: allocation.environmentId,
  hostname: allocation.hostname,
  tunnelId: allocation.tunnelId,
  tunnelName: allocation.tunnelName,
  connectorToken: allocation.connectorToken,
  dnsRecordId: allocation.dnsRecordId,
  readyAt: allocation.readyAt,
  origin: allocation.origin,
  updatedAt: allocation.updatedAt,
  generation: allocation.generation,
  tunnelReleasedAt: allocation.tunnelReleasedAt,
};

const linkIsOn = and(isNull(link.revokedAt), eq(link.managedTunnelsEnabled, true));

/** The pass ends here and does nothing more in this run. */
class PassStopped extends Schema.TaggedError<PassStopped>()("PassStopped", {
  reason: Schema.Literals(["billing-unavailable", "cloudflare-rate-limited"]),
}) {}

/** What Cloudflare said of the tunnel of a computer that was on when the pass looked. */
interface TunnelState {
  readonly online: boolean;
  /** When the tunnel connected, or went down. Null: Cloudflare cannot say. */
  readonly lastOnlineAt: string | null;
  /** The link's updatedAt at the look: the time when Cloudflare cannot say. */
  readonly linkUpdatedAt: string;
}

const millisOf = (time: string | null) =>
  time === null ? null : Option.getOrNull(Option.map(DateTime.make(time), DateTime.toEpochMillis));

const isOnline = (status: string | null | undefined) =>
  status === "healthy" || status === "degraded";

const hasLiveTunnel = (row: {
  readonly tunnelId: string | null;
  readonly tunnelReleasedAt: string | null;
}) => row.tunnelId !== null && row.tunnelReleasedAt === null;

const pastGrace = (expiredAt: string | null, now: DateTime.Utc) => {
  const ended = expiredAt === null ? Option.none() : DateTime.make(expiredAt);
  return (
    Option.isSome(ended) &&
    DateTime.isGreaterThanOrEqualTo(
      now,
      DateTime.add(ended.value, { hours: ALLOCATION_GRACE_HOURS }),
    )
  );
};

/**
 * The computers a plan has no place for, the one that ranks last first. The places go to the
 * plan's candidates that are on, then to a computer that came on after the look, then by
 * the look: a connected tunnel first, then the later time, then the smaller id.
 */
const computersToTurnOff = (input: {
  readonly on: ReadonlyArray<{ readonly environmentId: string; readonly updatedAt: string }>;
  readonly limit: number;
  readonly candidates: ReadonlyArray<string>;
  readonly look: ReadonlyMap<string, TunnelState>;
}) => {
  const rank = (computer: (typeof input.on)[number]) => {
    const seen = input.look.get(computer.environmentId);
    return seen === undefined
      ? { newest: true, online: true, at: millisOf(computer.updatedAt) ?? 0 }
      : {
          newest: false,
          online: seen.online,
          at: millisOf(seen.lastOnlineAt) ?? millisOf(seen.linkUpdatedAt) ?? 0,
        };
  };
  const ranked = input.on
    .map((computer) => ({ computer, ...rank(computer) }))
    .toSorted(
      (a, b) =>
        Number(b.newest) - Number(a.newest) ||
        Number(b.online) - Number(a.online) ||
        b.at - a.at ||
        (a.computer.environmentId < b.computer.environmentId ? -1 : 1),
    )
    .map((entry) => entry.computer);
  const chosen = input.candidates.flatMap(
    (id) => input.on.find((computer) => computer.environmentId === id) ?? [],
  );
  const stay = new Set<string>();
  for (const computer of [...chosen, ...ranked]) {
    if (stay.size >= input.limit) break;
    stay.add(computer.environmentId);
  }
  // When the user changes computers while the pass works, the better ones are still on.
  return ranked.filter((computer) => !stay.has(computer.environmentId)).toReversed();
};

const make = Effect.gen(function* () {
  const billing = yield* Billing;
  if (!billing.enabled) return null;
  const db = yield* RelayDb.RelayDb;
  const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
  const tunnels = yield* ManagedEndpointProvider.ManagedEndpointTunnelClient;

  // A stop is final for the run. It is recorded before it is raised, so nothing that happens
  // to the part that stopped, such as its time running out, lets a later part run.
  let stopped: PassStopped["reason"] | null = null;
  const stop = (reason: PassStopped["reason"]) =>
    Effect.suspend(() => {
      stopped = reason;
      return Effect.fail(new PassStopped({ reason }));
    });

  const counts = {
    tunnelsReleased: 0,
    allocationsWithdrawn: 0,
    computersTurnedOff: 0,
    leftoversRemoved: 0,
    computersTold: 0,
  };

  /** The next accounts that have a linked computer, in the database's order. An allocation without a link is the sweep's. */
  const accountsBehind = (after: string | null, upTo: string | null) =>
    db
      .selectDistinct({ userId: link.userId })
      .from(link)
      .where(
        and(
          isNull(link.revokedAt),
          after === null ? undefined : gt(link.userId, after),
          upTo === null ? undefined : lte(link.userId, upTo),
        ),
      )
      .orderBy(asc(link.userId))
      .limit(ENTITLEMENT_BATCH_SIZE)
      .pipe(Effect.map((rows) => rows.map((row) => row.userId)));

  /** The accounts of one batch whose plan asks for a change. No account is changed from this answer alone. */
  const accountsToChange = Effect.fnUntraced(function* (userIds: ReadonlyArray<string>) {
    const plans = yield* billing.plansOf(userIds);
    if (plans === "unavailable") return yield* stop("billing-unavailable");
    const now = yield* DateTime.now;
    const allocations = yield* db
      .select({
        userId: allocation.userId,
        tunnelId: allocation.tunnelId,
        tunnelReleasedAt: allocation.tunnelReleasedAt,
      })
      .from(allocation)
      .where(inArray(allocation.userId, userIds));
    const linksOn = yield* db
      .select({ userId: link.userId, awaitsSwapConfirmation })
      .from(link)
      .where(and(inArray(link.userId, userIds), linkIsOn));
    return plans.filter((plan) => {
      const own = allocations.filter((row) => row.userId === plan.userId);
      return plan.status === "expired"
        ? own.some(hasLiveTunnel) || (own.length > 0 && pastGrace(plan.expiredAt, now))
        : linksOn.filter((row) => row.userId === plan.userId && !row.awaitsSwapConfirmation)
            .length > plan.limit;
    });
  });

  /** The account's plan, asked now. Null: the service refused this account, which is skipped. */
  const planNow = Effect.fnUntraced(function* (userId: string) {
    const fresh = yield* billing.freshPlan(userId);
    if (fresh._tag === "unavailable") {
      return yield* stop("billing-unavailable");
    }
    return fresh._tag === "answer" ? fresh.answer : null;
  });

  /** A tunnel failure of one computer does not end the pass; a Cloudflare rate limit does, wherever it shows. */
  const removal = <E extends { readonly _tag: string }, R>(
    environmentId: string,
    remove: Effect.Effect<boolean, E, R>,
  ) =>
    Effect.catch(remove, (failure) =>
      ManagedEndpointProvider.isCloudflareRateLimited(failure)
        ? stop("cloudflare-rate-limited")
        : Effect.as(
            Effect.logWarning("The plan pass could not remove a tunnel", {
              environmentId,
              failure: failure._tag,
            }),
            false,
          ),
    );

  /**
   * An account whose plan has ended. Its allocations are pinned as they are read, and each
   * computer with a tunnel is told. The plan is asked again before each removal, last.
   * Within the day of grace only the tunnel goes; after it the allocation goes. The link
   * stays on in both, and an allocation that was written since the pin is kept.
   */
  const pauseAccount = Effect.fnUntraced(function* (batch: BatchEntitlement) {
    const { userId } = batch;
    const targets = yield* db
      .select(allocationRow)
      .from(allocation)
      .where(eq(allocation.userId, userId))
      .orderBy(allocation.environmentId);
    for (const target of targets) {
      if (!hasLiveTunnel(target)) continue;
      yield* tellComputerToCheckState(
        { userId, environmentId: target.environmentId },
        managedEndpointForHostname(target.hostname).httpBaseUrl,
      );
    }
    for (const target of targets) {
      const { tunnelId } = target;
      const live = tunnelId !== null && target.tunnelReleasedAt === null;
      if (!live && !pastGrace(batch.expiredAt, yield* DateTime.now)) continue;
      const owner = { userId, environmentId: target.environmentId };
      // A payment while the last tunnel went ends the work on the account.
      const plan = yield* planNow(userId);
      if (plan === null || plan.status !== "expired") return;
      if (pastGrace(plan.expiredAt, yield* DateTime.now)) {
        const removed = yield* removal(
          target.environmentId,
          provider.deprovision({
            ...owner,
            target,
            forceDisconnect: true,
            expectedUpdatedAt: target.updatedAt,
          }),
        );
        if (removed) counts.allocationsWithdrawn += 1;
      } else if (live) {
        const released = yield* removal(
          target.environmentId,
          provider
            .releaseWithOutcome({
              ...owner,
              expectedTunnelId: tunnelId,
              markReleased: true,
              forceDisconnect: true,
              expected: { generation: target.generation, updatedAt: target.updatedAt },
            })
            .pipe(Effect.map((outcome) => outcome === "deleted")),
        );
        if (released) counts.tunnelsReleased += 1;
      }
    }
  });

  /** The account's computers that are on. The new computer of an unconfirmed swap is not on yet. */
  const linksOn = (userId: string) =>
    db
      .select({
        environmentId: link.environmentId,
        updatedAt: link.updatedAt,
        awaitsSwapConfirmation,
      })
      .from(link)
      .where(and(eq(link.userId, userId), linkIsOn))
      .orderBy(link.environmentId);
  const notAwaiting = Effect.map((rows: Effect.Success<ReturnType<typeof linksOn>>) =>
    rows.filter((row) => !row.awaitsSwapConfirmation),
  );

  /**
   * One look at an account with more computers on than its plan allows: the computers that
   * are on, and what Cloudflare says of each one's tunnel. A computer without a tunnel, and
   * one Cloudflare does not answer for, has no time of its own. A rate limit ends the pass:
   * the time of a link is no stand-in for a state Cloudflare would have given.
   */
  const lookAt = Effect.fnUntraced(function* (userId: string) {
    const on = yield* linksOn(userId).pipe(notAwaiting);
    const live = yield* db
      .select({
        environmentId: allocation.environmentId,
        tunnelId: allocation.tunnelId,
        tunnelReleasedAt: allocation.tunnelReleasedAt,
      })
      .from(allocation)
      .where(eq(allocation.userId, userId));
    const look = new Map<string, TunnelState>();
    for (const computer of on) {
      const tunnelId =
        live.find((row) => row.environmentId === computer.environmentId && hasLiveTunnel(row))
          ?.tunnelId ?? null;
      const tunnel =
        tunnelId === null
          ? null
          : yield* tunnels
              .get(tunnelId)
              .pipe(
                Effect.catch((failure) =>
                  ManagedEndpointProvider.isCloudflareRateLimited(failure)
                    ? stop("cloudflare-rate-limited")
                    : Effect.succeed(null),
                ),
              );
      look.set(computer.environmentId, {
        online: isOnline(tunnel?.status),
        lastOnlineAt: tunnel?.connsActiveAt ?? tunnel?.connsInactiveAt ?? null,
        linkUpdatedAt: computer.updatedAt,
      });
    }
    return look;
  });

  /**
   * One computer is turned off, under the account lock, with the links locked as they are
   * read. "changed": a computer of the look went off by another hand. "held": a sign-in
   * reservation or a switch is under way. "stale": the plan is no longer current, checked
   * last, by the rule of a link's commit. The link is turned off only as it is read here.
   */
  const turnOffOne = (
    userId: string,
    plan: Entitlement,
    look: ReadonlyMap<string, TunnelState>,
    turnedOff: ReadonlySet<string>,
  ) =>
    db.$client.withTransaction(
      Effect.gen(function* () {
        yield* db.execute(accountLock(userId));
        const on = yield* linksOn(userId).for("update").pipe(notAwaiting);
        const missing = [...look.keys()].some(
          (id) => !turnedOff.has(id) && !on.some((row) => row.environmentId === id),
        );
        if (missing) return "changed" as const;
        const switching = yield* db
          .select({ requestId: swap.requestId })
          .from(swap)
          .where(and(eq(swap.userId, userId), isNull(swap.confirmedAt)))
          .limit(1);
        const reserved = yield* db
          .select({ requestId: reservation.requestId })
          .from(reservation)
          .where(
            and(
              eq(reservation.userId, userId),
              gt(reservation.expiresAt, DateTime.formatIso(yield* DateTime.now)),
            ),
          )
          .limit(1);
        // Both end within minutes, and say then who is on: the next runs decide.
        if (switching.length > 0 || reserved.length > 0) return "held" as const;
        // The last read: nothing between it and the commit waits for anything.
        if (!(yield* billing.readingIsCurrent(plan))) return "stale" as const;
        const [next] = computersToTurnOff({
          on,
          limit: plan.limit,
          candidates: plan.candidates,
          look,
        });
        if (next === undefined) return "done" as const;
        const owner = { userId, environmentId: next.environmentId };
        // The lock is held: the write follows the check with nothing in between.
        const committed = yield* turnLinkOffUnderLock(owner, next.updatedAt);
        return committed === null ? ("changed" as const) : { owner, committed };
      }),
    );

  /**
   * An account with more computers on than its plan allows. What is slow comes first: the
   * look with Cloudflare's states. The plan is asked again before each turn-off, last and
   * outside the transaction. Each computer is turned off as a user turns one off from
   * another computer: committed off, told, and its teardown queued before the next one.
   */
  const shrinkAccount = Effect.fnUntraced(function* (batch: BatchEntitlement) {
    const { userId } = batch;
    for (let looks = 0; looks <= LOOKS_AGAIN; looks += 1) {
      const look = yield* lookAt(userId);
      const turnedOff = new Set<string>();
      while (true) {
        const plan = yield* planNow(userId);
        if (plan === null || plan.status === "expired") return;
        const step: Effect.Success<ReturnType<typeof turnOffOne>> = yield* turnOffOne(
          userId,
          plan,
          look,
          turnedOff,
        );
        if (step === "changed") break;
        if (typeof step === "string") return;
        turnedOff.add(step.owner.environmentId);
        counts.computersTurnedOff += 1;
        // The link is off. A teardown that fails here is the queue's, and then the sweep's.
        yield* removal(
          step.owner.environmentId,
          Effect.as(finishRemoteControlOff(step.owner, step.committed), true),
        );
      }
    }
  });

  /**
   * One batch: its plans in one request, then its accounts. While the pass works on an
   * account, the cursor stays before it: a run that is cut off or stops there begins with
   * that account again, not with the round.
   */
  const actOnBatch = Effect.fnUntraced(function* (
    userIds: ReadonlyArray<string>,
    position: string | null,
  ) {
    const toChange = yield* accountsToChange(userIds);
    for (const plan of toChange) {
      const before = userIds[userIds.indexOf(plan.userId) - 1] ?? position;
      yield* before === null ? PlanPassCursor.clear(db) : PlanPassCursor.write(db, before);
      yield* plan.status === "expired" ? pauseAccount(plan) : shrinkAccount(plan);
    }
  });

  /**
   * The accounts' part: batch by batch from the cursor to the last account, then from the
   * first account to the cursor. The cursor moves behind each batch, so a run that runs
   * out of time, or stops, is continued by the next run. One whole round ends the part.
   */
  const actOnAccounts = Effect.gen(function* () {
    const start = yield* PlanPassCursor.read(db);
    let position = start;
    for (const upTo of start === null ? [null] : [null, start]) {
      let after = upTo === null ? start : null;
      while (true) {
        const userIds: ReadonlyArray<string> = yield* accountsBehind(after, upTo);
        const last = userIds.at(-1);
        if (last === undefined) break;
        yield* actOnBatch(userIds, position);
        yield* PlanPassCursor.write(db, last);
        position = last;
        after = last;
        if (userIds.length < ENTITLEMENT_BATCH_SIZE) break;
      }
    }
    yield* PlanPassCursor.clear(db);
  });

  /**
   * What a link that is off, revoked or never made left behind, in every account, goes
   * through the one teardown that refuses while the committed link is on. This finishes a
   * turn-off whose teardown the queue gave up or a cut-off pass never queued. The order is
   * random, so an allocation that cannot be removed does not keep the others waiting.
   */
  const sweepLeftovers = Effect.gen(function* () {
    const unchangedSince = DateTime.formatIso(
      DateTime.subtract(yield* DateTime.now, { minutes: LEFTOVER_MINUTES }),
    );
    const leftovers = yield* db
      .select(allocationRow)
      .from(allocation)
      .where(
        and(
          lte(allocation.updatedAt, unchangedSince),
          notExists(
            new QueryBuilder()
              .select({ userId: link.userId })
              .from(link)
              .where(
                and(
                  eq(link.userId, allocation.userId),
                  eq(link.environmentId, allocation.environmentId),
                  linkIsOn,
                ),
              ),
          ),
        ),
      )
      .orderBy(sql`random()`)
      .limit(LEFTOVERS_PER_PASS);
    for (const target of leftovers) {
      const removed = yield* removal(
        target.environmentId,
        removeTunnelNobodyUses(target).pipe(Effect.map((outcome) => outcome === "removed")),
      );
      if (removed) counts.leftoversRemoved += 1;
    }
  });

  /**
   * The computers that have not read a new time are told again, until they read: the one
   * told longest ago first. Each is marked before it is told, so a pass that is cut off has
   * still moved it behind the others.
   */
  const tellWaitingComputers = Effect.gen(function* () {
    yield* PlanNotices.pruneStale(db);
    const waiting = yield* PlanNotices.nextToTell(db, NOTICES_PER_PASS);
    const toldAt = DateTime.formatIso(yield* DateTime.now);
    yield* Effect.forEach(
      waiting,
      (row) =>
        Effect.gen(function* () {
          const computer = { userId: row.userId, environmentId: row.environmentId };
          yield* PlanNotices.markTold(db, computer, toldAt);
          counts.computersTold += 1;
          yield* tellComputerToCheckState(
            computer,
            managedEndpointForHostname(row.hostname).httpBaseUrl,
          );
        }),
      { concurrency: NOTICES_AT_ONCE, discard: true },
    );
  });

  const part = Effect.fnUntraced(function* <E, R>(
    name: string,
    work: Effect.Effect<void, E, R>,
    budget: Duration.Input,
  ) {
    const ended = yield* Effect.timeoutOption(work, budget);
    if (stopped !== null) return yield* new PassStopped({ reason: stopped });
    if (Option.isNone(ended)) {
      yield* Effect.logWarning("The plan pass ran out of time; the next run goes on", {
        part: name,
      });
    }
  });

  return Effect.gen(function* () {
    yield* part("accounts", actOnAccounts, ACCOUNTS_BUDGET);
    yield* part("leftovers", sweepLeftovers, LEFTOVERS_BUDGET);
    yield* part("notices", tellWaitingComputers, NOTICES_BUDGET);
  }).pipe(
    Effect.catchTags({
      PassStopped: (ended) =>
        Effect.logWarning("The plan pass stopped; nothing more is changed in this run", {
          reason: ended.reason,
        }),
    }),
    Effect.ensuring(
      Effect.suspend(() =>
        Object.values(counts).some((count) => count > 0)
          ? Effect.logInfo("Finished the plan pass", counts)
          : Effect.void,
      ),
    ),
  );
});

/**
 * The plan pass of the five-minute cron. It never fails the cron: a failure is logged, and
 * the next run does what this one left.
 */
export const runPlanPass = make.pipe(
  Effect.flatMap((pass) => pass ?? Effect.void),
  // The account id stays out of the log line.
  Effect.catch((failure) => Effect.logWarning("The plan pass failed", { failure: failure._tag })),
  Effect.catchCause((cause) =>
    Cause.hasInterrupts(cause)
      ? Effect.interrupt
      : Effect.logWarning("The plan pass failed", { cause }),
  ),
  Effect.withSpan("relay.bottega.billing.plan_pass"),
);

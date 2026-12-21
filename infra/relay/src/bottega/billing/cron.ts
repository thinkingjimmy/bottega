/**
 * [INPUT]: Billing (the plans of all accounts at once, one account's plan asked now, and the check that a reading is still current), the relay database (links, allocations, swaps, reservations, the pending notices and the pass's cursor), ManagedEndpointProvider (release and deprovision, each pinned to an allocation), the guarded teardown of remoteControlCleanupQueue.ts, the Cloudflare tunnel client for a tunnel's connection state, and from remoteControl.ts the two halves of a turn-off and the check-state notice.
 * [OUTPUT]: runPlanPass, what the relay does by itself every five minutes when a plan ends or shrinks: it takes the tunnels of an expired account, withdraws its allocations a day later, turns off the computers a smaller plan has no place for, removes the allocations that links which are off or gone left behind, and tells the computers that wait for a plan notice.
 * [POS]: Bottega Connect billing: the scheduled work. runtime.ts adds the pass to the five-minute cron. With billing off it does nothing. It reads every plan before it changes anything, and stops when the billing service cannot be asked or Cloudflare limits its requests. Nothing is removed or turned off on an old look: each target is pinned when it is chosen, and the plan is asked once more last. No request to the billing service runs inside a transaction, and every step repeats safely.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, asc, eq, gt, inArray, isNull, lte, notExists, sql, type SQL } from "drizzle-orm";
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
  commitRemoteControlOff,
  finishRemoteControlOff,
  tellComputerToCheckState,
} from "../remoteControl.ts";
import { removeTunnelNobodyUses } from "../remoteControlCleanupQueue.ts";
import { awaitsSwapConfirmation } from "../remoteControlSwapPlaces.ts";
import {
  relayBottegaRemoteControlReservations,
  relayBottegaRemoteControlSwaps,
} from "../schema.ts";
import { Billing } from "./Billing.ts";
import type { BatchEntitlement, Entitlement } from "./client.ts";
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
const ACCOUNTS_PER_PAGE = 500;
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
 * The computers a plan has no place for. A valid sign-in reservation holds a place, linked
 * or not, and a pending switch holds one for its pair. The other places go to the plan's
 * candidates that are on, then to a computer that came on after the look, then by the look:
 * a connected tunnel first, then the later time, then the smaller id.
 */
const computersToTurnOff = (input: {
  readonly on: ReadonlyArray<{ readonly environmentId: string; readonly updatedAt: string }>;
  readonly limit: number;
  readonly candidates: ReadonlyArray<string>;
  readonly look: ReadonlyMap<string, TunnelState>;
  readonly switching: ReadonlyArray<{ readonly to: string; readonly from: string }>;
  readonly reserved: ReadonlyArray<string>;
}) => {
  // The two computers of a switch are one place, named by the computer that is replaced.
  const placeOf = (environmentId: string) =>
    input.switching.find((pair) => pair.to === environmentId)?.from ?? environmentId;
  const held = new Set([
    ...input.switching.map((pair) => pair.from),
    ...input.reserved.map(placeOf),
  ]);
  const free = input.on.filter((computer) => !held.has(placeOf(computer.environmentId)));
  const rank = (computer: (typeof free)[number]) => {
    const seen = input.look.get(computer.environmentId);
    return seen === undefined
      ? { newest: true, online: true, at: millisOf(computer.updatedAt) ?? 0 }
      : {
          newest: false,
          online: seen.online,
          at: millisOf(seen.lastOnlineAt) ?? millisOf(seen.linkUpdatedAt) ?? 0,
        };
  };
  const ranked = free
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
    (id) => free.find((computer) => computer.environmentId === id) ?? [],
  );
  const stay = new Set<string>();
  for (const computer of [...chosen, ...ranked]) {
    if (held.size + stay.size >= input.limit) break;
    stay.add(computer.environmentId);
  }
  return free.filter((computer) => !stay.has(computer.environmentId));
};

const make = Effect.gen(function* () {
  const billing = yield* Billing;
  if (!billing.enabled) return null;
  const db = yield* RelayDb.RelayDb;
  const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
  const tunnels = yield* ManagedEndpointProvider.ManagedEndpointTunnelClient;

  const counts = {
    tunnelsReleased: 0,
    allocationsWithdrawn: 0,
    computersTurnedOff: 0,
    leftoversRemoved: 0,
    computersTold: 0,
  };

  /**
   * Every account that has a linked computer, in the database's order: the accounts behind
   * the cursor first, then the others. An allocation without a link is the sweep's.
   */
  const accountsFrom = Effect.fnUntraced(function* (cursor: string | null) {
    const userIds: Array<string> = [];
    const ranges: ReadonlyArray<SQL | undefined> =
      cursor === null ? [undefined] : [gt(link.userId, cursor), lte(link.userId, cursor)];
    for (const range of ranges) {
      let after: string | null = null;
      while (true) {
        const page: ReadonlyArray<{ readonly userId: string }> = yield* db
          .selectDistinct({ userId: link.userId })
          .from(link)
          .where(
            and(isNull(link.revokedAt), range, after === null ? undefined : gt(link.userId, after)),
          )
          .orderBy(asc(link.userId))
          .limit(ACCOUNTS_PER_PAGE);
        userIds.push(...page.map((row) => row.userId));
        if (page.length < ACCOUNTS_PER_PAGE) break;
        after = page.at(-1)?.userId ?? null;
      }
    }
    return userIds;
  });

  /**
   * The accounts whose plan asks for a change, in the order of the scan. Every plan is read
   * before anything is changed: when one batch gets no answer, the pass changes nothing.
   */
  const accountsToChange = Effect.fnUntraced(function* (userIds: ReadonlyArray<string>) {
    const plans = yield* billing.plansOf(userIds);
    if (plans === "unavailable") return yield* new PassStopped({ reason: "billing-unavailable" });
    const planOf = new Map(plans.map((plan) => [plan.userId, plan]));
    const now = yield* DateTime.now;
    const toChange: Array<BatchEntitlement> = [];
    for (let start = 0; start < userIds.length; start += ACCOUNTS_PER_PAGE) {
      const page = userIds.slice(start, start + ACCOUNTS_PER_PAGE);
      const allocations = yield* db
        .select({
          userId: allocation.userId,
          tunnelId: allocation.tunnelId,
          tunnelReleasedAt: allocation.tunnelReleasedAt,
        })
        .from(allocation)
        .where(inArray(allocation.userId, page));
      const linksOn = yield* db
        .select({ userId: link.userId, awaitsSwapConfirmation })
        .from(link)
        .where(and(inArray(link.userId, page), linkIsOn));
      for (const userId of page) {
        const plan = planOf.get(userId);
        if (plan === undefined) continue;
        const own = allocations.filter((row) => row.userId === userId);
        const asksForChange =
          plan.status === "expired"
            ? own.some(hasLiveTunnel) || (own.length > 0 && pastGrace(plan.expiredAt, now))
            : linksOn.filter((row) => row.userId === userId && !row.awaitsSwapConfirmation).length >
              plan.limit;
        if (asksForChange) toChange.push(plan);
      }
    }
    return toChange;
  });

  /** The account's plan, asked now. Null: the service refused this account, which is skipped. */
  const planNow = Effect.fnUntraced(function* (userId: string) {
    const fresh = yield* billing.freshPlan(userId);
    if (fresh._tag === "unavailable") {
      return yield* new PassStopped({ reason: "billing-unavailable" });
    }
    return fresh._tag === "answer" ? fresh.answer : null;
  });

  /** A tunnel failure of one computer does not end the pass; a Cloudflare rate limit does. */
  const removal = <R>(
    environmentId: string,
    remove: Effect.Effect<boolean, ManagedEndpointProvider.ManagedEndpointDeprovisioningFailed, R>,
  ) =>
    Effect.catch(remove, (failure) =>
      ManagedEndpointProvider.isCloudflareRateLimited(failure)
        ? Effect.fail(new PassStopped({ reason: "cloudflare-rate-limited" }))
        : Effect.as(
            Effect.logWarning("The plan pass could not remove a tunnel", {
              environmentId,
              stage: failure.stage,
            }),
            false,
          ),
    );

  /**
   * An account whose plan has ended. Its allocations are pinned as they are read, and each
   * computer with a tunnel is told. Then the plan is asked once more, last. Within the day
   * of grace only the tunnel goes; after it the allocation goes. The link stays on in both,
   * and an allocation that was written since the pin is kept.
   */
  const pauseAccount = Effect.fnUntraced(function* (userId: string) {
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
    const plan = yield* planNow(userId);
    if (plan === null || plan.status !== "expired") return;
    const withdraw = pastGrace(plan.expiredAt, yield* DateTime.now);
    for (const target of targets) {
      const { tunnelId } = target;
      const owner = { userId, environmentId: target.environmentId };
      // A payment the relay heard of while the last tunnel went ends the work on the account.
      if (!(yield* billing.readingIsCurrent(plan))) return;
      if (withdraw) {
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
      } else if (tunnelId !== null && target.tunnelReleasedAt === null) {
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
  const computersOn = (userId: string) =>
    db
      .select({
        environmentId: link.environmentId,
        updatedAt: link.updatedAt,
        awaitsSwapConfirmation,
      })
      .from(link)
      .where(and(eq(link.userId, userId), linkIsOn))
      .orderBy(link.environmentId)
      .pipe(Effect.map((rows) => rows.filter((row) => !row.awaitsSwapConfirmation)));

  /**
   * One look at an account with more computers on than its plan allows: the computers that
   * are on, and what Cloudflare says of each one's tunnel. A computer without a tunnel, and
   * one Cloudflare does not answer for, has no time of its own. A rate limit ends the pass:
   * the time of a link is no stand-in for a state Cloudflare would have given.
   */
  const lookAt = Effect.fnUntraced(function* (userId: string) {
    const on = yield* computersOn(userId);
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
                    ? Effect.fail(new PassStopped({ reason: "cloudflare-rate-limited" }))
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
   * One computer is turned off, under the account lock. The plan must still be current there,
   * by the rule of a link's commit. The links are read again: a computer that came on since
   * the look is the newest; a computer of the look that another hand turned off means the
   * look no longer says who stays ("changed"). The link is turned off only as it is read here.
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
        if (!(yield* billing.readingIsCurrent(plan))) return "stale" as const;
        const on = yield* computersOn(userId);
        const missing = [...look.keys()].some(
          (id) => !turnedOff.has(id) && !on.some((row) => row.environmentId === id),
        );
        if (missing) return "changed" as const;
        const switching = yield* db
          .select({ to: swap.environmentId, from: swap.replacedEnvironmentId })
          .from(swap)
          .where(and(eq(swap.userId, userId), isNull(swap.confirmedAt)));
        const reserved = yield* db
          .select({ environmentId: reservation.environmentId })
          .from(reservation)
          .where(
            and(
              eq(reservation.userId, userId),
              gt(reservation.expiresAt, DateTime.formatIso(yield* DateTime.now)),
            ),
          );
        const [next] = computersToTurnOff({
          on,
          limit: plan.limit,
          candidates: plan.candidates,
          look,
          switching,
          reserved: reserved.map((row) => row.environmentId),
        });
        if (next === undefined) return "done" as const;
        const owner = { userId, environmentId: next.environmentId };
        const committed = yield* commitRemoteControlOff(owner, next.updatedAt);
        return committed === null ? ("changed" as const) : { owner, committed };
      }),
    );

  /**
   * An account with more computers on than its plan allows. What is slow comes first: the
   * look with Cloudflare's states. Then the plan is asked once more, last. The computers are
   * turned off one by one, each as a user turns one off from another computer: committed
   * off, told, and its teardown queued before the next one is decided.
   */
  const shrinkAccount = Effect.fnUntraced(function* (userId: string) {
    for (let looks = 0; looks <= LOOKS_AGAIN; looks += 1) {
      const look = yield* lookAt(userId);
      const plan = yield* planNow(userId);
      if (plan === null || plan.status === "expired") return;
      const turnedOff = new Set<string>();
      while (true) {
        const step: Effect.Success<ReturnType<typeof turnOffOne>> = yield* turnOffOne(
          userId,
          plan,
          look,
          turnedOff,
        );
        if (step === "done" || step === "stale") return;
        if (step === "changed") break;
        turnedOff.add(step.owner.environmentId);
        counts.computersTurnedOff += 1;
        // The link is off. A teardown that fails here is the queue's, and then the sweep's.
        yield* finishRemoteControlOff(step.owner, step.committed).pipe(
          Effect.catch((failure) =>
            Effect.logWarning("The plan pass could not clean up a computer it turned off", {
              environmentId: step.owner.environmentId,
              failure: failure._tag,
            }),
          ),
        );
      }
    }
  });

  /**
   * The accounts' part. The cursor names the account the pass is at, so a pass that runs
   * out of time goes on behind it the next time, and comes back to it last.
   */
  const actOnAccounts = Effect.gen(function* () {
    const toChange = yield* accountsToChange(yield* accountsFrom(yield* PlanPassCursor.read(db)));
    yield* Effect.gen(function* () {
      for (const plan of toChange) {
        yield* PlanPassCursor.write(db, plan.userId);
        yield* plan.status === "expired" ? pauseAccount(plan.userId) : shrinkAccount(plan.userId);
      }
    }).pipe(
      // Only a pass that ran out of time keeps its place: a stop is not one account's doing.
      Effect.tapError(() => Effect.ignore(PlanPassCursor.clear(db))),
    );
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

  const part = <E, R>(name: string, work: Effect.Effect<void, E, R>, budget: Duration.Input) =>
    Effect.flatMap(Effect.timeoutOption(work, budget), (ended) =>
      Option.isSome(ended)
        ? Effect.void
        : Effect.logWarning("The plan pass ran out of time; the next run goes on", { part: name }),
    );

  return Effect.gen(function* () {
    yield* part("accounts", actOnAccounts, ACCOUNTS_BUDGET);
    yield* part("leftovers", sweepLeftovers, LEFTOVERS_BUDGET);
    yield* part("notices", tellWaitingComputers, NOTICES_BUDGET);
  }).pipe(
    Effect.catchTags({
      PassStopped: (stopped) =>
        Effect.logWarning("The plan pass stopped; nothing more is changed in this run", {
          reason: stopped.reason,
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

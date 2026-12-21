/**
 * [INPUT]: Billing (one account's plan, read without the cache), the billing client's batch read, the relay database (links, allocations, swaps, reservations, the billing rows and the pending notices), ManagedEndpointProvider (release with forceDisconnect, deprovision), the Cloudflare tunnel client for a tunnel's connection state, and from remoteControl.ts the two halves of a turn-off and the check-state notice.
 * [OUTPUT]: runPlanPass, what the relay does by itself every five minutes when a plan ends or shrinks: it takes the tunnels of an expired account, withdraws its allocations a day later, turns off the computers a smaller plan has no place for, and tells the computers that wait for a plan notice. Also computersToTurnOff, the rule that says which computers stay.
 * [POS]: Bottega Connect billing: the scheduled work. runtime.ts adds the pass to the five-minute cron. With billing off it does nothing. When the billing service cannot be asked it changes nothing. No request to the billing service runs inside a transaction, and every step repeats safely.
 * [PROTOCOL]: Update this header when making changes.
 */
import { and, asc, eq, gt, inArray, isNotNull, isNull, notExists } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as HttpClient from "effect/http/HttpClient";

import * as RelayConfiguration from "../../Config.ts";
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
  type RemoteControlOffCommit,
  tellComputerToCheckState,
} from "../remoteControl.ts";
import { awaitsSwapConfirmation } from "../remoteControlSwapPlaces.ts";
import {
  relayBottegaBillingAccounts,
  relayBottegaRemoteControlReservations,
  relayBottegaRemoteControlSwaps,
} from "../schema.ts";
import { Billing } from "./Billing.ts";
import { type Entitlement, type EntitlementBatchAccount, makeBillingClient } from "./client.ts";
import { computersToNotify, pruneStalePlanNotices } from "./planNotices.ts";

// The batch read of the billing service takes this many accounts.
const ACCOUNTS_PER_READ = 100;
// An expired account keeps its hostnames and DNS records this long: a payment within the day
// brings the tunnel back at the address the devices know.
const ALLOCATION_GRACE_HOURS = 24;
// The cron runs again in five minutes. The two budgets together end before that.
const ACCOUNTS_BUDGET = "3 minutes";
const NOTICES_BUDGET = "1 minute";
const NOTICES_PER_PASS = 500;
const NOTICES_AT_ONCE = 10;

const account = relayBottegaBillingAccounts;
const allocation = relayManagedEndpointAllocations;
const link = relayEnvironmentLinks;
const reservation = relayBottegaRemoteControlReservations;
const swap = relayBottegaRemoteControlSwaps;

type Owner = { readonly userId: string; readonly environmentId: string };

/** A computer whose committed link is on. `held`: the pass leaves it on, and it takes a place. */
export interface ComputerOn {
  readonly environmentId: string;
  /** The link's updatedAt. */
  readonly updatedAt: string;
  readonly held: boolean;
}

/** What Cloudflare said of a computer's tunnel, for the link as it was then. */
export interface TunnelState {
  readonly linkUpdatedAt: string;
  readonly online: boolean;
  /** When the tunnel connected, or for one that is down, when it went down. Null: Cloudflare cannot say. */
  readonly lastOnlineAt: string | null;
}

const millisOf = (time: string | null) =>
  time === null ? null : Option.getOrNull(Option.map(DateTime.make(time), DateTime.toEpochMillis));

/**
 * The computers a plan has no place for. Places go to the computers the pass leaves alone,
 * then to the plan's candidates that are on, then to the most recently online: a connected
 * tunnel first, then the later time (Cloudflare's, else the link's updatedAt), then the
 * smaller id. A link written after Cloudflare was asked counts as online since that write.
 */
export const computersToTurnOff = (input: {
  readonly computers: ReadonlyArray<ComputerOn>;
  readonly limit: number;
  readonly candidates: ReadonlyArray<string>;
  readonly tunnels: ReadonlyMap<string, TunnelState>;
}): ReadonlyArray<ComputerOn> => {
  const free = input.computers.filter((computer) => !computer.held);
  const recency = (computer: ComputerOn) => {
    const tunnel = input.tunnels.get(computer.environmentId);
    const written = millisOf(computer.updatedAt) ?? 0;
    if (tunnel === undefined || tunnel.linkUpdatedAt !== computer.updatedAt) {
      return { online: true, at: written };
    }
    return { online: tunnel.online, at: millisOf(tunnel.lastOnlineAt) ?? written };
  };
  const ranked = free
    .map((computer) => ({ computer, ...recency(computer) }))
    .toSorted(
      (a, b) =>
        Number(b.online) - Number(a.online) ||
        b.at - a.at ||
        (a.computer.environmentId < b.computer.environmentId ? -1 : 1),
    )
    .map((entry) => entry.computer);
  const chosen = input.candidates.flatMap(
    (id) => free.find((computer) => computer.environmentId === id) ?? [],
  );
  const stay = new Set(
    input.computers.filter((computer) => computer.held).map((computer) => computer.environmentId),
  );
  for (const computer of [...chosen, ...ranked]) {
    if (stay.size >= input.limit) break;
    stay.add(computer.environmentId);
  }
  return free.filter((computer) => !stay.has(computer.environmentId));
};

const isOnline = (status: string | null | undefined) =>
  status === "healthy" || status === "degraded";

/** Why the accounts' part ended before the last account. */
type Stop = "billing-unavailable" | "cloudflare-rate-limited";

const make = Effect.gen(function* () {
  const config = yield* RelayConfiguration.RelayConfiguration;
  const settings = config.billing?.service ?? null;
  if (settings === null) return null;
  const billing = yield* Billing;
  const client = makeBillingClient(settings, yield* HttpClient.HttpClient);
  const db = yield* RelayDb.RelayDb;
  const provider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
  const tunnels = yield* ManagedEndpointProvider.ManagedEndpointTunnelClient;

  const linkOn = and(isNull(link.revokedAt), eq(link.managedTunnelsEnabled, true));
  const liveTunnel = and(isNotNull(allocation.tunnelId), isNull(allocation.tunnelReleasedAt));

  /**
   * A page of accounts, in the database's order. First the accounts that have a link; then
   * the accounts that have only an allocation, the leftover of links that are gone.
   */
  const accountsAfter = (source: "linked" | "allocated-only", after: string | null) =>
    source === "linked"
      ? db
          .selectDistinct({ userId: link.userId })
          .from(link)
          .where(and(isNull(link.revokedAt), after === null ? undefined : gt(link.userId, after)))
          .orderBy(asc(link.userId))
          .limit(ACCOUNTS_PER_READ)
      : db
          .selectDistinct({ userId: allocation.userId })
          .from(allocation)
          .where(
            and(
              notExists(
                new QueryBuilder()
                  .select({ userId: link.userId })
                  .from(link)
                  .where(and(eq(link.userId, allocation.userId), isNull(link.revokedAt))),
              ),
              after === null ? undefined : gt(allocation.userId, after),
            ),
          )
          .orderBy(asc(allocation.userId))
          .limit(ACCOUNTS_PER_READ);

  /** A tunnel failure of one computer does not end the pass; a Cloudflare rate limit does. */
  const tunnelStep = (
    environmentId: string,
    step: Effect.Effect<
      boolean,
      ManagedEndpointProvider.ManagedEndpointDeprovisioningFailed,
      never
    >,
  ) =>
    step.pipe(
      Effect.map((done) => (done ? ("done" as const) : ("kept" as const))),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning("The plan pass could not remove a tunnel", {
            environmentId,
            stage: failure.stage,
          }),
          ManagedEndpointProvider.isCloudflareRateLimited(failure)
            ? ("rate-limited" as const)
            : ("failed" as const),
        ),
      ),
    );

  /**
   * The tunnels of an expired account go: the computer is told first, through the tunnel,
   * then the tunnel is disconnected and deleted. The hostname and the DNS record stay, and so
   * does the link: a paused computer is still on. The tunnels are found by allocation, so
   * what a link that is off or revoked left behind goes too.
   */
  const pauseTunnels = Effect.fnUntraced(function* (userId: string) {
    const live = yield* db
      .select({
        environmentId: allocation.environmentId,
        hostname: allocation.hostname,
        tunnelId: allocation.tunnelId,
      })
      .from(allocation)
      .where(and(eq(allocation.userId, userId), liveTunnel))
      .orderBy(allocation.environmentId);
    let released = 0;
    for (const row of live) {
      if (row.tunnelId === null) continue;
      const owner = { userId, environmentId: row.environmentId };
      yield* tellComputerToCheckState(owner, managedEndpointForHostname(row.hostname).httpBaseUrl);
      const outcome = yield* tunnelStep(
        row.environmentId,
        provider.release({
          ...owner,
          expectedTunnelId: row.tunnelId,
          markReleased: true,
          forceDisconnect: true,
        }),
      );
      if (outcome === "rate-limited") return { released, rateLimited: true };
      if (outcome === "done") released += 1;
    }
    return { released, rateLimited: false };
  });

  /**
   * A day after the plan ended the allocations go, with their DNS records. The links stay.
   * The claim holds only for the allocation as it was read: a provisioning since then moved
   * its updatedAt and keeps its tunnel.
   */
  const withdrawAllocations = Effect.fnUntraced(function* (userId: string) {
    const rows = yield* db
      .select({ environmentId: allocation.environmentId })
      .from(allocation)
      .where(eq(allocation.userId, userId))
      .orderBy(allocation.environmentId);
    let withdrawn = 0;
    for (const row of rows) {
      const owner = { userId, environmentId: row.environmentId };
      const outcome = yield* tunnelStep(
        row.environmentId,
        Effect.gen(function* () {
          const target = yield* provider.prepareDeprovision(owner);
          if (target === null) return false;
          return yield* provider.deprovision({
            ...owner,
            target,
            forceDisconnect: true,
            expectedUpdatedAt: target.updatedAt,
          });
        }),
      );
      if (outcome === "rate-limited") return { withdrawn, rateLimited: true };
      if (outcome === "done") withdrawn += 1;
    }
    return { withdrawn, rateLimited: false };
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
      .where(and(eq(link.userId, userId), linkOn))
      .pipe(Effect.map((rows) => rows.filter((row) => !row.awaitsSwapConfirmation)));

  /**
   * Cloudflare's connection state of the account's tunnels. Only an account with more
   * computers on than its plan allows is asked for. A computer without a tunnel, and one
   * Cloudflare does not answer for, has no time: the link's updatedAt decides for it.
   */
  const tunnelStates = Effect.fnUntraced(function* (
    userId: string,
    computers: ReadonlyArray<{ readonly environmentId: string; readonly updatedAt: string }>,
    askCloudflare: boolean,
  ) {
    const live = askCloudflare
      ? yield* db
          .select({ environmentId: allocation.environmentId, tunnelId: allocation.tunnelId })
          .from(allocation)
          .where(and(eq(allocation.userId, userId), liveTunnel))
      : [];
    const states = new Map<string, TunnelState>();
    for (const computer of computers) {
      const tunnelId =
        live.find((row) => row.environmentId === computer.environmentId)?.tunnelId ?? null;
      const tunnel =
        tunnelId === null
          ? null
          : yield* tunnels.get(tunnelId).pipe(Effect.orElseSucceed(() => null));
      states.set(computer.environmentId, {
        linkUpdatedAt: computer.updatedAt,
        online: isOnline(tunnel?.status),
        lastOnlineAt: tunnel?.connsActiveAt ?? tunnel?.connsInactiveAt ?? null,
      });
    }
    return states;
  });

  /**
   * The decision of the computers to turn off, and its commit, under the account lock. The
   * links are read again there: the user may have turned a computer off or on since the pass
   * looked. Nothing is decided from a plan the relay heard a newer version of, or one that
   * has changed by time. Each link is turned off only as it was read under the lock.
   */
  const commitTurnOffs = (
    userId: string,
    plan: Entitlement,
    states: ReadonlyMap<string, TunnelState>,
  ) =>
    db.$client.withTransaction(
      Effect.gen(function* () {
        yield* db.execute(accountLock(userId));
        const now = yield* DateTime.now;
        const [heardOf] = yield* db
          .select({ version: account.version })
          .from(account)
          .where(eq(account.userId, userId))
          .limit(1);
        const changesAt =
          plan.nextChangeAt === null ? Option.none() : DateTime.make(plan.nextChangeAt);
        if (
          (heardOf?.version ?? 0) > plan.version ||
          (Option.isSome(changesAt) && DateTime.isGreaterThanOrEqualTo(now, changesAt.value))
        ) {
          return [];
        }
        const on = yield* computersOn(userId);
        // Both computers of a pending switch and a computer with a valid sign-in reservation
        // are in the middle of a change the user started.
        const switching = yield* db
          .select({ a: swap.environmentId, b: swap.replacedEnvironmentId })
          .from(swap)
          .where(and(eq(swap.userId, userId), isNull(swap.confirmedAt)));
        const reserved = yield* db
          .select({ environmentId: reservation.environmentId })
          .from(reservation)
          .where(
            and(eq(reservation.userId, userId), gt(reservation.expiresAt, DateTime.formatIso(now))),
          );
        const held = new Set([
          ...switching.flatMap((row) => [row.a, row.b]),
          ...reserved.map((row) => row.environmentId),
        ]);
        const turnOff = computersToTurnOff({
          computers: on.map((row) => ({
            environmentId: row.environmentId,
            updatedAt: row.updatedAt,
            held: held.has(row.environmentId),
          })),
          limit: plan.limit,
          candidates: plan.candidates,
          tunnels: states,
        });
        const committed: Array<{ owner: Owner; committed: RemoteControlOffCommit }> = [];
        for (const computer of turnOff) {
          const owner = { userId, environmentId: computer.environmentId };
          const off = yield* commitRemoteControlOff(owner, computer.updatedAt);
          if (off !== null) committed.push({ owner, committed: off });
        }
        return committed;
      }),
    );

  /**
   * An account that is not expired and has more computers on than its plan allows: the rest
   * are turned off as a user turns one off from another computer. The link is committed off,
   * the computer is told, and the tunnel's teardown is queued. A computer without an
   * allocation is turned off the same way.
   */
  const turnOffExtraComputers = Effect.fnUntraced(function* (userId: string, plan: Entitlement) {
    const on = yield* computersOn(userId);
    if (on.length <= plan.limit) return 0;
    const chosenOn = plan.candidates.filter((id) => on.some((row) => row.environmentId === id));
    const states = yield* tunnelStates(userId, on, chosenOn.length < plan.limit);
    const turnedOff = yield* commitTurnOffs(userId, plan, states);
    for (const { owner, committed } of turnedOff) {
      // The link is off. A teardown that fails here is the queue's, as after a user's turn-off.
      yield* finishRemoteControlOff(owner, committed).pipe(
        Effect.catch((failure) =>
          Effect.logWarning("The plan pass could not clean up a computer it turned off", {
            environmentId: owner.environmentId,
            failure: failure._tag,
          }),
        ),
      );
    }
    return turnedOff.length;
  });

  const counts = { tunnelsReleased: 0, allocationsWithdrawn: 0, computersTurnedOff: 0 };

  /**
   * Before the pass changes anything of an account, it reads the plan once more, without the
   * cache, and decides from that answer: the account may have paid since the batch read.
   * Without an answer nothing is paused, released or turned off.
   */
  const actOnAccount = Effect.fnUntraced(function* (userId: string) {
    const reading = yield* billing.readPlan({ userId, uncached: true });
    if (reading._tag !== "answer") return false;
    const plan = reading.answer;
    if (plan.status !== "expired") {
      counts.computersTurnedOff += yield* turnOffExtraComputers(userId, plan);
      return false;
    }
    const paused = yield* pauseTunnels(userId);
    counts.tunnelsReleased += paused.released;
    if (paused.rateLimited) return true;
    const expiredAt = plan.expiredAt === null ? Option.none() : DateTime.make(plan.expiredAt);
    const graceOver =
      Option.isSome(expiredAt) &&
      DateTime.isGreaterThanOrEqualTo(
        yield* DateTime.now,
        DateTime.add(expiredAt.value, { hours: ALLOCATION_GRACE_HOURS }),
      );
    if (!graceOver) return false;
    const withdrawn = yield* withdrawAllocations(userId);
    counts.allocationsWithdrawn += withdrawn.withdrawn;
    return withdrawn.rateLimited;
  });

  /** One page: the plans in one request, then the accounts whose plan asks for a change. */
  const actOnPage = Effect.fnUntraced(function* (userIds: ReadonlyArray<string>) {
    const plans = yield* client.entitlementsBatch({ userIds }).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning("The plan pass could not read the plans; nothing is changed", {
            kind: failure.kind,
          }),
          null,
        ),
      ),
    );
    if (plans === null) return "billing-unavailable" satisfies Stop;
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
      .where(and(inArray(link.userId, userIds), linkOn));
    const now = yield* DateTime.now;
    const needsChange = (plan: EntitlementBatchAccount) => {
      const own = allocations.filter((row) => row.userId === plan.userId);
      if (plan.status !== "expired") {
        const on = linksOn.filter(
          (row) => row.userId === plan.userId && !row.awaitsSwapConfirmation,
        );
        return on.length > plan.limit;
      }
      if (own.some((row) => row.tunnelId !== null && row.tunnelReleasedAt === null)) return true;
      const expiredAt = plan.expiredAt === null ? Option.none() : DateTime.make(plan.expiredAt);
      return (
        own.length > 0 &&
        Option.isSome(expiredAt) &&
        DateTime.isGreaterThanOrEqualTo(
          now,
          DateTime.add(expiredAt.value, { hours: ALLOCATION_GRACE_HOURS }),
        )
      );
    };
    for (const plan of plans) {
      // An answer about an account that was not asked for is not used.
      if (!userIds.includes(plan.userId) || !needsChange(plan)) continue;
      if (yield* actOnAccount(plan.userId)) return "cloudflare-rate-limited" satisfies Stop;
    }
    return null;
  });

  const actOnAccounts = Effect.gen(function* () {
    for (const source of ["linked", "allocated-only"] as const) {
      let after: string | null = null;
      while (true) {
        const page: ReadonlyArray<{ readonly userId: string }> = yield* accountsAfter(
          source,
          after,
        );
        if (page.length === 0) break;
        const stop = yield* actOnPage(page.map((row) => row.userId));
        if (stop !== null) return stop;
        if (page.length < ACCOUNTS_PER_READ) break;
        after = page.at(-1)?.userId ?? null;
      }
    }
    return null;
  });

  /** The computers that have not read a new time are told again, until they read. */
  const notifyWaitingComputers = Effect.gen(function* () {
    yield* pruneStalePlanNotices;
    const waiting = yield* computersToNotify(NOTICES_PER_PASS);
    yield* Effect.forEach(
      waiting,
      (row) =>
        tellComputerToCheckState(
          { userId: row.userId, environmentId: row.environmentId },
          managedEndpointForHostname(row.hostname).httpBaseUrl,
        ),
      { concurrency: NOTICES_AT_ONCE, discard: true },
    );
    return waiting.length;
  });

  return Effect.gen(function* () {
    const ended = yield* actOnAccounts.pipe(Effect.timeoutOption(ACCOUNTS_BUDGET));
    const stopped = Option.isNone(ended) ? "out-of-time" : ended.value;
    // A computer that is told asks for its plan, and the relay asks the billing service.
    const computersTold =
      stopped === "billing-unavailable"
        ? 0
        : Option.getOrElse(
            yield* notifyWaitingComputers.pipe(Effect.timeoutOption(NOTICES_BUDGET)),
            () => 0,
          );
    const changes = { ...counts, computersTold };
    if (stopped !== null || Object.values(changes).some((count) => count > 0)) {
      yield* Effect.logInfo("Finished the plan pass", { ...changes, stopped });
    }
  });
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

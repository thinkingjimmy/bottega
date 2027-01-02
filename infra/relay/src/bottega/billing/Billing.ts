/**
 * [INPUT]: RelayConfiguration's billing part, the relay database (Bottega's billing, reservation and swap tables, the pending plan notices, the plan pass's cursor, the link table and the account deletion record), an HttpClient for the billing client, and the identity provider for the account's email.
 * [OUTPUT]: Billing: the reading of an account's plan with its cache and change notice, the protocol that reads it outside every transaction (withPlan), the fresh reading of many accounts at once (plansOf) and of one for the cron (freshPlan), the check that a reading is still current (readingIsCurrent), the place decision of a link under the account lock (placeRefusal, withCapacity) with its own count and its check that the reading is still current, the trial's start and its job, with a plan notice for the account's computers that are on when the service accepts the start, the signed links (a purchase link also records the computer it was started on), the offers, a purchase's status, the record of an account's deletion, and the cron, which reports the trial starts that are left and alone tells the service of a deleted account. Also what the link endpoints answer for the two refusals.
 * [POS]: Bottega Connect billing in the relay. With billing off every method answers at once, asks nobody and writes no billing row. No request to the billing service runs inside a transaction.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type BillingOffer,
  type BillingOfferView,
  RelayPlanExpiredError,
  RelayPlanFullError,
  type RelayPlanComputer,
  type RelayPlanPurchaseStatusResponse,
} from "@t3tools/contracts/bottega";
import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  not,
  notExists,
  type SQL,
  sql,
} from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as SqlError from "effect/sql/SqlError";

import * as IdentityProvider from "../../auth/IdentityProvider.ts";
import * as RelayConfiguration from "../../Config.ts";
import * as RelayDb from "../../db.ts";
import { relayAccountDeletions, relayEnvironmentLinks } from "../../persistence/schema.ts";
import { awaitsSwapConfirmation } from "../remoteControlSwapPlaces.ts";
import {
  relayBottegaBillingAccountDeletions,
  relayBottegaBillingAccounts,
  relayBottegaRemoteControlReservations,
  relayBottegaRemoteControlSwaps,
} from "../schema.ts";
import type { BillingServiceSettings } from "./config.ts";
import {
  type BatchEntitlement,
  type BillingClient,
  BillingRequestFailed,
  billingUrl,
  Entitlement,
  ENTITLEMENT_BATCH_SIZE,
  type LinkToken,
  makeBillingClient,
  signLinkToken,
} from "./client.ts";
import * as PlanNotices from "./planNotices.ts";
import * as PlanPassCursor from "./planPassCursor.ts";
import * as PurchaseStarts from "./purchaseStarts.ts";

// An answer is used this long at most, and never past the moment it changes by time alone.
const ENTITLEMENT_CACHE_SECONDS = 60;
// An answer older than what the relay already heard of is asked for again this often.
const SUPERSEDED_REFETCHES = 2;
// A decision under the lock that cannot use its reading asks for a new one this often. Then
// the relay decides without a plan.
const PLAN_REFRESHES = 2;
// The billing service is told of a deleted account this long after the deletion was recorded.
// A request takes 5 seconds at most, so a trial report that was on its way has ended by then,
// and the service's deletion removes what that report made.
const DELETION_DELAY_SECONDS = 60;
const OFFERS_CACHE_MILLIS = 5 * 60 * 1_000;
const LINK_TOKEN_TTL_SECONDS = 10 * 60;
const EMAIL_LOOKUP_TIMEOUT = "5 seconds";
// After a request the service did not answer, this Worker instance does not ask for this long
// and decides as without a plan: a service that hangs must not cost every request 5 seconds.
const UNREACHABLE_MEMO_MILLIS = 10_000;
const CRON_BATCH_SIZE = 50;
// For each of the cron's passes. A service that hangs costs 5 seconds a request; the cron
// runs again in five minutes.
const CRON_BUDGET = "1 minute";
/** The relay's own limit, for a request it has no plan for. */
const NO_PLAN_LIMIT = 3;

const account = relayBottegaBillingAccounts;
const deletion = relayBottegaBillingAccountDeletions;
const reservation = relayBottegaRemoteControlReservations;
const swap = relayBottegaRemoteControlSwaps;
const link = relayEnvironmentLinks;

// Worker-instance state. The relay builds its services again for a request, so what must
// outlive one request lives here, as the credential caches do.
const instance: {
  unreachableUntilMillis: number;
  offers: {
    readonly fetchedAtMillis: number;
    readonly offers: ReadonlyArray<BillingOfferView>;
  } | null;
} = { unreachableUntilMillis: 0, offers: null };

export function __resetBillingInstanceStateForTest(): void {
  instance.unreachableUntilMillis = 0;
  instance.offers = null;
}

const decodeCachedEntitlement = Schema.decodeUnknownOption(Entitlement);
const encodeEntitlementJson = Schema.encodeEffect(Schema.fromJsonString(Entitlement));

/** The account's plan has ended. */
export class PlanExpired extends Schema.TaggedError<PlanExpired>()("PlanExpired", {
  userId: Schema.String,
  environmentId: Schema.String,
  expiredAt: Schema.NullOr(Schema.String),
}) {
  override get message(): string {
    return `The plan of user '${this.userId}' has ended`;
  }
}

/** As many computers of the account hold a place as its plan allows. `computersOn` is what was counted. */
export class PlanFull extends Schema.TaggedError<PlanFull>()("PlanFull", {
  userId: Schema.String,
  environmentId: Schema.String,
  limit: Schema.Number,
  computersOn: Schema.Array(Schema.Struct({ environmentId: Schema.String, name: Schema.String })),
}) {
  override get message(): string {
    return `Every computer of the plan of user '${this.userId}' is in use (limit ${this.limit})`;
  }
}

/** Either refusal of a link by the account's plan. */
export type PlanRefusal = PlanExpired | PlanFull;

/**
 * Not an answer: the decision under the lock was not made. It leaves the caller's transaction,
 * and `withPlan` asks the service without the cache and decides again. "stale": the reading
 * is older than a version the relay heard of, or its plan has changed by time. "refusal": the
 * plan would refuse, and no question to the service started after the refusal first showed.
 */
export class PlanUnconfirmed extends Schema.TaggedError<PlanUnconfirmed>()("PlanUnconfirmed", {
  reason: Schema.Literals(["stale", "refusal"]),
}) {
  override get message(): string {
    return `The plan must be read again before the decision (${this.reason})`;
  }
}
export const isPlanUnconfirmed = Schema.is(PlanUnconfirmed);

/** Takes PlanUnconfirmed out of an effect's failures: `recover` runs in its place. */
export const onPlanUnconfirmed = <A, E, R, A2, E2, R2>(
  effect: Effect.Effect<A, E, R>,
  recover: (unconfirmed: PlanUnconfirmed) => Effect.Effect<A2, E2, R2>,
): Effect.Effect<A | A2, Exclude<E, PlanUnconfirmed> | E2, R | R2> =>
  Effect.catch(effect, (error): Effect.Effect<A2, Exclude<E, PlanUnconfirmed> | E2, R2> =>
    isPlanUnconfirmed(error) ? recover(error) : Effect.fail(error as Exclude<E, PlanUnconfirmed>),
  );

/** The relay has no plan for the request and its own limit is reached: the caller refuses as with billing off. */
export interface NoPlanLimit {
  readonly _tag: "NoPlanLimit";
  readonly maxTunnels: number;
  readonly activeTunnels: number;
}

/** The request needs billing, and billing is off. */
export class BillingOff extends Schema.TaggedError<BillingOff>()("BillingOff", {}) {
  override get message(): string {
    return "Billing is not turned on at this relay";
  }
}

export class BillingPersistenceError extends Schema.TaggedError<BillingPersistenceError>()(
  "BillingPersistenceError",
  {
    operation: Schema.Literals([
      "invalidate",
      "computers-on",
      "count-places",
      "first-opened",
      "check-computers",
      "delete-account",
      "cron",
    ]),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Billing '${this.operation}' failed`;
  }
}

/** A purchase named a computer that is not one of the account's computers. */
export class PlanComputerNotFound extends Schema.TaggedError<PlanComputerNotFound>()(
  "PlanComputerNotFound",
  { userId: Schema.String, environmentId: Schema.String },
) {
  override get message(): string {
    return `Environment '${this.environmentId}' is not a computer of user '${this.userId}'`;
  }
}

/** The account has no email to prefill the checkout with, or the identity provider did not answer. */
export class BillingEmailUnavailable extends Schema.TaggedError<BillingEmailUnavailable>()(
  "BillingEmailUnavailable",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Could not read the account's email";
  }
}

/**
 * What the relay knows of an account's plan for one request. `afterRefusal` is true for an
 * answer whose question started after the plan first refused this request: only such an
 * answer refuses. "unavailable": the service could not be asked, or its answers stayed older
 * than what the relay already heard of.
 */
export type PlanReading =
  | { readonly _tag: "answer"; readonly answer: Entitlement; readonly afterRefusal: boolean }
  | { readonly _tag: "unavailable" };

const UNAVAILABLE: PlanReading = { _tag: "unavailable" };

/**
 * What the service says of one account now. "refused": the service refused this account, or
 * its answers stayed older than what the relay already heard of; another account may be
 * answered. "unavailable": the service could not be asked.
 */
export type FreshPlan =
  | { readonly _tag: "answer"; readonly answer: Entitlement }
  | { readonly _tag: "refused" }
  | { readonly _tag: "unavailable" };

/** The account's first turn-on is reported after the response; the job rides the tunnel release queue. */
export const TrialStartJob = Schema.Struct({
  kind: Schema.Literal("billing_trial_start"),
  userId: Schema.String,
});
export type TrialStartJob = typeof TrialStartJob.Type;

type Owner = { readonly userId: string; readonly environmentId: string };

interface PlaceQuestion extends Owner {
  /** The live swap the request names: its two computers hold one place. */
  readonly swapRequestId?: string | undefined;
  readonly plan: PlanReading;
}

export class Billing extends Context.Service<
  Billing,
  {
    readonly enabled: boolean;
    /** RELAY_BILLING_STARTS_AT: when a computer that reads "off" asks again. */
    readonly startsAt: string | null;
    /**
     * Reads the account's plan: from the cache while it is usable unless `uncached` is set,
     * else from the service. Never call it inside a transaction. With billing off it
     * answers "unavailable" and asks nobody.
     */
    readonly readPlan: (input: {
      readonly userId: string;
      readonly environmentId?: string | undefined;
      readonly uncached?: boolean | undefined;
      readonly patience?: Duration.Input | undefined;
    }) => Effect.Effect<PlanReading>;
    /**
     * What the billing service says now about each of these accounts, asked in batches and
     * neither read from the cache nor kept in it. "unavailable" when one batch got no
     * answer, and with billing off, where nobody is asked. Never call it inside a transaction.
     */
    readonly plansOf: (
      userIds: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyArray<BatchEntitlement> | "unavailable">;
    /**
     * Runs `decide` with the account's plan, read before `decide` opens its transaction, and again
     * with a fresh plan after PlanUnconfirmed, twice at most, then without one. With billing off the
     * plan is null. `patience` limits each wait for an answer until one reports an end.
     */
    readonly withPlan: <A, E, R>(
      input: {
        readonly userId: string;
        readonly environmentId?: string | undefined;
        readonly patience?: Duration.Input | undefined;
      },
      decide: (plan: PlanReading | null) => Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, Exclude<E, PlanUnconfirmed>, R>;
    /**
     * Why the computer gets no place, or null. Needs the account lock. It decides only from
     * a reading that is still current under the lock, and refuses only from one that was
     * asked for after the refusal first showed; else it fails with PlanUnconfirmed. An ended
     * plan refuses also a computer that is on. Without a plan the relay's own limit decides.
     */
    readonly placeRefusal: (
      question: PlaceQuestion,
    ) => Effect.Effect<PlanRefusal | NoPlanLimit | null, PlanUnconfirmed | BillingPersistenceError>;
    /**
     * False when the relay heard of a newer version of the account's plan than this answer,
     * or the answer has changed by time. A decision under the account lock checks it first.
     */
    readonly readingIsCurrent: (
      answer: Pick<Entitlement, "userId" | "version" | "nextChangeAt">,
    ) => Effect.Effect<boolean, BillingPersistenceError>;
    /**
     * The account's plan, asked of the service now and kept, for the cron: it tells a
     * service that cannot be asked from one that refuses this account. Never call it inside
     * a transaction.
     */
    readonly freshPlan: (userId: string) => Effect.Effect<FreshPlan>;
    /**
     * ManagedTunnelLimits.withCapacity with billing on: `reserve` runs in a transaction under
     * the account lock when the plan has a place. Null with billing off. `relay` gives the
     * lock statement and the limit module's own two failures.
     */
    readonly withCapacity: <A, E, R, Exceeded, Persistence>(
      input: Owner & { readonly swapRequestId?: string | undefined },
      reserve: Effect.Effect<A, E, R>,
      relay: {
        readonly lock: SQL;
        readonly exceeded: (limit: {
          readonly maxTunnels: number;
          readonly activeTunnels: number;
        }) => Exceeded;
        readonly persistence: (cause: unknown) => Persistence;
      },
    ) => Effect.Effect<A, E | Exceeded | Persistence | PlanRefusal, R> | null;
    /** The billing service's change notice: the row keeps the version, and no answer. */
    readonly accountChanged: (input: {
      readonly userId: string;
      readonly version: number;
    }) => Effect.Effect<void, BillingPersistenceError>;
    /** The account's computers with remote control on, named as the account's listing names them. */
    readonly computersOn: (
      userId: string,
    ) => Effect.Effect<ReadonlyArray<RelayPlanComputer>, BillingPersistenceError>;
    /**
     * In the transaction that writes a link with a tunnel: records the account's first
     * turn-on. True only for the write that recorded it, so one link schedules the report.
     */
    readonly recordFirstOpened: (userId: string) => Effect.Effect<boolean, BillingPersistenceError>;
    /**
     * Tells the billing service the trial's start that the account's row holds. Nothing is
     * sent for an account without an unreported start, or one that is being deleted.
     */
    readonly reportTrialStart: (
      userId: string,
    ) => Effect.Effect<"reported" | "nothing" | "rejected" | "unavailable">;
    /** The list prices, kept for five minutes. */
    readonly offers: Effect.Effect<
      ReadonlyArray<BillingOfferView>,
      BillingOff | BillingRequestFailed
    >;
    readonly purchaseStatus: (input: {
      readonly userId: string;
      readonly purchaseId: string;
    }) => Effect.Effect<RelayPlanPurchaseStatusResponse, BillingOff | BillingRequestFailed>;
    /**
     * A link the account's browser opens at the billing service's checkout, valid for 10
     * minutes. It carries the account's email. The computers it names must be the account's.
     * The computer the purchase is started on is remembered, see PurchaseStarts.
     */
    readonly createPurchaseLink: (input: {
      readonly userId: string;
      readonly locale: string;
      readonly offer: BillingOffer;
      readonly environmentId?: string | undefined;
      readonly keepEnvironmentId?: string | undefined;
      readonly seenVersion?: number | undefined;
    }) => Effect.Effect<
      string,
      BillingOff | PlanComputerNotFound | BillingEmailUnavailable | BillingPersistenceError
    >;
    /** The same kind of link to the account's orders. It carries no email. */
    readonly createOrdersLink: (input: {
      readonly userId: string;
      readonly locale: string;
    }) => Effect.Effect<string, BillingOff>;
    /**
     * Around the statement that records an account's deletion: the account's billing row
     * goes in the same transaction, and with billing on the account is put down for the cron
     * to tell the billing service. From then on nothing is written or reported for it.
     */
    readonly forgetWhenRecorded: (
      userId: string,
    ) => <A, E, R>(
      record: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | BillingPersistenceError, R>;
    /** A deletion pass: removes a billing row that a write racing the record left behind. */
    readonly deleteAccount: (input: {
      readonly userId: string;
    }) => Effect.Effect<void, BillingPersistenceError>;
    /**
     * The cron's part, in two passes that do not wait for each other: trial starts the service
     * has not accepted yet, and the deletions it has not been told. A deletion is told a
     * minute after it was recorded at the earliest.
     */
    readonly retryPending: Effect.Effect<
      { readonly trialsReported: number; readonly deletionsTold: number },
      BillingPersistenceError
    >;
  }
>()("t3code-relay/bottega/billing/Billing") {}

const make = Effect.gen(function* () {
  const config = yield* RelayConfiguration.RelayConfiguration;
  const db = yield* RelayDb.RelayDb;
  const identityProvider = yield* IdentityProvider.IdentityProvider;
  const settings = config.billing?.service ?? null;
  const client =
    settings === null ? null : makeBillingClient(settings, yield* HttpClient.HttpClient);

  const persistenceError = (operation: BillingPersistenceError["operation"]) => (cause: unknown) =>
    new BillingPersistenceError({ operation, cause });

  // The account id stays out of the log line.
  const logRequestFailed = (error: BillingRequestFailed) =>
    Effect.logWarning("Billing service request failed", {
      operation: error.operation,
      kind: error.kind,
    });

  /** The account's deletion is recorded: nothing is written or reported for it any more. */
  const deletionRecorded = (userId: string | typeof account.userId) =>
    new QueryBuilder()
      .select({ userId: relayAccountDeletions.userId })
      .from(relayAccountDeletions)
      .where(eq(relayAccountDeletions.userId, userId));

  /**
   * The one statement that writes an account's billing row. It checks the record of the
   * account's deletion in the statement itself, so a write that races the deletion writes
   * nothing. `columns`, `values` and `onConflict` are column names of the table as it is
   * in schema.ts; the row is `kept`.
   */
  const writeUnlessDeleted = (userId: string, columns: string, values: SQL, onConflict: string) =>
    db.execute(
      sql`insert into ${account} as kept (user_id, ${sql.raw(columns)})
        select ${userId}::varchar, ${values}
        where not exists (${deletionRecorded(userId)})
        on conflict (user_id) do update set ${sql.raw(onConflict)}`,
    );

  const knownVersion = (userId: string) =>
    db
      .select({ version: account.version })
      .from(account)
      .where(eq(account.userId, userId))
      .limit(1)
      .pipe(Effect.map((rows) => rows[0]?.version ?? null));

  /**
   * An entitlement request. Null while the service is known not to answer, and when this
   * request fails; only a service that is unavailable is remembered.
   */
  const askEntitlement = Effect.fnUntraced(function* (
    service: BillingClient,
    input: Parameters<BillingClient["entitlement"]>[0],
    patience?: Duration.Input,
  ) {
    if ((yield* Clock.currentTimeMillis) < instance.unreachableUntilMillis) {
      return { _tag: "unavailable" } as const;
    }
    return yield* service.entitlement(input).pipe(
      Effect.map((answer) => ({ _tag: "answer", answer }) as const),
      Effect.catch((error) =>
        Effect.gen(function* () {
          yield* logRequestFailed(error);
          if (error.kind === "unavailable") {
            instance.unreachableUntilMillis =
              (yield* Clock.currentTimeMillis) + UNREACHABLE_MEMO_MILLIS;
          }
          return { _tag: error.kind } as const;
        }),
      ),
      // Late for this caller is no outage, so nothing is remembered for the others.
      patience === undefined
        ? (answer) => answer
        : Effect.timeoutOrElse({
            duration: patience,
            orElse: () => Effect.succeed({ _tag: "unavailable" } as const),
          }),
    );
  });

  /** The cache is a help, never a reason to fail: what cannot be read is asked again. */
  const readCache = Effect.fnUntraced(
    function* (userId: string, nowIso: string) {
      const rows = yield* db
        .select({ entitlement: account.entitlement, usableUntil: account.usableUntil })
        .from(account)
        .where(eq(account.userId, userId))
        .limit(1);
      const row = rows[0];
      if (row === undefined || row.usableUntil === null || row.usableUntil <= nowIso) return null;
      return Option.getOrNull(decodeCachedEntitlement(row.entitlement));
    },
    Effect.orElseSucceed(() => null),
  );

  /**
   * Keeps the answer and its version. "superseded": the row knows a higher version, from a
   * newer answer or a change notice, so this answer must not be used. "untracked": nothing
   * was written, for an account that is being deleted or a database that failed. An expired
   * answer leaves its version only: the next question asks the service again.
   */
  const storeAnswer = Effect.fnUntraced(
    function* (answer: Entitlement, now: DateTime.Utc) {
      const changesAt =
        answer.nextChangeAt === null ? Option.none() : DateTime.make(answer.nextChangeAt);
      const keepUntil = DateTime.add(now, { seconds: ENTITLEMENT_CACHE_SECONDS });
      const kept = answer.status === "expired" ? null : yield* encodeEntitlementJson(answer);
      const usableUntil =
        Option.isSome(changesAt) && DateTime.isLessThan(changesAt.value, keepUntil)
          ? changesAt.value
          : keepUntil;
      yield* writeUnlessDeleted(
        answer.userId,
        "entitlement, version, fetched_at, usable_until",
        sql`${kept}::jsonb, ${answer.version}::integer,
          ${kept === null ? null : DateTime.formatIso(now)}::varchar,
          ${kept === null ? null : DateTime.formatIso(usableUntil)}::varchar`,
        `entitlement = excluded.entitlement, version = excluded.version,
          fetched_at = excluded.fetched_at, usable_until = excluded.usable_until
          where kept.version <= excluded.version`,
      );
      const version = yield* knownVersion(answer.userId);
      if (version === null) return "untracked" as const;
      return version > answer.version ? ("superseded" as const) : ("stored" as const);
    },
    Effect.catch(() =>
      Effect.as(
        Effect.logWarning("Could not store the billing answer of an account"),
        "untracked" as const,
      ),
    ),
  );

  /** Asks the service, again while its answer is older than what the relay heard of, and keeps the answer. */
  const askAndKeep = Effect.fnUntraced(function* (
    service: BillingClient,
    input: { readonly userId: string; readonly environmentId?: string | undefined },
    now: DateTime.Utc,
    patience?: Duration.Input,
  ): Effect.fn.Return<FreshPlan> {
    for (let fetches = 0; fetches <= SUPERSEDED_REFETCHES; fetches += 1) {
      const asked = yield* askEntitlement(service, input, patience);
      if (asked._tag === "unavailable") return { _tag: "unavailable" };
      if (asked._tag !== "answer") return { _tag: "refused" };
      if ((yield* storeAnswer(asked.answer, now)) !== "superseded") return asked;
    }
    return { _tag: "refused" };
  });

  const readPlan: Billing["Service"]["readPlan"] = Effect.fn("relay.bottega.billing.read_plan")(
    function* (input) {
      if (client === null) return UNAVAILABLE;
      const now = yield* DateTime.now;
      if (input.uncached !== true) {
        const cached = yield* readCache(input.userId, DateTime.formatIso(now));
        if (cached !== null) return { _tag: "answer", answer: cached, afterRefusal: false };
      }
      const fresh = yield* askAndKeep(
        client,
        { userId: input.userId, environmentId: input.environmentId },
        now,
        input.patience,
      );
      return fresh._tag === "answer" ? { ...fresh, afterRefusal: false } : UNAVAILABLE;
    },
  );

  const plansOf: Billing["Service"]["plansOf"] = Effect.fn("relay.bottega.billing.plans_of")(
    function* (userIds) {
      if (client === null) return "unavailable";
      const answers: Array<BatchEntitlement> = [];
      for (let start = 0; start < userIds.length; start += ENTITLEMENT_BATCH_SIZE) {
        if ((yield* Clock.currentTimeMillis) < instance.unreachableUntilMillis) {
          return "unavailable";
        }
        const batch = yield* client
          .entitlements(userIds.slice(start, start + ENTITLEMENT_BATCH_SIZE))
          .pipe(Effect.tapError(logRequestFailed), Effect.result);
        if (batch._tag === "Failure") {
          if (batch.failure.kind === "unavailable") {
            instance.unreachableUntilMillis =
              (yield* Clock.currentTimeMillis) + UNREACHABLE_MEMO_MILLIS;
          }
          return "unavailable";
        }
        answers.push(...batch.success);
      }
      return answers;
    },
  );

  const freshPlan: Billing["Service"]["freshPlan"] = Effect.fn("relay.bottega.billing.fresh_plan")(
    function* (userId) {
      if (client === null) return { _tag: "unavailable" };
      return yield* askAndKeep(client, { userId }, yield* DateTime.now);
    },
  );

  const withPlan: Billing["Service"]["withPlan"] = <A, E, R>(
    { patience, ...input }: Parameters<Billing["Service"]["withPlan"]>[0],
    decide: (plan: PlanReading | null) => Effect.Effect<A, E, R>,
  ) => {
    // No plan is no reading, so a decision without one is always made.
    const impossible = (unconfirmed: PlanUnconfirmed) => Effect.die(unconfirmed);
    if (client === null) return onPlanUnconfirmed(decide(null), impossible);
    const attempt = (
      reading: PlanReading,
      refreshesLeft: number,
      refusedBefore: boolean,
    ): Effect.Effect<A, Exclude<E, PlanUnconfirmed>, R> =>
      onPlanUnconfirmed(
        decide(reading._tag === "answer" ? { ...reading, afterRefusal: refusedBefore } : reading),
        (unconfirmed) =>
          refreshesLeft === 0
            ? onPlanUnconfirmed(decide(UNAVAILABLE), impossible)
            : readPlan({
                ...input,
                uncached: true,
                // Only a reported end is worth a longer wait.
                patience: refusedBefore || unconfirmed.reason === "refusal" ? undefined : patience,
              }).pipe(
                Effect.flatMap((fresh) =>
                  attempt(
                    fresh,
                    refreshesLeft - 1,
                    refusedBefore || unconfirmed.reason === "refusal",
                  ),
                ),
              ),
      );
    return readPlan({ ...input, patience }).pipe(
      Effect.flatMap((first) => attempt(first, PLAN_REFRESHES, false)),
    );
  };

  /**
   * The other computers that hold a place, each once: a committed link that is on, also with
   * its idle tunnel released, or a valid sign-in reservation. The new computer of an unconfirmed
   * swap is not on yet; for the request that names the swap, the one it replaces holds none.
   */
  const countPlaces = Effect.fnUntraced(function* (owner: Omit<PlaceQuestion, "plan">) {
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const links = yield* db
      .select({
        environmentId: link.environmentId,
        label: link.environmentLabel,
        on: link.managedTunnelsEnabled,
        awaitsSwapConfirmation,
      })
      .from(link)
      .where(and(eq(link.userId, owner.userId), isNull(link.revokedAt)))
      .orderBy(link.createdAt, link.environmentId);
    const reserved = yield* db
      .select({ environmentId: reservation.environmentId })
      .from(reservation)
      .where(and(eq(reservation.userId, owner.userId), gt(reservation.expiresAt, nowIso)));
    const replaced =
      owner.swapRequestId === undefined
        ? []
        : yield* db
            .select({ environmentId: swap.replacedEnvironmentId })
            .from(swap)
            .where(
              and(
                eq(swap.requestId, owner.swapRequestId),
                eq(swap.userId, owner.userId),
                eq(swap.environmentId, owner.environmentId),
                isNull(swap.confirmedAt),
              ),
            );
    const isOn = (row: (typeof links)[number]) => row.on && !row.awaitsSwapConfirmation;
    const nameOf = (environmentId: string) => {
      const label = links.find((row) => row.environmentId === environmentId)?.label ?? "";
      return label.trim().length > 0 ? label : environmentId;
    };
    const counted = new Set<string>();
    for (const row of links) {
      if (isOn(row) && !replaced.some((swapped) => swapped.environmentId === row.environmentId)) {
        counted.add(row.environmentId);
      }
    }
    for (const row of reserved) counted.add(row.environmentId);
    const ownOn = links.some((row) => row.environmentId === owner.environmentId && isOn(row));
    counted.delete(owner.environmentId);
    return {
      ownOn,
      counted: [...counted].map((environmentId) => ({
        environmentId,
        name: nameOf(environmentId),
      })),
    };
  });

  /**
   * A reading is taken before the lock. It decides only when it is still current under it:
   * not older than a version the relay heard of since, and not past its next change.
   */
  const readingIsCurrent: Billing["Service"]["readingIsCurrent"] = Effect.fnUntraced(
    function* (answer) {
      const heardOf = yield* knownVersion(answer.userId);
      const changesAt =
        answer.nextChangeAt === null ? Option.none() : DateTime.make(answer.nextChangeAt);
      const changed =
        Option.isSome(changesAt) &&
        DateTime.isGreaterThanOrEqualTo(yield* DateTime.now, changesAt.value);
      return (heardOf ?? 0) <= answer.version && !changed;
    },
    Effect.mapError(persistenceError("count-places")),
  );

  const placeRefusal: Billing["Service"]["placeRefusal"] = Effect.fn(
    "relay.bottega.billing.place_refusal",
  )(function* (question) {
    const { userId, environmentId, plan } = question;
    const answer = plan._tag === "answer" ? plan.answer : null;
    const places = yield* countPlaces(question).pipe(
      Effect.mapError(persistenceError("count-places")),
    );
    // This is the last read: nothing below it waits for anything.
    if (answer !== null && !(yield* readingIsCurrent(answer))) {
      return yield* new PlanUnconfirmed({ reason: "stale" });
    }
    const limit = answer?.limit ?? NO_PLAN_LIMIT;
    // Before the place a computer already holds: an ended plan turns nothing on.
    const refusal =
      answer?.status === "expired"
        ? new PlanExpired({ userId, environmentId, expiredAt: answer.expiredAt })
        : places.ownOn || places.counted.length < limit
          ? null
          : answer === null
            ? ({
                _tag: "NoPlanLimit",
                maxTunnels: limit,
                activeTunnels: places.counted.length,
              } satisfies NoPlanLimit)
            : new PlanFull({ userId, environmentId, limit, computersOn: places.counted });
    // A plan refuses only on an answer that was asked for after this refusal first showed.
    if (refusal !== null && plan._tag === "answer" && !plan.afterRefusal) {
      return yield* new PlanUnconfirmed({ reason: "refusal" });
    }
    return refusal;
  });

  const computersOn: Billing["Service"]["computersOn"] = (userId) =>
    db
      .select({ environmentId: link.environmentId, label: link.environmentLabel })
      .from(link)
      .where(
        and(
          eq(link.userId, userId),
          isNull(link.revokedAt),
          eq(link.managedTunnelsEnabled, true),
          // The new computer of an unconfirmed swap is not on yet.
          not(awaitsSwapConfirmation),
        ),
      )
      .orderBy(link.createdAt, link.environmentId)
      .pipe(
        Effect.map((rows) =>
          rows.map((row) => ({
            environmentId: row.environmentId as RelayPlanComputer["environmentId"],
            name: row.label.trim().length > 0 ? row.label : row.environmentId,
          })),
        ),
        Effect.mapError(persistenceError("computers-on")),
      );

  /** A start that is recorded, not reported, and not of an account that is being deleted. */
  const unreportedTrial = and(
    isNotNull(account.firstOpenedAt),
    isNull(account.trialReportedAt),
    notExists(deletionRecorded(account.userId)),
  );

  const reportTrialStart: Billing["Service"]["reportTrialStart"] = Effect.fn(
    "relay.bottega.billing.report_trial_start",
  )(
    function* (userId) {
      if (client === null) return "nothing";
      const [pending] = yield* db
        .select({ startedAt: account.firstOpenedAt })
        .from(account)
        .where(and(eq(account.userId, userId), unreportedTrial))
        .limit(1);
      if (pending === undefined || pending.startedAt === null) return "nothing";
      const asked = yield* askEntitlement(client, {
        userId,
        startTrial: { startedAt: pending.startedAt },
      });
      const now = yield* DateTime.now;
      if (asked._tag === "unavailable") return "unavailable";
      if (asked._tag !== "answer") {
        // The cron tries the other accounts before it comes back to this one.
        yield* db
          .update(account)
          .set({ trialReportAttemptedAt: DateTime.formatIso(now) })
          .where(and(eq(account.userId, userId), unreportedTrial));
        return "rejected";
      }
      // The computers that are on were answered before the service knew the trial: none
      // holds the time it ends. The answer is kept first, so a computer that is told reads
      // the trial. The notices come before the record of the report: when they fail, the
      // start stays unreported and is reported again, by the queue or by the cron.
      yield* storeAnswer(asked.answer, now);
      if (asked.answer.status === "trial") {
        yield* PlanNotices.queue(db, userId, DateTime.formatIso(now));
      }
      // A row that went with the account's deletion is not written again.
      yield* db
        .update(account)
        .set({ trialReportedAt: DateTime.formatIso(now) })
        .where(and(eq(account.userId, userId), unreportedTrial));
      return "reported";
    },
    // The service keeps the first start it is told, so a start that is told again is harmless.
    Effect.catch(() =>
      Effect.as(
        Effect.logWarning("Could not record the report of a trial start"),
        "rejected" as const,
      ),
    ),
  );

  const requireClient = client === null ? Effect.fail(new BillingOff()) : Effect.succeed(client);

  const lookupEmail = (userId: string) =>
    identityProvider.getUserEmails(userId).pipe(
      Effect.timeout(EMAIL_LOOKUP_TIMEOUT),
      Effect.mapError((cause) => new BillingEmailUnavailable({ cause })),
      Effect.flatMap(({ primaryEmail }) =>
        primaryEmail === null
          ? Effect.fail(new BillingEmailUnavailable({ cause: "the account has no primary email" }))
          : Effect.succeed(primaryEmail),
      ),
    );

  const signedLink = Effect.fnUntraced(function* (
    service: BillingServiceSettings,
    page: "/buy" | "/orders",
    claims: Omit<LinkToken, "exp">,
  ) {
    const exp = Math.floor((yield* Clock.currentTimeMillis) / 1_000) + LINK_TOKEN_TTL_SECONDS;
    const token = signLinkToken(Redacted.value(service.linkSecret), { ...claims, exp });
    return `${billingUrl(service, page)}?token=${encodeURIComponent(token)}`;
  });

  const deleteRows = (userId: string) =>
    Effect.all(
      [
        db.delete(account).where(eq(account.userId, userId)),
        // A plan notice names the account too, and so can the plan pass's cursor.
        PlanNotices.forget(db, userId),
        PlanPassCursor.forget(db, userId),
        // The computers a purchase was started on name the account too.
        PurchaseStarts.forget(db, userId),
      ],
      { discard: true },
    );

  /**
   * One pass of the cron, with a budget and a failure of its own: the other pass runs
   * whatever happens here. Every step is safe to repeat, so a pass that is cut off loses nothing.
   */
  const cronPass = <E, R>(pass: Effect.Effect<number, E, R>) =>
    pass.pipe(
      Effect.mapError(persistenceError("cron")),
      Effect.timeoutOption(CRON_BUDGET),
      Effect.map(Option.getOrElse(() => 0)),
    );

  /**
   * The trial starts the service has not accepted. What it refused last goes behind the rest.
   * A failure of one account does not end the pass; a service that is unavailable does.
   */
  const reportPendingTrials = Effect.gen(function* () {
    const unreported = yield* db
      .select({ userId: account.userId })
      .from(account)
      .where(unreportedTrial)
      .orderBy(sql`${account.trialReportAttemptedAt} asc nulls first`, account.firstOpenedAt)
      .limit(CRON_BATCH_SIZE);
    let reported = 0;
    for (const row of unreported) {
      const outcome = yield* reportTrialStart(row.userId);
      if (outcome === "unavailable") break;
      if (outcome === "reported") reported += 1;
    }
    return reported;
  });

  /** The deletions the service has not been told, a minute after their record at the earliest. */
  const tellPendingDeletions = Effect.fnUntraced(function* (service: BillingClient) {
    const tellableBefore = DateTime.formatIso(
      DateTime.subtract(yield* DateTime.now, { seconds: DELETION_DELAY_SECONDS }),
    );
    const deleted = yield* db
      .select({ userId: deletion.userId })
      .from(deletion)
      .where(lte(deletion.requestedAt, tellableBefore))
      .orderBy(sql`${deletion.attemptedAt} asc nulls first`, deletion.requestedAt)
      .limit(CRON_BATCH_SIZE);
    let told = 0;
    for (const row of deleted) {
      const outcome = yield* service.deleteAccount(row).pipe(
        Effect.as("told" as const),
        Effect.catch((error) => Effect.as(logRequestFailed(error), error.kind)),
      );
      if (outcome === "unavailable") break;
      if (outcome === "rejected") {
        yield* db
          .update(deletion)
          .set({ attemptedAt: DateTime.formatIso(yield* DateTime.now) })
          .where(eq(deletion.userId, row.userId));
        continue;
      }
      yield* db.delete(deletion).where(eq(deletion.userId, row.userId));
      told += 1;
    }
    return told;
  });

  return Billing.of({
    enabled: client !== null,
    startsAt: config.billing?.startsAt ?? null,
    readPlan,
    plansOf,
    withPlan,
    placeRefusal,
    readingIsCurrent,
    freshPlan,
    computersOn,
    reportTrialStart,

    withCapacity: (input, reserve, relay) => {
      if (client === null) return null;
      return withPlan(input, (plan) =>
        db.$client
          .withTransaction(
            Effect.gen(function* () {
              const refusal = yield* db.execute(relay.lock).pipe(
                Effect.andThen(placeRefusal({ ...input, plan: plan ?? UNAVAILABLE })),
                Effect.mapError((cause) =>
                  isPlanUnconfirmed(cause) ? cause : relay.persistence(cause),
                ),
              );
              if (refusal === null) return yield* reserve;
              return yield* Effect.fail(
                refusal._tag === "NoPlanLimit"
                  ? relay.exceeded({
                      maxTunnels: refusal.maxTunnels,
                      activeTunnels: refusal.activeTunnels,
                    })
                  : refusal,
              );
            }),
          )
          .pipe(
            Effect.mapError((cause) =>
              SqlError.isSqlError(cause) ? relay.persistence(cause) : cause,
            ),
          ),
      );
    },

    accountChanged: Effect.fn("relay.bottega.billing.account_changed")(
      function* (input) {
        if (client === null) return;
        // Also for an account without a row: a fetch that is on its way must find the version.
        yield* writeUnlessDeleted(
          input.userId,
          "version",
          sql`${input.version}::integer`,
          `entitlement = null, fetched_at = null, usable_until = null,
            version = greatest(kept.version, excluded.version)`,
        );
      },
      Effect.mapError(persistenceError("invalidate")),
    ),

    recordFirstOpened: Effect.fn("relay.bottega.billing.record_first_opened")(
      function* (userId) {
        if (client === null) return false;
        // The caller holds the account lock, so no other link records between these reads.
        const firstOpenedAt = db
          .select({ firstOpenedAt: account.firstOpenedAt })
          .from(account)
          .where(eq(account.userId, userId))
          .limit(1)
          .pipe(Effect.map((rows) => rows[0]?.firstOpenedAt ?? null));
        if ((yield* firstOpenedAt) !== null) return false;
        const now = DateTime.formatIso(yield* DateTime.now);
        yield* writeUnlessDeleted(
          userId,
          "first_opened_at",
          sql`${now}::varchar`,
          "first_opened_at = excluded.first_opened_at where kept.first_opened_at is null",
        );
        return (yield* firstOpenedAt) === now;
      },
      Effect.mapError(persistenceError("first-opened")),
    ),

    offers: Effect.gen(function* () {
      const service = yield* requireClient;
      const nowMillis = yield* Clock.currentTimeMillis;
      const cached = instance.offers;
      if (cached !== null && nowMillis - cached.fetchedAtMillis < OFFERS_CACHE_MILLIS) {
        return cached.offers;
      }
      const offers = yield* service.offers.pipe(Effect.tapError(logRequestFailed));
      instance.offers = { fetchedAtMillis: nowMillis, offers };
      return offers;
    }).pipe(Effect.withSpan("relay.bottega.billing.offers")),

    purchaseStatus: Effect.fn("relay.bottega.billing.purchase_status")(function* (input) {
      const service = yield* requireClient;
      return yield* service.purchaseStatus(input).pipe(Effect.tapError(logRequestFailed));
    }),

    createPurchaseLink: Effect.fn("relay.bottega.billing.create_purchase_link")(function* (input) {
      if (settings === null) return yield* new BillingOff();
      const { userId } = input;
      const named = [input.environmentId, input.keepEnvironmentId].filter((id) => id !== undefined);
      if (named.length > 0) {
        const owned = yield* db
          .select({ environmentId: link.environmentId })
          .from(link)
          .where(
            and(
              eq(link.userId, userId),
              inArray(link.environmentId, named),
              isNull(link.revokedAt),
            ),
          )
          .pipe(Effect.mapError(persistenceError("check-computers")));
        const missing = named.find((id) => !owned.some((row) => row.environmentId === id));
        if (missing !== undefined) {
          return yield* new PlanComputerNotFound({ userId, environmentId: missing });
        }
      }
      const url = yield* signedLink(settings, "/buy", {
        purpose: "buy",
        userId,
        email: yield* lookupEmail(userId),
        offer: input.offer,
        locale: input.locale,
        ...(input.environmentId === undefined ? {} : { buyer: input.environmentId }),
        ...(input.keepEnvironmentId === undefined ? {} : { keep: input.keepEnvironmentId }),
        ...(input.seenVersion === undefined ? {} : { seenVersion: input.seenVersion }),
      });
      if (input.environmentId !== undefined) {
        // The link is what the user asked for: a start that is not kept only makes that
        // computer ask again at the usual interval.
        yield* PurchaseStarts.remember(db, { userId, environmentId: input.environmentId }).pipe(
          Effect.catch(() => Effect.logWarning("Could not record where a purchase was started")),
        );
      }
      return url;
    }),

    createOrdersLink: Effect.fn("relay.bottega.billing.create_orders_link")(function* (input) {
      if (settings === null) return yield* new BillingOff();
      return yield* signedLink(settings, "/orders", { purpose: "orders", ...input });
    }),

    forgetWhenRecorded: (userId) => (record) => {
      const failed = persistenceError("delete-account");
      const forget = Effect.gen(function* () {
        yield* deleteRows(userId);
        if (client === null) return;
        // The service is told by the cron, never from here: see DELETION_DELAY_SECONDS.
        yield* db
          .insert(deletion)
          .values({ userId, requestedAt: DateTime.formatIso(yield* DateTime.now) })
          .onConflictDoNothing();
      });
      return db.$client
        .withTransaction(Effect.tap(record, () => Effect.mapError(forget, failed)))
        .pipe(Effect.mapError((cause) => (SqlError.isSqlError(cause) ? failed(cause) : cause)));
    },

    deleteAccount: Effect.fn("relay.bottega.billing.delete_account")(function* ({ userId }) {
      yield* deleteRows(userId).pipe(Effect.mapError(persistenceError("delete-account")));
    }),

    retryPending:
      client === null
        ? Effect.succeed({ trialsReported: 0, deletionsTold: 0 })
        : Effect.all(
            {
              trialsReported: cronPass(reportPendingTrials),
              deletionsTold: cronPass(tellPendingDeletions(client)),
            },
            { concurrency: 2, mode: "result" },
          ).pipe(
            // Both passes ran to their end before a failure of one is the cron's failure.
            Effect.flatMap(({ trialsReported, deletionsTold }) =>
              Effect.all({
                trialsReported: Effect.fromResult(trialsReported),
                deletionsTold: Effect.fromResult(deletionsTold),
              }),
            ),
            Effect.withSpan("relay.bottega.billing.retry_pending"),
          ),
  });
});

export const layer = Layer.effect(Billing, make);

/** `Billing.plansOf`, for a caller that has the service in its context. */
export const plansOf = (userIds: ReadonlyArray<string>) =>
  Billing.use((billing) => billing.plansOf(userIds));

/** What the link endpoints answer for the two refusals of a plan. */
export const linkErrorCases = {
  PlanExpired: (error: PlanExpired, traceId: string) =>
    new RelayPlanExpiredError({ code: "plan_expired", expiredAt: error.expiredAt, traceId }),
  PlanFull: (error: PlanFull, traceId: string) =>
    new RelayPlanFullError({
      code: "plan_full",
      limit: error.limit,
      computersOn: error.computersOn as ReadonlyArray<RelayPlanComputer>,
      traceId,
    }),
} as const;

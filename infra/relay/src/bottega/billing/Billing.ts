/**
 * [INPUT]: RelayConfiguration's billing part, the relay database (Bottega's billing tables and the link table), an HttpClient for the billing client, and the identity provider for the account's email.
 * [OUTPUT]: Billing: the account's entitlement with its cache, the change notice, the limit decision of a link (PlanExpired, PlanFull), the trial's start, the signed links, the offers, a purchase's status, account deletion, and the cron's retries. Also what the link endpoints answer for the two refusals.
 * [POS]: Bottega Connect billing in the relay. With billing off every method answers at once, asks nobody and reads no table. The inherited modules call it at one place each.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type BillingOffer,
  type BillingOfferView,
  RelayPlanExpiredError,
  RelayPlanFullError,
  type RelayPlanComputer,
  type RelayPlanPurchaseStatusResponse,
} from "@t3tools/contracts";
import { and, eq, inArray, isNotNull, isNull, lte, not, sql } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";

import * as IdentityProvider from "../../auth/IdentityProvider.ts";
import * as RelayConfiguration from "../../Config.ts";
import * as RelayDb from "../../db.ts";
import { relayEnvironmentLinks } from "../../persistence/schema.ts";
import { awaitsSwapConfirmation } from "../remoteControlSwapPlaces.ts";
import { relayBottegaBillingAccountDeletions, relayBottegaBillingAccounts } from "../schema.ts";
import type { BillingServiceSettings } from "./config.ts";
import {
  type BillingClient,
  BillingRequestFailed,
  billingUrl,
  Entitlement,
  type LinkToken,
  makeBillingClient,
  signLinkToken,
} from "./client.ts";

// An answer is used this long at most, and never past the moment it changes by time alone.
const ENTITLEMENT_CACHE_SECONDS = 60;
const OFFERS_CACHE_MILLIS = 5 * 60 * 1_000;
const LINK_TOKEN_TTL_SECONDS = 10 * 60;
const EMAIL_LOOKUP_TIMEOUT = "5 seconds";
// After a request that failed, this isolate does not ask for this long and decides as if the
// service were down: a service that hangs must not hold a request, a lock and a database
// connection for 5 seconds each time.
const UNREACHABLE_MEMO_MILLIS = 10_000;
const CRON_BATCH_SIZE = 50;
// A service that hangs costs 5 seconds a request; the cron runs again in five minutes.
const CRON_BUDGET = "1 minute";
/** The limit while the billing service cannot be asked: the highest plan's, so nobody is refused for an outage. */
const BILLING_UNAVAILABLE_LIMIT = 3;

const account = relayBottegaBillingAccounts;
const deletion = relayBottegaBillingAccountDeletions;
const link = relayEnvironmentLinks;

const decodeCachedEntitlement = Schema.decodeUnknownOption(Entitlement);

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

/** As many computers of the account are on as its plan allows. */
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

/** `fresh` is false for an answer that came from the cache. */
export interface EntitlementLookup {
  readonly answer: Entitlement;
  readonly fresh: boolean;
}

interface CapacityQuestion<E> {
  readonly userId: string;
  readonly environmentId: string;
  /** The account's entitlement, read before the account lock was taken. */
  readonly plan: EntitlementLookup | null;
  /** See ManagedTunnelLimits: false when a link asks again at its commit. */
  readonly ownAllocationHoldsPlace?: boolean | undefined;
  /** The places the account's other computers hold. */
  readonly countOthers: Effect.Effect<number, E>;
  /** The places this computer holds already. */
  readonly countOwn: Effect.Effect<number, E>;
}

export class Billing extends Context.Service<
  Billing,
  {
    readonly enabled: boolean;
    /** RELAY_BILLING_STARTS_AT: when a computer that reads "off" asks again. */
    readonly startsAt: string | null;
    /**
     * The account's entitlement, from the cache while it is usable unless `fresh` is set.
     * Null when the billing service cannot be asked, and always while billing is off.
     */
    readonly entitlement: (input: {
      readonly userId: string;
      readonly environmentId?: string | undefined;
      readonly fresh?: boolean | undefined;
    }) => Effect.Effect<EntitlementLookup | null>;
    /** The billing service's change notice: the next question asks the service again. */
    readonly accountChanged: (input: {
      readonly userId: string;
      readonly version: number;
    }) => Effect.Effect<void, BillingPersistenceError>;
    /**
     * The limit decision of ManagedTunnelLimits.withCapacity, under the account lock. False
     * while billing is off: the caller then decides as it always did. True when the account's
     * plan has a place for the computer. A refusal from a cached answer asks the service
     * once more first, so a payment a moment ago is never refused from an old answer.
     */
    readonly admit: <E>(question: CapacityQuestion<E>) => Effect.Effect<boolean, E | PlanRefusal>;
    /** The account's computers with remote control on, named as the account's listing names them. */
    readonly computersOn: (
      userId: string,
    ) => Effect.Effect<ReadonlyArray<RelayPlanComputer>, BillingPersistenceError>;
    /**
     * In the transaction that writes a link with a tunnel: records the account's first
     * turn-on. Answers its time only for the write that recorded it, so one link reports it.
     */
    readonly recordFirstOpened: (
      userId: string,
    ) => Effect.Effect<string | null, BillingPersistenceError>;
    /** Tells the billing service when the trial started. False when it could not be told; the cron asks again. */
    readonly reportTrialStart: (input: {
      readonly userId: string;
      readonly startedAt: string;
    }) => Effect.Effect<boolean>;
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
     * minutes. The computers it names must be the account's.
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
    /** The same kind of link to the account's orders. */
    readonly createOrdersLink: (input: {
      readonly userId: string;
      readonly locale: string;
    }) => Effect.Effect<string, BillingOff | BillingEmailUnavailable>;
    /**
     * Removes what the relay keeps for the account and tells the billing service. A service
     * that cannot be told does not fail the deletion: the account waits in a retry table. With
     * billing off that holds for an account that has billing rows from the time it was on.
     */
    readonly deleteAccount: (input: {
      readonly userId: string;
    }) => Effect.Effect<void, BillingPersistenceError>;
    /** The cron's part: trial starts and account deletions the service has not accepted yet. */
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
  const cachedOffers = yield* Ref.make<{
    readonly fetchedAtMillis: number;
    readonly offers: ReadonlyArray<BillingOfferView>;
  } | null>(null);

  const unreachableUntilMillis = yield* Ref.make(0);

  const persistenceError = (operation: BillingPersistenceError["operation"]) => (cause: unknown) =>
    new BillingPersistenceError({ operation, cause });

  // The account id stays out of the log line.
  const logRequestFailed = (error: BillingRequestFailed) =>
    Effect.logWarning("Billing service request failed", { operation: error.operation });

  /** An entitlement request, or null at once while the service is known not to answer. */
  const askEntitlement = Effect.fnUntraced(function* (
    service: BillingClient,
    input: Parameters<BillingClient["entitlement"]>[0],
  ) {
    if ((yield* Clock.currentTimeMillis) < (yield* Ref.get(unreachableUntilMillis))) return null;
    return yield* service.entitlement(input).pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          yield* logRequestFailed(error);
          const failedAtMillis = yield* Clock.currentTimeMillis;
          yield* Ref.set(unreachableUntilMillis, failedAtMillis + UNREACHABLE_MEMO_MILLIS);
          return null;
        }),
      ),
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
   * An answer older than what the row already knows (a newer answer, or a change notice) is
   * dropped. An expired answer is never kept: the next question asks the service again.
   */
  const writeCache = Effect.fnUntraced(
    function* (answer: Entitlement, now: DateTime.Utc) {
      if (answer.status === "expired") {
        yield* db
          .update(account)
          .set({
            entitlement: null,
            fetchedAt: null,
            usableUntil: null,
            version: sql`greatest(${account.version}, ${answer.version})`,
          })
          .where(eq(account.userId, answer.userId));
        return;
      }
      const changesAt =
        answer.nextChangeAt === null ? Option.none() : DateTime.make(answer.nextChangeAt);
      const keepUntil = DateTime.add(now, { seconds: ENTITLEMENT_CACHE_SECONDS });
      const cached = {
        entitlement: answer,
        version: answer.version,
        fetchedAt: DateTime.formatIso(now),
        usableUntil: DateTime.formatIso(
          Option.isSome(changesAt) && DateTime.isLessThan(changesAt.value, keepUntil)
            ? changesAt.value
            : keepUntil,
        ),
      };
      yield* db
        .insert(account)
        .values({ userId: answer.userId, ...cached })
        .onConflictDoUpdate({
          target: account.userId,
          set: cached,
          setWhere: lte(account.version, answer.version),
        });
    },
    Effect.catch(() => Effect.logWarning("Could not store the billing answer of an account")),
  );

  const entitlement: Billing["Service"]["entitlement"] = Effect.fn(
    "relay.bottega.billing.entitlement",
  )(function* (input) {
    if (client === null) return null;
    const now = yield* DateTime.now;
    if (input.fresh !== true) {
      const cached = yield* readCache(input.userId, DateTime.formatIso(now));
      if (cached !== null) return { answer: cached, fresh: false };
    }
    const answer = yield* askEntitlement(client, {
      userId: input.userId,
      environmentId: input.environmentId,
    });
    if (answer === null) return null;
    yield* writeCache(answer, now);
    return { answer, fresh: true };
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

  const reportTrialStart: Billing["Service"]["reportTrialStart"] = Effect.fn(
    "relay.bottega.billing.report_trial_start",
  )(function* (input) {
    if (client === null) return false;
    const answer = yield* askEntitlement(client, {
      userId: input.userId,
      startTrial: { startedAt: input.startedAt },
    });
    if (answer === null) return false;
    const now = yield* DateTime.now;
    const marked = yield* db
      .update(account)
      .set({ trialReportedAt: DateTime.formatIso(now) })
      .where(and(eq(account.userId, input.userId), isNull(account.trialReportedAt)))
      .pipe(
        Effect.as(true),
        // The service keeps the first start it was told, so telling it again is harmless.
        Effect.catch(() =>
          Effect.as(Effect.logWarning("Could not record that a trial start was reported"), false),
        ),
      );
    yield* writeCache(answer, now);
    return marked;
  });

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

  /** The link carries the account's email, to prefill the checkout, and expires in 10 minutes. */
  const signedLink = Effect.fnUntraced(function* (
    service: BillingServiceSettings,
    page: "/buy" | "/orders",
    claims: Omit<LinkToken, "email" | "exp">,
  ) {
    const email = yield* lookupEmail(claims.userId);
    const exp = Math.floor((yield* Clock.currentTimeMillis) / 1_000) + LINK_TOKEN_TTL_SECONDS;
    const token = signLinkToken(Redacted.value(service.linkSecret), { ...claims, email, exp });
    return `${billingUrl(service, page)}?token=${encodeURIComponent(token)}`;
  });

  return Billing.of({
    enabled: client !== null,
    startsAt: config.billing?.startsAt ?? null,
    entitlement,
    computersOn,
    reportTrialStart,

    accountChanged: Effect.fn("relay.bottega.billing.account_changed")(function* (input) {
      if (client === null) return;
      // An account the relay keeps nothing for has no answer to drop.
      yield* db
        .update(account)
        .set({
          entitlement: null,
          fetchedAt: null,
          usableUntil: null,
          version: sql`greatest(${account.version}, ${input.version})`,
        })
        .where(eq(account.userId, input.userId))
        .pipe(Effect.mapError(persistenceError("invalidate")));
    }),

    admit: Effect.fn("relay.bottega.billing.admit")(function* <E>(question: CapacityQuestion<E>) {
      if (client === null) return false;
      const { userId, environmentId } = question;
      const others = yield* question.countOthers;
      const refusalFor = Effect.fnUntraced(function* (lookup: EntitlementLookup | null) {
        const answer = lookup?.answer ?? null;
        // Before the shortcut below: an expired account's own computers do not relink either.
        if (answer?.status === "expired") {
          return new PlanExpired({ userId, environmentId, expiredAt: answer.expiredAt });
        }
        const limit = answer?.limit ?? BILLING_UNAVAILABLE_LIMIT;
        if (others < limit) return null;
        // A computer that holds a place already relinks, as with billing off.
        if (question.ownAllocationHoldsPlace !== false && (yield* question.countOwn) > 0) {
          return null;
        }
        return new PlanFull({ userId, environmentId, limit, computersOn: [] });
      });

      let lookup = question.plan;
      let refusal = yield* refusalFor(lookup);
      if (refusal !== null && lookup !== null && !lookup.fresh) {
        lookup = yield* entitlement({ userId, environmentId, fresh: true });
        refusal = yield* refusalFor(lookup);
      }
      if (refusal === null) return true;
      if (refusal._tag === "PlanExpired") return yield* refusal;
      return yield* new PlanFull({
        userId,
        environmentId,
        limit: refusal.limit,
        // The refusal stands without the names.
        computersOn: yield* computersOn(userId).pipe(Effect.orElseSucceed(() => [])),
      });
    }),

    recordFirstOpened: Effect.fn("relay.bottega.billing.record_first_opened")(function* (userId) {
      if (client === null) return null;
      const now = DateTime.formatIso(yield* DateTime.now);
      const recorded = yield* db
        .insert(account)
        .values({ userId, firstOpenedAt: now })
        .onConflictDoUpdate({
          target: account.userId,
          set: { firstOpenedAt: now },
          setWhere: isNull(account.firstOpenedAt),
        })
        .returning({ firstOpenedAt: account.firstOpenedAt })
        .pipe(Effect.mapError(persistenceError("first-opened")));
      return recorded[0]?.firstOpenedAt ?? null;
    }),

    offers: Effect.gen(function* () {
      const service = yield* requireClient;
      const nowMillis = yield* Clock.currentTimeMillis;
      const cached = yield* Ref.get(cachedOffers);
      if (cached !== null && nowMillis - cached.fetchedAtMillis < OFFERS_CACHE_MILLIS) {
        return cached.offers;
      }
      const offers = yield* service.offers.pipe(Effect.tapError(logRequestFailed));
      yield* Ref.set(cachedOffers, { fetchedAtMillis: nowMillis, offers });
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
      return yield* signedLink(settings, "/buy", {
        purpose: "buy",
        userId,
        offer: input.offer,
        locale: input.locale,
        ...(input.environmentId === undefined ? {} : { buyer: input.environmentId }),
        ...(input.keepEnvironmentId === undefined ? {} : { keep: input.keepEnvironmentId }),
        ...(input.seenVersion === undefined ? {} : { seenVersion: input.seenVersion }),
      });
    }),

    createOrdersLink: Effect.fn("relay.bottega.billing.create_orders_link")(function* (input) {
      if (settings === null) return yield* new BillingOff();
      return yield* signedLink(settings, "/orders", { purpose: "orders", ...input });
    }),

    deleteAccount: Effect.fn("relay.bottega.billing.delete_account")(function* ({ userId }) {
      const failed = persistenceError("delete-account");
      // Also with billing off: rows written while it was on must not outlive the account.
      const known = yield* db
        .delete(account)
        .where(eq(account.userId, userId))
        .returning({ userId: account.userId })
        .pipe(Effect.mapError(failed));
      const told =
        client !== null &&
        (yield* client.deleteAccount({ userId }).pipe(
          Effect.as(true),
          Effect.catch((error) => Effect.as(logRequestFailed(error), false)),
        ));
      if (told) {
        yield* db.delete(deletion).where(eq(deletion.userId, userId)).pipe(Effect.mapError(failed));
        return;
      }
      // With billing off, only an account the billing service may know waits to be told. A
      // relay that never billed has no such account and writes nothing here.
      if (client === null && known.length === 0) return;
      yield* db
        .insert(deletion)
        .values({ userId, requestedAt: DateTime.formatIso(yield* DateTime.now) })
        .onConflictDoNothing()
        .pipe(Effect.mapError(failed));
    }),

    retryPending: Effect.gen(function* () {
      if (client === null) return { trialsReported: 0, deletionsTold: 0 };
      const failed = persistenceError("cron");
      const unreported = yield* db
        .select({ userId: account.userId, firstOpenedAt: account.firstOpenedAt })
        .from(account)
        .where(and(isNotNull(account.firstOpenedAt), isNull(account.trialReportedAt)))
        .orderBy(account.firstOpenedAt)
        .limit(CRON_BATCH_SIZE)
        .pipe(Effect.mapError(failed));
      let trialsReported = 0;
      for (const row of unreported) {
        if (row.firstOpenedAt === null) continue;
        const reported = yield* reportTrialStart({
          userId: row.userId,
          startedAt: row.firstOpenedAt,
        });
        if (reported) trialsReported += 1;
      }
      const deleted = yield* db
        .select({ userId: deletion.userId })
        .from(deletion)
        .orderBy(deletion.requestedAt)
        .limit(CRON_BATCH_SIZE)
        .pipe(Effect.mapError(failed));
      let deletionsTold = 0;
      for (const row of deleted) {
        const told = yield* client.deleteAccount(row).pipe(
          Effect.as(true),
          Effect.catch((error) => Effect.as(logRequestFailed(error), false)),
        );
        if (!told) continue;
        yield* db
          .delete(deletion)
          .where(eq(deletion.userId, row.userId))
          .pipe(Effect.mapError(failed));
        deletionsTold += 1;
      }
      return { trialsReported, deletionsTold };
    }).pipe(
      // Every step is safe to repeat, so a run that is cut off loses nothing.
      Effect.timeoutOption(CRON_BUDGET),
      Effect.map(Option.getOrElse(() => ({ trialsReported: 0, deletionsTold: 0 }))),
      Effect.withSpan("relay.bottega.billing.retry_pending"),
    ),
  });
});

export const layer = Layer.effect(Billing, make);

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

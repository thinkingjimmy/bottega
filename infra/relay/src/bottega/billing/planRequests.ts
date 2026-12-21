/**
 * [INPUT]: Billing for the account's plan, RelayConfiguration for the retry intervals, the relay database for the computer a purchase was started on, and the relay's wire shapes.
 * [OUTPUT]: What an ended plan means for a request, one function for each caller: no credential to connect (connectGate), no tunnel back and the time to ask again (refuseRecoveryWhenEnded, recoveryRefusal), no reservation at sign-in (planEnded), a computer listed as paused (withRemoteControlPaused), no push to phones (pushGate). And the time a computer reads its plan again (planNextCheckAt, nextCheckOfPlan, nextCheckBeforeBilling, withPlanNextCheckAt).
 * [POS]: Bottega Connect billing: the requests of an account whose plan has ended. Each caller reads the plan before any transaction, through Billing.withPlan. A plan the relay cannot read refuses nothing. With billing off every function answers at once and asks nobody.
 * [PROTOCOL]: Update this header when making changes.
 */
import { sha256 } from "@noble/hashes/sha2";
import {
  RelayPlanExpiredError,
  RelayPlanFullError,
  type RelayPlanComputer,
} from "@t3tools/contracts";
import type { RelayClientEnvironmentRecord } from "@t3tools/contracts/relay";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as RelayConfiguration from "../../Config.ts";
import * as RelayDb from "../../db.ts";
import { Billing, PlanExpired, type PlanRefusal } from "./Billing.ts";
import type { Entitlement } from "./client.ts";
import { type BillingRetryIntervals, DEFAULT_BILLING_RETRY } from "./config.ts";
import * as PurchaseStarts from "./purchaseStarts.ts";

const DAY_MILLIS = 24 * 60 * 60 * 1_000;
// For this long after a purchase link was made for a computer, that computer asks again fast.
const PURCHASE_FOLLOW_UP_MILLIS = 30 * 60 * 1_000;
const PURCHASE_RETRY_SECONDS = 10;
// The planned start of billing reaches each computer with a delay of its own, up to this.
const START_SPREAD_MILLIS = 10 * 60 * 1_000;

const currentTraceId = Effect.currentParentSpan.pipe(
  Effect.map((span) => span.traceId),
  Effect.orElseSucceed(() => "unavailable"),
);

type Account = { readonly userId: string; readonly environmentId?: string | undefined };
type Computer = { readonly userId: string; readonly environmentId: string };

const epochMillis = (iso: string | null) =>
  iso === null ? null : Option.getOrNull(Option.map(DateTime.make(iso), DateTime.toEpochMillis));

/**
 * The account's plan when it has ended, else null. An ended plan is never read from the
 * cache, so this answer is the billing service's own. Null also when the relay cannot read
 * the plan: without a plan nothing is refused.
 */
export const planEnded = (billing: Billing["Service"], account: Account) =>
  billing.withPlan(account, (plan) =>
    Effect.succeed(
      plan?._tag === "answer" && plan.answer.status === "expired" ? plan.answer : null,
    ),
  );

const refuseWhenEnded = (billing: Billing["Service"], computer: Computer) =>
  Effect.flatMap(planEnded(billing, computer), (ended) =>
    ended === null
      ? Effect.void
      : Effect.fail(
          new PlanExpired({
            userId: computer.userId,
            environmentId: computer.environmentId,
            expiredAt: ended.expiredAt,
          }),
        ),
  );

/**
 * For EnvironmentConnector: a device gets no credential to connect to a computer of an
 * account whose plan has ended, also after the computer's tunnel is gone. A computer whose
 * remote control is off is not asked about: the connector answers "off" for it.
 */
export const connectGate = Effect.gen(function* () {
  const billing = yield* Billing;
  return (computer: Computer, link: { readonly endpoint: { readonly providerKind: string } }) =>
    link.endpoint.providerKind === "cloudflare_tunnel"
      ? refuseWhenEnded(billing, computer)
      : Effect.void;
});

/**
 * For the recovery that provisions nothing. The recovery that provisions is refused by the
 * capacity check, before anything is made at Cloudflare.
 */
export const refuseRecoveryWhenEnded = (computer: Computer) =>
  Billing.use((billing) => refuseWhenEnded(billing, computer));

/**
 * How long a computer that its plan refused waits before it asks for its tunnel again. A
 * computer a purchase was started on asks again fast for half an hour. Otherwise the wait
 * grows with the time since the plan ended; a plan whose computers are all in use, and a
 * plan with no end time, wait the shortest interval.
 */
const retrySeconds = (input: {
  readonly nowMillis: number;
  readonly expiredAt: string | null;
  readonly purchaseStartedAt: string | null;
  readonly intervals: BillingRetryIntervals;
}) => {
  const purchaseStarted = epochMillis(input.purchaseStartedAt);
  if (purchaseStarted !== null && input.nowMillis - purchaseStarted < PURCHASE_FOLLOW_UP_MILLIS) {
    return PURCHASE_RETRY_SECONDS;
  }
  const ended = epochMillis(input.expiredAt);
  const endedDays = ended === null ? 0 : (input.nowMillis - ended) / DAY_MILLIS;
  if (endedDays < 7) return input.intervals.firstWeekSeconds;
  return endedDays <= 30 ? input.intervals.firstMonthSeconds : input.intervals.laterSeconds;
};

/**
 * What both recovery endpoints answer for a refusal of the plan: the typed refusal with
 * `retryAt`. A purchase start that cannot be read leaves the usual interval.
 */
export const recoveryRefusal = Effect.fnUntraced(function* (refusal: PlanRefusal) {
  const config = yield* RelayConfiguration.RelayConfiguration;
  const db = yield* RelayDb.RelayDb;
  const purchaseStartedAt = yield* PurchaseStarts.startedAt(db, refusal).pipe(
    Effect.orElseSucceed(() => null),
  );
  const now = yield* DateTime.now;
  const retryAt = DateTime.formatIso(
    DateTime.add(now, {
      seconds: retrySeconds({
        nowMillis: DateTime.toEpochMillis(now),
        expiredAt: refusal._tag === "PlanExpired" ? refusal.expiredAt : null,
        purchaseStartedAt,
        intervals: config.billing?.retry ?? DEFAULT_BILLING_RETRY,
      }),
    }),
  );
  const traceId = yield* currentTraceId;
  if (refusal._tag === "PlanExpired") {
    return yield* new RelayPlanExpiredError({
      code: "plan_expired",
      expiredAt: refusal.expiredAt,
      retryAt,
      traceId,
    });
  }
  return yield* new RelayPlanFullError({
    code: "plan_full",
    limit: refusal.limit,
    computersOn: refusal.computersOn as ReadonlyArray<RelayPlanComputer>,
    retryAt,
    traceId,
  });
});

/** With billing on: the moment a trial or a paid plan ends. */
export const nextCheckOfPlan = (plan: Pick<Entitlement, "status" | "nextChangeAt">) =>
  plan.status === "trial" || plan.status === "paid" ? plan.nextChangeAt : null;

/**
 * With billing off: the planned start of billing while it is ahead, plus a delay that is
 * the same for a computer each time and spreads the computers over ten minutes.
 */
export const nextCheckBeforeBilling = (input: {
  readonly startsAt: string | null;
  readonly environmentId: string;
  readonly nowMillis: number;
}) => {
  const start = epochMillis(input.startsAt);
  if (start === null || start <= input.nowMillis) return null;
  const [a = 0, b = 0, c = 0, d = 0] = sha256(new TextEncoder().encode(input.environmentId));
  const delay = (((a << 24) | (b << 16) | (c << 8) | d) >>> 0) % (START_SPREAD_MILLIS + 1);
  return DateTime.formatIso(DateTime.makeUnsafe(start + delay));
};

/**
 * When the computer reads its plan again. Null for a computer whose remote control is off,
 * for an account without a trial or a paid plan, and when the relay cannot read the plan.
 */
export const planNextCheckAt = Effect.fnUntraced(function* (
  computer: Computer & { readonly remoteControlOn: boolean },
) {
  if (!computer.remoteControlOn) return null;
  const billing = yield* Billing;
  if (!billing.enabled) {
    return nextCheckBeforeBilling({
      startsAt: billing.startsAt,
      environmentId: computer.environmentId,
      nowMillis: DateTime.toEpochMillis(yield* DateTime.now),
    });
  }
  return yield* billing.withPlan(computer, (plan) =>
    Effect.succeed(plan?._tag === "answer" ? nextCheckOfPlan(plan.answer) : null),
  );
});

/** A recovery's success, with the time the computer reads its plan again. */
export const withPlanNextCheckAt =
  (userId: string, environmentId: string) =>
  <A extends object, E, R>(answer: Effect.Effect<A, E, R>) =>
    // In sequence: a recovery that fails asks for no plan.
    Effect.zipWith(
      answer,
      planNextCheckAt({ userId, environmentId, remoteControlOn: true }),
      (success, nextCheckAt) => ({ ...success, planNextCheckAt: nextCheckAt }),
    );

/**
 * The account's listing with `remoteControlPaused` on each computer: true when the plan has
 * ended and the computer's remote control is on. An account with no computer on is not
 * asked about, and a plan the relay cannot read leaves the listing as it is.
 */
export const withRemoteControlPaused = Effect.fnUntraced(function* <
  Environment extends Pick<RelayClientEnvironmentRecord, "endpoint">,
>(userId: string, environments: ReadonlyArray<Environment>) {
  const billing = yield* Billing;
  const isOn = (environment: Environment) =>
    environment.endpoint.providerKind === "cloudflare_tunnel";
  if (!billing.enabled || !environments.some(isOn)) return environments;
  return yield* billing.withPlan({ userId }, (plan) =>
    Effect.succeed(
      plan?._tag !== "answer"
        ? environments
        : environments.map((environment) => ({
            ...environment,
            remoteControlPaused: plan.answer.status === "expired" && isOn(environment),
          })),
    ),
  );
});

/**
 * For AgentActivityPublisher: the accounts a publish is pushed to, without those whose plan
 * has ended. Their phones cannot open the computer, and a computer of an older version
 * still publishes.
 */
export const pushGate = Effect.gen(function* () {
  const billing = yield* Billing;
  return <
    Delivery extends {
      readonly deliveryUser: { readonly userId: string };
      readonly targets: ReadonlyArray<unknown>;
    },
  >(
    deliveries: ReadonlyArray<Delivery>,
  ): Effect.Effect<ReadonlyArray<Delivery>> =>
    billing.enabled
      ? Effect.filter(
          deliveries,
          // An account without a phone is not asked about.
          (delivery) =>
            delivery.targets.length === 0
              ? Effect.succeed(true)
              : Effect.map(
                  planEnded(billing, { userId: delivery.deliveryUser.userId }),
                  (ended) => ended === null,
                ),
          { concurrency: 4 },
        )
      : Effect.succeed(deliveries);
});

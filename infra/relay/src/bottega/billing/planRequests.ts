/**
 * [INPUT]: Billing for the account's plan and the check that a reading is still current, and the relay's wire shapes.
 * [OUTPUT]: What an ended plan means for a request that takes no account lock: no credential to connect (connectGate), no push to phones (pushGate, pausedPush), a computer listed as paused (withRemoteControlPaused). And the time a computer reads its plan again (planNextCheckAt, nextCheckOfPlan, nextCheckBeforeBilling, withPlanNextCheckAt).
 * [POS]: Bottega Connect billing: the requests of an account whose plan has ended. A refusal follows the protocol of the place decision in Billing.ts: the reading is still current, and a question that started after the refusal first showed confirmed it. A plan the relay cannot read refuses nothing. With billing off every function answers at once and asks nobody. The tunnel recovery is in planRecovery.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { sha256 } from "@noble/hashes/sha2";
import type {
  RelayClientEnvironmentRecord,
  RelayDeliveryKind,
  RelayDeliveryResult,
} from "@t3tools/contracts/relay";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { Billing, PlanExpired, PlanUnconfirmed } from "./Billing.ts";
import type { Entitlement } from "./client.ts";

// The planned start of billing reaches each computer with a delay of its own, up to this.
const START_SPREAD_MILLIS = 10 * 60 * 1_000;
// A Worker instance remembers this long that an account's plan has ended, for pushes only: a
// computer of an older version publishes each step, and each would ask the billing service.
// The memory is of one version of the plan: it is dropped when the relay hears of a newer one.
const PUSH_PAUSE_MEMO_MILLIS = 60_000;
const PUSH_PAUSE_MEMO_ACCOUNTS = 2_000;
// A person looks at a computer that is connecting. The billing service may take 5 seconds.
const CONNECT_PATIENCE = "1 second";

// Worker-instance state, as the billing module's: the relay builds its services again for a request.
const pushPaused = new Map<string, { readonly untilMillis: number; readonly version: number }>();

export function __resetPushGateForTest(): void {
  pushPaused.clear();
}

type Account = { readonly userId: string; readonly environmentId?: string | undefined };
type Computer = { readonly userId: string; readonly environmentId: string };

/**
 * The account's plan when it has ended, else null. It decides as the place decision does:
 * only with a reading that is still current, and it refuses only on an answer that was asked
 * for after the end first showed. Null when the relay has no plan, cannot check the reading,
 * or could not confirm it: without a plan nothing is refused.
 */
const endedPlan = (
  billing: Billing["Service"],
  account: Account,
  onSuspected: () => void = () => undefined,
) =>
  billing
    .withPlan(
      account,
      Effect.fnUntraced(function* (plan) {
        if (plan?._tag !== "answer") return null;
        if (!(yield* billing.readingIsCurrent(plan.answer))) {
          return yield* new PlanUnconfirmed({ reason: "stale" });
        }
        if (plan.answer.status !== "expired") return null;
        onSuspected();
        if (!plan.afterRefusal) return yield* new PlanUnconfirmed({ reason: "refusal" });
        return plan.answer;
      }),
    )
    .pipe(Effect.catchTags({ BillingPersistenceError: () => Effect.succeed(null) }));

/**
 * For EnvironmentConnector: no credential to connect to a computer that is on when the account's
 * plan has ended. A service that is late refuses nothing. An end it reported is confirmed first.
 */
export const connectGate = Effect.gen(function* () {
  const billing = yield* Billing;
  const endedInTime = (computer: Computer) =>
    Effect.suspend(() => {
      let suspected = false;
      return endedPlan(billing, computer, () => (suspected = true)).pipe(
        Effect.timeoutOrElse({
          duration: CONNECT_PATIENCE,
          orElse: () => (suspected ? endedPlan(billing, computer) : Effect.succeed(null)),
        }),
      );
    });
  return (computer: Computer, link: { readonly endpoint: { readonly providerKind: string } }) =>
    link.endpoint.providerKind !== "cloudflare_tunnel" || !billing.enabled
      ? Effect.void
      : Effect.flatMap(endedInTime(computer), (ended) =>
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
});

/**
 * For the publisher and both deliveries: false while the account's plan has ended, also for
 * a job that was queued before or a replay. A confirmed end is remembered for a minute and
 * not past a change notice. A plan the relay cannot read stops nothing, and the job that
 * ends a Live Activity always passes: it takes a stale card off the phone.
 */
export const pushGate = Effect.gen(function* () {
  const billing = yield* Billing;
  if (!billing.enabled) return (_userId: string, _kind?: RelayDeliveryKind) => Effect.succeed(true);
  return Effect.fnUntraced(function* (userId: string, kind?: RelayDeliveryKind) {
    if (kind === "live_activity_end") return true;
    const now = yield* Clock.currentTimeMillis;
    const remembered = pushPaused.get(userId);
    if (remembered !== undefined) {
      // A payment's notice raises the version the billing row heard of. A row that cannot
      // be read keeps nothing remembered: the plan is asked for again.
      const stillTheNewest =
        remembered.untilMillis > now &&
        (yield* billing
          .readingIsCurrent({ userId, version: remembered.version, nextChangeAt: null })
          .pipe(Effect.catchTags({ BillingPersistenceError: () => Effect.succeed(false) })));
      if (stillTheNewest) return false;
      pushPaused.delete(userId);
    }
    const ended = yield* endedPlan(billing, { userId });
    if (ended === null) return true;
    if (pushPaused.size >= PUSH_PAUSE_MEMO_ACCOUNTS) pushPaused.clear();
    pushPaused.set(userId, { untilMillis: now + PUSH_PAUSE_MEMO_MILLIS, version: ended.version });
    return false;
  });
});

/** What a delivery that the push gate stopped answers: nothing was sent. */
export const pausedPush = (deviceId: string, kind: RelayDeliveryKind): RelayDeliveryResult => ({
  deviceId,
  kind,
  ok: false,
  apnsStatus: null,
  apnsReason: "The account's plan has ended.",
  apnsId: null,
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
  const start =
    input.startsAt === null
      ? null
      : Option.getOrNull(Option.map(DateTime.make(input.startsAt), DateTime.toEpochMillis));
  if (start === null || start <= input.nowMillis) return null;
  const [a = 0, b = 0, c = 0, d = 0] = sha256(new TextEncoder().encode(input.environmentId));
  const delay = (((a << 24) | (b << 16) | (c << 8) | d) >>> 0) % (START_SPREAD_MILLIS + 1);
  return DateTime.formatIso(DateTime.makeUnsafe(start + delay));
};

/**
 * When a computer of the account reads its plan again, by one rule for every answer, also
 * for a computer whose remote control is off. Null for an account without a trial or a paid
 * plan, and when the relay cannot read the plan.
 */
export const planNextCheckAt = Effect.fnUntraced(function* (computer: Computer) {
  const billing = yield* Billing;
  if (!billing.enabled) {
    return nextCheckBeforeBilling({
      startsAt: billing.startsAt,
      environmentId: computer.environmentId,
      nowMillis: yield* Clock.currentTimeMillis,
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
    Effect.zipWith(answer, planNextCheckAt({ userId, environmentId }), (success, nextCheckAt) => ({
      ...success,
      planNextCheckAt: nextCheckAt,
    }));

/**
 * The account's listing with `remoteControlPaused` on each computer: true when the plan has
 * ended and the computer's remote control is on. It refuses nothing, so one reading decides.
 * An account with no computer on is not asked about, and a plan the relay cannot read leaves
 * the listing as it is.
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

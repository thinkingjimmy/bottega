/**
 * [INPUT]: The clock, a scope for the timers, and what the link service gives: the computer's remote control state, one read of its plan, one request for its tunnel, and the two changes a plan answer asks for.
 * [OUTPUT]: makeConnectPlanTimers (the one "next check" timer, the plan read with its retry and its rate limit, the one retry timer of a paused computer, and "try now"), planRetryDelay, and planRecoveryCooldown with its PlanRecoveryGate (what a wait for a plan changes in the cool-down of the tunnel recovery).
 * [POS]: Bottega Connect plans on the computer: when the computer asks. The relay decides the times and this file keeps them: one timer of each kind, replaced by each answer. A timer that fires, or an answer that arrives, after the state changed does nothing. The computer never pauses because it could not ask. bottega/connectPlan.ts makes the requests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentRemoteControlState,
  RelayEnvironmentPlanResponse,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Result from "effect/Result";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";

// The relay's clock decides when a plan ends. The computer asks a moment after the time it
// was given, so a clock that is a little ahead does not ask too early.
const NEXT_CHECK_SLACK = Duration.seconds(2);
// A read that got no answer, and a time to ask that has passed on this computer's clock.
const PLAN_READ_RETRY = Duration.minutes(1);
// A notice from the relay, a report of the connector and a request of a client each ask for
// a read. Together they get one per interval.
const EVENT_READ_INTERVAL = Duration.seconds(10);
const RETRY_FALLBACK = Duration.minutes(5);
const RETRY_MIN = Duration.seconds(10);
const RETRY_MAX = Duration.hours(24);

/**
 * How long a computer that its plan refused waits before it asks for its tunnel again: until
 * the relay's `retryAt`, never sooner than 10 seconds and never later than 24 hours. Without
 * a time it waits 5 minutes.
 */
export const planRetryDelay = (
  retryAt: string | undefined,
  nowMillis: number,
): Duration.Duration => {
  const at = retryAt === undefined ? Number.NaN : Date.parse(retryAt);
  if (!Number.isFinite(at)) return RETRY_FALLBACK;
  return Duration.millis(
    Math.min(Math.max(at - nowMillis, Duration.toMillis(RETRY_MIN)), Duration.toMillis(RETRY_MAX)),
  );
};

/** One timer: arming it replaces the one that waits. Arming and cancelling run one at a time. */
const makeTimer = (scope: Scope.Scope) => {
  const changing = Semaphore.makeUnsafe(1);
  let waiting: Fiber.Fiber<void> | undefined;
  let generation = 0;
  const stop = Effect.suspend(() => {
    const fiber = waiting;
    waiting = undefined;
    generation += 1;
    return fiber === undefined ? Effect.void : Fiber.interrupt(fiber);
  });
  // Not interruptible: a caller that goes away between the two steps must not lose the timer.
  const arm = (delay: Duration.Duration, fire: Effect.Effect<void>) =>
    Effect.uninterruptible(
      changing.withPermits(1)(
        Effect.andThen(
          stop,
          Effect.suspend(() => {
            const mine = generation;
            let fired = false;
            return Effect.sleep(delay).pipe(
              Effect.andThen(
                Effect.suspend(() => {
                  if (generation !== mine) return Effect.void;
                  // From here the timer is not armed: what it fires may arm it again.
                  fired = true;
                  waiting = undefined;
                  return fire;
                }),
              ),
              Effect.forkIn(scope),
              Effect.map((fiber) => {
                if (generation === mine && !fired) waiting = fiber;
              }),
            );
          }),
        ),
      ),
    );
  return { arm, cancel: changing.withPermits(1)(stop), isArmed: () => waiting !== undefined };
};

/** Why the computer reads its plan. The last three share the rate limit. */
export type PlanCheckReason = "start" | "timer" | "notice" | "connector" | "client";

/**
 * What a wait for a plan changes in the tunnel recovery that the connector asks for
 * (cloud/managedTunnelStartup.ts).
 */
export interface PlanRecoveryGate {
  /** The connector lost its tunnel, which can mean that the plan ended: the computer asks. */
  readonly beforeRecovery: Effect.Effect<void>;
  readonly paused: Effect.Effect<boolean>;
  /** Ends when the computer pauses. */
  readonly awaitPaused: Effect.Effect<void>;
}

/**
 * The cool-down of the tunnel recovery, for a computer that can wait for its plan. A paused
 * computer asks at the relay's time, so it does not wait for the cool-down, a cool-down that
 * runs ends when the computer pauses, and an attempt that leaves the computer paused is not
 * recorded: only the relay's `retryAt` spaces those.
 */
export const planRecoveryCooldown = <WaitError, WaitContext, RecordError, RecordContext>(
  gate: PlanRecoveryGate | undefined,
  cooldown: {
    readonly waitForCooldown: Effect.Effect<void, WaitError, WaitContext>;
    readonly recordRecovery: Effect.Effect<unknown, RecordError, RecordContext>;
  },
) =>
  gate === undefined
    ? cooldown
    : {
        waitForCooldown: gate.beforeRecovery.pipe(
          Effect.andThen(gate.paused),
          Effect.flatMap((paused) =>
            paused ? Effect.void : Effect.raceFirst(cooldown.waitForCooldown, gate.awaitPaused),
          ),
        ),
        recordRecovery: Effect.flatMap(gate.paused, (paused) =>
          paused ? Effect.void : Effect.asVoid(cooldown.recordRecovery),
        ),
      };

export const makeConnectPlanTimers = <ReadError>(deps: {
  /** The timers and the requests they start end with the link service. */
  readonly scope: Scope.Scope;
  readonly state: Effect.Effect<EnvironmentRemoteControlState>;
  /**
   * One read of the plan with the computer's own credential; `null` for a computer without a
   * link. It fails when the relay gave no answer.
   */
  readonly readPlan: Effect.Effect<
    { readonly answer: RelayEnvironmentPlanResponse; readonly credential: string } | null,
    ReadError
  >;
  /** The relay could not be asked, so the same question is worth asking again. */
  readonly isUnavailable: (error: ReadError) => boolean;
  /**
   * The plan of the link with this credential has ended: the computer pauses. Returns whether
   * it is paused now; an answer about another link, or for a computer that is off, is not.
   */
  readonly pause: (credential: string) => Effect.Effect<boolean>;
  /** The relay holds this computer as off: the state check confirms it and turns it off here. */
  readonly confirmOff: Effect.Effect<void>;
  /**
   * One request for the tunnel of a paused computer, under the lock of the tunnel recovery.
   * It ends when the relay answered, and reports a refusal by the plan through `waiting`.
   */
  readonly recover: Effect.Effect<void>;
}) => {
  const nextCheck = makeTimer(deps.scope);
  const retry = makeTimer(deps.scope);
  const reading = Semaphore.makeUnsafe(1);
  let attempt: Deferred.Deferred<void> | undefined;
  let lastEventReadMillis = Number.NEGATIVE_INFINITY;
  // Until the relay says that billing is on, a report of the connector asks for nothing: a
  // computer that never hears of a plan makes no request for one beyond its start.
  let billingOn = false;
  let pausedSignal = Deferred.makeUnsafe<void>();

  const isPaused = Effect.map(deps.state, (state) => state === "paused");

  const hasNextRequest = () => attempt !== undefined || retry.isArmed();
  /** A paused computer always has a time to ask again, whatever ended its last attempt. */
  const ensureRetry: Effect.Effect<void> = Effect.suspend(() =>
    hasNextRequest()
      ? Effect.void
      : Effect.flatMap(isPaused, (paused) =>
          // A refusal that arrived while the state was read has armed the relay's own time.
          paused && !hasNextRequest() ? retry.arm(RETRY_FALLBACK, fireRetry) : Effect.void,
        ),
  );

  /**
   * Asks for the tunnel now, in place of the retry timer. One request runs at a time: while
   * one runs, this starts no other. Returns an effect that ends when the request has ended.
   * A computer that is not paused asks for nothing.
   */
  const tryNow: Effect.Effect<Effect.Effect<void>> = Effect.flatMap(isPaused, (paused) =>
    // Not interruptible: a caller that goes away must not leave a request that never starts
    // and that every later call would wait for.
    Effect.uninterruptible(
      Effect.suspend(() => {
        if (attempt !== undefined) return Effect.succeed(Deferred.await(attempt));
        if (!paused) return Effect.as(retry.cancel, Effect.void);
        const ended = Deferred.makeUnsafe<void>();
        attempt = ended;
        return retry.cancel.pipe(
          Effect.andThen(
            deps.recover.pipe(
              Effect.ensuring(
                Effect.suspend(() => {
                  attempt = undefined;
                  return ensureRetry;
                }).pipe(Effect.andThen(Deferred.succeed(ended, undefined))),
              ),
              Effect.forkIn(deps.scope),
            ),
          ),
          Effect.as(Deferred.await(ended)),
        );
      }),
    ),
  );
  const fireRetry: Effect.Effect<void> = Effect.asVoid(tryNow);

  /**
   * The plan refused the computer, which is paused now: the one retry timer waits until the
   * relay's time. An answer that arrives after the state changed arms nothing.
   */
  const waiting = Effect.fn("connectPlan.waiting")(function* (retryAt: string | undefined) {
    if (!(yield* isPaused)) return;
    billingOn = true;
    const signal = pausedSignal;
    pausedSignal = Deferred.makeUnsafe<void>();
    yield* Deferred.succeed(signal, undefined);
    yield* retry.arm(planRetryDelay(retryAt, yield* Clock.currentTimeMillis), fireRetry);
  });

  /**
   * Every answer that carries the time replaces the "next check" timer; `null` means that
   * there is none. An answer of a relay that does not send the field changes nothing.
   */
  const nextCheckAt = (at: string | null | undefined): Effect.Effect<void> => {
    if (at === undefined) return Effect.void;
    const atMillis = at === null ? Number.NaN : Date.parse(at);
    if (!Number.isFinite(atMillis)) return nextCheck.cancel;
    return Effect.flatMap(Clock.currentTimeMillis, (now) =>
      nextCheck.arm(
        atMillis > now
          ? Duration.sum(Duration.millis(atMillis - now), NEXT_CHECK_SLACK)
          : PLAN_READ_RETRY,
        check("timer"),
      ),
    );
  };

  /** Reads the plan and does what the answer asks for. One read runs at a time. */
  const check = (reason: PlanCheckReason): Effect.Effect<void> =>
    reading.withPermits(1)(
      Effect.gen(function* () {
        if (reason === "connector" && !billingOn) return;
        if (reason === "notice" || reason === "connector" || reason === "client") {
          const now = yield* Clock.currentTimeMillis;
          if (now - lastEventReadMillis < Duration.toMillis(EVENT_READ_INTERVAL)) return;
          lastEventReadMillis = now;
        }
        const read = yield* Effect.result(deps.readPlan);
        if (Result.isFailure(read)) {
          // Fail open: the state stays, and only a relay that could not be asked is asked again.
          if (deps.isUnavailable(read.failure)) {
            yield* nextCheck.arm(PLAN_READ_RETRY, check("timer"));
          }
          return;
        }
        if (read.success === null) return;
        // Not interruptible: a client that goes away must not leave a pause without its timer.
        yield* Effect.uninterruptible(apply(read.success.answer, read.success.credential));
      }),
    );

  const apply = Effect.fn("connectPlan.applyPlan")(function* (
    answer: RelayEnvironmentPlanResponse,
    credential: string,
  ) {
    billingOn = answer.billing === "on";
    yield* nextCheckAt(answer.planNextCheckAt);
    const state = yield* deps.state;
    const ended =
      answer.billing === "on" && answer.remoteControl === "on" && answer.status === "expired";
    if (ended) {
      if (state === "paused") return yield* ensureRetry;
      if (yield* deps.pause(credential)) yield* waiting(undefined);
      return;
    }
    // The plan allows the computer, billing is off, or the relay holds the computer as off:
    // the answer to a request for the tunnel says which, and acts on it.
    if (state === "paused") return yield* Effect.asVoid(tryNow);
    if (answer.billing === "on" && answer.remoteControl === "off" && state === "on") {
      yield* deps.confirmOff;
    }
  });

  return {
    check,
    /**
     * What a client asks for: a paused computer asks for its tunnel now, any other reads its
     * plan. Returns an effect that ends when the request for the tunnel has ended.
     */
    checkNow: Effect.flatMap(isPaused, (paused) =>
      paused ? tryNow : Effect.as(check("client"), Effect.void),
    ),
    tryNow,
    waiting,
    nextCheckAt,
    recoveryGate: {
      beforeRecovery: Effect.flatMap(isPaused, (paused) =>
        paused ? Effect.void : check("connector"),
      ),
      paused: isPaused,
      awaitPaused: Effect.suspend(() => Deferred.await(pausedSignal)),
    } satisfies PlanRecoveryGate,
  };
};

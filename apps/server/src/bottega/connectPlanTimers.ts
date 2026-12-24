/**
 * [INPUT]: The clock, a scope for the timers, and what the link service gives: the generation of the link the computer holds, its remote control state, one read of its plan, one request for its tunnel, and the changes a plan answer asks for.
 * [OUTPUT]: makeConnectPlanTimers (the one "next check" timer, the plan read with its retry and its rate limit, what the computer knows about billing for its link, the one retry timer of a computer that waits for its plan, and "try now"), planRetryDelay, and planRecoveryCooldown with its PlanRecoveryGate (what a pause changes in the cool-down of the tunnel recovery).
 * [POS]: Bottega Connect plans on the computer: when the computer asks. The relay decides the times and this file keeps them: one timer of each kind, replaced by each answer. Every answer and every timer belongs to the link generation it was started for, and does nothing once that generation has moved. The computer never pauses because it could not ask. bottega/connectPlan.ts makes the requests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentRemoteControlState,
  RelayEnvironmentPlanResponse,
} from "@t3tools/contracts/bottega";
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
  let armed = 0;
  const stop = Effect.suspend(() => {
    const fiber = waiting;
    waiting = undefined;
    armed += 1;
    return fiber === undefined ? Effect.void : Fiber.interrupt(fiber);
  });
  // Not interruptible: a caller that goes away between the two steps must not lose the timer.
  const arm = (delay: Duration.Duration, fire: Effect.Effect<void>) =>
    Effect.uninterruptible(
      changing.withPermits(1)(
        Effect.andThen(
          stop,
          Effect.suspend(() => {
            const mine = armed;
            let fired = false;
            return Effect.sleep(delay).pipe(
              Effect.andThen(
                Effect.suspend(() => {
                  if (armed !== mine) return Effect.void;
                  // From here the timer is not armed: what it fires may arm it again.
                  fired = true;
                  waiting = undefined;
                  return fire;
                }),
              ),
              Effect.forkIn(scope),
              Effect.map((fiber) => {
                if (armed === mine && !fired) waiting = fiber;
              }),
            );
          }),
        ),
      ),
    );
  return { arm, cancel: changing.withPermits(1)(stop), isArmed: () => waiting !== undefined };
};

/**
 * Why the computer reads its plan. A notice, a report of the connector and a request of a
 * client share the rate limit, and ask nothing of a relay that is known to have no billing.
 */
export type PlanCheckReason =
  | "start"
  | "link"
  | "sync"
  | "timer"
  | "notice"
  | "connector"
  | "client";

/** What the relay answers to a plan read; "unsupported" is a relay without the endpoint. */
export type PlanReading = RelayEnvironmentPlanResponse | "unsupported";

/**
 * What a pause changes in the tunnel recovery that the connector asks for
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
 * The cool-down of the tunnel recovery, for a computer that its plan can pause. A paused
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
  /**
   * The link the computer holds now, or `null` without one. It moves on every link, unlink,
   * turn-off, pause and resume.
   */
  readonly generation: Effect.Effect<string | null>;
  readonly state: Effect.Effect<EnvironmentRemoteControlState>;
  /**
   * One read of the plan with the computer's own credential. It fails when the relay gave
   * no answer.
   */
  readonly readPlan: Effect.Effect<PlanReading, ReadError>;
  /** The relay could not be asked, so the same question is worth asking again. */
  readonly isUnavailable: (error: ReadError) => boolean;
  /**
   * The plan of the link in this generation has ended: the computer pauses. Returns the
   * generation of the paused computer, or `null` when nothing paused.
   */
  readonly pause: (generation: string) => Effect.Effect<string | null>;
  /** The relay holds the paused computer of this generation as off: it turns off here. */
  readonly turnOff: (generation: string) => Effect.Effect<void>;
  /** The relay holds a computer that is on as off: the state check confirms it. */
  readonly confirmOff: Effect.Effect<void>;
  /**
   * One request for the tunnel, under the lock of the tunnel recovery. It ends when the
   * relay answered, and says through `waiting` or `unavailable` when to ask again.
   */
  readonly recover: (generation: string) => Effect.Effect<void>;
}) => {
  const nextCheck = makeTimer(deps.scope);
  const retry = makeTimer(deps.scope);
  const reading = Semaphore.makeUnsafe(1);
  // The request for the tunnel that runs now, and the link generation it runs for.
  let attempt: { readonly generation: string; readonly ended: Deferred.Deferred<void> } | undefined;
  // The link generation the retry timer waits for.
  let retryFor: string | undefined;
  let lastEventReadMillis = Number.NEGATIVE_INFINITY;
  // What the relay said about billing, for the link it said it to. A new link, and a
  // computer that came back from a pause, do not know yet.
  let billing: { readonly generation: string; readonly on: boolean } | undefined;
  let pausedSignal = Deferred.makeUnsafe<void>();

  const isPaused = Effect.map(deps.state, (state) => state === "paused");
  const isCurrent = (generation: string) =>
    Effect.map(deps.generation, (current) => current === generation);
  /** Runs for the link it was started for, and does nothing once that link is gone. */
  const whenCurrent = (generation: string, effect: Effect.Effect<void>): Effect.Effect<void> =>
    Effect.flatMap(isCurrent(generation), (current) => (current ? effect : Effect.void));
  const billingIsOff = (generation: string) =>
    billing !== undefined && billing.generation === generation && !billing.on;

  /** The retry timer of this generation: arming it replaces the one that waits. */
  const armRetry = (generation: string, delay: Duration.Duration) =>
    Effect.suspend(() => {
      retryFor = generation;
      return retry.arm(delay, fireRetry(generation));
    });
  // A request and a timer of the link before a relink are not this link's.
  const hasNextRequest = (generation: string) =>
    attempt?.generation === generation || (retry.isArmed() && retryFor === generation);
  /** A paused computer always has a time to ask again, whatever ended its last attempt. */
  const ensureRetry = (generation: string): Effect.Effect<void> =>
    Effect.suspend(() =>
      hasNextRequest(generation)
        ? Effect.void
        : whenCurrent(
            generation,
            Effect.flatMap(isPaused, (paused) =>
              // A refusal that arrived while the state was read has armed the relay's own time.
              paused && !hasNextRequest(generation)
                ? armRetry(generation, RETRY_FALLBACK)
                : Effect.void,
            ),
          ),
    );

  /**
   * Asks for the tunnel now, in place of the retry timer. One request runs at a time for a
   * link generation: while one runs, this starts no other. A request of the link before a
   * relink is not joined: it changes nothing for this link and cannot arm this link's timer.
   * Returns an effect that ends when the request has ended.
   */
  const startAttempt = (generation: string): Effect.Effect<Effect.Effect<void>> =>
    // Not interruptible: a caller that goes away must not leave a request that never starts
    // and that every later call would wait for.
    Effect.uninterruptible(
      Effect.suspend(() => {
        if (attempt?.generation === generation) {
          return Effect.succeed(Deferred.await(attempt.ended));
        }
        const mine = { generation, ended: Deferred.makeUnsafe<void>() };
        const { ended } = mine;
        attempt = mine;
        return retry.cancel.pipe(
          Effect.andThen(
            deps.recover(generation).pipe(
              Effect.ensuring(
                Effect.suspend(() => {
                  if (attempt === mine) attempt = undefined;
                  return ensureRetry(generation);
                }).pipe(Effect.andThen(Deferred.succeed(ended, undefined))),
              ),
              Effect.forkIn(deps.scope),
            ),
          ),
          Effect.as(Deferred.await(ended)),
        );
      }),
    );
  const fireRetry = (generation: string): Effect.Effect<void> =>
    whenCurrent(generation, Effect.asVoid(startAttempt(generation)));

  /** "Try now" for a paused computer. Any other computer asks for nothing. */
  const tryNow: Effect.Effect<Effect.Effect<void>> = Effect.gen(function* () {
    const generation = yield* deps.generation;
    if (generation === null || !(yield* isPaused)) return Effect.void;
    return yield* startAttempt(generation);
  });

  /**
   * The plan refused the tunnel of the link in this generation: the one retry timer waits
   * until the relay's time. A refusal for a link that is gone arms nothing.
   */
  const waiting = Effect.fn("connectPlan.waiting")(function* (
    generation: string,
    retryAt: string | undefined,
  ) {
    if (!(yield* isCurrent(generation))) return;
    if (yield* isPaused) {
      const signal = pausedSignal;
      pausedSignal = Deferred.makeUnsafe<void>();
      yield* Deferred.succeed(signal, undefined);
    }
    yield* armRetry(generation, planRetryDelay(retryAt, yield* Clock.currentTimeMillis));
  });

  /** The relay could not be asked for the tunnel: the computer asks again after a minute. */
  const unavailable = (generation: string) =>
    whenCurrent(generation, armRetry(generation, PLAN_READ_RETRY));

  /**
   * The time of a plan answer replaces the "next check" timer, and an answer without a time
   * ends it.
   */
  const nextCheckAt = (generation: string, at: string | null): Effect.Effect<void> => {
    const atMillis = at === null ? Number.NaN : Date.parse(at);
    if (!Number.isFinite(atMillis)) return nextCheck.cancel;
    return Effect.flatMap(Clock.currentTimeMillis, (now) =>
      nextCheck.arm(
        atMillis > now
          ? Duration.sum(Duration.millis(atMillis - now), NEXT_CHECK_SLACK)
          : PLAN_READ_RETRY,
        whenCurrent(generation, check("timer")),
      ),
    );
  };

  /** Reads the plan and does what the answer asks for. One read runs at a time. */
  const check = (reason: PlanCheckReason): Effect.Effect<void> =>
    reading.withPermits(1)(
      Effect.gen(function* () {
        const generation = yield* deps.generation;
        if (generation === null) return;
        if (reason === "notice" || reason === "connector" || reason === "client") {
          // A relay that said "no billing" is not asked again for this link, except at the
          // time it named.
          if (billingIsOff(generation)) return;
          const now = yield* Clock.currentTimeMillis;
          if (now - lastEventReadMillis < Duration.toMillis(EVENT_READ_INTERVAL)) return;
          lastEventReadMillis = now;
        }
        const read = yield* Effect.result(deps.readPlan);
        if (Result.isFailure(read)) {
          // Fail open: the state stays, and only a relay that could not be asked is asked
          // again. Only a plan answer ends this retry.
          if (deps.isUnavailable(read.failure)) {
            yield* whenCurrent(
              generation,
              nextCheck.arm(PLAN_READ_RETRY, whenCurrent(generation, check("timer"))),
            );
          }
          return;
        }
        // Not interruptible: a client that goes away must not leave a pause without its timer.
        yield* Effect.uninterruptible(apply(generation, read.success));
      }),
    );

  const apply = Effect.fn("connectPlan.applyPlan")(function* (
    generation: string,
    answer: PlanReading,
  ) {
    // The answer is about the link it was asked for. Before anything else: an answer for a
    // link that is gone changes no state and no timer.
    if (!(yield* isCurrent(generation))) return;
    if (answer === "unsupported") {
      billing = { generation, on: false };
      return yield* nextCheck.cancel;
    }
    billing = { generation, on: answer.billing === "on" };
    yield* nextCheckAt(generation, answer.planNextCheckAt ?? null);
    const paused = yield* isPaused;
    if (answer.billing === "off") {
      // Without billing no plan refuses a computer: a paused one asks for its tunnel.
      return paused ? yield* Effect.asVoid(startAttempt(generation)) : undefined;
    }
    if (answer.remoteControl === "off") {
      if (paused) return yield* deps.turnOff(generation);
      return (yield* deps.state) === "on" ? yield* deps.confirmOff : undefined;
    }
    if (answer.status === "expired") {
      if (paused) return yield* ensureRetry(generation);
      const pausedGeneration = yield* deps.pause(generation);
      return pausedGeneration === null ? undefined : yield* waiting(pausedGeneration, undefined);
    }
    // The plan allows the computer.
    if (paused) yield* Effect.asVoid(startAttempt(generation));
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
    /** Ends when the request for the tunnel that runs now has ended. */
    awaitAttempt: Effect.suspend(() =>
      attempt === undefined ? Effect.void : Deferred.await(attempt.ended),
    ),
    /**
     * The relay answered a registration, a link or a recovery of this link generation with a
     * time to read the plan: a plan matters now, so "no billing" is no longer known.
     */
    planMatters: (generation: string) =>
      Effect.sync(() => {
        if (billingIsOff(generation)) billing = undefined;
      }),
    waiting,
    unavailable,
    recoveryGate: {
      beforeRecovery: Effect.flatMap(isPaused, (paused) =>
        paused ? Effect.void : check("connector"),
      ),
      paused: isPaused,
      awaitPaused: Effect.suspend(() => Deferred.await(pausedSignal)),
    } satisfies PlanRecoveryGate,
  };
};

/**
 * [INPUT]: makeConnectPlanTimers and planRecoveryCooldown on a test clock, with a remote control state, plan answers and tunnel requests the test decides.
 * [OUTPUT]: Tests for when a computer asks about its plan: each answer replaces the one timer of its kind, a timer or an answer after the state changed does nothing, the retry keeps to the relay's time within its floor and its cap, a read without an answer is asked again every minute and pauses nothing, the notices share one read per 10 seconds, and a paused computer skips the cool-down of the tunnel recovery.
 * [POS]: Proves the timing of Bottega Connect plans on the computer. connectPlan.lifecycle.testkit.ts covers the requests and the state through the link service.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentRemoteControlState,
  RelayEnvironmentPlanResponse,
} from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import {
  makeConnectPlanTimers,
  planRecoveryCooldown,
  planRetryDelay,
} from "./connectPlanTimers.ts";

/** A time on the test clock, which starts at 0. */
const at = (duration: Duration.Input) =>
  DateTime.formatIso(DateTime.makeUnsafe(Duration.toMillis(Duration.fromInputUnsafe(duration))));

const trial: RelayEnvironmentPlanResponse = {
  billing: "on",
  remoteControl: "on",
  status: "trial",
  expiredAt: null,
  nextCheckAt: null,
  planNextCheckAt: null,
};
const expired: RelayEnvironmentPlanResponse = { ...trial, status: "expired" };
const turnedOff: RelayEnvironmentPlanResponse = {
  billing: "on",
  remoteControl: "off",
  planNextCheckAt: null,
};
const billingOff: RelayEnvironmentPlanResponse = {
  billing: "off",
  nextCheckAt: null,
  planNextCheckAt: null,
};

type Read = RelayEnvironmentPlanResponse | "unavailable" | "rejected";

/**
 * The timers of a linked computer. `reads` are the relay's answers to the plan read, in
 * order; the last one repeats. The tunnel request does what `onRecover` says.
 */
const makeComputer = Effect.fnUntraced(function* (input: {
  readonly state: EnvironmentRemoteControlState;
  readonly reads?: ReadonlyArray<Read>;
  readonly onRecover?: (computer: {
    readonly timers: ReturnType<typeof makeConnectPlanTimers<Read>>;
    readonly setState: (state: EnvironmentRemoteControlState) => void;
  }) => Effect.Effect<void>;
}) {
  const reads = input.reads ?? [trial];
  const seen = { state: input.state, reads: 0, recoveries: 0, pauses: 0, offChecks: 0 };
  const setState = (state: EnvironmentRemoteControlState) => {
    seen.state = state;
  };
  const timers: ReturnType<typeof makeConnectPlanTimers<Read>> = makeConnectPlanTimers<Read>({
    scope: yield* Effect.scope,
    state: Effect.sync(() => seen.state),
    readPlan: Effect.suspend(() => {
      const answer = reads[Math.min(seen.reads, reads.length - 1)]!;
      seen.reads += 1;
      return typeof answer === "string"
        ? Effect.fail(answer)
        : Effect.succeed({ answer, credential: "credential" });
    }),
    isUnavailable: (error) => error === "unavailable",
    pause: () =>
      Effect.sync(() => {
        seen.pauses += 1;
        seen.state = "paused";
        return true;
      }),
    confirmOff: Effect.sync(() => {
      seen.offChecks += 1;
      seen.state = "off";
    }),
    recover: Effect.suspend(() => {
      seen.recoveries += 1;
      return input.onRecover?.({ timers, setState }) ?? Effect.void;
    }),
  });
  return { timers, seen, setState };
});

describe("planRetryDelay", () => {
  const minute = Duration.toMillis(Duration.minutes(1));
  it.each([
    { name: "no time", retryAt: undefined, now: 0, expected: "5 minutes" },
    { name: "a time that cannot be read", retryAt: "soon", now: 0, expected: "5 minutes" },
    { name: "the relay's time", retryAt: at("1 hour"), now: 0, expected: "1 hour" },
    {
      name: "a time closer than the floor",
      retryAt: at("3 seconds"),
      now: 0,
      expected: "10 seconds",
    },
    {
      name: "a time that has passed",
      retryAt: at("0 seconds"),
      now: minute,
      expected: "10 seconds",
    },
    { name: "a time past the cap", retryAt: at("48 hours"), now: 0, expected: "24 hours" },
  ] as const)("waits $expected for $name", ({ retryAt, now, expected }) => {
    expect(Duration.toMillis(planRetryDelay(retryAt, now))).toBe(
      Duration.toMillis(Duration.fromInputUnsafe(expected)),
    );
  });
});

describe("the timers of a computer's plan", () => {
  it.effect("each answer replaces the next-check timer, and an answer without a time ends it", () =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({ state: "on" });

      yield* timers.nextCheckAt(at("1 hour"));
      yield* timers.nextCheckAt(at("2 hours"));
      yield* TestClock.adjust("90 minutes");
      expect(seen.reads).toBe(0);
      // The computer asks a moment after the relay's time, and once.
      yield* TestClock.adjust("31 minutes");
      expect(seen.reads).toBe(1);

      // The read's own answer named no time, so nothing is armed. A relay that sends no
      // field changes nothing, and `null` takes a waiting timer away.
      yield* timers.nextCheckAt(at("5 hours"));
      yield* timers.nextCheckAt(undefined);
      yield* timers.nextCheckAt(null);
      yield* TestClock.adjust("24 hours");
      expect(seen.reads).toBe(1);
    }),
  );

  it.effect(
    "a read that gets no answer changes nothing and is asked again every minute; a rejection is not",
    () =>
      Effect.gen(function* () {
        const { timers, seen } = yield* makeComputer({
          state: "on",
          reads: ["unavailable", "unavailable", expired],
        });

        yield* timers.check("start");
        yield* TestClock.adjust("59 seconds");
        expect(seen).toMatchObject({ reads: 1, pauses: 0, state: "on" });
        yield* TestClock.adjust("1 second");
        expect(seen).toMatchObject({ reads: 2, pauses: 0, state: "on" });
        // The relay answers: only now the computer pauses.
        yield* TestClock.adjust("1 minute");
        expect(seen).toMatchObject({ reads: 3, pauses: 1, state: "paused" });

        const refused = yield* makeComputer({ state: "on", reads: ["rejected"] });
        yield* refused.timers.check("start");
        yield* TestClock.adjust("1 hour");
        expect(refused.seen).toMatchObject({ reads: 1, pauses: 0, state: "on" });
      }),
  );

  it.effect("a refusal arms one retry timer: no request before the relay's time, one at it", () =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({ state: "on", reads: [expired] });

      // The plan read pauses the computer, with no time from the relay: 5 minutes.
      yield* timers.check("start");
      expect(seen).toMatchObject({ pauses: 1, state: "paused", recoveries: 0 });
      // Two refusals follow. The second one's time is the only one that counts.
      yield* timers.waiting(at("30 minutes"));
      yield* timers.waiting(at("1 hour"));
      yield* TestClock.adjust("59 minutes");
      yield* TestClock.adjust("59 seconds");
      expect(seen.recoveries).toBe(0);
      yield* TestClock.adjust("1 second");
      expect(seen.recoveries).toBe(1);
    }),
  );

  it.effect(
    "a timer that fires, and an answer that arrives, after the state changed do nothing",
    () =>
      Effect.gen(function* () {
        const { timers, seen, setState } = yield* makeComputer({ state: "paused" });

        yield* timers.waiting(at("1 hour"));
        // The user turned remote control off, or a new link turned it on.
        setState("off");
        yield* TestClock.adjust("1 hour");
        expect(seen.recoveries).toBe(0);

        // A refusal that was on its way arrives now: it arms nothing.
        setState("on");
        yield* timers.waiting(at("2 hours"));
        yield* TestClock.adjust("24 hours");
        expect(seen.recoveries).toBe(0);
      }),
  );

  it.effect("try now asks at once in place of the timer, and joins a request that runs", () =>
    Effect.gen(function* () {
      const answered = yield* Deferred.make<void>();
      const { timers, seen } = yield* makeComputer({
        state: "paused",
        // The relay refuses again, with its usual interval.
        onRecover: ({ timers }) =>
          Deferred.await(answered).pipe(Effect.andThen(timers.waiting(at("2 days")))),
      });
      yield* timers.waiting(at("1 day"));

      const first = yield* timers.tryNow;
      const second = yield* timers.tryNow;
      yield* Deferred.succeed(answered, undefined);
      yield* first;
      yield* second;
      expect(seen.recoveries).toBe(1);

      // The timer that waited for one day is gone; the refusal's own time decides, within
      // the cap of 24 hours.
      yield* TestClock.adjust("23 hours");
      expect(seen.recoveries).toBe(1);
      yield* TestClock.adjust("1 hour");
      expect(seen.recoveries).toBe(2);
    }),
  );

  it.effect("a request that ends without a time is asked again after 5 minutes", () =>
    Effect.gen(function* () {
      // The request failed for a reason that is not the plan's, and named no time.
      const { timers, seen } = yield* makeComputer({ state: "paused" });

      yield* Effect.flatten(timers.tryNow);
      yield* TestClock.adjust("4 minutes");
      expect(seen.recoveries).toBe(1);
      yield* TestClock.adjust("1 minute");
      expect(seen.recoveries).toBe(2);
    }),
  );

  it.effect("a tunnel that came back ends the wait", () =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({
        state: "paused",
        onRecover: ({ setState }) => Effect.sync(() => setState("on")),
      });
      yield* timers.waiting(at("1 hour"));

      // A client saw the payment and asks now.
      yield* Effect.flatten(timers.checkNow);
      expect(seen).toMatchObject({ recoveries: 1, state: "on", reads: 0 });
      yield* TestClock.adjust("24 hours");
      expect(seen.recoveries).toBe(1);
    }),
  );

  it.effect(
    "the relay's notices, the connector and the clients share one read per 10 seconds",
    () =>
      Effect.gen(function* () {
        const { timers, seen } = yield* makeComputer({ state: "on" });

        // Before the relay said that billing is on, a report of the connector asks nothing.
        yield* timers.check("connector");
        expect(seen.reads).toBe(0);

        yield* timers.check("notice");
        yield* timers.check("notice");
        yield* timers.check("connector");
        yield* Effect.flatten(timers.checkNow);
        expect(seen.reads).toBe(1);
        yield* TestClock.adjust("10 seconds");
        yield* timers.check("connector");
        yield* timers.check("notice");
        expect(seen.reads).toBe(2);
        // The start and the timer are not counted.
        yield* timers.check("start");
        expect(seen.reads).toBe(3);
      }),
  );

  it.effect.each([
    { name: "billing is off", state: "on", answer: billingOff, expected: { state: "on" } },
    { name: "the plan allows it", state: "on", answer: trial, expected: { state: "on" } },
    {
      name: "the relay holds the computer as off",
      state: "on",
      answer: turnedOff,
      expected: { state: "off", offChecks: 1 },
    },
    {
      name: "a computer that is off reads that the relay holds it as off",
      state: "off",
      answer: turnedOff,
      expected: { state: "off", offChecks: 0 },
    },
    {
      name: "a paused computer reads a plan that allows it",
      state: "paused",
      answer: trial,
      expected: { state: "paused", recoveries: 1 },
    },
    {
      name: "a paused computer reads that billing is off",
      state: "paused",
      answer: billingOff,
      expected: { state: "paused", recoveries: 1 },
    },
    {
      name: "a paused computer reads that the plan is still ended",
      state: "paused",
      answer: expired,
      expected: { state: "paused", recoveries: 0 },
    },
  ] as const)("the plan read, when $name", ({ state, answer, expected }) =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({ state, reads: [answer] });
      yield* timers.check("start");
      // A request for the tunnel that the answer started runs beside the read.
      yield* TestClock.adjust("1 second");
      expect(seen).toMatchObject({ pauses: 0, recoveries: 0, offChecks: 0, ...expected });
    }),
  );
});

describe("the cool-down of the tunnel recovery", () => {
  it.effect("a computer that is not paused keeps the cool-down, which ends when it pauses", () =>
    Effect.gen(function* () {
      const { timers, seen, setState } = yield* makeComputer({ state: "on" });
      let recorded = 0;
      const gated = planRecoveryCooldown(timers.recoveryGate, {
        waitForCooldown: Effect.sleep("30 minutes"),
        recordRecovery: Effect.sync(() => {
          recorded += 1;
        }),
      });

      const waited = yield* gated.waitForCooldown.pipe(Effect.forkChild);
      yield* TestClock.adjust("29 minutes");
      expect(waited.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust("1 minute");
      yield* Fiber.join(waited);
      yield* gated.recordRecovery;
      expect(recorded).toBe(1);

      // The plan ends while the next request waits for its cool-down.
      const cut = yield* gated.waitForCooldown.pipe(Effect.forkChild);
      yield* TestClock.adjust("1 minute");
      setState("paused");
      yield* timers.waiting(at("1 day"));
      yield* Fiber.join(cut);

      // A paused computer waits for no cool-down, and its attempt is not counted.
      yield* gated.waitForCooldown;
      yield* gated.recordRecovery;
      expect(recorded).toBe(1);
      expect(seen.reads).toBe(0);
    }),
  );
});

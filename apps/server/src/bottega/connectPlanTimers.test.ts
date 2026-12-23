/**
 * [INPUT]: makeConnectPlanTimers and planRecoveryCooldown on a test clock, with a link generation, a remote control state, plan answers and tunnel requests the test decides.
 * [OUTPUT]: Tests for when a computer asks about its plan: each plan answer replaces the one "next check" timer, a read without an answer is asked again every minute and pauses nothing, an answer, a timer or a request of a link generation that has moved changes nothing and a replacement link keeps its own retry, the retry keeps to the relay's time within its floor and its cap, a relay that could not be asked for the tunnel is asked again after a minute, what the computer knows about billing decides which events read the plan, and a paused computer skips the cool-down of the tunnel recovery.
 * [POS]: Proves the timing of Bottega Connect plans on the computer. connectPlan.lifecycle.testkit.ts covers the requests and the state through the link service.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentRemoteControlState,
  RelayEnvironmentPlanResponse,
} from "@t3tools/contracts/bottega";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import {
  makeConnectPlanTimers,
  type PlanReading,
  planRecoveryCooldown,
  planRetryDelay,
} from "./connectPlanTimers.ts";

/** A time on the test clock, which starts at 0. */
const at = (duration: Duration.Input) =>
  DateTime.formatIso(DateTime.makeUnsafe(Duration.toMillis(Duration.fromInputUnsafe(duration))));

const trial = (planNextCheckAt: string | null = null): RelayEnvironmentPlanResponse => ({
  billing: "on",
  remoteControl: "on",
  status: "trial",
  expiredAt: null,
  nextCheckAt: planNextCheckAt,
  planNextCheckAt,
});
const expired: RelayEnvironmentPlanResponse = {
  billing: "on",
  remoteControl: "on",
  status: "expired",
  expiredAt: null,
  nextCheckAt: null,
  planNextCheckAt: null,
};
const turnedOff: RelayEnvironmentPlanResponse = {
  billing: "on",
  remoteControl: "off",
  planNextCheckAt: null,
};
const billingOff = (planNextCheckAt: string | null = null): RelayEnvironmentPlanResponse => ({
  billing: "off",
  nextCheckAt: planNextCheckAt,
  planNextCheckAt,
});

type Read = PlanReading | "unavailable" | "rejected";
type Timers = ReturnType<typeof makeConnectPlanTimers<Read>>;

/**
 * The timers of a linked computer. `reads` are the relay's answers to the plan read, in
 * order; the last one repeats. A pause, a turn-off and a new link move the generation.
 */
const makeComputer = Effect.fnUntraced(function* (input: {
  readonly state: EnvironmentRemoteControlState;
  readonly reads?: ReadonlyArray<Read>;
  /** Runs while a plan read is on its way to the relay. */
  readonly whileReading?: (computer: { readonly relink: () => void }) => Effect.Effect<void>;
  readonly onRecover?: (computer: {
    readonly timers: Timers;
    readonly generation: string;
    readonly setState: (state: EnvironmentRemoteControlState) => void;
  }) => Effect.Effect<void>;
}) {
  const reads = input.reads ?? [trial()];
  let moves = 0;
  const seen = {
    state: input.state,
    generation: "0:credential",
    reads: 0,
    recoveries: 0,
    pauses: 0,
    turnOffs: 0,
    offChecks: 0,
  };
  const move = (credential = "credential") => {
    moves += 1;
    seen.generation = `${moves}:${credential}`;
  };
  const setState = (state: EnvironmentRemoteControlState) => {
    seen.state = state;
  };
  /** A new link: another credential, with remote control on. */
  const relink = () => {
    move("newer-credential");
    seen.state = "on";
  };
  const timers: Timers = makeConnectPlanTimers<Read>({
    scope: yield* Effect.scope,
    generation: Effect.sync(() => seen.generation),
    state: Effect.sync(() => seen.state),
    readPlan: Effect.suspend(() => {
      const answer = reads[Math.min(seen.reads, reads.length - 1)]!;
      seen.reads += 1;
      return (input.whileReading?.({ relink }) ?? Effect.void).pipe(
        Effect.andThen(
          answer === "unavailable" || answer === "rejected"
            ? Effect.fail(answer)
            : Effect.succeed(answer),
        ),
      );
    }),
    isUnavailable: (error) => error === "unavailable",
    pause: () =>
      Effect.sync(() => {
        seen.pauses += 1;
        seen.state = "paused";
        move();
        return seen.generation;
      }),
    turnOff: () =>
      Effect.sync(() => {
        seen.turnOffs += 1;
        seen.state = "off";
        move();
      }),
    confirmOff: Effect.sync(() => {
      seen.offChecks += 1;
      seen.state = "off";
      move();
    }),
    recover: (generation) =>
      Effect.suspend(() => {
        seen.recoveries += 1;
        return input.onRecover?.({ timers, generation, setState }) ?? Effect.void;
      }),
  });
  return { timers, seen, setState, relink, move };
});

describe("planRetryDelay", () => {
  const minute = Duration.toMillis(Duration.minutes(1));
  it.each([
    { name: "no time", retryAt: undefined, now: 0, expected: "5 minutes" },
    { name: "a time that cannot be read", retryAt: "soon", now: 0, expected: "5 minutes" },
    { name: "the relay's time", retryAt: at("1 hour"), now: 0, expected: "1 hour" },
    { name: "a time under the floor", retryAt: at("3 seconds"), now: 0, expected: "10 seconds" },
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
  it.effect("each plan answer replaces the next-check timer, and one without a time ends it", () =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({
        state: "on",
        reads: [trial(at("1 hour")), trial(at("3 hours")), trial(null)],
      });

      yield* timers.check("start");
      yield* TestClock.adjust("1 hour");
      expect(seen.reads).toBe(1);
      // The computer asks a moment after the relay's time, and once.
      yield* TestClock.adjust("2 seconds");
      expect(seen.reads).toBe(2);
      // That answer named a later time, and the answer at that time names none.
      yield* TestClock.adjust("2 hours");
      expect(seen.reads).toBe(3);
      yield* TestClock.adjust("24 hours");
      expect(seen.reads).toBe(3);
    }),
  );

  it.effect(
    "a read that gets no answer changes nothing and is asked again every minute until a plan answers; a rejection is not",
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

  // regression: an answer for the link before a relink paused the new link's computer,
  // recorded the old relay's billing for it and replaced its timer.
  it.effect.each([
    { name: "an ended plan", answer: expired },
    { name: "a relay without billing", answer: billingOff(at("1 hour")) },
    { name: "a relay without the endpoint", answer: "unsupported" },
  ] as const)(
    "a plan answer for a link that was replaced meanwhile changes nothing: $name",
    (row) =>
      Effect.gen(function* () {
        let relinked = false;
        const { timers, seen } = yield* makeComputer({
          state: "on",
          reads: [row.answer, trial()],
          // The user links again while the first read is on its way.
          whileReading: ({ relink }) =>
            Effect.sync(() => {
              if (!relinked) relink();
              relinked = true;
            }),
        });

        yield* timers.check("start");
        expect(seen).toMatchObject({ pauses: 0, state: "on", reads: 1 });
        // Nothing is known about billing for the new link, so its connector's report reads.
        yield* timers.check("connector");
        expect(seen.reads).toBe(2);
        // And the old answer's time armed no timer.
        yield* TestClock.adjust("2 hours");
        expect(seen.reads).toBe(2);
      }),
  );

  it.effect("a refusal arms one retry timer: no request before the relay's time, one at it", () =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({ state: "on", reads: [expired] });

      // The plan read pauses the computer, with no time from the relay: 5 minutes.
      yield* timers.check("start");
      expect(seen).toMatchObject({ pauses: 1, state: "paused", recoveries: 0 });
      // Two refusals follow. The second one's time is the only one that counts.
      yield* timers.waiting(seen.generation, at("30 minutes"));
      yield* timers.waiting(seen.generation, at("1 hour"));
      yield* TestClock.adjust("59 minutes");
      yield* TestClock.adjust("59 seconds");
      expect(seen.recoveries).toBe(0);
      yield* TestClock.adjust("1 second");
      expect(seen.recoveries).toBe(1);
    }),
  );

  it.effect("a timer and a refusal of a link generation that has moved do nothing", () =>
    Effect.gen(function* () {
      const { timers, seen, setState, move } = yield* makeComputer({ state: "paused" });
      const paused = seen.generation;

      yield* timers.waiting(paused, at("1 hour"));
      // The user turned remote control off.
      setState("off");
      move();
      yield* TestClock.adjust("1 hour");
      expect(seen.recoveries).toBe(0);

      // The computer is paused again, for another reason. A refusal that was on its way for
      // the first pause arrives now: it arms nothing for this one.
      setState("paused");
      yield* timers.waiting(paused, at("2 hours"));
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
        onRecover: ({ timers, generation }) =>
          Deferred.await(answered).pipe(Effect.andThen(timers.waiting(generation, at("2 days")))),
      });
      yield* timers.waiting(seen.generation, at("1 day"));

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

  // regression: the retry of a replacement link joined the request of the link before it,
  // which could not arm the new link's timer again: the new link never asked again.
  it.effect("a link that replaces one whose request is on its way keeps its own retry", () =>
    Effect.gen(function* () {
      const answered = yield* Deferred.make<void>();
      let first = true;
      const { timers, seen, relink, setState } = yield* makeComputer({
        state: "paused",
        // The first link's request gets no answer for a long time; the later ones end at once.
        onRecover: () =>
          Effect.suspend(() => {
            const waits = first;
            first = false;
            return waits ? Deferred.await(answered) : Effect.void;
          }),
      });
      const firstRequest = yield* timers.tryNow;

      // The user links again, and the plan refuses the new link's tunnel.
      relink();
      setState("paused");
      yield* timers.waiting(seen.generation, at("1 hour"));
      yield* TestClock.adjust("1 hour");
      // The new link asks at its time, though the first link's request has not ended.
      expect(seen.recoveries).toBe(2);

      // The first link's request ends at last. It leaves the new link's timer alone: the
      // new link asks again after the 5 minutes of a request that ended without a time.
      yield* Deferred.succeed(answered, undefined);
      yield* firstRequest;
      yield* TestClock.adjust("5 minutes");
      expect(seen.recoveries).toBe(3);
      // And it goes on asking: 25 hours after the relink it has not gone silent.
      yield* TestClock.adjust("24 hours");
      expect(seen.recoveries).toBeGreaterThan(3);
    }),
  );

  // regression: a relay that could not be asked kept the request, and "try now", waiting.
  it.effect(
    "a relay that could not be asked for the tunnel is asked again after a minute, and try now asks at once",
    () =>
      Effect.gen(function* () {
        const { timers, seen } = yield* makeComputer({
          state: "paused",
          onRecover: ({ timers, generation }) => timers.unavailable(generation),
        });

        yield* Effect.flatten(timers.tryNow);
        expect(seen.recoveries).toBe(1);
        yield* TestClock.adjust("59 seconds");
        expect(seen.recoveries).toBe(1);
        yield* TestClock.adjust("1 second");
        expect(seen.recoveries).toBe(2);

        // The next minute has begun. A client asks now and does not wait for it.
        yield* TestClock.adjust("20 seconds");
        yield* Effect.flatten(timers.tryNow);
        expect(seen.recoveries).toBe(3);
      }),
  );

  it.effect("a request that ends without a time is asked again after 5 minutes", () =>
    Effect.gen(function* () {
      // The relay rejected the request for a reason that is not the plan's.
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
      const { timers, seen, move } = yield* makeComputer({
        state: "paused",
        onRecover: ({ setState }) =>
          Effect.sync(() => {
            setState("on");
            move();
          }),
      });
      yield* timers.waiting(seen.generation, at("1 hour"));

      // A client saw the payment and asks now.
      yield* Effect.flatten(timers.checkNow);
      expect(seen).toMatchObject({ recoveries: 1, state: "on", reads: 0 });
      yield* TestClock.adjust("24 hours");
      expect(seen.recoveries).toBe(1);
    }),
  );

  // regression: one flag stood for "unknown" and for "off": a computer that never read its
  // plan ignored its connector, and a relay that had said "no billing" was asked on.
  it.effect.each([
    { name: "billing on", first: trial(), readsOnEvent: true },
    { name: "no billing", first: billingOff(), readsOnEvent: false },
    { name: "no plan endpoint", first: "unsupported", readsOnEvent: false },
  ] as const)(
    "once the relay said $name, its notices, the connector and the clients ask by it",
    (row) =>
      Effect.gen(function* () {
        const { timers, seen, relink } = yield* makeComputer({
          state: "on",
          reads: [row.first, trial()],
        });
        const event = row.readsOnEvent ? 1 : 0;

        // Nothing is known yet for this link: a report of the connector reads the plan.
        yield* timers.check("connector");
        expect(seen.reads).toBe(1);

        yield* TestClock.adjust("10 seconds");
        yield* timers.check("connector");
        yield* Effect.flatten(timers.checkNow);
        expect(seen.reads).toBe(1 + event);
        yield* TestClock.adjust("10 seconds");
        yield* timers.check("notice");
        expect(seen.reads).toBe(1 + 2 * event);

        // The relay answers a registration with a time to read the plan: a plan matters now.
        yield* timers.planMatters(seen.generation);
        yield* TestClock.adjust("10 seconds");
        yield* timers.check("notice");
        expect(seen.reads).toBe(2 + 2 * event);

        // A new link knows nothing either.
        relink();
        yield* TestClock.adjust("10 seconds");
        yield* timers.check("connector");
        expect(seen.reads).toBe(3 + 2 * event);
      }),
  );

  it.effect("a time that the relay named for another link generation resets nothing", () =>
    Effect.gen(function* () {
      const { timers, seen, relink } = yield* makeComputer({
        state: "on",
        reads: [billingOff()],
      });
      const before = seen.generation;
      relink();
      yield* timers.check("start");
      expect(seen.reads).toBe(1);

      // The answer to a registration of the link before the relink arrives now.
      yield* timers.planMatters(before);
      yield* timers.check("notice");
      expect(seen.reads).toBe(1);
    }),
  );

  it.effect("a relay without billing is asked again at the time it named", () =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({
        state: "on",
        reads: [billingOff(at("1 hour")), trial()],
      });
      yield* timers.check("start");
      yield* TestClock.adjust("1 hour");
      yield* TestClock.adjust("2 seconds");
      expect(seen.reads).toBe(2);
    }),
  );

  it.effect(
    "the relay's notices, the connector and the clients share one read per 10 seconds",
    () =>
      Effect.gen(function* () {
        const { timers, seen } = yield* makeComputer({ state: "on" });

        yield* timers.check("notice");
        yield* timers.check("notice");
        yield* timers.check("connector");
        yield* Effect.flatten(timers.checkNow);
        expect(seen.reads).toBe(1);
        yield* TestClock.adjust("10 seconds");
        yield* timers.check("connector");
        yield* timers.check("notice");
        expect(seen.reads).toBe(2);
        // The start, a new link and a sync are not counted.
        yield* timers.check("start");
        yield* timers.check("link");
        yield* timers.check("sync");
        expect(seen.reads).toBe(5);
      }),
  );

  it.effect.each([
    { name: "billing is off", state: "on", answer: billingOff(), expected: { state: "on" } },
    { name: "the plan allows it", state: "on", answer: trial(), expected: { state: "on" } },
    {
      name: "the relay holds a computer that is on as off",
      state: "on",
      answer: turnedOff,
      expected: { state: "off", offChecks: 1 },
    },
    {
      name: "a computer that is off reads that the relay holds it as off",
      state: "off",
      answer: turnedOff,
      expected: { state: "off" },
    },
    {
      // The answer itself turns it off: no request for a tunnel is made for it.
      name: "the relay holds a paused computer as off",
      state: "paused",
      answer: turnedOff,
      expected: { state: "off", turnOffs: 1 },
    },
    {
      name: "a paused computer reads a plan that allows it",
      state: "paused",
      answer: trial(),
      expected: { state: "paused", recoveries: 1 },
    },
    {
      name: "a paused computer reads that billing is off",
      state: "paused",
      answer: billingOff(),
      expected: { state: "paused", recoveries: 1 },
    },
    {
      name: "a paused computer reads that the plan is still ended",
      state: "paused",
      answer: expired,
      expected: { state: "paused" },
    },
  ] as const)("the plan read, when $name", ({ state, answer, expected }) =>
    Effect.gen(function* () {
      const { timers, seen } = yield* makeComputer({ state, reads: [answer] });
      yield* timers.check("start");
      // A request for the tunnel that the answer started runs beside the read.
      yield* TestClock.adjust("1 second");
      expect(seen).toMatchObject({
        pauses: 0,
        recoveries: 0,
        offChecks: 0,
        turnOffs: 0,
        ...expected,
      });
    }),
  );
});

describe("the cool-down of the tunnel recovery", () => {
  it.effect("a computer that is not paused keeps the cool-down, which ends when it pauses", () =>
    Effect.gen(function* () {
      const { timers, seen, setState } = yield* makeComputer({
        state: "on",
        reads: [billingOff()],
      });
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
      yield* timers.waiting(seen.generation, at("1 day"));
      yield* Fiber.join(cut);

      // A paused computer waits for no cool-down, and its attempt is not counted.
      yield* gated.waitForCooldown;
      yield* gated.recordRecovery;
      expect(recorded).toBe(1);
    }),
  );
});

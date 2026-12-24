/**
 * [INPUT]: createRemoteControlSwitch with ports the test controls: a relay that answers the link and the cancel as told, an account listing, and a clock on fake timers.
 * [OUTPUT]: Checks how a switch reaches its outcome: one completion condition, an absolute deadline that also holds while the link runs, a withdrawal that is asked again until the relay answered, and a row that is freed when nothing establishes the outcome.
 * [POS]: Unit tests for remoteControlSwitch.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RelayRemoteControlSwapId } from "@t3tools/contracts/bottega";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  createRemoteControlSwitch,
  type PendingRemoteControlSwitch,
  type RemoteControlSwitchEnd,
  type RemoteControlSwitchPorts,
} from "./remoteControlSwitch";

const HERE = EnvironmentId.make("here");
const OFFICE = EnvironmentId.make("office");
const SWAP_ID = "rcs_0123456789abcdef0123" as RelayRemoteControlSwapId;
const input = { target: { environmentId: HERE }, replacedEnvironmentId: OFFICE };

type LinkAnswer = Awaited<ReturnType<RemoteControlSwitchPorts["link"]>>;
type WithdrawAnswer = Awaited<ReturnType<RemoteControlSwitchPorts["withdraw"]>>;

const timedOut = { kind: "timed-out" } as const;
const told = (end: RemoteControlSwitchEnd) => ({ end, quiet: false });
const quietly = (end: RemoteControlSwitchEnd) => ({ end, quiet: true });

/** The relay, the account's listing and the row, as one switch sees them. */
function world(options: {
  /** Whether the relay records the swap before the link ends. */
  readonly prepares?: boolean;
  /** The link's answer. With "later" the test ends the link itself, with `linkEnds`. */
  readonly link?: LinkAnswer | "later";
  /** The answers of the links after the first one, in order. */
  readonly nextLinks?: ReadonlyArray<LinkAnswer>;
  /** The relay's answers to the cancel, in order; the last one repeats. */
  readonly withdraw?: ReadonlyArray<WithdrawAnswer>;
}) {
  let shown: PendingRemoteControlSwitch | null = null;
  let listener: (() => void) | null = null;
  const linked = Promise.withResolvers<LinkAnswer>();
  if (options.link !== "later") linked.resolve(options.link ?? { outcome: "linked" });
  const answers = [...(options.withdraw ?? ["withdrawn" as const])];
  const state = {
    /** The install prompt and the link are done. */
    linkEnds: () => linked.resolve({ outcome: "linked" }),
    /** What the listing says about this computer; null while it cannot be read. */
    listed: false as boolean | null,
    refreshes: 0,
    links: 0,
    withdrawals: [] as Array<unknown>,
    ends: [] as Array<{ readonly end: RemoteControlSwitchEnd; readonly quiet: boolean }>,
    /** The switch that keeps the row busy. */
    shown: () => shown,
    /** The listing changed without a request of this client. */
    listingChanged: () => listener?.(),
    relayAnswers: (answer: WithdrawAnswer) => answers.splice(0, answers.length, answer),
  };
  const driver = createRemoteControlSwitch({
    // The fake timers' clock, which only the test moves.
    now: () => vi.getMockedSystemTime()!.getTime(),
    show: (next) => {
      shown = next;
    },
    link: async ({ onPrepared }) => {
      const next = state.links > 0 ? options.nextLinks?.[state.links - 1] : undefined;
      state.links += 1;
      // The same two computers get the same swap again while it is pending.
      if (options.prepares !== false) onPrepared(SWAP_ID);
      return next ?? linked.promise;
    },
    withdraw: async (request) => {
      state.withdrawals.push(request);
      return answers.length > 1 ? answers.shift()! : answers[0]!;
    },
    refreshListing: () => {
      state.refreshes += 1;
    },
    listedWithTunnel: () => state.listed,
    subscribeListing: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
    ended: (_pending, end, { quiet }) => state.ends.push({ end, quiet }),
  });
  return { state, start: () => driver.start(input) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("ends as switched only when the account lists this computer with its tunnel", async () => {
  const { state, start } = world({});
  const started = start();
  await vi.advanceTimersByTimeAsync(0);
  expect(await started).toBe("started");
  expect(state.shown()).toMatchObject({ requestId: SWAP_ID, phase: "waiting" });

  // Each look reloads the listing and nothing else, and nothing is decided meanwhile.
  await vi.advanceTimersByTimeAsync(9_000);
  expect(state.refreshes).toBe(4);
  expect(state.ends).toEqual([]);

  // A listing that could not be read decides nothing either.
  state.listed = null;
  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.ends).toEqual([]);

  // The listing changes on its own: the switch ends at once, without another request.
  state.listed = true;
  state.listingChanged();
  await vi.advanceTimersByTimeAsync(0);
  expect(state.ends).toEqual([told({ kind: "switched" })]);
  expect(state.shown()).toBeNull();
  expect(state.withdrawals).toEqual([]);

  // Nothing looks again after the end.
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state.refreshes).toBe(5);
});

it("counts the deadline from the moment the relay recorded the swap", async () => {
  // The install prompt and the link take a minute and a half of the two minutes.
  const { state, start } = world({ link: "later" });
  void start();
  await vi.advanceTimersByTimeAsync(90_000);
  state.linkEnds();
  await vi.advanceTimersByTimeAsync(0);
  expect(state.shown()?.phase).toBe("waiting");

  await vi.advanceTimersByTimeAsync(27_000);
  expect(state.withdrawals).toEqual([]);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.withdrawals).toEqual([{ environmentId: HERE, requestId: SWAP_ID }]);
  expect(state.ends).toEqual([told({ kind: "withdrawn", giveUp: timedOut })]);
  expect(state.shown()).toBeNull();
});

it("withdraws at the deadline while the link request is still running, and ignores its late answer", async () => {
  const { state, start } = world({ link: "later" });
  const started = start();
  await vi.advanceTimersByTimeAsync(117_000);
  expect(state.shown()?.phase).toBe("linking");
  expect(state.withdrawals).toEqual([]);

  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.withdrawals).toEqual([{ environmentId: HERE, requestId: SWAP_ID }]);
  expect(state.ends).toEqual([told({ kind: "withdrawn", giveUp: timedOut })]);
  expect(state.shown()).toBeNull();

  // The link answers six seconds later. Nothing waits for a confirmation any more.
  await vi.advanceTimersByTimeAsync(6_000);
  state.linkEnds();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await started).toBe("ended");
  expect(state.shown()).toBeNull();
  expect(state.ends).toHaveLength(1);
});

it("keeps a withdrawal that the relay did not answer, and asks again", async () => {
  const { state, start } = world({ withdraw: ["unanswered", "unanswered", "withdrawn"] });
  void start();
  await vi.advanceTimersByTimeAsync(120_000);
  // The token could not be read, or the request failed: the swap may still be live.
  expect(state.withdrawals).toHaveLength(1);
  expect(state.shown()).toMatchObject({ requestId: SWAP_ID, phase: "withdrawing" });
  expect(state.ends).toEqual([]);

  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.withdrawals).toHaveLength(2);
  expect(state.ends).toEqual([]);

  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.withdrawals).toHaveLength(3);
  expect(state.ends).toEqual([told({ kind: "withdrawn", giveUp: timedOut })]);
  expect(state.shown()).toBeNull();
});

it("a listing that shows this computer with its tunnel is a success, whatever the cancel answered", async () => {
  const { state, start } = world({ withdraw: ["unanswered"] });
  void start();
  await vi.advanceTimersByTimeAsync(123_000);
  expect(state.shown()?.phase).toBe("withdrawing");

  // The computer confirmed just before the deadline, and the cancel requests keep failing.
  state.listed = true;
  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.ends).toEqual([told({ kind: "switched" })]);
  expect(state.shown()).toBeNull();
});

it.each([
  { name: "the computer confirmed after all", listed: true, end: { kind: "switched" } },
  { name: "the relay had ended the swap", listed: false, end: { kind: "ended" } },
] as const)(
  "a swap that the relay no longer holds ends as the listing says: $name",
  async ({ listed, end }) => {
    const { state, start } = world({ withdraw: ["not-pending"] });
    void start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(state.shown()?.phase).toBe("settling");
    expect(state.ends).toEqual([]);

    // The listing is being read: nothing is decided on the reading from before the answer.
    state.listed = null;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(state.ends).toEqual([]);

    state.listed = listed;
    state.listingChanged();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.ends).toEqual([told(end)]);
    expect(state.withdrawals).toHaveLength(1);
  },
);

it.each([
  {
    name: "the relay answers the cancel later",
    withdraw: "unanswered",
    later: (state: ReturnType<typeof world>["state"]) => state.relayAnswers("withdrawn"),
    end: { kind: "withdrawn", giveUp: timedOut },
  },
  {
    name: "the listing can be read again and shows the computer on",
    withdraw: "not-pending",
    later: (state: ReturnType<typeof world>["state"]) => {
      state.listed = true;
    },
    end: { kind: "switched" },
  },
  {
    name: "the listing can be read again and shows the computer off",
    withdraw: "not-pending",
    later: (state: ReturnType<typeof world>["state"]) => {
      state.listed = false;
    },
    end: { kind: "ended" },
  },
] as const)(
  "frees the row a minute after the deadline when nothing establishes the outcome, and keeps watching: $name",
  async ({ withdraw, later, end }) => {
    const { state, start } = world({ withdraw: [withdraw] });
    // The listing cannot be read, and the relay does not say what became of the swap.
    state.listed = null;
    void start();
    await vi.advanceTimersByTimeAsync(177_000);
    expect(state.shown()).not.toBeNull();
    expect(state.ends).toEqual([]);

    // Three minutes after the start the row is free, and the user is told once.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(state.shown()).toBeNull();
    expect(state.ends).toEqual([told({ kind: "unconfirmed" })]);

    // The switch is still watched, less often, and without keeping the row.
    const asked = state.withdrawals.length + state.refreshes;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.shown()).toBeNull();
    expect(state.withdrawals.length + state.refreshes).toBeGreaterThan(asked);
    expect(state.withdrawals.length + state.refreshes).toBeLessThan(asked + 10);

    // When the outcome is known, the readings follow it and nobody is told a second time.
    later(state);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(state.ends).toEqual([told({ kind: "unconfirmed" }), quietly(end)]);

    // Nothing looks again after that.
    const after = state.withdrawals.length + state.refreshes;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.withdrawals.length + state.refreshes).toBe(after);
  },
);

it("another switch can start once the row is free, and the relay's own window ends the watch", async () => {
  const { state, start } = world({ withdraw: ["unanswered"] });
  state.listed = null;
  void start();
  await vi.advanceTimersByTimeAsync(180_000);
  expect(state.shown()).toBeNull();

  // The relay ends an unconfirmed swap after fifteen minutes whether it was heard or not.
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(state.ends).toEqual([told({ kind: "unconfirmed" }), quietly({ kind: "ended" })]);

  state.relayAnswers("withdrawn");
  state.listed = false;
  expect(await start()).toBe("started");
  expect(state.shown()).toMatchObject({ requestId: SWAP_ID, phase: "waiting" });
});

it("a retry with the same two computers takes the swap over from an attempt that left the row", async () => {
  const { state, start } = world({ withdraw: ["unanswered"], nextLinks: [{ outcome: "linked" }] });
  // Bottega Connect cannot be reached: the first attempt leaves the row without an outcome,
  // and goes on asking the relay to cancel its swap.
  state.listed = null;
  void start();
  await vi.advanceTimersByTimeAsync(240_000);
  expect(state.ends).toEqual([told({ kind: "unconfirmed" })]);
  const cancelsOfTheFirstAttempt = state.withdrawals.length;
  expect(cancelsOfTheFirstAttempt).toBeGreaterThan(20);

  // The user tries again. The swap is still pending, so the relay answers the same id, and
  // the new attempt links with it.
  expect(await start()).toBe("started");
  expect(state.shown()).toMatchObject({ requestId: SWAP_ID, phase: "waiting" });

  // The first attempt must not cancel the swap that the retry is waiting on.
  await vi.advanceTimersByTimeAsync(90_000);
  expect(state.withdrawals).toHaveLength(cancelsOfTheFirstAttempt);
  expect(state.shown()).toMatchObject({ requestId: SWAP_ID, phase: "waiting" });

  // The computer confirms, and the retry ends as any switch does. The first attempt says
  // nothing more.
  state.listed = true;
  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.ends).toEqual([told({ kind: "unconfirmed" }), told({ kind: "switched" })]);
  expect(state.shown()).toBeNull();
  await vi.advanceTimersByTimeAsync(20 * 60_000);
  expect(state.withdrawals).toHaveLength(cancelsOfTheFirstAttempt);
  expect(state.ends).toHaveLength(2);
});

it("withdraws a swap whose link failed, and keeps it until the relay answered", async () => {
  const cause = new Error("the computer refused its configuration");
  const { state, start } = world({
    link: { outcome: "failed", cause },
    withdraw: ["unanswered", "withdrawn"],
  });
  void start();
  await vi.advanceTimersByTimeAsync(0);
  // The first cancel got no answer. The row stays busy: the other computer may still go off.
  expect(state.withdrawals).toHaveLength(1);
  expect(state.shown()).toMatchObject({ requestId: SWAP_ID, phase: "withdrawing" });

  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.ends).toEqual([told({ kind: "withdrawn", giveUp: { kind: "link-failed", cause } })]);
  expect(state.shown()).toBeNull();
});

it.each([
  {
    name: "the relay refuses to start",
    link: { outcome: "failed", cause: "refused" },
    answer: "ended",
    ends: [told({ kind: "failed", cause: "refused" })],
  },
  {
    name: "the install is cancelled",
    link: { outcome: "install-cancelled" },
    answer: "ended",
    ends: [],
  },
  {
    name: "the account has room again",
    link: { outcome: "not-full" },
    answer: "not-full",
    ends: [],
  },
] as const)(
  "a switch that the relay never recorded leaves nothing to withdraw: $name",
  async ({ link, answer, ends }) => {
    const { state, start } = world({ prepares: false, link });
    const started = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(await started).toBe(answer);
    expect(state.ends).toEqual(ends);
    expect(state.shown()).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.withdrawals).toEqual([]);
    expect(state.refreshes).toBe(0);
  },
);

it("does not start a second switch while one keeps the row", async () => {
  const { state, start } = world({});
  void start();
  await vi.advanceTimersByTimeAsync(0);
  expect(await start()).toBe("ended");
  expect(state.shown()).toMatchObject({ requestId: SWAP_ID, phase: "waiting" });
});

/**
 * [INPUT]: createRemoteControlSwitch with ports the test controls: a relay that answers the link and the cancel as told, an account listing, and a clock on fake timers.
 * [OUTPUT]: Checks how a switch reaches its outcome: one completion condition, an absolute deadline, and a withdrawal that is kept until the relay answered.
 * [POS]: Unit tests for remoteControlSwitch.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts";
import type { RelayRemoteControlSwapId } from "@t3tools/contracts/relay";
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

/** The relay, the account's listing and the state's place, as one switch sees them. */
function world(options: {
  /** Whether the relay records the swap before the link ends. */
  readonly prepares?: boolean;
  /** The link's answer. Without one the test ends the link itself, with `linkEnds`. */
  readonly link?: LinkAnswer | "later";
  /** The relay's answers to the cancel, in order; the last one repeats. */
  readonly withdraw?: ReadonlyArray<WithdrawAnswer>;
}) {
  let pending: PendingRemoteControlSwitch | null = null;
  let listener: (() => void) | null = null;
  const linked = Promise.withResolvers<LinkAnswer>();
  if (options.link !== "later") linked.resolve(options.link ?? { outcome: "linked" });
  const state = {
    /** The install prompt and the link are done. */
    linkEnds: () => linked.resolve({ outcome: "linked" }),
    /** What the listing says about this computer; null while it cannot be read. */
    listed: false as boolean | null,
    refreshes: 0,
    withdrawals: [] as Array<unknown>,
    ends: [] as Array<RemoteControlSwitchEnd>,
    pending: () => pending,
    /** The listing changed without a request of this client. */
    listingChanged: () => listener?.(),
  };
  const answers = [...(options.withdraw ?? ["withdrawn" as const])];
  const driver = createRemoteControlSwitch({
    // The fake timers' clock, which only the test moves.
    now: () => vi.getMockedSystemTime()!.getTime(),
    read: () => pending,
    write: (next) => {
      pending = next;
    },
    link: async ({ onPrepared }) => {
      if (options.prepares !== false) onPrepared(SWAP_ID);
      return linked.promise;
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
    ended: (_pending, end) => state.ends.push(end),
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
  expect(state.pending()).toMatchObject({ requestId: SWAP_ID, phase: "waiting" });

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
  expect(state.ends).toEqual([{ kind: "switched" }]);
  expect(state.pending()).toBeNull();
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
  expect(state.pending()?.phase).toBe("waiting");

  await vi.advanceTimersByTimeAsync(27_000);
  expect(state.withdrawals).toEqual([]);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.withdrawals).toEqual([{ environmentId: HERE, requestId: SWAP_ID }]);
  expect(state.ends).toEqual([{ kind: "withdrawn", giveUp: { kind: "timed-out" } }]);
  expect(state.pending()).toBeNull();
});

it("keeps a withdrawal that the relay did not answer, and asks again", async () => {
  const { state, start } = world({ withdraw: ["unanswered", "unanswered", "withdrawn"] });
  void start();
  await vi.advanceTimersByTimeAsync(120_000);
  // The token could not be read, or the request failed: the swap may still be live.
  expect(state.withdrawals).toHaveLength(1);
  expect(state.pending()).toMatchObject({ requestId: SWAP_ID, phase: "withdrawing" });
  expect(state.ends).toEqual([]);

  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.withdrawals).toHaveLength(2);
  expect(state.ends).toEqual([]);

  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.withdrawals).toHaveLength(3);
  expect(state.ends).toEqual([{ kind: "withdrawn", giveUp: { kind: "timed-out" } }]);
  expect(state.pending()).toBeNull();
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
    expect(state.pending()?.phase).toBe("settling");
    expect(state.ends).toEqual([]);

    // The listing is being read: nothing is decided on the reading from before the answer.
    state.listed = null;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(state.ends).toEqual([]);

    state.listed = listed;
    state.listingChanged();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.ends).toEqual([end]);
    expect(state.withdrawals).toHaveLength(1);
  },
);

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
  expect(state.pending()).toMatchObject({ requestId: SWAP_ID, phase: "withdrawing" });

  await vi.advanceTimersByTimeAsync(3_000);
  expect(state.ends).toEqual([{ kind: "withdrawn", giveUp: { kind: "link-failed", cause } }]);
  expect(state.pending()).toBeNull();
});

it.each([
  {
    name: "the relay refuses to start",
    link: { outcome: "failed", cause: "refused" },
    answer: "ended",
    ends: [{ kind: "failed", cause: "refused" }],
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
    expect(state.pending()).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.withdrawals).toEqual([]);
    expect(state.refreshes).toBe(0);
  },
);

it("does not start a second switch while one is pending", async () => {
  const { state, start } = world({});
  void start();
  await vi.advanceTimersByTimeAsync(0);
  expect(await start()).toBe("ended");
  expect(state.pending()).toMatchObject({ requestId: SWAP_ID, phase: "waiting" });
});

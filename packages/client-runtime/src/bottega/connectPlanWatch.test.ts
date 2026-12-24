/**
 * [INPUT]: createConnectPlanWatch with ports the test controls: a relay that answers the plan and a purchase's status as told, a record of the waiting purchase that two watches can share, an account, and a clock on fake timers.
 * [OUTPUT]: Checks when the plan is read (once for screens that open together, every 5 seconds after a checkout until the version changes or 10 minutes pass, at the plan's end, after a change of remote control also during the first read), that a caller who needs the facts of now gets only the answer of its own read, how a returned purchase is taken (asked about first, once; an unknown one changes nothing; none once the relay does not bill), how a waiting payment ends (recorded, held for a check, an hour), that a slow answer about one purchase does not replace a purchase accepted meanwhile, that windows of one account agree, and that nothing of one account reaches the next.
 * [POS]: Unit tests for connectPlanWatch.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  RelayClientPlanResponse,
  RelayPlanPurchaseStatusResponse,
} from "@t3tools/contracts/bottega";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  type ConnectPlan,
  PAYMENT_CONFIRMATION_WINDOW_MS,
  type PendingPlanPurchase,
  PURCHASE_RETURN_KEPT_MS,
} from "./connectPlan.ts";
import { createConnectPlanWatch } from "./connectPlanWatch.ts";

const planAt = (version: number, overrides: Partial<ConnectPlan> = {}): ConnectPlan => ({
  billing: "on",
  status: "trial",
  plan: null,
  limit: 3,
  trialEndsAt: null,
  validUntil: null,
  expiredAt: null,
  version,
  computersOn: [],
  offers: [],
  ...overrides,
});

/** This client's record of waiting purchases and unclaimed returns, which every window reads. */
function storage(
  initial: Record<string, PendingPlanPurchase | ReadonlyArray<PendingPlanPurchase>> = {},
) {
  const saved = new Map<string, Record<string, PendingPlanPurchase>>();
  for (const [accountId, purchases] of Object.entries(initial)) {
    const list = Array.isArray(purchases) ? purchases : [purchases];
    saved.set(
      accountId,
      Object.fromEntries(list.map((purchase) => [purchase.purchaseId, purchase])),
    );
  }
  const returns: Array<{ purchaseId: string; since: number }> = [];
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return {
    saved,
    returns,
    ports: {
      loadPurchases: (accountId: string) => Object.values(saved.get(accountId) ?? {}),
      savePurchase: (accountId: string, purchase: PendingPlanPurchase) => {
        saved.set(accountId, { ...saved.get(accountId), [purchase.purchaseId]: purchase });
        changed();
      },
      clearPurchase: (accountId: string, purchaseId: string) => {
        const account = saved.get(accountId);
        if (!account || !(purchaseId in account)) return;
        const { [purchaseId]: _ended, ...rest } = account;
        if (Object.keys(rest).length === 0) saved.delete(accountId);
        else saved.set(accountId, rest);
        changed();
      },
      loadReturns: () => [...returns],
      saveReturn: (ret: { purchaseId: string; since: number }) => {
        if (!returns.some((existing) => existing.purchaseId === ret.purchaseId)) returns.push(ret);
      },
      clearReturn: (purchaseId: string) => {
        const index = returns.findIndex((ret) => ret.purchaseId === purchaseId);
        if (index !== -1) returns.splice(index, 1);
      },
      subscribePurchases: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
  };
}

/** The one purchase a test named, out of an account's record. */
const one = (
  saved: Map<string, Record<string, PendingPlanPurchase>>,
  accountId: string,
  purchaseId: string,
) => saved.get(accountId)?.[purchaseId];

/** The relay and the account, as one watch sees them. Two worlds can share one storage. */
function world(
  options: {
    readonly saved?: Record<string, PendingPlanPurchase | ReadonlyArray<PendingPlanPurchase>>;
    readonly storage?: ReturnType<typeof storage>;
    readonly accountId?: string | null;
    readonly subscribed?: boolean;
  } = {},
) {
  const record = options.storage ?? storage(options.saved);
  const state = {
    accountId: options.accountId === undefined ? "account-1" : options.accountId,
    /** The relay's answer about the plan; null while it gives none. A promise lets the test decide when. */
    plan: planAt(1) as RelayClientPlanResponse | null | Promise<RelayClientPlanResponse | null>,
    /** The relay's answer about a purchase, by id; a purchase it does not hold is "unknown". A promise lets the test decide when. */
    purchases: {} as Record<
      string,
      RelayPlanPurchaseStatusResponse | null | Promise<RelayPlanPurchaseStatusResponse | null>
    >,
    planReads: 0,
    purchaseReads: [] as Array<string>,
    saved: record.saved,
  };
  const watch = createConnectPlanWatch({
    // The fake timers' clock, which only the test moves.
    now: () => vi.getMockedSystemTime()!.getTime(),
    accountId: () => state.accountId,
    readPlan: async () => {
      state.planReads += 1;
      return state.plan;
    },
    readPurchaseStatus: async (purchaseId) => {
      state.purchaseReads.push(purchaseId);
      const answer = state.purchases[purchaseId];
      return answer === undefined ? { state: "unknown" } : answer;
    },
    ...record.ports,
  });
  // A screen that shows the plan is open, unless the test leaves every screen closed.
  if (options.subscribed !== false) watch.subscribe(() => undefined);
  return { state, watch };
}

const PENDING = { state: "pending" } as const;
const ACTIVE = { state: "recorded", outcome: "active" } as const;
const REVIEW = { state: "recorded", outcome: "review" } as const;
const now = () => vi.getMockedSystemTime()!.getTime();

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("reads the plan once for screens that open together, and again when asked later", async () => {
  const { state, watch } = world();
  await Promise.all([watch.refresh(), watch.refresh()]);
  expect(state.planReads).toBe(1);
  expect(watch.getState()).toMatchObject({ accountId: "account-1", plan: planAt(1) });

  // A screen that opens a moment later reuses the answer; the window coming back later asks.
  await vi.advanceTimersByTimeAsync(1_000);
  await watch.refresh();
  expect(state.planReads).toBe(1);
  await vi.advanceTimersByTimeAsync(5_000);
  await watch.refresh();
  expect(state.planReads).toBe(2);

  // Nothing is read on a timer while nothing is expected to change.
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.planReads).toBe(2);
});

it("answers a caller that needs the facts of now with a read that started after it asked", async () => {
  const { state, watch } = world();
  const mac = { environmentId: EnvironmentId.make("mac"), name: "Mac" };
  state.plan = planAt(1, { computersOn: [mac] });
  // The relay's answer to this read is on its way when the computer is turned off.
  void watch.refresh();
  state.plan = planAt(1, { computersOn: [] });
  const fresh = await watch.refresh({ force: true });
  expect(fresh?.computersOn).toEqual([]);
  expect(state.planReads).toBe(2);
});

it("gives a caller that needs the facts of now nothing when its own read fails, whatever answered before", async () => {
  const { state, watch } = world();
  const mac = { environmentId: EnvironmentId.make("mac"), name: "Mac" };
  state.plan = planAt(1, { computersOn: [mac] });
  // A read from before the click is on its way and will answer; the read after it fails.
  const before = watch.refresh();
  const fresh = watch.refresh({ force: true });
  state.plan = null;
  expect(await before).toMatchObject({ computersOn: [mac] });
  // The answer of the earlier read is not the plan of now.
  expect(await fresh).toBeNull();
  expect(state.planReads).toBe(2);
  // The screens keep what they show.
  expect(watch.getState().plan).toMatchObject({ computersOn: [mac] });
});

it("keeps the last answer when the relay gives none, and asks nothing without an account", async () => {
  const { state, watch } = world();
  expect(await watch.refresh()).toEqual(planAt(1));
  state.plan = null;
  // The screens keep the plan; a caller that needs the facts of now gets none.
  expect(await watch.refresh({ force: true })).toBeNull();
  expect(watch.getState().plan).toEqual(planAt(1));

  state.accountId = null;
  watch.accountChanged();
  expect(watch.getState()).toEqual({ accountId: null, plan: null, purchases: [], purchase: null });
  await watch.refresh({ force: true });
  watch.checkoutOpened();
  watch.remoteControlChanged();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state.planReads).toBe(2);
});

it("polls after a checkout was opened until the plan's version changes", async () => {
  const { state, watch } = world();
  await watch.refresh();
  watch.checkoutOpened();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(state.planReads).toBe(4);

  state.plan = planAt(2, { status: "paid", plan: "pro" });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().plan).toMatchObject({ version: 2, status: "paid" });
  expect(state.planReads).toBe(5);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.planReads).toBe(5);
});

it("stops polling ten minutes after the checkout was opened", async () => {
  const { state, watch } = world();
  await watch.refresh();
  watch.checkoutOpened();
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  const reads = state.planReads;
  expect(reads).toBeGreaterThan(100);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(state.planReads).toBe(reads);
});

it("reads the plan again when remote control changed, until a first turn-on shows its trial", async () => {
  const { state, watch } = world();
  state.plan = planAt(1, { status: "none" });
  await watch.refresh();

  // The relay tells the billing service about the first turn-on a moment later.
  watch.remoteControlChanged();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(state.planReads).toBe(3);
  state.plan = planAt(2);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().plan).toMatchObject({ status: "trial" });
  const reads = state.planReads;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.planReads).toBe(reads);

  // A later change is one read: the plan lists the computers that are on.
  watch.remoteControlChanged();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.planReads).toBe(reads + 1);
});

it("does not lose a change of remote control that happens while the first plan is being read", async () => {
  const { state, watch } = world();
  state.plan = planAt(1, { status: "none" });
  // The screen opened and its first read is on its way when the user turns remote control on.
  const first = watch.refresh();
  watch.remoteControlChanged();
  await first;
  await vi.advanceTimersByTimeAsync(0);
  // The first answer may be from before the change, so the plan is read again after it,
  expect(state.planReads).toBe(2);
  // and until the trial that the turn-on starts shows.
  await vi.advanceTimersByTimeAsync(5_000);
  expect(state.planReads).toBe(3);
  state.plan = planAt(2);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().plan).toMatchObject({ status: "trial" });
  const reads = state.planReads;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.planReads).toBe(reads);

  // A relay that was never asked is not asked because of the change: the next screen reads it.
  const unread = world();
  unread.watch.remoteControlChanged();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(unread.state.planReads).toBe(0);
});

it("reads the plan once more at the moment it ends", async () => {
  // The fake clock starts at this moment; the trial ends an hour after it.
  vi.setSystemTime(Date.parse("2026-12-25T09:00:00.000Z"));
  const { state, watch } = world();
  state.plan = planAt(1, { trialEndsAt: "2026-12-25T10:00:00.000Z" });
  await watch.refresh();
  await vi.advanceTimersByTimeAsync(59 * 60_000);
  expect(state.planReads).toBe(1);

  state.plan = planAt(2, { status: "expired" });
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(watch.getState().plan).toMatchObject({ status: "expired" });
  expect(state.planReads).toBe(2);
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect(state.planReads).toBe(2);
});

it("asks about a returned purchase once, follows it until the relay recorded it, then reads the plan", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { "purchase-1": PENDING };
  watch.purchaseReturned("purchase-1");
  // Nothing shows before the relay said that the purchase is this account's.
  expect(watch.getState().purchase).toBeNull();
  await vi.advanceTimersByTimeAsync(0);
  const since = now();
  expect(watch.getState().purchase).toEqual({ purchaseId: "purchase-1", since });
  expect(one(state.saved, "account-1", "purchase-1")).toEqual({ purchaseId: "purchase-1", since });
  // One request for the return, and none for the plan: it changes when the purchase is recorded.
  expect(state.purchaseReads).toEqual(["purchase-1"]);
  expect(state.planReads).toBe(1);

  // The same purchase arriving again does not restart its hour.
  await vi.advanceTimersByTimeAsync(10_000);
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().purchase?.since).toBe(since);
  // No answer and "pending" both wait.
  state.purchases = { "purchase-1": null };
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().purchase).not.toBeNull();

  state.purchases = { "purchase-1": ACTIVE };
  state.plan = planAt(2, { status: "paid", plan: "basic", limit: 1 });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState()).toMatchObject({ purchase: null, plan: { version: 2, status: "paid" } });
  expect(state.saved.has("account-1")).toBe(false);
  expect(state.planReads).toBe(2);

  // Nothing is asked about it after that.
  const purchaseReads = state.purchaseReads.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.purchaseReads).toHaveLength(purchaseReads);
});

it("leaves the payment that waits alone when a link names a purchase the relay does not hold", async () => {
  const real = { purchaseId: "purchase-1", since: 0 };
  const { state, watch } = world({ saved: { "account-1": real } });
  state.purchases = { "purchase-1": PENDING };
  await watch.refresh();
  expect(watch.getState().purchase).toEqual(real);

  // An invented id, and one the relay cannot be asked about: neither takes its place.
  watch.purchaseReturned("invented");
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().purchase).toEqual(real);
  expect(one(state.saved, "account-1", "purchase-1")).toEqual(real);

  state.purchases = { "purchase-1": PENDING, unanswered: null };
  watch.purchaseReturned("unanswered");
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(watch.getState().purchase).toEqual(real);
  expect(one(state.saved, "account-1", "purchase-1")).toEqual(real);
  // It is asked about a few times, and then no more.
  const asked = state.purchaseReads.filter((id) => id === "unanswered").length;
  expect(asked).toBeGreaterThan(1);
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(state.purchaseReads.filter((id) => id === "unanswered")).toHaveLength(asked);

  // Without a payment that waits, an unknown purchase shows nothing either.
  const empty = world();
  await empty.watch.refresh();
  empty.watch.purchaseReturned("invented");
  await vi.advanceTimersByTimeAsync(0);
  expect(empty.watch.getState().purchase).toBeNull();
  expect(empty.state.saved.size).toBe(0);
});

it("stops asking about a returned purchase once the relay said that it does not bill", async () => {
  const { state, watch } = world();
  await watch.refresh();
  // The relay gives no answer about the purchase, so it is asked again every 5 seconds.
  state.purchases = { unanswered: null };
  watch.purchaseReturned("unanswered");
  await vi.advanceTimersByTimeAsync(5_000);
  expect(state.purchaseReads).toEqual(["unanswered", "unanswered"]);

  state.plan = { billing: "off" };
  await watch.refresh({ force: true });
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(state.purchaseReads).toHaveLength(2);
  expect(watch.getState().purchase).toBeNull();
});

it("asks an unanswered return again after a refresh, also when the plan is fresh", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { unanswered: null };
  watch.purchaseReturned("unanswered");
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  const asked = state.purchaseReads.length;
  expect(asked).toBeGreaterThan(1);
  // Its tries are spent: nothing is asked anymore.
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.purchaseReads).toHaveLength(asked);

  // A plan read for another reason makes the plan fresh without touching the return's tries.
  const unsubscribe = watch.subscribe(() => {});
  watch.accountChanged();
  await vi.advanceTimersByTimeAsync(1_000);
  unsubscribe();
  const readsBeforeRefresh = state.purchaseReads.length;

  // The screen's refresh finds a fresh plan and reads nothing, but the return is asked again.
  expect(await watch.refresh()).not.toBeNull();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(state.purchaseReads.length).toBeGreaterThan(readsBeforeRefresh);
});

it("asks a held purchase's status again when the plan's version moves, and keeps it while the check lasts", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { "purchase-1": PENDING };
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);

  // Recorded, but it gives no plan yet: buying again stays closed.
  state.purchases = { "purchase-1": REVIEW };
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().purchase).toMatchObject({
    purchaseId: "purchase-1",
    review: { atVersion: 1 },
  });
  expect(one(state.saved, "account-1", "purchase-1")?.review).toEqual({ atVersion: 1 });
  // Its status is not polled; the plan says when the check has ended.
  const purchaseReads = state.purchaseReads.length;
  await vi.advanceTimersByTimeAsync(2 * PAYMENT_CONFIRMATION_WINDOW_MS);
  await watch.refresh();
  expect(state.purchaseReads).toHaveLength(purchaseReads);
  expect(watch.getState().purchase?.review).toEqual({ atVersion: 1 });

  // The version moves — with two purchases, another one can have moved it — so the purchase
  // is not dropped: its status is asked again. Still in review: it stays, at the new version.
  state.plan = planAt(2, { status: "paid", plan: "basic", limit: 1 });
  await watch.refresh({ force: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.purchaseReads.length).toBeGreaterThan(purchaseReads);
  expect(watch.getState().purchase).toMatchObject({
    purchaseId: "purchase-1",
    review: { atVersion: 2 },
  });
  expect(one(state.saved, "account-1", "purchase-1")?.review).toEqual({ atVersion: 2 });

  // The check ends one way or the other: the answer settles it as every recorded purchase.
  state.purchases = { "purchase-1": ACTIVE };
  state.plan = planAt(3, { status: "paid", plan: "basic", limit: 1 });
  await watch.refresh({ force: true });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().purchase).toBeNull();
  expect(state.saved.has("account-1")).toBe(false);

  // The status was asked at version 1 while the check ended at version 2 before the plan was
  // read: the answer spoke for version 1, so version 2 is not saved as checked — the status
  // is asked again, once, and a check that still lasts is then kept at version 2.
  const race = world();
  await race.watch.refresh();
  race.state.purchases = { "purchase-1": REVIEW };
  const slow = Promise.withResolvers<RelayClientPlanResponse | null>();
  race.state.plan = slow.promise;
  race.watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  // Held already, at the version the answer speaks for, while the plan is still being read.
  expect(one(race.state.saved, "account-1", "purchase-1")?.review).toEqual({ atVersion: 1 });
  // The check ends meanwhile: the plan the read brings has moved past the answer.
  slow.resolve(planAt(2, { status: "paid", plan: "basic", limit: 1 }));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(race.state.purchaseReads.filter((id) => id === "purchase-1")).toHaveLength(2);
  expect(one(race.state.saved, "account-1", "purchase-1")?.review).toEqual({ atVersion: 2 });
  // It does not loop: the recheck spoke for version 2, and the plan is still version 2.
  await vi.advanceTimersByTimeAsync(60_000);
  expect(race.state.purchaseReads.filter((id) => id === "purchase-1")).toHaveLength(2);
  expect(one(race.state.saved, "account-1", "purchase-1")?.review).toEqual({ atVersion: 2 });
});

it("a held purchase whose check ends accepted is confirmed now: not held, its hour starts now, and it cannot be closed", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { "purchase-1": REVIEW };
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(one(state.saved, "account-1", "purchase-1")?.review).toEqual({ atVersion: 1 });

  // A minute later the version moves, so the status is asked again — and the check has
  // ended accepted. The answer is slow, and the plan read after it is slower.
  vi.setSystemTime(now() + 60_000);
  const acceptedAt = now();
  const status = Promise.withResolvers<RelayPlanPurchaseStatusResponse | null>();
  state.purchases = { "purchase-1": status.promise };
  state.plan = planAt(2, { status: "paid", plan: "basic", limit: 1 });
  await watch.refresh({ force: true });
  const slow = Promise.withResolvers<RelayClientPlanResponse | null>();
  state.plan = slow.promise;
  status.resolve(ACTIVE);
  await vi.advanceTimersByTimeAsync(0);

  // Confirmed now: no longer held for the check, so it cannot be dismissed, and its hour
  // starts with the confirmation — not with the buyer's return a minute ago.
  const confirmed = one(state.saved, "account-1", "purchase-1");
  expect(confirmed?.review).toBeUndefined();
  expect(confirmed?.since).toBe(acceptedAt);
  watch.dismissReview();
  expect(one(state.saved, "account-1", "purchase-1")).not.toBeUndefined();

  // The plan read succeeds: the purchase is settled as every accepted one.
  slow.resolve(planAt(2, { status: "paid", plan: "basic", limit: 1 }));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().purchase).toBeNull();
  expect(state.saved.has("account-1")).toBe(false);
});

it("reads a held purchase once more when a plan version arrived while its recheck was being settled", async () => {
  // The purchase is older than an hour: no timer asks about it again.
  const old = now() - 2 * 60 * 60_000;
  const { state, watch } = world({
    saved: {
      "account-1": { purchaseId: "purchase-1", since: old, review: { atVersion: 1 } },
    },
  });
  await watch.refresh();
  // The version moves: the status is asked, and the answer is slow.
  const status = Promise.withResolvers<RelayPlanPurchaseStatusResponse | null>();
  state.purchases = { "purchase-1": status.promise };
  state.plan = planAt(2);
  await watch.refresh({ force: true });
  expect(state.purchaseReads.filter((id) => id === "purchase-1")).toHaveLength(1);

  // While that read is on its way the version moves again: the purchase is only marked,
  // because one read of it is already running.
  state.plan = planAt(3);
  await watch.refresh({ force: true });
  expect(state.purchaseReads.filter((id) => id === "purchase-1")).toHaveLength(1);

  // The first answer says "review" and speaks for version 2. The read after it brings
  // version 3: the mark is settled by one more read, whose answer speaks for version 3.
  status.resolve(REVIEW);
  await vi.advanceTimersByTimeAsync(0);
  expect(state.purchaseReads.filter((id) => id === "purchase-1")).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(0);
  expect(one(state.saved, "account-1", "purchase-1")?.review).toEqual({ atVersion: 3 });

  // It does not loop: the second answer spoke for version 3, and the plan is version 3.
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.purchaseReads.filter((id) => id === "purchase-1")).toHaveLength(2);
});

it("does not let a slow answer about one purchase replace what was accepted while it waited", async () => {
  /** Purchase A waits; the relay then holds it for a check, and the plan read that follows is slow. */
  const heldWhileThePlanIsRead = async () => {
    const record = storage();
    const { state, watch } = world({ storage: record });
    await watch.refresh();
    state.purchases = { "purchase-a": PENDING };
    watch.purchaseReturned("purchase-a");
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.getState().purchase?.purchaseId).toBe("purchase-a");
    state.purchases = { "purchase-a": REVIEW, "purchase-b": PENDING };
    const plan = Promise.withResolvers<RelayClientPlanResponse | null>();
    state.plan = plan.promise;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(state.planReads).toBe(2);
    const planArrives = async () => {
      plan.resolve(planAt(1));
      await vi.advanceTimersByTimeAsync(0);
    };
    return { record, state, watch, planArrives };
  };

  // The buyer comes back from a second checkout meanwhile.
  const returned = await heldWhileThePlanIsRead();
  returned.watch.purchaseReturned("purchase-b");
  await vi.advanceTimersByTimeAsync(0);
  const second = { purchaseId: "purchase-b", since: now() };
  expect(returned.watch.getState().purchase).toEqual(second);
  await returned.planArrives();
  expect(returned.watch.getState().purchase).toEqual(second);
  expect(one(returned.state.saved, "account-1", "purchase-b")).toEqual(second);

  // Another window of the account takes up a second purchase meanwhile.
  const otherWindow = await heldWhileThePlanIsRead();
  const secondThere = { purchaseId: "purchase-b", since: now() };
  otherWindow.record.ports.savePurchase("account-1", secondThere);
  expect(otherWindow.watch.getState().purchase).toEqual(secondThere);
  await otherWindow.planArrives();
  expect(otherWindow.watch.getState().purchase).toEqual(secondThere);
  expect(one(otherWindow.state.saved, "account-1", "purchase-b")).toEqual(secondThere);

  // Another window ends the wait for the purchase meanwhile: it does not come back.
  const ended = await heldWhileThePlanIsRead();
  ended.record.ports.clearPurchase("account-1", "purchase-a");
  expect(ended.watch.getState().purchase).toBeNull();
  await ended.planArrives();
  expect(ended.watch.getState().purchase).toBeNull();
  expect(ended.state.saved.has("account-1")).toBe(false);

  // Nothing else happened: the purchase is kept as held for a check.
  const alone = await heldWhileThePlanIsRead();
  await alone.planArrives();
  expect(alone.watch.getState().purchase).toMatchObject({
    purchaseId: "purchase-a",
    review: { atVersion: 1 },
  });
});

it("lets the user close the notice of a purchase that is held for a check", async () => {
  const held = { purchaseId: "purchase-1", since: 0, review: { atVersion: 1 } };
  const { state, watch } = world({ saved: { "account-1": held } });
  await watch.refresh();
  expect(watch.getState().purchase).toEqual(held);
  watch.dismissReview();
  expect(watch.getState().purchase).toBeNull();
  expect(state.saved.has("account-1")).toBe(false);
});

it("stops polling a purchase after an hour and asks about it when a screen opens", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { "purchase-1": PENDING };
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(PAYMENT_CONFIRMATION_WINDOW_MS);
  const reads = state.purchaseReads.length;
  expect(reads).toBeGreaterThan(700);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(state.purchaseReads).toHaveLength(reads);
  // It still waits: the account card says that the payment is not confirmed.
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-1");

  state.purchases = { "purchase-1": ACTIVE };
  await watch.refresh();
  expect(watch.getState().purchase).toBeNull();
});

it("shows a waiting payment in every window of the account, and ends it in each", async () => {
  const shared = storage();
  const returnTab = world({ storage: shared });
  const firstTab = world({ storage: shared });
  await Promise.all([returnTab.watch.refresh(), firstTab.watch.refresh()]);

  // Both windows ask the same relay.
  const relayAnswers = (answer: RelayPlanPurchaseStatusResponse) => {
    returnTab.state.purchases = { "purchase-1": answer };
    firstTab.state.purchases = returnTab.state.purchases;
  };
  relayAnswers(PENDING);
  returnTab.watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  // The window the buyer started in has no way to buy again either.
  expect(returnTab.watch.getState().purchase).not.toBeNull();
  expect(firstTab.watch.getState().purchase).toEqual(returnTab.watch.getState().purchase);

  // The relay records it. Each window drops it and reads the new plan.
  firstTab.state.plan = planAt(2, { status: "paid", plan: "pro" });
  returnTab.state.plan = firstTab.state.plan;
  relayAnswers(ACTIVE);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(returnTab.watch.getState().purchase).toBeNull();
  expect(firstTab.watch.getState()).toMatchObject({ purchase: null, plan: { status: "paid" } });

  // A window that ends an older purchase does not remove a newer one of another window.
  const newer = { purchaseId: "purchase-2", since: now() };
  shared.ports.savePurchase("account-1", newer);
  shared.ports.clearPurchase("account-1", "purchase-1");
  expect(one(shared.saved, "account-1", "purchase-2")).toEqual(newer);
  expect(firstTab.watch.getState().purchase).toEqual(newer);
});

it("takes up the waiting purchase when the sign-in finishes after the screen opened", async () => {
  // The purchase is older than its hour, and it was recorded while the app was closed.
  vi.setSystemTime(3 * PAYMENT_CONFIRMATION_WINDOW_MS);
  const { state, watch } = world({
    saved: { "account-1": { purchaseId: "purchase-1", since: 0 } },
    accountId: null,
  });
  state.purchases = { "purchase-1": ACTIVE };
  await watch.refresh();
  expect(state.planReads).toBe(0);

  state.accountId = "account-1";
  watch.accountChanged();
  await vi.advanceTimersByTimeAsync(0);
  expect(state.purchaseReads).toEqual(["purchase-1"]);
  expect(watch.getState()).toMatchObject({ purchase: null, plan: { version: 1 } });
});

it("keeps the waiting purchase of one account from the next, and asks a relay that does not bill nothing about one", async () => {
  const purchase = { purchaseId: "purchase-1", since: 0 };
  vi.setSystemTime(60_000);
  const { state, watch } = world({ saved: { "account-1": purchase } });
  state.purchases = { "purchase-1": PENDING };
  await watch.refresh();
  expect(watch.getState().purchase).toEqual(purchase);
  expect(state.purchaseReads).toEqual(["purchase-1"]);

  // Another account signs in: it reads its own plan and waits for nothing.
  state.accountId = "account-2";
  state.plan = { billing: "off" };
  watch.accountChanged();
  expect(watch.getState()).toEqual({
    accountId: "account-2",
    plan: null,
    purchases: [],
    purchase: null,
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().plan).toEqual({ billing: "off" });
  // Its relay does not bill, so a purchase in a link is not taken and not asked about.
  watch.purchaseReturned("purchase-2");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(watch.getState().purchase).toBeNull();
  expect(state.purchaseReads).toEqual(["purchase-1"]);
  expect(one(state.saved, "account-1", "purchase-1")).toEqual(purchase);
  expect(state.saved.has("account-2")).toBe(false);
});

it("drops an answer that arrives for the account that left", async () => {
  const { state, watch } = world();
  const read = watch.refresh();
  state.accountId = "account-2";
  state.plan = planAt(9);
  await read;
  // The first answer was account-1's; only the read that account-2 started is shown.
  expect(watch.getState().accountId).toBe("account-1");
  watch.accountChanged();
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState()).toMatchObject({ accountId: "account-2", plan: { version: 9 } });
  expect(state.planReads).toBe(2);
});

it("keeps an accepted purchase until a plan read after the answer succeeds, and the next tick ends it", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { "purchase-1": PENDING };
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-1");

  // The relay recorded it, but the plan read that follows gives no answer: the purchase
  // stays, and the screen does not offer to buy again.
  state.purchases = { "purchase-1": ACTIVE };
  state.plan = null;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-1");
  expect(one(state.saved, "account-1", "purchase-1")).not.toBeUndefined();

  // The next tick asks again; the plan read succeeds now and the wait ends.
  state.plan = planAt(2, { status: "paid", plan: "basic", limit: 1 });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState()).toMatchObject({ purchase: null, plan: { version: 2 } });
  expect(state.saved.has("account-1")).toBe(false);
});

it("ends two waiting purchases independently, and buying stays closed until both ended", async () => {
  const since = now();
  const first = { purchaseId: "purchase-1", since };
  const secondBuy = { purchaseId: "purchase-2", since: since + 1 };
  const { state, watch } = world({ saved: { "account-1": [first, secondBuy] } });
  state.purchases = { "purchase-1": PENDING, "purchase-2": PENDING };
  await watch.refresh();
  // Both are asked about, and the screens show the newer one.
  expect(state.purchaseReads).toEqual(expect.arrayContaining(["purchase-1", "purchase-2"]));
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-2");
  expect(watch.getState().purchases).toHaveLength(2);

  // The first one is recorded: it ends, the other still waits, so buying stays closed.
  state.purchases = { "purchase-1": ACTIVE, "purchase-2": PENDING };
  state.plan = planAt(2, { status: "paid", plan: "basic", limit: 1 });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(one(state.saved, "account-1", "purchase-1")).toBeUndefined();
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-2");

  // The second ends on its own, later.
  state.purchases = { "purchase-2": ACTIVE };
  state.plan = planAt(3, { status: "paid", plan: "pro", limit: 3 });
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().purchase).toBeNull();
  expect(state.saved.has("account-1")).toBe(false);
});

it("keeps a held purchase when another purchase moves the plan's version", async () => {
  const since = now();
  const heldPurchase = { purchaseId: "purchase-1", since, review: { atVersion: 1 } };
  const other = { purchaseId: "purchase-2", since: since + 1 };
  const { state, watch } = world({ saved: { "account-1": [heldPurchase, other] } });
  state.purchases = { "purchase-1": REVIEW, "purchase-2": PENDING };
  await watch.refresh();
  await vi.advanceTimersByTimeAsync(0);
  // The other purchase is accepted and moves the version.
  state.purchases = { "purchase-1": REVIEW, "purchase-2": ACTIVE };
  state.plan = planAt(2, { status: "paid", plan: "basic", limit: 1 });
  await vi.advanceTimersByTimeAsync(5_000);
  // The held one is not dropped: its status was asked again, it is still in review, and it
  // waits at the new version.
  expect(state.purchaseReads).toContain("purchase-1");
  expect(one(state.saved, "account-1", "purchase-1")).toMatchObject({
    review: { atVersion: 2 },
  });
  // The accepted one ended.
  expect(one(state.saved, "account-1", "purchase-2")).toBeUndefined();
});

it("confirms a return of another account when that account signs in", async () => {
  const { state, watch } = world();
  await watch.refresh();
  // The return link is account B's purchase: for the signed-in account A it is unknown.
  state.purchases = {};
  watch.purchaseReturned("purchase-b");
  await vi.advanceTimersByTimeAsync(30_000);
  // Nothing shows, and the asking for this sign-in has stopped.
  expect(watch.getState().purchase).toBeNull();
  const asked = state.purchaseReads.filter((id) => id === "purchase-b").length;
  expect(asked).toBeGreaterThan(0);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state.purchaseReads.filter((id) => id === "purchase-b")).toHaveLength(asked);

  // Account B signs in: its plan says that the relay bills, and the return is asked for it.
  state.accountId = "account-b";
  state.plan = planAt(1);
  state.purchases = { "purchase-b": PENDING };
  watch.accountChanged();
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-b");
  expect(one(state.saved, "account-b", "purchase-b")).not.toBeUndefined();

  // More than a day after the return arrived, a sign-in asks nothing about it anymore.
  const late = world();
  await late.watch.refresh();
  late.state.purchases = {};
  late.watch.purchaseReturned("purchase-c");
  await vi.advanceTimersByTimeAsync(0);
  expect(late.state.purchaseReads).toContain("purchase-c");
  vi.setSystemTime(now() + PURCHASE_RETURN_KEPT_MS + 60_000);
  late.state.accountId = "account-b";
  late.state.purchases = { "purchase-c": PENDING };
  const askedLate = late.state.purchaseReads.filter((id) => id === "purchase-c").length;
  late.watch.accountChanged();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(late.state.purchaseReads.filter((id) => id === "purchase-c")).toHaveLength(askedLate);
  expect(late.watch.getState().purchase).toBeNull();
});

it("asks about a waiting return when its account signs in without a screen open", async () => {
  // A return waits that no account has claimed, and no screen shows the plan: nothing is subscribed.
  const record = storage();
  record.returns.push({ purchaseId: "purchase-1", since: now() });
  const { state, watch } = world({ storage: record, accountId: null, subscribed: false });

  // The owner signs in: the return is asked about, also with nothing subscribed.
  state.accountId = "account-1";
  state.purchases = { "purchase-1": PENDING };
  watch.accountChanged();
  await vi.advanceTimersByTimeAsync(0);
  expect(state.planReads).toBeGreaterThan(0);
  expect(state.purchaseReads).toContain("purchase-1");
  // The relay confirmed that it is this account's: now it may show.
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-1");
});

it("drops a return older than a day, so the same link can register again", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { "purchase-1": null };
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(state.purchaseReads).toContain("purchase-1");

  // More than a day passes without an answer. The same link registers again: it is asked
  // again, with a start of its own.
  vi.setSystemTime(now() + PURCHASE_RETURN_KEPT_MS + 60_000);
  state.purchases = { "purchase-1": PENDING };
  const asked = state.purchaseReads.filter((id) => id === "purchase-1").length;
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(state.purchaseReads.filter((id) => id === "purchase-1").length).toBeGreaterThan(asked);
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-1");
});

it("asks about an unanswered return twelve times, keeps it, and asks again on refresh", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchases = { "purchase-1": null };
  watch.purchaseReturned("purchase-1");
  // Twelve times without an answer, then no more.
  await vi.advanceTimersByTimeAsync(60_000);
  const asked = state.purchaseReads.filter((id) => id === "purchase-1").length;
  expect(asked).toBe(12);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.purchaseReads.filter((id) => id === "purchase-1")).toHaveLength(asked);
  // The return is kept: nothing shows, and nothing of it is lost.
  expect(watch.getState().purchase).toBeNull();

  // A screen that comes back asks again.
  state.purchases = { "purchase-1": PENDING };
  await watch.refresh();
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-1");
});

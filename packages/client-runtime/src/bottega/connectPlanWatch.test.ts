/**
 * [INPUT]: createConnectPlanWatch with ports the test controls: a relay that answers the plan and a purchase's status as told, a record of the waiting purchase, an account, and a clock on fake timers.
 * [OUTPUT]: Checks when the plan is read (once for screens that open together, every 5 seconds after a checkout until the version changes or 10 minutes pass), how a waiting payment ends (pending to recorded, then the plan is read again; after an hour it is no longer polled), and that nothing of one account reaches the next.
 * [POS]: Unit tests for connectPlanWatch.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RelayClientPlanResponse, RelayPlanPurchaseStatusResponse } from "@t3tools/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  type ConnectPlan,
  PAYMENT_CONFIRMATION_WINDOW_MS,
  type PendingPlanPurchase,
} from "./connectPlan.ts";
import { createConnectPlanWatch } from "./connectPlanWatch.ts";

const planAt = (version: number): ConnectPlan => ({
  billing: "on",
  status: "trial",
  plan: null,
  limit: 3,
  trialEndsAt: "2026-12-25T10:00:00.000Z",
  validUntil: null,
  expiredAt: null,
  version,
  computersOn: [],
  offers: [],
});

/** The relay, the account and this client's storage, as one watch sees them. */
function world(options: { readonly saved?: Record<string, PendingPlanPurchase> } = {}) {
  const saved = new Map(Object.entries(options.saved ?? {}));
  const state = {
    accountId: "account-1" as string | null,
    /** The relay's answer about the plan; null while it gives none. */
    plan: planAt(1) as RelayClientPlanResponse | null,
    /** The relay's answer about the purchase; null while it gives none. */
    purchase: { state: "pending" } as RelayPlanPurchaseStatusResponse | null,
    planReads: 0,
    purchaseReads: [] as Array<string>,
    saved,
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
      return state.purchase;
    },
    loadPurchase: (accountId) => saved.get(accountId) ?? null,
    savePurchase: (accountId, purchase) => {
      if (purchase === null) saved.delete(accountId);
      else saved.set(accountId, purchase);
    },
  });
  return { state, watch };
}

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

it("keeps the last answer when the relay gives none, and asks nothing without an account", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.plan = null;
  await watch.refresh({ force: true });
  expect(watch.getState().plan).toEqual(planAt(1));

  state.accountId = null;
  watch.accountChanged();
  expect(watch.getState()).toEqual({ accountId: null, plan: null, purchase: null });
  await watch.refresh({ force: true });
  watch.checkoutOpened();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(state.planReads).toBe(2);
});

it("polls after a checkout was opened until the plan's version changes", async () => {
  const { state, watch } = world();
  await watch.refresh();
  watch.checkoutOpened();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(state.planReads).toBe(4);

  state.plan = { ...planAt(2), status: "paid", plan: "pro" };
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

it("follows a returned purchase until the relay recorded it, then reads the plan again", async () => {
  const { state, watch } = world();
  await watch.refresh();
  watch.purchaseReturned("purchase-1");
  const since = vi.getMockedSystemTime()!.getTime();
  expect(watch.getState().purchase).toEqual({ purchaseId: "purchase-1", since });
  expect(state.saved.get("account-1")).toEqual({ purchaseId: "purchase-1", since });

  // The same purchase arriving again does not restart its hour.
  await vi.advanceTimersByTimeAsync(10_000);
  watch.purchaseReturned("purchase-1");
  expect(watch.getState().purchase?.since).toBe(since);
  // No answer and "pending" both wait.
  state.purchase = null;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState().purchase).not.toBeNull();

  state.purchase = { state: "recorded", outcome: "active" };
  state.plan = { ...planAt(2), status: "paid", plan: "basic", limit: 1 };
  const planReads = state.planReads;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(watch.getState()).toMatchObject({ purchase: null, plan: { version: 2, status: "paid" } });
  expect(state.saved.has("account-1")).toBe(false);
  expect(state.planReads).toBe(planReads + 1);

  // Nothing is asked about it after that.
  const purchaseReads = state.purchaseReads.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.purchaseReads).toHaveLength(purchaseReads);
});

it("drops a purchase the relay does not hold for this account", async () => {
  const { state, watch } = world();
  await watch.refresh();
  state.purchase = { state: "unknown" };
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().purchase).toBeNull();
  expect(state.saved.size).toBe(0);
});

it("stops polling a purchase after an hour and asks about it when a screen opens", async () => {
  const { state, watch } = world();
  await watch.refresh();
  watch.purchaseReturned("purchase-1");
  await vi.advanceTimersByTimeAsync(PAYMENT_CONFIRMATION_WINDOW_MS);
  const reads = state.purchaseReads.length;
  expect(reads).toBeGreaterThan(700);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(state.purchaseReads).toHaveLength(reads);
  // It still waits: the account card says that the payment is not confirmed.
  expect(watch.getState().purchase?.purchaseId).toBe("purchase-1");

  state.purchase = { state: "recorded", outcome: "active" };
  await watch.refresh();
  expect(watch.getState().purchase).toBeNull();
});

it("takes up the waiting purchase of the account after a restart, and of no other account", async () => {
  const purchase = { purchaseId: "purchase-1", since: 0 };
  vi.setSystemTime(60_000);
  const { state, watch } = world({ saved: { "account-1": purchase } });
  await watch.refresh();
  expect(watch.getState().purchase).toEqual(purchase);
  expect(state.purchaseReads).toEqual(["purchase-1"]);

  // Another account signs in: it reads its own plan and waits for nothing.
  const seen = vi.fn();
  watch.subscribe(seen);
  state.accountId = "account-2";
  state.plan = { billing: "off" };
  watch.accountChanged();
  expect(watch.getState()).toEqual({ accountId: "account-2", plan: null, purchase: null });
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState().plan).toEqual({ billing: "off" });
  // Its relay does not bill, so a purchase in a link is not taken and not asked about.
  watch.purchaseReturned("purchase-2");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(watch.getState().purchase).toBeNull();
  expect(state.purchaseReads).toEqual(["purchase-1"]);
  expect(state.saved.get("account-1")).toEqual(purchase);
  expect(state.saved.has("account-2")).toBe(false);
});

it("drops an answer that arrives for the account that left", async () => {
  const { state, watch } = world();
  const read = watch.refresh();
  state.accountId = "account-2";
  watch.accountChanged();
  await read;
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.getState()).toEqual({ accountId: "account-2", plan: null, purchase: null });
});

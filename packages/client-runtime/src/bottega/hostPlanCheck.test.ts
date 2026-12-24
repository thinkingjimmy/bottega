/**
 * [INPUT]: createHostPlanCheck with a request the test counts, and createConnectPlanStore over a relay the test answers, both on fake timers.
 * [OUTPUT]: Checks how often this computer's server is told to check its plan (once in 10 seconds; a change inside them once at their end; a screen inside them not at all; nothing after a failure), at which moments the plan store tells it (the plan's version or status changes, the relay made a purchase link, the buyer comes back with a purchase that waits or is recorded, a screen asks), that a check which waits is dropped when its sign-in ends, and that while the relay does not bill only a screen's check is sent, and nothing to a server that knows no plans.
 * [POS]: Unit tests for hostPlanCheck.ts and for the moments connectPlanStore.ts gives it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RelayClientPlanResponse } from "@t3tools/contracts/bottega";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { ConnectPlan } from "./connectPlan.ts";
import { createConnectPlanStore } from "./connectPlanStore.ts";
import type { PurchaseSurroundings } from "./connectPurchaseFlow.ts";
import { createHostPlanCheck, HOST_PLAN_CHECK_INTERVAL_MS } from "./hostPlanCheck.ts";

const HERE = EnvironmentId.make("here");
const PURCHASE = "q_abcdefghijklmnopqrstuvwx";
const now = () => vi.getMockedSystemTime()!.getTime();

const planAt = (version: number, overrides: Partial<ConnectPlan> = {}): ConnectPlan => ({
  billing: "on",
  status: "expired",
  plan: null,
  limit: 0,
  trialEndsAt: null,
  validUntil: null,
  expiredAt: null,
  version,
  computersOn: [{ environmentId: HERE, name: "MacBook Pro" }],
  // An invented amount: the prices are the billing service's.
  offers: [{ offer: "pro", name: "Pro", currency: "USD", amountMinor: 5678 }],
  ...overrides,
});

/** The relay, the browser and this computer's server, as one store sees them. */
function world(plan: RelayClientPlanResponse = planAt(1)) {
  const state = {
    plan,
    /** The sign-in of now: a new object for each one, also of the same account. */
    session: { accountId: "account-1" } as { readonly accountId: string } | null,
    /** This computer's server reports its remote control state. */
    hostKnowsPlans: true,
    /** Every request to the relay and to this computer's server, in the order they were sent. */
    log: [] as Array<string>,
  };
  const store = createConnectPlanStore({
    now,
    session: () => state.session,
    readPlan: async () => state.plan,
    readPurchaseStatus: async () => ({ state: "pending" }),
    loadPurchases: () => [],
    savePurchase: () => undefined,
    clearPurchase: () => undefined,
    loadReturns: () => [],
    saveReturn: () => undefined,
    clearReturn: () => undefined,
    readAccountComputers: async () => [HERE],
    createPurchaseLink: async () => {
      state.log.push("purchase link");
      return "https://pay.example.test/checkout";
    },
    createOrdersLink: async () => null,
    report: () => undefined,
    readOffers: async () => null,
    billingWasOn: () => false,
    rememberBilling: () => undefined,
    checkHostPlan: async () => void state.log.push("host check"),
    hostKnowsPlans: () => state.hostKnowsPlans,
  });
  store.subscribe(() => undefined);
  const surroundings: PurchaseSurroundings = {
    thisEnvironmentId: HERE,
    locale: "en",
    reservePage: () => ({ open: async () => undefined, cancel: () => undefined }),
    turnOffThisComputer: async () => ({ relayTurnedOff: true }),
    turnOffOtherComputer: async () => ({ relayTurnedOff: true }),
  };
  /** What was sent since the last look, after the time a waiting check needs. */
  const sent = async (afterMs = 0) => {
    await vi.advanceTimersByTimeAsync(afterMs);
    return state.log.splice(0);
  };
  return { state, store, surroundings, sent };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("sends one check in 10 seconds: a change inside them once at their end, a screen inside them not at all", async () => {
  let sends = 0;
  let allowed = true;
  const check = createHostPlanCheck({
    now,
    session: () => null,
    // The server gave no answer: nothing is thrown, and nothing is sent again for it.
    send: async () => {
      sends += 1;
      throw new Error("no answer");
    },
    allowed: () => allowed,
    allowedForScreen: () => allowed,
  });

  check.request();
  check.request();
  check.request();
  // A screen that opens a moment later shows what that check already covers.
  check.requestForScreen();
  await vi.advanceTimersByTimeAsync(HOST_PLAN_CHECK_INTERVAL_MS - 1);
  expect(sends).toBe(1);
  // The changes inside the 10 seconds are one request at their end.
  await vi.advanceTimersByTimeAsync(1);
  expect(sends).toBe(2);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sends).toBe(2);

  // After a quiet time a request is sent at once, also a screen's.
  check.requestForScreen();
  await vi.advanceTimersByTimeAsync(0);
  expect(sends).toBe(3);
  // A screen that comes back within the 10 seconds leaves nothing waiting.
  check.requestForScreen();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sends).toBe(3);

  // A request that waits is dropped when the relay says meanwhile that it does not bill.
  check.request();
  check.request();
  allowed = false;
  await vi.advanceTimersByTimeAsync(60_000);
  check.request();
  check.requestForScreen();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sends).toBe(4);
});

it("tells this computer's server when the plan's version or status changes, and not for a first or an equal answer", async () => {
  const { state, store, sent } = world();
  await store.refresh({ force: true });
  await store.refresh({ force: true });
  expect(await sent()).toEqual([]);

  // The payment was recorded: the plan has a new version.
  state.plan = planAt(2, { status: "paid" });
  await store.refresh({ force: true });
  expect(await sent()).toEqual(["host check"]);

  // The plan ends by time alone: the version stays and the status moves.
  state.plan = planAt(2, { status: "expired" });
  await store.refresh({ force: true });
  expect(await sent(HOST_PLAN_CHECK_INTERVAL_MS)).toEqual(["host check"]);
});

it("tells this computer's server right after the relay made a purchase link, when the buyer comes back, and when a screen asks", async () => {
  const { store, surroundings, sent } = world();
  await store.refresh();
  expect(await store.purchases.buy("pro", surroundings)).toBe(true);
  expect(await sent()).toEqual(["purchase link", "host check"]);

  // The buyer comes back while the payment waits: the check is sent when the 10 seconds end.
  store.purchaseReturned(PURCHASE);
  expect(await sent(HOST_PLAN_CHECK_INTERVAL_MS)).toEqual(["host check"]);

  // The buyer comes back with a recorded purchase, and the plan reads as it did before:
  // the server is told all the same.
  await vi.advanceTimersByTimeAsync(HOST_PLAN_CHECK_INTERVAL_MS);
  store.purchaseRecorded();
  expect(await sent()).toEqual(["host check"]);

  // A screen that opens right after it adds nothing; one that opens later asks.
  store.checkHostPlan();
  expect(await sent(HOST_PLAN_CHECK_INTERVAL_MS)).toEqual([]);
  store.checkHostPlan();
  expect(await sent()).toEqual(["host check"]);
});

it("drops a check that waits when the sign-in that asked for it ends", async () => {
  const { state, store, sent } = world();
  await store.refresh({ force: true });
  store.checkHostPlan();
  expect(await sent()).toEqual(["host check"]);
  // Account 1's plan changes: its check waits for the 10 seconds to end.
  state.plan = planAt(2);
  await store.refresh({ force: true });

  // Account 2 signs in before they end. Nothing of account 1 is sent for it.
  state.session = { accountId: "account-2" };
  store.accountChanged();
  expect(await sent(60_000)).toEqual([]);

  // The same holds when the store has not heard of the change yet.
  state.plan = planAt(3);
  await store.refresh({ force: true });
  state.plan = planAt(4);
  await store.refresh({ force: true });
  expect(await sent()).toEqual(["host check"]);
  state.plan = planAt(5);
  await store.refresh({ force: true });
  state.session = { accountId: "account-1" };
  expect(await sent(60_000)).toEqual([]);
});

it("tells a server that knows no plans nothing", async () => {
  const { state, store, surroundings, sent } = world();
  state.hostKnowsPlans = false;
  await store.refresh({ force: true });
  state.plan = planAt(2, { status: "paid" });
  await store.refresh({ force: true });
  store.checkHostPlan();
  expect(await store.purchases.buy("pro", surroundings)).toBe(true);
  store.purchaseReturned(PURCHASE);
  store.purchaseRecorded();
  expect(await sent(60_000)).toEqual(["purchase link"]);
});

it("while the relay does not bill only a screen's check reaches this computer's server", async () => {
  const { store, surroundings, sent } = world({ billing: "off" });
  await store.refresh();
  // A screen asks only when the computer is paused: it comes back sooner when it asks now.
  store.checkHostPlan();
  expect(await sent()).toEqual(["host check"]);
  store.purchaseReturned(PURCHASE);
  store.purchaseRecorded();
  expect(await store.purchases.buy("pro", surroundings)).toBe(false);
  expect(await sent(60_000)).toEqual([]);
});

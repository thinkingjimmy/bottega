/**
 * [INPUT]: createHostPlanCheck with a request the test counts, and createConnectPlanStore over a relay the test answers, both on fake timers.
 * [OUTPUT]: Checks how often this computer's server is told to check its plan (once in 10 seconds, a request inside them once at their end, nothing after a failure), at which moments the plan store tells it (the plan's version or status changes, the relay made a purchase link, the buyer comes back, a screen asks), and that nothing is told while the relay does not bill.
 * [POS]: Unit tests for hostPlanCheck.ts and for the moments connectPlanStore.ts gives it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, type RelayClientPlanResponse } from "@t3tools/contracts";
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
    /** Every request to the relay and to this computer's server, in the order they were sent. */
    log: [] as Array<string>,
  };
  const session = { accountId: "account-1" };
  const store = createConnectPlanStore({
    now,
    session: () => session,
    readPlan: async () => state.plan,
    readPurchaseStatus: async () => ({ state: "pending" }),
    loadPurchase: () => null,
    savePurchase: () => undefined,
    clearPurchase: () => undefined,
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
  });
  store.subscribe(() => undefined);
  const surroundings: PurchaseSurroundings = {
    thisEnvironmentId: HERE,
    locale: "en",
    reservePage: () => ({ open: async () => undefined, cancel: () => undefined }),
    turnOffThisComputer: async () => ({ ok: true }),
    turnOffOtherComputer: async () => ({ ok: true }),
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

it("sends one check in 10 seconds, and a request inside them once at their end", async () => {
  let sends = 0;
  let allowed = true;
  const check = createHostPlanCheck({
    now,
    // The server gave no answer: nothing is thrown, and nothing is sent again for it.
    send: async () => {
      sends += 1;
      throw new Error("no answer");
    },
    allowed: () => allowed,
  });

  check.request();
  check.request();
  check.request();
  await vi.advanceTimersByTimeAsync(HOST_PLAN_CHECK_INTERVAL_MS - 1);
  expect(sends).toBe(1);
  // The requests inside the 10 seconds are one request at their end.
  await vi.advanceTimersByTimeAsync(1);
  expect(sends).toBe(2);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sends).toBe(2);

  // After a quiet time a request is sent at once.
  check.request();
  await vi.advanceTimersByTimeAsync(0);
  expect(sends).toBe(3);

  // A request that waits is dropped when the relay says meanwhile that it does not bill.
  check.request();
  allowed = false;
  await vi.advanceTimersByTimeAsync(60_000);
  check.request();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sends).toBe(3);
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

  store.purchaseReturned(PURCHASE);
  expect(await sent(HOST_PLAN_CHECK_INTERVAL_MS)).toEqual(["host check"]);

  store.checkHostPlan();
  expect(await sent(HOST_PLAN_CHECK_INTERVAL_MS)).toEqual(["host check"]);
});

it("tells this computer's server nothing while the relay does not bill", async () => {
  const { store, surroundings, sent } = world({ billing: "off" });
  await store.refresh();
  store.checkHostPlan();
  store.purchaseReturned(PURCHASE);
  expect(await store.purchases.buy("pro", surroundings)).toBe(false);
  expect(await sent(60_000)).toEqual([]);
});

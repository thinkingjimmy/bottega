/**
 * [INPUT]: createConnectPlanStore with ports the test controls: a sign-in that can end and begin again, a relay whose answers about the plan, the prices and a purchase link can wait, the record of the waiting purchase with its change notice, and what the client remembers about billing.
 * [OUTPUT]: Checks what the store adds to its watch and its purchase flow: "the relay does not bill" holds for an hour and is not turned back by a late answer; nothing more is asked within it; surfaces that follow the decision are told when it changes; and a purchase link that arrives late is not opened for a sign-in that ended, for billing that went off, or beside a payment that another window began to wait for.
 * [POS]: Unit tests for connectPlanStore.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  RelayClientPlanResponse,
  RelayPublicOffersResponse,
} from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";

import type { ConnectPlan, PendingPlanPurchase } from "./connectPlan.ts";
import { BILLING_OFF_HOLD_MS, createConnectPlanStore } from "./connectPlanStore.ts";
import type { PurchaseSession, PurchaseSurroundings } from "./connectPurchaseFlow.ts";

const HERE = EnvironmentId.make("here");
const URL = "https://pay.example.test/checkout";
/** Invented amounts: the prices are the billing service's. */
const offers = [
  { offer: "basic", name: "Basic", currency: "USD", amountMinor: 1234 },
  { offer: "pro", name: "Pro", currency: "USD", amountMinor: 5678 },
] as const;
const PLAN: ConnectPlan = {
  billing: "on",
  status: "trial",
  plan: null,
  limit: 3,
  trialEndsAt: null,
  validUntil: null,
  expiredAt: null,
  version: 7,
  computersOn: [{ environmentId: HERE, name: "MacBook Pro" }],
  offers,
};
const OFF: RelayClientPlanResponse = { billing: "off" };

/** The sign-in, the relay, the client's storage and the browser, as one store sees them. */
function world() {
  const state = {
    now: 0,
    session: { accountId: "account-1" } as PurchaseSession | null,
    /** The relay's answer about the plan; a promise lets the test decide when. */
    plan: PLAN as RelayClientPlanResponse | null | Promise<RelayClientPlanResponse | null>,
    offers: { billing: "on", offers } as
      | RelayPublicOffersResponse
      | null
      | Promise<RelayPublicOffersResponse | null>,
    link: URL as string | null | Promise<string | null>,
    /** The record of waiting purchases, which every window of the client reads. */
    saved: new Map<string, Record<string, PendingPlanPurchase>>(),
    /** What the client keeps about billing for its next start. */
    remembered: true,
    planReads: 0,
    offerReads: 0,
    purchaseReads: 0,
    /** How often a surface that follows the billing decision was told. */
    billingChanges: 0,
    log: [] as Array<unknown>,
  };
  const purchaseListeners = new Set<() => void>();
  /** Resolves when the store has asked the relay for a purchase link. */
  const linkAsked = Promise.withResolvers<void>();
  const store = createConnectPlanStore({
    now: () => state.now,
    session: () => state.session,
    readPlan: async () => {
      state.planReads += 1;
      return state.plan;
    },
    readPurchaseStatus: async () => {
      state.purchaseReads += 1;
      return { state: "pending" };
    },
    loadPurchases: (accountId) => Object.values(state.saved.get(accountId) ?? {}),
    savePurchase: (accountId, purchase) =>
      void state.saved.set(accountId, {
        ...state.saved.get(accountId),
        [purchase.purchaseId]: purchase,
      }),
    clearPurchase: (accountId, purchaseId) => {
      const account = state.saved.get(accountId);
      if (!account) return;
      const { [purchaseId]: _ended, ...rest } = account;
      state.saved.set(accountId, rest);
    },
    loadReturns: () => [],
    saveReturn: () => undefined,
    clearReturn: () => undefined,
    subscribePurchases: (listener) => {
      purchaseListeners.add(listener);
      return () => void purchaseListeners.delete(listener);
    },
    readAccountComputers: async () => [HERE],
    createPurchaseLink: async (payload) => {
      state.log.push({ link: payload.offer });
      linkAsked.resolve();
      return state.link;
    },
    createOrdersLink: async () => state.link,
    report: (report) => void state.log.push({ report }),
    readOffers: async () => {
      state.offerReads += 1;
      return state.offers;
    },
    billingWasOn: () => state.remembered,
    rememberBilling: (on) => {
      state.remembered = on;
    },
  });
  store.subscribe(() => undefined);
  store.subscribeBilling(() => {
    state.billingChanges += 1;
  });
  const surroundings: PurchaseSurroundings = {
    thisEnvironmentId: HERE,
    locale: "en",
    reservePage: () => ({
      open: async (url) => void state.log.push({ pageOpened: url }),
      cancel: () => void state.log.push("page closed"),
    }),
    turnOffThisComputer: async () => ({ relayTurnedOff: true }),
    turnOffOtherComputer: async () => ({ relayTurnedOff: true }),
  };
  /** Another window of the client wrote the record. */
  const otherWindowSaved = (accountId: string, purchase: PendingPlanPurchase) => {
    state.saved.set(accountId, {
      ...state.saved.get(accountId),
      [purchase.purchaseId]: purchase,
    });
    for (const listener of purchaseListeners) listener();
  };
  /** A purchase of Pro whose link the relay has been asked for and has not answered. */
  const buyingWithLinkOnItsWay = async () => {
    await store.refresh();
    const link = Promise.withResolvers<string | null>();
    state.link = link.promise;
    const buying = store.purchases.buy("pro", surroundings);
    await linkAsked.promise;
    state.log.length = 0;
    return { buying, link };
  };
  return { state, store, surroundings, otherWindowSaved, buyingWithLinkOnItsWay };
}

it("follows the relay's answers about billing, and tells the surfaces that follow it", async () => {
  const { state, store } = world();
  // Before any answer: what the client remembers.
  expect(store.billingOn()).toBe(true);
  expect(await store.refresh()).toEqual(PLAN);
  expect(store.billingOn()).toBe(true);
  // The same answer again is no change.
  expect(state.billingChanges).toBe(1);
  await store.readOffers();
  expect(state.billingChanges).toBe(1);

  // Nobody is signed in, and the sign-in page reads the prices: the relay does not bill.
  state.session = null;
  store.accountChanged();
  state.offers = { billing: "off", offers: [] };
  expect(await store.readOffers()).toEqual({ billing: "off", offers: [] });
  expect(store.billingOn()).toBe(false);
  expect(state.billingChanges).toBe(2);
  expect(state.remembered).toBe(false);
});

it("takes that the relay does not bill for an hour, and asks nothing more within it", async () => {
  const { state, store, surroundings } = world();
  // The first account's plan is on its way and will say that the relay bills.
  const late = Promise.withResolvers<RelayClientPlanResponse | null>();
  state.plan = late.promise;
  const first = store.refresh();
  // Meanwhile the relay says that it does not bill.
  state.offers = { billing: "off", offers: [] };
  await store.readOffers();
  expect(store.billingOn()).toBe(false);

  late.resolve(PLAN);
  // The late answer does not turn billing on again, and no screen shows its plan.
  expect(await first).toBeNull();
  expect(store.billingOn()).toBe(false);
  expect(state.remembered).toBe(false);
  expect(store.getState().plan).toEqual(OFF);

  // Nothing is asked after that: not for this account, not for the next, not for the prices.
  const asked = { plans: state.planReads, offers: state.offerReads };
  state.plan = PLAN;
  state.offers = { billing: "on", offers };
  expect(await store.refresh({ force: true })).toBeNull();
  state.session = { accountId: "account-2" };
  store.accountChanged();
  expect(await store.refresh({ force: true })).toBeNull();
  expect(await store.readOffers()).toEqual({ billing: "off", offers: [] });
  store.purchaseReturned("q_abcdefghijklmnopqrstuvwx");
  expect(await store.purchases.buy("pro", surroundings)).toBe(false);
  expect({ plans: state.planReads, offers: state.offerReads }).toEqual(asked);
  expect(state.purchaseReads).toBe(0);
  expect(store.getState().plan).toEqual(OFF);
});

it("asks again after the hour, and the answer decides what the relay does", async () => {
  const { state, store } = world();
  state.offers = { billing: "off", offers: [] };
  await store.readOffers();
  expect(store.billingOn()).toBe(false);

  // Within the hour a screen opens: the hold answers without a request, and that answer
  // does not stamp the freshness — the first ordinary refresh after the hour asks again.
  const opened = await store.refresh();
  expect(opened).toBeNull();
  expect(state.planReads).toBe(0);

  // The hour passes with the screen closed: nothing asks by a timer.
  state.now += BILLING_OFF_HOLD_MS;
  expect({ plans: state.planReads, offers: state.offerReads }).toEqual({ plans: 0, offers: 1 });

  // A screen that would ask anyway asks again — an ordinary refresh, without force: the
  // relay bills meanwhile, and the plan shows.
  state.plan = PLAN;
  expect(await store.refresh()).toEqual(PLAN);
  expect(store.billingOn()).toBe(true);
  expect(state.planReads).toBe(1);

  // Off again, and the hour passes: the relay still does not bill, so the hour starts over.
  state.plan = OFF;
  state.now += 10_000;
  await store.refresh({ force: true });
  expect(store.billingOn()).toBe(false);
  state.now += BILLING_OFF_HOLD_MS;
  state.offers = { billing: "off", offers: [] };
  const offerReads = state.offerReads;
  expect(await store.readOffers()).toEqual({ billing: "off", offers: [] });
  expect(state.offerReads).toBe(offerReads + 1);
  // The fresh "off" holds again: nothing is asked within the new hour.
  state.plan = PLAN;
  const planReadsAfter = state.planReads;
  expect(await store.refresh({ force: true })).toBeNull();
  expect(state.planReads).toBe(planReadsAfter);
});

it("a late 'on' of a request sent before the newest 'off' does not turn billing back on", async () => {
  const { state, store } = world();
  state.offers = { billing: "off", offers: [] };
  await store.readOffers();
  expect(store.billingOn()).toBe(false);

  // The hour passes, and two overlapping asks go out before either answers.
  state.now += BILLING_OFF_HOLD_MS;
  const first = Promise.withResolvers<RelayPublicOffersResponse | null>();
  const second = Promise.withResolvers<RelayPublicOffersResponse | null>();
  state.offers = first.promise;
  const readFirst = store.readOffers();
  state.offers = second.promise;
  const readSecond = store.readOffers();

  // The first answers "off": the hour starts over. The second was sent before that answer,
  // so its late "on" is not the relay's word of now and changes nothing — also not after a
  // pause lifted the hold: it is no answer at all, at the offers site and at the plan site.
  first.resolve({ billing: "off", offers: [] });
  await readFirst;
  store.checkHostPlan();
  second.resolve({ billing: "on", offers });
  expect(await readSecond).toBeNull();
  expect(store.billingOn()).toBe(false);
  expect(state.remembered).toBe(false);

  state.now += BILLING_OFF_HOLD_MS;
  const planAnswer = Promise.withResolvers<RelayClientPlanResponse | null>();
  state.plan = planAnswer.promise;
  const readPlan = store.refresh({ force: true });
  // Sent before the newest "off", answered after it: no answer at all.
  state.offers = { billing: "off", offers: [] };
  await store.readOffers();
  planAnswer.resolve(PLAN);
  expect(await readPlan).toBeNull();
  expect(store.billingOn()).toBe(false);
  expect(store.getState().plan).not.toEqual(PLAN);
});

it("a paused computer lifts what is left of the hour", async () => {
  const { state, store } = world();
  // An "on" answer, then an "off" within its five seconds: the "off" ends the stamp, so
  // nothing of the "on" answer's freshness survives it.
  state.plan = PLAN;
  await store.refresh();
  state.plan = OFF;
  await store.refresh({ force: true });
  expect(store.billingOn()).toBe(false);
  const planReads = state.planReads;

  // Well within the hour: a screen with a paused computer asks for the host's plan check.
  state.now += 10 * 60_000;
  store.checkHostPlan();
  // The next ordinary refresh asks the relay again, and its answer turns billing back on.
  state.plan = PLAN;
  expect(await store.refresh()).toEqual(PLAN);
  expect(state.planReads).toBe(planReads + 1);
  expect(store.billingOn()).toBe(true);
});

it("takes the plan off an open screen when the prices say that the relay does not bill", async () => {
  const { state, store } = world();
  await store.refresh();
  expect(store.getState().plan).toEqual(PLAN);
  state.offers = { billing: "off", offers: [] };
  const shown = new Promise<void>((resolve) => store.subscribe(resolve));
  await store.readOffers();
  // The decision reaches the screen without another request for the plan.
  await shown;
  expect(store.getState().plan).toEqual(OFF);
  expect(state.planReads).toBe(1);
});

it("does not open a purchase link that arrives after the relay said that it does not bill", async () => {
  const { state, store, buyingWithLinkOnItsWay } = world();
  const { buying, link } = await buyingWithLinkOnItsWay();
  state.plan = OFF;
  await store.refresh({ force: true });
  link.resolve(URL);
  expect(await buying).toBe(false);
  expect(state.log).toEqual(["page closed"]);
});

it("does not open a purchase link that arrives after the account signed out and in again", async () => {
  const { state, store, buyingWithLinkOnItsWay } = world();
  const { buying, link } = await buyingWithLinkOnItsWay();
  state.session = null;
  store.accountChanged();
  state.session = { accountId: "account-1" };
  store.accountChanged();
  link.resolve(URL);
  expect(await buying).toBe(false);
  expect(state.log).toEqual(["page closed"]);
  expect(store.purchases.getState()).toMatchObject({ accountId: "account-1", opening: null });
});

it("does not open a purchase link beside a payment that another window began to wait for", async () => {
  const { state, store, otherWindowSaved, buyingWithLinkOnItsWay } = world();
  const { buying, link } = await buyingWithLinkOnItsWay();
  otherWindowSaved("account-1", { purchaseId: "purchase-1", since: 0 });
  expect(store.getState().purchase).not.toBeNull();
  link.resolve(URL);
  expect(await buying).toBe(false);
  expect(state.log).toEqual(["page closed"]);
});

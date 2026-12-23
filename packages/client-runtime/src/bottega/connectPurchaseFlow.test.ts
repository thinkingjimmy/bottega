/**
 * [INPUT]: createConnectPurchaseFlow with ports the test controls: a sign-in that can end and begin again, a plan and a listing of computers that the relay answers anew, billing that can go off, a payment that can begin to wait, a relay whose link can wait or fail, a browser that can refuse a page, and computers whose turn-off can fail in each way.
 * [OUTPUT]: Checks the rules of one purchase: every click that can end in a checkout takes the page before anything else, and the page is closed when the purchase stops; the plan and the listing of now decide the offer, the keep step, the computers and whether this computer is named; a keep step that would do more than it said is shown again; a purchase that stops after a turn-off names the computers that are off or may be off; the checkout opens only when the relay confirmed each turn-off; one purchase runs at a time; and nothing is turned off or opened for a sign-in that ended, for billing that went off, or beside a payment that waits.
 * [POS]: Unit tests for connectPurchaseFlow.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import type { ConnectPlan } from "./connectPlan.ts";
import {
  createConnectPurchaseFlow,
  type PurchaseSession,
  type PurchaseSurroundings,
  type PurchaseTurnOffResult,
} from "./connectPurchaseFlow.ts";

const HERE = EnvironmentId.make("here");
const STUDIO = EnvironmentId.make("studio");
const MINI = EnvironmentId.make("mini");
const here = { environmentId: HERE, name: "MacBook Pro" };
const studio = { environmentId: STUDIO, name: "Studio Mac" };
const mini = { environmentId: MINI, name: "Mac mini" };
const URL = "https://pay.example.test/checkout";
/** Invented amounts: the prices are the billing service's. */
const offers = [
  { offer: "basic", name: "Basic", currency: "USD", amountMinor: 1234 },
  { offer: "pro", name: "Pro", currency: "USD", amountMinor: 5678 },
  { offer: "upgrade-pro", name: "Upgrade to Pro", currency: "USD", amountMinor: 321 },
] as const;

const plan = (overrides: Partial<ConnectPlan> = {}): ConnectPlan => ({
  billing: "on",
  status: "trial",
  plan: null,
  limit: 3,
  trialEndsAt: null,
  validUntil: null,
  expiredAt: null,
  version: 7,
  computersOn: [here],
  offers,
  ...overrides,
});

/** The sign-in, the relay, the browser and the account's computers, as one flow sees them. */
function world(known: ConnectPlan | null = plan()) {
  const state = {
    session: { accountId: "account-1" } as PurchaseSession | null,
    /** The plan the screens last read. */
    known,
    /** The plan the relay answers now; null while it gives none. */
    fresh: known,
    /** The account's computers as the relay lists them now; null while it gives no listing. */
    listed: [HERE, STUDIO, MINI] as ReadonlyArray<EnvironmentId> | null,
    billingOff: false,
    paymentWaits: false,
    /** The browser lets the app open a page. */
    pages: true,
    /** The link the relay answers; a promise lets the test decide when. */
    link: URL as string | null | Promise<string | null>,
    /** How the turn-off of a computer ends when it does not simply work. */
    turnOffs: new Map<EnvironmentId, PurchaseTurnOffResult>(),
    /** While set, the listing of the computers waits for it. */
    holdListing: null as Promise<void> | null,
    /** Everything that happened, in order. */
    log: [] as Array<unknown>,
  };
  /** Resolves when the flow has asked the relay for a purchase link. */
  const linkAsked = Promise.withResolvers<void>();
  const turnOff = (how: string) => async (environmentId: EnvironmentId) => {
    state.log.push({ [how]: environmentId });
    const result = state.turnOffs.get(environmentId) ?? { relayTurnedOff: true };
    // The relay's listing follows a turn-off that the relay took.
    if (result.relayTurnedOff === true && state.fresh !== null) {
      state.fresh = {
        ...state.fresh,
        computersOn: state.fresh.computersOn.filter(
          (computer) => computer.environmentId !== environmentId,
        ),
      };
    }
    return result;
  };
  const surroundings: PurchaseSurroundings = {
    thisEnvironmentId: HERE,
    locale: "en",
    reservePage: () => {
      if (!state.pages) return null;
      state.log.push("page taken");
      return {
        open: async (url) => void state.log.push({ pageOpened: url }),
        cancel: () => void state.log.push("page closed"),
      };
    },
    turnOffThisComputer: () => turnOff("thisTurnedOff")(HERE),
    turnOffOtherComputer: turnOff("otherTurnedOff"),
  };
  const flow = createConnectPurchaseFlow({
    session: () => state.session,
    plan: () => state.known,
    readPlan: async () => {
      state.log.push("plan read");
      state.known = state.fresh ?? state.known;
      return state.fresh;
    },
    readAccountComputers: async () => {
      if (state.holdListing !== null) await state.holdListing;
      return state.listed;
    },
    billingOff: () => state.billingOff,
    paymentWaits: () => state.paymentWaits,
    createPurchaseLink: async (payload) => {
      state.log.push({ link: payload });
      linkAsked.resolve();
      return state.link;
    },
    createOrdersLink: async (payload) => {
      state.log.push({ ordersLink: payload });
      return state.link;
    },
    checkoutOpened: () => void state.log.push("checkout watched"),
    report: (report) => void state.log.push({ report }),
  });
  /** What happened since the last look. */
  const happened = () => state.log.splice(0);
  return { state, flow, surroundings, happened, linkAsked: linkAsked.promise };
}

it("takes the page inside the click, then reads the plan of now and opens its checkout", async () => {
  const { flow, surroundings, happened } = world();
  expect(await flow.buy("pro", surroundings)).toBe(true);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { link: { offer: "pro", environmentId: HERE, locale: "en", seenVersion: 7 } },
    { pageOpened: URL },
    "checkout watched",
  ]);
  expect(flow.getState()).toMatchObject({ opening: null, keepStep: null });
});

it("goes only for the plan the user saw: a newer version stops, nothing is turned off, no link is made", async () => {
  // The account was paid in another window after the screen was drawn.
  const { state, flow, surroundings, happened } = world();
  state.fresh = plan({ version: 8 });
  expect(await flow.buy("pro", surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);

  // The same between the keep step and its confirmation: not one computer is turned off.
  const kept = world(plan({ computersOn: [here, studio, mini] }));
  await kept.flow.buy("basic", kept.surroundings);
  kept.happened();
  kept.state.fresh = plan({ version: 8, computersOn: [here, studio, mini] });
  expect(await kept.flow.keep(MINI, kept.surroundings)).toBe(false);
  expect(kept.happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);
  expect(kept.state.fresh?.computersOn).toHaveLength(3);
  expect(kept.flow.getState().keepStep).toBeNull();
});

it("names this computer only when the relay's listing of now has it for the account", async () => {
  const { state, flow, surroundings, happened } = world();
  // The computer left the account after the screen was drawn: the relay would refuse the link.
  state.listed = [STUDIO];
  await flow.buy("pro", surroundings);
  expect(happened()).toContainEqual({ link: { offer: "pro", locale: "en", seenVersion: 7 } });

  // Without a listing nobody can say, so the computer is not named.
  state.listed = null;
  await flow.buy("pro", surroundings);
  expect(happened()).toContainEqual({ link: { offer: "pro", locale: "en", seenVersion: 7 } });
});

it("stops at a refused page with one message, before anything is asked or turned off", async () => {
  const { state, flow, surroundings, happened } = world(
    plan({ computersOn: [here, studio, mini] }),
  );
  state.pages = false;
  expect(await flow.buy("pro", surroundings)).toBe(false);
  expect(await flow.buy("basic", surroundings)).toBe(false);
  expect(happened()).toEqual([
    { report: { kind: "pop-up-blocked" } },
    { report: { kind: "pop-up-blocked" } },
  ]);

  // The step that turns computers off needs the page first as well.
  state.pages = true;
  await flow.buy("basic", surroundings);
  happened();
  state.pages = false;
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([{ report: { kind: "pop-up-blocked" } }]);
  expect(state.fresh?.computersOn).toHaveLength(3);
});

it("takes the page in every click, and closes it when the keep step comes first", async () => {
  // The screen last saw two computers on; a third was turned on since.
  const { state, flow, surroundings, happened } = world(plan({ computersOn: [here, studio] }));
  state.fresh = plan({ computersOn: [here, studio, mini] });
  expect(await flow.buy("basic", surroundings)).toBe(false);
  // The page is taken before the plan is read, and closed: the choice has its own click.
  expect(happened()).toEqual(["page taken", "plan read", "page closed"]);
  expect(flow.getState().keepStep).toEqual({
    choices: [here, studio, mini],
    preselected: HERE,
    turnOffOthersNow: true,
  });

  expect(await flow.keep(MINI, surroundings)).toBe(true);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    // This computer goes off through the account's own action, the other one through the relay.
    { thisTurnedOff: HERE },
    { otherTurnedOff: STUDIO },
    {
      link: {
        offer: "basic",
        environmentId: HERE,
        keepEnvironmentId: MINI,
        locale: "en",
        seenVersion: 7,
      },
    },
    { pageOpened: URL },
    "checkout watched",
  ]);
  expect(flow.getState().keepStep).toBeNull();

  // The screen saw two computers on and one is on now: the page of this click is the one
  // that opens, because no later moment may take one.
  const shrunk = world(plan({ computersOn: [here, studio] }));
  shrunk.state.fresh = plan({ computersOn: [here] });
  expect(await shrunk.flow.buy("basic", shrunk.surroundings)).toBe(true);
  expect(shrunk.happened()).toEqual([
    "page taken",
    "plan read",
    { link: { offer: "basic", environmentId: HERE, locale: "en", seenVersion: 7 } },
    { pageOpened: URL },
    "checkout watched",
  ]);
});

it("stops with one message when the plan of now cannot be read", async () => {
  const { state, flow, surroundings, happened } = world(
    plan({ computersOn: [here, studio, mini] }),
  );
  // The screens still hold an older plan; it is not taken for the plan of now.
  state.fresh = null;
  expect(await flow.buy("pro", surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-failed" } },
  ]);

  // The same in the step that turns computers off: the step stays for another try.
  state.fresh = state.known;
  await flow.buy("basic", surroundings);
  happened();
  state.fresh = null;
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-failed" } },
  ]);
  expect(flow.getState().keepStep?.choices).toEqual([here, studio, mini]);
});

it("buys only the offer the user saw, at the price they saw", async () => {
  // The account became Pro in another window: the upgrade is no longer offered.
  const upgraded = world(plan({ status: "paid", plan: "basic", limit: 1 }));
  upgraded.state.fresh = plan({
    status: "paid",
    plan: "pro",
    version: 8,
    offers: offers.filter(({ offer }) => offer !== "upgrade-pro"),
  });
  expect(await upgraded.flow.buy("upgrade-pro", upgraded.surroundings)).toBe(false);
  expect(upgraded.happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);

  // The price changed between the keep step and its confirmation: nothing is turned off.
  const repriced = world(plan({ computersOn: [here, studio, mini] }));
  await repriced.flow.buy("basic", repriced.surroundings);
  repriced.happened();
  repriced.state.fresh = plan({
    computersOn: [here, studio, mini],
    offers: offers.map((offer) =>
      offer.offer === "basic" ? { ...offer, amountMinor: offer.amountMinor + 1 } : offer,
    ),
  });
  expect(await repriced.flow.keep(MINI, repriced.surroundings)).toBe(false);
  expect(repriced.happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);
  // The dialog goes back to the plans, which now show the plan of now.
  expect(repriced.flow.getState().keepStep).toBeNull();
  expect(repriced.state.fresh?.computersOn).toHaveLength(3);

  // The same offer in another spelling of the currency is the same offer.
  const spelled = world();
  spelled.state.fresh = plan({
    offers: offers.map((offer) => ({ ...offer, currency: "usd" })),
  });
  expect(await spelled.flow.buy("pro", spelled.surroundings)).toBe(true);
});

it("shows the keep step again when the plan of now would do more than the step said", async () => {
  // A paid account: the step says that nothing changes before the new year.
  const ended = world(plan({ status: "paid", plan: "pro", computersOn: [here, studio] }));
  await ended.flow.buy("basic", ended.surroundings);
  expect(ended.flow.getState().keepStep?.turnOffOthersNow).toBe(false);
  ended.happened();
  // The plan ended meanwhile: the other computer would go off now.
  ended.state.fresh = plan({ status: "expired", computersOn: [here, studio] });
  expect(await ended.flow.keep(STUDIO, ended.surroundings)).toBe(false);
  expect(ended.happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);
  expect(ended.flow.getState().keepStep).toMatchObject({
    choices: [here, studio],
    turnOffOthersNow: true,
  });
  // The user saw the new step and confirms it: now it acts.
  expect(await ended.flow.keep(STUDIO, ended.surroundings)).toBe(true);
  expect(ended.happened()).toContainEqual({ thisTurnedOff: HERE });

  // A computer was turned on after the step was drawn: it is not turned off unseen.
  const added = world(plan({ computersOn: [here, studio] }));
  await added.flow.buy("basic", added.surroundings);
  added.happened();
  added.state.fresh = plan({ computersOn: [here, studio, mini] });
  expect(await added.flow.keep(HERE, added.surroundings)).toBe(false);
  expect(added.happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);
  expect(added.flow.getState().keepStep?.choices).toEqual([here, studio, mini]);

  // The computer the user chose went off meanwhile: nothing is turned off for it.
  const gone = world(plan({ computersOn: [here, studio, mini] }));
  await gone.flow.buy("basic", gone.surroundings);
  gone.state.fresh = plan({ computersOn: [here, studio] });
  gone.happened();
  expect(await gone.flow.keep(MINI, gone.surroundings)).toBe(false);
  expect(gone.happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);
  expect(gone.flow.getState().keepStep?.choices).toEqual([here, studio]);

  // Fewer computers than the step listed is not more than it said: the purchase goes on.
  const fewer = world(plan({ computersOn: [here, studio, mini] }));
  await fewer.flow.buy("basic", fewer.surroundings);
  fewer.state.fresh = plan({ computersOn: [here, mini] });
  fewer.happened();
  expect(await fewer.flow.keep(MINI, fewer.surroundings)).toBe(true);
  expect(fewer.happened()).toContainEqual({ thisTurnedOff: HERE });
});

it("keeps a paid account's computers on until the new year", async () => {
  const { flow, surroundings, happened } = world(
    plan({ status: "paid", plan: "pro", computersOn: [here, studio] }),
  );
  await flow.buy("basic", surroundings);
  happened();
  // The choice travels with the purchase, and nothing goes off.
  expect(await flow.keep(STUDIO, surroundings)).toBe(true);
  expect(happened().filter((entry) => typeof entry !== "string")).toEqual([
    {
      link: {
        offer: "basic",
        environmentId: HERE,
        keepEnvironmentId: STUDIO,
        locale: "en",
        seenVersion: 7,
      },
    },
    { pageOpened: URL },
  ]);
});

it("names the computers that are off when the purchase stops after a turn-off", async () => {
  const { state, flow, surroundings, happened } = world(
    plan({ computersOn: [here, studio, mini] }),
  );
  await flow.buy("basic", surroundings);
  happened();

  // The first turn-off fails before the relay was asked: nothing is off, and the step names the computer.
  state.turnOffs.set(HERE, { relayTurnedOff: false });
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual(["page taken", "plan read", { thisTurnedOff: HERE }, "page closed"]);
  expect(flow.getState()).toMatchObject({ opening: null, failedComputer: "MacBook Pro" });

  // A later turn-off fails: the first computer stays off, and the user is told which.
  state.turnOffs = new Map([[STUDIO, { relayTurnedOff: false }]]);
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { thisTurnedOff: HERE },
    { otherTurnedOff: STUDIO },
    "page closed",
    "plan read",
    { report: { kind: "computers-off", computers: ["MacBook Pro"], maybeOff: [] } },
  ]);
  // The step lists the computers that are still on.
  expect(flow.getState()).toMatchObject({
    failedComputer: null,
    keepStep: { choices: [studio, mini] },
  });

  // The link fails after every turn-off: the same message, and one computer needs no choice.
  state.turnOffs.clear();
  state.link = null;
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { otherTurnedOff: STUDIO },
    { link: expect.objectContaining({ keepEnvironmentId: MINI }) },
    "page closed",
    "plan read",
    { report: { kind: "computers-off", computers: ["Studio Mac"], maybeOff: [] } },
  ]);
  expect(flow.getState().keepStep).toBeNull();

  // Without a turn-off, a failed link is the ordinary message.
  expect(await flow.buy("basic", surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { link: expect.objectContaining({ offer: "basic" }) },
    "page closed",
    { report: { kind: "page-failed" } },
  ]);
});

it.each<[string, PurchaseTurnOffResult, ReadonlyArray<unknown>]>([
  // The computer is named only as the failed one: nothing the relay released is reported.
  [
    "the relay was not told",
    { relayTurnedOff: false },
    ["page taken", "plan read", { thisTurnedOff: HERE }, "page closed"],
  ],
  // The plan of now still lists the computer, so the lost answer settles to nothing off.
  [
    "the relay's answer was lost",
    {},
    ["page taken", "plan read", { thisTurnedOff: HERE }, "page closed", "plan read"],
  ],
])(
  "opens no checkout for a computer that is off only by its own word: %s",
  async (_, withdrawn, expected) => {
    const { state, flow, surroundings, happened } = world(
      plan({ computersOn: [here, studio, mini] }),
    );
    await flow.buy("basic", surroundings);
    happened();
    // A paused computer withdrew its choice itself; the relay still counts it in the plan.
    state.turnOffs.set(HERE, withdrawn);
    expect(await flow.keep(MINI, surroundings)).toBe(false);
    // No further computer is turned off and no link is asked for.
    expect(happened()).toEqual(expected);
    expect(flow.getState()).toMatchObject({ failedComputer: "MacBook Pro" });
  },
);

it("settles a turn-off that nobody can speak for by the plan of now, or says that the computer may be off", async () => {
  // The relay's answer was lost. The plan of now does not list the computer: it is off.
  const took = world(plan({ computersOn: [here, studio, mini] }));
  await took.flow.buy("basic", took.surroundings);
  const lost = async () => {
    took.state.fresh = plan({ computersOn: [studio, mini] });
    return {};
  };
  took.happened();
  await took.flow.keep(MINI, { ...took.surroundings, turnOffThisComputer: lost });
  expect(took.happened()).toContainEqual({
    report: { kind: "computers-off", computers: ["MacBook Pro"], maybeOff: [] },
  });

  // The plan of now still lists the computer: nothing is off, and the step names the failure.
  const kept = world(plan({ computersOn: [here, studio, mini] }));
  await kept.flow.buy("basic", kept.surroundings);
  kept.state.turnOffs.set(HERE, {});
  kept.happened();
  await kept.flow.keep(MINI, kept.surroundings);
  expect(kept.happened()).toEqual([
    "page taken",
    "plan read",
    { thisTurnedOff: HERE },
    "page closed",
    "plan read",
  ]);
  expect(kept.flow.getState()).toMatchObject({
    failedComputer: "MacBook Pro",
    keepStep: { choices: [here, studio, mini] },
  });

  // The plan cannot be read either: the computer may be off, and the user hears that.
  const unknown = world(plan({ computersOn: [here, studio, mini] }));
  await unknown.flow.buy("basic", unknown.surroundings);
  unknown.happened();
  const failing = async () => {
    unknown.state.fresh = null;
    return {};
  };
  await unknown.flow.keep(MINI, { ...unknown.surroundings, turnOffThisComputer: failing });
  expect(unknown.happened()).toContainEqual({
    report: { kind: "computers-off", computers: [], maybeOff: ["MacBook Pro"] },
  });
});

it("runs one purchase at a time, and none while a payment waits or billing is off", async () => {
  const { state, flow, surroundings, happened, linkAsked } = world();
  const link = Promise.withResolvers<string | null>();
  state.link = link.promise;
  const first = flow.buy("pro", surroundings);
  await linkAsked;
  expect(flow.getState().opening).toBe("pro");
  // A second entry does not even take a page.
  expect(await flow.buy("basic", surroundings)).toBe(false);
  link.resolve(URL);
  expect(await first).toBe(true);
  expect(happened().filter((entry) => entry === "page taken")).toHaveLength(1);

  state.paymentWaits = true;
  expect(await flow.buy("pro", surroundings)).toBe(false);
  expect(happened()).toEqual([]);
  // The orders are what a waiting payment leaves open.
  state.link = URL;
  await flow.openOrders(surroundings);
  expect(happened()).toEqual(["page taken", { ordersLink: { locale: "en" } }, { pageOpened: URL }]);

  // A relay that does not bill sells nothing and has no orders page.
  state.paymentWaits = false;
  state.billingOff = true;
  expect(await flow.buy("pro", surroundings)).toBe(false);
  await flow.openOrders(surroundings);
  expect(happened()).toEqual([]);
});

it("does not open a link that arrives late: for a sign-in that ended, for billing that went off, or beside a payment that began to wait", async () => {
  const late = async (change: (state: ReturnType<typeof world>["state"]) => void) => {
    const { state, flow, surroundings, happened, linkAsked } = world();
    const link = Promise.withResolvers<string | null>();
    state.link = link.promise;
    const buying = flow.buy("pro", surroundings);
    await linkAsked;
    change(state);
    flow.accountChanged();
    link.resolve(URL);
    expect(await buying).toBe(false);
    // The page is closed, and no message explains a purchase that is no longer this one.
    expect(happened()).toEqual([
      "page taken",
      "plan read",
      { link: expect.objectContaining({ offer: "pro" }) },
      "page closed",
    ]);
    return { state, flow, surroundings, happened };
  };

  // Another account signs in.
  const other = await late((state) => {
    state.session = { accountId: "account-2" };
  });
  expect(other.flow.getState()).toEqual({
    accountId: "account-2",
    opening: null,
    keepStep: null,
    failedComputer: null,
  });

  // The same account signs out and in again: the purchase of the first sign-in is over, and
  // the one the new sign-in starts is the only checkout that opens.
  const again = await late((state) => {
    state.session = { accountId: "account-1" };
  });
  again.state.link = URL;
  expect(await again.flow.buy("pro", again.surroundings)).toBe(true);
  expect(again.happened().filter((entry) => typeof entry === "object")).toEqual([
    { link: expect.objectContaining({ offer: "pro" }) },
    { pageOpened: URL },
  ]);

  // Another reading says that the relay does not bill.
  await late((state) => {
    state.billingOff = true;
  });

  // Another window of the account came back from a checkout: its payment waits.
  await late((state) => {
    state.paymentWaits = true;
  });

  // The screens show a newer plan meanwhile: the user agreed to the one they saw.
  {
    const { state, flow, surroundings, happened, linkAsked } = world();
    const link = Promise.withResolvers<string | null>();
    state.link = link.promise;
    const buying = flow.buy("pro", surroundings);
    await linkAsked;
    state.known = plan({ version: 8 });
    link.resolve(URL);
    expect(await buying).toBe(false);
    // The page is closed without opening, and the user is told that the plan moved.
    expect(happened()).toEqual([
      "page taken",
      "plan read",
      { link: expect.objectContaining({ offer: "pro" }) },
      "page closed",
      { report: { kind: "plan-changed" } },
    ]);
  }
});

it("leaves no choice of an earlier sign-in open", async () => {
  const { state, flow, surroundings, happened } = world(
    plan({ computersOn: [here, studio, mini] }),
  );
  await flow.buy("basic", surroundings);
  expect(flow.getState().keepStep).not.toBeNull();
  state.session = { accountId: "account-1" };
  flow.accountChanged();
  expect(flow.getState().keepStep).toBeNull();
  happened();
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([]);
});

it("turns no further computer off once the purchase is no longer the one that was started, and says which are off", async () => {
  const stoppedBy = async (change: (state: ReturnType<typeof world>["state"]) => void) => {
    const { state, flow, surroundings, happened } = world(
      plan({ computersOn: [here, studio, mini] }),
    );
    await flow.buy("basic", surroundings);
    happened();
    const turnOffThisComputer = async () => {
      // The change happens while the first computer turns off.
      change(state);
      return surroundings.turnOffThisComputer();
    };
    expect(await flow.keep(MINI, { ...surroundings, turnOffThisComputer })).toBe(false);
    return happened();
  };
  const report = { kind: "computers-off", computers: ["MacBook Pro"], maybeOff: [] };

  expect(
    await stoppedBy((state) => {
      state.session = { accountId: "account-2" };
    }),
  ).toEqual(["page taken", "plan read", { thisTurnedOff: HERE }, "page closed", { report }]);
  expect(
    await stoppedBy((state) => {
      state.billingOff = true;
    }),
  ).toEqual(["page taken", "plan read", { thisTurnedOff: HERE }, "page closed", { report }]);
  // The account is the same and still billed: the step shows the computers that are on now.
  expect(
    await stoppedBy((state) => {
      state.paymentWaits = true;
    }),
  ).toEqual([
    "page taken",
    "plan read",
    { thisTurnedOff: HERE },
    "page closed",
    "plan read",
    { report },
  ]);

  // The plan moves while the listing is still loading: nothing is turned off, no link is made.
  const { state, flow, surroundings, happened } = world(
    plan({ computersOn: [here, studio, mini] }),
  );
  await flow.buy("basic", surroundings);
  happened();
  const gate = Promise.withResolvers<void>();
  state.holdListing = gate.promise;
  const keeping = flow.keep(MINI, surroundings);
  // The reads began, and the account was paid in another window while the listing loads.
  state.known = plan({ version: 8, computersOn: [here, studio, mini] });
  gate.resolve();
  expect(await keeping).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    "page closed",
    { report: { kind: "plan-changed" } },
  ]);
  expect(state.fresh?.computersOn).toHaveLength(3);
});

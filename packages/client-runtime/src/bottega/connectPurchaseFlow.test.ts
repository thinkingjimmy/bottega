/**
 * [INPUT]: createConnectPurchaseFlow with ports the test controls: an account that can change, a plan that the relay answers anew, a relay whose link can wait or fail, a browser that can refuse a page, and computers whose turn-off can fail.
 * [OUTPUT]: Checks the rules of one purchase: the page is taken inside the click before anything else and nothing happens without it; the plan of now decides the keep step and the computers; this computer turns off through the account's own action and is named only as a computer of the account; a purchase that stops after a turn-off names the computers that are off; one purchase runs at a time, none while a payment waits, and none goes on for an account that left.
 * [POS]: Unit tests for connectPurchaseFlow.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import type { ConnectPlan } from "./connectPlan.ts";
import { createConnectPurchaseFlow, type PurchaseSurroundings } from "./connectPurchaseFlow.ts";

const HERE = EnvironmentId.make("here");
const STUDIO = EnvironmentId.make("studio");
const MINI = EnvironmentId.make("mini");
const here = { environmentId: HERE, name: "MacBook Pro" };
const studio = { environmentId: STUDIO, name: "Studio Mac" };
const mini = { environmentId: MINI, name: "Mac mini" };
const URL = "https://pay.example.test/checkout";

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
  offers: [],
  ...overrides,
});

/** The account, the relay, the browser and the account's computers, as one flow sees them. */
function world(known: ConnectPlan | null = plan()) {
  const state = {
    accountId: "account-1" as string | null,
    /** The plan the screens last read. */
    known,
    /** The plan the relay answers now; null while it gives none. */
    fresh: known,
    paymentWaits: false,
    /** The browser lets the app open a page. */
    pages: true,
    /** The link the relay answers; a promise lets the test decide when. */
    link: URL as string | null | Promise<string | null>,
    /** The computers whose turn-off fails. */
    stuck: new Set<EnvironmentId>(),
    /** Everything that happened, in order. */
    log: [] as Array<unknown>,
  };
  const turnOff = (how: string) => async (environmentId: EnvironmentId) => {
    state.log.push({ [how]: environmentId });
    const ok = !state.stuck.has(environmentId);
    // The relay's listing follows a turn-off.
    if (ok && state.fresh !== null) {
      state.fresh = {
        ...state.fresh,
        computersOn: state.fresh.computersOn.filter(
          (computer) => computer.environmentId !== environmentId,
        ),
      };
    }
    return { ok };
  };
  const surroundings: PurchaseSurroundings = {
    thisEnvironmentId: HERE,
    thisComputerInAccount: true,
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
    accountId: () => state.accountId,
    plan: () => state.known,
    readPlan: async () => {
      state.log.push("plan read");
      state.known = state.fresh ?? state.known;
      return state.fresh;
    },
    paymentWaits: () => state.paymentWaits,
    createPurchaseLink: async (payload) => {
      state.log.push({ link: payload });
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
  return { state, flow, surroundings, happened };
}

it("takes the page inside the click, then reads the plan of now and opens its checkout", async () => {
  const { state, flow, surroundings, happened } = world();
  state.fresh = plan({ version: 8 });
  expect(await flow.buy("pro", surroundings)).toBe(true);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { link: { offer: "pro", environmentId: HERE, locale: "en", seenVersion: 8 } },
    { pageOpened: URL },
    "checkout watched",
  ]);
  expect(flow.getState()).toMatchObject({ opening: null, keepStep: null });

  // A computer that the relay does not list for the account is not named: it would refuse the link.
  await flow.buy("upgrade-pro", { ...surroundings, thisComputerInAccount: false });
  expect(happened()).toContainEqual({
    link: { offer: "upgrade-pro", locale: "en", seenVersion: 8 },
  });
});

it("stops at a refused page with one message, before anything is asked or turned off", async () => {
  const { state, flow, surroundings, happened } = world(
    plan({ computersOn: [here, studio, mini] }),
  );
  state.pages = false;
  expect(await flow.buy("pro", surroundings)).toBe(false);
  expect(happened()).toEqual([{ report: { kind: "pop-up-blocked" } }]);

  // The step that turns computers off needs the page first as well.
  await flow.buy("basic", surroundings);
  expect(happened()).toEqual(["plan read"]);
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([{ report: { kind: "pop-up-blocked" } }]);
  expect(state.fresh?.computersOn).toHaveLength(3);
});

it("asks which computer to keep from the computers that are on now, turns the others off, then opens the checkout", async () => {
  // The screen last saw two computers on; a third was turned on since.
  const { state, flow, surroundings, happened } = world(plan({ computersOn: [here, studio] }));
  state.fresh = plan({ computersOn: [here, studio, mini] });
  expect(await flow.buy("basic", surroundings)).toBe(false);
  // This click opens no page: the choice comes first.
  expect(happened()).toEqual(["plan read"]);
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
});

it("goes by the plan of now when the screen's plan is older", async () => {
  // The screen saw one computer on, so the click took a page. Two are on now: the user chooses.
  const first = world(plan({ computersOn: [here] }));
  first.state.fresh = plan({ computersOn: [here, studio] });
  expect(await first.flow.buy("basic", first.surroundings)).toBe(false);
  expect(first.happened()).toEqual(["page taken", "plan read", "page closed"]);
  expect(first.flow.getState().keepStep?.choices).toEqual([here, studio]);

  // The computer the user chose went off meanwhile: nothing is turned off for it.
  const second = world(plan({ computersOn: [here, studio, mini] }));
  await second.flow.buy("basic", second.surroundings);
  second.state.fresh = plan({ computersOn: [here, studio] });
  second.happened();
  expect(await second.flow.keep(MINI, second.surroundings)).toBe(false);
  expect(second.happened()).toEqual(["page taken", "plan read", "page closed"]);
  expect(second.flow.getState().keepStep?.choices).toEqual([here, studio]);

  // A paid account keeps its computers until the new year: the choice travels, nothing goes off.
  const paid = world(plan({ status: "paid", plan: "pro", computersOn: [here, studio] }));
  await paid.flow.buy("basic", paid.surroundings);
  paid.happened();
  expect(await paid.flow.keep(STUDIO, paid.surroundings)).toBe(true);
  expect(paid.happened().filter((entry) => typeof entry !== "string")).toEqual([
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

  // The first turn-off fails: nothing is off, and the step names the computer.
  state.stuck.add(HERE);
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual(["page taken", "plan read", { thisTurnedOff: HERE }, "page closed"]);
  expect(flow.getState()).toMatchObject({ opening: null, failedComputer: "MacBook Pro" });

  // A later turn-off fails: the first computer stays off, and the user is told which and why.
  state.stuck = new Set([STUDIO]);
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { thisTurnedOff: HERE },
    { otherTurnedOff: STUDIO },
    "page closed",
    "plan read",
    { report: { kind: "computers-off", computers: ["MacBook Pro"] } },
  ]);
  // The step lists the computers that are still on.
  expect(flow.getState()).toMatchObject({
    failedComputer: null,
    keepStep: { choices: [studio, mini] },
  });

  // The link fails after every turn-off: the same message, and one computer needs no choice.
  state.stuck.clear();
  state.link = null;
  expect(await flow.keep(MINI, surroundings)).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { otherTurnedOff: STUDIO },
    { link: expect.objectContaining({ keepEnvironmentId: MINI }) },
    "page closed",
    "plan read",
    { report: { kind: "computers-off", computers: ["Studio Mac"] } },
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

it("runs one purchase at a time, and none while a payment waits", async () => {
  const { state, flow, surroundings, happened } = world();
  const link = Promise.withResolvers<string | null>();
  state.link = link.promise;
  const first = flow.buy("pro", surroundings);
  await Promise.resolve();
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
});

it("stops when another account signs in, and opens nothing for the account that left", async () => {
  const { state, flow, surroundings, happened } = world();
  const link = Promise.withResolvers<string | null>();
  state.link = link.promise;
  const buying = flow.buy("pro", surroundings);
  await Promise.resolve();
  await Promise.resolve();

  // The link arrives for an account that is no longer the one signed in.
  state.accountId = "account-2";
  flow.accountChanged();
  link.resolve(URL);
  expect(await buying).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { link: expect.objectContaining({ offer: "pro" }) },
    "page closed",
  ]);
  expect(flow.getState()).toEqual({
    accountId: "account-2",
    opening: null,
    keepStep: null,
    failedComputer: null,
  });

  // A choice that the last account left open is not the next account's.
  const basic = world(plan({ computersOn: [here, studio, mini] }));
  await basic.flow.buy("basic", basic.surroundings);
  expect(basic.flow.getState().keepStep).not.toBeNull();
  basic.state.accountId = "account-2";
  basic.flow.accountChanged();
  expect(basic.flow.getState().keepStep).toBeNull();
  basic.happened();
  expect(await basic.flow.keep(MINI, basic.surroundings)).toBe(false);
  expect(basic.happened()).toEqual([]);
});

it("turns no further computer off for an account that left, and says which are off", async () => {
  const { state, flow, surroundings, happened } = world(
    plan({ computersOn: [here, studio, mini] }),
  );
  await flow.buy("basic", surroundings);
  happened();
  const turnOffThisComputer = async () => {
    // The account changes while the first computer turns off.
    state.accountId = "account-2";
    return surroundings.turnOffThisComputer();
  };
  expect(await flow.keep(MINI, { ...surroundings, turnOffThisComputer })).toBe(false);
  expect(happened()).toEqual([
    "page taken",
    "plan read",
    { thisTurnedOff: HERE },
    "page closed",
    { report: { kind: "computers-off", computers: ["MacBook Pro"] } },
  ]);
});

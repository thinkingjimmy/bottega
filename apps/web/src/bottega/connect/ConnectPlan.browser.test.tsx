/**
 * [INPUT]: The plan parts of the Connect page (account line and button, notice, dialogs, sign-in line, the return from the checkout) over a plan store whose relay the test answers.
 * [OUTPUT]: Browser tests of the purchase interactions: Buy opens the checkout with this computer, the language and the plan's version; Basic with three computers on asks which one to keep, turns the others off and only then opens the checkout; a buyer who comes back sees the payment being confirmed until the relay recorded it; and nothing of it shows while the relay does not bill.
 * [POS]: Component browser test for Bottega Connect's plan screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import {
  EnvironmentId,
  type RelayClientPlanResponse,
  type RelayPlanPurchaseStatusResponse,
  type RelayPublicOffersResponse,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import type { RemoteControlTurnOffResult } from "~/bottega/access/AccessAccount";
import { act, fakeTimers, render } from "../../../test/render";
import { ConnectAccountPlanButton, ConnectAccountPlanLine } from "./ConnectAccountPlan";
import { ConnectPlanDialogs } from "./ConnectPlanDialogs";
import { ConnectPlanNotice } from "./ConnectPlanNotice";
import { createConnectPlanStore } from "./connectPlanStore";
import { ConnectSignInPlanLine } from "./ConnectSignInPlanLine";
import { ConnectPlanStoreContext, PlanPageContext, useConnectPlan } from "./useConnectPlan";
import { useConnectPurchaseReturn } from "./useConnectPurchaseReturn";

const HERE = EnvironmentId.make("here");
const STUDIO = EnvironmentId.make("studio");
const MINI = EnvironmentId.make("mini");
const CHECKOUT_URL = "https://pay.example.test/checkout";
const DAY_MS = 24 * 60 * 60_000;
/** The moment every test runs at: the days a plan has left are days from here. */
const NOW = Date.UTC(2026, 11, 20, 10);
/** The clock starts at that moment and runs on, so dialogs open and close as they do for a user. */
const atFixedDate = () => fakeTimers({ now: NOW, shouldAdvanceTime: true });

type Plan = Extract<RelayClientPlanResponse, { readonly billing: "on" }>;

const trial = (overrides: Partial<Plan> = {}): Plan => ({
  billing: "on",
  status: "trial",
  plan: null,
  limit: 3,
  trialEndsAt: new Date(NOW + 5 * DAY_MS).toISOString(),
  validUntil: null,
  expiredAt: null,
  version: 7,
  computersOn: [{ environmentId: HERE, name: "MacBook Pro" }],
  offers: [
    { offer: "basic", name: "Basic", currency: "USD", amountMinor: 3000 },
    { offer: "pro", name: "Pro", currency: "USD", amountMinor: 5000 },
  ],
  ...overrides,
});

/** The relay, the system browser and the account's other computers, as the page sees them. */
function world(plan: RelayClientPlanResponse) {
  const state = {
    plan,
    purchase: { state: "pending" } as RelayPlanPurchaseStatusResponse,
    offers: { billing: "off", offers: [] } as RelayPublicOffersResponse,
    /** The store's clock; the test moves it past the age an answer is reused at. */
    now: NOW,
    /** What a turn-off of that computer answers. */
    turnOff: (_environmentId: EnvironmentId): RemoteControlTurnOffResult => ({ ok: true }),
    planReads: 0,
    offerReads: 0,
    /** Every request and every page, in the order they happened. */
    log: [] as Array<unknown>,
  };
  const store = createConnectPlanStore({
    now: () => state.now,
    accountId: () => "account-1",
    readPlan: async () => {
      state.planReads += 1;
      return state.plan;
    },
    readPurchaseStatus: async (purchaseId) => {
      state.log.push({ purchaseStatus: purchaseId });
      return state.purchase;
    },
    loadPurchase: () => null,
    savePurchase: () => undefined,
    createPurchaseLink: async (payload) => {
      state.log.push({ purchaseLink: payload });
      return CHECKOUT_URL;
    },
    createOrdersLink: async (payload) => {
      state.log.push({ ordersLink: payload });
      return CHECKOUT_URL;
    },
    readOffers: async () => {
      state.offerReads += 1;
      return state.offers;
    },
    billingWasOn: () => false,
    rememberBilling: () => undefined,
  });
  const reservePage = () => {
    state.log.push("page reserved");
    return {
      open: async (url: string) => void state.log.push({ pageOpened: url }),
      cancel: () => void state.log.push("page cancelled"),
    };
  };
  const turnOffComputer = async (environmentId: EnvironmentId) => {
    state.log.push({ turnedOff: environmentId });
    return state.turnOff(environmentId);
  };

  function Page() {
    useConnectPlan();
    useConnectPurchaseReturn();
    return (
      <>
        <ConnectPlanNotice />
        <ConnectAccountPlanLine fallback="Bottega account" />
        <ConnectAccountPlanButton />
      </>
    );
  }
  const ui = (
    <ConnectPlanStoreContext value={store}>
      <PlanPageContext value={reservePage}>
        <ConnectPlanDialogs thisEnvironmentId={HERE} onTurnOffComputer={turnOffComputer}>
          <Page />
        </ConnectPlanDialogs>
      </PlanPageContext>
    </ConnectPlanStoreContext>
  );
  return { state, store, ui };
}

it("Buy opens the checkout of that plan for this computer, in the app's language, with the plan's version", async () => {
  const { state, ui } = world(trial());
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "View plans" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("$30")).toBeVisible();
  await page.getByRole("button", { name: "Buy Pro" }).click();

  await expect.element(dialog).not.toBeInTheDocument();
  // The page is taken inside the click, and gets its address when the link arrives.
  expect(state.log).toEqual([
    "page reserved",
    { purchaseLink: { offer: "pro", environmentId: HERE, locale: "en", seenVersion: 7 } },
    { pageOpened: CHECKOUT_URL },
  ]);
});

it("Basic with three computers on asks which one to keep, turns the others off, then opens the checkout", async () => {
  const { state, ui } = world(
    trial({
      computersOn: [
        { environmentId: HERE, name: "MacBook Pro" },
        { environmentId: STUDIO, name: "Studio Mac" },
        { environmentId: MINI, name: "Mac mini" },
      ],
    }),
  );
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "View plans" }).click();
  await page.getByRole("button", { name: "Buy Basic" }).click();
  // Nothing is sent before the user chose. This computer is chosen for them.
  await expect.element(page.getByRole("radio", { name: "MacBook Pro" })).toBeChecked();
  expect(state.log).toEqual([]);

  // A computer that cannot be turned off stops the purchase and is named.
  state.turnOff = (environmentId) =>
    environmentId === STUDIO ? { ok: false, reason: null } : { ok: true };
  await page.getByRole("radio", { name: "Mac mini" }).click();
  const proceed = page.getByRole("button", { name: "Continue to payment" });
  await proceed.click();
  await expect
    .element(page.getByText(/Could not turn off remote control for Studio Mac/))
    .toBeVisible();
  expect(state.log).toEqual([
    "page reserved",
    { turnedOff: HERE },
    { turnedOff: STUDIO },
    "page cancelled",
  ]);

  state.log.length = 0;
  state.turnOff = () => ({ ok: true });
  await proceed.click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(state.log).toEqual([
    "page reserved",
    { turnedOff: HERE },
    { turnedOff: STUDIO },
    {
      purchaseLink: {
        offer: "basic",
        environmentId: HERE,
        keepEnvironmentId: MINI,
        locale: "en",
        seenVersion: 7,
      },
    },
    { pageOpened: CHECKOUT_URL },
  ]);
});

it("a buyer who comes back sees the payment being confirmed until the relay recorded it", async () => {
  const { state, ui } = world(trial());
  using _date = atFixedDate();
  await using screen = await render(ui, {
    router: "/settings/access?purchase=pur_1&state=pending",
  });

  await expect
    .element(screen.getByText("Confirming your payment. This usually takes a few minutes."))
    .toBeVisible();
  // While it waits there is no way to buy again, only the orders.
  await expect.element(screen.getByRole("button", { name: "Orders" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "View plans" })).not.toBeInTheDocument();
  expect(state.log).toContainEqual({ purchaseStatus: "pur_1" });
  // The purchase left the address, so a reload does not take it again.
  await vi.waitFor(() => expect(screen.router?.state.location.searchStr).toBe(""));

  // The relay records the purchase. The user comes back to the window, and the plan is read again.
  state.purchase = { state: "recorded", outcome: "active" };
  state.plan = trial({
    status: "paid",
    plan: "pro",
    version: 8,
    validUntil: new Date(NOW + 365 * DAY_MS).toISOString(),
  });
  state.now += 60_000;
  window.dispatchEvent(new Event("focus"));

  await expect.element(screen.getByText(/^Bottega Connect · Pro · valid until /)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Manage" })).toBeVisible();
  await expect.element(screen.getByText(/Confirming your payment/)).not.toBeInTheDocument();
});

it("shows nothing about plans while the relay does not bill", async () => {
  const { state, store, ui } = world({ billing: "off" });
  // A return from a checkout cannot happen then; if the address has one, it changes nothing.
  await using screen = await render(ui, { router: "/settings/access?purchase=pur_1" });

  await vi.waitFor(() => expect(state.planReads).toBe(1));
  // The card keeps its own line, and there is no button or notice.
  await expect.element(screen.getByText("Bottega account")).toBeVisible();
  expect(screen.container.querySelectorAll("button")).toHaveLength(0);
  expect(screen.container.querySelector('[role="status"]')).toBeNull();
  // One read of the plan, and nothing else was asked of the relay.
  expect(state.planReads).toBe(1);
  expect(state.offerReads).toBe(0);
  expect(state.log).toEqual([]);

  // The sign-in page asks for the list prices once, and says nothing when the relay does not bill.
  await using signIn = await render(
    <ConnectPlanStoreContext value={store}>
      <ConnectSignInPlanLine />
    </ConnectPlanStoreContext>,
  );
  await vi.waitFor(() => expect(state.offerReads).toBe(1));
  await act(() => Promise.resolve());
  expect(signIn.container.textContent).toBe("");
});

/**
 * [INPUT]: The plan parts of the Connect page (account line and button, dialogs, sign-in line, the return from the checkout, and this computer's Remote control row) over a plan store whose relay and whose computer the test answers.
 * [OUTPUT]: Browser tests of the purchase interactions: Buy opens the checkout with this computer, the language and the plan's version; Basic with three computers on asks which one to keep, turns the others off and only then asks for the checkout, and says which computers are off when the checkout does not open; a buyer who comes back sees the payment being confirmed until the relay recorded it; and nothing of it shows, and nothing more is asked, while the relay does not bill. And of a computer that the plan paused: its switch is on and locked until "Turn off" withdraws the choice, and its server is told to check the plan when the page opens, never while the relay does not bill.
 * [POS]: Component browser test for Bottega Connect's plan screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { createConnectPlanStore } from "@t3tools/client-runtime/bottega/connect-plan-store";
import type { PurchaseFlowReport } from "@t3tools/client-runtime/bottega/connect-purchase-flow";
import { planRenewalEnd } from "@t3tools/client-runtime/bottega/connect-plan";
import {
  EnvironmentId,
  type RelayClientPlanResponse,
  type RelayPlanPurchaseStatusResponse,
  type RelayPublicOffersResponse,
} from "@t3tools/contracts";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { act, fakeTimers, render } from "../../../test/render";
import { formatPlanDate } from "./connectPlan.logic";
import type { RemoteControlState } from "~/bottega/access/remoteControlState";
import { ConnectAccountPlanButton, ConnectAccountPlanLine } from "./ConnectAccountPlan";
import { ConnectPlanDialogs } from "./ConnectPlanDialogs";
import { ConnectRemoteControlRow } from "./ConnectRemoteControlRow";
import { ConnectSignInPlanLine } from "./ConnectSignInPlanLine";
import {
  ConnectPlanStoreContext,
  PlanPageContext,
  useConnectPlan,
  useHostPlanCheck,
} from "./useConnectPlan";
import { useConnectPurchaseReturn } from "./useConnectPurchaseReturn";

const HERE = EnvironmentId.make("here");
const STUDIO = EnvironmentId.make("studio");
const MINI = EnvironmentId.make("mini");
const here = { environmentId: HERE, name: "MacBook Pro" };
const studio = { environmentId: STUDIO, name: "Studio Mac" };
const mini = { environmentId: MINI, name: "Mac mini" };
const CHECKOUT_URL = "https://pay.example.test/checkout";
const PURCHASE = "q_abcdefghijklmnopqrstuvwx";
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
  computersOn: [here],
  // Invented amounts: the prices are the billing service's.
  offers: [
    { offer: "basic", name: "Basic", currency: "USD", amountMinor: 1234 },
    { offer: "pro", name: "Pro", currency: "USD", amountMinor: 5678 },
  ],
  ...overrides,
});

/** A plan that has ended: the relay pauses the account's computers. */
const ended = (): Plan =>
  trial({ status: "expired", trialEndsAt: new Date(NOW - DAY_MS).toISOString(), version: 9 });

/**
 * The relay, the system browser and the account's computers, as the page sees them. With
 * `thisComputer` the page also shows this computer's Remote control row, in the state its
 * own server reports, and the test sees each request to that server.
 */
function world(plan: RelayClientPlanResponse, thisComputer?: RemoteControlState) {
  const state = {
    plan,
    purchase: { state: "pending" } as RelayPlanPurchaseStatusResponse,
    offers: { billing: "off", offers: [] } as RelayPublicOffersResponse,
    /** The checkout's address; null while the relay gives none. */
    link: CHECKOUT_URL as string | null,
    /** The store's clock; the test moves it past the age an answer is reused at. */
    now: NOW,
    planReads: 0,
    offerReads: 0,
    /** Every request, page and message, in the order they happened. */
    log: [] as Array<unknown>,
  };
  const session = { accountId: "account-1" };
  const store = createConnectPlanStore({
    now: () => state.now,
    session: () => session,
    readPlan: async () => {
      state.planReads += 1;
      return state.plan;
    },
    readPurchaseStatus: async (purchaseId) => {
      state.log.push({ purchaseStatus: purchaseId });
      return state.purchase;
    },
    loadPurchases: () => [],
    loadReturns: () => [],
    saveReturn: () => undefined,
    clearReturn: () => undefined,
    savePurchase: () => undefined,
    clearPurchase: () => undefined,
    // The relay lists this computer for the account.
    readAccountComputers: async () => [HERE, STUDIO, MINI],
    createPurchaseLink: async (payload) => {
      state.log.push({ purchaseLink: payload });
      return state.link;
    },
    createOrdersLink: async () => state.link,
    report: (report: PurchaseFlowReport) => void state.log.push({ report }),
    readOffers: async () => {
      state.offerReads += 1;
      return state.offers;
    },
    billingWasOn: () => false,
    rememberBilling: () => undefined,
    ...(thisComputer === undefined
      ? {}
      : { checkHostPlan: async () => void state.log.push("host plan check") }),
  });
  const reservePage = () => {
    state.log.push("page taken");
    return {
      open: async (url: string) => void state.log.push({ pageOpened: url }),
      cancel: () => void state.log.push("page closed"),
    };
  };
  /** The relay's listing follows a turn-off. */
  const turnOff = (how: string) => async (environmentId: EnvironmentId) => {
    state.log.push({ [how]: environmentId });
    if (state.plan.billing === "on") {
      state.plan = {
        ...state.plan,
        computersOn: state.plan.computersOn.filter(
          (computer) => computer.environmentId !== environmentId,
        ),
      };
    }
    // The relay confirmed that it released the computer.
    return { ok: true, relayTurnedOff: true };
  };

  /** This computer's row. A turn-off is what the account does: the computer then says "off". */
  function ThisComputer({ reported }: { readonly reported: RemoteControlState }) {
    const [remoteControl, setRemoteControl] = useState(reported);
    useHostPlanCheck({ thisComputerPaused: remoteControl === "paused", thisComputerKnown: true });
    return (
      <ConnectRemoteControlRow
        state={remoteControl}
        busy={false}
        unavailableReason={null}
        onTurnOn={() => setRemoteControl("on")}
        onTurnOff={async () => {
          setRemoteControl("off");
          return { ok: true };
        }}
      />
    );
  }
  function Page() {
    useConnectPlan();
    useConnectPurchaseReturn();
    return (
      <>
        <ConnectAccountPlanLine fallback="Bottega account" />
        <ConnectAccountPlanButton />
        {thisComputer === undefined ? null : <ThisComputer reported={thisComputer} />}
      </>
    );
  }
  const ui = (
    <ConnectPlanStoreContext value={store}>
      <PlanPageContext value={reservePage}>
        <ConnectPlanDialogs
          thisEnvironmentId={HERE}
          turnOffThisComputer={() => turnOff("thisTurnedOff")(HERE)}
          turnOffOtherComputer={turnOff("otherTurnedOff")}
        >
          <Page />
        </ConnectPlanDialogs>
      </PlanPageContext>
    </ConnectPlanStoreContext>
  );
  /** What happened since the last look. */
  const happened = () => state.log.splice(0);
  return { state, store, ui, happened };
}

it("a switch to this computer shows its outcome in the row at once: on, not dimmed, not answering a click", async () => {
  const { store } = world(trial());
  const turnOn = vi.fn();
  const turnOff = vi.fn(async () => ({ ok: true as const }));
  function Harness() {
    // What the account's pending switch makes of the row's props, synchronously with the
    // choice and long before the relay answers: busy with the operation "switch".
    const [switching, setSwitching] = useState(false);
    return (
      <>
        <ConnectRemoteControlRow
          state="off"
          busy={switching}
          unavailableReason={null}
          onTurnOn={turnOn}
          onTurnOff={turnOff}
          pending={switching ? "switch" : null}
        />
        <button type="button" onClick={() => setSwitching(true)}>
          choose
        </button>
      </>
    );
  }
  await using screen = await render(
    <ConnectPlanStoreContext value={store}>
      <Harness />
    </ConnectPlanStoreContext>,
  );
  const control = screen.getByRole("switch", { name: "Remote control" });
  await expect.element(control).not.toBeChecked();

  await screen.getByRole("button", { name: "choose" }).click();
  await expect.element(control).toBeChecked();
  // On, not dimmed, busy for assistive technology, with the line that says so — all of it
  // ahead of the relay's answer.
  await expect.element(control).not.toBeDisabled();
  expect(control.element().getAttribute("aria-busy")).toBe("true");
  await expect
    .element(screen.getByText("Your devices can use this computer in a few seconds."))
    .toBeInTheDocument();
  // A click starts no second operation.
  await control.click();
  expect(turnOn).not.toHaveBeenCalled();
  expect(turnOff).not.toHaveBeenCalled();
  await expect.element(control).toBeChecked();
});

it("Buy opens the checkout of that plan for this computer, in the app's language, with the plan's version", async () => {
  const { ui, happened } = world(trial());
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "View plans" }).click();
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Buy Pro" }).click();

  await expect.element(dialog).not.toBeInTheDocument();
  // The page is taken inside the click, and gets its address when the link arrives.
  expect(happened()).toEqual([
    "page taken",
    { purchaseLink: { offer: "pro", environmentId: HERE, locale: "en", seenVersion: 7 } },
    { pageOpened: CHECKOUT_URL },
  ]);
});

it("an open dialog follows the plan: nothing is bought once the account is paid", async () => {
  const { state, ui } = world(trial());
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "View plans" }).click();
  await expect.element(page.getByRole("button", { name: "Buy Pro" })).toBeVisible();

  // The account is paid in another window meanwhile; the next reading shows it.
  state.plan = trial({
    status: "paid",
    plan: "pro",
    version: 8,
    validUntil: new Date(NOW + 365 * DAY_MS).toISOString(),
  });
  state.now += 60_000;
  window.dispatchEvent(new Event("focus"));

  // The dialog is the paid account's now: nothing in it is bought anymore.
  await expect.element(page.getByRole("button", { name: "Buy Pro" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Buy Basic" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("dialog").getByText("Your plan").first()).toBeVisible();
  await expect.element(page.getByRole("dialog").getByText(/valid until /)).toBeVisible();
});

it("Basic with three computers on asks which one to keep, turns the others off, then asks for the checkout", async () => {
  const { state, ui, happened } = world(trial({ computersOn: [here, studio, mini] }));
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "View plans" }).click();
  await page.getByRole("button", { name: "Buy Basic" }).click();
  // Nothing is sent before the user chose. This computer is chosen for them. The page that
  // the click took is closed again: the choice has its own click.
  await expect.element(page.getByRole("radio", { name: "MacBook Pro" })).toBeChecked();
  expect(happened()).toEqual(["page taken", "page closed"]);

  // Studio Mac is turned off at its own keyboard meanwhile, and the relay gives no checkout.
  state.plan = trial({ computersOn: [here, mini] });
  state.link = null;
  await page.getByRole("radio", { name: "Mac mini" }).click();
  await page.getByRole("button", { name: "Continue to payment" }).click();

  // Only a computer that is on now is turned off: this one, through the account's own action.
  // The checkout did not open, so the user is told which computer is off.
  const buyBasic = page.getByRole("button", { name: "Buy Basic" });
  await expect.element(buyBasic).toBeEnabled();
  expect(happened()).toEqual([
    "page taken",
    { thisTurnedOff: HERE },
    {
      purchaseLink: {
        offer: "basic",
        environmentId: HERE,
        keepEnvironmentId: MINI,
        locale: "en",
        seenVersion: 7,
      },
    },
    "page closed",
    { report: { kind: "computers-off", computers: ["MacBook Pro"], maybeOff: [] } },
  ]);
  // One computer is on now: there is nothing left to choose.
  await expect.element(page.getByRole("radiogroup")).not.toBeInTheDocument();

  state.link = CHECKOUT_URL;
  await buyBasic.click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(happened()).toEqual([
    "page taken",
    { purchaseLink: { offer: "basic", environmentId: HERE, locale: "en", seenVersion: 7 } },
    { pageOpened: CHECKOUT_URL },
  ]);
});

it("a buyer who comes back sees the payment being confirmed until the relay recorded it", async () => {
  const { state, ui, happened } = world(trial());
  using _date = atFixedDate();
  await using screen = await render(ui, { router: `/settings/access?purchase=${PURCHASE}` });

  await expect
    .element(screen.getByText("Confirming your payment. This usually takes a few minutes."))
    .toBeVisible();
  // While it waits there is no way to buy again, only the orders.
  await expect.element(screen.getByRole("button", { name: "Orders" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "View plans" })).not.toBeInTheDocument();
  // The relay was asked about the purchase once, and the plan was not read again for it.
  expect(happened()).toEqual([{ purchaseStatus: PURCHASE }]);
  expect(state.planReads).toBe(1);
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

it("shows nothing about plans, and asks nothing more, once the relay said that it does not bill", async () => {
  const { state, store, ui } = world({ billing: "off" }, "on");
  // A return from a checkout cannot happen then; if the address has one, it changes nothing.
  await using screen = await render(ui, { router: `/settings/access?purchase=${PURCHASE}` });

  await vi.waitFor(() => expect(state.planReads).toBe(1));
  // The card keeps its own line, and there is no button or notice.
  await expect.element(screen.getByText("Bottega account")).toBeVisible();
  expect(screen.container.querySelectorAll("button:not([role=switch])")).toHaveLength(0);
  expect(screen.container.querySelector('[role="status"]')).toBeNull();
  // This computer's row is the ordinary one: on, and free to move.
  const remoteControl = screen.getByRole("switch", { name: "Remote control" });
  await expect.element(remoteControl).toBeChecked();
  await expect.element(remoteControl).toBeEnabled();
  await expect
    .element(screen.getByText("Your phone, tablet, and other computers can use this computer."))
    .toBeVisible();

  // The window comes back within the hour: the relay's answer for it stands.
  state.now += 30 * 60_000;
  window.dispatchEvent(new Event("focus"));
  await act(() => store.refresh());
  // The sign-in page, after a sign-out in the same session, asks for no prices either.
  await using signIn = await render(
    <ConnectPlanStoreContext value={store}>
      <ConnectSignInPlanLine />
    </ConnectPlanStoreContext>,
  );
  await act(() => store.readOffers());
  expect(signIn.container.textContent).toBe("");
  expect(state.planReads).toBe(1);
  expect(state.offerReads).toBe(0);
  // Nothing was asked of the relay, and nothing of this computer's server.
  expect(state.log).toEqual([]);
});

it("a paused computer keeps its switch on and locked, and Turn off makes it an ordinary off computer", async () => {
  const { state, ui } = world(ended(), "paused");
  using _date = atFixedDate();
  await using screen = await render(ui);

  const remoteControl = screen.getByRole("switch", { name: "Remote control" });
  // The user's choice is still "on", and the switch cannot move.
  await expect.element(remoteControl).toBeChecked();
  await expect.element(remoteControl).toBeDisabled();
  await expect.element(screen.getByText("Paused", { exact: true })).toBeVisible();
  // The page opened with a paused computer: its server asks the relay now, once.
  await vi.waitFor(() => expect(state.log).toEqual(["host plan check"]));

  await screen.getByRole("button", { name: "Turn off" }).click();

  // The choice is withdrawn: the row is the one of a computer that is off.
  await expect.element(remoteControl).not.toBeChecked();
  await expect.element(remoteControl).toBeEnabled();
  await expect
    .element(
      screen.getByText("When on, your phone, tablet, and other computers can use this computer."),
    )
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Turn off" })).not.toBeInTheDocument();
});

const UPGRADE_OFFER = {
  offer: "upgrade-pro" as const,
  name: "upgrade-pro",
  currency: "USD",
  amountMinor: 2000,
};

/** A paid plan with one year left, unless the test says otherwise. */
const paidPlan = (overrides: Partial<Plan> = {}): Plan =>
  trial({
    status: "paid",
    plan: "basic",
    limit: 1,
    trialEndsAt: null,
    validUntil: new Date(NOW + 365 * DAY_MS).toISOString(),
    computersOn: [here],
    offers: [
      { offer: "basic", name: "Basic", currency: "USD", amountMinor: 3000 },
      { offer: "pro", name: "Pro", currency: "USD", amountMinor: 5000 },
      UPGRADE_OFFER,
    ],
    ...overrides,
  });

it("page 1 compares the plans for Basic and its Upgrade button asks for the upgrade's checkout", async () => {
  const { ui, happened } = world(paidPlan());
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "Manage" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Your plan").first()).toBeVisible();
  await expect.element(dialog.getByText(/valid until /)).toBeVisible();
  // The current plan's column is no way to buy; the upgrade names the difference it costs.
  await expect.element(dialog.getByRole("button", { name: "Current plan" })).toBeDisabled();
  await expect.element(dialog.getByText(/You can renew/)).not.toBeInTheDocument();

  await dialog.getByRole("button", { name: /Upgrade · pay / }).click();
  expect(happened()).toContainEqual({
    purchaseLink: {
      offer: "upgrade-pro",
      environmentId: HERE,
      locale: "en",
      seenVersion: 7,
    },
  });
});

it("page 1 sells the upgrade at its own price also when the yearly offers are missing", async () => {
  const { ui, happened } = world(
    paidPlan({
      offers: [UPGRADE_OFFER],
    }),
  );
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "Manage" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Your plan").first()).toBeVisible();
  // No column prices a year; the upgrade names the difference it costs.
  await expect.element(dialog.getByText("/ year")).not.toBeInTheDocument();
  await expect.element(dialog.getByRole("button", { name: "Current plan" })).toBeDisabled();

  await dialog.getByRole("button", { name: /Upgrade · pay / }).click();
  expect(happened()).toContainEqual({
    purchaseLink: {
      offer: "upgrade-pro",
      environmentId: HERE,
      locale: "en",
      seenVersion: 7,
    },
  });
});

it("page 1 leads to the renewal page and back, with the year added to the end", async () => {
  const { ui } = world(paidPlan());
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "Manage" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Your plan").first()).toBeVisible();
  const until = new Date(NOW + 365 * DAY_MS);
  const renewalEnd = planRenewalEnd(until.toISOString());
  expect(renewalEnd).not.toBeNull();

  await dialog.getByRole("button", { name: "Renew" }).click();
  // The rows: the plan, its end now, and the end one calendar year later. The dates come from
  // the production functions — the calendar arithmetic itself is the unit tests' to pin down.
  await expect.element(dialog.getByText("Basic · 1 computer")).toBeVisible();
  await expect.element(dialog.getByText(`until ${formatPlanDate(until.getTime())}`)).toBeVisible();
  await expect.element(dialog.getByText(`until ${formatPlanDate(renewalEnd!)}`)).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: /Renew Basic · / })).toBeVisible();

  await dialog.getByRole("button", { name: "Back" }).click();
  await expect.element(dialog.getByText("Your plan").first()).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: /Upgrade · pay / })).toBeVisible();
});

it("the dialog of the last days opens on the renewal page", async () => {
  const { ui } = world(paidPlan({ validUntil: new Date(NOW + 5 * DAY_MS).toISOString() }));
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "Renew" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Basic · 1 computer")).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: /Renew Basic · / })).toBeVisible();
  await expect.element(dialog.getByText("Your plan")).not.toBeInTheDocument();
  // The head of page 1 warned the same: the account card's own button said Renew.
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect.element(dialog.getByText(/days left · ends /)).toBeVisible();
});

it("Pro's renewal offers the change to Basic with its warning, and buys the basic year", async () => {
  const { ui, happened } = world(paidPlan({ plan: "pro", limit: 3 }));
  using _date = atFixedDate();
  await using screen = await render(ui);

  await screen.getByRole("button", { name: "Manage" }).click();
  const dialog = page.getByRole("dialog");
  // Page 1 sells nothing: no columns, only what the plan includes.
  await expect.element(dialog.getByText("3 computers with remote control")).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: /Upgrade/ })).not.toBeInTheDocument();

  await dialog.getByRole("button", { name: "Renew" }).click();
  await expect.element(dialog.getByText("Pro · 3 computers")).toBeVisible();
  await dialog.getByRole("button", { name: "Use Basic" }).click();
  // The warning names the day the other computers end, and the rows name both plans.
  await expect
    .element(dialog.getByText(/only 1 computer can have remote control on/))
    .toBeVisible();
  await expect.element(dialog.getByText(/^Pro, until /)).toBeVisible();
  await expect.element(dialog.getByText(/^Basic, until /)).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "Stay with Pro" })).toBeVisible();

  await dialog.getByRole("button", { name: /Renew Basic · / }).click();
  expect(happened()).toContainEqual({
    purchaseLink: expect.objectContaining({ offer: "basic" }),
  });
});

it("a warning line shows also where the card has no fallback line of its own", async () => {
  const { store } = world(ended());
  using _date = atFixedDate();
  function Harness() {
    useConnectPlan();
    return <ConnectAccountPlanLine fallback={null} />;
  }
  await using screen = await render(
    <ConnectPlanStoreContext value={store}>
      <Harness />
    </ConnectPlanStoreContext>,
  );
  await expect.element(screen.getByText(/remote control is paused/)).toBeInTheDocument();
});

it("a paused computer that is the plan's only computer does not read that all places are taken", async () => {
  // The relay counts a paused computer as one of computersOn; the row's own computer is
  // taken out of the count, so a renewed Basic computer does not accuse itself.
  const paidBasic = (computersOn: (typeof here)[]): Plan =>
    trial({
      status: "paid",
      plan: "basic",
      limit: 1,
      trialEndsAt: null,
      validUntil: new Date(NOW + 300 * DAY_MS).toISOString(),
      computersOn,
    });
  const renderRow = (computersOn: (typeof here)[]) => {
    const { store } = world(paidBasic(computersOn));
    function Harness() {
      useConnectPlan();
      return (
        <ConnectRemoteControlRow
          state="paused"
          busy={false}
          unavailableReason={null}
          onTurnOff={async () => ({ ok: true })}
          environmentId={HERE}
        />
      );
    }
    return { store, Harness };
  };

  const own = renderRow([here]);
  using _date = atFixedDate();
  await using screen = await render(
    <ConnectPlanStoreContext value={own.store}>
      <own.Harness />
    </ConnectPlanStoreContext>,
  );
  await expect.element(screen.getByText(/comes back by itself in a moment/)).toBeInTheDocument();
  await screen.unmount();

  const other = renderRow([studio]);
  await using screenTwo = await render(
    <ConnectPlanStoreContext value={other.store}>
      <other.Harness />
    </ConnectPlanStoreContext>,
  );
  await expect.element(screenTwo.getByText(/all in use/)).toBeInTheDocument();
});

/**
 * [INPUT]: The app's plan store (or one a caller provides), the minute clock, the app's language, and a way to take a page of the system browser.
 * [OUTPUT]: useConnectPlan (reads the plan from the relay when a screen opens and when the window returns), useConnectPlanReading (the shared plan without a request), useHostPlanCheck (tells this computer's server to check the plan while it is paused or the plan has ended), useConnectBillingOn (the store's decision whether the relay bills), useConnectCheckout (the store's one purchase flow with what this screen knows), and the two contexts a test or a preview replaces.
 * [POS]: Bottega Connect billing: the React side of the one plan source. The Connect page and the settings sidebar's account card ask; rows and dialogs below them only read.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type ConnectPlan,
  type ConnectPlanSummary,
  isHostPlanCheckDue,
  type PendingPlanPurchase,
  resolveConnectPlanSummary,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { ConnectPlanStore } from "@t3tools/client-runtime/bottega/connect-plan-store";
import type {
  ConnectPurchaseFlowState,
  PlanPage,
  PurchaseSurroundings,
} from "@t3tools/client-runtime/bottega/connect-purchase-flow";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { BillingOffer } from "@t3tools/contracts/bottega";
import { RegistryContext } from "@effect/atom-react";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import { useLocale } from "gt-react";
import { createContext, use, useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { resolveHostPlanCheckOnOpen } from "./connectPlan.logic";
import { connectPlanStore } from "./connectPlanStore";
import { readUpgradeTurnOnGeneration, writeUpgradeTurnOnIntent } from "./upgradeTurnOn.logic";
import { reservePlanPage } from "./openPlanPage";

/** The app's store by default. A test or a preview provides its own. */
export const ConnectPlanStoreContext = createContext<ConnectPlanStore>(connectPlanStore);
/** How a page of the billing service is taken. Called inside the click; null when refused. */
export const PlanPageContext = createContext<() => PlanPage | null>(reservePlanPage);

export interface ConnectPlanReading {
  readonly store: ConnectPlanStore;
  readonly accountId: string | null;
  /** Whether the relay bills. "unknown" before its first answer for the account. */
  readonly billing: "unknown" | "off" | "on";
  /** The account's plan while the relay bills. Null while it does not, and before its first answer. */
  readonly plan: ConnectPlan | null;
  /** The purchase that waits for its confirmation or for a check. */
  readonly purchase: PendingPlanPurchase | null;
  /** The account card's second line and button. */
  readonly summary: ConnectPlanSummary | null;
}

/** The shared plan, without a request: for a row or a dialog under a screen that asks. */
export function useConnectPlanReading(): ConnectPlanReading {
  const store = use(ConnectPlanStoreContext);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  // The minute clock moves the days left and the hour a payment may take.
  const now = Date.parse(`${useNowMinute()}Z`);
  const plan = state.plan?.billing === "on" ? state.plan : null;
  const purchase = plan === null ? null : state.purchase;
  return {
    store,
    accountId: state.accountId,
    billing: state.plan?.billing ?? "unknown",
    plan,
    purchase,
    summary: plan === null ? null : resolveConnectPlanSummary({ plan, now, purchase }),
  };
}

/**
 * For a screen that shows the plan: asks the relay when it opens and when the window comes
 * back. The store itself asks again when the account changes under an open screen.
 */
export function useConnectPlan(): ConnectPlanReading {
  const reading = useConnectPlanReading();
  const { store } = reading;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the account's plan from the relay when a screen that shows it opens, and again each time the window returns to the foreground.
  useEffect(() => {
    void store.refresh();
    return subscribeDocumentReturn(() => void store.refresh());
  }, [store]);
  return reading;
}

/**
 * For the screen that shows this computer. While the computer is paused or the account's
 * plan has ended, its server is told to ask the relay now: once when the screen opens, and
 * each time the window comes back. A plan that changes under the screen is the store's to tell.
 */
export function useHostPlanCheck(input: {
  readonly thisComputerPaused: boolean;
  /** The computer's own state is read. */
  readonly thisComputerKnown: boolean;
}): void {
  const { thisComputerPaused, thisComputerKnown } = input;
  const { store, plan, billing, accountId } = useConnectPlanReading();
  const due = isHostPlanCheckDue({ thisComputerPaused, plan });
  const billingKnown = billing !== "unknown";
  // The opening that was settled: one for each account under the open screen.
  const opened = useRef<{ readonly store: unknown; readonly accountId: string | null } | null>(
    null,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells this computer's server to check the plan once for the screen's opening, when the computer's state and the plan have arrived.
  useEffect(() => {
    const settled = opened.current?.store === store && opened.current.accountId === accountId;
    const opening = resolveHostPlanCheckOnOpen({
      settled,
      due,
      hostKnown: thisComputerKnown,
      billingKnown,
    });
    if (opening.settled) opened.current = { store, accountId };
    if (opening.check) store.checkHostPlan();
  }, [store, accountId, due, thisComputerKnown, billingKnown]);

  const checkIfDue = useEffectEvent(() => {
    const now = store.getState().plan;
    const planNow = now?.billing === "on" ? now : null;
    if (isHostPlanCheckDue({ thisComputerPaused, plan: planNow })) store.checkHostPlan();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells this computer's server to check the plan each time the window returns to the foreground with a paused computer or an ended plan.
  useEffect(
    // The plan is read first: when it changed, the store has told the server already, and
    // this check is not sent a second time for the same change. The account is captured
    // before the read: a check that another sign-in would answer for is not this one's.
    () =>
      subscribeDocumentReturn(() => {
        const returnedTo = store.getState().accountId;
        void store.refresh().then(() => {
          if (store.getState().accountId === returnedTo) checkIfDue();
        });
      }),
    [store],
  );
}

/**
 * True while the relay bills, for a surface that only reads. It follows the store's
 * decision, so a search entry leaves when the relay says that it does not bill.
 */
export function useConnectBillingOn(): boolean {
  const store = use(ConnectPlanStoreContext);
  return useSyncExternalStore(store.subscribeBilling, store.billingOn, store.billingOn);
}

/** What the screen around a purchase knows about this computer and the account's actions. */
export type CheckoutSurroundings = Omit<PurchaseSurroundings, "locale" | "reservePage"> & {
  /**
   * True when an upgrade to Pro started here turns this computer's remote control on: the
   * account provider's one eligibility answer. Without it no intent is written. The dialog of
   * a full account passes true by itself: the user just tried to turn this computer on.
   */
  readonly upgradeTurnOnEligible?: boolean;
};

export interface ConnectCheckout extends ConnectPurchaseFlowState {
  /** False while a purchase runs or a payment waits: no entry starts another one. */
  readonly canBuy: boolean;
  /** Call inside the click. True when the checkout was opened. */
  readonly buy: (offer: BillingOffer) => Promise<boolean>;
  /** Call inside the click that confirms the keep step. True when the checkout was opened. */
  readonly keep: (keepEnvironmentId: EnvironmentId) => Promise<boolean>;
  readonly leaveKeepStep: () => void;
  readonly openOrders: () => Promise<void>;
}

/** The store's one purchase flow, with the surroundings of this screen. */
export function useConnectCheckout(surroundings: CheckoutSurroundings): ConnectCheckout {
  const locale = useLocale();
  const reservePage = use(PlanPageContext);
  const registry = use(RegistryContext);
  const { store, accountId, purchase } = useConnectPlanReading();
  const flow = store.purchases;
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const all = { ...surroundings, locale, reservePage };
  // A step that another account left open is not this account's.
  const own = state.accountId === accountId;
  return {
    accountId: state.accountId,
    opening: own ? state.opening : null,
    keepStep: own ? state.keepStep : null,
    failedComputer: own ? state.failedComputer : null,
    canBuy: accountId !== null && purchase === null && state.opening === null,
    buy: (offer) => {
      // An upgrade started on an eligible computer means it: when the account reads a paid
      // Pro plan, this computer turns remote control on by itself. The intent is written
      // only when the checkout opened, never for a renewal or a first purchase, and a
      // clearing since the click — a turn-off, turn-on or switch the user started — voids it.
      const planSeen = store.getState().plan;
      const seenVersion = planSeen?.billing === "on" ? planSeen.version : null;
      const generationAtClick = readUpgradeTurnOnGeneration();
      return flow.buy(offer, all).then((opened) => {
        const session = registry.get(managedRelaySessionAtom);
        if (
          opened &&
          offer === "upgrade-pro" &&
          surroundings.upgradeTurnOnEligible === true &&
          surroundings.thisEnvironmentId !== null &&
          seenVersion !== null &&
          session !== null
        ) {
          writeUpgradeTurnOnIntent(
            {
              session,
              environmentId: surroundings.thisEnvironmentId,
              planVersion: seenVersion,
              at: Date.now(),
            },
            generationAtClick,
          );
        }
        return opened;
      });
    },
    keep: (keepEnvironmentId) => flow.keep(keepEnvironmentId, all),
    leaveKeepStep: flow.leaveKeepStep,
    openOrders: () => flow.openOrders(all),
  };
}

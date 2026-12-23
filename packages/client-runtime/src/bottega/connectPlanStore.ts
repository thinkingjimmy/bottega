/**
 * [INPUT]: createConnectPlanWatch, createConnectPurchaseFlow and createHostPlanCheck, and what they need of the world as ports: the sign-in of now, the relay's plan, purchase and price requests, the record of the waiting purchase, what the relay last said about billing on this client, a place for the one message a stopped purchase leaves, and the request that tells this computer's server to check its plan.
 * [OUTPUT]: createConnectPlanStore: an account's plan with its one purchase flow, the list prices, and the decision whether the relay bills, which a surface can subscribe to. "It does not bill" holds for one hour: after it, the next moment that would ask anyway asks again, and a paused computer lifts what is left of it. A late "on" of a request that was sent before the newest "off" never turns billing on: each request remembers the count of "off" answers when it is sent, and its "on" counts only while the count is still the same. While the relay bills and this computer's server knows plans, the store tells that server to check its plan when the plan's version or status changes, when the relay made a purchase link, when the buyer comes back, and when a screen asks. A check that waits belongs to the sign-in that asked for it.
 * [POS]: Bottega Connect billing: the composition a client makes once. The web client gives it the relay, local storage and the toasts in apps/web/src/bottega/connect/connectPlanStore.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  RelayClientPlanResponse,
  RelayPublicOffersResponse,
} from "@t3tools/contracts/bottega";

import {
  type ConnectPlanWatch,
  type ConnectPlanWatchPorts,
  createConnectPlanWatch,
} from "./connectPlanWatch.ts";
import { createHostPlanCheck } from "./hostPlanCheck.ts";
import {
  type ConnectPurchaseFlow,
  type ConnectPurchaseFlowPorts,
  createConnectPurchaseFlow,
} from "./connectPurchaseFlow.ts";

export interface ConnectPlanStore extends ConnectPlanWatch {
  /** The one purchase flow: every Buy, Renew and Upgrade goes through it. */
  readonly purchases: ConnectPurchaseFlow;
  /** The list prices, which need no account. Null when they could not be read. */
  readonly readOffers: () => Promise<RelayPublicOffersResponse | null>;
  /**
   * Whether the relay bills, for a surface that cannot ask: its answer in this session, or
   * before any, its last answer on this client.
   */
  readonly billingOn: () => boolean;
  /** Reports each change of that decision. */
  readonly subscribeBilling: (listener: () => void) => () => void;
  /**
   * Tells this computer's server to ask the relay about the plan now, for a screen that
   * opened or came back with a paused computer or an ended plan. Nothing is sent within 10
   * seconds of another check, while the relay does not bill, or to a server without plans.
   */
  readonly checkHostPlan: () => void;
  /**
   * The buyer came back with a purchase that the relay recorded. The plan is read again, and
   * this computer's server is told, whether or not the plan then reads differently.
   */
  readonly purchaseRecorded: () => void;
}

export interface ConnectPlanStorePorts
  extends
    Omit<ConnectPlanWatchPorts, "accountId">,
    Pick<
      ConnectPurchaseFlowPorts,
      "session" | "readAccountComputers" | "createPurchaseLink" | "createOrdersLink" | "report"
    > {
  readonly readOffers: ConnectPlanStore["readOffers"];
  /** Whether the relay's last answer on this client said that it bills. */
  readonly billingWasOn: () => boolean;
  /** Keeps what the relay said about billing, for the next start of the client. */
  readonly rememberBilling: (on: boolean) => void;
  /**
   * Tells this computer's server to ask the relay about the plan now. A client without a
   * computer of its own has none.
   */
  readonly checkHostPlan?: () => Promise<unknown>;
  /**
   * Whether this computer's server reports its remote control state, so it knows plans and
   * the check. An older server is sent nothing. Without the port every server is asked.
   */
  readonly hostKnowsPlans?: () => boolean;
}

/** How long "the relay does not bill" holds without a new answer. */
export const BILLING_OFF_HOLD_MS = 60 * 60_000;

const NO_BILLING_PLAN: RelayClientPlanResponse = { billing: "off" };
const NO_BILLING_OFFERS: RelayPublicOffersResponse = { billing: "off", offers: [] };

export function createConnectPlanStore(ports: ConnectPlanStorePorts): ConnectPlanStore {
  // "Off" is the relay's own configuration, not an account's. It holds for one hour: billing
  // can have been switched on meanwhile, so after that the next moment that would ask anyway
  // asks again. Nothing asks by a timer, and an answer of a request that was sent before the
  // "off" does not turn billing on again — only the answer of a re-ask can.
  let billing: "on" | "off" | null = null;
  let billingOffHeardAt: number | null = null;
  // Every "off" answer moves the count. A request remembers the count when it is sent, and
  // its "on" counts only when no newer "off" was heard since: a late answer of a request
  // that went out before the "off" never turns billing on again.
  let offAnswers = 0;
  const billingListeners = new Set<() => void>();
  const billingOff = () =>
    billing === "off" &&
    billingOffHeardAt !== null &&
    ports.now() - billingOffHeardAt < BILLING_OFF_HOLD_MS;
  // True when the answer counts. A late "on" of a request sent before the newest "off" does
  // not: the caller returns it as no answer at all, so a stale plan or stale prices never
  // reach the watch.
  const heard = (answer: "on" | "off", offCountAtSend: number): boolean => {
    if (answer === "on" && offCountAtSend !== offAnswers) return false;
    if (answer === "off") offAnswers += 1;
    if (billing === answer) {
      if (answer === "off") billingOffHeardAt = ports.now();
      return true;
    }
    billing = answer;
    billingOffHeardAt = answer === "off" ? ports.now() : null;
    ports.rememberBilling(answer === "on");
    for (const listener of billingListeners) listener();
    return true;
  };

  // A paused computer asks the relay at the relay's pace, which is up to a day. The client
  // knows sooner that the plan may have changed: when its version or status moves, when the
  // relay made a purchase link, and when the buyer comes back.
  const hostPlanCheck = createHostPlanCheck({
    now: ports.now,
    session: ports.session,
    send: () => ports.checkHostPlan?.() ?? Promise.resolve(),
    allowed: () => !billingOff() && (ports.hostKnowsPlans?.() ?? true),
    // A screen asks only when the computer is paused or the plan has ended; with billing off
    // that means paused, and the computer comes back sooner when it asks now.
    allowedForScreen: () => ports.hostKnowsPlans?.() ?? true,
  });

  const watch = createConnectPlanWatch({
    ...ports,
    accountId: () => ports.session()?.accountId ?? null,
    planChanged: hostPlanCheck.request,
    readPlan: async () => {
      if (billingOff()) return NO_BILLING_PLAN;
      const offCountAtSend = offAnswers;
      const plan = await ports.readPlan();
      if (plan === null) return null;
      if (!heard(plan.billing, offCountAtSend)) return null;
      return billingOff() ? NO_BILLING_PLAN : plan;
    },
  });
  const purchases = createConnectPurchaseFlow({
    session: ports.session,
    plan: () => {
      const { plan } = watch.getState();
      return plan?.billing === "on" ? plan : null;
    },
    readPlan: () => watch.refresh({ force: true }),
    readAccountComputers: ports.readAccountComputers,
    billingOff,
    paymentWaits: () => watch.getState().purchase !== null,
    createPurchaseLink: ports.createPurchaseLink,
    createOrdersLink: ports.createOrdersLink,
    purchaseLinkCreated: hostPlanCheck.request,
    checkoutOpened: watch.checkoutOpened,
    report: ports.report,
  });

  return {
    ...watch,
    accountChanged: () => {
      // A check that waits was asked for by the sign-in that ended.
      hostPlanCheck.sessionChanged();
      watch.accountChanged();
      purchases.accountChanged();
    },
    purchases,
    purchaseReturned: (purchaseId) => {
      // The watch takes a purchase only while the relay bills, and so does the check.
      if (watch.getState().plan?.billing === "on") hostPlanCheck.request();
      watch.purchaseReturned(purchaseId);
    },
    purchaseRecorded: () => {
      hostPlanCheck.request();
      void watch.refresh({ force: true });
    },
    checkHostPlan: () => {
      // A paused computer proves that the relay bills: what is left of the hour ends here.
      if (billing === "off") billingOffHeardAt = null;
      hostPlanCheck.requestForScreen();
    },
    readOffers: async () => {
      if (billingOff()) return NO_BILLING_OFFERS;
      const offCountAtSend = offAnswers;
      const offers = await ports.readOffers();
      if (offers === null) return null;
      if (!heard(offers.billing, offCountAtSend)) return null;
      if (!billingOff()) return offers;
      // A screen that still shows the account's plan takes the decision, without a request.
      // Not awaited: a plan read that is on its way must not hold the prices back.
      void watch.refresh({ force: true });
      return NO_BILLING_OFFERS;
    },
    billingOn: () => (billing === null ? ports.billingWasOn() : billing === "on"),
    subscribeBilling: (listener) => {
      billingListeners.add(listener);
      return () => void billingListeners.delete(listener);
    },
  };
}

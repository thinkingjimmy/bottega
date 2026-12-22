/**
 * [INPUT]: createConnectPlanWatch and createConnectPurchaseFlow, and what both need of the world as ports: the sign-in of now, the relay's plan, purchase and price requests, the record of the waiting purchase, what the relay last said about billing on this client, and a place for the one message a stopped purchase leaves.
 * [OUTPUT]: createConnectPlanStore: an account's plan with its one purchase flow, the list prices, and the decision whether the relay bills, which a surface can subscribe to. "It does not bill" is final for the session: the store then asks the relay nothing more, and a late answer of an earlier request does not turn billing on again.
 * [POS]: Bottega Connect billing: the composition a client makes once. The web client gives it the relay, local storage and the toasts in apps/web/src/bottega/connect/connectPlanStore.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RelayClientPlanResponse, RelayPublicOffersResponse } from "@t3tools/contracts";

import {
  type ConnectPlanWatch,
  type ConnectPlanWatchPorts,
  createConnectPlanWatch,
} from "./connectPlanWatch.ts";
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
}

const NO_BILLING_PLAN: RelayClientPlanResponse = { billing: "off" };
const NO_BILLING_OFFERS: RelayPublicOffersResponse = { billing: "off", offers: [] };

export function createConnectPlanStore(ports: ConnectPlanStorePorts): ConnectPlanStore {
  // "Off" is the relay's own configuration, not an account's. Once the relay said so, no
  // screen of this session asks it about plans or prices again, and an answer of a request
  // that was sent before does not change the decision back.
  let billing: "on" | "off" | null = null;
  const billingListeners = new Set<() => void>();
  const billingOff = () => billing === "off";
  const heard = (answer: "on" | "off") => {
    if (billing === "off" || billing === answer) return;
    billing = answer;
    ports.rememberBilling(answer === "on");
    for (const listener of billingListeners) listener();
  };

  const watch = createConnectPlanWatch({
    ...ports,
    accountId: () => ports.session()?.accountId ?? null,
    readPlan: async () => {
      if (billingOff()) return NO_BILLING_PLAN;
      const plan = await ports.readPlan();
      if (plan === null) return null;
      heard(plan.billing);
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
    checkoutOpened: watch.checkoutOpened,
    report: ports.report,
  });

  return {
    ...watch,
    accountChanged: () => {
      watch.accountChanged();
      purchases.accountChanged();
    },
    purchases,
    readOffers: async () => {
      if (billingOff()) return NO_BILLING_OFFERS;
      const offers = await ports.readOffers();
      if (offers === null) return null;
      heard(offers.billing);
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

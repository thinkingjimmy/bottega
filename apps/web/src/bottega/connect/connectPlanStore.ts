/**
 * [INPUT]: createConnectPlanWatch and createConnectPurchaseFlow, the relay client's plan requests, the account's session, this client's local storage, and the toast manager.
 * [OUTPUT]: connectPlanStore, the app's one source of the account's plan with its one purchase flow and the list prices, and createConnectPlanStore for a caller that brings its own relay. Once the relay answered that it does not bill, the store asks it nothing more in this session.
 * [POS]: Bottega Connect billing: connects the plan state of packages/client-runtime to the relay, to local storage and to the user. The Connect page and the settings sidebar read it through useConnectPlan.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  createConnectPlanWatch,
  type ConnectPlanWatch,
  type ConnectPlanWatchPorts,
} from "@t3tools/client-runtime/bottega/connect-plan-watch";
import {
  type ConnectPurchaseFlow,
  type ConnectPurchaseFlowPorts,
  createConnectPurchaseFlow,
  type PurchaseFlowReport,
} from "@t3tools/client-runtime/bottega/connect-purchase-flow";
import { ManagedRelay, managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import type { RelayPublicOffersResponse } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { getLocale, getMessages, msg } from "gt-react";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { toastManager } from "~/components/ui/toast";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";
import { runtime } from "~/lib/runtime";
import { appAtomRegistry, subscribeAtomChanges } from "~/rpc/atomRegistry";
import {
  CONNECT_PLAN_STORAGE_KEY,
  ConnectPlanStorageSchema,
  EMPTY_CONNECT_PLAN_STORAGE,
  withoutPendingPurchase,
  withPendingPurchase,
} from "./connectPlan.logic";

export interface ConnectPlanStore extends ConnectPlanWatch {
  /** The one purchase flow: every Buy, Renew and Upgrade goes through it. */
  readonly purchases: ConnectPurchaseFlow;
  /** The list prices, which need no account. Null when they could not be read. */
  readonly readOffers: () => Promise<RelayPublicOffersResponse | null>;
  /** Whether the relay's last answer on this client said that it bills. */
  readonly billingWasOn: () => boolean;
}

export interface ConnectPlanStorePorts
  extends
    ConnectPlanWatchPorts,
    Pick<ConnectPurchaseFlowPorts, "createPurchaseLink" | "createOrdersLink" | "report"> {
  readonly readOffers: ConnectPlanStore["readOffers"];
  readonly billingWasOn: () => boolean;
  /** Keeps what the relay last said about billing, for a screen that cannot ask. */
  readonly rememberBilling: (on: boolean) => void;
}

export function createConnectPlanStore(ports: ConnectPlanStorePorts): ConnectPlanStore {
  // "Off" is the relay's own configuration, not an account's: once it said so, no screen of
  // this session asks it about plans or prices again.
  let billingOff = false;
  let lastHeard: "on" | "off" | null = null;
  const heard = (billing: "on" | "off") => {
    billingOff = billing === "off";
    if (billing !== lastHeard) ports.rememberBilling(billing === "on");
    lastHeard = billing;
  };

  const watch = createConnectPlanWatch({
    ...ports,
    readPlan: async () => {
      if (billingOff) return { billing: "off" };
      const plan = await ports.readPlan();
      if (plan !== null) heard(plan.billing);
      return plan;
    },
  });
  const billedPlan = () => {
    const { plan } = watch.getState();
    return plan?.billing === "on" ? plan : null;
  };
  const purchases = createConnectPurchaseFlow({
    accountId: ports.accountId,
    plan: billedPlan,
    readPlan: () => watch.refresh({ force: true }),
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
      if (billingOff) return { billing: "off", offers: [] };
      const offers = await ports.readOffers();
      if (offers !== null) heard(offers.billing);
      return offers;
    },
    billingWasOn: ports.billingWasOn,
  };
}

type Relay = ManagedRelay.ManagedRelayClient["Service"];

/** One request to the relay. Null without an answer: the screens keep what they show. */
async function ask<A, E>(request: (relay: Relay) => Effect.Effect<A, E>): Promise<A | null> {
  const exit = await runtime
    .runPromiseExit(Effect.flatMap(ManagedRelay.ManagedRelayClient, request))
    .catch(() => null);
  return exit !== null && Exit.isSuccess(exit) ? exit.value : null;
}

/** One request of the signed-in account. Null without an account or without an answer. */
async function askAsAccount<A, E>(
  request: (relay: Relay, clerkToken: string) => Effect.Effect<A, E>,
): Promise<A | null> {
  const session = appAtomRegistry.get(managedRelaySessionAtom);
  if (session === null) return null;
  const clerkToken = await Effect.runPromise(session.readClerkToken()).catch(() => null);
  // The request is the account's that was signed in when it was asked for.
  if (!clerkToken || appAtomRegistry.get(managedRelaySessionAtom) !== session) return null;
  return ask((relay) => request(relay, clerkToken));
}

/** The one message a stopped purchase leaves. */
async function reportPurchase(report: PurchaseFlowReport): Promise<void> {
  const m = await getMessages();
  switch (report.kind) {
    case "pop-up-blocked":
      toastManager.add({
        type: "error",
        title: m(msg("Allow pop-ups for this site, then try again.")),
      });
      return;
    case "page-failed":
      toastManager.add({
        type: "error",
        title: m(msg("Could not open the page.")),
        description: m(msg("Try again in a moment.")),
      });
      return;
    case "computers-off": {
      const computers = new Intl.ListFormat(getLocale(), { type: "conjunction" }).format(
        report.computers,
      );
      toastManager.add({
        type: "warning",
        title: m(
          msg`Remote control is now off for ${{ computers }}. Nothing was bought. Turn it on again at each of those computers.`,
        ),
      });
    }
  }
}

const BILLING_SEEN_STORAGE_KEY = "bottega:connect-billing-on:v1";

const readStorage = () =>
  readLocalStorageValue(
    CONNECT_PLAN_STORAGE_KEY,
    EMPTY_CONNECT_PLAN_STORAGE,
    ConnectPlanStorageSchema,
  );
const updateStorage = (update: (storage: typeof EMPTY_CONNECT_PLAN_STORAGE) => typeof storage) =>
  writeLocalStorageValue(
    CONNECT_PLAN_STORAGE_KEY,
    update,
    EMPTY_CONNECT_PLAN_STORAGE,
    ConnectPlanStorageSchema,
  );

export const connectPlanStore: ConnectPlanStore = createConnectPlanStore({
  now: () => Date.now(),
  accountId: () => appAtomRegistry.get(managedRelaySessionAtom)?.accountId ?? null,
  readPlan: () => askAsAccount((relay, clerkToken) => relay.getPlan({ clerkToken })),
  readPurchaseStatus: (purchaseId) =>
    askAsAccount((relay, clerkToken) => relay.getPlanPurchaseStatus({ clerkToken, purchaseId })),
  loadPurchase: (accountId) => readStorage().pendingPurchases[accountId] ?? null,
  savePurchase: (accountId, purchase) =>
    updateStorage((storage) => withPendingPurchase(storage, accountId, purchase)),
  clearPurchase: (accountId, purchaseId) =>
    updateStorage((storage) => withoutPendingPurchase(storage, accountId, purchaseId)),
  // Fires for this window's writes and for another window's.
  subscribePurchases: (listener) => subscribeLocalStorageKey(CONNECT_PLAN_STORAGE_KEY, listener),
  createPurchaseLink: async (payload) =>
    (
      await askAsAccount((relay, clerkToken) =>
        relay.createPlanPurchaseLink({ clerkToken, payload }),
      )
    )?.url ?? null,
  createOrdersLink: async (payload) =>
    (await askAsAccount((relay, clerkToken) => relay.createPlanOrdersLink({ clerkToken, payload })))
      ?.url ?? null,
  report: (report) => void reportPurchase(report),
  // A build without a relay has nobody to ask.
  readOffers: async () => (hasCloudPublicConfig() ? ask((relay) => relay.listPlanOffers()) : null),
  billingWasOn: () => readLocalStorageValue(BILLING_SEEN_STORAGE_KEY, false, Schema.Boolean),
  rememberBilling: (on) =>
    writeLocalStorageValue(BILLING_SEEN_STORAGE_KEY, on, false, Schema.Boolean),
});

// A sign-in, a sign-out and a change of account each start from nothing.
subscribeAtomChanges(managedRelaySessionAtom, () => connectPlanStore.accountChanged());

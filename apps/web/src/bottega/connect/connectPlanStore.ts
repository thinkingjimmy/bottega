/**
 * [INPUT]: createConnectPlanWatch, the relay client's plan requests, the account's session, and this client's local storage.
 * [OUTPUT]: connectPlanStore, the app's one source of the account's plan with the requests a purchase needs (the checkout link, the orders link, the list prices), and createConnectPlanStore for a caller that brings its own relay.
 * [POS]: Bottega Connect billing: connects the plan state of packages/client-runtime to the relay and to local storage. The Connect page and the settings sidebar read it through useConnectPlan.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  createConnectPlanWatch,
  type ConnectPlanWatch,
  type ConnectPlanWatchPorts,
} from "@t3tools/client-runtime/bottega/connect-plan-watch";
import { ManagedRelay, managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import type {
  RelayPlanOrdersLinkRequest,
  RelayPlanPurchaseLinkRequest,
  RelayPublicOffersResponse,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { runtime } from "~/lib/runtime";
import { appAtomRegistry, subscribeAtomChanges } from "~/rpc/atomRegistry";
import {
  CONNECT_PLAN_STORAGE_KEY,
  ConnectPlanStorageSchema,
  EMPTY_CONNECT_PLAN_STORAGE,
  withPendingPurchase,
} from "./connectPlan.logic";

export interface ConnectPlanStore extends ConnectPlanWatch {
  /** The checkout's address, valid for 10 minutes. Null when the relay gave none. */
  readonly createPurchaseLink: (payload: RelayPlanPurchaseLinkRequest) => Promise<string | null>;
  /** The address of the account's orders and receipts. Null when the relay gave none. */
  readonly createOrdersLink: (payload: RelayPlanOrdersLinkRequest) => Promise<string | null>;
  /** The list prices, which need no account. Null when they could not be read. */
  readonly readOffers: () => Promise<RelayPublicOffersResponse | null>;
  /** Whether the relay's last answer on this client said that it bills. */
  readonly billingWasOn: () => boolean;
}

export interface ConnectPlanStorePorts extends ConnectPlanWatchPorts {
  readonly createPurchaseLink: ConnectPlanStore["createPurchaseLink"];
  readonly createOrdersLink: ConnectPlanStore["createOrdersLink"];
  readonly readOffers: ConnectPlanStore["readOffers"];
  readonly billingWasOn: () => boolean;
  /** Keeps what the relay last said about billing, for a screen that cannot ask. */
  readonly rememberBilling: (on: boolean) => void;
}

export function createConnectPlanStore(ports: ConnectPlanStorePorts): ConnectPlanStore {
  const watch = createConnectPlanWatch({
    ...ports,
    readPlan: async () => {
      const plan = await ports.readPlan();
      if (plan !== null) ports.rememberBilling(plan.billing === "on");
      return plan;
    },
  });
  return {
    ...watch,
    createPurchaseLink: ports.createPurchaseLink,
    createOrdersLink: ports.createOrdersLink,
    readOffers: async () => {
      const offers = await ports.readOffers();
      if (offers !== null) ports.rememberBilling(offers.billing === "on");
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
  return clerkToken ? ask((relay) => request(relay, clerkToken)) : null;
}

const BILLING_SEEN_STORAGE_KEY = "bottega:connect-billing-on:v1";

export const connectPlanStore: ConnectPlanStore = createConnectPlanStore({
  now: () => Date.now(),
  accountId: () => appAtomRegistry.get(managedRelaySessionAtom)?.accountId ?? null,
  readPlan: () => askAsAccount((relay, clerkToken) => relay.getPlan({ clerkToken })),
  readPurchaseStatus: (purchaseId) =>
    askAsAccount((relay, clerkToken) => relay.getPlanPurchaseStatus({ clerkToken, purchaseId })),
  loadPurchase: (accountId) =>
    readLocalStorageValue(
      CONNECT_PLAN_STORAGE_KEY,
      EMPTY_CONNECT_PLAN_STORAGE,
      ConnectPlanStorageSchema,
    ).pendingPurchases[accountId] ?? null,
  savePurchase: (accountId, purchase) =>
    writeLocalStorageValue(
      CONNECT_PLAN_STORAGE_KEY,
      (storage) => withPendingPurchase(storage, accountId, purchase),
      EMPTY_CONNECT_PLAN_STORAGE,
      ConnectPlanStorageSchema,
    ),
  createPurchaseLink: async (payload) =>
    (
      await askAsAccount((relay, clerkToken) =>
        relay.createPlanPurchaseLink({ clerkToken, payload }),
      )
    )?.url ?? null,
  createOrdersLink: async (payload) =>
    (await askAsAccount((relay, clerkToken) => relay.createPlanOrdersLink({ clerkToken, payload })))
      ?.url ?? null,
  // A build without a relay has nobody to ask.
  readOffers: async () => (hasCloudPublicConfig() ? ask((relay) => relay.listPlanOffers()) : null),
  billingWasOn: () => readLocalStorageValue(BILLING_SEEN_STORAGE_KEY, false, Schema.Boolean),
  rememberBilling: (on) =>
    writeLocalStorageValue(BILLING_SEEN_STORAGE_KEY, on, false, Schema.Boolean),
});

// A sign-in, a sign-out and a change of account each start from nothing.
subscribeAtomChanges(managedRelaySessionAtom, () => connectPlanStore.accountChanged());

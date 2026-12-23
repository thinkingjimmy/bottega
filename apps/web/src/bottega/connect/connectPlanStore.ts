/**
 * [INPUT]: createConnectPlanStore, the relay client's plan requests and its listing of the account's computers, the account's session, this client's local storage, the toast manager, and the request that tells this computer's server to check its plan.
 * [OUTPUT]: connectPlanStore, the app's one source of the account's plan with its one purchase flow, the list prices and the decision whether the relay bills.
 * [POS]: Bottega Connect billing: connects the plan store of packages/client-runtime to the relay, to local storage and to the user. The Connect page and the settings sidebar read it through useConnectPlan.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type ConnectPlanStore,
  createConnectPlanStore,
} from "@t3tools/client-runtime/bottega/connect-plan-store";
import type { PurchaseFlowReport } from "@t3tools/client-runtime/bottega/connect-purchase-flow";
import { ManagedRelay, managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { getLocale, getMessages, msg } from "gt-react";

import {
  checkThisComputersPlan,
  thisComputerKnowsPlans,
} from "~/bottega/access/pausedRemoteControl";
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
  purchaseReturnsKept,
  withoutPendingPurchase,
  withoutPurchaseReturn,
  withPendingPurchase,
  withPurchaseReturn,
} from "./connectPlan.logic";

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
  const list = (names: ReadonlyArray<string>) =>
    new Intl.ListFormat(getLocale(), { type: "conjunction" }).format(names);
  switch (report.kind) {
    case "pop-up-blocked":
      toastManager.add({
        type: "error",
        title: m(msg("Allow pop-ups for this site, then try again.")),
      });
      return;
    case "plan-failed":
      toastManager.add({ type: "error", title: m(msg("Could not read your plan. Try again.")) });
      return;
    case "plan-changed":
      toastManager.add({
        type: "warning",
        title: m(msg("Your plan changed. Check the options again.")),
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
      const computers = list(report.computers);
      const maybeOff = list(report.maybeOff);
      // The turn-off of a computer can fail after the relay took it: then nobody can say.
      const unsure = m(
        msg`Remote control may be off for ${{ computers: maybeOff }}. Check at each of those computers.`,
      );
      if (report.computers.length === 0) {
        toastManager.add({
          type: "warning",
          title: unsure,
          description: m(msg("Nothing was bought.")),
        });
        return;
      }
      toastManager.add({
        type: "warning",
        title: m(
          msg`Remote control is now off for ${{ computers }}. Nothing was bought. Turn it on again at each of those computers.`,
        ),
        ...(report.maybeOff.length > 0 ? { description: unsure } : {}),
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
  // A new object for each sign-in, also of the same account.
  session: () => appAtomRegistry.get(managedRelaySessionAtom),
  readPlan: () => askAsAccount((relay, clerkToken) => relay.getPlan({ clerkToken })),
  readPurchaseStatus: (purchaseId) =>
    askAsAccount((relay, clerkToken) => relay.getPlanPurchaseStatus({ clerkToken, purchaseId })),
  loadPurchases: (accountId) =>
    Object.values(readStorage().pendingPurchases[accountId] ?? {}).sort(
      (a, b) => b.since - a.since,
    ),
  savePurchase: (accountId, purchase) =>
    updateStorage((storage) => withPendingPurchase(storage, accountId, purchase)),
  clearPurchase: (accountId, purchaseId) =>
    updateStorage((storage) => withoutPendingPurchase(storage, accountId, purchaseId)),
  loadReturns: () => purchaseReturnsKept(readStorage().returns, Date.now()),
  saveReturn: (ret) => updateStorage((storage) => withPurchaseReturn(storage, ret, Date.now())),
  clearReturn: (purchaseId) =>
    updateStorage((storage) => withoutPurchaseReturn(storage, purchaseId)),
  // Fires for this window's writes and for another window's.
  subscribePurchases: (listener) => subscribeLocalStorageKey(CONNECT_PLAN_STORAGE_KEY, listener),
  readAccountComputers: async () =>
    (await askAsAccount((relay, clerkToken) => relay.listEnvironments({ clerkToken })))?.map(
      (environment) => environment.environmentId,
    ) ?? null,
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
  checkHostPlan: checkThisComputersPlan,
  hostKnowsPlans: thisComputerKnowsPlans,
});

// A sign-in, a sign-out and a change of account each start from nothing.
subscribeAtomChanges(managedRelaySessionAtom, () => connectPlanStore.accountChanged());

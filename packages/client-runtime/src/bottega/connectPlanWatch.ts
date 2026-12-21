/**
 * [INPUT]: What reading a plan needs of the world, as ports: the signed-in account, the relay's plan and purchase-status requests, the record of the purchase this client waits for, and a clock.
 * [OUTPUT]: createConnectPlanWatch: the one source of an account's plan in a client. It reads the plan when asked, every 5 seconds for 10 minutes after a checkout was opened or until the plan's version changes, and it follows a purchase the buyer came back from until the relay has recorded it.
 * [POS]: Bottega Connect billing: the client's plan state. Every screen reads this one source, so they agree. The web client connects it to the relay in apps/web/src/bottega/connect/connectPlanStore.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RelayClientPlanResponse, RelayPlanPurchaseStatusResponse } from "@t3tools/contracts";

import { PAYMENT_CONFIRMATION_WINDOW_MS, type PendingPlanPurchase } from "./connectPlan.ts";

/** How often the plan and a waiting purchase are read while something is expected to change. */
const PLAN_POLL_INTERVAL_MS = 5_000;
/** How long the plan is polled after a checkout was opened: the life of a purchase link. */
const CHECKOUT_WATCH_MS = 10 * 60_000;
/** A screen that mounts, or a window that comes back, reuses an answer this fresh. */
const PLAN_FRESH_MS = 5_000;

export interface ConnectPlanWatchState {
  /** The account the rest belongs to. */
  readonly accountId: string | null;
  /** The relay's last answer; null before the first one. A failed read keeps the last answer. */
  readonly plan: RelayClientPlanResponse | null;
  /** The purchase the buyer came back from and the relay has not recorded yet. */
  readonly purchase: PendingPlanPurchase | null;
}

export interface ConnectPlanWatchPorts {
  readonly now: () => number;
  /** The signed-in account, or null. */
  readonly accountId: () => string | null;
  /** The relay's answer, or null when it gave none. */
  readonly readPlan: () => Promise<RelayClientPlanResponse | null>;
  /** The relay's answer, or null when it gave none. */
  readonly readPurchaseStatus: (
    purchaseId: string,
  ) => Promise<RelayPlanPurchaseStatusResponse | null>;
  /** The purchase this client waits for, kept by account so that a restart does not lose it. */
  readonly loadPurchase: (accountId: string) => PendingPlanPurchase | null;
  readonly savePurchase: (accountId: string, purchase: PendingPlanPurchase | null) => void;
}

export interface ConnectPlanWatch {
  readonly getState: () => ConnectPlanWatchState;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Reads the plan, and the waiting purchase when there is one. Without `force`, an answer
   * younger than 5 seconds is reused, so two screens that mount together ask once.
   */
  readonly refresh: (options?: { readonly force?: boolean }) => Promise<void>;
  /** A checkout was opened: the plan is polled until its version changes or 10 minutes pass. */
  readonly checkoutOpened: () => void;
  /** The buyer came back from the "purchase done" page with this purchase. Nothing while the relay does not bill. */
  readonly purchaseReturned: (purchaseId: string) => void;
  /**
   * The signed-in account changed: nothing of the last account stays, and the new account's
   * plan is read when a screen is subscribed.
   */
  readonly accountChanged: () => void;
}

const SIGNED_OUT: ConnectPlanWatchState = { accountId: null, plan: null, purchase: null };

export function createConnectPlanWatch(ports: ConnectPlanWatchPorts): ConnectPlanWatch {
  let state = SIGNED_OUT;
  const listeners = new Set<() => void>();
  let planRead: Promise<void> | null = null;
  let planReadAt: number | null = null;
  /** The purchase whose status is being read. */
  let purchaseRead: PendingPlanPurchase | null = null;
  /** While set, the plan is polled until `until` or until its version is no longer `version`. */
  let checkout: { readonly until: number; readonly version: number | null } | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;

  const show = (next: ConnectPlanWatchState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const planVersion = () => (state.plan?.billing === "on" ? state.plan.version : null);

  const checkoutWatched = () =>
    checkout !== null && ports.now() < checkout.until && planVersion() === checkout.version;

  /** A relay that does not bill is asked nothing about a purchase. */
  const billingOn = () => state.plan?.billing === "on";

  /** A purchase is polled for an hour; after that it is read when a screen asks. */
  const purchasePolled = () =>
    billingOn() &&
    state.purchase !== null &&
    ports.now() - state.purchase.since < PAYMENT_CONFIRMATION_WINDOW_MS;

  const schedule = () => {
    if (!checkoutWatched()) checkout = null;
    const needed = checkout !== null || purchasePolled();
    if (needed && interval === null) {
      // oxlint-disable-next-line effecttsgo/global-timers -- The screens drive this watch, outside an Effect runtime.
      interval = setInterval(tick, PLAN_POLL_INTERVAL_MS);
    } else if (!needed && interval !== null) {
      clearInterval(interval);
      interval = null;
    }
  };

  /** Brings the state to the signed-in account. True when the account is signed in. */
  const sync = (): boolean => {
    const accountId = ports.accountId();
    if (accountId !== state.accountId) {
      checkout = null;
      // A read for the last account is still on its way; its answer is dropped.
      planRead = null;
      planReadAt = null;
      show(
        accountId === null
          ? SIGNED_OUT
          : { accountId, plan: null, purchase: ports.loadPurchase(accountId) },
      );
      schedule();
    }
    return accountId !== null;
  };

  const readPlan = (): Promise<void> => {
    if (planRead !== null) return planRead;
    const accountId = state.accountId;
    const read = ports
      .readPlan()
      .catch(() => null)
      .then((plan) => {
        if (planRead === read) planRead = null;
        // An answer for an account that left, or no answer, changes nothing.
        if (plan === null || accountId !== state.accountId || accountId !== ports.accountId()) {
          return;
        }
        planReadAt = ports.now();
        // A poll that finds nothing new does not make the screens draw again.
        if (JSON.stringify(plan) !== JSON.stringify(state.plan)) show({ ...state, plan });
        schedule();
      });
    planRead = read;
    return read;
  };

  const forgetPurchase = (accountId: string) => {
    ports.savePurchase(accountId, null);
    show({ ...state, purchase: null });
    schedule();
  };

  const readPurchase = async (): Promise<void> => {
    const { accountId, purchase } = state;
    if (accountId === null || purchase === null || purchaseRead === purchase) return;
    if (!billingOn()) return;
    purchaseRead = purchase;
    const status = await ports.readPurchaseStatus(purchase.purchaseId).catch(() => null);
    if (purchaseRead === purchase) purchaseRead = null;
    if (state.accountId !== accountId || state.purchase !== purchase) return;
    // "pending" and no answer wait for the next read. Every other answer ends the wait: the
    // relay recorded the purchase, or it holds no purchase of this account to wait for.
    if (status === null || status.state === "pending") return;
    forgetPurchase(accountId);
    if (status.state !== "recorded") return;
    // A read that started before the purchase was recorded may carry the plan of before it.
    await planRead;
    await readPlan();
  };

  function tick() {
    if (!sync()) return;
    schedule();
    if (checkout !== null) void readPlan();
    if (purchasePolled()) void readPurchase();
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh: async (options) => {
      if (!sync()) return;
      const fresh =
        options?.force !== true && planReadAt !== null && ports.now() - planReadAt < PLAN_FRESH_MS;
      if (fresh) return;
      // The plan first: it says whether the relay bills at all.
      await readPlan();
      await readPurchase();
    },
    checkoutOpened: () => {
      if (!sync()) return;
      checkout = { until: ports.now() + CHECKOUT_WATCH_MS, version: planVersion() };
      schedule();
    },
    purchaseReturned: (purchaseId) => {
      if (!sync() || state.accountId === null || !billingOn()) return;
      if (state.purchase?.purchaseId !== purchaseId) {
        const purchase = { purchaseId, since: ports.now() };
        ports.savePurchase(state.accountId, purchase);
        show({ ...state, purchase });
      }
      schedule();
      void readPurchase();
    },
    accountChanged: () => {
      // A screen that shows the plan is open: the new account's plan is read for it.
      if (sync() && listeners.size > 0) void readPlan();
    },
  };
}

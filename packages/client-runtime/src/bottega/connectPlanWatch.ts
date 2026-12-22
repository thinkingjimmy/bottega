/**
 * [INPUT]: What reading a plan needs of the world, as ports: the signed-in account, the relay's plan and purchase-status requests, the record of the purchase this client waits for, and a clock.
 * [OUTPUT]: createConnectPlanWatch: the one source of an account's plan in a client. It reads the plan when asked, at the moment the plan ends, and every 5 seconds while a change is expected (after a checkout was opened, after remote control changed for an account without a plan). It follows a purchase the buyer came back from until the relay has recorded it, and keeps a purchase that the relay holds for a check. It says when an answer has another version or status than the one before it.
 * [POS]: Bottega Connect billing: the client's plan state. Every screen reads this one source, so they agree. The web client connects it to the relay in apps/web/src/bottega/connect/connectPlanStore.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-timers -- The screens drive this watch, outside an Effect runtime.
import type { RelayClientPlanResponse, RelayPlanPurchaseStatusResponse } from "@t3tools/contracts";

import {
  type ConnectPlan,
  PAYMENT_CONFIRMATION_WINDOW_MS,
  type PendingPlanPurchase,
  planEndsAt,
} from "./connectPlan.ts";

/** How often the plan and a waiting purchase are read while something is expected to change. */
const PLAN_POLL_INTERVAL_MS = 5_000;
/** How long the plan is polled after a checkout was opened: the life of a purchase link. */
const CHECKOUT_WATCH_MS = 10 * 60_000;
/** How long the plan is polled for a change the relay is about to make by itself. */
const EXPECTED_CHANGE_WATCH_MS = 60_000;
/** A screen that mounts, or a window that comes back, reuses an answer this fresh. */
const PLAN_FRESH_MS = 5_000;
/** How often a returned purchase is asked about again while the relay gives no answer. */
const RETURN_CHECK_TRIES = 12;
/** The relay decides the end by its own clock; the read waits this long past it. */
const PLAN_END_MARGIN_MS = 2_000;
/** Timers take at most 2^31 - 1 ms; a year is longer, so a far end is looked at again each day. */
const PLAN_END_LOOK_MS = 24 * 60 * 60_000;

export interface ConnectPlanWatchState {
  /** The account the rest belongs to. */
  readonly accountId: string | null;
  /** The relay's last answer; null before the first one. A failed read keeps the last answer. */
  readonly plan: RelayClientPlanResponse | null;
  /** The purchase the buyer came back from and that gives no plan yet. */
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
  readonly savePurchase: (accountId: string, purchase: PendingPlanPurchase) => void;
  /** Removes the account's purchase when it is this one; a newer one stays. */
  readonly clearPurchase: (accountId: string, purchaseId: string) => void;
  /** Reports each change of the record, also one that another window made. */
  readonly subscribePurchases?: (listener: () => void) => () => void;
  /** The account's plan has another version or status than the last answer had. */
  readonly planChanged?: () => void;
}

export interface ConnectPlanWatch {
  readonly getState: () => ConnectPlanWatchState;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Reads the plan and the waiting purchase. Without `force`, an answer younger than 5
   * seconds is reused, so two screens that mount together ask once. Resolves with the plan
   * the relay answered while it bills; null when it does not bill or gave no answer.
   */
  readonly refresh: (options?: { readonly force?: boolean }) => Promise<ConnectPlan | null>;
  /** A checkout was opened: the plan is polled until its version changes or 10 minutes pass. */
  readonly checkoutOpened: () => void;
  /**
   * The account turned remote control on or off, or switched it. The plan is read again: it
   * lists the computers that are on, and the first turn-on starts the trial.
   */
  readonly remoteControlChanged: () => void;
  /**
   * The buyer came back from the "purchase done" page with this purchase. The relay is asked
   * about it first: a purchase it does not know changes nothing.
   */
  readonly purchaseReturned: (purchaseId: string) => void;
  /** The user closed the notice of a purchase that the relay holds for a check. */
  readonly dismissReview: () => void;
  /**
   * The signed-in account changed: nothing of the last account stays, and the new account's
   * plan and waiting purchase are read when a screen is subscribed.
   */
  readonly accountChanged: () => void;
}

const SIGNED_OUT: ConnectPlanWatchState = { accountId: null, plan: null, purchase: null };

const samePurchase = (left: PendingPlanPurchase | null, right: PendingPlanPurchase | null) =>
  left?.purchaseId === right?.purchaseId &&
  left?.since === right?.since &&
  left?.review?.atVersion === right?.review?.atVersion &&
  (left?.review === undefined) === (right?.review === undefined);

/** A change the relay is expected to make: the plan is polled until `done` or `until`. */
interface Expectation {
  readonly until: number;
  readonly done: (plan: ConnectPlan) => boolean;
}

export function createConnectPlanWatch(ports: ConnectPlanWatchPorts): ConnectPlanWatch {
  let state = SIGNED_OUT;
  const listeners = new Set<() => void>();
  /** The read that is on its way. It resolves with the relay's answer when that was taken. */
  let planRead: Promise<RelayClientPlanResponse | null> | null = null;
  let planReadAt: number | null = null;
  /** The purchase whose status is being read. */
  let purchaseRead: PendingPlanPurchase | null = null;
  /** A purchase from a return link that the relay has not answered about yet. It shows nothing. */
  let returned: { readonly purchaseId: string; tries: number; reading: boolean } | null = null;
  let expectations: ReadonlyArray<Expectation> = [];
  let interval: ReturnType<typeof setInterval> | null = null;
  let endTimer: ReturnType<typeof setTimeout> | null = null;

  const show = (next: ConnectPlanWatchState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const billedPlan = (): ConnectPlan | null => (state.plan?.billing === "on" ? state.plan : null);

  /** A purchase is polled for an hour; after that, and while it is held for a check, it is read when a screen asks. */
  const purchasePolled = () =>
    billedPlan() !== null &&
    state.purchase !== null &&
    state.purchase.review === undefined &&
    ports.now() - state.purchase.since < PAYMENT_CONFIRMATION_WINDOW_MS;

  const schedule = () => {
    const plan = billedPlan();
    expectations = expectations.filter(
      ({ until, done }) => ports.now() < until && (plan === null || !done(plan)),
    );
    const needed = expectations.length > 0 || purchasePolled() || returned !== null;
    if (needed && interval === null) {
      interval = setInterval(tick, PLAN_POLL_INTERVAL_MS);
    } else if (!needed && interval !== null) {
      clearInterval(interval);
      interval = null;
    }
  };

  const watchFor = (forMs: number, done: Expectation["done"]) => {
    expectations = [...expectations, { until: ports.now() + forMs, done }];
    schedule();
  };

  /** One read at the moment the plan ends by time alone, so an open screen does not keep the old plan. */
  const scheduleEnd = () => {
    if (endTimer !== null) clearTimeout(endTimer);
    endTimer = null;
    const plan = billedPlan();
    const endsAt = plan === null ? null : planEndsAt(plan);
    if (plan === null || endsAt === null) return;
    const wait = endsAt + PLAN_END_MARGIN_MS - ports.now();
    // An end that has passed was read already; the screens say "ended" by the time itself.
    if (wait <= PLAN_END_MARGIN_MS) return;
    endTimer = setTimeout(
      () => {
        endTimer = null;
        if (ports.now() < endsAt) return scheduleEnd();
        if (!sync()) return;
        // The relay may be a moment behind this clock.
        const { status } = plan;
        watchFor(EXPECTED_CHANGE_WATCH_MS, (next) => next.status !== status);
        void readPlan();
      },
      Math.min(wait, PLAN_END_LOOK_MS),
    );
  };

  /** Brings the state to the signed-in account. True when the account is signed in. */
  const sync = (): boolean => {
    const accountId = ports.accountId();
    if (accountId !== state.accountId) {
      expectations = [];
      returned = null;
      // A read for the last account is still on its way; its answer is dropped.
      planRead = null;
      planReadAt = null;
      show(
        accountId === null
          ? SIGNED_OUT
          : { accountId, plan: null, purchase: ports.loadPurchase(accountId) },
      );
      schedule();
      scheduleEnd();
    }
    return accountId !== null;
  };

  const setPurchase = (accountId: string, purchase: PendingPlanPurchase) => {
    // Shown first: the record's own change notice then finds nothing new.
    show({ ...state, purchase });
    ports.savePurchase(accountId, purchase);
    schedule();
  };

  const forgetPurchase = (accountId: string, purchaseId: string) => {
    if (state.purchase?.purchaseId === purchaseId) show({ ...state, purchase: null });
    ports.clearPurchase(accountId, purchaseId);
    schedule();
  };

  const acceptPlan = (plan: RelayClientPlanResponse) => {
    planReadAt = ports.now();
    if (plan.billing === "off") {
      // A relay that does not bill is asked nothing more: not about a change that was
      // expected, and not about a purchase from a link.
      expectations = [];
      returned = null;
    }
    const previous = billedPlan();
    // A poll that finds nothing new does not make the screens draw again.
    if (JSON.stringify(plan) !== JSON.stringify(state.plan)) show({ ...state, plan });
    // A first answer is no change: nobody knows what the plan was before it.
    if (
      previous !== null &&
      plan.billing === "on" &&
      (plan.version !== previous.version || plan.status !== previous.status)
    ) {
      ports.planChanged?.();
    }
    const { accountId, purchase } = state;
    if (accountId !== null && purchase?.review !== undefined && plan.billing === "on") {
      if (purchase.review.atVersion === null) {
        setPurchase(accountId, { ...purchase, review: { atVersion: plan.version } });
      } else if (purchase.review.atVersion !== plan.version) {
        // The check ended one way or the other: the plan says which.
        forgetPurchase(accountId, purchase.purchaseId);
      }
    }
    schedule();
    scheduleEnd();
  };

  const readPlan = (): Promise<RelayClientPlanResponse | null> => {
    if (planRead !== null) return planRead;
    const accountId = state.accountId;
    const read: Promise<RelayClientPlanResponse | null> = ports
      .readPlan()
      .catch(() => null)
      .then((plan) => {
        if (planRead === read) planRead = null;
        // An answer for an account that left, or no answer, changes nothing.
        if (plan === null || accountId !== state.accountId || accountId !== ports.accountId()) {
          return null;
        }
        acceptPlan(plan);
        return plan;
      });
    planRead = read;
    return read;
  };

  /**
   * A read that started before a change may carry the plan of before it, so this one starts
   * after that read. It resolves with its own answer, never with an older one.
   */
  const readPlanAfterChange = async () => {
    await planRead;
    return readPlan();
  };

  /**
   * What the relay said about a purchase. "pending" and no answer wait for the next read.
   * "recorded" for a check keeps the purchase with the plan's version, unless another
   * purchase was accepted while that plan was read. Every other answer ends the wait: the
   * purchase gives the plan, or the relay holds no purchase of this account to wait for.
   */
  const settle = async (
    accountId: string,
    purchase: PendingPlanPurchase,
    status: RelayPlanPurchaseStatusResponse,
  ) => {
    if (status.state === "pending") return setPurchase(accountId, purchase);
    if (status.state !== "recorded") return forgetPurchase(accountId, purchase.purchaseId);
    if (status.outcome !== "review") {
      forgetPurchase(accountId, purchase.purchaseId);
      return readPlanAfterChange();
    }
    // The plan read can be slow. A purchase that is accepted while it runs (a second return,
    // or another window's change of the record) is newer than this answer and stays.
    const held = state.purchase;
    await readPlanAfterChange();
    if (state.accountId !== accountId || !samePurchase(state.purchase, held)) return;
    setPurchase(accountId, {
      ...purchase,
      review: { atVersion: billedPlan()?.version ?? null },
    });
  };

  const readPurchase = async (): Promise<void> => {
    const { accountId, purchase } = state;
    if (accountId === null || purchase === null || purchaseRead === purchase) return;
    // A relay that does not bill is asked nothing about a purchase, and a purchase that is
    // held for a check ends with the plan's version, not with its own status.
    if (billedPlan() === null || purchase.review !== undefined) return;
    purchaseRead = purchase;
    const status = await ports.readPurchaseStatus(purchase.purchaseId).catch(() => null);
    if (purchaseRead === purchase) purchaseRead = null;
    if (state.accountId !== accountId || state.purchase !== purchase) return;
    if (status !== null && status.state !== "pending") await settle(accountId, purchase, status);
  };

  /** Asks the relay about a returned purchase before it takes the place of anything. */
  const readReturned = async (): Promise<void> => {
    const accountId = state.accountId;
    const asked = returned;
    if (accountId === null || asked === null || asked.reading) return;
    asked.reading = true;
    const status = await ports.readPurchaseStatus(asked.purchaseId).catch(() => null);
    asked.reading = false;
    if (state.accountId !== accountId || returned !== asked) return;
    if (status === null) {
      asked.tries += 1;
      if (asked.tries >= RETURN_CHECK_TRIES) returned = null;
      return schedule();
    }
    returned = null;
    schedule();
    // A purchase the relay does not hold for this account leaves the one that waits alone.
    if (status.state === "unknown") return;
    await settle(accountId, { purchaseId: asked.purchaseId, since: ports.now() }, status);
  };

  const refreshNow = async (afterChange = false) => {
    // The plan first: it says whether the relay bills at all. A caller that needs the facts
    // of now does not take the answer of a read that is already on its way.
    const plan = await (afterChange ? readPlanAfterChange() : readPlan());
    await readPurchase();
    return plan;
  };

  function tick() {
    if (!sync()) return;
    schedule();
    if (expectations.length > 0) void readPlan();
    if (purchasePolled()) void readPurchase();
    if (returned !== null) void readReturned();
  }

  // Another window of this account took a purchase up, or saw it recorded.
  ports.subscribePurchases?.(() => {
    const { accountId } = state;
    if (accountId === null || accountId !== ports.accountId()) return;
    const stored = ports.loadPurchase(accountId);
    if (samePurchase(stored, state.purchase)) return;
    const ended = stored === null;
    show({ ...state, purchase: stored });
    schedule();
    // The other window saw the purchase recorded: the plan is new here too.
    if (ended && listeners.size > 0) void readPlanAfterChange();
  });

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh: async (options) => {
      if (!sync()) return null;
      const fresh =
        options?.force !== true && planReadAt !== null && ports.now() - planReadAt < PLAN_FRESH_MS;
      if (fresh) return billedPlan();
      const plan = await refreshNow(options?.force === true);
      return plan?.billing === "on" ? plan : null;
    },
    checkoutOpened: () => {
      if (!sync()) return;
      const version = billedPlan()?.version ?? null;
      watchFor(CHECKOUT_WATCH_MS, (plan) => plan.version !== version);
    },
    remoteControlChanged: () => {
      if (!sync()) return;
      // Nobody shows the plan of a relay that was never asked; the next screen reads it.
      if (state.plan === null && planRead === null) return;
      if (state.plan?.billing === "off") return;
      // The relay reports a first turn-on to the billing service a moment later. The first
      // read may still be on its way: the plan it brings can be the one of before the change.
      if (state.plan === null || billedPlan()?.status === "none") {
        watchFor(EXPECTED_CHANGE_WATCH_MS, (plan) => plan.status !== "none");
      }
      void readPlanAfterChange();
    },
    purchaseReturned: (purchaseId) => {
      if (!sync() || billedPlan() === null) return;
      if (state.purchase?.purchaseId === purchaseId) {
        schedule();
        return void readPurchase();
      }
      if (returned?.purchaseId !== purchaseId) {
        returned = { purchaseId, tries: 0, reading: false };
      }
      schedule();
      void readReturned();
    },
    dismissReview: () => {
      const { accountId, purchase } = state;
      if (accountId === null || purchase?.review === undefined) return;
      forgetPurchase(accountId, purchase.purchaseId);
    },
    accountChanged: () => {
      // A screen that shows the plan is open: the new account is read for it.
      if (sync() && listeners.size > 0) void refreshNow();
    },
  };
}

/**
 * [INPUT]: What reading a plan needs of the world, as ports: the signed-in account, the relay's plan and purchase-status requests, the record of the purchases this client waits for and of the returns no account has claimed, and a clock.
 * [OUTPUT]: createConnectPlanWatch: the one source of an account's plan in a client. It reads the plan when asked, at the moment the plan ends, and every 5 seconds while a change is expected (after a checkout was opened, after remote control changed for an account without a plan). It follows each purchase the buyer came back from until the relay has recorded it — one client can wait for several, and each ends on its own — and keeps a purchase that the relay holds for a check: when the plan's version moves, its status is asked again instead of dropping it. An accepted purchase stays this client's until a plan read that started after the "recorded" answer has succeeded; a failed read is tried again at the next tick and on refresh. A return link can belong to another account: the return waits, nothing of it shows until the relay confirms it, and a sign-in or a refresh asks about it again. The watch says when an answer has another version or status than the one before it.
 * [POS]: Bottega Connect billing: the client's plan state. Every screen reads this one source, so they agree; consumers read `purchase` — the newest waiting one, else the newest held one — so buying stays closed while any purchase waits. The web client connects it to the relay in apps/web/src/bottega/connect/connectPlanStore.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-timers -- The screens drive this watch, outside an Effect runtime.
import type {
  RelayClientPlanResponse,
  RelayPlanPurchaseStatusResponse,
} from "@t3tools/contracts/bottega";

import {
  type ConnectPlan,
  PAYMENT_CONFIRMATION_WINDOW_MS,
  type PendingPlanPurchase,
  planEndsAt,
  PURCHASE_RETURN_KEPT_MS,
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
  /** Every purchase of the account that this client waits for. */
  readonly purchases: ReadonlyArray<PendingPlanPurchase>;
  /**
   * The purchase the screens show: the newest that is not held for a check, else the newest
   * held one, else null. Buying stays closed while any purchase waits.
   */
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
  /** The purchases this client waits for, kept by account so that a restart does not lose them. */
  readonly loadPurchases: (accountId: string) => ReadonlyArray<PendingPlanPurchase>;
  /** Adds the purchase or replaces the one with its id. */
  readonly savePurchase: (accountId: string, purchase: PendingPlanPurchase) => void;
  /** Removes the purchase with this id; the account's other purchases stay. */
  readonly clearPurchase: (accountId: string, purchaseId: string) => void;
  /**
   * The returns no account has claimed, pruned of the ones older than a day. A return link can
   * belong to another account than the one that is signed in, so they are not kept by account.
   */
  readonly loadReturns: () => ReadonlyArray<{ purchaseId: string; since: number }>;
  readonly saveReturn: (ret: { purchaseId: string; since: number }) => void;
  readonly clearReturn: (purchaseId: string) => void;
  /** Reports each change of the record, also one that another window made. */
  readonly subscribePurchases?: (listener: () => void) => () => void;
  /** The account's plan has another version or status than the last answer had. */
  readonly planChanged?: () => void;
}

export interface ConnectPlanWatch {
  readonly getState: () => ConnectPlanWatchState;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Reads the plan and the waiting purchases. Without `force`, an answer younger than 5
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
   * The buyer came back from the "purchase done" page with this purchase. A purchase this
   * client already waits for is polled. Any other id is saved as a return first — it can
   * belong to another account — and the relay is asked before anything of it shows.
   */
  readonly purchaseReturned: (purchaseId: string) => void;
  /** The user closed the notice of the purchase that the relay holds for a check. */
  readonly dismissReview: () => void;
  /**
   * The signed-in account changed: nothing of the last account stays, and the new account's
   * plan and waiting purchases are read when a screen is subscribed. The returns that are
   * left are asked for it once its plan says that the relay bills.
   */
  readonly accountChanged: () => void;
}

const SIGNED_OUT: ConnectPlanWatchState = {
  accountId: null,
  plan: null,
  purchases: [],
  purchase: null,
};

/** The same purchase, however often the record was read again: same id, start and check. */
const samePurchase = (left: PendingPlanPurchase | null, right: PendingPlanPurchase | null) =>
  left?.purchaseId === right?.purchaseId &&
  left?.since === right?.since &&
  left?.review?.atVersion === right?.review?.atVersion &&
  (left?.review === undefined) === (right?.review === undefined);

/** The purchase the screens show: the newest waiting one, else the newest held one. */
const deriveShown = (purchases: ReadonlyArray<PendingPlanPurchase>): PendingPlanPurchase | null => {
  const newestFirst = [...purchases].sort((a, b) => b.since - a.since);
  return (
    newestFirst.find((purchase) => purchase.review === undefined) ??
    newestFirst.find((purchase) => purchase.review !== undefined) ??
    null
  );
};

/** A change the relay is expected to make: the plan is polled until `done` or `until`. */
interface Expectation {
  readonly until: number;
  readonly done: (plan: ConnectPlan) => boolean;
}

export function createConnectPlanWatch(ports: ConnectPlanWatchPorts): ConnectPlanWatch {
  let state: ConnectPlanWatchState = SIGNED_OUT;
  const listeners = new Set<() => void>();
  /** The read that is on its way. It resolves with the relay's answer when that was taken. */
  let planRead: Promise<RelayClientPlanResponse | null> | null = null;
  let planReadAt: number | null = null;
  /** The purchases whose status is being read, by id. */
  const purchaseReads = new Map<string, PendingPlanPurchase>();
  /**
   * The returns no account has claimed, by purchase id. They are this client's, not the
   * account's: a sign-out keeps them, and each sign-in asks about them again.
   */
  const returns = new Map<string, { since: number; tries: number; reading: boolean }>();
  /** Returns the relay answered "unknown" for in this sign-in; the next sign-in asks again. */
  const unknownReturns = new Set<string>();
  /** Held purchases whose plan version moved: their status is asked again. */
  const heldRechecks = new Set<string>();
  let expectations: ReadonlyArray<Expectation> = [];
  let interval: ReturnType<typeof setInterval> | null = null;
  let endTimer: ReturnType<typeof setTimeout> | null = null;

  const show = (next: ConnectPlanWatchState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const billedPlan = (): ConnectPlan | null => (state.plan?.billing === "on" ? state.plan : null);

  /** The purchase as this watch still holds it, or null when another write replaced or ended it. */
  const stillMine = (purchase: PendingPlanPurchase): PendingPlanPurchase | null =>
    state.purchases.find((held) => samePurchase(held, purchase)) ?? null;

  /** A purchase is polled for an hour; after that it is read when a screen asks. */
  const purchasePolled = (purchase: PendingPlanPurchase) =>
    billedPlan() !== null &&
    (purchase.review === undefined || heldRechecks.has(purchase.purchaseId)) &&
    ports.now() - purchase.since < PAYMENT_CONFIRMATION_WINDOW_MS;

  /** A return is asked about until the relay names it, or twelve times without an answer. */
  const returnAskable = (purchaseId: string): boolean => {
    const ret = returns.get(purchaseId);
    return (
      ret !== undefined &&
      state.accountId !== null &&
      billedPlan() !== null &&
      ret.tries < RETURN_CHECK_TRIES &&
      ports.now() - ret.since < PURCHASE_RETURN_KEPT_MS &&
      !unknownReturns.has(purchaseId)
    );
  };

  const schedule = () => {
    const plan = billedPlan();
    expectations = expectations.filter(
      ({ until, done }) => ports.now() < until && (plan === null || !done(plan)),
    );
    const needed =
      expectations.length > 0 ||
      state.purchases.some(purchasePolled) ||
      [...returns.keys()].some(returnAskable);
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

  /** Drops the returns older than a day, also from memory, so the same link can register again. */
  const dropExpiredReturns = () => {
    for (const [purchaseId, ret] of returns) {
      if (ports.now() - ret.since >= PURCHASE_RETURN_KEPT_MS) {
        returns.delete(purchaseId);
        unknownReturns.delete(purchaseId);
        ports.clearReturn(purchaseId);
      }
    }
  };

  /** Brings the state to the signed-in account. True when the account is signed in. */
  const sync = (): boolean => {
    dropExpiredReturns();
    const accountId = ports.accountId();
    if (accountId !== state.accountId) {
      expectations = [];
      // A sign-in asks again about the returns that are left, also the ones the relay did
      // not answer or know. They stay this client's: a sign-out does not drop them.
      unknownReturns.clear();
      for (const ret of returns.values()) ret.tries = 0;
      for (const stored of ports.loadReturns()) {
        // One that is older than a day is nobody's now: nothing asks about it again.
        if (
          !returns.has(stored.purchaseId) &&
          ports.now() - stored.since < PURCHASE_RETURN_KEPT_MS
        ) {
          returns.set(stored.purchaseId, { since: stored.since, tries: 0, reading: false });
        }
      }
      // A read for the last account is still on its way; its answer is dropped.
      planRead = null;
      planReadAt = null;
      if (accountId === null) {
        show(SIGNED_OUT);
      } else {
        const purchases = ports.loadPurchases(accountId);
        show({ accountId, plan: null, purchases, purchase: deriveShown(purchases) });
      }
      schedule();
      scheduleEnd();
    }
    return accountId !== null;
  };

  const setPurchase = (accountId: string, purchase: PendingPlanPurchase) => {
    // Shown first: the record's own change notice then finds nothing new.
    const purchases = [
      purchase,
      ...state.purchases.filter((p) => p.purchaseId !== purchase.purchaseId),
    ];
    show({ ...state, purchases, purchase: deriveShown(purchases) });
    ports.savePurchase(accountId, purchase);
    schedule();
  };

  const forgetPurchase = (accountId: string, purchaseId: string) => {
    heldRechecks.delete(purchaseId);
    const purchases = state.purchases.filter((p) => p.purchaseId !== purchaseId);
    show({ ...state, purchases, purchase: deriveShown(purchases) });
    ports.clearPurchase(accountId, purchaseId);
    schedule();
  };

  const acceptPlan = (plan: RelayClientPlanResponse) => {
    // A billing-off answer is not stamped, and it ends the stamp of the answer before it:
    // while the hold serves it no request is made anyway, and after it — or after a pause
    // that lifts the hold — the first ordinary refresh must ask again.
    planReadAt = plan.billing === "off" ? null : ports.now();
    if (plan.billing === "off") {
      // A relay that does not bill is asked nothing more about a change that was expected.
      expectations = [];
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
    const { accountId } = state;
    if (accountId !== null && plan.billing === "on") {
      for (const purchase of state.purchases) {
        if (purchase.review === undefined) continue;
        if (purchase.review.atVersion !== plan.version) {
          // The version moved — with two purchases, another one can have moved it — so the
          // purchase is not dropped: its status is asked again, and a check that ended is
          // settled by that answer.
          heldRechecks.add(purchase.purchaseId);
          void readPurchase(purchase);
        }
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
   * An accepted purchase ends only once a plan read that started after the "recorded" answer
   * has succeeded; a failed read is tried again at the next tick and on refresh.
   */
  const settle = async (
    accountId: string,
    purchase: PendingPlanPurchase,
    status: RelayPlanPurchaseStatusResponse,
    /** The plan's version from before the status request: what the answer speaks for. */
    versionBefore: number,
  ) => {
    if (status.state !== "recorded") return forgetPurchase(accountId, purchase.purchaseId);
    if (status.outcome !== "review") {
      let settled = purchase;
      if (purchase.review !== undefined) {
        // It is confirmed now: no longer held for the check, so it cannot be dismissed, and
        // its hour starts now. The stored object is replaced, so what follows compares it.
        settled = { purchaseId: purchase.purchaseId, since: ports.now() };
        setPurchase(accountId, settled);
      }
      const plan = await readPlanAfterChange();
      if (state.accountId !== accountId || stillMine(settled) === null) return;
      // The read gave no answer: the purchase stays, and the next tick asks again.
      if (plan === null) return;
      forgetPurchase(accountId, settled.purchaseId);
      return;
    }
    // The saved version is the plan's from before the status was asked: a read that brings a
    // newer one asks again through the recheck, and a recheck whose version did not move saves
    // it, so nothing loops. Nothing is written after the read: a purchase that another window
    // ended meanwhile does not come back.
    heldRechecks.delete(purchase.purchaseId);
    setPurchase(accountId, { ...purchase, review: { atVersion: versionBefore } });
    await readPlanAfterChange();
  };

  const readPurchase = async (purchase: PendingPlanPurchase): Promise<void> => {
    const accountId = state.accountId;
    if (accountId === null || purchaseReads.has(purchase.purchaseId)) return;
    // A relay that does not bill is asked nothing about a purchase, and a purchase that is
    // held for a check is asked again only when the plan's version moved.
    const planNow = billedPlan();
    if (planNow === null) return;
    if (purchase.review !== undefined && !heldRechecks.has(purchase.purchaseId)) return;
    purchaseReads.set(purchase.purchaseId, purchase);
    const versionBefore = planNow.version;
    const status = await ports.readPurchaseStatus(purchase.purchaseId).catch(() => null);
    // Marked as being read until it is settled, so two reads of one purchase cannot overlap.
    try {
      if (state.accountId !== accountId || stillMine(purchase) === null) return;
      // No answer keeps a recheck marked: the next tick asks again.
      if (status !== null && status.state !== "pending") {
        await settle(accountId, purchase, status, versionBefore);
      }
    } finally {
      if (purchaseReads.get(purchase.purchaseId) === purchase) {
        purchaseReads.delete(purchase.purchaseId);
        // A plan version that arrived while this read was being settled only marked the
        // purchase, and a purchase older than an hour has no timer that would ask again:
        // the mark is settled by one more read now. A settle clears the mark, so nothing
        // loops on a version that did not move; "pending" and no answer wait as before.
        const held = state.purchases.find((p) => p.purchaseId === purchase.purchaseId);
        if (
          status !== null &&
          status.state !== "pending" &&
          held?.review !== undefined &&
          heldRechecks.has(held.purchaseId)
        ) {
          void readPurchase(held);
        }
      }
    }
  };

  /** Asks the relay about a return before anything of it shows. */
  const readReturned = async (purchaseId: string): Promise<void> => {
    const accountId = state.accountId;
    const asked = returns.get(purchaseId);
    const planNow = billedPlan();
    if (accountId === null || asked === undefined || asked.reading || planNow === null) return;
    asked.reading = true;
    const versionBefore = planNow.version;
    const status = await ports.readPurchaseStatus(purchaseId).catch(() => null);
    asked.reading = false;
    // The answer is the account's that was asked; another sign-in asks for itself.
    if (state.accountId !== accountId || returns.get(purchaseId) !== asked) return;
    if (status === null) {
      asked.tries += 1;
      // After twelve times the asking stops, but the return stays: the next refresh or
      // sign-in asks again, and a day after it arrived the record drops it.
      return schedule();
    }
    if (status.state === "unknown") {
      // Not this account's: the return waits for the sign-in it belongs to.
      unknownReturns.add(purchaseId);
      return schedule();
    }
    returns.delete(purchaseId);
    ports.clearReturn(purchaseId);
    schedule();
    // The relay confirmed that the return is this account's: now it may show, with the
    // return's own start, so its hour is the buyer's and not the confirmation's.
    const purchase: PendingPlanPurchase = { purchaseId, since: asked.since };
    setPurchase(accountId, purchase);
    if (status.state !== "pending") await settle(accountId, purchase, status, versionBefore);
  };

  const refreshNow = async (afterChange = false) => {
    // The plan first: it says whether the relay bills at all. A caller that needs the facts
    // of now does not take the answer of a read that is already on its way.
    const plan = await (afterChange ? readPlanAfterChange() : readPlan());
    // Each purchase that waits is asked about once, however long it has waited.
    await Promise.all(
      state.purchases
        .filter((purchase) => purchase.review === undefined)
        .map((purchase) => readPurchase(purchase)),
    );
    for (const purchaseId of returns.keys()) {
      if (returnAskable(purchaseId)) void readReturned(purchaseId);
    }
    return plan;
  };

  function tick() {
    if (!sync()) return;
    schedule();
    if (expectations.length > 0) void readPlan();
    for (const purchase of state.purchases) {
      if (purchasePolled(purchase)) void readPurchase(purchase);
    }
    for (const purchaseId of returns.keys()) {
      if (returnAskable(purchaseId)) void readReturned(purchaseId);
    }
  }

  // Another window of this account took a purchase up, or saw one recorded.
  ports.subscribePurchases?.(() => {
    const { accountId } = state;
    if (accountId === null || accountId !== ports.accountId()) return;
    const stored = ports.loadPurchases(accountId);
    const before = new Map(state.purchases.map((purchase) => [purchase.purchaseId, purchase]));
    const after = new Map(stored.map((purchase) => [purchase.purchaseId, purchase]));
    const same =
      before.size === after.size &&
      [...after.values()].every((purchase) =>
        samePurchase(before.get(purchase.purchaseId) ?? null, purchase),
      );
    if (same) return;
    const ended = [...before.keys()].some((purchaseId) => !after.has(purchaseId));
    show({ ...state, purchases: stored, purchase: deriveShown(stored) });
    schedule();
    // The other window saw a purchase recorded: the plan is new here too.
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
      // A screen that comes back asks again about the returns that went unanswered. The tick
      // asks them, and it must run also when the plan itself is fresh and nothing is read.
      for (const ret of returns.values()) {
        if (ret.tries >= RETURN_CHECK_TRIES) ret.tries = 0;
      }
      schedule();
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
      dropExpiredReturns();
      if (!sync()) return;
      const known = state.purchases.find((purchase) => purchase.purchaseId === purchaseId);
      if (known !== undefined) {
        // A purchase this client already waits for is simply polled; its hour does not restart.
        schedule();
        return void readPurchase(known);
      }
      // Saved first: the return can belong to another account, and it survives a restart.
      // While the relay does not bill nothing is asked, as before.
      if (!returns.has(purchaseId)) {
        const since = ports.now();
        returns.set(purchaseId, { since, tries: 0, reading: false });
        ports.saveReturn({ purchaseId, since });
      }
      schedule();
      if (returnAskable(purchaseId)) void readReturned(purchaseId);
    },
    dismissReview: () => {
      const { accountId, purchase } = state;
      // Ends the one that is shown.
      if (accountId === null || purchase?.review === undefined) return;
      forgetPurchase(accountId, purchase.purchaseId);
    },
    accountChanged: () => {
      // A screen that shows the plan is open, or a return still waits for its account: the
      // new account is read for it.
      if (sync() && (listeners.size > 0 || returns.size > 0)) void refreshNow();
    },
  };
}

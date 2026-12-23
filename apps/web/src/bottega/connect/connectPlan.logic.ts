/**
 * [INPUT]: The account id, the purchases buyers came back from, and the record this client keeps about plans.
 * [OUTPUT]: The stored record of the Connect page's plan state (the purchases each account waits for, the purchase returns no account has claimed, and the accounts that closed the trial notice), its updates, the dates the plan's lines show, and resolveHostPlanCheckOnOpen: whether a screen that opens tells this computer's server to check the plan.
 * [POS]: Pure web-side model of Bottega Connect's plan: what local storage keeps and how a date reads. The plan's rules are in packages/client-runtime/src/bottega/connectPlan.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { PendingPlanPurchase } from "@t3tools/client-runtime/bottega/connect-plan";
import * as Schema from "effect/Schema";

// A sign-out clears environments, so the record lives in its own key, by account.
export const CONNECT_PLAN_STORAGE_KEY = "bottega:connect-plan:v2";

export const PurchaseReturnSchema = Schema.Struct({
  purchaseId: Schema.String,
  since: Schema.Number,
});

export type PurchaseReturn = typeof PurchaseReturnSchema.Type;

export const ConnectPlanStorageSchema = Schema.Struct({
  pendingPurchases: Schema.Record(
    Schema.String,
    Schema.Record(
      Schema.String,
      Schema.Struct({
        purchaseId: Schema.String,
        since: Schema.Number,
        review: Schema.optionalKey(Schema.Struct({ atVersion: Schema.NullOr(Schema.Number) })),
      }),
    ),
  ),
  // A return link can belong to another account than the one that is signed in: the id waits
  // here until a sign-in confirms it, for a day.
  returns: Schema.Array(PurchaseReturnSchema),
  trialNoticeClosedAccounts: Schema.Array(Schema.String),
});

export type ConnectPlanStorage = typeof ConnectPlanStorageSchema.Type;

export const EMPTY_CONNECT_PLAN_STORAGE: ConnectPlanStorage = {
  pendingPurchases: {},
  returns: [],
  trialNoticeClosedAccounts: [],
};

/** A return nobody has claimed is dropped a day after it arrived. */
export const PURCHASE_RETURN_KEPT_MS = 24 * 60 * 60 * 1000;

export function purchaseReturnsKept(
  returns: ReadonlyArray<PurchaseReturn>,
  now: number,
): ReadonlyArray<PurchaseReturn> {
  return returns.filter((ret) => now - ret.since < PURCHASE_RETURN_KEPT_MS);
}

/** Adds the purchase or replaces the one with its id. */
export function withPendingPurchase(
  storage: ConnectPlanStorage,
  accountId: string,
  purchase: PendingPlanPurchase,
): ConnectPlanStorage {
  const account = storage.pendingPurchases[accountId] ?? {};
  return {
    ...storage,
    pendingPurchases: {
      ...storage.pendingPurchases,
      [accountId]: { ...account, [purchase.purchaseId]: purchase },
    },
  };
}

/** Removes the purchase with this id; the account's other purchases stay. */
export function withoutPendingPurchase(
  storage: ConnectPlanStorage,
  accountId: string,
  purchaseId: string,
): ConnectPlanStorage {
  const account = storage.pendingPurchases[accountId];
  if (!account || !(purchaseId in account)) return storage;
  const { [purchaseId]: _ended, ...rest } = account;
  if (Object.keys(rest).length > 0) {
    return { ...storage, pendingPurchases: { ...storage.pendingPurchases, [accountId]: rest } };
  }
  const { [accountId]: _empty, ...others } = storage.pendingPurchases;
  return { ...storage, pendingPurchases: others };
}

/** Adds the return unless its id is there already: the first arrival keeps its time. */
export function withPurchaseReturn(
  storage: ConnectPlanStorage,
  ret: PurchaseReturn,
  now: number,
): ConnectPlanStorage {
  const kept = purchaseReturnsKept(storage.returns, now);
  if (kept.some((existing) => existing.purchaseId === ret.purchaseId)) {
    return kept.length === storage.returns.length ? storage : { ...storage, returns: kept };
  }
  return { ...storage, returns: [...kept, ret] };
}

export function withoutPurchaseReturn(
  storage: ConnectPlanStorage,
  purchaseId: string,
): ConnectPlanStorage {
  return {
    ...storage,
    returns: storage.returns.filter((ret) => ret.purchaseId !== purchaseId),
  };
}

export function withTrialNoticeClosed(
  storage: ConnectPlanStorage,
  accountId: string,
): ConnectPlanStorage {
  return storage.trialNoticeClosedAccounts.includes(accountId)
    ? storage
    : {
        ...storage,
        trialNoticeClosedAccounts: [...storage.trialNoticeClosedAccounts, accountId],
      };
}

/** A day without its year, in the app's language: "Dec 25". */
export function formatPlanDay(time: number, locale: string | undefined): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(time);
}

/** A date that reads the same in every language, in this device's time zone: "2027-12-23". */
export function formatPlanDate(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The check a screen sends for its opening, once. It never settles before the computer's
 * own state is read: until then the store's capability gate would drop the request silently.
 * A plan that changes under the open screen is the store's to tell, not an opening's.
 */
export function resolveHostPlanCheckOnOpen(input: {
  /** This opening was settled before. */
  readonly settled: boolean;
  /** This computer is paused, or the account's plan has ended. */
  readonly due: boolean;
  /** This computer's own state is read. */
  readonly hostKnown: boolean;
  /** Whether the relay bills is read. */
  readonly billingKnown: boolean;
}): { readonly check: boolean; readonly settled: boolean } {
  if (input.settled) return { check: false, settled: true };
  if (!input.hostKnown) return { check: false, settled: false };
  if (input.due) return { check: true, settled: true };
  return { check: false, settled: input.billingKnown };
}

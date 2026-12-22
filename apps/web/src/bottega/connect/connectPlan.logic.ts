/**
 * [INPUT]: The account id, the purchase a buyer came back from, and the record this client keeps about plans.
 * [OUTPUT]: The stored record of the Connect page's plan state (the purchase each account waits for and the accounts that closed the trial notice), its updates, the dates the plan's lines show, and resolveHostPlanCheckOnOpen: whether a screen that opens tells this computer's server to check the plan.
 * [POS]: Pure web-side model of Bottega Connect's plan: what local storage keeps and how a date reads. The plan's rules are in packages/client-runtime/src/bottega/connectPlan.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { PendingPlanPurchase } from "@t3tools/client-runtime/bottega/connect-plan";
import * as Schema from "effect/Schema";

// A sign-out clears environments, so the record lives in its own key, by account.
export const CONNECT_PLAN_STORAGE_KEY = "bottega:connect-plan:v1";

export const ConnectPlanStorageSchema = Schema.Struct({
  pendingPurchases: Schema.Record(
    Schema.String,
    Schema.Struct({
      purchaseId: Schema.String,
      since: Schema.Number,
      review: Schema.optionalKey(Schema.Struct({ atVersion: Schema.NullOr(Schema.Number) })),
    }),
  ),
  trialNoticeClosedAccounts: Schema.Array(Schema.String),
});

export type ConnectPlanStorage = typeof ConnectPlanStorageSchema.Type;

export const EMPTY_CONNECT_PLAN_STORAGE: ConnectPlanStorage = {
  pendingPurchases: {},
  trialNoticeClosedAccounts: [],
};

export function withPendingPurchase(
  storage: ConnectPlanStorage,
  accountId: string,
  purchase: PendingPlanPurchase,
): ConnectPlanStorage {
  return { ...storage, pendingPurchases: { ...storage.pendingPurchases, [accountId]: purchase } };
}

/** Removes the account's purchase when it is this one. A newer one, of another window, stays. */
export function withoutPendingPurchase(
  storage: ConnectPlanStorage,
  accountId: string,
  purchaseId: string,
): ConnectPlanStorage {
  if (storage.pendingPurchases[accountId]?.purchaseId !== purchaseId) return storage;
  const { [accountId]: _ended, ...others } = storage.pendingPurchases;
  return { ...storage, pendingPurchases: others };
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

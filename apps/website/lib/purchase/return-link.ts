/**
 * [INPUT]: The query string of the "purchase done" page, as the checkout's return sends it
 * [OUTPUT]: Exports purchaseReturnKind (which message the page may show) and purchaseReturnLink (the link that opens the desktop app with the purchase id and state)
 * [POS]: The website's half of the return from Bottega Connect's checkout; the desktop app reads the same two values from the link
 * [PROTOCOL]: Update this header when making changes.
 */

const APP_LINK = "bottega://connect/purchase";

// The billing service names a purchase "q_" and 24 characters of lower-case base32.
const PURCHASE_ID = /^q_[a-z2-7]{24}$/u;

// No checkout was opened: the link was too old, not for this account's state, or the service did not answer.
const FAILED_STATES = ["link-expired", "not-allowed", "unavailable"] as const;
const RECORDED_STATE = "recorded";

export type PurchaseReturnKind =
  | "paid"
  | typeof RECORDED_STATE
  | (typeof FAILED_STATES)[number]
  | "unknown";

function read(search: string) {
  const params = new URLSearchParams(search);
  const purchase = params.get("purchase");
  const state = params.get("state");
  return {
    purchase,
    validPurchase: purchase !== null && PURCHASE_ID.test(purchase) ? purchase : null,
    state,
    failedState: FAILED_STATES.find((candidate) => candidate === state) ?? null,
  };
}

/**
 * What the buyer came back with. Anyone can write the page's address, so "paid" is only a
 * purchase id in the service's form with no state at all, and the id is checked whatever the
 * state says. Everything else that the service does not send is "unknown": the page then says
 * nothing about a payment.
 */
export function purchaseReturnKind(search: string): PurchaseReturnKind {
  const { purchase, validPurchase, state, failedState } = read(search);
  if (purchase !== null && validPurchase === null) return "unknown";
  if (failedState !== null) return failedState;
  if (validPurchase === null) return "unknown";
  if (state === null) return "paid";
  return state === RECORDED_STATE ? RECORDED_STATE : "unknown";
}

/** The app asks the relay about a purchase before it shows anything, so the link carries only values in the service's forms. */
export function purchaseReturnLink(search: string): string {
  const { validPurchase, state, failedState } = read(search);
  const query = new URLSearchParams();
  if (validPurchase !== null) query.set("purchase", validPurchase);
  const knownState = failedState ?? (state === RECORDED_STATE ? RECORDED_STATE : null);
  if (knownState !== null) query.set("state", knownState);
  const text = query.toString();
  return text === "" ? APP_LINK : `${APP_LINK}?${text}`;
}

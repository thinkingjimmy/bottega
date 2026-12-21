/**
 * [INPUT]: The query string of the "purchase done" page, as the checkout's return sends it
 * [OUTPUT]: Exports readPurchaseReturn (the purchase id and state that the page may trust) and purchaseReturnLink (the link that opens the desktop app with them)
 * [POS]: The website's half of the return from Bottega Connect's checkout; the desktop app reads the same two values from the link
 * [PROTOCOL]: Update this header when making changes.
 */

const APP_LINK = "bottega://connect/purchase";

// The billing service names a purchase "q_" and 24 characters of lower-case base32.
const PURCHASE_ID = /^q_[a-z2-7]{24}$/u;

const PURCHASE_RETURN_STATES = ["recorded", "link-expired", "not-allowed", "unavailable"] as const;
type PurchaseReturnState = (typeof PURCHASE_RETURN_STATES)[number];

interface PurchaseReturn {
  readonly purchase: string | null;
  /** Null after a payment: the checkout then sends the purchase alone. */
  readonly state: PurchaseReturnState | null;
}

/** Anyone can write the page's address, so a value in any other form is dropped. */
export function readPurchaseReturn(search: string): PurchaseReturn {
  const params = new URLSearchParams(search);
  const purchase = params.get("purchase");
  const state = PURCHASE_RETURN_STATES.find((candidate) => candidate === params.get("state"));
  return {
    purchase: purchase !== null && PURCHASE_ID.test(purchase) ? purchase : null,
    state: state ?? null,
  };
}

export function purchaseReturnLink(search: string): string {
  const { purchase, state } = readPurchaseReturn(search);
  const query = new URLSearchParams();
  if (purchase !== null) query.set("purchase", purchase);
  if (state !== null) query.set("state", state);
  const text = query.toString();
  return text === "" ? APP_LINK : `${APP_LINK}?${text}`;
}

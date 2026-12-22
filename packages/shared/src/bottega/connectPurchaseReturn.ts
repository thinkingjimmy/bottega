/**
 * [INPUT]: The link that the website's "purchase done" page sends the buyer back with, as the desktop app receives it or as the web client's own address.
 * [OUTPUT]: connectPurchaseAppPath (the app path a `bottega://connect/purchase` link opens), and readConnectPurchaseReturn (what the buyer came back with).
 * [POS]: Shared contract of the return from Bottega Connect's checkout between apps/desktop (which receives the protocol link), apps/web (which shows the Connect page) and apps/website (which builds the link).
 * [PROTOCOL]: Update this header when making changes.
 */
import { parseUrl } from "../url.ts";
import { BOTTEGA_URL_SCHEME } from "./brand.ts";

const CONNECT_PURCHASE_ID_PARAM = "purchase";
const CONNECT_PURCHASE_STATE_PARAM = "state";
/** The Connect page of Settings: the buyer lands there. */
const CONNECT_PURCHASE_RETURN_PATH = "/settings/access";

// The billing service names a purchase "q_" and 24 characters of lower-case base32. The link
// comes from outside the app, so anything else is not a purchase.
const PURCHASE_ID = /^q_[a-z2-7]{24}$/u;
const APP_SCHEME = new RegExp(`^${BOTTEGA_URL_SCHEME}(?:-[a-z]+)?:$`, "u");
const FAILED_STATES = ["link-expired", "not-allowed", "unavailable"] as const;

export type ConnectPurchaseReturn =
  /** The purchase is paid and may not be recorded yet: the client asks the relay about it. */
  | { readonly kind: "confirming"; readonly purchaseId: string }
  /** The purchase is recorded already: the client reads the plan again. */
  | { readonly kind: "recorded" }
  /** No checkout was opened: the link was too old, not for this account's state, or the service did not answer. */
  | { readonly kind: (typeof FAILED_STATES)[number] };

/**
 * What the buyer came back with, from a query string. Null when the query is not a return:
 * a state the service does not send, or a purchase id that is not one of its ids. The id is
 * checked whatever the state says.
 */
export function readConnectPurchaseReturn(search: string): ConnectPurchaseReturn | null {
  const params = new URLSearchParams(search);
  const state = params.get(CONNECT_PURCHASE_STATE_PARAM) ?? "";
  const purchaseId = params.get(CONNECT_PURCHASE_ID_PARAM);
  if (purchaseId !== null && !PURCHASE_ID.test(purchaseId)) return null;
  // A checkout that did not open may have no purchase to name.
  const failed = FAILED_STATES.find((candidate) => candidate === state);
  if (failed !== undefined) return { kind: failed };
  if (purchaseId === null) return null;
  if (state === "recorded") return { kind: "recorded" };
  // After a payment the service sends the purchase alone.
  return state === "" ? { kind: "confirming", purchaseId } : null;
}

/**
 * The app path of `<app scheme>://connect/purchase?purchase=<id>&state=<state>` on any app
 * channel's scheme: the Connect page with the same two values. Null for any other link.
 */
export function connectPurchaseAppPath(value: string): string | null {
  const url = parseUrl(value);
  if (!url || !APP_SCHEME.test(url.protocol) || url.host !== "connect") return null;
  if (url.pathname !== "/purchase" && url.pathname !== "/purchase/") return null;
  if (readConnectPurchaseReturn(url.search) === null) return null;
  const query = new URLSearchParams();
  for (const name of [CONNECT_PURCHASE_ID_PARAM, CONNECT_PURCHASE_STATE_PARAM]) {
    const param = url.searchParams.get(name);
    if (param !== null) query.set(name, param);
  }
  return `${CONNECT_PURCHASE_RETURN_PATH}?${query}`;
}

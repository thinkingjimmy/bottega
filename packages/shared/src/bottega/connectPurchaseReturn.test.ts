/**
 * [INPUT]: Links and query strings as the checkout's return sends them, and ones that are something else.
 * [OUTPUT]: Checks which links open the Connect page and what the buyer came back with. The link comes from outside the app: a purchase id that is not the billing service's and a state it does not send are not a return.
 * [POS]: Unit tests for connectPurchaseReturn.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import { connectPurchaseAppPath, readConnectPurchaseReturn } from "./connectPurchaseReturn.ts";

const PURCHASE = "q_abcdefghijklmnopqrstuvwx";

describe("the return from the checkout", () => {
  it("opens the Connect page for the app's purchase link, on every channel's scheme", () => {
    expect(connectPurchaseAppPath(`bottega://connect/purchase?purchase=${PURCHASE}`)).toBe(
      `/settings/access?purchase=${PURCHASE}`,
    );
    expect(
      connectPurchaseAppPath(`bottega-dev://connect/purchase/?purchase=${PURCHASE}&state=recorded`),
    ).toBe(`/settings/access?purchase=${PURCHASE}&state=recorded`);
    // Only the two values travel on; nothing else of the link reaches the app's address.
    expect(
      connectPurchaseAppPath("bottega://connect/purchase?state=link-expired&machine=other#x"),
    ).toBe("/settings/access?state=link-expired");
  });

  it("leaves every other link to its own handler", () => {
    for (const link of [
      "bottega://connect/purchase",
      "bottega://connect/purchase?purchase=not-a-purchase",
      // An id of another shape is not a purchase, whatever the state says.
      "bottega://connect/purchase?purchase=bad&state=recorded",
      "bottega://connect/purchase?purchase=bad&state=unavailable",
      "bottega://connect/purchase?state=recorded",
      `bottega://connect/purchase?purchase=${PURCHASE}&state=made-up`,
      `bottega://connect/other?purchase=${PURCHASE}`,
      `bottega://pair?purchase=${PURCHASE}`,
      `https://connect/purchase?purchase=${PURCHASE}`,
      `other://connect/purchase?purchase=${PURCHASE}`,
      "not a link",
    ]) {
      expect(connectPurchaseAppPath(link), link).toBeNull();
    }
  });

  it("reads what the buyer came back with, and nothing from a link that is not the service's", () => {
    // After a payment the service sends the purchase alone.
    expect(readConnectPurchaseReturn(`?purchase=${PURCHASE}`)).toEqual({
      kind: "confirming",
      purchaseId: PURCHASE,
    });
    expect(readConnectPurchaseReturn(`?purchase=${PURCHASE}&state=recorded`)).toEqual({
      kind: "recorded",
    });
    for (const kind of ["link-expired", "not-allowed", "unavailable"] as const) {
      expect(readConnectPurchaseReturn(`?state=${kind}`)).toEqual({ kind });
      expect(readConnectPurchaseReturn(`?purchase=${PURCHASE}&state=${kind}`)).toEqual({ kind });
    }
    for (const query of [
      "?machine=studio",
      `?purchase=${PURCHASE}&state=pending`,
      `?purchase=${PURCHASE.toUpperCase()}`,
      `?purchase=${PURCHASE}x`,
      `?purchase=%20${PURCHASE}`,
      "?purchase=q_abc",
      "?purchase=pur_1",
      "?purchase=bad&state=recorded",
      "?purchase=&state=recorded",
      "?state=recorded",
      "?purchase=bad&state=link-expired",
      `?purchase=${PURCHASE}x&state=not-allowed`,
    ]) {
      expect(readConnectPurchaseReturn(query), query).toBeNull();
    }
  });
});

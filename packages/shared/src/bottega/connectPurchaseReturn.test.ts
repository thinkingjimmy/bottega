/**
 * [INPUT]: Links and query strings as the checkout's return sends them, and ones that are something else.
 * [OUTPUT]: Checks which links open the Connect page and what the buyer came back with.
 * [POS]: Unit tests for connectPurchaseReturn.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import { connectPurchaseAppPath, readConnectPurchaseReturn } from "./connectPurchaseReturn.ts";

describe("the return from the checkout", () => {
  it("opens the Connect page for the app's purchase link, on every channel's scheme", () => {
    expect(connectPurchaseAppPath("bottega://connect/purchase?purchase=pur_1&state=pending")).toBe(
      "/settings/access?purchase=pur_1&state=pending",
    );
    expect(connectPurchaseAppPath("bottega-dev://connect/purchase/?purchase=pur_1")).toBe(
      "/settings/access?purchase=pur_1",
    );
    // Only the two values travel on; nothing else of the link reaches the app's address.
    expect(
      connectPurchaseAppPath("bottega://connect/purchase?state=link-expired&machine=other#x"),
    ).toBe("/settings/access?state=link-expired");
  });

  it("leaves every other link to its own handler", () => {
    for (const link of [
      "bottega://connect/purchase",
      "bottega://connect/other?purchase=pur_1",
      "bottega://pair?purchase=pur_1",
      "https://connect/purchase?purchase=pur_1",
      "other://connect/purchase?purchase=pur_1",
      "not a link",
    ]) {
      expect(connectPurchaseAppPath(link), link).toBeNull();
    }
  });

  it("reads what the buyer came back with", () => {
    expect(readConnectPurchaseReturn("?purchase=pur_1&state=pending")).toEqual({
      kind: "confirming",
      purchaseId: "pur_1",
    });
    // A state this client does not know is still a paid purchase to ask about.
    expect(readConnectPurchaseReturn("purchase=pur_1&state=later")).toEqual({
      kind: "confirming",
      purchaseId: "pur_1",
    });
    expect(readConnectPurchaseReturn("?purchase=pur_1&state=recorded")).toEqual({
      kind: "recorded",
    });
    for (const kind of ["link-expired", "not-allowed", "unavailable"] as const) {
      expect(readConnectPurchaseReturn(`?state=${kind}`)).toEqual({ kind });
    }
    expect(readConnectPurchaseReturn("?machine=studio")).toBeNull();
    expect(readConnectPurchaseReturn(`?purchase=${"p".repeat(192)}`)).toBeNull();
  });
});

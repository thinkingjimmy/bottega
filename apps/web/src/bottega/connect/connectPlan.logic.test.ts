/**
 * [INPUT]: The record this client keeps about plans, with the purchases of two accounts.
 * [OUTPUT]: Checks that ending a purchase removes only that purchase: a newer one of the same account, taken up in another window, and the purchase of another account stay.
 * [POS]: Unit tests for connectPlan.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import {
  EMPTY_CONNECT_PLAN_STORAGE,
  withoutPendingPurchase,
  withPendingPurchase,
} from "./connectPlan.logic";

it("ends only the purchase that was named", () => {
  const first = { purchaseId: "purchase-1", since: 1 };
  const other = { purchaseId: "purchase-9", since: 2 };
  const stored = withPendingPurchase(
    withPendingPurchase(EMPTY_CONNECT_PLAN_STORAGE, "account-1", first),
    "account-2",
    other,
  );

  expect(withoutPendingPurchase(stored, "account-1", "purchase-1").pendingPurchases).toEqual({
    "account-2": other,
  });
  // Another window took a newer purchase up meanwhile: the older one's end leaves it.
  const newer = { purchaseId: "purchase-2", since: 3, review: { atVersion: 4 } };
  const replaced = withPendingPurchase(stored, "account-1", newer);
  expect(withoutPendingPurchase(replaced, "account-1", "purchase-1")).toBe(replaced);
  expect(withoutPendingPurchase(stored, "account-3", "purchase-1")).toBe(stored);
});

/**
 * [INPUT]: The record this client keeps about plans, with the purchases of two accounts.
 * [OUTPUT]: Checks that ending a purchase removes only that purchase: a newer one of the same account, taken up in another window, and the purchase of another account stay. And that a screen asks this computer's server to check the plan once for its opening, and not again for a plan that changes under it.
 * [POS]: Unit tests for connectPlan.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import {
  EMPTY_CONNECT_PLAN_STORAGE,
  resolveHostPlanCheckOnOpen,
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

it("checks the plan once for a screen's opening, and not for a plan that changes under it", () => {
  /** The screen's renders in order; each takes what the last one settled. */
  const opening = (renders: ReadonlyArray<{ readonly due: boolean; readonly known: boolean }>) => {
    let settled = false;
    return renders.map((render) => {
      const next = resolveHostPlanCheckOnOpen({ ...render, settled });
      settled = next.settled;
      return next.check;
    });
  };
  const loading = { due: false, known: false };
  const due = { due: true, known: true };
  const notDue = { due: false, known: true };

  // The readings arrive after the screen: the check waits for the one that makes it due.
  expect(opening([loading, due, due])).toEqual([false, true, false]);
  // A paused computer is known before the plan is: nothing more is waited for.
  expect(opening([{ due: true, known: false }, due])).toEqual([true, false]);
  // The screen opened with a plan that was not ended. It ends later: the plan store has
  // told the server of that change, and the screen adds no second check.
  expect(opening([loading, notDue, due])).toEqual([false, false, false]);
});

/**
 * [INPUT]: The record this client keeps about plans, with the purchases of two accounts.
 * [OUTPUT]: Checks that ending a purchase removes only that purchase: the account's other purchases and the purchase of another account stay; that a return is kept once for a day and dropped when claimed. And that a screen asks this computer's server to check the plan once for its opening, and not again for a plan that changes under it.
 * [POS]: Unit tests for connectPlan.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import { PURCHASE_RETURN_KEPT_MS } from "@t3tools/client-runtime/bottega/connect-plan";

import {
  EMPTY_CONNECT_PLAN_STORAGE,
  purchaseReturnsKept,
  resolveHostPlanCheckOnOpen,
  withoutPendingPurchase,
  withoutPurchaseReturn,
  withPendingPurchase,
  withPurchaseReturn,
} from "./connectPlan.logic";

it("ends only the purchase that was named", () => {
  const first = { purchaseId: "purchase-1", since: 1 };
  const newer = { purchaseId: "purchase-2", since: 3, review: { atVersion: 4 } };
  const other = { purchaseId: "purchase-9", since: 2 };
  const stored = withPendingPurchase(
    withPendingPurchase(
      withPendingPurchase(EMPTY_CONNECT_PLAN_STORAGE, "account-1", first),
      "account-1",
      newer,
    ),
    "account-2",
    other,
  );

  // The account's other purchase stays, and the purchase of another account.
  expect(withoutPendingPurchase(stored, "account-1", "purchase-1").pendingPurchases).toEqual({
    "account-1": { "purchase-2": newer },
    "account-2": { "purchase-9": other },
  });
  // A purchase the record does not hold ends nothing.
  expect(withoutPendingPurchase(stored, "account-1", "purchase-3")).toBe(stored);
  expect(withoutPendingPurchase(stored, "account-3", "purchase-1")).toBe(stored);
  // The last purchase's end removes the account's empty record.
  const oneOnly = withPendingPurchase(EMPTY_CONNECT_PLAN_STORAGE, "account-1", first);
  expect(withoutPendingPurchase(oneOnly, "account-1", "purchase-1").pendingPurchases).toEqual({});
});

it("keeps a return for a day, once, and drops it when it is claimed", () => {
  const ret = { purchaseId: "purchase-1", since: 10_000 };
  const stored = withPurchaseReturn(EMPTY_CONNECT_PLAN_STORAGE, ret, 10_000);
  expect(stored.returns).toEqual([ret]);
  // The same id arriving again keeps the first arrival's time.
  expect(withPurchaseReturn(stored, { purchaseId: "purchase-1", since: 20_000 }, 20_000)).toBe(
    stored,
  );
  // A day later the return is gone.
  expect(purchaseReturnsKept(stored.returns, 10_000 + PURCHASE_RETURN_KEPT_MS)).toEqual([]);
  expect(withoutPurchaseReturn(stored, "purchase-1").returns).toEqual([]);
});

it("checks the plan once for a screen's opening, and not for a plan that changes under it", () => {
  /** The screen's renders in order; each takes what the last one settled. */
  const opening = (
    renders: ReadonlyArray<{
      readonly due: boolean;
      readonly hostKnown: boolean;
      readonly billingKnown: boolean;
    }>,
  ) => {
    let settled = false;
    return renders.map((render) => {
      const next = resolveHostPlanCheckOnOpen({ ...render, settled });
      settled = next.settled;
      return next.check;
    });
  };
  const loading = { due: false, hostKnown: false, billingKnown: false };
  const due = { due: true, hostKnown: true, billingKnown: true };
  const notDue = { due: false, hostKnown: true, billingKnown: true };

  // The readings arrive after the screen: the check waits for the one that makes it due.
  expect(opening([loading, due, due])).toEqual([false, true, false]);
  // A paused computer is known before the plan is: nothing more is waited for.
  expect(opening([{ due: true, hostKnown: true, billingKnown: false }, due])).toEqual([
    true,
    false,
  ]);
  // The screen opened with a plan that was not ended. It ends later: the plan store has
  // told the server of that change, and the screen adds no second check.
  expect(opening([loading, notDue, due])).toEqual([false, false, false]);
  // Until the computer's own state is read the opening does not settle: the store's gate
  // would drop the request silently. The plan ended first; the host's reading arrives
  // later, and the check goes then — also for a buyer whose cold start reads "paused" here.
  expect(opening([{ due: true, hostKnown: false, billingKnown: true }, due])).toEqual([
    false,
    true,
  ]);
  // The plan is paid already; a paused host arrives later: one check, for its arrival.
  expect(
    opening([
      { due: false, hostKnown: false, billingKnown: true },
      { due: true, hostKnown: true, billingKnown: true },
      { due: true, hostKnown: true, billingKnown: true },
    ]),
  ).toEqual([false, true, false]);
  // Nothing is settled while billing is unread and the computer is not paused.
  expect(opening([{ due: false, hostKnown: true, billingKnown: false }, notDue])).toEqual([
    false,
    false,
  ]);
});

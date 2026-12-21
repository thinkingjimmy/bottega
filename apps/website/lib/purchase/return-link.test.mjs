/**
 * [INPUT]: Uses node:test/assert and the purchase return module
 * [OUTPUT]: Verifies which purchase id and state reach the desktop app's link, and that any other value is dropped
 * [POS]: Unit gate for the link that the "purchase done" page opens
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { purchaseReturnLink, readPurchaseReturn } from "./return-link.ts";

const PURCHASE = "q_abcdefghijklmnopqrstuvwx";
const APP_LINK = "bottega://connect/purchase";

test("a payment returns with the purchase alone", () => {
  assert.equal(purchaseReturnLink(`?purchase=${PURCHASE}`), `${APP_LINK}?purchase=${PURCHASE}`);
  assert.deepEqual(readPurchaseReturn(`?purchase=${PURCHASE}`), {
    purchase: PURCHASE,
    state: null,
  });
});

test("each state the checkout sends travels with the purchase, or without one", () => {
  for (const state of ["recorded", "link-expired", "not-allowed", "unavailable"]) {
    assert.equal(
      purchaseReturnLink(`?purchase=${PURCHASE}&state=${state}`),
      `${APP_LINK}?purchase=${PURCHASE}&state=${state}`,
    );
    assert.equal(purchaseReturnLink(`?state=${state}`), `${APP_LINK}?state=${state}`);
    assert.equal(readPurchaseReturn(`?state=${state}`).state, state);
  }
});

test("a purchase id in any other form is dropped", () => {
  for (const purchase of [
    "",
    "q_abc",
    "pur_1",
    `${PURCHASE}x`,
    PURCHASE.toUpperCase(),
    `%20${PURCHASE}`,
    "q_abcdefghijklmnopqrstuvw1",
    `${PURCHASE}%26state%3Drecorded`,
  ]) {
    assert.equal(purchaseReturnLink(`?purchase=${purchase}`), APP_LINK, purchase);
    assert.equal(
      purchaseReturnLink(`?purchase=${purchase}&state=recorded`),
      `${APP_LINK}?state=recorded`,
      purchase,
    );
  }
});

test("an unknown state is dropped, and nothing else of the query travels", () => {
  for (const state of ["", "paid", "RECORDED", "recorded ", "made-up"]) {
    assert.equal(
      purchaseReturnLink(`?purchase=${PURCHASE}&state=${encodeURIComponent(state)}`),
      `${APP_LINK}?purchase=${PURCHASE}`,
      state,
    );
    assert.equal(readPurchaseReturn(`?state=${encodeURIComponent(state)}`).state, null, state);
  }
  assert.equal(
    purchaseReturnLink(`?utm_source=mail&purchase=${PURCHASE}&email=a%40b.c#top`),
    `${APP_LINK}?purchase=${PURCHASE}`,
  );
  assert.equal(purchaseReturnLink(""), APP_LINK);
});

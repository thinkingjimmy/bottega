/**
 * [INPUT]: Uses node:test/assert and the purchase return module
 * [OUTPUT]: Verifies which message the page shows for a query, which purchase id and state reach the desktop app's link, and that any other value is dropped
 * [POS]: Unit gate for what the "purchase done" page says and the link that it opens
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { purchaseReturnKind, purchaseReturnLink } from "./return-link.ts";

const PURCHASE = "q_abcdefghijklmnopqrstuvwx";
const APP_LINK = "bottega://connect/purchase";
const BAD_PURCHASES = [
  "",
  "q_abc",
  "pur_1",
  `${PURCHASE}x`,
  PURCHASE.toUpperCase(),
  `%20${PURCHASE}`,
  "q_abcdefghijklmnopqrstuvw1",
  `${PURCHASE}%26state%3Drecorded`,
];
const UNKNOWN_STATES = ["", "paid", "failed", "RECORDED", "recorded ", "made-up"];

test("a payment is a valid purchase with no state parameter, and nothing else", () => {
  assert.equal(purchaseReturnKind(`?purchase=${PURCHASE}`), "paid");
  assert.equal(purchaseReturnLink(`?purchase=${PURCHASE}`), `${APP_LINK}?purchase=${PURCHASE}`);

  // No purchase, a purchase in another form, or a state the checkout does not send: never a success.
  assert.equal(purchaseReturnKind(""), "unknown");
  assert.equal(purchaseReturnKind("?utm_source=mail"), "unknown");
  for (const purchase of BAD_PURCHASES) {
    assert.equal(purchaseReturnKind(`?purchase=${purchase}`), "unknown", purchase);
  }
  for (const state of UNKNOWN_STATES) {
    const query = `?purchase=${PURCHASE}&state=${encodeURIComponent(state)}`;
    assert.equal(purchaseReturnKind(query), "unknown", query);
    assert.equal(purchaseReturnKind(`?state=${encodeURIComponent(state)}`), "unknown", state);
  }
});

test("a recorded purchase needs its id; a checkout that did not open may have none", () => {
  assert.equal(purchaseReturnKind(`?purchase=${PURCHASE}&state=recorded`), "recorded");
  assert.equal(purchaseReturnKind("?state=recorded"), "unknown");
  for (const state of ["link-expired", "not-allowed", "unavailable"]) {
    assert.equal(purchaseReturnKind(`?state=${state}`), state);
    assert.equal(purchaseReturnKind(`?purchase=${PURCHASE}&state=${state}`), state);
  }
  // The id is checked whatever the state says.
  for (const state of ["recorded", "link-expired", "not-allowed", "unavailable"]) {
    for (const purchase of BAD_PURCHASES) {
      const query = `?purchase=${purchase}&state=${state}`;
      assert.equal(purchaseReturnKind(query), "unknown", query);
    }
  }
});

test("each state the checkout sends travels with the purchase, or without one", () => {
  for (const state of ["recorded", "link-expired", "not-allowed", "unavailable"]) {
    assert.equal(
      purchaseReturnLink(`?purchase=${PURCHASE}&state=${state}`),
      `${APP_LINK}?purchase=${PURCHASE}&state=${state}`,
    );
    assert.equal(purchaseReturnLink(`?state=${state}`), `${APP_LINK}?state=${state}`);
  }
});

test("a purchase id in any other form is dropped from the link", () => {
  for (const purchase of BAD_PURCHASES) {
    assert.equal(purchaseReturnLink(`?purchase=${purchase}`), APP_LINK, purchase);
    assert.equal(
      purchaseReturnLink(`?purchase=${purchase}&state=recorded`),
      `${APP_LINK}?state=recorded`,
      purchase,
    );
  }
});

test("an unknown state is dropped from the link, and nothing else of the query travels", () => {
  for (const state of UNKNOWN_STATES) {
    assert.equal(
      purchaseReturnLink(`?purchase=${PURCHASE}&state=${encodeURIComponent(state)}`),
      `${APP_LINK}?purchase=${PURCHASE}`,
      state,
    );
  }
  assert.equal(
    purchaseReturnLink(`?utm_source=mail&purchase=${PURCHASE}&email=a%40b.c#top`),
    `${APP_LINK}?purchase=${PURCHASE}`,
  );
  assert.equal(purchaseReturnLink(""), APP_LINK);
});

/**
 * [INPUT]: Native bridge messages from the current wrapper and other documents.
 * [OUTPUT]: Checks that the current nonce is required for data and navigation.
 * [POS]: Unit tests for the App document's native message boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { readMobileAppMessage } from "./AppWebView.logic";

it("ignores native bridge messages and navigation from a different document", () => {
  const nonce = "active-document";
  const message = { bottega: 1, method: "db.read", id: 7 };
  const navigation = { type: "navigation" };
  for (const unexpected of [
    "{not valid json",
    JSON.stringify({ message }),
    JSON.stringify({ nonce: "previous-document", message }),
    JSON.stringify({ nonce: "previous-document", message: navigation }),
  ]) {
    expect(readMobileAppMessage(unexpected, nonce)).toBeUndefined();
  }

  expect(readMobileAppMessage(JSON.stringify({ nonce, message }), nonce)).toEqual({
    type: "message",
    message,
  });
  expect(readMobileAppMessage(JSON.stringify({ nonce, message: navigation }), nonce)).toEqual({
    type: "navigation",
  });
});

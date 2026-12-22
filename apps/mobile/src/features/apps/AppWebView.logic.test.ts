/**
 * [INPUT]: Native bridge messages, nonces, and WebView/Base lifecycle event sequences.
 * [OUTPUT]: Verifies nonce enforcement, WebView media playback gating, and Base loading-to-ready/failed state transitions.
 * [POS]: Unit tests for the App document's native message and loading boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  mobileAppWebViewMediaProps,
  nextMobileAppDocumentStatus,
  readMobileAppMessage,
} from "./AppWebView.logic";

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

it("keeps Base loading after SDK init until rendered, and fails to retry on timeout", () => {
  // Base SDK init leaves the overlay up and the startup timeout armed.
  const afterBaseInit = nextMobileAppDocumentStatus("loading", "bridgeReady", true);
  expect(afterBaseInit).toBe("loading");
  expect(nextMobileAppDocumentStatus(afterBaseInit, "timeout", true)).toBe("failed");

  // Once Base reports its initial route or header, the overlay dismisses and late timeouts ignore.
  const afterBaseRender = nextMobileAppDocumentStatus(afterBaseInit, "baseRendered", true);
  expect(afterBaseRender).toBe("ready");
  expect(nextMobileAppDocumentStatus(afterBaseRender, "timeout", true)).toBe("ready");
  expect(nextMobileAppDocumentStatus(afterBaseRender, "error", true)).toBe("failed");

  // Non-Base custom Apps still dismiss on SDK init, including a ready arriving just after timeout.
  expect(nextMobileAppDocumentStatus("loading", "bridgeReady", false)).toBe("ready");
  expect(nextMobileAppDocumentStatus("failed", "bridgeReady", false)).toBe("ready");
});

it("disables mediaPlaybackRequiresUserAction only for built-in Base so offscreen video thumbnails decode", () => {
  expect(mobileAppWebViewMediaProps(true)).toEqual({
    allowsInlineMediaPlayback: true,
    allowsFullscreenVideo: true,
    mediaPlaybackRequiresUserAction: false,
  });
  expect(mobileAppWebViewMediaProps(false)).toEqual({
    allowsInlineMediaPlayback: true,
    allowsFullscreenVideo: true,
    mediaPlaybackRequiresUserAction: true,
  });
});

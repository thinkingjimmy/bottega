/**
 * [INPUT]: AppFrameNetworkGuard with a fake Electron Session capturing its single onBeforeRequest listener.
 * [OUTPUT]: Unit tests verifying centralized single-listener dispatch, multi-App coexistence, owner cleanup, and non-interference with normal browsing.
 * [POS]: Unit tests for apps/desktop/src/bottega/appBrowser/AppFrameNetworkGuard.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it, vi } from "vite-plus/test";
import {
  createAppFrameNetworkGuard,
  desktopAppHeaders,
  type WebRequestDetailsLike,
  type WebRequestSessionLike,
} from "./AppFrameNetworkGuard.ts";

function makeFakeSession() {
  type Listener = (
    details: WebRequestDetailsLike,
    callback: (response: { cancel?: boolean }) => void,
  ) => void;
  let activeListener: Listener | null = null;
  const onBeforeRequest = vi.fn((listener: Listener | null) => {
    activeListener = listener;
  });
  const session: WebRequestSessionLike = {
    webRequest: { onBeforeRequest },
  };
  const dispatch = (frameUrl: string | undefined, requestUrl: string, resourceType = "xhr") => {
    if (!activeListener) return false;
    let cancelled = false;
    activeListener(
      {
        url: requestUrl,
        frame: frameUrl === undefined ? null : { url: frameUrl },
        resourceType,
      },
      (response) => {
        cancelled = response.cancel === true;
      },
    );
    return cancelled;
  };
  return { session, onBeforeRequest, dispatch };
}

it("installs a single onBeforeRequest listener per session across multiple concurrent Apps", () => {
  const { session, onBeforeRequest, dispatch } = makeFakeSession();
  const guard = createAppFrameNetworkGuard();

  const appA = "http://127.0.0.1:3773/api/apps/proj-1/app-a/~grantA/index.html";
  const appB = "http://127.0.0.1:3773/api/installed-apps/inst-b/snap-1/index.html";

  expect(
    guard.registerFrame({
      session,
      ownerWebContentsId: 10,
      registrationId: "reg-a",
      frameUrl: appA,
    }),
  ).toBe(true);
  expect(
    guard.registerFrame({
      session,
      ownerWebContentsId: 10,
      registrationId: "reg-b",
      frameUrl: appB,
    }),
  ).toBe(true);
  expect(onBeforeRequest).toHaveBeenCalledTimes(1);

  // Outbound external CDN, attacker exfil, and cross-App requests are blocked for both Apps.
  expect(dispatch(appA, "https://esm.sh/malicious.js", "script")).toBe(true);
  expect(dispatch(appA, "https://cdn.jsdelivr.net/npm/pkg", "script")).toBe(true);
  expect(dispatch(appA, "http://127.0.0.1:3773/api/apps/proj-1/app-b/~g/secret.js")).toBe(true);
  expect(dispatch(appB, "https://attacker.example/steal?q=1", "image")).toBe(true);
  expect(dispatch(appB, "http://127.0.0.1:3773/api/installed-apps/inst-b/snap-2/index.html")).toBe(
    true,
  );

  // Own assets, runtime SDK, own project attachments, and data/blob URLs stay allowed.
  expect(dispatch(appA, "http://127.0.0.1:3773/api/apps/proj-1/app-a/~grant2/chunk.js")).toBe(
    false,
  );
  expect(dispatch(appA, "http://127.0.0.1:3773/api/app-runtime/1/sdk.js")).toBe(false);
  expect(dispatch(appA, "http://127.0.0.1:3773/api/app-files/proj-1/~grant/abc.png")).toBe(false);
  expect(dispatch(appA, "http://127.0.0.1:3773/api/app-files/proj-other/~grant/abc.png")).toBe(
    true,
  );
  expect(dispatch(appA, "data:image/png;base64,AA==")).toBe(false);
  expect(dispatch(appB, "http://127.0.0.1:3773/api/installed-apps/inst-b/snap-1/app.js")).toBe(
    false,
  );

  // Unrelated browser tabs and workspace pages are untouched.
  expect(dispatch("https://example.com/feed", "https://cdn.example.com/app.js")).toBe(false);
  expect(dispatch("bottega://app/apps/proj-1/app-a", "https://example.com/icon.png")).toBe(false);

  // Unregistering App A leaves App B protected and normal browsing working.
  guard.unregisterFrame("reg-a");
  expect(dispatch(appA, "https://esm.sh/pkg.js")).toBe(false);
  expect(dispatch(appB, "https://attacker.example/steal")).toBe(true);
  expect(dispatch("https://example.com/feed", "https://cdn.example.com/app.js")).toBe(false);

  // Closing the owning window cleans up remaining registrations for that owner.
  guard.unregisterOwner(10);
  expect(guard.activeRegistrationCount()).toBe(0);
  expect(dispatch(appB, "https://attacker.example/steal")).toBe(false);
});

it("refuses to register non-App URLs", () => {
  const { session, onBeforeRequest } = makeFakeSession();
  const guard = createAppFrameNetworkGuard();

  expect(
    guard.registerFrame({
      session,
      ownerWebContentsId: 1,
      registrationId: "bad",
      frameUrl: "https://example.com/not-an-app",
    }),
  ).toBe(false);
  expect(onBeforeRequest).not.toHaveBeenCalled();
  expect(guard.activeRegistrationCount()).toBe(0);
});

it("sends a mount channel only to its registered desktop frame and runtime", () => {
  const guard = createAppFrameNetworkGuard();
  const { session } = makeFakeSession();
  const frameUrl = "https://work.example/api/installed-apps/inst/snap/~grant.sig/index.html";
  const frame = { url: frameUrl, parent: {} };
  const channel = "x".repeat(43);
  expect(
    guard.registerFrame({
      session,
      registrationId: "test-doc",
      ownerWebContentsId: 7,
      frameUrl,
      desktopChannel: channel,
    }),
  ).toBe(true);
  const headers = (url: string, webContentsId = 7, resourceType = "script") =>
    desktopAppHeaders(session, { url, frame, webContentsId, resourceType, requestHeaders: {} });
  expect(headers(frameUrl, 7, "subFrame")?.["X-Bottega-App-Channel"]).toBe(channel);
  expect(
    headers("https://work.example/api/app-runtime/1/~grant.sig/sdk.js")?.["X-Bottega-App-Channel"],
  ).toBe(channel);
  expect(headers(frameUrl, 8)).toBeUndefined();
  expect(headers(frameUrl.replace("~grant", "~another"))).toBeUndefined();
  expect(headers(frameUrl.replace("work.example", "other.example"))).toBeUndefined();
  expect(headers("https://work.example/api/session")).toBeUndefined();
  guard.unregisterOwner(7);
  expect(headers(frameUrl)).toBeUndefined();
});

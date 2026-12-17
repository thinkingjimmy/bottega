/**
 * [INPUT]: Synthetic CDP navigation history snapshots and initial-commit viewer gate states.
 * [OUTPUT]: Unit tests for edge cases in leading-blank history filtering, verified back-entry lookup, and initial-commit frame gating.
 * [POS]: Covers pure edge cases of Bottega's headless-tab history and blank-frame helpers without duplicating ServerBrowser integration tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeEvents from "node:events";
import { describe, expect, it, vi } from "vite-plus/test";
import type { CDPSession, Page } from "playwright-core";
import {
  createInitialCommitFrameGate,
  navigateBackAvoidingBlank,
  resolveNavigationHistoryFlags,
  resolveVerifiedBackEntryId,
} from "./serverBrowserHistory.ts";

describe("resolveNavigationHistoryFlags and resolveVerifiedBackEntryId", () => {
  it("handles null/empty history, minimal mocks, and preserves intentional intermediate blanks", () => {
    expect(resolveNavigationHistoryFlags(null)).toEqual({ canGoBack: false, canGoForward: false });
    expect(resolveNavigationHistoryFlags({ currentIndex: 0, entries: [] })).toEqual({
      canGoBack: false,
      canGoForward: false,
    });
    expect(resolveVerifiedBackEntryId(null)).toBeNull();
    expect(resolveVerifiedBackEntryId({ currentIndex: 0, entries: [] })).toBeNull();

    // Minimal test fixtures omit `url` and keep index-based navigation flags.
    expect(resolveNavigationHistoryFlags({ currentIndex: 1, entries: [{}, {}] })).toEqual({
      canGoBack: true,
      canGoForward: false,
    });
    expect(resolveVerifiedBackEntryId({ currentIndex: 1, entries: [{}, {}] })).toBeNull();

    // Multiple leading blanks are excluded, while forward history still reports accurately.
    expect(
      resolveNavigationHistoryFlags({
        currentIndex: 2,
        entries: [
          { id: 1, url: "about:blank" },
          { id: 2, url: "" },
          { id: 3, url: "http://127.0.0.1:49730/a/art_1" },
          { id: 4, url: "http://127.0.0.1:49730/a/art_1/page-2" },
        ],
      }),
    ).toEqual({ canGoBack: false, canGoForward: true });

    // An intentional intermediate about:blank between real pages stays navigable in both directions.
    const withIntermediateBlank = {
      currentIndex: 2,
      entries: [
        { id: 10, url: "http://127.0.0.1:49730/a/art_1" },
        { id: 11, url: "about:blank" },
        { id: 12, url: "http://127.0.0.1:49730/a/art_1/page-2" },
      ],
    };
    expect(resolveNavigationHistoryFlags(withIntermediateBlank)).toEqual({
      canGoBack: true,
      canGoForward: false,
    });
    expect(resolveVerifiedBackEntryId(withIntermediateBlank)).toBe(11);
  });
});

describe("navigateBackAvoidingBlank", () => {
  it("ignores earlier aborted requests and frameless requests until the requested back navigation commits", async () => {
    const events = new NodeEvents.EventEmitter();
    const mainFrame = {};
    const page = {
      mainFrame: () => mainFrame,
      on: (event: string, listener: (...args: Array<unknown>) => void) =>
        events.on(event, listener),
      off: (event: string, listener: (...args: Array<unknown>) => void) =>
        events.off(event, listener),
    };
    const navigated = Promise.withResolvers<number>();
    const session = {
      send: vi.fn(async (method: string, params?: unknown) => {
        if (method === "Page.getNavigationHistory") {
          return {
            currentIndex: 2,
            entries: [
              { id: 1, url: "about:blank" },
              { id: 2, url: "http://127.0.0.1:49730/a/art_1" },
              { id: 3, url: "http://127.0.0.1:49730/a/art_1/page-2" },
            ],
          };
        }
        if (method === "Page.navigateToHistoryEntry") {
          navigated.resolve((params as { entryId: number }).entryId);
        }
        return {};
      }),
    };

    let settled = false;
    const backPromise = navigateBackAvoidingBlank({
      page: page as unknown as Pick<Page, "mainFrame" | "on" | "off">,
      session: session as unknown as Pick<CDPSession, "send">,
      timeoutMs: 10_000,
    }).then(() => {
      settled = true;
    });

    expect(await navigated.promise).toBe(2);

    // An earlier in-flight navigation's ERR_ABORTED must not resolve Back prematurely.
    const priorRequest = {
      isNavigationRequest: () => true,
      frame: () => mainFrame,
    };
    events.emit("requestfailed", priorRequest);

    // A frameless request whose frame() throws must not raise an uncaught error or resolve Back.
    const framelessRequest = {
      isNavigationRequest: () => true,
      frame: () => {
        throw new Error("Frame for this navigation request is not available");
      },
    };
    expect(() => events.emit("request", framelessRequest)).not.toThrow();
    expect(() => events.emit("requestfailed", framelessRequest)).not.toThrow();
    await Promise.resolve();
    expect(settled).toBe(false);

    // Once Back itself commits on the main frame, navigation settles cleanly.
    events.emit("framenavigated", mainFrame);
    await backPromise;
    expect(settled).toBe(true);
  });
});

describe("createInitialCommitFrameGate", () => {
  it("defers initial still capture until navigation leaves about:blank and resets on pause or live frame", () => {
    let loading = true;
    let url = "about:blank";
    const gate = createInitialCommitFrameGate({
      get loading() {
        return loading;
      },
      page: { url: () => url },
    });
    const pushStill = vi.fn();

    expect(gate.shouldDropLiveFrame()).toBe(true);
    expect(gate.shouldCaptureStill()).toBe(false);

    // Pause clears pending initial-commit wait so a later settle does not push a stale still.
    gate.onPaused();
    loading = false;
    url = "http://127.0.0.1:49730/a/art_1";
    gate.onNavigationSettled({ canPushStill: true, pushStill });
    expect(pushStill).not.toHaveBeenCalled();

    // After resuming while still loading about:blank, settle triggers exactly one fallback still.
    loading = true;
    url = "about:blank";
    expect(gate.shouldCaptureStill()).toBe(false);
    // Settling while still on loading about:blank stays deferred.
    gate.onNavigationSettled({ canPushStill: true, pushStill });
    expect(pushStill).not.toHaveBeenCalled();

    url = "http://127.0.0.1:49730/a/art_1";
    expect(gate.shouldDropLiveFrame()).toBe(false);
    gate.onNavigationSettled({ canPushStill: true, pushStill });
    expect(pushStill).toHaveBeenCalledTimes(1);
    // Subsequent settle notifications do not duplicate the initial still.
    gate.onNavigationSettled({ canPushStill: true, pushStill });
    expect(pushStill).toHaveBeenCalledTimes(1);

    // Accepting a live frame clears the wait so a later load event does not push a fallback still.
    loading = true;
    url = "about:blank";
    expect(gate.shouldCaptureStill()).toBe(false);
    url = "http://127.0.0.1:49730/a/art_2";
    gate.onLiveFrameAccepted();
    loading = false;
    gate.onNavigationSettled({ canPushStill: true, pushStill });
    expect(pushStill).toHaveBeenCalledTimes(1);
  });
});

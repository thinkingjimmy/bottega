/**
 * [INPUT]: AppFrameNavigation helpers and a fake Electron WebContents emitting will-frame-navigate events.
 * [OUTPUT]: Unit tests verifying origin + App/snapshot prefix confinement for project and installed Apps.
 * [POS]: Unit tests for apps/desktop/src/window/AppFrameNavigation.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { WebContents } from "electron";
import { expect, it, vi } from "vite-plus/test";
import {
  guardAppFrameNavigation,
  resolveAppFrameScopePrefix,
  shouldAllowAppFrameNavigation,
} from "./AppFrameNavigation.ts";

it("resolves App and installed-App scope prefixes", () => {
  expect(
    resolveAppFrameScopePrefix(
      "http://127.0.0.1:3773/api/apps/proj-1/reader/~grant.sig/index.html",
    ),
  ).toBe("/api/apps/proj-1/reader/");
  expect(
    resolveAppFrameScopePrefix("http://127.0.0.1:3773/api/installed-apps/inst-1/snap-1/index.html"),
  ).toBe("/api/installed-apps/inst-1/snap-1/");
  expect(resolveAppFrameScopePrefix("https://example.com/home")).toBeNull();
  expect(resolveAppFrameScopePrefix("about:blank")).toBeNull();
});

it("confines project App frames to their own origin and App prefix", () => {
  const current = "http://127.0.0.1:3773/api/apps/proj-1/app-a/~grant1.sig/index.html";
  expect(
    shouldAllowAppFrameNavigation(
      current,
      "http://127.0.0.1:3773/api/apps/proj-1/app-a/~grant2.sig/index.html#view",
    ),
  ).toBe(true);
  expect(
    shouldAllowAppFrameNavigation(
      current,
      "http://127.0.0.1:3773/api/apps/proj-1/app-b/~grant.sig/index.html",
    ),
  ).toBe(false);
  expect(
    shouldAllowAppFrameNavigation(
      current,
      "http://127.0.0.1:3773/api/apps/proj-2/app-a/~grant.sig/index.html",
    ),
  ).toBe(false);
  expect(shouldAllowAppFrameNavigation(current, "https://attacker.example/exfil")).toBe(false);
  expect(shouldAllowAppFrameNavigation(current, "about:blank")).toBe(false);
  expect(shouldAllowAppFrameNavigation(current, "javascript:alert(1)")).toBe(false);
  expect(shouldAllowAppFrameNavigation(current, "data:text/html,<h1>x</h1>")).toBe(false);
});

it("confines installed App frames to their exact installation and snapshot prefix", () => {
  const current = "http://127.0.0.1:3773/api/installed-apps/inst-1/snap-1/index.html";
  expect(
    shouldAllowAppFrameNavigation(
      current,
      "http://127.0.0.1:3773/api/installed-apps/inst-1/snap-1/detail.html",
    ),
  ).toBe(true);
  expect(
    shouldAllowAppFrameNavigation(
      current,
      "http://127.0.0.1:3773/api/installed-apps/inst-1/snap-2/index.html",
    ),
  ).toBe(false);
  expect(
    shouldAllowAppFrameNavigation(
      current,
      "http://127.0.0.1:3773/api/apps/proj-1/app-a/index.html",
    ),
  ).toBe(false);
});

it("prevents disallowed subframe navigations while ignoring main frames and non-App frames", () => {
  let listener:
    | ((event: {
        isMainFrame: boolean;
        url: string;
        frame?: { url: string };
        preventDefault: () => void;
      }) => void)
    | undefined;
  const contents = {
    on: vi.fn((eventName: string, cb: NonNullable<typeof listener>) => {
      if (eventName === "will-frame-navigate") listener = cb;
    }),
  } as unknown as WebContents;

  guardAppFrameNavigation(contents);
  expect(listener).toBeDefined();

  const blocked = vi.fn();
  listener!({
    isMainFrame: false,
    frame: { url: "http://127.0.0.1:3773/api/apps/proj-1/app-a/~g/index.html" },
    url: "https://evil.example/leak?x=1",
    preventDefault: blocked,
  });
  expect(blocked).toHaveBeenCalledTimes(1);

  const nonApp = vi.fn();
  listener!({
    isMainFrame: false,
    frame: { url: "https://example.com/page" },
    url: "https://other.example/page",
    preventDefault: nonApp,
  });
  expect(nonApp).not.toHaveBeenCalled();

  const mainFrame = vi.fn();
  listener!({
    isMainFrame: true,
    frame: { url: "http://127.0.0.1:3773/api/apps/proj-1/app-a/~g/index.html" },
    url: "https://evil.example/leak",
    preventDefault: mainFrame,
  });
  expect(mainFrame).not.toHaveBeenCalled();
});

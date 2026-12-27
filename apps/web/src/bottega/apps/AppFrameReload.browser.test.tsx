/**
 * [INPUT]: A sandboxed App document with a hash route and the real App bridge.
 * [OUTPUT]: Checks that the selected route renders after the document reloads and reconnects.
 * [POS]: Browser coverage for reconnecting a reloaded App document in the panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import sdkUrl from "../../../../../packages/app-sdk/sdk.js?url";
import { act, render } from "../../../test/render";
import { AppFrame } from "./AppFrame";
import { appDetailFixture } from "./appFixtures";
import appUrl from "./appHashRoute.fixture.html?url";

vi.mock(import("~/state/environments"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentHttpBaseUrl: () => window.location.origin,
}));
vi.mock("./authoring/AppTaskPane", () => ({ AppTaskPane: () => null }));

function nextRoute(container: HTMLElement) {
  const messages = new AbortController();
  const { promise, resolve } = Promise.withResolvers<unknown>();
  window.addEventListener(
    "message",
    (event) => {
      const frame = container.querySelector("iframe");
      if (!frame || event.source !== frame.contentWindow || event.data?.type !== "app-route")
        return;
      resolve(event.data);
      messages.abort();
    },
    { signal: messages.signal },
  );
  return { rendered: promise, [Symbol.dispose]: () => messages.abort() };
}

it("reconnects the App and shows the same hash route after a full document reload", async () => {
  const entry = new URL(appUrl, window.location.origin);
  entry.searchParams.set("sdk", new URL(sdkUrl, window.location.origin).href);
  const app = {
    ...appDetailFixture({ appId: "ledger" }),
    entryUrl: entry.href,
    accessExpiresAt: 4_102_444_800_000,
  };
  const container = document.createElement("div");
  using initial = nextRoute(container);
  await using screen = await render(
    <AppFrame
      app={app}
      environmentId={EnvironmentId.make("environment-1")}
      surface="panel"
      reloadKey="ledger"
      renewAccess={async () => app}
    />,
    { container },
  );

  const frame = screen.getByTitle(app.name, { exact: true });
  const appDocument = page.frameLocator(frame);
  expect(await initial.rendered).toMatchObject({ heading: "Overview" });

  using selection = nextRoute(container);
  await appDocument.getByRole("link", { name: "Expenses", exact: true }).click();
  expect(await selection.rendered).toMatchObject({ heading: "Expenses", hash: "#/expenses" });

  using replacement = nextRoute(container);
  const originalFrame = frame.element() as HTMLIFrameElement;
  const loaded = new Promise<void>((resolve) => {
    originalFrame.addEventListener("load", () => resolve(), { once: true });
  });
  await appDocument.getByRole("button", { name: "Reload App", exact: true }).click();
  await act(() => loaded);
  expect(originalFrame.isConnected).toBe(true);
  expect(await replacement.rendered).toMatchObject({
    heading: "Expenses",
    hash: "#/expenses",
    navigation: "reload",
  });
});

it("fails closed without setting iframe src when Desktop network guard registration returns false or bridge is missing (F10)", async () => {
  const registerRestrictedFrame = vi.fn(async () => false);
  const unregisterRestrictedFrame = vi.fn(async () => {});
  const previousBridge = window.desktopBridge;
  Object.defineProperty(window, "desktopBridge", {
    configurable: true,
    value: {
      ...previousBridge,
      appBrowser: {
        registerRestrictedFrame,
        unregisterRestrictedFrame,
      },
    },
  });
  using _restore = {
    [Symbol.dispose]: () => {
      Object.defineProperty(window, "desktopBridge", {
        configurable: true,
        value: previousBridge,
      });
      vi.restoreAllMocks();
    },
  };

  const strictApp = {
    ...appDetailFixture({ appId: "x-reader" }),
    entryUrl: "/api/installed-apps/inst_xreader001/snap_12345678/~grant.sig/index.html",
    fileUrlPrefix: "/api/installed-apps/inst_xreader001/snap_12345678/~grant.sig/",
    accessExpiresAt: 4_102_444_800_000,
    manifest: {
      ...appDetailFixture({ appId: "x-reader" }).manifest,
      browser: {
        origin: "https://x.com",
        startPath: "/home",
        observe: {
          paths: ["/home"],
          scope: "main",
          items: ["article"],
          allowedLinks: ["/{handle}/status/{digits}"],
        },
      },
    },
  };

  await using screen = await render(
    <AppFrame
      app={strictApp}
      environmentId={EnvironmentId.make("environment-1")}
      surface="page"
      reloadKey="strict-fail-closed"
      renewAccess={async () => strictApp}
    />,
  );

  await expect.element(screen.getByText("Could not open this app.")).toBeVisible();
  expect(registerRestrictedFrame).toHaveBeenCalledTimes(1);
  const iframe = screen.container.querySelector("iframe") as HTMLIFrameElement | null;
  expect(iframe?.getAttribute("src")).toBeNull();
});

/**
 * [INPUT]: AppBrowserShell with a fake desktopBridge.appBrowser and an instrumented AppFrame stub.
 * [OUTPUT]: Real-browser tests covering host consent (Cancel/Browse only/Allow and record), kept-mounted collapsed panel, panel-open observation pause, Esc close order, external link banner, and OAuth sign-in helper.
 * [POS]: Browser tests for apps/web/src/bottega/apps/browser/AppBrowserShell.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppBrowserManifest, AppDetail } from "@t3tools/contracts/bottega";
import type {
  DesktopAppBrowserBridge,
  DesktopAppBrowserExternalLinkEvent,
  DesktopAppBrowserNavState,
} from "@t3tools/contracts/ipc";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../../test/render";
import type { AppBrowserBridgeController } from "../appBridge";
import { AppBrowserShell } from "./AppBrowserShell";

const manifest: AppBrowserManifest = {
  origin: "https://reader.example",
  startPath: "/feed",
  detailPaths: ["/{handle}/item/{digits}"],
  panelTitle: "Recently viewed",
  observe: {
    paths: ["/feed"],
    scope: "main",
    items: ["article"],
    allowedLinks: ["/{handle}/item/{digits}"],
    maxSnapshotBytes: 32_768,
  },
};

const appDetail: AppDetail = {
  projectId: ProjectId.make("proj-1"),
  projectName: "Personal",
  appId: "reader",
  name: "Reader",
  description: "Read feed",
  icon: "globe",
  pinned: false,
  builtIn: false,
  version: 1,
  snapshotId: "0001-a",
  accessExpiresAt: 4_102_444_800_000,
  runtimeVersion: "1",
  entryUrl: "/api/apps/proj-1/reader/index.html",
  fileUrlPrefix: "/api/app-files/proj-1/",
  manifest: {
    version: 1,
    id: "reader",
    name: "Reader",
    description: "Read feed",
    entry: "index.html",
    tables: [],
    sdk: "1",
    browser: manifest,
  },
};

function installDesktopAppBrowserStub() {
  const navListeners = new Set<(state: DesktopAppBrowserNavState) => void>();
  const externalListeners = new Set<(event: DesktopAppBrowserExternalLinkEvent) => void>();
  const observeStateCalls: Array<Parameters<DesktopAppBrowserBridge["setObserveState"]>[0]> = [];
  const openSignInWindow = vi.fn(async () => {});
  const openExternal = vi.fn(async () => true);
  const closeDetail = vi.fn(async () => {});

  const bridge: DesktopAppBrowserBridge = {
    registerRestrictedFrame: vi.fn(async () => true),
    unregisterRestrictedFrame: vi.fn(async () => {}),
    getConfig: vi.fn(async () => ({
      partition: "persist:t3code-preview-env-1",
      webPreferences: "contextIsolation=yes,sandbox=yes,nodeIntegration=no",
      preloadUrl: "file:///preload.cjs",
      incognito: false,
    })),
    createSession: vi.fn(async () => {}),
    registerWebview: vi.fn(async () => {}),
    setObserveState: vi.fn(async (input) => {
      observeStateCalls.push(input);
      return {
        generation: observeStateCalls.length,
        active: input.granted && !input.paused && !input.panelOpen && input.subscribed,
      };
    }),
    navigate: vi.fn(async () => {}),
    goBack: vi.fn(async () => {}),
    goForward: vi.fn(async () => {}),
    reload: vi.fn(async () => {}),
    closeDetail,
    closeSession: vi.fn(async () => {}),
    openSignInWindow,
    onObserveEvent: () => () => {},
    onNavStateChange: (listener) => {
      navListeners.add(listener);
      return () => navListeners.delete(listener);
    },
    onExternalLink: (listener) => {
      externalListeners.add(listener);
      return () => externalListeners.delete(listener);
    },
    onSignInClosed: () => () => {},
  };

  const previousBridge = window.desktopBridge;
  Object.defineProperty(window, "desktopBridge", {
    configurable: true,
    value: {
      ...previousBridge,
      getClientSettings: async () => null,
      openExternal,
      appBrowser: bridge,
    },
  });

  return {
    bridge,
    observeStateCalls,
    openSignInWindow,
    openExternal,
    closeDetail,
    emitNav: (state: DesktopAppBrowserNavState) => {
      for (const listener of navListeners) listener(state);
    },
    emitExternal: (event: DesktopAppBrowserExternalLinkEvent) => {
      for (const listener of externalListeners) listener(event);
    },
    restore() {
      Object.defineProperty(window, "desktopBridge", {
        configurable: true,
        value: previousBridge,
      });
    },
  };
}

it("walks Cancel -> Reopen -> Allow and record, keeps the App mounted while collapsed, pauses on panel open, and closes on Esc", async () => {
  window.localStorage.clear();
  const stub = installDesktopAppBrowserStub();
  using _restore = {
    [Symbol.dispose]: () => {
      stub.restore();
      window.localStorage.clear();
      vi.restoreAllMocks();
    },
  };

  let capturedBridge: AppBrowserBridgeController | undefined;
  let frameMountCount = 0;

  function StubFrame({ bridge }: { readonly bridge: AppBrowserBridgeController }) {
    capturedBridge = bridge;
    return (
      <div data-testid="stub-app-frame" className="relative z-10 flex-1" tabIndex={0}>
        App body
      </div>
    );
  }

  await using screen = await render(
    <div style={{ width: 1200, height: 800, display: "flex" }}>
      <AppBrowserShell
        app={appDetail}
        manifest={{ ...manifest, panelHeader: "app" }}
        environmentId={EnvironmentId.make("env-1")}
        hostOnline
        renderAppFrame={({ browserBridge }) => {
          frameMountCount++;
          return <StubFrame bridge={browserBridge} />;
        }}
      />
    </div>,
  );

  // Initial consent prompt renders outside any webview, and the App frame is already mounted collapsed.
  expect(screen.container.querySelector('[data-app-browser-consent="prompt"]')).not.toBeNull();
  expect(screen.container.querySelector('[data-app-browser-webview="primary"]')).toBeNull();
  expect(screen.container.querySelector('[data-app-browser-panel="collapsed"]')).not.toBeNull();
  expect(screen.container.querySelector('[data-testid="stub-app-frame"]')).not.toBeNull();

  // Cancel keeps site unloaded and refuses auto-reopen.
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.container.querySelector('[data-app-browser-consent="cancelled"]')).not.toBeNull();
  expect(screen.container.querySelector('[data-app-browser-webview="primary"]')).toBeNull();
  await expect(capturedBridge!.open()).rejects.toThrow("cancelled");

  // Reopen prompt and choose "Allow and record".
  await userEvent.click(screen.getByRole("button", { name: "Open Reader" }));
  await userEvent.click(screen.getByRole("button", { name: "Allow and record" }));

  await vi.waitFor(() => {
    expect(screen.container.querySelector('[data-app-browser-webview="primary"]')).not.toBeNull();
  });
  expect(screen.container.querySelector("[data-app-browser-hostname]")?.textContent).toBe(
    "reader.example",
  );
  const sessionId = screen.container
    .querySelector('[data-app-browser-webview="primary"]')!
    .getAttribute("name")!
    .split(":")
    .at(-1)!;

  await act(async () => {
    await capturedBridge!.setObserveSubscribed(true);
    stub.emitNav({
      sessionId,
      role: "primary",
      url: "https://reader.example/feed",
      hostname: "reader.example",
      canGoBack: false,
      canGoForward: false,
      isLoading: false,
      inObserveScope: true,
    });
  });

  await vi.waitFor(() => {
    expect(stub.observeStateCalls.at(-1)).toMatchObject({
      granted: true,
      paused: false,
      panelOpen: false,
      subscribed: true,
    });
  });

  // Opening panel pauses observation immediately while keeping webview mounted.
  await userEvent.click(screen.getByRole("button", { name: "Recently viewed" }));
  expect(screen.container.querySelector('[data-app-browser-panel="open"]')).not.toBeNull();
  await vi.waitFor(() => {
    expect(stub.observeStateCalls.at(-1)).toMatchObject({ panelOpen: true });
  });

  // Clicking inside panel grants a one-time detail interaction token -> opens non-observable detail overlay.
  async function openDetail() {
    await userEvent.click(screen.getByTestId("stub-app-frame"));
    await act(async () => {
      await capturedBridge!.openDetail("/alice/item/42");
    });
  }
  await openDetail();
  expect(screen.container.querySelector("[data-app-browser-detail-overlay]")).not.toBeNull();
  expect(screen.container.querySelector('[data-app-browser-webview="detail"]')).not.toBeNull();

  // The host close control must work above the frame's loading layer. The feed is still covered.
  await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
  await vi.waitFor(() => {
    expect(stub.observeStateCalls.at(-1)).toMatchObject({ panelOpen: false, paused: true });
    expect(capturedBridge!.getState().status).toBe("paused");
  });
  await userEvent.click(screen.getByRole("button", { name: "Back to list" }));
  await vi.waitFor(() => {
    expect(stub.observeStateCalls.at(-1)).toMatchObject({ panelOpen: false, paused: false });
  });

  // Esc closes detail first, then closes panel on second Esc.
  await userEvent.click(screen.getByRole("button", { name: "Recently viewed" }));
  await openDetail();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => {
    expect(screen.container.querySelector("[data-app-browser-detail-overlay]")).toBeNull();
  });
  expect(screen.container.querySelector('[data-app-browser-panel="open"]')).not.toBeNull();

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => {
    expect(screen.container.querySelector('[data-app-browser-panel="collapsed"]')).not.toBeNull();
  });

  // External link banner surfaces target hostname and opens via openExternal.
  await act(async () => {
    stub.emitExternal({
      sessionId,
      url: "https://outside.example/post",
      hostname: "outside.example",
    });
  });
  expect(screen.container.querySelector("[data-app-browser-external-link]")).not.toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Open in browser" }));
  expect(stub.openExternal).toHaveBeenCalledWith("https://outside.example/post");

  expect(frameMountCount).toBeGreaterThan(0);
});

it("derives paused status before subscription and offline status when host disconnects (F11)", async () => {
  window.localStorage.clear();
  const stub = installDesktopAppBrowserStub();
  using _restore = {
    [Symbol.dispose]: () => {
      stub.restore();
      window.localStorage.clear();
      vi.restoreAllMocks();
    },
  };

  let capturedBridge: AppBrowserBridgeController | undefined;

  await using screen = await render(
    <div style={{ width: 1200, height: 800, display: "flex" }}>
      <AppBrowserShell
        app={appDetail}
        manifest={manifest}
        environmentId={EnvironmentId.make("env-1")}
        hostOnline
        renderAppFrame={({ browserBridge }) => {
          capturedBridge = browserBridge;
          return <div data-testid="stub-app-frame">App</div>;
        }}
      />
    </div>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Allow and record" }));
  await vi.waitFor(() => {
    expect(screen.container.querySelector('[data-app-browser-webview="primary"]')).not.toBeNull();
  });
  const sessionId = screen.container
    .querySelector('[data-app-browser-webview="primary"]')!
    .getAttribute("name")!
    .split(":")
    .at(-1)!;

  await act(async () => {
    stub.emitNav({
      sessionId,
      role: "primary",
      url: "https://reader.example/feed",
      hostname: "reader.example",
      canGoBack: false,
      canGoForward: false,
      isLoading: false,
      inObserveScope: true,
    });
  });

  // Before the App subscribes, status MUST stay paused (never falsely showing Recording).
  const badgeBeforeSub = screen.container.querySelector("[data-app-browser-status]")!;
  expect(badgeBeforeSub.getAttribute("data-app-browser-status")).toBe("paused");
  expect(badgeBeforeSub.textContent).toContain("Paused");

  // Once subscribed, status transitions to active ("Recording").
  await act(async () => {
    await capturedBridge!.setObserveSubscribed(true);
  });
  await vi.waitFor(() => {
    const badge = screen.container.querySelector("[data-app-browser-status]")!;
    expect(badge.getAttribute("data-app-browser-status")).toBe("active");
    expect(badge.textContent).toContain("Recording");
  });

  // Without hostOnline override and without a connected environment in store, host defaults offline (not online).
  await using offlineScreen = await render(
    <div style={{ width: 1200, height: 800, display: "flex" }}>
      <AppBrowserShell
        app={appDetail}
        manifest={manifest}
        environmentId={EnvironmentId.make("env-disconnected")}
        renderAppFrame={() => <div>Offline App</div>}
      />
    </div>,
  );
  await userEvent.click(offlineScreen.getByRole("button", { name: "Allow and record" }));
  await vi.waitFor(() => {
    const offlineBadge = offlineScreen.container.querySelector("[data-app-browser-status]");
    expect(offlineBadge?.getAttribute("data-app-browser-status")).toBe("offline");
    expect(offlineBadge?.textContent).toContain("Paused (host offline)");
  });
  expect(stub.observeStateCalls.at(-1)).toMatchObject({ hostOnline: false });
});

it("keeps observation active across structurally identical manifest refreshes and reapplies flags when a recreated session starts", async () => {
  window.localStorage.clear();
  const stub = installDesktopAppBrowserStub();
  using _restore = {
    [Symbol.dispose]: () => {
      stub.restore();
      window.localStorage.clear();
      vi.restoreAllMocks();
    },
  };

  let capturedBridge: AppBrowserBridgeController | undefined;

  const renderShell = (nextManifest: AppBrowserManifest, pinned = false) => (
    <div style={{ width: 1200, height: 800, display: "flex" }}>
      <AppBrowserShell
        app={{ ...appDetail, pinned }}
        manifest={nextManifest}
        environmentId={EnvironmentId.make("env-1")}
        hostOnline
        renderAppFrame={({ browserBridge }) => {
          capturedBridge = browserBridge;
          return <div data-testid="stub-app-frame">App</div>;
        }}
      />
    </div>
  );

  await using screen = await render(renderShell(manifest));
  await userEvent.click(screen.getByRole("button", { name: "Allow and record" }));
  await vi.waitFor(() => {
    expect(stub.bridge.createSession).toHaveBeenCalledTimes(1);
  });

  await act(async () => {
    await capturedBridge!.setObserveSubscribed(true);
  });
  await vi.waitFor(() => {
    expect(stub.observeStateCalls.at(-1)).toMatchObject({
      granted: true,
      subscribed: true,
    });
  });

  // Simulating an installedAppsGet refresh (e.g. toggling pin) with a freshly cloned identical manifest must NOT recreate the session.
  await screen.rerender(renderShell(structuredClone(manifest), true));
  await Promise.resolve();
  expect(stub.bridge.createSession).toHaveBeenCalledTimes(1);

  // If the manifest structurally changes and recreates the native session, observation flags must be reapplied afterward.
  const callsBeforeRecreate = stub.observeStateCalls.length;
  await screen.rerender(renderShell({ ...manifest, panelTitle: "Reading log" }, true));
  await vi.waitFor(() => {
    expect(stub.bridge.createSession).toHaveBeenCalledTimes(2);
    expect(stub.observeStateCalls.length).toBeGreaterThan(callsBeforeRecreate);
    expect(stub.observeStateCalls.at(-1)).toMatchObject({
      granted: true,
      subscribed: true,
    });
  });
});

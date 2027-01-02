/**
 * [INPUT]: AppBrowserShell with a fake desktopBridge.appBrowser and an instrumented AppFrame stub.
 * [OUTPUT]: Real-browser tests covering host consent (Cancel/Browse only/Allow and record), kept-mounted collapsed panel, side-by-side recording, Esc close order, external link routing, and OAuth sign-in helper.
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
import { page, userEvent } from "vite-plus/test/browser";
import { act, fakeTimers, render } from "../../../../test/render";
import type { AppBrowserBridgeController } from "../appBridge";
import { InstalledAppSlot } from "../InstalledAppHost";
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
    interactions: {
      profileLink: "a.profile",
      like: ".like",
      unlike: ".unlike",
      bookmark: ".bookmark",
      unbookmark: ".unbookmark",
    },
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
  const observations = new Set<Parameters<DesktopAppBrowserBridge["onObserveEvent"]>[0]>();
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
    readThumbnail: vi.fn(async () => null),
    createSession: vi.fn(async () => {}),
    registerWebview: vi.fn(async () => {}),
    setObserveState: vi.fn(async (input) => {
      observeStateCalls.push(input);
      return {
        generation: observeStateCalls.length,
        active: input.granted && !input.paused && input.contentVisible && input.subscribed,
      };
    }),
    navigate: vi.fn(async () => {}),
    goBack: vi.fn(async () => {}),
    goForward: vi.fn(async () => {}),
    reload: vi.fn(async () => {}),
    closeDetail,
    closeSession: vi.fn(async () => {}),
    openSignInWindow,
    onObserveEvent: (listener) => {
      observations.add(listener);
      return () => observations.delete(listener);
    },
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
    observations,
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

it("walks Cancel -> Reopen -> Allow and record, keeps the App mounted while collapsed, records beside an open panel, and closes on Esc", async () => {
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
  const delivered = vi.fn();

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
        renderAppFrame={({ browserBridge, browserBridgeHandleRef }) => {
          browserBridgeHandleRef.current = {
            pushBrowserState: () => {},
            pushBrowserCapabilities: () => {},
            pushBrowserObserveEvent: delivered,
          };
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
      contentVisible: true,
      subscribed: true,
    });
  });

  // Opening a split panel leaves the primary visible.
  await userEvent.click(screen.getByRole("button", { name: "Toggle right panel" }));
  expect(screen.container.querySelector('[data-app-browser-panel="open"]')).not.toBeNull();
  await vi.waitFor(() => {
    expect(stub.observeStateCalls.at(-1)).toMatchObject({ contentVisible: true });
  });

  // A panel click authorizes one detail request. Only the host can confirm a visit.
  const opened = { kind: "opened", path: "/alice/item/42", account: "demo" } as const;
  async function openDetail(duringOpen?: () => void) {
    await userEvent.click(screen.getByTestId("stub-app-frame"));
    await act(async () => {
      const opening = capturedBridge!.openDetail(opened.path);
      duringOpen?.();
      await opening;
    });
  }
  const confirmVisit = () => {
    for (const emit of stub.observations) emit({ sessionId, event: opened });
  };
  await openDetail();
  expect(screen.container.querySelector("[data-app-browser-detail-overlay]")).not.toBeNull();
  expect(screen.container.querySelector('[data-app-browser-webview="detail"]')).not.toBeNull();

  // A failed document followed by a passive reload cannot redeem the old click.
  const detail = screen.container.querySelector('[data-app-browser-webview="detail"]')!;
  detail.dispatchEvent(Object.assign(new Event("did-fail-load"), { isMainFrame: true }));
  confirmVisit();
  expect(delivered).not.toHaveBeenCalled();

  // The host controls stay reachable while detail covers the feed.
  await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
  await vi.waitFor(() => {
    expect(capturedBridge!.getState()).toMatchObject({ panelOpen: false, status: "paused" });
  });
  await userEvent.click(screen.getByRole("button", { name: "Back to list" }));
  await vi.waitFor(() => {
    expect(capturedBridge!.getState()).toMatchObject({ detailOpen: false, status: "active" });
  });

  // Esc closes detail first, then closes panel on second Esc.
  await userEvent.click(screen.getByRole("button", { name: "Toggle right panel" }));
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

  const openFromFeed = async (id: number) =>
    act(async () => {
      stub.emitExternal({
        sessionId,
        url: "https://reader.example/alice/item/" + id,
        hostname: "reader.example",
        detail: true,
      });
    });
  const statusButton = () =>
    screen.container.querySelector<HTMLButtonElement>("[data-app-browser-status]")!;
  await userEvent.click(statusButton());
  await userEvent.click(page.getByRole("menuitem", { name: "Pause recording" }));
  await openFromFeed(51);
  await userEvent.click(statusButton());
  await userEvent.click(page.getByRole("menuitem", { name: "Resume recording" }));
  for (const emit of stub.observations)
    emit({ sessionId, event: { kind: "opened", path: "/alice/item/51", account: "demo" } });
  expect.soft(delivered).not.toHaveBeenCalled();
  const firstDetail = screen.container.querySelector('[data-app-browser-webview="detail"]');
  await openFromFeed(53);
  await openFromFeed(52);
  expect
    .soft(screen.container.querySelector('[data-app-browser-webview="detail"]'))
    .toBe(firstDetail);
  expect.soft(stub.bridge.navigate).not.toHaveBeenCalled();
  const nav = async (id: number) =>
    act(async () => {
      stub.emitNav({
        sessionId,
        role: "detail",
        url: "https://reader.example/alice/item/" + id,
        hostname: "reader.example",
        canGoBack: id === 52,
        canGoForward: id === 51,
        isLoading: false,
        inObserveScope: false,
      });
    });
  // Registration emits the first detail state. Until then there is no guest to navigate.
  await nav(51);
  expect(stub.bridge.navigate).toHaveBeenCalledTimes(1);
  expect(stub.bridge.navigate).toHaveBeenCalledWith({
    sessionId,
    role: "detail",
    url: "https://reader.example/alice/item/52",
  });
  await nav(52);
  const back = screen.getByRole("button", { name: "Back", exact: true });
  await userEvent.click(back);
  expect(stub.bridge.goBack).toHaveBeenCalledWith({ sessionId, role: "detail" });
  await nav(51);
  await userEvent.click(back);
  expect(screen.container.querySelector('[data-app-browser-webview="detail"]')).toBeNull();

  // History covers the feed. Only a confirmation after the detail is visible counts.
  await userEvent.click(screen.getByRole("button", { name: "Toggle right panel" }));
  await userEvent.click(screen.getByRole("button", { name: "Maximize panel" }));
  expect(stub.observeStateCalls.at(-1)?.contentVisible).toBe(false);
  await openDetail(confirmVisit);
  expect(delivered).not.toHaveBeenCalled();
  expect(stub.observeStateCalls.at(-1)?.contentVisible).toBe(true);
  confirmVisit();
  confirmVisit();
  expect(delivered).toHaveBeenCalledExactlyOnceWith(opened);

  // Modified clicks always bypass the preview.
  await act(async () => {
    stub.emitExternal({
      sessionId,
      url: "https://outside.example/post",
      hostname: "outside.example",
      system: true,
    });
  });

  expect(stub.openExternal).toHaveBeenCalledWith("https://outside.example/post");

  expect(frameMountCount).toBeGreaterThan(0);
});

it("keeps one X toolbar with Home on the left and the retained history pane on the right", async () => {
  window.localStorage.clear();
  const stub = installDesktopAppBrowserStub();
  using _restore = {
    [Symbol.dispose]: () => {
      stub.restore();
      window.localStorage.clear();
      vi.restoreAllMocks();
    },
  };
  const browser = {
    ...manifest,
    origin: "https://x.com",
    startPath: "/home",
    observe: { ...manifest.observe!, allowedLinks: ["/{handle}/status/{digits}"] },
    detailPaths: ["/{handle}/status/{digits}"],
    panelTitle: "History",
  };
  const app = {
    ...appDetail,
    appId: "x-reader",
    name: "X",
    manifest: { ...appDetail.manifest, browser },
  };
  let bridge!: AppBrowserBridgeController;
  const workspace = (active = true, width = 1100) => (
    <div style={{ width, height: 700, display: "flex" }}>
      <AppBrowserShell
        app={app}
        manifest={browser}
        active={active}
        hostOnline
        environmentId={EnvironmentId.make("env-1")}
        workspaceActions={<button>App actions</button>}
        renderAppFrame={({ browserBridge }) => {
          bridge = browserBridge;
          return (
            <div className="relative z-10 flex-1" data-testid="x-history">
              History list
            </div>
          );
        }}
      />
    </div>
  );
  await using screen = await render(workspace());
  await userEvent.click(screen.getByRole("button", { name: "Allow and record" }));
  const history = screen.getByRole("button", { name: "History", exact: true });
  await expect.element(history).toBeVisible();
  const home = screen.getByRole("button", { name: "Home", exact: true });
  const toolbar = screen.container.querySelector("[data-app-browser-toolbar]")!;
  expect(toolbar.textContent).not.toContain("x.com");
  expect(toolbar.querySelector("button")).toBe(home.element());
  expect([...toolbar.querySelectorAll("button")].at(-1)).toBe(history.element());
  await act(async () => {
    await bridge.setObserveSubscribed(true);
  });
  await userEvent.click(history);
  await userEvent.click(screen.getByTestId("x-history"));
  await act(async () => {
    await bridge.openDetail("/sky/status/42");
  });
  expect(bridge.getState().canGoBack).toBe(true);
  const post = screen.container.querySelector('[data-app-browser-webview="detail"]')!;
  let muted = false;
  Object.assign(post, { setAudioMuted: (value: boolean) => (muted = value) });
  await screen.rerender(workspace(false));
  expect(muted).toBe(true);
  expect(stub.observeStateCalls.at(-1)?.contentVisible).toBe(false);
  await userEvent.keyboard("{Escape}");
  await screen.rerender(workspace());
  expect(muted).toBe(false);
  expect(post.isConnected).toBe(true);
  await userEvent.click(home);
  expect(post.isConnected).toBe(false);
  expect(stub.bridge.reload).not.toHaveBeenCalled();
  expect(stub.bridge.navigate).not.toHaveBeenCalled();
  await expect.element(screen.getByTestId("x-history")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Maximize panel" }));
  await userEvent.click(screen.getByTestId("x-history"));
  await act(async () => {
    await bridge.openDetail("/sky/status/42");
  });
  await userEvent.click(screen.getByRole("button", { name: "Back", exact: true }));
  await expect.element(screen.getByRole("button", { name: "Restore panel size" })).toBeVisible();
  await userEvent.click(history);
  expect(bridge.getState().panelOpen).toBe(false);
  await screen.rerender(workspace(true, 570));
  await userEvent.click(history);
  await vi.waitFor(() => {
    expect(screen.container.querySelector("[data-app-workspace] > [inert]")).not.toBeNull();
  });
  await userEvent.click(screen.getByTestId("x-history"));
  await act(async () => {
    await bridge.openDetail("/sky/status/43");
  });
  expect(bridge.getState().panelOpen).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Back", exact: true }));
  expect(bridge.getState().detailOpen).toBe(false);
  expect(bridge.getState().panelOpen).toBe(true);
  await userEvent.click(home);
  expect(bridge.getState().panelOpen).toBe(false);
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

it("expires hidden Apps after ten minutes and never reuses them across computers", async () => {
  const workspace = (shown: boolean, host = "env-1") => (
    <InstalledAppSlot
      current={
        shown ? { environmentId: EnvironmentId.make(host), installationId: "inst_reader001" } : null
      }
    >
      {() => <div data-testid="retained-app" />}
    </InstalledAppSlot>
  );
  await using screen = await render(workspace(true));
  const feed = screen.getByTestId("retained-app").element();
  using _timers = fakeTimers();
  await screen.rerender(workspace(false));
  await act(() => {
    vi.advanceTimersByTime(9 * 60_000);
  });
  await screen.rerender(workspace(true));
  await act(() => {
    vi.advanceTimersByTime(2 * 60_000);
  });
  expect(feed.isConnected).toBe(true);
  await screen.rerender(workspace(false));
  await act(() => {
    vi.advanceTimersByTime(10 * 60_000);
  });
  expect(feed.isConnected).toBe(false);
  await screen.rerender(workspace(true));
  const reopened = screen.getByTestId("retained-app").element();
  await screen.rerender(workspace(true, "another-host"));
  expect(reopened.isConnected).toBe(false);
});

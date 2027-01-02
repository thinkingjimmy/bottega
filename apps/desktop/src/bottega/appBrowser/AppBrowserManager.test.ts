/**
 * [INPUT]: AppBrowserManager with fake Electron WebContents and BrowserWindow instances.
 * [OUTPUT]: Unit tests verifying generation gating, preview isolation, detail non-observability, incognito refusal, focus/navigation resets, and external link isolation.
 * [POS]: Unit tests for apps/desktop/src/bottega/appBrowser/AppBrowserManager.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createPreviewStore } from "./PreviewStore.ts";
import type { AppBrowserManifest } from "@t3tools/contracts/bottega";
import { expect, it, vi } from "vite-plus/test";
import {
  DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL,
  DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL,
} from "../../ipc/channels.ts";
import { APP_BROWSER_OBSERVE_CONFIG_CHANNEL } from "../../preview/GuestProtocol.ts";
import {
  createAppBrowserManager,
  type AppBrowserWebContentsLike,
  type AppBrowserWindowLike,
} from "./AppBrowserManager.ts";

function makeFakeWebContents(id: number, initialUrl = "https://reader.example/feed") {
  let currentUrl = initialUrl;
  let destroyed = false;
  let windowOpenHandler:
    | ((details: { readonly url: string }) => { readonly action: "deny" })
    | undefined;
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const sent: Array<{ channel: string; args: unknown[] }> = [];

  const contents: AppBrowserWebContentsLike = {
    id,
    isDestroyed: () => destroyed,
    getURL: () => currentUrl,
    isLoadingMainFrame: () => false,
    navigationHistory: {
      canGoBack: () => false,
      canGoForward: () => false,
      goBack: vi.fn(),
      goForward: vi.fn(),
    },
    loadURL: vi.fn(async (nextUrl: string) => {
      currentUrl = nextUrl;
    }),
    reload: vi.fn(),
    send: vi.fn((channel: string, ...args: unknown[]) => {
      sent.push({ channel, args });
    }),
    setAudioMuted: vi.fn(),
    setWindowOpenHandler: (handler) => {
      windowOpenHandler = handler;
    },
    on: (event, listener) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
    },
    once: (event, listener) => {
      const wrapper = (...args: unknown[]) => {
        listeners.get(event)?.delete(wrapper);
        listener(...args);
      };
      const set = listeners.get(event) ?? new Set();
      set.add(wrapper);
      listeners.set(event, set);
    },
    removeListener: (event, listener) => {
      listeners.get(event)?.delete(listener);
    },
  };

  return {
    contents,
    sent,
    setUrl: (url: string) => {
      currentUrl = url;
    },
    emit: (event: string, ...args: unknown[]) => {
      for (const listener of Array.from(listeners.get(event) ?? [])) listener(...args);
    },
    triggerWindowOpen: (url: string) => windowOpenHandler?.({ url }),
    destroy: () => {
      destroyed = true;
      for (const listener of Array.from(listeners.get("destroyed") ?? [])) listener();
    },
  };
}

function makeFakeWindow() {
  let focused = true;
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const win: AppBrowserWindowLike = {
    isDestroyed: () => false,
    isFocused: () => focused,
    isVisible: () => true,
    isMinimized: () => false,
    on: (event, listener) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
    },
    removeListener: (event, listener) => {
      listeners.get(event)?.delete(listener);
    },
  };
  return {
    win,
    setFocused: (next: boolean) => {
      focused = next;
      const event = next ? "focus" : "blur";
      for (const listener of Array.from(listeners.get(event) ?? [])) listener();
    },
  };
}

const manifest: AppBrowserManifest = {
  origin: "https://reader.example",
  startPath: "/feed",
  detailPaths: ["/{handle}/item/{digits}"],
  observe: {
    paths: ["/feed"],
    scope: "main",
    items: ["article"],
    allowedLinks: ["/{handle}/item/{digits}"],
    maxSnapshotBytes: 32_768,
  },
};

it("enforces generation gating, drops stale or out-of-scope events, and keeps detail webviews non-observable", () => {
  const owner = makeFakeWebContents(1, "bottega://app/apps/p/reader");
  const primary = makeFakeWebContents(10, "https://reader.example/feed");
  const detail = makeFakeWebContents(11, "https://reader.example/alice/item/42");
  const win = makeFakeWindow();

  const map = new Map<number, AppBrowserWebContentsLike>([
    [1, owner.contents],
    [10, primary.contents],
    [11, detail.contents],
  ]);
  const manager = createAppBrowserManager({
    previews: createPreviewStore(":memory:"),
    resolveWebContents: (id) => map.get(id),
    resolveWindowFromWebContents: () => win.win,
  });

  expect(
    manager.createSession({
      sessionId: "s1",
      appScope: "reader",
      ownerWebContentsId: 1,
      environmentId: "env-1",
      profileId: "default",
      incognito: false,
      manifest: {
        ...manifest,
        observe: {
          ...manifest.observe!,
          thumbnails: {
            cache: true,
            origin: "https://media.example",
            paths: [{ prefix: "/photos", kind: "image" }],
          },
        },
      },
    }),
  ).toBe(true);
  expect(
    manager.registerWebview({
      sessionId: "s1",
      ownerWebContentsId: 1,
      role: "primary",
      webContentsId: 10,
    }),
  ).toBe(true);
  expect(
    manager.registerWebview({
      sessionId: "s1",
      ownerWebContentsId: 1,
      role: "detail",
      webContentsId: 11,
    }),
  ).toBe(true);

  const covered = manager.setObserveState({
    sessionId: "s1",
    ownerWebContentsId: 1,
    flags: {
      granted: true,
      paused: false,
      contentVisible: true,
      hostOnline: true,
      subscribed: true,
    },
  });
  expect(covered.active).toBe(false);
  expect(
    manager.cacheThumbnail(10, {
      generation: covered.generation,
      bytes: Buffer.from("RIFF0000WEBPVP8 Test"),
    }),
  ).toBeNull();
  manager.closeDetail("s1", 1);

  const started = manager.setObserveState({
    sessionId: "s1",
    ownerWebContentsId: 1,
    flags: {
      granted: true,
      paused: false,
      contentVisible: true,
      hostOnline: true,
      subscribed: true,
    },
  });
  expect(started.active).toBe(true);

  // Detail webview is NEVER enabled and any spoofed event from it is dropped.
  const detailConfigs = detail.sent.filter((m) => m.channel === APP_BROWSER_OBSERVE_CONFIG_CHANNEL);
  expect(detailConfigs.every((m) => (m.args[0] as { active: boolean }).active === false)).toBe(
    true,
  );
  expect(
    manager.handleGuestObserveEvent(11, {
      kind: "enter",
      generation: started.generation,
      seq: 1,
      itemKey: "k1",
      visibleHeight: 100,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(false);

  const bytes = Buffer.from("RIFF0000WEBPVP8 Test");
  const source = { generation: started.generation, bytes };
  expect(manager.cacheThumbnail(11, source)).toBeNull();
  expect(manager.cacheThumbnail(10, { ...source, generation: started.generation - 1 })).toBeNull();
  expect(manager.cacheThumbnail(10, { ...source, bytes: Buffer.from("<svg/>") })).toBeNull();
  const ref = manager.cacheThumbnail(10, source)!;
  expect(manager.readThumbnail("s1", 9, ref)).toBeNull();
  expect(manager.readThumbnail("s1", 1, ref)).toBe(
    "data:image/webp;base64," + bytes.toString("base64"),
  );

  const entry = {
    kind: "enter",
    generation: started.generation,
    seq: 1,
    itemKey: "k1",
    visibleHeight: 100,
    itemHeight: 100,
    viewportHeight: 800,
    bodyTruncated: false,
    structuralTruncated: false,
  };
  const preview = "data:image/webp;base64," + "A".repeat(42_000);
  expect(
    manager.handleGuestObserveEvent(10, {
      ...entry,
      snapshot: { tag: "article", thumbnail: { kind: "image", dataUrl: preview } },
    }),
  ).toBe(false);
  expect(
    manager.handleGuestObserveEvent(10, {
      ...entry,
      snapshot: { tag: "article", thumbnail: { kind: "image", ref } },
    }),
  ).toBe(true);

  // Re-registering the exact same primary webContentsId is idempotent and does not bump generation.
  expect(
    manager.registerWebview({
      sessionId: "s1",
      ownerWebContentsId: 1,
      role: "primary",
      webContentsId: 10,
    }),
  ).toBe(true);
  expect(
    manager.handleGuestObserveEvent(10, {
      kind: "update",
      generation: started.generation,
      seq: 2,
      itemKey: "k1",
      visibleHeight: 120,
      itemHeight: 120,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(true);

  // Stale generation or duplicate seq is dropped.
  expect(
    manager.handleGuestObserveEvent(10, {
      kind: "update",
      generation: started.generation - 1,
      seq: 2,
      itemKey: "k1",
      visibleHeight: 100,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(false);
  expect(
    manager.handleGuestObserveEvent(10, {
      kind: "update",
      generation: started.generation,
      seq: 1,
      itemKey: "k1",
      visibleHeight: 100,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(false);

  // Window blur immediately closes gate, emits reset(background), and rejects late in-flight events.
  win.setFocused(false);
  const observeEvents = owner.sent.filter(
    (m) => m.channel === DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL,
  );
  expect(observeEvents.at(-1)?.args[0]).toMatchObject({
    sessionId: "s1",
    event: { kind: "reset", reason: "background" },
  });
  expect(
    manager.handleGuestObserveEvent(10, {
      kind: "update",
      generation: started.generation,
      seq: 2,
      itemKey: "k1",
      visibleHeight: 100,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(false);

  // Navigating to /messages keeps gate closed even after refocus.
  primary.setUrl("https://reader.example/messages");
  primary.emit("did-navigate-in-page");
  win.setFocused(true);
  expect(
    manager.handleGuestObserveEvent(10, {
      kind: "enter",
      generation: started.generation + 1,
      seq: 1,
      itemKey: "k2",
      visibleHeight: 100,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(false);

  // Script popups cannot become a host navigation.
  expect(primary.triggerWindowOpen("https://auto.example/")).toEqual({ action: "deny" });
  expect(
    owner.sent.filter((m) => m.channel === DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL),
  ).toHaveLength(0);
  const preventDefault = vi.fn();
  primary.emit("will-navigate", { preventDefault }, "https://external.example/article");
  expect(preventDefault).toHaveBeenCalled();
  expect(manager.handleGuestObserveEvent(10, { kind: "link", url: "javascript:alert(1)" })).toBe(
    false,
  );
  expect(
    manager.handleGuestObserveEvent(10, {
      kind: "link",
      url: "https://external.example/article",
      system: true,
    }),
  ).toBe(true);
  // Even after a real click the popup itself is denied.
  expect(primary.triggerWindowOpen("https://external.example/article")).toEqual({ action: "deny" });
  expect(
    owner.sent.some(
      (m) =>
        m.channel === DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL &&
        (m.args[0] as { url: string }).url === "https://external.example/article",
    ),
  ).toBe(true);

  manager.dispose();
});

it("refuses observation on incognito profiles while still allowing view navigation", async () => {
  const owner = makeFakeWebContents(2);
  const primary = makeFakeWebContents(20, "https://reader.example/feed");
  const detail = makeFakeWebContents(21, "https://reader.example/alice/item/1");
  const map = new Map<number, AppBrowserWebContentsLike>([
    [2, owner.contents],
    [20, primary.contents],
    [21, detail.contents],
  ]);
  const manager = createAppBrowserManager({
    resolveWebContents: (id) => map.get(id),
    resolveWindowFromWebContents: () => null,
  });

  manager.createSession({
    sessionId: "incog",
    ownerWebContentsId: 2,
    environmentId: "env-1",
    profileId: "incognito",
    incognito: true,
    manifest,
  });
  manager.registerWebview({
    sessionId: "incog",
    ownerWebContentsId: 2,
    role: "primary",
    webContentsId: 20,
  });
  manager.registerWebview({
    sessionId: "incog",
    ownerWebContentsId: 2,
    role: "detail",
    webContentsId: 21,
  });

  const state = manager.setObserveState({
    sessionId: "incog",
    ownerWebContentsId: 2,
    flags: {
      granted: true,
      paused: false,
      contentVisible: true,
      hostOnline: true,
      subscribed: true,
    },
  });
  expect(state.active).toBe(false);

  // Detail navigation enforces detailPaths allowlist.
  expect(
    await manager.navigate({
      sessionId: "incog",
      ownerWebContentsId: 2,
      role: "detail",
      url: "https://reader.example/alice/item/999",
    }),
  ).toBe(true);
  expect(
    await manager.navigate({
      sessionId: "incog",
      ownerWebContentsId: 2,
      role: "detail",
      url: "https://reader.example/messages/999",
    }),
  ).toBe(false);
  expect(
    await manager.navigate({
      sessionId: "incog",
      ownerWebContentsId: 2,
      role: "detail",
      url: "https://other.example/alice/item/999",
    }),
  ).toBe(false);

  manager.dispose();
});

it("ignores child-iframe navigation events and reconciles observation after failed main-frame loads (F18)", () => {
  const owner = makeFakeWebContents(3, "bottega://app/apps/p/reader");
  const primary = makeFakeWebContents(30, "https://reader.example/feed");
  const win = makeFakeWindow();
  const map = new Map<number, AppBrowserWebContentsLike>([
    [3, owner.contents],
    [30, primary.contents],
  ]);
  const manager = createAppBrowserManager({
    resolveWebContents: (id) => map.get(id),
    resolveWindowFromWebContents: () => win.win,
  });

  manager.createSession({
    sessionId: "s-nav",
    ownerWebContentsId: 3,
    environmentId: "env-1",
    profileId: "default",
    incognito: false,
    manifest,
  });
  manager.registerWebview({
    sessionId: "s-nav",
    ownerWebContentsId: 3,
    role: "primary",
    webContentsId: 30,
  });
  const started = manager.setObserveState({
    sessionId: "s-nav",
    ownerWebContentsId: 3,
    flags: {
      granted: true,
      paused: false,
      contentVisible: true,
      hostOnline: true,
      subscribed: true,
    },
  });
  expect(started.active).toBe(true);

  // Child iframe navigation (isMainFrame = false) must NOT close the primary gate.
  primary.emit("did-start-navigation", {}, "https://ads.example/embed", false, false);
  expect(
    manager.handleGuestObserveEvent(30, {
      kind: "enter",
      generation: started.generation,
      seq: 1,
      itemKey: "k1",
      visibleHeight: 100,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(true);

  // Main-frame navigation starts (closes gate), then fails on main frame -> reconciles back open on current in-scope URL.
  primary.emit("did-start-navigation", {}, "https://reader.example/unreachable", false, true);
  expect(
    manager.handleGuestObserveEvent(30, {
      kind: "update",
      generation: started.generation,
      seq: 2,
      itemKey: "k1",
      visibleHeight: 110,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(false);

  primary.emit(
    "did-fail-load",
    {},
    -105,
    "ERR_NAME_NOT_RESOLVED",
    "https://reader.example/unreachable",
    true,
  );
  const lastConfig = primary.sent
    .filter((m) => m.channel === APP_BROWSER_OBSERVE_CONFIG_CHANNEL)
    .at(-1)?.args[0] as { active: boolean; generation: number };
  expect(lastConfig.active).toBe(true);
  expect(lastConfig.generation).toBeGreaterThan(started.generation);
  expect(
    manager.handleGuestObserveEvent(30, {
      kind: "enter",
      generation: lastConfig.generation,
      seq: 1,
      itemKey: "k2",
      visibleHeight: 100,
      itemHeight: 100,
      viewportHeight: 800,
      bodyTruncated: false,
      structuralTruncated: false,
      snapshot: { tag: "article" },
    }),
  ).toBe(true);

  manager.dispose();
});

it("blocks automatic popups and same-window escapes even before recording consent", () => {
  const owner = makeFakeWebContents(1);
  const primary = makeFakeWebContents(2);
  const manager = createAppBrowserManager({
    resolveWebContents: (id) => (id === 1 ? owner.contents : primary.contents),
    resolveWindowFromWebContents: () => makeFakeWindow().win,
  });
  manager.createSession({
    sessionId: "site",
    ownerWebContentsId: 1,
    environmentId: "env",
    profileId: "default",
    incognito: false,
    manifest,
  });
  manager.registerWebview({
    sessionId: "site",
    ownerWebContentsId: 1,
    role: "primary",
    webContentsId: 2,
  });
  primary.triggerWindowOpen("https://ads.example");
  const block = vi.fn();
  primary.emit(
    "before-mouse-event",
    { preventDefault: block },
    { type: "mouseUp", button: "back" },
  );
  expect(block).toHaveBeenCalled();
  expect(primary.contents.navigationHistory.goBack).not.toHaveBeenCalled();
  expect(
    owner.sent.filter((m) => m.channel === DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL),
  ).toHaveLength(0);
  const preventDefault = vi.fn();
  primary.emit("will-navigate", { preventDefault }, "https://ads.example");
  expect(preventDefault).toHaveBeenCalled();
  manager.dispose();
});

it("routes mouse navigation to the guest and only closes a detail after its history runs out", () => {
  const owner = makeFakeWebContents(1);
  const detail = makeFakeWebContents(2, "https://reader.example/alice/item/42");
  const manager = createAppBrowserManager({
    resolveWebContents: (id) => (id === 1 ? owner.contents : detail.contents),
    resolveWindowFromWebContents: () => makeFakeWindow().win,
  });
  const session = { sessionId: "details", ownerWebContentsId: 1 };
  manager.createSession({
    ...session,
    environmentId: "env",
    profileId: "default",
    incognito: false,
    manifest,
  });
  manager.registerWebview({ ...session, role: "detail", webContentsId: 2 });
  const mouse = (button: string) => {
    const preventDefault = vi.fn();
    for (const type of ["mouseDown", "mouseUp"])
      detail.emit("before-mouse-event", { preventDefault }, { type, button });
    return preventDefault;
  };
  const history = detail.contents.navigationHistory;
  vi.spyOn(history, "canGoBack").mockReturnValueOnce(true);
  vi.spyOn(history, "canGoForward").mockReturnValueOnce(true);
  expect(mouse("left")).not.toHaveBeenCalled();
  expect(mouse("forward")).toHaveBeenCalledTimes(2);
  expect(mouse("back")).toHaveBeenCalledTimes(2);
  mouse("forward");
  const actions = () =>
    owner.sent.filter((m) => m.channel === DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL);
  expect(actions()).toHaveLength(0);
  mouse("back");
  expect(history.goBack).toHaveBeenCalledOnce();
  expect(history.goForward).toHaveBeenCalledOnce();
  expect(actions()).toHaveLength(1);
  expect(actions()[0]?.args[0]).toMatchObject({ sessionId: "details", closeDetail: true });
  manager.dispose();
});

it("routes Back from the X post header through the visible detail without enabling recording", () => {
  const owner = makeFakeWebContents(1);
  const detail = makeFakeWebContents(2, "https://x.com/sky/status/42");
  const manager = createAppBrowserManager({
    resolveWebContents: (id) => (id === 1 ? owner.contents : detail.contents),
    resolveWindowFromWebContents: () => makeFakeWindow().win,
  });
  const session = { sessionId: "x", ownerWebContentsId: 1 };
  manager.createSession({
    ...session,
    environmentId: "env",
    profileId: "default",
    incognito: false,
    manifest: {
      origin: "https://x.com",
      startPath: "/home",
      detailPaths: ["/{handle}/status/{digits}"],
    },
  });
  manager.registerWebview({ ...session, role: "detail", webContentsId: 2 });
  const show = (contentVisible: boolean) =>
    manager.setObserveState({
      ...session,
      flags: { granted: false, paused: true, contentVisible, hostOnline: true, subscribed: false },
    });
  const back = () => manager.handleGuestObserveEvent(2, { kind: "post-back" });
  show(false);
  expect(back()).toBe(false);
  expect(show(true).active).toBe(false);
  const history = detail.contents.navigationHistory;
  vi.spyOn(history, "canGoBack").mockReturnValueOnce(true);
  expect(back()).toBe(true);
  expect(history.goBack).toHaveBeenCalledOnce();
  expect(back()).toBe(true);
  expect(owner.sent.at(-1)?.args[0]).toMatchObject({ sessionId: "x", closeDetail: true });
  detail.setUrl("https://x.com/sky");
  expect(back()).toBe(false);
  expect(detail.contents.setAudioMuted).not.toHaveBeenCalledWith(false);
  manager.dispose();
});

it("isolates offline images by App scope and evicts older previews when the cache fills", () => {
  const store = createPreviewStore(":memory:", 80);
  const bytes = Buffer.from("RIFF0000WEBPVP8 Test");
  const first = store.save("app", bytes)!;
  expect(store.read("other", first)).toBeNull();
  expect(store.read("app", first)).toContain("data:image/webp;");
  const next = store.save("app", bytes)!;
  expect(store.read("app", first)).toBeNull();
  expect(store.read("app", next)).toContain("data:image/webp;");
  store.close();
});

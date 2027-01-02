/**
 * [INPUT]: AppBrowserPreload controller running in jsdom with synthetic cards, modals, input focus, and virtualized DOM node reuse.
 * [OUTPUT]: DOM unit tests verifying dormant default, enter/update/leave geometry, DOM node reuse key rotation, pause resets, thumbnail cancellation, and generation isolation.
 * [POS]: DOM unit tests for apps/desktop/src/bottega/appBrowser/AppBrowserPreload.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppBrowserObserveEvent, AppBrowserObserveManifest } from "@t3tools/contracts/bottega";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { createCardThumbnailCache } from "./cardThumbnails.ts";
import { createGuestNavigation, isPostBackButton } from "./GuestNavigation.ts";
import { createAppBrowserPreloadController } from "./AppBrowserObserver.ts";

const observeManifest: AppBrowserObserveManifest = {
  paths: ["/feed"],
  scope: "main [data-testid=feed]",
  items: ["article[data-testid=card]", "div[role=article][data-href]"],
  exclude: ["[role=dialog]", "form"],
  allowedLinks: ["/{handle}/item/{digits}"],
  nodeMarkers: [
    { tag: "author", attr: "id", suffix: "-author" },
    { tag: "text", attr: "id", suffix: "-text" },
    { tag: "time", attr: "id", suffix: "-time" },
    { tag: "promoted", attr: "id", suffix: "-promoted" },
  ],
  maxSnapshotBytes: 32_768,
};

function stubRect(
  element: Element,
  rect: { top: number; height: number; width?: number; left?: number },
) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(rect.left ?? 0, rect.top, rect.width ?? 600, rect.height),
  );
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

it("matches only the post back control, including its icon, outside dialogs and media", () => {
  document.body.innerHTML = `
    <main><button data-testid="app-bar-back"><svg><path /></svg></button>
      <article><button aria-label="Back"></button></article>
      <div role="dialog"><button data-testid="app-bar-back"></button></div>
    </main>`;
  const target = document.querySelector("path")!;
  const post = new URL("https://x.com/reader/status/42");
  expect(isPostBackButton(target, post)).toBe(true);
  expect(isPostBackButton(target, new URL("/reader", post))).toBe(false);
  expect(isPostBackButton(target, new URL("/reader/status/42/photo/1", post))).toBe(false);
  expect(isPostBackButton(target, new URL("https://example.org/reader/status/42"))).toBe(false);
  expect(isPostBackButton(document.querySelector("article button")!, post)).toBe(false);
  expect(isPostBackButton(document.querySelector("[role=dialog] button")!, post)).toBe(false);
});

it("stays dormant until enabled, then emits enter, exact 1px visibility update, virtual node reuse leave+enter, and stop", () => {
  window.history.replaceState({}, "", "/feed");
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });

  document.body.innerHTML = `
    <main>
      <div data-testid="feed">
        <div role="article" data-href="/alice/item/100">
          <div id="c1-author">Alice</div>
          <span id="c1-time">1m</span>
          <div id="c1-text">First post</div>
        </div>
      </div>
    </main>
  `;
  const card = document.querySelector("[data-href]")!;
  stubRect(card, { top: 701, height: 200 }); // 99px visible (1px shy of 50%)

  const events: AppBrowserObserveEvent[] = [];
  const controller = createAppBrowserPreloadController({
    win: window,
    doc: document,
    sendEvent: (event) => events.push(event),
  });

  // Dormant before config arrives
  expect(controller.isActive()).toBe(false);
  expect(events).toHaveLength(0);

  controller.applyConfig({
    active: true,
    generation: 3,
    origin: window.location.origin,
    observe: observeManifest,
  });
  expect(controller.isActive()).toBe(true);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    kind: "enter",
    generation: 3,
    visibleHeight: 99,
    itemHeight: 200,
    viewportHeight: 800,
  });
  const firstKey = events[0]!.kind === "enter" ? events[0]!.itemKey : "";

  // Scroll 1px into threshold -> emits update with visibleHeight=100
  stubRect(card, { top: 700, height: 200 });
  controller.scanNow();
  expect(events).toHaveLength(2);
  expect(events[1]).toMatchObject({
    kind: "update",
    generation: 3,
    itemKey: firstKey,
    visibleHeight: 100,
  });

  // Virtualized DOM node reuse: same Element now represents a different post
  card.setAttribute("data-href", "/bob/item/200");
  card.querySelector("#c1-text")!.textContent = "Second post";
  controller.scanNow();
  expect(events).toHaveLength(4);
  expect(events[2]).toMatchObject({ kind: "leave", generation: 3, itemKey: firstKey });
  expect(events[3]).toMatchObject({ kind: "enter", generation: 3 });
  expect(events[3]!.kind === "enter" ? events[3]!.itemKey : "").not.toBe(firstKey);

  // Stop disconnects and emits no further events
  controller.applyConfig({ active: false, generation: 4 });
  expect(controller.isActive()).toBe(false);
  controller.scanNow();
  expect(events).toHaveLength(4);
});

it("pauses and emits reset on out-of-scope path, modal dialog, and editable input focus", () => {
  window.history.replaceState({}, "", "/feed");
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  document.body.innerHTML = `
    <main>
      <div data-testid="feed">
        <article data-testid="card">
          <a href="/alice/item/101"><time datetime="2026-12-25T10:00:00Z"></time></a>
          <p>Post</p>
        </article>
      </div>
    </main>
    <input id="search" type="text" />
  `;
  stubRect(document.querySelector("article")!, { top: 100, height: 200 });

  const events: AppBrowserObserveEvent[] = [];
  const controller = createAppBrowserPreloadController({
    win: window,
    doc: document,
    sendEvent: (event) => events.push(event),
  });
  controller.applyConfig({
    active: true,
    generation: 1,
    origin: window.location.origin,
    observe: observeManifest,
  });
  expect(events.at(-1)?.kind).toBe("enter");

  // Focusing an input triggers reset(input_focus)
  (document.getElementById("search") as HTMLInputElement).focus();
  controller.scanNow();
  expect(events.at(-1)).toMatchObject({ kind: "reset", reason: "input_focus" });
  (document.getElementById("search") as HTMLInputElement).blur();

  // Opening a modal triggers reset(modal)
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  document.body.append(dialog);
  stubRect(dialog, { top: 50, height: 400, width: 500 });
  controller.scanNow();
  expect(events.at(-1)).toMatchObject({ kind: "reset", reason: "modal" });
  dialog.remove();

  // Navigating to /messages triggers reset(out_of_scope)
  window.history.replaceState({}, "", "/messages");
  controller.scanNow();
  expect(events.at(-1)).toMatchObject({ kind: "reset", reason: "out_of_scope" });

  controller.stop();
});

it("loads previews only for visible cards and cancels requests when observation stops", () => {
  window.history.replaceState({}, "", "/feed");
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  document.body.innerHTML = `
    <main><div data-testid="feed">
      <article data-testid="card">
        <a href="/alice/item/101">Post</a>
        <img src="https://media.example/photos/1">
      </article>
    </div></main>
  `;
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(new Error("Cancelled")));
      }),
  );
  const card = document.querySelector("article")!;
  stubRect(card, { top: 810, height: 200 });
  const controller = createAppBrowserPreloadController({
    win: window,
    doc: document,
    sendEvent: () => {},
  });
  controller.applyConfig({
    active: true,
    generation: 1,
    origin: window.location.origin,
    observe: {
      ...observeManifest,
      thumbnails: {
        origin: "https://media.example",
        paths: [{ prefix: "/photos", kind: "image" }],
      },
    },
  });
  expect(request).not.toHaveBeenCalled();
  for (const left of [-600, window.innerWidth]) {
    stubRect(card, { top: 100, height: 200, left });
    controller.scanNow();
    expect(request).not.toHaveBeenCalled();
  }
  stubRect(card, { top: 100, height: 200 });
  controller.scanNow();
  controller.scanNow();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "https://media.example/photos/1",
    expect.objectContaining({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    }),
  );
  const signal = request.mock.calls[0]![1]!.signal!;
  expect(signal.aborted).toBe(false);
  controller.applyConfig({ active: false, generation: 2 });
  expect(signal.aborted).toBe(true);
});

it("keeps tracked cards and monotonic seq progression when the same active config is reapplied (F17)", () => {
  window.history.replaceState({}, "", "/feed");
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  document.body.innerHTML = `
    <main>
      <div data-testid="feed">
        <div role="article" data-href="/alice/item/100">
          <div id="c1-author">Alice</div>
          <span id="c1-time">1m</span>
          <div id="c1-text">First post</div>
        </div>
      </div>
    </main>
  `;
  const card = document.querySelector("[data-href]")!;
  stubRect(card, { top: 701, height: 200 });

  const events: AppBrowserObserveEvent[] = [];
  const controller = createAppBrowserPreloadController({
    win: window,
    doc: document,
    sendEvent: (event) => events.push(event),
  });

  const activeConfig = {
    active: true as const,
    generation: 7,
    origin: window.location.origin,
    observe: observeManifest,
  };
  controller.applyConfig(activeConfig);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ kind: "enter", generation: 7, seq: 1 });

  // Reapplying the same active generation/origin/observe must be idempotent (no seq reset or duplicate enter).
  controller.applyConfig({ ...activeConfig, observe: { ...observeManifest } });
  expect(events).toHaveLength(1);

  // Subsequent scroll emits update with monotonically increasing seq: 2.
  stubRect(card, { top: 650, height: 200 });
  controller.scanNow();
  expect(events).toHaveLength(2);
  expect(events[1]).toMatchObject({ kind: "update", generation: 7, seq: 2, visibleHeight: 150 });

  controller.stop();
});

it("confirms a detail only once the requested card is visible on both axes", async () => {
  window.history.replaceState({}, "", "/alice/item/100");
  document.body.innerHTML = `<a id="profile" href="/reader"></a><main><div data-testid="feed"><div role="article" data-href="/alice/item/100"></div></div></main>`;
  const card = document.querySelector<HTMLElement>("[role=article]")!;
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(800);
  stubRect(card, { top: 100, height: 150, left: 800 });
  let intersection: ((width: number) => void) | undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        intersection = (width) =>
          callback([
            { target: card, isIntersecting: true, intersectionRect: new DOMRect(0, 0, width, 80) },
          ]);
      }
      observe() {}
      disconnect() {}
    },
  );
  const emit = vi.fn();
  const controller = createGuestNavigation(document, emit);
  const config = {
    manifest: {
      origin: location.origin,
      startPath: "/feed",
      observe: {
        ...observeManifest,
        interactions: {
          profileLink: "#profile",
          like: ".like",
          unlike: ".unlike",
          bookmark: ".bookmark",
          unbookmark: ".unbookmark",
        },
      },
    },
    recording: true,
    generation: 1,
    detail: true,
  };
  try {
    controller.configure(config);
    const opened = expect.objectContaining({ kind: "opened", path: "/alice/item/100" });
    intersection?.(80);
    expect(emit).not.toHaveBeenCalledWith(opened);
    card.style.visibility = "hidden";
    stubRect(card, { top: 100, height: 150 });
    await Promise.resolve();
    intersection?.(80);
    expect(emit).not.toHaveBeenCalledWith(opened);
    card.style.visibility = "visible";
    card.parentElement!.style.overflow = "hidden";
    await Promise.resolve();
    // Ancestor clipping can leave an edge touching but no visible pixels.
    intersection?.(0);
    expect(emit).not.toHaveBeenCalledWith(opened);
    intersection?.(80);
    expect(emit).toHaveBeenCalledWith(opened);
  } finally {
    vi.unstubAllGlobals();
    controller.configure({ ...config, recording: false });
  }
});

it.each([
  '<img src="https://media.example/avatar/1">',
  '<div style="background-image:url(https://media.example/avatar/1)"></div>',
  '<div><span style="background-image:url(https://media.example/avatar/1)"></span></div>',
])("observes a lazy avatar after %s fades in without another DOM mutation", (markup) => {
  window.history.replaceState({}, "", "/feed");
  document.body.innerHTML = `<main><div data-testid="feed"><article data-testid="card">
    <a href="/alice/item/101">Post</a>${markup}
  </article></div></main>`;
  const image = document.querySelector("article > :last-child")!;
  stubRect(image.closest("article")!, { top: 10, height: 100 });
  const style = window.getComputedStyle;
  let opacity = "0";
  vi.spyOn(window, "getComputedStyle").mockImplementation((node) => {
    const computed = style.call(window, node);
    if (node === image) computed.opacity = opacity;
    return computed;
  });
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 404 }));
  const frame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  const controller = createAppBrowserPreloadController({
    win: window,
    doc: document,
    sendEvent: () => {},
  });
  controller.applyConfig({
    active: true,
    generation: 1,
    origin: window.location.origin,
    observe: {
      ...observeManifest,
      thumbnails: {
        origin: "https://media.example",
        paths: [{ prefix: "/avatar", kind: "avatar" }],
      },
    },
  });
  try {
    expect(request).not.toHaveBeenCalled();
    opacity = "1";
    image.dispatchEvent(
      Object.assign(new Event("transitionend", { bubbles: true }), { propertyName: "opacity" }),
    );
    frame.mock.calls.at(-1)?.[0](0);
    expect(request).toHaveBeenCalledOnce();
  } finally {
    controller.stop();
  }
});

it("preserves the pixels of a dense portrait preview when it fits with less compression quality", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("test", { headers: { "Content-Type": "image/jpeg" } }),
  );
  vi.stubGlobal("createImageBitmap", async () => ({ width: 1080, height: 1920, close() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/webp;base64,AAAA");
  const encodes: number[][] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    cb,
    _type,
    quality,
  ) {
    encodes.push([this.width, this.height]);
    cb(new Blob([new Uint8Array(Number(quality) > 0.9 ? 1024 * 1024 + 1 : 10)]));
  });
  const saved = Promise.withResolvers<void>();
  const cache = createCardThumbnailCache(
    () => {},
    async () => {
      saved.resolve();
      return "r".repeat(43);
    },
  );
  try {
    cache.read("https://media.example/post/1", "image", 2048);
    await saved.promise;
    expect(encodes).toEqual([
      [1080, 1920],
      [1080, 1920],
    ]);
  } finally {
    cache.dispose();
    vi.unstubAllGlobals();
  }
});

it("publishes a poster immediately and keeps the same reference when its byte budget shrinks", async () => {
  const pending = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  const small = "data:image/webp;base64,AAAA";
  const large = small + "A".repeat(1536);
  const ref = "r".repeat(43);
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response("test", { headers: { "Content-Type": "image/png" } }),
  );
  vi.stubGlobal("createImageBitmap", async () => ({ width: 48, height: 48, close() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL")
    .mockReturnValueOnce(large)
    .mockReturnValue(small);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) =>
    cb(new Blob(["test"])),
  );
  const save = vi.fn(() => {
    started.resolve();
    return pending.promise;
  });
  let next = Promise.withResolvers<void>();
  const cache = createCardThumbnailCache(() => next.resolve(), save);
  const read = (budget: number) => cache.read("https://media.example/posters/1", "video", budget);
  try {
    read(2048);
    await started.promise;
    expect(read(2048)).toEqual({ dataUrl: large });
    next = Promise.withResolvers<void>();
    pending.resolve(ref);
    await next.promise;
    expect(read(2048)).toEqual({ dataUrl: large, ref });
    next = Promise.withResolvers<void>();
    read(1024);
    await next.promise;
    expect(read(1024)).toEqual({ dataUrl: small, ref });
    expect(save).toHaveBeenCalledOnce();
  } finally {
    cache.dispose();
    vi.unstubAllGlobals();
  }
});

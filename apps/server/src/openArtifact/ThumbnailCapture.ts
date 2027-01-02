/**
 * [INPUT]: A managed editor mount, scoped snapshot reads and a locally installed Chromium browser.
 * [OUTPUT]: A JPEG after the artwork's local images and fonts load in a disposable, offline browser context.
 * [POS]: Renders missing Space covers without navigating a user's preview or opening a chat.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeModule from "node:module";
import { OpenArtifactLibraryError, type OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as RcRef from "effect/RcRef";
import type { BrowserContext, Page, Request } from "playwright-core";
import { PreviewBrowser } from "../preview/PreviewBrowser.ts";
import { sandboxDisabled } from "../preview/PreviewBrowserHost.ts";
import { computeThumbnailClip, thumbnailCaptureStyle } from "./thumbnailClip.ts";

const viewport = { width: 1280, height: 800 };
// The packaged server needs Playwright's files on disk.
const requirePlaywright = NodeModule.createRequire(import.meta.url);
// The cause stays on this machine: the error's schema does not encode it for clients.
const captureFailed = (cause: unknown) =>
  Object.assign(
    new OpenArtifactLibraryError({ code: "unavailable", message: "Preview unavailable." }),
    { cause },
  );

async function launchBrowser(executable: string | undefined, chromiumSandbox: boolean) {
  const { chromium } = requirePlaywright("playwright-core") as typeof import("playwright-core");
  const options = {
    chromiumSandbox,
    headless: true,
    timeout: 6_000,
    args: [
      "--block-new-web-contents",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--host-resolver-rules=MAP * ~NOTFOUND",
    ],
  };
  // Visiting Space must never start a browser download.
  if (executable) return chromium.launch({ ...options, executablePath: executable });
  return chromium.launch(options).catch((bundled) =>
    chromium.launch({ ...options, channel: "chrome" }).catch((chrome) => {
      throw new AggregateError([bundled, chrome], "No installed browser could start.");
    }),
  );
}

const readEndpoints = new Set([
  "_api/session",
  "_api/files",
  "_api/file",
  "_api/db/get",
  "_api/db/list",
]);

function canRead(request: Request, url: URL, mount: URL) {
  if (url.origin !== mount.origin || request.resourceType() === "eventsource") return false;
  if (
    request.method() === "GET" &&
    /^\/_open-artifacts\/editors\/[a-z-]+\/assets\//.test(url.pathname)
  ) {
    return true;
  }
  if (!url.pathname.startsWith(mount.pathname)) return false;
  const resource = url.pathname.slice(mount.pathname.length);
  if (request.method() === "POST") {
    // Docs and Sheets use POST for their initial reads. Never send edits or presence.
    return (
      resource === "_api/doc/session" ||
      resource === "_api/doc/read" ||
      resource === "_api/sheet/read"
    );
  }
  return (
    request.method() === "GET" && (!resource.startsWith("_api/") || readEndpoints.has(resource))
  );
}

async function render(context: BrowserContext, mount: URL, type: OpenArtifactTypeId) {
  const assets: Request[] = [];
  // Keep Chromium offline. Only fulfill local editor reads, without following redirects.
  await context.addInitScript(
    "delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection;",
  );
  await context.route("**/*", async (route) => {
    try {
      const request = route.request();
      const url = new URL(request.url());
      // Resolve uploads inside this mount. The editor's global path also searches other open files.
      if (url.origin === mount.origin && /^\/_blob\/[a-f0-9]{32}$/.test(url.pathname)) {
        url.pathname = mount.pathname + url.pathname.slice(1);
      }
      if (!canRead(request, url, mount)) return await route.abort();
      if (
        url.pathname.startsWith(mount.pathname) &&
        (request.resourceType() === "image" || request.resourceType() === "font")
      ) {
        assets.push(request);
      }
      const response = await route.fetch({
        url: url.href,
        headers: { ...request.headers(), "x-bottega-thumbnail": "1" },
        maxRedirects: 0,
        timeout: 4_000,
      });
      if (!response.ok()) return await route.abort();
      await route.fulfill({ response });
    } catch {
      await route.abort().catch(() => undefined);
    }
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  const page = await context.newPage();
  await page.goto(mount.href, { waitUntil: "domcontentloaded" });
  const subject = await captureSubject(page, type);
  await subject.first().waitFor();
  await Promise.all(page.frames().map((frame) => frame.waitForLoadState("load")));
  // Preserve the arrangement of visible boards. Limit long documents to the initial viewport.
  const parts = await subject.all();
  const targets = type === "design" ? parts : parts.slice(0, 8);
  const boxes = await Promise.all(targets.map((part) => part.boundingBox()));
  const visible = boxes.filter((box) => box !== null);
  const clip = computeThumbnailClip(type, visible, viewport);
  if (!clip) throw new Error("The artwork has no visible part.");
  // Slides can request project images and fonts after the frame loads. Never cache a partial cover.
  await Promise.all(
    assets.map(async (request) => {
      const response = await request.response();
      if (!response?.ok() || (await response.finished()))
        throw new Error(`The artwork could not load ${request.url()}`);
    }),
  );
  const style = thumbnailCaptureStyle(type);
  return page.screenshot({
    type: "jpeg",
    quality: 82,
    animations: "disabled",
    ...(style ? { style } : {}),
    clip,
  });
}

async function captureSubject(page: Page, type: OpenArtifactTypeId) {
  // Snapshot mode serves the editor directly, without the workspace shell.
  switch (type) {
    case "design":
    case "motion": {
      const frames =
        type === "design"
          ? page.locator("[data-board] > iframe, iframe[data-board]")
          : page.locator("[data-video-stage] > iframe").first();
      // The frame can be visible while it is still an empty about:blank document.
      await frames
        .first()
        .contentFrame()
        .locator("body > :not(script,style)")
        .first()
        .waitFor({ state: "attached" });
      return frames;
    }
    case "slides":
      return page.locator("[data-open-artifacts-stage] .shadow-slide").first();
    case "docs":
      await page.locator(".ProseMirror").first().waitFor();
      return page.locator(".doc-page").first();
    case "sheets":
      return page.locator(".sheet-grid:not(.sheet-placeholder-grid)").first();
    case "whiteboard":
      await page.locator('[data-wb-region="zoom"]').first().waitFor();
      await page.locator("[data-wb-veil]").waitFor({ state: "hidden" });
      return page.locator('[data-testid="board-surface"]');
    case "data":
    case "design-system":
      return page.locator("main").first();
  }
}

export const makeThumbnailCapture = Effect.fn("OpenArtifact.makeThumbnailCapture")(function* () {
  const preview = yield* Effect.serviceOption(PreviewBrowser);
  const env = yield* HostProcess.Environment;
  const browser = yield* RcRef.make({
    acquire: Effect.acquireRelease(
      Effect.gen(function* () {
        const installed = Option.isSome(preview)
          ? yield* preview.value.installed
          : Option.none<string>();
        return yield* Effect.tryPromise({
          try: () => launchBrowser(Option.getOrUndefined(installed), !sandboxDisabled(env)),
          catch: captureFailed,
        });
      }),
      (instance) => Effect.promise(() => instance.close()),
    ),
    idleTimeToLive: "20 seconds",
  });

  return Effect.fn("OpenArtifact.captureThumbnail")(function* (
    mount: URL,
    type: OpenArtifactTypeId,
  ) {
    const instance = yield* RcRef.get(browser);
    const context = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () =>
          instance.newContext({
            acceptDownloads: false,
            offline: true,
            serviceWorkers: "block",
            viewport,
            reducedMotion: "reduce",
          }),
        catch: captureFailed,
      }),
      (context) => Effect.promise(() => context.close()),
    );
    return yield* Effect.tryPromise({
      try: () => render(context, mount, type),
      catch: captureFailed,
    }).pipe(Effect.timeout("6 seconds"));
  }, Effect.scoped);
});

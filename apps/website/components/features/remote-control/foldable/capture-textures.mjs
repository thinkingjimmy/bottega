/**
 * [INPUT]: The static Remote Control export and Playwright Chromium.
 * [OUTPUT]: Localized WebP screen pairs for the WebGL model and CSS fallback, in thread and slide order.
 * [POS]: Run pnpm capture:foldable in apps/website after building a change to the demo.
 * [PROTOCOL]: Update this header when making changes.
 */

import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { LOCALES, localizedPath } from "../../../../lib/i18n/locale.ts";

const out = resolve(process.argv[2] ?? "out");
const destination = resolve(process.argv[3] ?? "public/features/remote-control");
const origin = "http://foldable-screens.test";
const width = 629;
const height = 300;
const browser = await chromium.launch();

async function capture(page, session) {
  // Keep the live stage at its desktop size while arranging the four states for capture.
  const rows = [];
  const hardware = page.locator(".rc-page .hardware");
  await hardware.locator(".leave-book").click();
  rows.push(await hardware.evaluate((node) => node.outerHTML));
  await hardware.locator(".open-book").click();
  for (const thumb of await hardware.locator(".slide-choice").all()) {
    await thumb.click();
    rows.push(await hardware.evaluate((node) => node.outerHTML));
  }
  await page.evaluate(
    async ({ rows, width, height }) => {
      const frame = document.createElement("div");
      frame.className = "rc-page";
      frame.id = "capture-fold";
      frame.style.cssText =
        "position:fixed;inset:0 auto auto 0;z-index:10000;margin:0;pointer-events:none;width:" +
        width +
        "px";
      const stage = document.querySelector(".device-scene");
      for (const html of rows) {
        const row = stage.cloneNode(false);
        row.style.cssText = `width:${width}px;height:${height}px;min-height:0;display:flex;gap:0;padding:0;overflow:hidden`;
        for (const closed of [false, true]) {
          const panel = document.createElement("div");
          panel.style.cssText = `width:${closed ? 205 : 424}px;height:${height}px;flex:none;overflow:hidden`;
          panel.innerHTML = html;
          const device = panel.firstElementChild;
          device.dataset.device = closed ? "phone" : "fold";
          device.dataset.turned = String(closed);
          device.style.cssText =
            "width:150%;height:150%;position:relative;padding:0;border:0;font-size:14.6px;border-radius:0;box-shadow:none;transform:scale(.66666667);transform-origin:top left";
          if (closed) {
            const zoom = device.querySelector(".enlarge");
            if (zoom)
              zoom.replaceWith(
                device.querySelector(".thread-tools svg:last-child").cloneNode(true),
              );
          }
          device.querySelector(".screen-glass").style.borderRadius = "0";
          row.append(panel);
        }
        frame.append(row);
      }
      document.body.append(frame);
      await document.fonts.ready;
    },
    { rows, width, height },
  );
  const { data } = await session.send("Page.captureScreenshot", {
    format: "webp",
    quality: 91,
    clip: { x: 0, y: 0, width, height: height * rows.length, scale: 2 },
  });
  await page.locator("#capture-fold").evaluate((node) => node.remove());
  return Buffer.from(data, "base64");
}

try {
  await mkdir(destination, { recursive: true });
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({
      colorScheme: theme,
      reducedMotion: "reduce",
      viewport: { width: 1440, height: 1260 },
    });
    const session = await page.context().newCDPSession(page);
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const pathname = decodeURIComponent(url.pathname);
      const file = pathname.endsWith("/") ? pathname + "index.html" : pathname;
      await route.fulfill({ path: join(out, file) }).catch(() => route.fulfill({ status: 404 }));
    });
    for (const locale of LOCALES) {
      await page.goto(origin + localizedPath(locale, "/features/remote-control/"));
      await page.locator(`html[data-theme="${theme}"]`).waitFor();
      await page.locator(".screen-modes button").last().click();
      await page.locator(".hardware[data-device=fold]").waitFor();
      for (const status of ["draft", "done"]) {
        if (status === "done") {
          await page.locator(".hardware .send-change").click();
          await page.locator(".device-scene[data-progress=done]").waitFor();
        }
        const image = await capture(page, session);
        await writeFile(join(destination, `${theme}-${status}-${locale}.webp`), image);
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}

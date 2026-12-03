/**
 * [INPUT]: Uses the exported localized homepages and Playwright Chromium.
 * [OUTPUT]: Writes one cover-and-inner display texture per locale and theme.
 * [POS]: Regenerates the screenshots used by the foldable phone scene.
 * [PROTOCOL]: Update this header when making changes.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const website = fileURLToPath(new URL("../../../../", import.meta.url));
const out = resolve(process.argv[2] ?? join(website, "out"));
const destination = resolve(process.argv[3] ?? join(website, "public/foldable"));
const origin = "http://foldable-textures.test";
const locales = ["en", "zh-CN", "ja", "fr", "es"];
const themes = ["light", "dark"];
const innerWidth = 424;
const coverWidth = 205;
const height = 300;

const browser = await chromium.launch();
try {
  for (const theme of themes) {
    await mkdir(join(destination, theme), { recursive: true });
    const page = await browser.newPage({
      colorScheme: theme,
      deviceScaleFactor: 2,
      viewport: { width: 1440, height: 930 },
    });
    await page.route("**/*", async (request) => {
      const url = new URL(request.request().url());
      if (url.origin !== origin) return request.abort();
      const resource = decodeURIComponent(url.pathname);
      const file = resource.endsWith("/") ? resource + "index.html" : resource;
      await request
        .fulfill({ path: join(out, file) })
        .catch(() => request.fulfill({ status: 404 }));
    });
    try {
      for (const locale of locales) {
        const response = await page.goto(origin + (locale === "en" ? "/" : `/${locale}/`));
        if (!response?.ok()) throw new Error(`Could not load the ${locale} homepage`);
        await page.locator(`html[data-theme="${theme}"]`).waitFor({ state: "attached" });
        await page.evaluate(
          async ({ innerWidth, coverWidth, height }) => {
            const atlas = document.createElement("div");
            atlas.dataset.textureAtlas = "";
            atlas.style.cssText = "position:fixed;inset:0 auto auto 0;z-index:10000;display:flex;";
            for (const [mode, width] of [
              ["open", innerWidth],
              ["closed", coverWidth],
            ]) {
              const screen = document.querySelector(`.foldable-phone[data-screen="${mode}"]`);
              if (!screen) throw new Error(`Missing ${mode} screen`);
              const panel = document.createElement("div");
              panel.style.cssText = `position:relative;width:${width}px;height:${height}px;`;
              panel.append(screen.cloneNode(true));
              atlas.append(panel);
            }
            document.body.append(atlas);
            await document.fonts.ready;
            await Promise.all([...atlas.querySelectorAll("img")].map((image) => image.decode()));
          },
          { innerWidth, coverWidth, height },
        );
        const png = await page.locator("[data-texture-atlas]").screenshot();
        const webp = await page.evaluate(async (encoded) => {
          const image = new Image();
          image.src = "data:image/png;base64," + encoded;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          canvas.getContext("2d").drawImage(image, 0, 0);
          return canvas.toDataURL("image/webp", 0.94).split(",")[1];
        }, png.toString("base64"));
        await writeFile(join(destination, theme, `${locale}.webp`), Buffer.from(webp, "base64"));
        console.log(`${theme}/${locale}.webp`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}

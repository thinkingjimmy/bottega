/**
 * [INPUT]: Channel artwork, platform masks, horizontal wordmark and the shared monochrome mark.
 * [OUTPUT]: Flat app icons, Android layers, wordmark masks, widget and documentation artwork.
 * [POS]: Bottega rendering shared by the platform and Android icon exporters.
 * [PROTOCOL]: Update this header when making changes.
 */
import { BOTTEGA_MARK_PATH, BOTTEGA_MARK_VIEWBOX } from "@t3tools/shared/bottega/mark";
import type * as Path from "effect/Path";
import sharp from "sharp";

import { BRAND_ASSET_PATHS } from "./brand-assets.ts";

// The platform render supplies the corner mask. Its lighting would tint the solid artwork.
export async function renderFlatIcon(path: Path.Path, project: string, mask: Buffer, size: number) {
  const layers = path.join(project, "Assets");
  const mark = await sharp(path.join(layers, "text.svg"), { density: 576 })
    .resize(size, size)
    .png()
    .toBuffer();
  return sharp(path.join(layers, "sky.png"))
    .resize(size, size)
    .composite([{ input: mark }, { input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

export function androidForeground(text: string, size: number, viewport: number) {
  const inset = (size - viewport) / 2;
  return `<svg x="${inset}" y="${inset}" width="${viewport}" height="${viewport}" viewBox="0 0 128 128">${text}</svg>`;
}

export function androidSilhouette(size: number, height: number) {
  const inset = (size - height) / 2;
  return `<svg x="${inset}" y="${inset}" width="${height}" height="${height}" viewBox="${BOTTEGA_MARK_VIEWBOX}">
    <path fill="#ffffff" fill-rule="evenodd" d="${BOTTEGA_MARK_PATH}"/>
  </svg>`;
}

function monochromeMark(fill: string) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BOTTEGA_MARK_VIEWBOX}">
  <path d="${BOTTEGA_MARK_PATH}" fill="${fill}" fill-rule="evenodd"/>
</svg>
`,
  );
}

export async function addBottegaIcons(wordmarkPath: string, assets: Map<string, Buffer>) {
  const icon = assets.get(BRAND_ASSET_PATHS.productionWebIcon512Png);
  if (!icon) throw new Error("Missing production icon");
  assets.set("apps/website/public/mark.png", await sharp(icon).resize(64).png().toBuffer());
  assets.set("apps/website/public/app-icon.png", await sharp(icon).resize(256).png().toBuffer());

  // Keep the brush's partial alpha when each client tints the lettering.
  const wordmark = await sharp(wordmarkPath, { density: 144 }).png().toBuffer();
  assets.set("apps/web/src/bottega/sidebar/wordmark.png", wordmark);
  assets.set("apps/mobile/assets/bottega-wordmark.png", wordmark);
  assets.set("apps/website/public/bottega-wordmark.png", wordmark);
  assets.set("assets/prod/logo.svg", monochromeMark("currentColor"));
  assets.set("apps/mobile/assets/widget/T3Mark.svg", monochromeMark("#ffffff"));
}

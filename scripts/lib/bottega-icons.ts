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

// The platform render supplies the corner mask when a rounded silhouette is needed;
// passing null produces an opaque full-bleed square for mobile stores and launchers.
export async function renderFlatIcon(
  path: Path.Path,
  project: string,
  mask: Buffer | null,
  size: number,
) {
  const layers = path.join(project, "Assets");
  const mark = await sharp(path.join(layers, "text.svg"), { density: 576 })
    .resize(size, size)
    .png()
    .toBuffer();
  const base = sharp(path.join(layers, "sky.png"))
    .resize(size, size)
    .composite(mask ? [{ input: mark }, { input: mask, blend: "dest-in" }] : [{ input: mark }]);
  return (mask ? base : base.removeAlpha()).png().toBuffer();
}

export function androidForeground(text: string, size: number, viewport: number) {
  const inset = (size - viewport) / 2;
  return `<svg x="${inset}" y="${inset}" width="${viewport}" height="${viewport}" viewBox="0 0 128 128">${text}</svg>`;
}

export function androidSilhouette(size: number, height: number) {
  const insetX = (size - height) / 2;
  // Offset the mark viewBox's extra top padding so the lettering sits optically centered.
  const insetY = (size - height) / 2 - height * 0.025;
  return `<svg x="${insetX}" y="${insetY}" width="${height}" height="${height}" viewBox="${BOTTEGA_MARK_VIEWBOX}">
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

export async function addBottegaIcons(
  path: Path.Path,
  repositoryRoot: string,
  assets: Map<string, Buffer>,
) {
  const icon = assets.get(BRAND_ASSET_PATHS.productionWebIcon512Png);
  if (!icon) throw new Error("Missing production icon");
  assets.set("apps/website/public/mark.png", await sharp(icon).resize(64).png().toBuffer());
  assets.set("apps/website/public/app-icon.png", await sharp(icon).resize(256).png().toBuffer());

  // Mobile store/launcher fallback icons must be full-bleed opaque squares without pre-rounded corners.
  const mobileSquareOutputs = [
    [BRAND_ASSET_PATHS.developmentIconComposerProject, BRAND_ASSET_PATHS.developmentIosIconPng],
    [BRAND_ASSET_PATHS.nightlyIconComposerProject, BRAND_ASSET_PATHS.nightlyIosIconPng],
    [BRAND_ASSET_PATHS.productionIconComposerProject, BRAND_ASSET_PATHS.productionIosIconPng],
  ] as const;
  for (const [source, output] of mobileSquareOutputs) {
    assets.set(output, await renderFlatIcon(path, path.join(repositoryRoot, source), null, 1024));
  }

  // Keep the brush's partial alpha when each client tints the lettering.
  const wordmark = await sharp(path.join(repositoryRoot, "assets/prod/wordmark.svg"), {
    density: 144,
  })
    .png()
    .toBuffer();
  assets.set("apps/web/src/bottega/sidebar/wordmark.png", wordmark);
  assets.set("apps/mobile/assets/bottega-wordmark.png", wordmark);
  assets.set("apps/website/public/bottega-wordmark.png", wordmark);
  assets.set("assets/prod/logo.svg", monochromeMark("currentColor"));
  assets.set("apps/mobile/assets/widget/T3Mark.svg", monochromeMark("#ffffff"));
}

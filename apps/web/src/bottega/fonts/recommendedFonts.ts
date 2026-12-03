/**
 * [INPUT]: Versioned WOFF2 assets from the app build and the browser Font Loading and Cache Storage APIs.
 * [OUTPUT]: Font recommendations, download status, and registration of the complete chosen font.
 * [POS]: Shared font catalog and loader for the picker, application startup, and terminal.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_DEFAULT_FONTS } from "@t3tools/shared/bottega/theme";
import alloAssetUrl from "../../../../website/public/fonts/allo-friendly-1.1.0.woff2?url&no-inline";
import geistSansAssetUrl from "../../../../website/public/fonts/geist-sans-1.9.2.woff2?url&no-inline";
import jetBrainsMonoAssetUrl from "../../../../website/public/fonts/jetbrains-mono-2.304.woff2?url&no-inline";
import interAssetUrl from "./assets/inter-variable-4.1.woff2?url&no-inline";

export type FontKind = "interface" | "mono";

interface DownloadableFont {
  readonly family: string;
  readonly previewFamily: string;
  readonly file: string;
  readonly assetUrl: string;
  readonly weight: string;
  readonly integrity: string;
}

// Keep the original keys so saved fonts remain available offline across app updates.
const fontCacheKeyPrefix = "https://www.getbottega.app/fonts/";
const fontCacheName = "bottega-recommended-fonts-v1";

const inter: DownloadableFont = {
  family: "Inter Variable",
  previewFamily: "Bottega Inter Sample",
  file: "inter-variable-4.1.woff2",
  assetUrl: interAssetUrl,
  weight: "100 900",
  integrity: "sha384-NDj3qtsUEjin1XBDZ9zwBRsJjDf51qDfUnZZfiNICq+3AWnh8dTXCRjW9qQHFnEK",
};

const geistSans: DownloadableFont = {
  family: "Geist Sans",
  previewFamily: "Bottega Sans Sample",
  file: "geist-sans-1.9.2.woff2",
  assetUrl: geistSansAssetUrl,
  weight: "100 900",
  integrity: "sha384-64CkhoivO5Ko9obQ6LD3zQCbs5XBAUovEno+JkZy5xW8FjBg47oOksPrs4oV4zzY",
};

const allo: DownloadableFont = {
  family: "Allo",
  previewFamily: "Bottega Rounded Sample",
  file: "allo-friendly-1.1.0.woff2",
  assetUrl: alloAssetUrl,
  weight: "100 900",
  integrity: "sha384-XIz96qYdZWbMluYM+slpBjgzroPd3ZuHqINDKDQqkLp/D8lWPAWMdbNXoDVLE/Jd",
};

const jetBrainsMono: DownloadableFont = {
  family: "JetBrains Mono",
  previewFamily: "Bottega Code Sample",
  file: "jetbrains-mono-2.304.woff2",
  assetUrl: jetBrainsMonoAssetUrl,
  weight: "100 800",
  integrity: "sha384-Ol3yw/Pb8gcoNqTnCsDJ3KqYeID6iWALlAo1rhD1UlsU0yrmiGk3Y3vAZ1GtC/cK",
};

const downloadable = [inter, geistSans, allo, jetBrainsMono];

export const recommendedFontFamilies = {
  interface: [BOTTEGA_DEFAULT_FONTS.interface, inter.family, geistSans.family, allo.family],
  mono: [BOTTEGA_DEFAULT_FONTS.mono, jetBrainsMono.family],
} satisfies Record<FontKind, readonly string[]>;

const loaded = new Set<string>();
const pending = new Map<string, Promise<void>>();

function findDownload(family: string) {
  return downloadable.find((font) => font.family === family);
}

export function isDownloadableFont(family: string): boolean {
  return findDownload(family) !== undefined;
}

export function fontPreviewFamily(family: string): string {
  return loaded.has(family) ? family : (findDownload(family)?.previewFamily ?? family);
}

function fontCacheKey(font: DownloadableFont): string {
  return fontCacheKeyPrefix + font.file;
}

async function openFontCache(): Promise<Cache | undefined> {
  if (typeof caches === "undefined") return;
  return caches.open(fontCacheName).catch(() => undefined);
}

export async function cachedRecommendedFonts(): Promise<ReadonlySet<string>> {
  const cache = await openFontCache();
  const available = new Set(loaded);
  if (!cache) return available;
  await Promise.all(
    downloadable.map(async (font) => {
      const cached = await cache.match(fontCacheKey(font)).catch(() => undefined);
      if (cached) available.add(font.family);
    }),
  );
  return available;
}

async function registerFont(font: DownloadableFont, response: Response): Promise<void> {
  if (!response.ok) throw new Error("Font download failed.");
  const face = new FontFace(font.family, await response.arrayBuffer(), { weight: font.weight });
  await face.load();
  document.fonts.add(face);
  loaded.add(font.family);
}

async function downloadFont(font: DownloadableFont): Promise<void> {
  const cacheKey = fontCacheKey(font);
  const cache = await openFontCache();
  const cached = await cache?.match(cacheKey).catch(() => undefined);
  if (cached) {
    try {
      await registerFont(font, cached);
      return;
    } catch {
      await cache?.delete(cacheKey).catch(() => undefined);
    }
  }

  const response = await fetch(font.assetUrl, {
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    integrity: font.integrity,
    signal: AbortSignal.timeout(15_000),
  });
  const copy = cache ? response.clone() : undefined;
  await registerFont(font, response);
  if (copy) await cache?.put(cacheKey, copy).catch(() => undefined);
}

export function loadRecommendedFont(family: string): Promise<void> {
  const font = findDownload(family);
  if (!font || loaded.has(family)) return Promise.resolve();
  const existing = pending.get(family);
  if (existing) return existing;
  const loading = downloadFont(font).finally(() => pending.delete(family));
  pending.set(family, loading);
  return loading;
}

export async function restoreRecommendedFonts(families: readonly string[]): Promise<boolean> {
  const missing = families.filter((family) => isDownloadableFont(family) && !loaded.has(family));
  const results = await Promise.allSettled(missing.map(loadRecommendedFont));
  return results.some((result) => result.status === "fulfilled");
}

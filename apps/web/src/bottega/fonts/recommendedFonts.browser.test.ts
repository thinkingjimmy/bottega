/**
 * [INPUT]: The font loader with FontFace, caches and fetch mocked.
 * [OUTPUT]: Checks cache reuse, eviction of a corrupt cached font, and load deduplication.
 * [POS]: Browser tests for the recommended font loading rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it, vi } from "vite-plus/test";

import {
  cachedRecommendedFonts,
  fontPreviewFamily,
  isDownloadableFont,
  loadRecommendedFont,
} from "./recommendedFonts";

const state = vi.hoisted(() => ({
  store: new Map<string, { ok: boolean; clone(): unknown; arrayBuffer(): Promise<ArrayBuffer> }>(),
  fetches: 0,
  faceLoads: 0,
  failNextFace: false,
}));

vi.stubGlobal(
  "FontFace",
  class {
    constructor(
      readonly family: string,
      readonly data: unknown,
    ) {}
    async load() {
      state.faceLoads += 1;
      if (state.failNextFace) {
        state.failNextFace = false;
        throw new Error("corrupt font data");
      }
    }
  },
);

vi.stubGlobal("caches", {
  async open() {
    return {
      match: async (key: string) => state.store.get(key),
      put: async (key: string, response: never) => void state.store.set(key, response),
      delete: async (key: string) => void state.store.delete(key),
    };
  },
});

vi.stubGlobal("fetch", async () => {
  state.fetches += 1;
  const body = {
    ok: true,
    clone() {
      return this;
    },
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
  };
  state.store.set("last-fetch", body as never);
  return body;
});

vi.spyOn(document.fonts, "add").mockImplementation(() => undefined as never);

it("knows which families are downloadable and previews them before loading", () => {
  expect(isDownloadableFont("Inter Variable")).toBe(true);
  expect(isDownloadableFont("Comic Sans")).toBe(false);
  expect(fontPreviewFamily("Inter Variable")).toBe("Bottega Inter Sample");
  expect(fontPreviewFamily("Comic Sans")).toBe("Comic Sans");
});

it("downloads once for concurrent loads of the same family", async () => {
  const first = loadRecommendedFont("Inter Variable");
  const second = loadRecommendedFont("Inter Variable");
  expect(second).toBe(first);
  await Promise.all([first, second]);
  expect(state.fetches).toBe(1);
});

it("evicts a corrupt cached copy and refetches", async () => {
  state.store.clear();
  const key = "https://www.getbottega.app/fonts/jetbrains-mono-2.304.woff2";
  state.store.set(key, {
    ok: true,
    clone() {
      return this;
    },
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
  });
  state.failNextFace = true;
  const fetchesBefore = state.fetches;
  await loadRecommendedFont("JetBrains Mono");
  expect(state.fetches).toBeGreaterThan(fetchesBefore);
});

it("reports cached families as available offline", async () => {
  state.store.clear();
  const key = "https://www.getbottega.app/fonts/geist-sans-1.9.2.woff2";
  state.store.set(key, { ok: true } as never);
  const available = await cachedRecommendedFonts();
  expect(available.has("Geist Sans")).toBe(true);
  expect(available.has("Allo")).toBe(false);
});

/**
 * [INPUT]: Space thumbnail cache operations, signed grant URLs, and presentation state inputs.
 * [OUTPUT]: Unit tests for LRU caching, grant-rotation reuse, failure recovery, and intersection-gated replacement downloads.
 * [POS]: Covers client-side Space card thumbnail persistence without mounting a browser.
 * [PROTOCOL]: Update this header when making changes.
 */

import { OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";
import {
  clearSpaceThumbnailCache,
  forgetFailedSpaceThumbnail,
  getLastLoadedSpaceThumbnail,
  isSpaceThumbnailLoaded,
  recordLoadedSpaceThumbnail,
  resolveSpaceThumbnailPresentation,
} from "./spaceThumbnailCache.logic";

describe("spaceThumbnailCache", () => {
  it("resolves cached URLs as immediately ready on remount without waiting for intersection", () => {
    clearSpaceThumbnailCache();
    const itemId = "artifact:env-1:art_01";
    const url = `http://127.0.0.1:4321${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/~grant1.sig1/art_01?v=1`;

    expect(isSpaceThumbnailLoaded(url)).toBe(false);
    expect(
      resolveSpaceThumbnailPresentation({
        url,
        loadedUrl: null,
        failedUrl: null,
        cachedLoaded: false,
        previousLoadedUrl: null,
        failedStaleUrl: null,
      }),
    ).toEqual({
      displayUrl: url,
      ready: false,
      stalePreviewUrl: null,
      showLoading: true,
      showFallback: false,
      needsIntersection: true,
    });

    recordLoadedSpaceThumbnail(itemId, url);
    expect(isSpaceThumbnailLoaded(url)).toBe(true);
    expect(getLastLoadedSpaceThumbnail(itemId)).toBe(url);

    // Remounting resets component-local loadedUrl to null, yet the cached URL renders ready immediately.
    expect(
      resolveSpaceThumbnailPresentation({
        url,
        loadedUrl: null,
        failedUrl: null,
        cachedLoaded: isSpaceThumbnailLoaded(url),
        previousLoadedUrl: getLastLoadedSpaceThumbnail(itemId),
        failedStaleUrl: null,
      }),
    ).toEqual({
      displayUrl: url,
      ready: true,
      stalePreviewUrl: null,
      showLoading: false,
      showFallback: false,
      needsIntersection: false,
    });
  });

  it("reuses the previously loaded image across grant rotations and retries the fresh URL on failure", () => {
    clearSpaceThumbnailCache();
    const itemId = "artifact:env-1:art_02";
    const grant1 = `http://127.0.0.1:4321${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/~grant1.sig1/art_02?v=rev1~f2`;
    const grant2 = `http://127.0.0.1:4321${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/~grant2.sig2/art_02?v=rev1~f2`;

    recordLoadedSpaceThumbnail(itemId, grant1);

    // Crossing a grant bucket with the same revision reuses grant1 without eagerly fetching grant2.
    expect(
      resolveSpaceThumbnailPresentation({
        url: grant2,
        loadedUrl: null,
        failedUrl: null,
        cachedLoaded: isSpaceThumbnailLoaded(grant2),
        previousLoadedUrl: getLastLoadedSpaceThumbnail(itemId),
        failedStaleUrl: null,
      }),
    ).toEqual({
      displayUrl: grant1,
      ready: true,
      stalePreviewUrl: null,
      showLoading: false,
      showFallback: false,
      needsIntersection: false,
    });

    // If the older grant URL ever fails, evicting it falls back cleanly to fetching the fresh grant2 URL.
    forgetFailedSpaceThumbnail(itemId, grant1);
    expect(
      resolveSpaceThumbnailPresentation({
        url: grant2,
        loadedUrl: null,
        failedUrl: null,
        cachedLoaded: isSpaceThumbnailLoaded(grant2),
        previousLoadedUrl: getLastLoadedSpaceThumbnail(itemId),
        failedStaleUrl: grant1,
      }),
    ).toEqual({
      displayUrl: grant2,
      ready: false,
      stalePreviewUrl: null,
      showLoading: true,
      showFallback: false,
      needsIntersection: true,
    });
  });

  it("keeps the previous cover visible during a real revision update while retaining intersection gating", () => {
    clearSpaceThumbnailCache();
    const itemId = "artifact:env-1:art_03";
    const rev1 = `http://127.0.0.1:4321${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/~grant1.sig1/art_03?v=rev1~f2`;
    const rev2 = `http://127.0.0.1:4321${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/~grant1.sig1/art_03?v=rev2~f2`;

    recordLoadedSpaceThumbnail(itemId, rev1);

    // Content revision changed: keep rev1 visible underneath, and keep intersection gating for the offscreen rev2 fetch.
    expect(
      resolveSpaceThumbnailPresentation({
        url: rev2,
        loadedUrl: null,
        failedUrl: null,
        cachedLoaded: isSpaceThumbnailLoaded(rev2),
        previousLoadedUrl: getLastLoadedSpaceThumbnail(itemId),
        failedStaleUrl: null,
      }),
    ).toEqual({
      displayUrl: rev2,
      ready: false,
      stalePreviewUrl: rev1,
      showLoading: false,
      showFallback: false,
      needsIntersection: true,
    });

    // If the replacement URL fails to load, clear cache entry and fall back cleanly.
    forgetFailedSpaceThumbnail(itemId, rev2);
    expect(
      resolveSpaceThumbnailPresentation({
        url: rev2,
        loadedUrl: null,
        failedUrl: rev2,
        cachedLoaded: false,
        previousLoadedUrl: rev1,
        failedStaleUrl: null,
      }),
    ).toEqual({
      displayUrl: rev2,
      ready: false,
      stalePreviewUrl: null,
      showLoading: false,
      showFallback: true,
      needsIntersection: false,
    });
  });
});

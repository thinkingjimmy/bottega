/**
 * [INPUT]: Space card IDs, resolved thumbnail asset URLs, and per-card load/error state.
 * [OUTPUT]: Bounded in-memory LRU tracking of loaded Space thumbnails, grant-invariant revision matching, and pure presentation resolution.
 * [POS]: Prevents Space card previews from reloading or flashing placeholders when navigating back from an artifact or crossing a grant bucket.
 * [PROTOCOL]: Update this header when making changes.
 */

import { OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX } from "@t3tools/contracts/bottega";

const MAX_CACHED_THUMBNAILS = 500;
const THUMBNAIL_PATH_PREFIX = `${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/`;

const loadedUrls = new Set<string>();
const latestUrlByItemId = new Map<string, string>();

function touchSet(set: Set<string>, value: string) {
  set.delete(value);
  set.add(value);
  while (set.size > MAX_CACHED_THUMBNAILS) {
    const oldest = set.values().next().value;
    if (oldest === undefined) break;
    set.delete(oldest);
  }
}

function touchMap(map: Map<string, string>, key: string, value: string) {
  map.delete(key);
  map.set(key, value);
  while (map.size > MAX_CACHED_THUMBNAILS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/**
 * Extracts a grant-independent revision key for signed or unsigned Space thumbnail URLs
 * carrying an explicit `?v=` version parameter.
 */
function thumbnailRevisionKey(url: string): string | null {
  const parsed = URL.parse(url);
  if (!parsed || !parsed.pathname.startsWith(THUMBNAIL_PATH_PREFIX)) return null;
  const rest = parsed.pathname.slice(THUMBNAIL_PATH_PREFIX.length);
  const segments = rest.split("/").filter(Boolean);
  const id =
    segments.length === 2 && segments[0]!.startsWith("~")
      ? segments[1]!
      : segments.length === 1
        ? segments[0]!
        : null;
  if (!id) return null;
  const version = parsed.searchParams.get("v");
  if (!version) return null;
  return `${parsed.origin}|${id}|${version}`;
}

function sameThumbnailRevision(a: string, b: string): boolean {
  const keyA = thumbnailRevisionKey(a);
  return keyA !== null && keyA === thumbnailRevisionKey(b);
}

export function isSpaceThumbnailLoaded(url: string | null): boolean {
  return url !== null && loadedUrls.has(url);
}

export function getLastLoadedSpaceThumbnail(itemId: string): string | null {
  return latestUrlByItemId.get(itemId) ?? null;
}

export function recordLoadedSpaceThumbnail(itemId: string, url: string): void {
  touchSet(loadedUrls, url);
  touchMap(latestUrlByItemId, itemId, url);
}

export function forgetFailedSpaceThumbnail(itemId: string, url: string): void {
  loadedUrls.delete(url);
  if (latestUrlByItemId.get(itemId) === url) {
    latestUrlByItemId.delete(itemId);
  }
}

export function clearSpaceThumbnailCache(): void {
  loadedUrls.clear();
  latestUrlByItemId.clear();
}

interface SpaceThumbnailPresentation {
  readonly displayUrl: string | null;
  readonly ready: boolean;
  readonly stalePreviewUrl: string | null;
  readonly showLoading: boolean;
  readonly showFallback: boolean;
  readonly needsIntersection: boolean;
}

export function resolveSpaceThumbnailPresentation(input: {
  readonly url: string | null;
  readonly loadedUrl: string | null;
  readonly failedUrl: string | null;
  readonly cachedLoaded: boolean;
  readonly previousLoadedUrl: string | null;
  readonly failedStaleUrl: string | null;
}): SpaceThumbnailPresentation {
  const { url, loadedUrl, failedUrl, cachedLoaded, previousLoadedUrl, failedStaleUrl } = input;
  const failed = url !== null && failedUrl === url;
  const exactReady = url !== null && !failed && (loadedUrl === url || cachedLoaded);

  const canReusePrevious =
    url !== null &&
    !failed &&
    previousLoadedUrl !== null &&
    previousLoadedUrl !== url &&
    failedUrl !== previousLoadedUrl &&
    failedStaleUrl !== previousLoadedUrl;

  if (!exactReady && canReusePrevious && sameThumbnailRevision(url, previousLoadedUrl)) {
    return {
      displayUrl: previousLoadedUrl,
      ready: true,
      stalePreviewUrl: null,
      showLoading: false,
      showFallback: false,
      needsIntersection: false,
    };
  }

  const ready = exactReady;
  const stalePreviewUrl = !ready && canReusePrevious ? previousLoadedUrl : null;
  const showLoading = url !== null && !failed && !ready && stalePreviewUrl === null;
  const showFallback = !ready && stalePreviewUrl === null && !showLoading;
  // Retain viewport intersection gating for both initial fetches and revised-content replacements.
  const needsIntersection = url !== null && !failed && !ready;
  return {
    displayUrl: url,
    ready,
    stalePreviewUrl,
    showLoading,
    showFallback,
    needsIntersection,
  };
}

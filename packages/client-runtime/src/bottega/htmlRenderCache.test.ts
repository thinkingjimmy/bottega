/**
 * [INPUT]: In-memory mock storage and deterministic clock.
 * [OUTPUT]: Unit tests for HtmlRenderCache hit/miss, persistence, remote fallback retention, revision/session isolation, and LRU eviction.
 * [POS]: Verifies client-runtime HTML render cache guarantees deterministically without polling.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  createHtmlRenderCache,
  type HtmlRenderCacheMeta,
  type HtmlRenderLoaderResult,
  type HtmlRenderStorage,
  utf8ByteLength,
} from "./htmlRenderCache.ts";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");

function createMemoryStorage() {
  const metas = new Map<string, HtmlRenderCacheMeta>();
  const documents = new Map<string, string>();
  const storage: HtmlRenderStorage = {
    get: async (key) => documents.get(key) ?? null,
    listMeta: async () => [...metas.values()],
    put: async (key, meta, html) => {
      metas.set(key, meta);
      documents.set(key, html);
    },
    touch: async (key, lastAccessedAt) => {
      const existing = metas.get(key);
      if (existing) metas.set(key, { ...existing, lastAccessedAt });
    },
    remove: async (keys) => {
      for (const key of keys) {
        metas.delete(key);
        documents.delete(key);
      }
    },
    removeByEnvironment: async (environmentId) => {
      for (const [key, meta] of metas) {
        if (meta.environmentId === environmentId) {
          metas.delete(key);
          documents.delete(key);
        }
      }
    },
  };
  return { metas, documents, storage };
}

function createDeferredLoader() {
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  let finish!: (value: HtmlRenderLoaderResult | null) => void;
  const loader = vi.fn(() => {
    markStarted();
    return new Promise<HtmlRenderLoaderResult | null>((resolve) => {
      finish = resolve;
    });
  });
  return { loader, started, finish: (value: HtmlRenderLoaderResult | null) => finish(value) };
}

function htmlResult(html: string): HtmlRenderLoaderResult {
  return { kind: "html", html, sizeBytes: utf8ByteLength(html) };
}

describe("createHtmlRenderCache", () => {
  it("hydrates from memory synchronously and from persistent storage across restarts", async () => {
    const { storage, documents } = createMemoryStorage();
    const cache1 = createHtmlRenderCache({ storage });
    const target = { environmentId: ENV_A, attachmentId: "att-1.html" };
    const html = "<html><body>cached</body></html>";
    const loader = vi.fn(async () => htmlResult(html));

    expect(cache1.peek(target)).toBeNull();
    const first = await cache1.resolve(target, loader);
    await cache1.flush();

    expect(first).toEqual({ kind: "html", key: "env-a:att-1.html", html });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache1.peek(target)).toEqual(first);
    expect(documents.size).toBe(1);

    // Fresh cache instance simulates app restart: reads from persistent storage without calling loader.
    const cache2 = createHtmlRenderCache({ storage });
    const loader2 = vi.fn(async () => htmlResult("<p>should not be called</p>"));
    expect(cache2.peek(target)).toBeNull();
    const offline = await cache2.readCached(target);
    expect(offline).toEqual(first);
    expect(cache2.peek(target)).toEqual(first);
    const second = await cache2.resolve(target, loader2);
    expect(second).toEqual(first);
    expect(loader2).not.toHaveBeenCalled();
  });

  it("deduplicates in-flight prefetch and retains unexpired remote fallback URLs per session", async () => {
    const { storage } = createMemoryStorage();
    let currentTime = 1_000;
    const cache = createHtmlRenderCache({
      storage,
      now: () => currentTime,
      minRemoteLifeMs: 60_000,
    });
    const sharedTarget = { environmentId: ENV_A, attachmentId: "att-shared.html" };
    const deferred = createDeferredLoader();

    cache.prefetch(sharedTarget, deferred.loader, 1);
    const foreground = cache.resolve(sharedTarget, deferred.loader, 1);
    await deferred.started;
    expect(deferred.loader).toHaveBeenCalledTimes(1);

    deferred.finish(htmlResult("<p>shared</p>"));
    const resolved = await foreground;
    expect(resolved).toEqual({
      kind: "html",
      key: "env-a:att-shared.html",
      html: "<p>shared</p>",
    });

    // Completed remote fallback prefetch is retained in memory for the active session until near expiry.
    const remoteTarget = { environmentId: ENV_A, attachmentId: "huge-3mb.html" };
    const remoteDeferred = createDeferredLoader();
    const remoteResult: HtmlRenderLoaderResult = {
      kind: "remote",
      url: "https://mini.example/api/assets/tok/huge-3mb.html",
      expiresAt: currentTime + 5 * 60_000,
    };
    cache.prefetch(remoteTarget, remoteDeferred.loader, 1);
    await remoteDeferred.started;
    remoteDeferred.finish(remoteResult);
    await cache.resolve(remoteTarget, remoteDeferred.loader, 1);

    const secondRemoteLoader = vi.fn(async () => remoteResult);
    expect(await cache.resolve(remoteTarget, secondRemoteLoader, 1)).toEqual(remoteResult);
    expect(secondRemoteLoader).not.toHaveBeenCalled();

    // A new session generation or an expiring URL forces a fresh load instead of reusing the old session's URL.
    expect(await cache.resolve(remoteTarget, secondRemoteLoader, 2)).toEqual(remoteResult);
    expect(secondRemoteLoader).toHaveBeenCalledTimes(1);

    currentTime += 4 * 60_000 + 1;
    expect(await cache.resolve(remoteTarget, secondRemoteLoader, 2)).toEqual(remoteResult);
    expect(secondRemoteLoader).toHaveBeenCalledTimes(2);
  });

  it("bounds storage by maxEntries, maxTotalBytes, maxEntryBytes, and memory by maxMemoryEntries", async () => {
    const { storage, metas, documents } = createMemoryStorage();
    let tick = 100;
    const cache = createHtmlRenderCache({
      storage,
      now: () => ++tick,
      maxEntryBytes: 50,
      maxTotalBytes: 80,
      maxEntries: 2,
      maxMemoryEntries: 1,
    });

    // Oversized entry is returned in memory without persisting to storage.
    const huge = "x".repeat(60);
    const hugeTarget = { environmentId: ENV_A, attachmentId: "huge.html" };
    expect(await cache.resolve(hugeTarget, async () => htmlResult(huge))).toEqual({
      kind: "html",
      key: "env-a:huge.html",
      html: huge,
    });
    await cache.flush();
    expect(documents.size).toBe(0);

    await cache.resolve({ environmentId: ENV_A, attachmentId: "a.html" }, async () =>
      htmlResult("a".repeat(35)),
    );
    expect(cache.peek(hugeTarget)).toBeNull();
    await cache.resolve({ environmentId: ENV_A, attachmentId: "b.html" }, async () =>
      htmlResult("b".repeat(35)),
    );
    await cache.flush();
    expect(metas.size).toBe(2);

    // Adding c.html (35 bytes) exceeds maxEntries (2) and maxTotalBytes (80), evicting oldest a.html.
    await cache.resolve({ environmentId: ENV_A, attachmentId: "c.html" }, async () =>
      htmlResult("c".repeat(35)),
    );
    await cache.flush();
    expect([...metas.keys()]).toEqual(["env-a:b.html", "env-a:c.html"]);
    expect([...documents.keys()]).toEqual(["env-a:b.html", "env-a:c.html"]);
  });

  it("clears environment in-flight requests and isolates resolves across clear and session replacement", async () => {
    const { storage, documents } = createMemoryStorage();
    const cache = createHtmlRenderCache({ storage });
    const a1 = { environmentId: ENV_A, attachmentId: "a1.html" };
    const a2 = { environmentId: ENV_A, attachmentId: "a2.html" };
    const b1 = { environmentId: ENV_B, attachmentId: "b1.html" };

    await cache.resolve(a1, async () => htmlResult("<p>a1</p>"), 1);
    await cache.resolve(b1, async () => htmlResult("<p>b1</p>"), 1);
    await cache.flush();

    const stale = createDeferredLoader();
    const stalePromise = cache.resolve(a2, stale.loader, 1);
    await stale.started;

    await cache.clearEnvironment(ENV_A);

    // Resolving again BEFORE the stale loader finishes must start a fresh load instead of sharing the cleared promise.
    const freshLoader = vi.fn(async () => htmlResult("<p>fresh-a2</p>"));
    const freshResolved = await cache.resolve(a2, freshLoader, 1);
    expect(freshLoader).toHaveBeenCalledTimes(1);
    expect(freshResolved).toEqual({
      kind: "html",
      key: "env-a:a2.html",
      html: "<p>fresh-a2</p>",
    });

    stale.finish(htmlResult("<p>stale-a2</p>"));
    expect(await stalePromise).toBeNull();
    await cache.flush();

    expect(cache.peek(a1, 1)).toBeNull();
    expect(cache.peek(a2, 1)).toEqual(freshResolved);
    expect(cache.peek(b1, 1)).toEqual({
      kind: "html",
      key: "env-b:b1.html",
      html: "<p>b1</p>",
    });
    expect([...documents.keys()].sort()).toEqual(["env-a:a2.html", "env-b:b1.html"]);

    // A newer sessionGeneration starts its own in-flight request instead of reusing a stalled older session.
    const a3 = { environmentId: ENV_A, attachmentId: "a3.html" };
    const oldSession = createDeferredLoader();
    const oldSessionPromise = cache.resolve(a3, oldSession.loader, 1);
    await oldSession.started;

    const newSessionLoader = vi.fn(async () => htmlResult("<p>session-2</p>"));
    const newSessionResolved = await cache.resolve(a3, newSessionLoader, 2);
    expect(newSessionLoader).toHaveBeenCalledTimes(1);
    expect(newSessionResolved).toEqual({
      kind: "html",
      key: "env-a:a3.html",
      html: "<p>session-2</p>",
    });

    oldSession.finish(null);
    expect(await oldSessionPromise).toBeNull();
  });

  it("discards a request started between two overlapping clears without repopulating cache", async () => {
    const { storage, documents } = createMemoryStorage();
    let releaseFirstClear!: () => void;
    let firstClearEntered!: () => void;
    const firstClearStarted = new Promise<void>((resolve) => {
      firstClearEntered = resolve;
    });
    let clearCalls = 0;
    const cache = createHtmlRenderCache({
      storage: {
        ...storage,
        removeByEnvironment: async (environmentId) => {
          clearCalls += 1;
          if (clearCalls === 1) {
            firstClearEntered();
            await new Promise<void>((resolve) => {
              releaseFirstClear = resolve;
            });
          }
          await storage.removeByEnvironment(environmentId);
        },
      },
    });
    const target = { environmentId: ENV_A, attachmentId: "between-clears.html" };

    const clear1 = cache.clearEnvironment(ENV_A);
    await firstClearStarted;

    const betweenLoader = vi.fn(async () => htmlResult("<p>must-not-survive</p>"));
    const betweenPromise = cache.resolve(target, betweenLoader, 1);

    const clear2 = cache.clearEnvironment(ENV_A);
    releaseFirstClear();

    await Promise.all([clear1, clear2]);
    expect(await betweenPromise).toBeNull();
    expect(betweenLoader).not.toHaveBeenCalled();
    await cache.flush();
    expect(cache.peek(target, 1)).toBeNull();
    expect(documents.size).toBe(0);
  });

  it("prevents stale in-flight or queued prefetches from overwriting a newer session remote URL", async () => {
    const { storage } = createMemoryStorage();
    const now = () => 1_000;
    const cache = createHtmlRenderCache({
      storage,
      now,
      minRemoteLifeMs: 60_000,
      prefetchConcurrency: 1,
    });
    const blocker = { environmentId: ENV_A, attachmentId: "blocker.html" };
    const remoteTarget = { environmentId: ENV_A, attachmentId: "large-remote.html" };
    const session1Remote: HtmlRenderLoaderResult = {
      kind: "remote",
      url: "https://mini.example/api/assets/session-1/large-remote.html",
      expiresAt: now() + 10 * 60_000,
    };
    const session2Remote: HtmlRenderLoaderResult = {
      kind: "remote",
      url: "https://mini.example/api/assets/session-2/large-remote.html",
      expiresAt: now() + 10 * 60_000,
    };

    // Case 1: an older session's late in-flight completion must not overwrite session 2's cached URL.
    const lateSession1 = createDeferredLoader();
    const latePromise = cache.resolve(remoteTarget, lateSession1.loader, 1);
    await lateSession1.started;

    const session2Resolved = await cache.resolve(remoteTarget, async () => session2Remote, 2);
    expect(session2Resolved).toEqual(session2Remote);

    // The count of sessions can start again: number 1 is then a new session, not the first one.
    const restartedRemote = { ...session2Remote, url: "https://mini.example/restarted.html" };
    expect(await cache.resolve(remoteTarget, async () => restartedRemote, 1)).toEqual(
      restartedRemote,
    );
    lateSession1.finish(session1Remote);
    expect(await latePromise).toBeNull();
    expect(cache.peek(remoteTarget, 1)).toEqual(restartedRemote);

    // Case 2: a queued prefetch from an older session is discarded before running once a newer session arrives.
    const queuedTarget = { environmentId: ENV_A, attachmentId: "queued-remote.html" };
    const queueBlocker = createDeferredLoader();
    cache.prefetch(blocker, queueBlocker.loader, 2);
    await queueBlocker.started;

    const staleQueuedLoader = vi.fn(async () => session1Remote);
    cache.prefetch(queuedTarget, staleQueuedLoader, 2);

    const session3Remote: HtmlRenderLoaderResult = {
      kind: "remote",
      url: "https://mini.example/api/assets/session-3/queued-remote.html",
      expiresAt: now() + 10 * 60_000,
    };
    expect(await cache.resolve(queuedTarget, async () => session3Remote, 3)).toEqual(
      session3Remote,
    );

    const trailingTarget = { environmentId: ENV_A, attachmentId: "trailing-drain.html" };
    const trailingDrain = createDeferredLoader();
    cache.prefetch(trailingTarget, trailingDrain.loader, 3);

    queueBlocker.finish(htmlResult("<p>done</p>"));
    await trailingDrain.started;
    trailingDrain.finish(htmlResult("<p>drained</p>"));
    await cache.flush();
    expect(staleQueuedLoader).not.toHaveBeenCalled();
    expect(cache.peek(queuedTarget, 3)).toEqual(session3Remote);
  });

  it("evicts persisted HTML rejected by canCacheHtml and falls back to the loader", async () => {
    const { storage, documents } = createMemoryStorage();
    const target = { environmentId: ENV_A, attachmentId: "cdn-page.html" };
    const key = "env-a:cdn-page.html";
    const externalHtml = `<script src="https://cdn.example.com/lib.js"></script>`;
    await storage.put(
      key,
      {
        key,
        environmentId: ENV_A,
        attachmentId: target.attachmentId,
        sizeBytes: utf8ByteLength(externalHtml),
        lastAccessedAt: 1,
      },
      externalHtml,
    );

    const now = () => 1_000;
    const cache = createHtmlRenderCache({
      storage,
      now,
      canCacheHtml: (html) => !html.includes("cdn.example.com"),
    });
    const remoteResult: HtmlRenderLoaderResult = {
      kind: "remote",
      url: "https://mini.example/api/assets/tok/cdn-page.html",
      expiresAt: now() + 10 * 60_000,
    };
    const loader = vi.fn(async () => remoteResult);

    expect(await cache.readCached(target)).toBeNull();
    expect(await cache.resolve(target, loader, 1)).toEqual(remoteResult);
    expect(loader).toHaveBeenCalledTimes(1);
    await cache.flush();
    expect(documents.has(key)).toBe(false);
  });
});

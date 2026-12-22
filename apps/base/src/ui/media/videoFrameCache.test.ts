/**
 * [INPUT]: Configurable video frame cache with fake timers and controlled extractors.
 * [OUTPUT]: Verifies LRU eviction revoking object URLs, concurrency caps, live signed URL reads at execution time, and 5000 ms timeout placeholder degradation.
 * [POS]: Unit test for apps/base/src/ui/media/videoFrameCache.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";
import { createVideoFrameCache, type VideoFrameResult } from "./videoFrameCache";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("videoFrameCache", () => {
  it("enforces LRU capacity, promotes hits, and revokes evicted and cleared object URLs", async () => {
    const revoked: string[] = [];
    const cache = createVideoFrameCache({
      maxEntries: 2,
      concurrency: 3,
      resolveUrl: (id) => `https://local.test/files/${id}`,
      revokeObjectURL: (url) => {
        revoked.push(url);
      },
      extractFrame: async (url) => ({
        status: "ready",
        url: `blob:${url}`,
        duration: 12,
      }),
    });

    const a = await cache.request("a.mp4");
    const b = await cache.request("b.mp4");
    expect(a).toEqual({
      status: "ready",
      url: "blob:https://local.test/files/a.mp4",
      duration: 12,
    });
    expect(b).toEqual({
      status: "ready",
      url: "blob:https://local.test/files/b.mp4",
      duration: 12,
    });

    // Touch "a.mp4" so "b.mp4" becomes least recently used.
    expect(cache.get("a.mp4")).toEqual(a);

    const c = await cache.request("c.mp4");
    expect(c).toEqual({
      status: "ready",
      url: "blob:https://local.test/files/c.mp4",
      duration: 12,
    });
    expect(cache.get("b.mp4")).toBeUndefined();
    expect(revoked).toEqual(["blob:https://local.test/files/b.mp4"]);

    cache.clear();
    expect(revoked).toEqual([
      "blob:https://local.test/files/b.mp4",
      "blob:https://local.test/files/a.mp4",
      "blob:https://local.test/files/c.mp4",
    ]);
    expect(cache.get("a.mp4")).toBeUndefined();
    expect(cache.get("c.mp4")).toBeUndefined();
  });

  it("caps active concurrency and resolves fresh signed URLs when each queued slot starts", async () => {
    let grant = "grant-v1";
    let active = 0;
    let peakActive = 0;
    const seenUrls = new Map<string, string>();
    const pending = new Map<string, Deferred<VideoFrameResult>>();

    const cache = createVideoFrameCache({
      maxEntries: 48,
      concurrency: 2,
      resolveUrl: (id) => `https://local.test/~${grant}/${id}`,
      revokeObjectURL: () => {},
      extractFrame: (url) => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        const id = url.split("/").at(-1)!;
        seenUrls.set(id, url);
        const deferred = createDeferred<VideoFrameResult>();
        pending.set(id, deferred);
        return deferred.promise.finally(() => {
          active -= 1;
        });
      },
    });

    const p1 = cache.request("v1.mp4");
    const p2 = cache.request("v2.mp4");
    const p3 = cache.request("v3.mp4");
    const p4 = cache.request("v4.mp4");

    // Only 2 slots may run concurrently; v3 and v4 have not resolved their URLs yet.
    expect(active).toBe(2);
    expect(peakActive).toBe(2);
    expect(seenUrls.get("v1.mp4")).toBe("https://local.test/~grant-v1/v1.mp4");
    expect(seenUrls.get("v2.mp4")).toBe("https://local.test/~grant-v1/v2.mp4");
    expect(seenUrls.has("v3.mp4")).toBe(false);
    expect(seenUrls.has("v4.mp4")).toBe(false);

    // Rotate the signed grant while v3 and v4 are still waiting in the queue.
    grant = "grant-v2";
    pending.get("v1.mp4")!.resolve({ status: "ready", url: "blob:v1", duration: 5 });
    await p1;

    expect(seenUrls.get("v3.mp4")).toBe("https://local.test/~grant-v2/v3.mp4");
    expect(peakActive).toBe(2);

    pending.get("v2.mp4")!.resolve({ status: "ready", url: "blob:v2", duration: 6 });
    await p2;
    expect(seenUrls.get("v4.mp4")).toBe("https://local.test/~grant-v2/v4.mp4");

    pending.get("v3.mp4")!.resolve({ status: "ready", url: "blob:v3", duration: 7 });
    pending.get("v4.mp4")!.resolve({ status: "ready", url: "blob:v4", duration: 8 });
    await Promise.all([p3, p4]);
    expect(peakActive).toBe(2);
  });

  it("degrades to a placeholder on 5000 ms timeout or error and frees the slot for queued items", async () => {
    vi.useFakeTimers();
    using _restoreTimers = {
      [Symbol.dispose]() {
        vi.useRealTimers();
      },
    };

    const aborted: string[] = [];
    const cache = createVideoFrameCache({
      maxEntries: 48,
      concurrency: 1,
      timeoutMs: 5_000,
      resolveUrl: (id) => `https://local.test/${id}`,
      revokeObjectURL: () => {},
      extractFrame: (url, signal) => {
        if (url.endsWith("hang.mp4")) {
          return new Promise<VideoFrameResult>(() => {
            signal.addEventListener("abort", () => {
              aborted.push(url);
            });
          });
        }
        if (url.endsWith("broken.mp4")) {
          return Promise.reject(new Error("decode error"));
        }
        return Promise.resolve({ status: "ready", url: "blob:ok", duration: 9 });
      },
    });

    const hung = cache.request("hang.mp4");
    const broken = cache.request("broken.mp4");
    const ok = cache.request("ok.mp4");

    await vi.advanceTimersByTimeAsync(5_000);

    expect(await hung).toEqual({ status: "failed" });
    expect(aborted).toEqual(["https://local.test/hang.mp4"]);
    expect(await broken).toEqual({ status: "failed" });
    expect(await ok).toEqual({ status: "ready", url: "blob:ok", duration: 9 });

    // Failed entries clear on file access renewal, notify subscribers, and allow retries with a new grant.
    let retryNotifications = 0;
    const unsubscribe = cache.subscribeRetry(() => {
      retryNotifications += 1;
    });
    const epochBefore = cache.getRetryEpoch();
    cache.clearFailed();
    unsubscribe();
    expect(retryNotifications).toBe(1);
    expect(cache.getRetryEpoch()).toBe(epochBefore + 1);
    expect(cache.get("hang.mp4")).toBeUndefined();
    expect(cache.get("ok.mp4")).toEqual({ status: "ready", url: "blob:ok", duration: 9 });
  });

  it("retries an in-flight failure with the renewed URL when grant renewal happens before settlement", async () => {
    let grant = "grant-v1";
    const seenUrls: string[] = [];
    const firstAttempt = createDeferred<VideoFrameResult>();

    const cache = createVideoFrameCache({
      maxEntries: 48,
      concurrency: 2,
      resolveUrl: (id) => `https://local.test/~${grant}/${id}`,
      revokeObjectURL: () => {},
      extractFrame: (url) => {
        seenUrls.push(url);
        if (url.includes("grant-v1")) return firstAttempt.promise;
        return Promise.resolve({ status: "ready", url: "blob:renewed", duration: 14 });
      },
    });

    const firstRequest = cache.request("clip.mp4");
    expect(seenUrls).toEqual(["https://local.test/~grant-v1/clip.mp4"]);

    // Grant rotates while the initial extraction is still in flight.
    grant = "grant-v2";
    cache.clearFailed();
    const sharedRetry = cache.request("clip.mp4");

    // Initial stale extraction fails (e.g. 401); cache must retry with grant-v2 instead of caching failure.
    firstAttempt.resolve({ status: "failed" });

    const expected = { status: "ready", url: "blob:renewed", duration: 14 };
    expect(await firstRequest).toEqual(expected);
    expect(await sharedRetry).toEqual(expected);
    expect(seenUrls).toEqual([
      "https://local.test/~grant-v1/clip.mp4",
      "https://local.test/~grant-v2/clip.mp4",
    ]);
    expect(cache.get("clip.mp4")).toEqual(expected);
  });

  it("retains evicted ready frames for mounted consumers and revokes them on release", async () => {
    const revoked: string[] = [];
    const cache = createVideoFrameCache({
      maxEntries: 2,
      concurrency: 3,
      resolveUrl: (id) => `https://local.test/files/${id}`,
      revokeObjectURL: (url) => {
        revoked.push(url);
      },
      extractFrame: async (url) => ({
        status: "ready",
        url: `blob:${url}`,
        duration: 8,
      }),
    });

    const a = await cache.request("a.mp4");
    const releaseA1 = cache.retain("a.mp4");
    const releaseA2 = cache.retain("a.mp4");

    // Two newer entries evict "a.mp4" from the 2-slot LRU, but mounted consumers keep its frame valid.
    await cache.request("b.mp4");
    await cache.request("c.mp4");
    expect(cache.peek("a.mp4")).toEqual(a);
    expect(revoked).toEqual([]);

    // Releasing one of two consumers keeps the object URL valid.
    releaseA1();
    expect(cache.peek("a.mp4")).toEqual(a);
    expect(revoked).toEqual([]);

    // Releasing the final consumer revokes the evicted object URL immediately.
    releaseA2();
    expect(cache.peek("a.mp4")).toBeUndefined();
    expect(revoked).toEqual(["blob:https://local.test/files/a.mp4"]);
  });
});

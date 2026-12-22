/**
 * [INPUT]: Video attachment IDs, live signed URLs from the App SDK, and viewport intersection events.
 * [OUTPUT]: Process-level LRU(48) video frame cache with IntersectionObserver lazy enqueue, bounded concurrency (desktop 3 / mobile 2), offscreen canvas capture with immediate decoder release, and 5000 ms timeout fallback.
 * [POS]: Shared video thumbnail extractor for AttachmentCell, Thumbnail, and Lightbox strips.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import type { Attachment } from "../../core/model/base-values";
import { isVideoAttachment } from "./coverAttachment";
import { hostSdk } from "./hostMedia";

export type VideoFrameResult =
  | { readonly status: "ready"; readonly url: string; readonly duration?: number }
  | { readonly status: "failed" };

export type VideoFrameCacheOptions = {
  readonly maxEntries?: number;
  readonly concurrency?: number;
  readonly timeoutMs?: number;
  readonly resolveUrl?: (id: string) => string;
  readonly revokeObjectURL?: (url: string) => void;
  readonly extractFrame?: (url: string, signal: AbortSignal) => Promise<VideoFrameResult>;
};

export type VideoFrameCache = {
  peek(id: string): VideoFrameResult | undefined;
  get(id: string): VideoFrameResult | undefined;
  request(id: string): Promise<VideoFrameResult>;
  retain(id: string): () => void;
  observeElement(
    element: Element,
    id: string,
    onResult: (result: VideoFrameResult) => void,
  ): () => void;
  subscribeRetry(listener: () => void): () => void;
  getRetryEpoch(): number;
  clearFailed(): void;
  clear(): void;
};

const DEFAULT_MAX_ENTRIES = 48;
const DESKTOP_CONCURRENCY = 3;
const MOBILE_CONCURRENCY = 2;
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_FRAME_WIDTH = 320;
const JPEG_QUALITY = 0.78;

function defaultConcurrency(): number {
  if (typeof window === "undefined") return DESKTOP_CONCURRENCY;
  if (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches) {
    return MOBILE_CONCURRENCY;
  }
  return window.innerWidth > 0 && window.innerWidth <= 640
    ? MOBILE_CONCURRENCY
    : DESKTOP_CONCURRENCY;
}

function scheduleTimeout(
  callback: () => void,
  ms: number,
): ReturnType<typeof globalThis.setTimeout> {
  // oxlint-disable-next-line effecttsgo/global-timers -- Base runs in the browser sandbox without an Effect runtime.
  return globalThis.setTimeout(callback, ms);
}

function cancelTimeout(handle: ReturnType<typeof globalThis.setTimeout>): void {
  globalThis.clearTimeout(handle);
}

function extractOffscreenVideoFrame(url: string, signal: AbortSignal): Promise<VideoFrameResult> {
  if (typeof document === "undefined" || signal.aborted) {
    return Promise.resolve({ status: "failed" });
  }
  return new Promise<VideoFrameResult>((resolve) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";

    let settled = false;
    let rafId: number | undefined;
    let canvas: HTMLCanvasElement | undefined;
    let sought = false;

    const releaseDecoder = () => {
      if (rafId !== undefined) {
        window.cancelAnimationFrame(rafId);
        rafId = undefined;
      }
      video.removeEventListener("loadedmetadata", handleMetadata);
      video.removeEventListener("loadeddata", handleLoadedData);
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("error", handleError);
      signal.removeEventListener("abort", handleAbort);
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {
        // Ignore teardown errors on detached media elements.
      }
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
        canvas = undefined;
      }
    };

    const finish = (result: VideoFrameResult) => {
      if (settled) return;
      settled = true;
      releaseDecoder();
      resolve(result);
    };

    const captureFrame = () => {
      if (settled || signal.aborted) {
        finish({ status: "failed" });
        return;
      }
      const sourceWidth = video.videoWidth;
      const sourceHeight = video.videoHeight;
      if (!sourceWidth || !sourceHeight) {
        finish({ status: "failed" });
        return;
      }
      const targetWidth = Math.min(MAX_FRAME_WIDTH, sourceWidth);
      const targetHeight = Math.max(1, Math.round(sourceHeight * (targetWidth / sourceWidth)));
      const duration =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;

      canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const context = canvas.getContext("2d");
      if (!context) {
        finish({ status: "failed" });
        return;
      }
      try {
        context.drawImage(video, 0, 0, targetWidth, targetHeight);
      } catch {
        finish({ status: "failed" });
        return;
      }
      const activeCanvas = canvas;
      // Release the video decoder immediately once the frame is copied into the offscreen canvas.
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {
        // Ignore teardown errors on detached media elements.
      }
      activeCanvas.toBlob(
        (blob) => {
          if (settled || signal.aborted || !blob) {
            finish({ status: "failed" });
            return;
          }
          const objectUrl = URL.createObjectURL(blob);
          if (settled || signal.aborted) {
            URL.revokeObjectURL(objectUrl);
            finish({ status: "failed" });
            return;
          }
          finish(
            duration !== undefined
              ? { status: "ready", url: objectUrl, duration }
              : { status: "ready", url: objectUrl },
          );
        },
        "image/jpeg",
        JPEG_QUALITY,
      );
    };

    const scheduleCapture = () => {
      if (settled || signal.aborted) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = undefined;
        captureFrame();
      });
    };

    const seekOrCapture = () => {
      if (settled || sought) return;
      sought = true;
      const duration =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
      const targetTime = duration !== undefined ? Math.min(0.1, duration / 2) : 0;
      if (targetTime > 0 && Math.abs(video.currentTime - targetTime) > 0.001) {
        try {
          video.currentTime = targetTime;
        } catch {
          scheduleCapture();
        }
        return;
      }
      if (video.readyState >= 2) {
        scheduleCapture();
      } else {
        sought = false;
      }
    };

    const handleMetadata = () => {
      seekOrCapture();
    };

    const handleLoadedData = () => {
      seekOrCapture();
    };

    const handleSeeked = () => {
      scheduleCapture();
    };

    const handleError = () => {
      finish({ status: "failed" });
    };

    const handleAbort = () => {
      finish({ status: "failed" });
    };

    video.addEventListener("loadedmetadata", handleMetadata);
    video.addEventListener("loadeddata", handleLoadedData);
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("error", handleError);
    signal.addEventListener("abort", handleAbort, { once: true });

    video.src = url;
    try {
      video.load();
    } catch {
      finish({ status: "failed" });
    }
  });
}

type QueueEntry = {
  readonly id: string;
  readonly resolve: (result: VideoFrameResult) => void;
};

type ObservedTarget = {
  readonly id: string;
  readonly onResult: (result: VideoFrameResult) => void;
  cancelled: boolean;
};

export function createVideoFrameCache(options: VideoFrameCacheOptions = {}): VideoFrameCache {
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const resolveUrl =
    options.resolveUrl ??
    ((id: string) => {
      const files = hostSdk()?.files;
      if (!files) throw new Error("App SDK files API is unavailable.");
      return files.url(id);
    });
  const revokeObjectURL = options.revokeObjectURL ?? ((url: string) => URL.revokeObjectURL(url));
  const extractFrame = options.extractFrame ?? extractOffscreenVideoFrame;
  const concurrencyLimit = () => Math.max(1, options.concurrency ?? defaultConcurrency());

  const cache = new Map<string, VideoFrameResult>();
  const retained = new Map<string, { count: number; result?: VideoFrameResult }>();
  const inflight = new Map<string, Promise<VideoFrameResult>>();
  const queue: QueueEntry[] = [];
  const activeControllers = new Set<AbortController>();
  const observedTargets = new Map<Element, ObservedTarget>();
  const retryListeners = new Set<() => void>();
  let observer: IntersectionObserver | undefined;
  let activeCount = 0;
  let generation = 0;
  let retryEpoch = 0;

  const isUrlRetained = (url: string): boolean => {
    for (const entry of retained.values()) {
      if (entry.result?.status === "ready" && entry.result.url === url) {
        return true;
      }
    }
    return false;
  };

  const revokeIfUnused = (url: string) => {
    if (!isUrlRetained(url)) {
      revokeObjectURL(url);
    }
  };

  const storeResult = (id: string, result: VideoFrameResult) => {
    const existing = cache.get(id);
    if (existing) {
      cache.delete(id);
      if (
        existing.status === "ready" &&
        (result.status !== "ready" || existing.url !== result.url)
      ) {
        revokeIfUnused(existing.url);
      }
    }
    cache.set(id, result);
    const retainedEntry = retained.get(id);
    if (retainedEntry && result.status === "ready") {
      const previousRetainedUrl =
        retainedEntry.result?.status === "ready" ? retainedEntry.result.url : undefined;
      retainedEntry.result = result;
      if (previousRetainedUrl && previousRetainedUrl !== result.url) {
        revokeIfUnused(previousRetainedUrl);
      }
    }
    while (cache.size > maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (oldest?.status === "ready") {
        revokeIfUnused(oldest.url);
      }
    }
  };

  const pump = () => {
    const limit = concurrencyLimit();
    while (activeCount < limit && queue.length > 0) {
      const task = queue.shift()!;
      const taskGeneration = generation;
      const taskRetryEpoch = retryEpoch;
      activeCount += 1;

      let liveUrl: string;
      try {
        // Resolve the signed URL only when a concurrency slot begins executing, never at enqueue time.
        liveUrl = resolveUrl(task.id);
      } catch {
        activeCount -= 1;
        if (taskGeneration === generation) {
          storeResult(task.id, { status: "failed" });
        }
        inflight.delete(task.id);
        task.resolve({ status: "failed" });
        continue;
      }

      const controller = new AbortController();
      activeControllers.add(controller);

      const timeoutPromise = new Promise<VideoFrameResult>((resolveTimeout) => {
        const timer = scheduleTimeout(() => {
          controller.abort();
          resolveTimeout({ status: "failed" });
        }, timeoutMs);
        controller.signal.addEventListener(
          "abort",
          () => {
            cancelTimeout(timer);
            resolveTimeout({ status: "failed" });
          },
          { once: true },
        );
      });

      let extractionPromise: Promise<VideoFrameResult>;
      try {
        extractionPromise = Promise.resolve(extractFrame(liveUrl, controller.signal)).catch(
          (): VideoFrameResult => ({ status: "failed" }),
        );
      } catch {
        extractionPromise = Promise.resolve({ status: "failed" });
      }

      void Promise.race([extractionPromise, timeoutPromise]).then((result) => {
        if (!controller.signal.aborted) {
          controller.abort();
        }
        activeControllers.delete(controller);
        activeCount -= 1;

        if (taskGeneration !== generation) {
          if (result.status === "ready") {
            revokeObjectURL(result.url);
          }
          task.resolve({ status: "failed" });
        } else if (result.status === "failed" && taskRetryEpoch !== retryEpoch) {
          // The grant rotated while this extraction was in flight; retry with the current URL instead of caching a stale failure.
          queue.push(task);
        } else {
          storeResult(task.id, result);
          inflight.delete(task.id);
          task.resolve(result);
        }
        pump();
      });
    }
  };

  const getObserver = (): IntersectionObserver | undefined => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = observedTargets.get(entry.target);
          if (!target) continue;
          observedTargets.delete(entry.target);
          observer?.unobserve(entry.target);
          if (target.cancelled) continue;
          void request(target.id).then((result) => {
            if (!target.cancelled) target.onResult(result);
          });
        }
      },
      { rootMargin: "200px" },
    );
    return observer;
  };

  const peek = (id: string): VideoFrameResult | undefined =>
    cache.get(id) ?? retained.get(id)?.result;

  const get = (id: string): VideoFrameResult | undefined => {
    const existing = cache.get(id);
    if (!existing) return undefined;
    cache.delete(id);
    cache.set(id, existing);
    return existing;
  };

  const request = (id: string): Promise<VideoFrameResult> => {
    const cached = get(id);
    if (cached) return Promise.resolve(cached);
    const retainedReady = retained.get(id)?.result;
    if (retainedReady?.status === "ready") {
      storeResult(id, retainedReady);
      return Promise.resolve(retainedReady);
    }
    const existingPromise = inflight.get(id);
    if (existingPromise) return existingPromise;

    const promise = new Promise<VideoFrameResult>((resolve) => {
      queue.push({ id, resolve });
    });
    inflight.set(id, promise);
    pump();
    return promise;
  };

  const retain = (id: string): (() => void) => {
    const existing = retained.get(id);
    const current = cache.get(id);
    const ready = current?.status === "ready" ? current : undefined;
    if (existing) {
      existing.count += 1;
      if (ready && !existing.result) {
        existing.result = ready;
      }
    } else {
      retained.set(id, ready ? { count: 1, result: ready } : { count: 1 });
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const entry = retained.get(id);
      if (!entry) return;
      entry.count -= 1;
      if (entry.count > 0) return;
      retained.delete(id);
      if (entry.result?.status === "ready") {
        const cachedEntry = cache.get(id);
        if (cachedEntry?.status !== "ready" || cachedEntry.url !== entry.result.url) {
          revokeIfUnused(entry.result.url);
        }
      }
    };
  };

  const observeElement = (
    element: Element,
    id: string,
    onResult: (result: VideoFrameResult) => void,
  ): (() => void) => {
    const cached = get(id);
    if (cached) {
      return () => {};
    }
    const target: ObservedTarget = { id, onResult, cancelled: false };
    const io = getObserver();
    if (!io) {
      void request(id).then((result) => {
        if (!target.cancelled) onResult(result);
      });
      return () => {
        target.cancelled = true;
      };
    }
    observedTargets.set(element, target);
    io.observe(element);
    return () => {
      target.cancelled = true;
      if (observedTargets.get(element) === target) {
        observedTargets.delete(element);
        io.unobserve(element);
      }
    };
  };

  const subscribeRetry = (listener: () => void): (() => void) => {
    retryListeners.add(listener);
    return () => {
      retryListeners.delete(listener);
    };
  };

  const getRetryEpoch = () => retryEpoch;

  const clearFailed = () => {
    for (const [id, entry] of cache.entries()) {
      if (entry.status === "failed") {
        cache.delete(id);
      }
    }
    retryEpoch += 1;
    for (const listener of retryListeners) {
      listener();
    }
  };

  const clear = () => {
    generation += 1;
    for (const entry of cache.values()) {
      if (entry.status === "ready") {
        revokeIfUnused(entry.url);
      }
    }
    cache.clear();
    inflight.clear();
    while (queue.length > 0) {
      const pending = queue.shift()!;
      pending.resolve({ status: "failed" });
    }
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
    observedTargets.clear();
    observer?.disconnect();
    observer = undefined;
  };

  return {
    peek,
    get,
    request,
    retain,
    observeElement,
    subscribeRetry,
    getRetryEpoch,
    clearFailed,
    clear,
  };
}

let sharedCache: VideoFrameCache | undefined;
const subscribedHosts = new WeakSet<object>();

export function getSharedVideoFrameCache(): VideoFrameCache {
  sharedCache ??= createVideoFrameCache();
  const host = hostSdk();
  if (host && typeof host.on === "function" && !subscribedHosts.has(host)) {
    subscribedHosts.add(host);
    host.on("fileaccesschange", () => {
      sharedCache?.clearFailed();
    });
  }
  return sharedCache;
}

export function useVideoFrame(
  attachment: Attachment | undefined,
  elementRef: RefObject<HTMLElement | null>,
): VideoFrameResult | undefined {
  const videoId = attachment && isVideoAttachment(attachment) ? attachment.id : undefined;
  const cache = getSharedVideoFrameCache();
  const retryEpoch = useSyncExternalStore(
    cache.subscribeRetry,
    cache.getRetryEpoch,
    cache.getRetryEpoch,
  );
  const [resolved, setResolved] = useState<{
    id: string;
    epoch: number;
    result: VideoFrameResult;
  }>();
  const cached = videoId ? cache.peek(videoId) : undefined;
  const resolvedCurrent =
    videoId &&
    resolved?.id === videoId &&
    (resolved.result.status === "ready" || resolved.epoch === retryEpoch)
      ? resolved.result
      : undefined;
  const result = videoId ? (cached ?? resolvedCurrent) : undefined;

  useEffect(() => {
    if (!videoId) return;
    const release = cache.retain(videoId);
    const hit = cache.get(videoId) ?? cache.peek(videoId);
    if (hit) {
      return release;
    }
    const node = elementRef.current;
    if (!node) return release;
    const unobserve = cache.observeElement(node, videoId, (next) => {
      setResolved({ id: videoId, epoch: retryEpoch, result: next });
    });
    return () => {
      unobserve();
      release();
    };
  }, [cache, elementRef, retryEpoch, videoId]);

  return result;
}

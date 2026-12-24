/**
 * [INPUT]: Storage adapter and remote HTML loaders keyed by environment and attachment ID.
 * [OUTPUT]: Deduplicated, LRU-bounded persistent + in-memory cache for immutable inline HTML renders and unexpired fallback URLs.
 * [POS]: Eliminates repeat WAN fetches and reduces cold HTML render loads to a single compressed WS round trip without creating app-origin blob URLs.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

export const HTML_RENDER_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const HTML_RENDER_CACHE_MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const HTML_RENDER_CACHE_MAX_ENTRIES = 120;
const HTML_RENDER_MEMORY_MAX_ENTRIES = 40;
const HTML_RENDER_REMOTE_MEMORY_MAX_ENTRIES = 20;
const HTML_RENDER_REMOTE_MIN_LIFE_MS = 60_000;
const HTML_RENDER_PREFETCH_CONCURRENCY = 2;

export interface HtmlRenderCacheTarget {
  readonly environmentId: EnvironmentId;
  readonly attachmentId: string;
}

export interface HtmlRenderCacheMeta {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly attachmentId: string;
  readonly sizeBytes: number;
  readonly lastAccessedAt: number;
}

export interface HtmlRenderStorage {
  readonly get: (key: string) => Promise<string | null>;
  readonly listMeta: () => Promise<ReadonlyArray<HtmlRenderCacheMeta>>;
  readonly put: (key: string, meta: HtmlRenderCacheMeta, html: string) => Promise<void>;
  readonly touch: (key: string, lastAccessedAt: number) => Promise<void>;
  readonly remove: (keys: ReadonlyArray<string>) => Promise<void>;
  readonly removeByEnvironment: (environmentId: EnvironmentId) => Promise<void>;
}

export type HtmlRenderLoaderResult =
  | {
      readonly kind: "html";
      readonly html: string;
      readonly sizeBytes: number;
    }
  | {
      readonly kind: "remote";
      readonly url: string;
      readonly expiresAt: number;
    };

export type ResolvedHtmlRender =
  | {
      readonly kind: "html";
      readonly key: string;
      readonly html: string;
    }
  | {
      readonly kind: "remote";
      readonly url: string;
      readonly expiresAt: number;
    };

export type HtmlRenderLoader = () => Promise<HtmlRenderLoaderResult | null>;

interface MemoryEntry {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly html: string;
}

interface RemoteMemoryEntry {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly sessionGeneration: number;
  readonly url: string;
  readonly expiresAt: number;
}

interface InFlightEntry {
  readonly environmentId: EnvironmentId;
  readonly revision: number;
  readonly sessionGeneration: number;
  readonly promise: Promise<ResolvedHtmlRender | null>;
}

export function htmlRenderCacheKey(target: HtmlRenderCacheTarget): string {
  return `${target.environmentId}:${target.attachmentId}`;
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function createHtmlRenderCache(options: {
  readonly storage: HtmlRenderStorage;
  readonly canCacheHtml?: (html: string) => boolean;
  readonly now?: () => number;
  readonly maxEntryBytes?: number;
  readonly maxTotalBytes?: number;
  readonly maxEntries?: number;
  readonly maxMemoryEntries?: number;
  readonly maxRemoteEntries?: number;
  readonly minRemoteLifeMs?: number;
  readonly prefetchConcurrency?: number;
}) {
  const canCacheHtml = options.canCacheHtml ?? (() => true);
  const now = options.now ?? Date.now;
  const maxEntryBytes = options.maxEntryBytes ?? HTML_RENDER_CACHE_MAX_ENTRY_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? HTML_RENDER_CACHE_MAX_TOTAL_BYTES;
  const maxEntries = options.maxEntries ?? HTML_RENDER_CACHE_MAX_ENTRIES;
  const maxMemoryEntries = options.maxMemoryEntries ?? HTML_RENDER_MEMORY_MAX_ENTRIES;
  const maxRemoteEntries = options.maxRemoteEntries ?? HTML_RENDER_REMOTE_MEMORY_MAX_ENTRIES;
  const minRemoteLifeMs = options.minRemoteLifeMs ?? HTML_RENDER_REMOTE_MIN_LIFE_MS;
  const prefetchConcurrency = options.prefetchConcurrency ?? HTML_RENDER_PREFETCH_CONCURRENCY;

  const memory = new Map<string, MemoryEntry>();
  const remoteMemory = new Map<string, RemoteMemoryEntry>();
  const inFlight = new Map<string, InFlightEntry>();
  const environmentRevisions = new Map<EnvironmentId, number>();
  const latestSessions = new Map<EnvironmentId, number>();
  const clearingByEnvironment = new Map<EnvironmentId, Promise<void>>();
  const pendingWrites = new Set<Promise<void>>();
  const queuedPrefetches = new Map<string, number>();
  const prefetchQueue: Array<{
    readonly target: HtmlRenderCacheTarget;
    readonly loader: HtmlRenderLoader;
    readonly revision: number;
    readonly sessionGeneration: number;
  }> = [];
  let activePrefetches = 0;

  const envRevision = (environmentId: EnvironmentId) =>
    environmentRevisions.get(environmentId) ?? 0;

  const isStaleSession = (environmentId: EnvironmentId, sessionGeneration: number) =>
    sessionGeneration < (latestSessions.get(environmentId) ?? 0);

  const noteSession = (environmentId: EnvironmentId, sessionGeneration: number) => {
    const latest = latestSessions.get(environmentId) ?? 0;
    if (sessionGeneration <= latest) return;
    latestSessions.set(environmentId, sessionGeneration);
    for (let index = prefetchQueue.length - 1; index >= 0; index -= 1) {
      const item = prefetchQueue[index]!;
      if (
        item.target.environmentId === environmentId &&
        item.sessionGeneration < sessionGeneration
      ) {
        const key = htmlRenderCacheKey(item.target);
        if (queuedPrefetches.get(key) === item.sessionGeneration) queuedPrefetches.delete(key);
        prefetchQueue.splice(index, 1);
      }
    }
  };

  const toResolvedHtml = (entry: MemoryEntry): Extract<ResolvedHtmlRender, { kind: "html" }> => ({
    kind: "html",
    key: entry.key,
    html: entry.html,
  });

  const promoteMemoryEntry = (entry: MemoryEntry) => {
    memory.delete(entry.key);
    memory.set(entry.key, entry);
  };

  const putMemory = (target: HtmlRenderCacheTarget, html: string) => {
    const key = htmlRenderCacheKey(target);
    remoteMemory.delete(key);
    const existing = memory.get(key);
    if (existing !== undefined) {
      promoteMemoryEntry(existing);
      return existing;
    }
    const entry: MemoryEntry = {
      key,
      environmentId: target.environmentId,
      html,
    };
    memory.set(key, entry);
    while (memory.size > maxMemoryEntries) {
      const oldestKey = memory.keys().next().value;
      if (oldestKey === undefined) break;
      memory.delete(oldestKey);
    }
    return entry;
  };

  const peekRemote = (
    key: string,
    sessionGeneration: number,
  ): Extract<ResolvedHtmlRender, { kind: "remote" }> | null => {
    const entry = remoteMemory.get(key);
    if (entry === undefined) return null;
    if (entry.expiresAt - now() <= minRemoteLifeMs) {
      remoteMemory.delete(key);
      return null;
    }
    if (entry.sessionGeneration < sessionGeneration) {
      remoteMemory.delete(key);
      return null;
    }
    if (entry.sessionGeneration > sessionGeneration) {
      return null;
    }
    remoteMemory.delete(key);
    remoteMemory.set(key, entry);
    return { kind: "remote", url: entry.url, expiresAt: entry.expiresAt };
  };

  const putRemote = (
    target: HtmlRenderCacheTarget,
    sessionGeneration: number,
    url: string,
    expiresAt: number,
  ) => {
    if (isStaleSession(target.environmentId, sessionGeneration)) return;
    if (expiresAt - now() <= minRemoteLifeMs) return;
    const key = htmlRenderCacheKey(target);
    const existing = remoteMemory.get(key);
    if (existing !== undefined && existing.sessionGeneration > sessionGeneration) return;
    remoteMemory.delete(key);
    remoteMemory.set(key, {
      key,
      environmentId: target.environmentId,
      sessionGeneration,
      url,
      expiresAt,
    });
    while (remoteMemory.size > maxRemoteEntries) {
      const oldestKey = remoteMemory.keys().next().value;
      if (oldestKey === undefined) break;
      remoteMemory.delete(oldestKey);
    }
  };

  const trackWrite = (operation: () => Promise<void>) => {
    const task: Promise<void> = operation()
      .catch(() => {})
      .finally(() => {
        pendingWrites.delete(task);
      });
    pendingWrites.add(task);
  };

  const trimStorage = async () => {
    const entries = [...(await options.storage.listMeta())];
    let totalBytes = entries.reduce((sum, entry) => sum + entry.sizeBytes, 0);
    if (entries.length <= maxEntries && totalBytes <= maxTotalBytes) return;
    entries.sort((left, right) => left.lastAccessedAt - right.lastAccessedAt);
    const toRemove: Array<string> = [];
    for (const entry of entries) {
      if (entries.length - toRemove.length <= maxEntries && totalBytes <= maxTotalBytes) break;
      toRemove.push(entry.key);
      totalBytes -= entry.sizeBytes;
    }
    if (toRemove.length > 0) {
      await options.storage.remove(toRemove);
    }
  };

  const persistEntry = (
    target: HtmlRenderCacheTarget,
    html: string,
    sizeBytes: number,
    revision: number,
  ) => {
    if (sizeBytes > maxEntryBytes) return;
    const key = htmlRenderCacheKey(target);
    trackWrite(async () => {
      if (envRevision(target.environmentId) !== revision) return;
      await options.storage.put(
        key,
        {
          key,
          environmentId: target.environmentId,
          attachmentId: target.attachmentId,
          sizeBytes,
          lastAccessedAt: now(),
        },
        html,
      );
      if (envRevision(target.environmentId) !== revision) {
        await options.storage.remove([key]);
        return;
      }
      await trimStorage();
    });
  };

  const peek = (
    target: HtmlRenderCacheTarget,
    sessionGeneration = 0,
  ): ResolvedHtmlRender | null => {
    const key = htmlRenderCacheKey(target);
    const entry = memory.get(key);
    if (entry !== undefined) {
      promoteMemoryEntry(entry);
      return toResolvedHtml(entry);
    }
    return peekRemote(key, sessionGeneration);
  };

  const readCached = async (
    target: HtmlRenderCacheTarget,
  ): Promise<Extract<ResolvedHtmlRender, { kind: "html" }> | null> => {
    const key = htmlRenderCacheKey(target);
    const entry = memory.get(key);
    if (entry !== undefined) {
      promoteMemoryEntry(entry);
      trackWrite(() => options.storage.touch(key, now()));
      return toResolvedHtml(entry);
    }
    const pendingClear = clearingByEnvironment.get(target.environmentId);
    const startRevision = envRevision(target.environmentId);
    if (pendingClear !== undefined) {
      await pendingClear;
      if (envRevision(target.environmentId) !== startRevision) return null;
    }
    const stored = await options.storage.get(key).catch(() => null);
    if (stored === null || envRevision(target.environmentId) !== startRevision) {
      return null;
    }
    if (!canCacheHtml(stored)) {
      trackWrite(() => options.storage.remove([key]));
      return null;
    }
    const hydrated = putMemory(target, stored);
    trackWrite(() => options.storage.touch(key, now()));
    return toResolvedHtml(hydrated);
  };

  const resolve = (
    target: HtmlRenderCacheTarget,
    loader: HtmlRenderLoader,
    sessionGeneration = 0,
  ): Promise<ResolvedHtmlRender | null> => {
    noteSession(target.environmentId, sessionGeneration);
    const key = htmlRenderCacheKey(target);
    const hot = peek(target, sessionGeneration);
    if (hot !== null) {
      if (hot.kind === "html") trackWrite(() => options.storage.touch(key, now()));
      return Promise.resolve(hot);
    }

    const pendingClear = clearingByEnvironment.get(target.environmentId);
    const startRevision = envRevision(target.environmentId);

    const existing = inFlight.get(key);
    if (
      existing !== undefined &&
      existing.revision === startRevision &&
      existing.sessionGeneration === sessionGeneration
    ) {
      return existing.promise;
    }

    const promise = (async (): Promise<ResolvedHtmlRender | null> => {
      if (pendingClear !== undefined) {
        await pendingClear;
        if (envRevision(target.environmentId) !== startRevision) return null;
      }

      const stored = await options.storage.get(key).catch(() => null);
      if (stored !== null) {
        if (envRevision(target.environmentId) !== startRevision) return null;
        if (canCacheHtml(stored)) {
          const entry = putMemory(target, stored);
          trackWrite(() => options.storage.touch(key, now()));
          return toResolvedHtml(entry);
        }
        trackWrite(() => options.storage.remove([key]));
      }

      if (envRevision(target.environmentId) !== startRevision) {
        return null;
      }
      const loaded = await loader().catch(() => null);
      if (loaded === null || envRevision(target.environmentId) !== startRevision) {
        return null;
      }
      if (loaded.kind === "remote") {
        if (isStaleSession(target.environmentId, sessionGeneration)) {
          return null;
        }
        putRemote(target, sessionGeneration, loaded.url, loaded.expiresAt);
        return loaded;
      }
      if (!canCacheHtml(loaded.html)) {
        return null;
      }
      const entry = putMemory(target, loaded.html);
      persistEntry(target, loaded.html, loaded.sizeBytes, startRevision);
      return toResolvedHtml(entry);
    })().finally(() => {
      if (inFlight.get(key)?.promise === promise) inFlight.delete(key);
    });

    inFlight.set(key, {
      environmentId: target.environmentId,
      revision: startRevision,
      sessionGeneration,
      promise,
    });
    return promise;
  };

  const hasCurrentInFlight = (
    key: string,
    environmentId: EnvironmentId,
    sessionGeneration: number,
  ) => {
    const entry = inFlight.get(key);
    return (
      entry !== undefined &&
      entry.revision === envRevision(environmentId) &&
      entry.sessionGeneration === sessionGeneration
    );
  };

  const drainPrefetchQueue = () => {
    while (activePrefetches < prefetchConcurrency && prefetchQueue.length > 0) {
      const next = prefetchQueue.shift()!;
      const key = htmlRenderCacheKey(next.target);
      if (queuedPrefetches.get(key) === next.sessionGeneration) queuedPrefetches.delete(key);
      if (
        envRevision(next.target.environmentId) !== next.revision ||
        isStaleSession(next.target.environmentId, next.sessionGeneration) ||
        peek(next.target, next.sessionGeneration) !== null ||
        hasCurrentInFlight(key, next.target.environmentId, next.sessionGeneration)
      ) {
        continue;
      }
      activePrefetches += 1;
      void resolve(next.target, next.loader, next.sessionGeneration)
        .catch(() => null)
        .finally(() => {
          activePrefetches -= 1;
          drainPrefetchQueue();
        });
    }
  };

  const prefetch = (
    target: HtmlRenderCacheTarget,
    loader: HtmlRenderLoader,
    sessionGeneration = 0,
  ): void => {
    noteSession(target.environmentId, sessionGeneration);
    if (isStaleSession(target.environmentId, sessionGeneration)) return;
    const key = htmlRenderCacheKey(target);
    const queuedSession = queuedPrefetches.get(key);
    if (
      peek(target, sessionGeneration) !== null ||
      hasCurrentInFlight(key, target.environmentId, sessionGeneration) ||
      (queuedSession !== undefined && queuedSession >= sessionGeneration)
    ) {
      return;
    }
    queuedPrefetches.set(key, sessionGeneration);
    prefetchQueue.push({
      target,
      loader,
      revision: envRevision(target.environmentId),
      sessionGeneration,
    });
    drainPrefetchQueue();
  };

  const clearEnvironment = async (environmentId: EnvironmentId): Promise<void> => {
    const previousClear = clearingByEnvironment.get(environmentId);
    const nextRevision = envRevision(environmentId) + 1;
    environmentRevisions.set(environmentId, nextRevision);
    for (let index = prefetchQueue.length - 1; index >= 0; index -= 1) {
      const item = prefetchQueue[index]!;
      if (item.target.environmentId === environmentId) {
        queuedPrefetches.delete(htmlRenderCacheKey(item.target));
        prefetchQueue.splice(index, 1);
      }
    }
    for (const [key, entry] of inFlight) {
      if (entry.environmentId === environmentId) inFlight.delete(key);
    }
    for (const [key, entry] of memory) {
      if (entry.environmentId === environmentId) memory.delete(key);
    }
    for (const [key, entry] of remoteMemory) {
      if (entry.environmentId === environmentId) remoteMemory.delete(key);
    }

    const clearTask = (async () => {
      await previousClear;
      await Promise.allSettled(pendingWrites);
      await options.storage.removeByEnvironment(environmentId).catch(() => {});
    })();
    clearingByEnvironment.set(environmentId, clearTask);
    try {
      await clearTask;
    } finally {
      if (clearingByEnvironment.get(environmentId) === clearTask) {
        clearingByEnvironment.delete(environmentId);
      }
    }
  };

  const flush = async (): Promise<void> => {
    await Promise.allSettled(pendingWrites);
  };

  return {
    peek,
    readCached,
    resolve,
    prefetch,
    clearEnvironment,
    flush,
  };
}

/**
 * [INPUT]: Renderer preview tunnel access responses (URL, optional expiry, optional mux capability) and environment IDs.
 * [OUTPUT]: Main-process ticket/capability cache with 30s refresh margin and in-flight IPC request coalescing.
 * [POS]: Eliminates per-TCP-socket renderer IPC round-trips in Desktop's LoopbackTunnel while preserving 401 refresh and legacy uncached behavior.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

const REFRESH_MARGIN_MS = 30_000;

export interface ResolvedPreviewTunnelAccess {
  readonly url: string | null;
  readonly expiresAtMillis?: number | undefined;
  readonly muxSupported?: boolean | undefined;
}

export interface PreviewTunnelAccessRecord {
  readonly url: string;
  readonly expiresAtMillis: number | undefined;
  readonly muxSupported: boolean;
  readonly fromCache: boolean;
}

interface CachedAccessEntry {
  readonly url: string;
  readonly expiresAtMillis: number;
  readonly muxSupported: boolean;
}

export interface PreviewTunnelAccessCache {
  readonly get: (
    environmentId: string,
    rejectedUrl?: string,
  ) => Effect.Effect<PreviewTunnelAccessRecord | null>;
  readonly invalidate: (environmentId: string, rejectedUrl?: string) => void;
  readonly clear: (environmentId: string) => void;
}

export function createPreviewTunnelAccessCache(input: {
  readonly fetch: (
    environmentId: string,
    rejectedUrl?: string,
  ) => Effect.Effect<ResolvedPreviewTunnelAccess | null>;
  readonly refreshMarginMs?: number;
}): PreviewTunnelAccessCache {
  const refreshMarginMs = input.refreshMarginMs ?? REFRESH_MARGIN_MS;
  const entries = new Map<string, CachedAccessEntry>();
  const generations = new Map<string, number>();
  const inFlight = new Map<string, Deferred.Deferred<PreviewTunnelAccessRecord | null>>();

  const currentGeneration = (environmentId: string) => generations.get(environmentId) ?? 0;

  const invalidate = (environmentId: string, rejectedUrl?: string) => {
    const existing = entries.get(environmentId);
    if (!existing) return;
    if (rejectedUrl === undefined || existing.url === rejectedUrl) {
      entries.delete(environmentId);
    }
  };

  const clear = (environmentId: string) => {
    generations.set(environmentId, currentGeneration(environmentId) + 1);
    entries.delete(environmentId);
    const prefix = `${environmentId}\0`;
    for (const [key, deferred] of inFlight) {
      if (!key.startsWith(prefix)) continue;
      inFlight.delete(key);
      Deferred.doneUnsafe(deferred, Exit.succeed(null));
    }
  };

  const get = Effect.fn("PreviewTunnelAccessCache.get")(function* (
    environmentId: string,
    rejectedUrl?: string,
  ): Effect.fn.Return<PreviewTunnelAccessRecord | null> {
    const generation = currentGeneration(environmentId);
    const now = yield* Clock.currentTimeMillis;
    if (rejectedUrl === undefined) {
      const cached = entries.get(environmentId);
      if (cached !== undefined && cached.expiresAtMillis - now > refreshMarginMs) {
        return {
          url: cached.url,
          expiresAtMillis: cached.expiresAtMillis,
          muxSupported: cached.muxSupported,
          fromCache: true,
        };
      }
    } else {
      invalidate(environmentId, rejectedUrl);
    }

    const flightKey = `${environmentId}\0${generation}\0${rejectedUrl ?? ""}`;
    const existingFlight = inFlight.get(flightKey);
    if (existingFlight !== undefined) {
      return yield* Deferred.await(existingFlight);
    }

    const deferred = Deferred.makeUnsafe<PreviewTunnelAccessRecord | null>();
    inFlight.set(flightKey, deferred);

    return yield* Effect.gen(function* () {
      const resolved = yield* input.fetch(environmentId, rejectedUrl);
      // Discard results whose route generation was cleared while the IPC fetch was in flight.
      if (currentGeneration(environmentId) !== generation) {
        return null;
      }
      if (resolved === null || resolved.url === null || resolved.url.length === 0) {
        entries.delete(environmentId);
        return null;
      }
      const muxSupported = resolved.muxSupported === true;
      const expiresAtMillis =
        typeof resolved.expiresAtMillis === "number" && Number.isFinite(resolved.expiresAtMillis)
          ? resolved.expiresAtMillis
          : undefined;
      if (expiresAtMillis !== undefined && expiresAtMillis > 0) {
        entries.set(environmentId, {
          url: resolved.url,
          expiresAtMillis,
          muxSupported,
        });
      } else {
        // Legacy callers without expiry metadata opt out of main-process caching.
        entries.delete(environmentId);
      }
      return {
        url: resolved.url,
        expiresAtMillis,
        muxSupported,
        fromCache: false,
      };
    }).pipe(
      Effect.onExit((exit) =>
        Effect.sync(() => {
          if (inFlight.get(flightKey) === deferred) {
            inFlight.delete(flightKey);
          }
          if (Exit.isSuccess(exit)) {
            Deferred.doneUnsafe(deferred, Exit.succeed(exit.value));
          } else {
            Deferred.doneUnsafe(deferred, Exit.succeed(null));
          }
        }),
      ),
    );
  });

  return { get, invalidate, clear };
}

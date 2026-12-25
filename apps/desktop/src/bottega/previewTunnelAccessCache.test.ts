/**
 * [INPUT]: PreviewTunnelAccessCache, Effect TestClock, and controlled fetch stubs.
 * [OUTPUT]: Unit tests covering ticket caching, refresh margin, in-flight coalescing, 401 invalidation, and uncached legacy fallback.
 * [POS]: Verifies Desktop main-process preview tunnel ticket caching behavior without real IPC or wall-clock sleeps.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import {
  createPreviewTunnelAccessCache,
  type ResolvedPreviewTunnelAccess,
} from "./previewTunnelAccessCache.ts";

it.effect("caches valid tickets until the refresh margin and refreshes after expiry or 401", () =>
  Effect.gen(function* () {
    let calls = 0;
    const seenRejected: Array<string | undefined> = [];
    const cache = createPreviewTunnelAccessCache({
      fetch: (_env, rejectedUrl) =>
        Effect.sync(() => {
          calls += 1;
          seenRejected.push(rejectedUrl);
          return {
            url: `ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=t${calls}`,
            expiresAtMillis: 120_000 * calls,
            muxSupported: true,
          };
        }),
    });

    const first = yield* cache.get("remote");
    expect(first).toEqual({
      url: "ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=t1",
      expiresAtMillis: 120_000,
      muxSupported: true,
      fromCache: false,
    });

    // Well before 30s refresh margin -> cache hit, zero extra fetches.
    yield* TestClock.adjust("60 seconds");
    const second = yield* cache.get("remote");
    expect(second).toEqual({
      url: "ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=t1",
      expiresAtMillis: 120_000,
      muxSupported: true,
      fromCache: true,
    });
    expect(calls).toBe(1);

    // Inside 30s refresh margin -> re-fetches.
    yield* TestClock.adjust("35 seconds");
    const third = yield* cache.get("remote");
    expect(third?.url).toBe("ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=t2");
    expect(third?.fromCache).toBe(false);
    expect(calls).toBe(2);

    // Explicit 401 rejection invalidates cached URL and passes rejectedUrl to fetcher.
    const fourth = yield* cache.get("remote", third!.url);
    expect(fourth?.url).toBe("ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=t3");
    expect(seenRejected).toEqual([undefined, undefined, third!.url]);
    expect(calls).toBe(3);
  }),
);

it.effect("coalesces concurrent access requests into one renderer round-trip", () =>
  Effect.gen(function* () {
    let calls = 0;
    const gate = yield* Deferred.make<ResolvedPreviewTunnelAccess>();
    const cache = createPreviewTunnelAccessCache({
      fetch: () => {
        calls += 1;
        return Deferred.await(gate);
      },
    });

    const f1 = yield* Effect.forkChild(cache.get("remote"));
    const f2 = yield* Effect.forkChild(cache.get("remote"));
    const f3 = yield* Effect.forkChild(cache.get("remote"));
    yield* Effect.yieldNow;
    expect(calls).toBe(1);

    yield* Deferred.succeed(gate, {
      url: "ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=shared",
      expiresAtMillis: 600_000,
      muxSupported: true,
    });

    const results = yield* Effect.all([Fiber.join(f1), Fiber.join(f2), Fiber.join(f3)]);
    expect(results.map((r) => r?.url)).toEqual([
      "ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=shared",
      "ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=shared",
      "ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=shared",
    ]);
    expect(calls).toBe(1);
  }),
);

it.effect("leaves legacy responses without expiresAtMillis uncached", () =>
  Effect.gen(function* () {
    let calls = 0;
    const cache = createPreviewTunnelAccessCache({
      fetch: () =>
        Effect.sync(() => {
          calls += 1;
          return { url: `ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=legacy${calls}` };
        }),
    });

    const a = yield* cache.get("remote");
    const b = yield* cache.get("remote");
    expect(a?.url).toBe("ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=legacy1");
    expect(b?.url).toBe("ws://127.0.0.1:9000/api/preview/tunnel?wsTicket=legacy2");
    expect(a?.muxSupported).toBe(false);
    expect(calls).toBe(2);
  }),
);

it.effect(
  "discards in-flight fetches from earlier route generations when clear() runs mid-flight",
  () =>
    Effect.gen(function* () {
      const routeAGate = yield* Deferred.make<ResolvedPreviewTunnelAccess>();
      const routeBGate = yield* Deferred.make<ResolvedPreviewTunnelAccess>();
      let fetchCount = 0;
      const cache = createPreviewTunnelAccessCache({
        fetch: () => {
          fetchCount += 1;
          return fetchCount === 1 ? Deferred.await(routeAGate) : Deferred.await(routeBGate);
        },
      });

      // 1. Start fetching route A; before it resolves, clear() runs for a route switch to route B.
      const staleFiber = yield* Effect.forkChild(cache.get("remote"));
      yield* Effect.yieldNow;
      expect(fetchCount).toBe(1);

      cache.clear("remote");

      // 2. Next request must NOT join the stale in-flight route A fetch; it starts a fresh fetch for route B.
      const freshFiber = yield* Effect.forkChild(cache.get("remote"));
      yield* Effect.yieldNow;
      expect(fetchCount).toBe(2);

      // 3. Stale route A resolves later -> discarded and never written to cache.
      yield* Deferred.succeed(routeAGate, {
        url: "ws://route-a/api/preview/tunnel?wsTicket=stale-a",
        expiresAtMillis: 600_000,
        muxSupported: true,
      });
      expect(yield* Fiber.join(staleFiber)).toBeNull();

      // 4. Route B resolves and is cached; subsequent reads return route B from cache.
      yield* Deferred.succeed(routeBGate, {
        url: "ws://route-b/api/preview/tunnel?wsTicket=fresh-b",
        expiresAtMillis: 600_000,
        muxSupported: true,
      });
      const fresh = yield* Fiber.join(freshFiber);
      expect(fresh?.url).toBe("ws://route-b/api/preview/tunnel?wsTicket=fresh-b");
      expect(fresh?.fromCache).toBe(false);

      const cached = yield* cache.get("remote");
      expect(cached?.url).toBe("ws://route-b/api/preview/tunnel?wsTicket=fresh-b");
      expect(cached?.fromCache).toBe(true);
      expect(fetchCount).toBe(2);
    }),
);
